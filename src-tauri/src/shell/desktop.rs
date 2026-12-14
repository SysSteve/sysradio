//! Desktop shell: windows, tray, remembered window geometry, close-to-tray, single instance,
//! autostart, global shortcuts and updates. The mobile counterpart is `mobile.rs`; both offer
//! the same functions to `lib.rs`.

use crate::{awake, mixer, placement, winstate};
use serde::Deserialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use streamproxy::proxy::TitleEvent;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

const TRAY_ID: &str = "main";
const MAIN: &str = "main";
const MINI: &str = "mini";
/// Passed by the autostart entry: start in the tray without showing a window.
const MINIMIZED_ARG: &str = "--minimized";
/// Windows limits tray tooltips to 127 characters.
const TOOLTIP_MAX: usize = 120;
/// If the frontend never reports ready (broken build), show the window anyway.
const SHOW_FALLBACK: Duration = Duration::from_secs(4);

/// Window and tray state of the desktop shell, managed before any window loads.
pub struct DesktopState {
    close_to_tray: AtomicBool,
    mini_mode: AtomicBool,
    ui_shown: AtomicBool,
    started_hidden: bool,
    /// Remembered window geometry, see `winstate`.
    windows: Mutex<WindowStore>,
}

struct WindowStore {
    file: winstate::File,
    /// Labels whose saved geometry has been applied (once per run, before the first show).
    restored: Vec<&'static str>,
    last_write: Option<Instant>,
}

/// The display request of the stage (see `awake.rs`).
struct KeepAwake(Mutex<awake::Awake<awake::System>>);

impl DesktopState {
    fn new(started_hidden: bool) -> Self {
        Self {
            close_to_tray: AtomicBool::new(true),
            mini_mode: AtomicBool::new(false),
            ui_shown: AtomicBool::new(false),
            started_hidden,
            windows: Mutex::new(WindowStore {
                file: winstate::File::new(),
                restored: Vec::new(),
                last_write: None,
            }),
        }
    }

    fn current_label(&self) -> &'static str {
        if self.mini_mode.load(Ordering::Relaxed) {
            MINI
        } else {
            MAIN
        }
    }
}

/// Registers the desktop-only plugins and the shell state.
pub fn plugins(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    let started_hidden = std::env::args().any(|a| a == MINIMIZED_ARG);
    builder
        .manage(DesktopState::new(started_hidden))
        .manage(KeepAwake(Mutex::new(awake::Awake::new(awake::System))))
        // Must come first: a second start only brings the running window to the front.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_window(app)
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![MINIMIZED_ARG]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
}

/// Nothing to do before the first request on the desktop (mobile sets up TLS here).
pub fn early_init() {}

pub fn setup(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let started_hidden = app.state::<DesktopState>().started_hidden;
    log::info!(
        "SysRadio {} starting (hidden: {started_hidden})",
        env!("CARGO_PKG_VERSION")
    );
    load_window_state(app.handle());
    #[cfg(target_os = "linux")]
    {
        let (major, minor) = crate::linux::webkit_version();
        let native = crate::linux::native_media_controls();
        log::info!("WebKitGTK {major}.{minor}, native media controls: {native}");
    }
    #[cfg(target_os = "linux")]
    if crate::linux::native_media_controls() {
        match crate::linux::MediaSession::start(app.handle()) {
            Ok(session) => {
                app.manage(session);
            }
            Err(e) => log::warn!("media controls (MPRIS) are not available: {e:?}"),
        }
    }
    build_tray(app.handle())?;
    if !started_hidden {
        let handle = app.handle().clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(SHOW_FALLBACK).await;
            let state = handle.state::<DesktopState>();
            if !state.ui_shown.swap(true, Ordering::Relaxed) {
                log::warn!("the UI did not report ready within {SHOW_FALLBACK:?}; showing the window anyway");
                show_window(&handle);
            }
        });
    }
    Ok(())
}

/// Windows and macOS use the web view's media session; Linux remembers the title for its own
/// media controls (`linux.rs`).
pub fn on_title(_event: &TitleEvent) {
    #[cfg(target_os = "linux")]
    crate::linux::remember_title(&_event.title);
}

pub fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    if matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
        remember_window(window, false);
    }
    if let WindowEvent::CloseRequested { api, .. } = event {
        let state = window.state::<DesktopState>();
        // The floating player always goes to the tray (Alt+F4 included).
        if window.label() == MINI || state.close_to_tray.load(Ordering::Relaxed) {
            api.prevent_close();
            remember_window(window, true);
            let _ = window.hide();
        } else {
            remember_window(window, true);
            window.app_handle().exit(0);
        }
    }
}

pub fn on_run_event(app: &AppHandle, event: tauri::RunEvent) {
    if let tauri::RunEvent::Exit = event {
        for label in [MAIN, MINI] {
            if let Some(window) = app.get_webview_window(label) {
                remember_window(&window.as_ref().window(), true);
            }
        }
    }
}

/// Playback started: give our WebView2 audio session the app's name and icon (Windows mixer).
#[tauri::command]
pub fn audio_started() {
    mixer::brand_audio_sessions();
}

/// Stage: keeps the display on (`true`) or lets it sleep again.
#[tauri::command]
pub fn set_keep_awake(app: AppHandle, on: bool) {
    apply_keep_awake(&app, on);
}

/// On the main thread, because Windows ties the setting to the calling thread and commands
/// run on changing ones.
fn apply_keep_awake(app: &AppHandle, on: bool) {
    let handle = app.clone();
    if let Err(e) = app.run_on_main_thread(move || {
        if let Some(awake) = handle.try_state::<KeepAwake>() {
            if let Ok(mut awake) = awake.0.lock() {
                awake.set(on);
            }
        }
    }) {
        log::warn!("keep-awake: could not reach the main thread: {e}");
    }
}

/// Whether a page load of this window must release the wake lock: the main page mirrors the
/// native state and starts from "not awake", so after a reload it would never ask to release
/// a lock the previous page had taken.
fn releases_keep_awake_on_load(label: &str, started: bool) -> bool {
    started && label == MAIN
}

/// A page began (`started`) or finished loading in a web view.
pub fn on_page_load(webview: &tauri::Webview, started: bool) {
    if releases_keep_awake_on_load(webview.label(), started) {
        apply_keep_awake(webview.app_handle(), false);
    }
}

#[tauri::command]
pub fn set_close_to_tray(state: State<'_, DesktopState>, enabled: bool) {
    state.close_to_tray.store(enabled, Ordering::Relaxed);
}

/// The frontend is ready: show the window of the stored mode (unless started into the tray).
#[tauri::command]
pub fn show_ui(app: AppHandle, state: State<'_, DesktopState>, mini: bool) {
    log::info!("UI ready (floating player: {mini})");
    state.mini_mode.store(mini, Ordering::Relaxed);
    if state.ui_shown.swap(true, Ordering::Relaxed) || state.started_hidden {
        return;
    }
    show_window(&app);
}

/// Switches between the main window and the floating player.
#[tauri::command]
pub fn set_mini_mode(app: AppHandle, state: State<'_, DesktopState>, enabled: bool) {
    state.mini_mode.store(enabled, Ordering::Relaxed);
    let (show, hide) = if enabled { (MINI, MAIN) } else { (MAIN, MINI) };
    if let Some(window) = app.get_webview_window(hide) {
        remember_window(&window.as_ref().window(), true);
        let _ = window.hide();
    }
    show_window_by_label(&app, show);
}

/// Hides the floating player to the tray (its close button).
#[tauri::command]
pub fn hide_window(app: AppHandle, state: State<'_, DesktopState>) {
    if let Some(window) = app.get_webview_window(state.current_label()) {
        remember_window(&window.as_ref().window(), true);
        let _ = window.hide();
    }
}

#[tauri::command]
pub fn show_current_window(app: AppHandle) {
    show_window(&app);
}

/// Tray texts come from the frontend, which owns the translations.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayState {
    tooltip: String,
    playing: bool,
    mini: bool,
    favorites: Vec<TrayFavorite>,
    labels: TrayLabels,
}

#[derive(Debug, Deserialize)]
struct TrayFavorite {
    id: String,
    name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrayLabels {
    play: String,
    stop: String,
    favorites: String,
    mini_on: String,
    mini_off: String,
    show: String,
    quit: String,
}

#[tauri::command]
pub fn update_tray(app: AppHandle, tray: TrayState) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if let Some(session) = app.try_state::<crate::linux::MediaSession>() {
        session.update(tray.playing, &tray.tooltip);
    }
    let Some(icon) = app.tray_by_id(TRAY_ID) else {
        return Ok(());
    };
    let menu = tray_menu(&app, &tray).map_err(|e| e.to_string())?;
    icon.set_menu(Some(menu)).map_err(|e| e.to_string())?;
    let tooltip: String = tray.tooltip.chars().take(TOOLTIP_MAX).collect();
    icon.set_tooltip(Some(tooltip)).map_err(|e| e.to_string())?;
    Ok(())
}

fn tray_menu(app: &AppHandle, tray: &TrayState) -> tauri::Result<Menu<tauri::Wry>> {
    let toggle_label = if tray.playing {
        &tray.labels.stop
    } else {
        &tray.labels.play
    };
    let toggle = MenuItem::with_id(app, "toggle", toggle_label, true, None::<&str>)?;
    let favorites = Submenu::with_id(
        app,
        "favorites",
        &tray.labels.favorites,
        !tray.favorites.is_empty(),
    )?;
    for fav in tray.favorites.iter().take(30) {
        favorites.append(&MenuItem::with_id(
            app,
            format!("fav:{}", fav.id),
            &fav.name,
            true,
            None::<&str>,
        )?)?;
    }
    let mini_label = if tray.mini {
        &tray.labels.mini_off
    } else {
        &tray.labels.mini_on
    };
    let mini = MenuItem::with_id(app, "mini", mini_label, true, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", &tray.labels.show, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", &tray.labels.quit, true, None::<&str>)?;
    let sep = || PredefinedMenuItem::separator(app);
    Menu::with_items(
        app,
        &[&toggle, &sep()?, &favorites, &sep()?, &mini, &show, &quit],
    )
}

/// Placement units: logical points on macOS, physical pixels elsewhere.
///
/// On macOS the global desktop space is in points and each monitor has its own factor:
/// physical values of mixed-scale screens do not add up there (this broke the window-state
/// plugin, which saved with one monitor's factor and restored with another's). Points are
/// independent of the monitor, and tao applies `LogicalPosition`/`LogicalSize` as they are.
/// Elsewhere physical pixels are global, so the factor is 1.
fn unit_factor(scale: f64) -> f64 {
    if cfg!(target_os = "macos") {
        scale
    } else {
        1.0
    }
}

/// Stored units per logical point: 1 on macOS (units are points), else the scale factor.
fn units_per_point(window: &tauri::Window) -> f64 {
    if cfg!(target_os = "macos") {
        1.0
    } else {
        window.scale_factor().unwrap_or(1.0)
    }
}

fn window_rect(window: &tauri::Window) -> Option<placement::Rect> {
    let (pos, size) = (window.outer_position().ok()?, window.outer_size().ok()?);
    let f = unit_factor(window.scale_factor().ok()?);
    Some(placement::Rect::new(
        (pos.x as f64 / f).round() as i32,
        (pos.y as f64 / f).round() as i32,
        (size.width as f64 / f).round() as u32,
        (size.height as f64 / f).round() as u32,
    ))
}

fn apply_rect(window: &tauri::Window, r: placement::Rect) {
    if cfg!(target_os = "macos") {
        let _ = window.set_size(tauri::LogicalSize::new(r.w as f64, r.h as f64));
        let _ = window.set_position(tauri::LogicalPosition::new(r.x as f64, r.y as f64));
    } else {
        let _ = window.set_size(tauri::PhysicalSize::new(r.w, r.h));
        let _ = window.set_position(tauri::PhysicalPosition::new(r.x, r.y));
    }
}

fn window_state_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("window-state.json"))
}

fn load_window_state(app: &AppHandle) {
    let Some(path) = window_state_path(app) else {
        return;
    };
    // The old plugin's file stored positions with the wrong scale factor; drop it.
    if let Some(dir) = path.parent() {
        let _ = std::fs::remove_file(dir.join(".window-state.json"));
    }
    let file = std::fs::read_to_string(&path)
        .ok()
        .and_then(|text| winstate::parse(&text));
    if let Some(file) = file {
        app.state::<DesktopState>().windows.lock().unwrap().file = file;
    }
}

/// Keeps the window's current geometry in memory and writes the file when `flush` is set
/// (hide, quit) or at most every 2 seconds while moving or resizing.
fn remember_window(window: &tauri::Window, flush: bool) {
    let label = window.label();
    if label != MAIN && label != MINI {
        return;
    }
    let app = window.app_handle();
    let state = app.state::<DesktopState>();
    // Not yet placed by us: the start-up geometry must not overwrite the saved one.
    if !state.windows.lock().unwrap().restored.contains(&label) {
        return;
    }
    if window.is_minimized().unwrap_or(false) || !window.is_visible().unwrap_or(false) {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    let previous = state.windows.lock().unwrap().file.get(label);
    // While maximized keep the last normal rectangle.
    let rect = if maximized {
        previous.map(|p| p.rect)
    } else {
        window_rect(window)
    };
    let Some(rect) = rect else { return };
    let Some(saved) = winstate::sanitized(
        label,
        winstate::Saved { rect, maximized },
        units_per_point(window),
    ) else {
        return;
    };
    let mut store = state.windows.lock().unwrap();
    if store.file.get(label) == Some(saved) && !flush {
        return;
    }
    store.file.set(label, saved);
    let due = store
        .last_write
        .is_none_or(|t| t.elapsed() > Duration::from_secs(2));
    if !(flush || due) {
        return;
    }
    store.last_write = Some(Instant::now());
    let json = winstate::to_json(&store.file);
    drop(store);
    if let Some(path) = window_state_path(app) {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Err(e) = std::fs::write(&path, json) {
            log::warn!("could not save the window state: {e}");
        }
    }
}

/// Applies the remembered geometry once, before the window is first shown.
fn restore_window(window: &tauri::Window) {
    let label: &'static str = if window.label() == MINI { MINI } else { MAIN };
    let state = window.app_handle().state::<DesktopState>();
    let saved = {
        let mut store = state.windows.lock().unwrap();
        if store.restored.contains(&label) {
            return;
        }
        store.restored.push(label);
        store.file.get(label)
    };
    if let Some(saved) = saved.and_then(|s| winstate::sanitized(label, s, units_per_point(window)))
    {
        apply_rect(window, saved.rect);
        if saved.maximized {
            let _ = window.maximize();
        }
    }
}

/// Moves a window that is off every screen (or larger than the screen or its limit) back
/// into view.
fn ensure_on_screen(window: &tauri::Window) {
    use placement::Rect;
    // Windows reports -32000/-32000 for a minimized window; the system restores it itself.
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let Some(current) = window_rect(window) else {
        return;
    };
    let area = |m: &tauri::Monitor| {
        let f = unit_factor(m.scale_factor());
        let a = m.work_area();
        Rect::new(
            (a.position.x as f64 / f).round() as i32,
            (a.position.y as f64 / f).round() as i32,
            (a.size.width as f64 / f).round() as u32,
            (a.size.height as f64 / f).round() as u32,
        )
    };
    let mut areas: Vec<Rect> = Vec::new();
    if let Ok(Some(primary)) = window.primary_monitor() {
        areas.push(area(&primary));
    }
    for m in window.available_monitors().unwrap_or_default() {
        let a = area(&m);
        if !areas.contains(&a) {
            areas.push(a);
        }
    }
    let max = (window.label() == MINI).then(|| {
        let (_, (w, h)) = winstate::size_limits(MINI);
        let u = units_per_point(window);
        ((w as f64 * u).round() as u32, (h as f64 * u).round() as u32)
    });
    if let Some(fixed) = placement::corrected(current, &areas, max) {
        log::info!(
            "{} was off screen or too large: {current:?} -> {fixed:?}",
            window.label()
        );
        apply_rect(window, fixed);
    }
}

fn show_window_by_label(app: &AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        restore_window(&window.as_ref().window());
        ensure_on_screen(&window.as_ref().window());
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Shows the window of the current mode (main window or floating player).
fn show_window(app: &AppHandle) {
    let label = app.state::<DesktopState>().current_label();
    show_window_by_label(app, label);
}

fn toggle_window(app: &AppHandle) {
    let label = app.state::<DesktopState>().current_label();
    if let Some(window) = app.get_webview_window(label) {
        if window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false) {
            remember_window(&window.as_ref().window(), true);
            let _ = window.hide();
        } else {
            show_window_by_label(app, label);
        }
    }
}

fn emit_action(app: &AppHandle, payload: serde_json::Value) {
    let _ = app.emit_to(MAIN, "tray-action", payload);
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let initial = TrayState {
        tooltip: "SysRadio".into(),
        playing: false,
        mini: false,
        favorites: Vec::new(),
        labels: TrayLabels {
            play: "Play".into(),
            stop: "Stop".into(),
            favorites: "Favorites".into(),
            mini_on: "Floating player".into(),
            mini_off: "Full window".into(),
            show: "Show window".into(),
            quit: "Quit".into(),
        },
    };
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("SysRadio")
        .menu(&tray_menu(app, &initial)?)
        // Windows convention: left click opens the window, right click the menu.
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| match event.id().as_ref() {
            "toggle" => emit_action(app, serde_json::json!({ "action": "toggle" })),
            "mini" => emit_action(app, serde_json::json!({ "action": "mini" })),
            "show" => show_window(app),
            "quit" => app.exit(0),
            id => {
                if let Some(station) = id.strip_prefix("fav:") {
                    emit_action(app, serde_json::json!({ "action": "play", "id": station }));
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if !cfg!(target_os = "macos") {
                    toggle_window(tray.app_handle());
                }
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_starting_main_page_releases_the_wake_lock() {
        assert!(releases_keep_awake_on_load(MAIN, true));
        assert!(!releases_keep_awake_on_load(MAIN, false));
        assert!(!releases_keep_awake_on_load(MINI, true));
    }
}
