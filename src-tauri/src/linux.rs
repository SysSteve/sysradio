//! Linux-only start-up details (desktop Linux; Android is a different `target_os`).

/// How PulseAudio and PipeWire list SysRadio in the volume mixer. WebKitGTK plays through
/// GStreamer, which would otherwise show up under a generic name.
const PULSE_PROP_OVERRIDE: &str = "application.name='SysRadio' application.icon_name='sysradio'";

/// Names the audio stream after the app. Must run before any thread starts (it sets an
/// environment variable); a value set by the user wins.
pub fn name_audio_stream() {
    if std::env::var_os("PULSE_PROP_OVERRIDE").is_none() {
        std::env::set_var("PULSE_PROP_OVERRIDE", PULSE_PROP_OVERRIDE);
    }
}

// --- Media controls (MPRIS) ----------------------------------------------------------------------
//
// WebKitGTK 2.50 publishes an MPRIS player of its own, but without a title; 2.52 and later publish
// none at all (checked 2026-12). From 2.52 on SysRadio therefore offers the player itself, fed from
// what the shell already knows: the playing state and the tooltip text of the tray update (station
// and title) plus the titles from the stream proxy. The keys go back to the UI as tray actions.

use serde_json::json;
use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, PlatformConfig};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

/// First WebKitGTK version without a usable MPRIS player of its own.
const NATIVE_FROM: (u32, u32) = (2, 52);
/// Last title the stream proxy reported (the tooltip ends with it while it is playing).
static LAST_TITLE: Mutex<String> = Mutex::new(String::new());

/// The version of the WebKitGTK library that is loaded, as (major, minor).
pub fn webkit_version() -> (u32, u32) {
    // SAFETY: plain getters without arguments.
    unsafe {
        (
            webkit2gtk_sys::webkit_get_major_version(),
            webkit2gtk_sys::webkit_get_minor_version(),
        )
    }
}

/// SysRadio offers its own media controls (`mediaControls: 'native'` in the UI).
pub fn native_media_controls() -> bool {
    webkit_version() >= NATIVE_FROM
}

pub fn remember_title(title: &str) {
    if let Ok(mut last) = LAST_TITLE.lock() {
        title.clone_into(&mut last);
    }
}

/// Splits the tray tooltip ("station – title" while a title is known, else "station").
fn station_and_title<'a>(tooltip: &'a str, title: &str) -> (&'a str, Option<&'a str>) {
    if !title.is_empty() {
        if let Some(station) = tooltip
            .strip_suffix(title)
            .and_then(|s| s.strip_suffix(" – "))
        {
            return (station, Some(&tooltip[station.len() + " – ".len()..]));
        }
    }
    (tooltip, None)
}

/// The UI action for a media key; `Play` and `Pause` only act if they change something.
fn action_for(event: &MediaControlEvent, playing: bool) -> Option<&'static str> {
    match event {
        MediaControlEvent::Toggle => Some("toggle"),
        MediaControlEvent::Play if !playing => Some("toggle"),
        MediaControlEvent::Pause | MediaControlEvent::Stop if playing => Some("toggle"),
        MediaControlEvent::Next => Some("next"),
        MediaControlEvent::Previous => Some("previous"),
        MediaControlEvent::Raise => Some("show"),
        _ => None,
    }
}

/// The MPRIS player on the session bus; managed state of the desktop shell.
pub struct MediaSession {
    controls: Mutex<MediaControls>,
    playing: Arc<AtomicBool>,
    shown: Mutex<(bool, String)>,
}

impl MediaSession {
    pub fn start(app: &AppHandle) -> Result<Self, souvlaki::Error> {
        let mut controls = MediaControls::new(PlatformConfig {
            display_name: "SysRadio",
            dbus_name: "sysradio",
            hwnd: None,
        })?;
        let playing = Arc::new(AtomicBool::new(false));
        let (handle, state) = (app.clone(), playing.clone());
        controls.attach(move |event| {
            if let Some(action) = action_for(&event, state.load(Ordering::Relaxed)) {
                let _ = handle.emit_to("main", "tray-action", json!({ "action": action }));
            }
        })?;
        Ok(Self {
            controls: Mutex::new(controls),
            playing,
            shown: Mutex::new((false, String::new())),
        })
    }

    /// Follows the UI: whether it plays and the tray tooltip. Stopped shows no metadata.
    pub fn update(&self, playing: bool, tooltip: &str) {
        self.playing.store(playing, Ordering::Relaxed);
        let title = LAST_TITLE.lock().map(|t| t.clone()).unwrap_or_default();
        let key = (playing, format!("{tooltip}\u{0}{title}"));
        let (Ok(mut shown), Ok(mut controls)) = (self.shown.lock(), self.controls.lock()) else {
            return;
        };
        if *shown == key {
            return;
        }
        *shown = key;
        let result = if playing {
            let (station, song) = station_and_title(tooltip, &title);
            let metadata = match song {
                Some(song) => MediaMetadata {
                    title: Some(song),
                    artist: Some(station),
                    ..Default::default()
                },
                None => MediaMetadata {
                    title: Some(station),
                    ..Default::default()
                },
            };
            controls
                .set_metadata(metadata)
                .and_then(|()| controls.set_playback(MediaPlayback::Playing { progress: None }))
        } else {
            controls
                .set_metadata(MediaMetadata::default())
                .and_then(|()| controls.set_playback(MediaPlayback::Stopped))
        };
        if let Err(e) = result {
            log::warn!("could not update the media controls: {e:?}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_station_and_title() {
        assert_eq!(
            station_and_title("Radio X – Song – Artist", "Song – Artist"),
            ("Radio X", Some("Song – Artist"))
        );
        assert_eq!(station_and_title("Radio X", "Old song"), ("Radio X", None));
        assert_eq!(station_and_title("Radio X", ""), ("Radio X", None));
        assert_eq!(
            station_and_title("Old song", "Old song"),
            ("Old song", None)
        );
    }

    #[test]
    fn maps_media_keys_to_ui_actions() {
        use MediaControlEvent::*;
        assert_eq!(action_for(&Toggle, true), Some("toggle"));
        assert_eq!(action_for(&Play, false), Some("toggle"));
        assert_eq!(action_for(&Play, true), None);
        assert_eq!(action_for(&Pause, true), Some("toggle"));
        assert_eq!(action_for(&Stop, false), None);
        assert_eq!(action_for(&Next, false), Some("next"));
        assert_eq!(action_for(&Previous, true), Some("previous"));
        assert_eq!(action_for(&Raise, false), Some("show"));
        assert_eq!(action_for(&Quit, true), None);
    }

    #[test]
    fn native_controls_start_with_webkitgtk_2_52() {
        assert!((2, 50) < NATIVE_FROM);
        assert!((2, 52) >= NATIVE_FROM);
        assert!((3, 0) >= NATIVE_FROM);
    }
}
