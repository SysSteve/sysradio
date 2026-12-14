//! SysRadio shell: the commands the web frontend calls and the platform shells behind them.
//! Playback itself happens in the web view (`<audio>`), fed by the local stream proxy.
//! The desktop shell (`shell/desktop.rs`) adds the tray, the floating player (a second, small
//! window ("mini") that remote-controls the main one; the main window stays hidden but alive
//! in mini mode) and window handling; `shell/mobile.rs` is the mobile counterpart.

#[cfg(desktop)]
mod awake;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(desktop)]
mod mixer;
#[cfg(desktop)]
mod placement;
#[cfg_attr(desktop, path = "shell/desktop.rs")]
#[cfg_attr(mobile, path = "shell/mobile.rs")]
mod shell;
#[cfg(desktop)]
mod winstate;

use std::sync::{Arc, OnceLock};
use streamproxy::directory::{Directory, Facet, Search, Station};
use streamproxy::proxy::{self, Proxy, ProxyInfo, TitleEvent};
use streamproxy::release::{Release, ReleaseClient};
use streamproxy::resolve::{Resolved, Resolver};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

const USER_AGENT: &str = concat!("SysRadio/", env!("CARGO_PKG_VERSION"));

struct AppState {
    directory: Directory,
    resolver: Resolver,
    releases: ReleaseClient,
    proxy: Proxy,
}

type AppStateRef<'a> = State<'a, Arc<AppState>>;

#[tauri::command]
fn proxy_info(state: AppStateRef<'_>) -> ProxyInfo {
    state.proxy.info()
}

#[tauri::command]
async fn search_stations(state: AppStateRef<'_>, search: Search) -> Result<Vec<Station>, String> {
    state
        .directory
        .search(&search)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn stations_by_id(state: AppStateRef<'_>, ids: Vec<String>) -> Result<Vec<Station>, String> {
    state
        .directory
        .by_ids(&ids)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn directory_countries(state: AppStateRef<'_>) -> Result<Vec<Facet>, String> {
    state.directory.countries().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn directory_languages(state: AppStateRef<'_>) -> Result<Vec<Facet>, String> {
    state.directory.languages().await.map_err(|e| e.to_string())
}

/// Checks a stream address the user entered. Errors are codes (`invalid_url`, …).
#[tauri::command]
async fn resolve_stream(state: AppStateRef<'_>, url: String) -> Result<Resolved, String> {
    state
        .resolver
        .resolve(&url)
        .await
        .map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PlatformInfo {
    /// The session runs on Wayland (system-wide shortcuts are not possible there).
    wayland: bool,
    /// The shell offers the media keys and widget itself (Linux, WebKitGTK without its own player).
    native_media_controls: bool,
}

fn is_wayland(display: Option<&str>, session_type: Option<&str>) -> bool {
    display.is_some_and(|d| !d.is_empty()) || session_type == Some("wayland")
}

#[tauri::command]
fn platform_info() -> PlatformInfo {
    let wayland = cfg!(target_os = "linux")
        && is_wayland(
            std::env::var("WAYLAND_DISPLAY").ok().as_deref(),
            std::env::var("XDG_SESSION_TYPE").ok().as_deref(),
        );
    #[cfg(target_os = "linux")]
    let native_media_controls = linux::native_media_controls();
    #[cfg(not(target_os = "linux"))]
    let native_media_controls = false;
    PlatformInfo {
        wayland,
        native_media_controls,
    }
}

/// The newest published release, for platforms that only tell about updates.
#[tauri::command]
async fn latest_release(state: AppStateRef<'_>) -> Result<Release, String> {
    state.releases.latest().await.map_err(|e| e.to_string())
}

#[tauri::command]
fn count_click(state: AppStateRef<'_>, id: String) {
    let state = state.inner().clone();
    tauri::async_runtime::spawn(async move { state.directory.click(&id).await });
}

/// The web view reports an error (start-up failures, uncaught exceptions).
#[tauri::command]
fn frontend_error(message: String) {
    log::error!("frontend: {message}");
    eprintln!("frontend error: {message}");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Before any thread exists: the environment is not safe to change afterwards.
    #[cfg(target_os = "linux")]
    linux::name_audio_stream();
    shell::early_init();
    streamproxy::init_tls();

    // The state must exist before any window loads: on Windows the web view can call commands
    // before `setup` has run (2026-10-20, 0.2.0 started with an empty window). The proxy is
    // therefore started here; its title events reach the app once the handle exists.
    let handle_slot: Arc<OnceLock<AppHandle>> = Arc::new(OnceLock::new());
    let slot = handle_slot.clone();
    let sink: proxy::TitleSink = Arc::new(move |event: TitleEvent| {
        shell::on_title(&event);
        if let Some(handle) = slot.get() {
            let _ = handle.emit("now-playing", event);
        }
    });
    let proxy = tauri::async_runtime::block_on(Proxy::start(USER_AGENT, sink))
        .expect("could not start the local stream proxy");
    let state = Arc::new(AppState {
        directory: Directory::new(USER_AGENT),
        resolver: Resolver::new(USER_AGENT),
        releases: ReleaseClient::new(USER_AGENT),
        proxy,
    });

    // The shell registers its plugins and state first (the desktop single-instance plugin must
    // come before everything else).
    shell::plugins(tauri::Builder::default().manage(state))
        // Log file for support: %LOCALAPPDATA%\de.syssteve.sysradio\logs (Windows),
        // ~/Library/Logs/de.syssteve.sysradio (macOS).
        .plugin(
            tauri_plugin_log::Builder::new()
                .targets([
                    Target::new(TargetKind::LogDir {
                        file_name: Some("sysradio".into()),
                    }),
                    Target::new(TargetKind::Stderr),
                ])
                .level(log::LevelFilter::Info)
                .max_file_size(1_000_000)
                .rotation_strategy(RotationStrategy::KeepOne)
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .setup(move |app| {
            let _ = handle_slot.set(app.handle().clone());
            match app.path().app_cache_dir() {
                Ok(dir) => app
                    .state::<Arc<AppState>>()
                    .proxy
                    .set_cache_dir(dir.join("logos")),
                Err(e) => log::warn!("no cache directory, logos stay in memory: {e}"),
            }
            shell::setup(app)
        })
        .on_page_load(|webview, payload| {
            let event = match payload.event() {
                PageLoadEvent::Started => "loading",
                PageLoadEvent::Finished => "loaded",
            };
            log::info!("{} {event}: {}", webview.label(), payload.url());
            shell::on_page_load(webview, matches!(payload.event(), PageLoadEvent::Started));
        })
        .on_window_event(shell::on_window_event)
        .invoke_handler(tauri::generate_handler![
            proxy_info,
            platform_info,
            latest_release,
            frontend_error,
            search_stations,
            stations_by_id,
            directory_countries,
            directory_languages,
            resolve_stream,
            count_click,
            shell::audio_started,
            shell::set_close_to_tray,
            shell::show_ui,
            shell::set_mini_mode,
            shell::hide_window,
            shell::show_current_window,
            shell::update_tray,
            shell::set_keep_awake
        ])
        .build(tauri::generate_context!())
        .expect("error while building SysRadio")
        .run(shell::on_run_event);
}

#[cfg(test)]
mod tests {
    use super::is_wayland;

    #[test]
    fn detects_wayland_sessions() {
        assert!(is_wayland(Some("wayland-0"), None));
        assert!(is_wayland(None, Some("wayland")));
        assert!(!is_wayland(None, Some("x11")));
        assert!(!is_wayland(Some(""), None));
        assert!(!is_wayland(None, None));
    }
}
