//! Mobile shell (Android, iOS): there are no windows to manage and no tray, so the window
//! commands are no-ops with the signatures the frontend already calls. The desktop
//! counterpart is `desktop.rs`; both offer the same functions to `lib.rs`.

use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, OnceLock};
use streamproxy::proxy::TitleEvent;
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_sysradio_media::MediaExt;

/// Titles go to the native player in order, from one thread (a blocking call each).
static TITLES: OnceLock<Sender<TitleEvent>> = OnceLock::new();

pub fn plugins(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder.plugin(tauri_plugin_sysradio_media::init())
}

/// Runs first in `run()`, before the first HTTPS client is built. On Android the platform
/// certificate verifier needs the JVM handles; without them every HTTPS request fails.
pub fn early_init() {
    #[cfg(target_os = "android")]
    if let Err(e) = init_android_tls() {
        // Logging is not up yet; stderr reaches logcat.
        eprintln!("android tls init failed: {e}");
    }
}

#[cfg(target_os = "android")]
fn init_android_tls() -> Result<(), jni::errors::Error> {
    let ctx = ndk_context::android_context();
    // SAFETY: `tao` initialises the context with the process JavaVM before `run()` is called.
    let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) };
    vm.attach_current_thread(|env| {
        // SAFETY: the context is a global reference to the application context, valid for the
        // whole process; the local reference made here is only used for this call.
        let context = unsafe { jni::objects::JObject::from_raw(env, ctx.context().cast()) };
        rustls_platform_verifier::android::init_with_env(env, context)
    })
}

pub fn setup(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    log::info!("SysRadio {} starting", env!("CARGO_PKG_VERSION"));
    // The native player exists on Android (Media3) and iOS (AVPlayer).
    if cfg!(any(target_os = "android", target_os = "ios")) {
        let handle = app.handle().clone();
        let state = app.state::<Arc<crate::AppState>>();
        let streamproxy::proxy::ProxyInfo { base, token } = state.proxy.info();
        let (tx, rx) = channel::<TitleEvent>();
        let _ = TITLES.set(tx);
        std::thread::spawn(move || {
            let media = handle.sysradio_media();
            if let Err(e) = tauri::async_runtime::block_on(media.configure(&base, &token)) {
                log::error!("native player: configure failed: {e}");
            }
            // Titles are not logged: they are the listener's business.
            while let Ok(event) = rx.recv() {
                if let Err(e) =
                    tauri::async_runtime::block_on(media.title(&event.session, &event.title))
                {
                    log::warn!("native player: title not delivered: {e}");
                }
            }
        });
    }
    Ok(())
}

/// The title also goes to the native media session (notification, lock screen).
pub fn on_title(event: &TitleEvent) {
    if let Some(tx) = TITLES.get() {
        let _ = tx.send(event.clone());
    }
}

/// Nothing to do: the wake request of the stage lives in the media plugin on mobile.
pub fn on_page_load(_webview: &tauri::Webview, _started: bool) {}

pub fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    // iOS: `applicationWillEnterForeground`.
    if matches!(event, WindowEvent::Resumed) {
        revive_proxy(window.app_handle().clone());
    }
}

pub fn on_run_event(app: &AppHandle, event: tauri::RunEvent) {
    match event {
        // The event loop resumes when the app comes back to the foreground. Both this and the
        // window event may arrive; the check is cheap and idempotent.
        tauri::RunEvent::Resumed => revive_proxy(app.clone()),
        #[cfg(target_os = "android")]
        tauri::RunEvent::ExitRequested {
            code: None, api, ..
        } => {
            api.prevent_exit();
            log::info!("activity destroyed, process kept");
        }
        #[cfg(target_os = "android")]
        tauri::RunEvent::ActivityRequested { activity_id, .. } => {
            open_main_window(app, activity_id)
        }
        _ => {}
    }
}

// Android destroys the activity on its own while the playback service keeps the process:
// "don't keep activities", memory pressure, swiping the app away. Tauri then sees its last window
// gone and asks to exit (`code: None`); if nobody prevents it, tao ends the event loop with
// `std::process::exit`. That runs the C++ static destructors while native threads of the same
// process still lock their mutexes (MediaCodec of the player, the web view's renderer), and the
// process aborts with "FORTIFY: pthread_mutex_lock called on a destroyed mutex", taking the radio
// with it. So the process stays, as any Android app process does; Android ends it when it needs
// to. Opening the app again then brings a new activity without a window: `open_main_window`.

/// Builds the main window again for an activity Android created in the running process, after
/// the previous one was destroyed (see above). Without a window the activity stays blank.
#[cfg(target_os = "android")]
fn open_main_window(app: &AppHandle, activity_id: i32) {
    let Some(config) = app.config().app.windows.iter().find(|w| w.label == "main") else {
        log::error!("activity requested, but no main window is configured");
        return;
    };
    let built = tauri::WebviewWindowBuilder::from_config(app, config)
        .and_then(|builder| builder.activity_id(activity_id).build());
    match built {
        Ok(_) => log::info!("activity requested, main window built again"),
        Err(e) => log::error!("activity requested, main window not built: {e}"),
    }
}

/// iOS may take back the listening sockets of a suspended app (Apple TN2277). Back in the
/// foreground the proxy is checked and restarted if needed; the web view (`proxy-changed`) and
/// the native player (`configure`) then get the new address. Android keeps its sockets, but the
/// check does no harm there.
fn revive_proxy(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let state = app.state::<Arc<crate::AppState>>();
        match state.proxy.ensure_alive().await {
            Ok(None) => log::info!("proxy check on resume: still listening"),
            Ok(Some(info)) => {
                log::info!("proxy restarted after the app came back to the foreground");
                if let Err(e) = app.emit("proxy-changed", &info) {
                    log::warn!("proxy-changed not delivered: {e}");
                }
                if cfg!(any(target_os = "android", target_os = "ios")) {
                    if let Err(e) = app
                        .sysradio_media()
                        .configure(&info.base, &info.token)
                        .await
                    {
                        log::error!("native player: configure after proxy restart failed: {e}");
                    }
                }
            }
            Err(e) => log::error!("proxy could not be restarted: {e}"),
        }
    });
}

#[tauri::command]
pub fn audio_started() {}

#[tauri::command]
#[allow(unused_variables)]
pub fn set_close_to_tray(enabled: bool) {}

/// The window is visible from the start on mobile; this only marks the milestone in the log.
#[tauri::command]
#[allow(unused_variables)]
pub fn show_ui(mini: bool) {
    log::info!("UI ready");
}

#[tauri::command]
#[allow(unused_variables)]
pub fn set_mini_mode(enabled: bool) {}

#[tauri::command]
pub fn hide_window() {}

#[tauri::command]
pub fn show_current_window() {}

/// The stage's wake lock goes through the media plugin on mobile (`set_keep_awake` there).
#[tauri::command]
#[allow(unused_variables)]
pub fn set_keep_awake(on: bool) {}

/// The tray payload is only meaningful on the desktop; it is accepted and ignored here.
#[tauri::command]
#[allow(unused_variables)]
pub fn update_tray(tray: serde_json::Value) -> Result<(), String> {
    Ok(())
}
