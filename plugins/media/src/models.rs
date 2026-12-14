//! Wire types of the plugin contract (the same on Android and iOS).

use serde::{Deserialize, Serialize};

/// The part of a station the native side needs to build the proxy URL itself.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Station {
    pub id: String,
    pub name: String,
    pub url: String,
    #[serde(default)]
    pub hls: bool,
    #[serde(default)]
    pub artwork_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeState {
    pub status: String,
    pub station_id: Option<String>,
    pub title: String,
    pub sleep_until: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceInfo {
    pub tv: bool,
    /// `github` (own signature, debug build) or `store` (re-signed by a store). iOS does not send it.
    #[serde(default = "default_distribution")]
    pub distribution: String,
}

fn default_distribution() -> String {
    "github".into()
}

#[derive(Serialize)]
pub(crate) struct Play<'a> {
    pub station: &'a Station,
}

#[derive(Serialize)]
pub(crate) struct Volume {
    pub volume: f64,
    pub muted: bool,
}

#[derive(Serialize)]
pub(crate) struct Queue<'a> {
    pub stations: &'a [Station],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Sleep {
    pub until_ms: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Eq<'a> {
    pub enabled: bool,
    pub gains: &'a [f64],
    pub pre_gain_db: f64,
}

#[derive(Serialize)]
pub(crate) struct Spectrum {
    pub enabled: bool,
}

#[derive(Serialize)]
pub(crate) struct On {
    pub on: bool,
}

/// Rust → native: where the local stream proxy listens and the token it expects.
#[derive(Serialize)]
pub(crate) struct Configure<'a> {
    pub base: &'a str,
    pub token: &'a str,
}

/// Rust → native: "now playing" of the stream started with `session`.
#[derive(Serialize)]
pub(crate) struct Title<'a> {
    pub session: &'a str,
    pub title: &'a str,
}
