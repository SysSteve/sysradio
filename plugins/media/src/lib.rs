//! Native media playback for SysRadio on mobile. The web view only controls and mirrors the
//! player; the native side (Android: Media3 in a foreground service) plays the local proxy URL
//! and keeps going in the background and with the screen off. The contract is the same on
//! Android and iOS (see `src/lib/native-media.ts`); on iOS it is AVPlayer in Swift.
//!
//! Commands in `build.rs` are the web view's. `configure` and `title` are only reachable through
//! [`Media`] from the Rust shell.

use serde::{de::DeserializeOwned, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

mod commands;
mod error;
mod models;

pub use error::{Error, Result};
pub use models::{DeviceInfo, NativeState, Station};

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_sysradio_media);

#[cfg(target_os = "android")]
const ANDROID_PACKAGE: &str = "de.syssteve.sysradio.media";

/// Handle to the native player, managed as app state.
pub struct Media<R: Runtime> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    handle: tauri::plugin::PluginHandle<R>,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    _marker: std::marker::PhantomData<fn() -> R>,
}

impl<R: Runtime> Media<R> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    pub(crate) async fn call<T: DeserializeOwned>(
        &self,
        command: &str,
        payload: impl Serialize,
    ) -> Result<T> {
        Ok(self
            .handle
            .run_mobile_plugin_async(command, payload)
            .await?)
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pub(crate) async fn call<T: DeserializeOwned>(
        &self,
        _command: &str,
        _payload: impl Serialize,
    ) -> Result<T> {
        Err(Error::Unsupported)
    }

    /// Tells the native side where the stream proxy listens (once after the start).
    pub async fn configure(&self, base: &str, token: &str) -> Result<()> {
        self.call("configure", models::Configure { base, token })
            .await
    }

    /// Forwards a "now playing" title; the native side ignores titles of older sessions.
    pub async fn title(&self, session: &str, title: &str) -> Result<()> {
        self.call("title", models::Title { session, title }).await
    }
}

/// Access to [`Media`] from an app handle, window or the app itself.
pub trait MediaExt<R: Runtime> {
    fn sysradio_media(&self) -> &Media<R>;
}

impl<R: Runtime, T: Manager<R>> MediaExt<R> for T {
    fn sysradio_media(&self) -> &Media<R> {
        self.state::<Media<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("sysradio-media")
        .invoke_handler(tauri::generate_handler![
            commands::play,
            commands::stop,
            commands::set_volume,
            commands::set_queue,
            commands::set_sleep_timer,
            commands::set_eq,
            commands::set_spectrum,
            commands::set_keep_awake,
            commands::set_immersive,
            commands::get_state,
            commands::device_info,
            commands::move_to_back,
            commands::quit,
            commands::register_listener,
            commands::remove_listener,
        ])
        .setup(|app, _api| {
            #[cfg(target_os = "android")]
            let media = Media {
                handle: _api.register_android_plugin(ANDROID_PACKAGE, "MediaPlugin")?,
            };
            #[cfg(target_os = "ios")]
            let media = Media {
                handle: _api.register_ios_plugin(init_plugin_sysradio_media)?,
            };
            // Desktop: there is no native player; every call answers `unsupported`.
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            let media = Media::<R> {
                _marker: std::marker::PhantomData,
            };
            app.manage(media);
            Ok(())
        })
        .build()
}
