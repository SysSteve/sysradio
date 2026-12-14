//! Commands of the web view; each is forwarded to the native plugin under its camelCase name.

use crate::models::{DeviceInfo, Eq, NativeState, On, Play, Queue, Sleep, Spectrum, Volume};
use crate::{MediaExt, Result, Station};
use serde::Serialize;
use tauri::{command, ipc::Channel, AppHandle, Runtime};

#[command]
pub(crate) async fn play<R: Runtime>(app: AppHandle<R>, station: Station) -> Result<()> {
    app.sysradio_media()
        .call("play", Play { station: &station })
        .await
}

#[command]
pub(crate) async fn stop<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.sysradio_media()
        .call("stop", serde_json::json!({}))
        .await
}

#[command]
pub(crate) async fn set_volume<R: Runtime>(
    app: AppHandle<R>,
    volume: f64,
    muted: bool,
) -> Result<()> {
    app.sysradio_media()
        .call("setVolume", Volume { volume, muted })
        .await
}

#[command]
pub(crate) async fn set_queue<R: Runtime>(app: AppHandle<R>, stations: Vec<Station>) -> Result<()> {
    app.sysradio_media()
        .call(
            "setQueue",
            Queue {
                stations: &stations,
            },
        )
        .await
}

#[command]
pub(crate) async fn set_sleep_timer<R: Runtime>(
    app: AppHandle<R>,
    until_ms: Option<i64>,
) -> Result<()> {
    app.sysradio_media()
        .call("setSleepTimer", Sleep { until_ms })
        .await
}

/// Equalizer of the native player (an audio processor in the service on Android).
#[command]
pub(crate) async fn set_eq<R: Runtime>(
    app: AppHandle<R>,
    enabled: bool,
    gains: Vec<f64>,
    pre_gain_db: f64,
) -> Result<()> {
    app.sysradio_media()
        .call(
            "setEq",
            Eq {
                enabled,
                gains: &gains,
                pre_gain_db,
            },
        )
        .await
}

/// Switches the `spectrum` event on or off (Android only; only while the app is in front).
#[command]
pub(crate) async fn set_spectrum<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<()> {
    app.sysradio_media()
        .call("setSpectrum", Spectrum { enabled })
        .await
}

/// Stage: keeps the display on (Android: window flag, iOS: idle timer) while it plays fullscreen.
#[command]
pub(crate) async fn set_keep_awake<R: Runtime>(app: AppHandle<R>, on: bool) -> Result<()> {
    app.sysradio_media().call("setKeepAwake", On { on }).await
}

/// Stage: hides or shows the system bars (Android; a no-op on iOS).
#[command]
pub(crate) async fn set_immersive<R: Runtime>(app: AppHandle<R>, on: bool) -> Result<()> {
    app.sysradio_media().call("setImmersive", On { on }).await
}

#[command]
pub(crate) async fn get_state<R: Runtime>(app: AppHandle<R>) -> Result<NativeState> {
    app.sysradio_media()
        .call("getState", serde_json::json!({}))
        .await
}

#[command]
pub(crate) async fn device_info<R: Runtime>(app: AppHandle<R>) -> Result<DeviceInfo> {
    app.sysradio_media()
        .call("deviceInfo", serde_json::json!({}))
        .await
}

#[command]
pub(crate) async fn move_to_back<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.sysradio_media()
        .call("moveToBack", serde_json::json!({}))
        .await
}

/// Android (TV): ends the app (task and process) after the page stopped playback.
#[command]
pub(crate) async fn quit<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.sysradio_media()
        .call("quit", serde_json::json!({}))
        .await
}

#[derive(Serialize)]
struct Listen {
    event: String,
    handler: Channel<serde_json::Value>,
}

/// `addPluginListener` of the JS API lands here; the channel goes to the native plugin, which
/// sends its events straight into it.
#[command]
pub(crate) async fn register_listener<R: Runtime>(
    app: AppHandle<R>,
    event: String,
    handler: Channel<serde_json::Value>,
) -> Result<()> {
    app.sysradio_media()
        .call("registerListener", Listen { event, handler })
        .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Unlisten {
    event: String,
    channel_id: u32,
}

#[command]
pub(crate) async fn remove_listener<R: Runtime>(
    app: AppHandle<R>,
    event: String,
    channel_id: u32,
) -> Result<()> {
    app.sysradio_media()
        .call("removeListener", Unlisten { event, channel_id })
        .await
}
