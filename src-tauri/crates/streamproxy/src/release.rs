//! Looks up the latest published release (`latest.json`, the same file the updater reads) so
//! platforms that cannot install updates themselves (deb, rpm, mobile) can tell the user.

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::time::Duration;

/// Where the release workflow publishes the manifest.
pub const LATEST_URL: &str =
    "https://github.com/SysSteve/sysradio/releases/latest/download/latest.json";
/// The manifest holds one entry per platform with a signature; anything bigger is not ours.
const MAX_BYTES: usize = 256 * 1024;
/// Release notes are shown in a small bar; longer text is cut.
const MAX_NOTES_CHARS: usize = 4000;
const MAX_REDIRECTS: usize = 5;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Release {
    /// Without a leading `v`.
    pub version: String,
    pub notes: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReleaseError {
    /// Network failure, bad status or an address that is not https.
    Unreachable,
    TooLarge,
    /// Not the JSON we expect.
    Invalid,
}

impl std::fmt::Display for ReleaseError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            ReleaseError::Unreachable => "unreachable",
            ReleaseError::TooLarge => "too_large",
            ReleaseError::Invalid => "invalid_release",
        })
    }
}

impl std::error::Error for ReleaseError {}

#[derive(Deserialize)]
struct Manifest {
    version: String,
    #[serde(default)]
    notes: Option<String>,
}

fn valid_version(v: &str) -> bool {
    !v.is_empty()
        && v.len() <= 64
        && v.starts_with(|c: char| c.is_ascii_digit())
        && v.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '+'))
}

/// Reads the manifest: version (a leading `v` is dropped) and release notes.
pub fn parse(body: &[u8]) -> Result<Release, ReleaseError> {
    let manifest: Manifest = serde_json::from_slice(body).map_err(|_| ReleaseError::Invalid)?;
    let version = manifest.version.trim();
    let version = version.strip_prefix('v').unwrap_or(version);
    if !valid_version(version) {
        return Err(ReleaseError::Invalid);
    }
    let notes: String = manifest
        .notes
        .unwrap_or_default()
        .trim()
        .chars()
        .take(MAX_NOTES_CHARS)
        .collect();
    Ok(Release {
        version: version.to_owned(),
        notes,
    })
}

pub struct ReleaseClient {
    http: reqwest::Client,
}

impl ReleaseClient {
    pub fn new(user_agent: &str) -> Self {
        crate::init_tls();
        let http = crate::tls::client_builder()
            .user_agent(user_agent)
            .connect_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(15))
            // GitHub redirects to its download host; never follow a step down to plain http.
            .redirect(reqwest::redirect::Policy::custom(|attempt| {
                if attempt.url().scheme() != "https" {
                    attempt.stop()
                } else if attempt.previous().len() >= MAX_REDIRECTS {
                    attempt.error("too many redirects")
                } else {
                    attempt.follow()
                }
            }))
            .https_only(true)
            .build()
            .expect("http client");
        Self { http }
    }

    pub async fn latest(&self) -> Result<Release, ReleaseError> {
        self.fetch(LATEST_URL).await
    }

    async fn fetch(&self, url: &str) -> Result<Release, ReleaseError> {
        let res = self
            .http
            .get(url)
            .send()
            .await
            .map_err(|_| ReleaseError::Unreachable)?;
        if !res.status().is_success() {
            return Err(ReleaseError::Unreachable);
        }
        if res.content_length().is_some_and(|n| n > MAX_BYTES as u64) {
            return Err(ReleaseError::TooLarge);
        }
        let mut stream = res.bytes_stream();
        let mut data = Vec::new();
        while let Some(chunk) = stream.next().await {
            data.extend_from_slice(&chunk.map_err(|_| ReleaseError::Unreachable)?);
            if data.len() > MAX_BYTES {
                return Err(ReleaseError::TooLarge);
            }
        }
        parse(&data)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"{
      "version": "v0.4.0",
      "notes": "  Linux support.\nMore fixes.  ",
      "pub_date": "2026-12-01T10:00:00Z",
      "platforms": { "linux-x86_64": { "signature": "abc", "url": "https://example.org/a" } }
    }"#;

    #[test]
    fn reads_version_and_notes() {
        let release = parse(SAMPLE.as_bytes()).unwrap();
        assert_eq!(release.version, "0.4.0");
        assert_eq!(release.notes, "Linux support.\nMore fixes.");
    }

    #[test]
    fn accepts_a_version_without_prefix_and_missing_notes() {
        let release = parse(br#"{"version":"1.2.3-beta.1"}"#).unwrap();
        assert_eq!(release.version, "1.2.3-beta.1");
        assert_eq!(release.notes, "");
    }

    #[test]
    fn rejects_broken_manifests() {
        for body in [
            &b"not json"[..],
            br#"{"notes":"no version"}"#,
            br#"{"version":""}"#,
            br#"{"version":"latest"}"#,
            br#"{"version":"1.0.0 <script>"}"#,
            br#"{"version":42}"#,
        ] {
            assert_eq!(parse(body), Err(ReleaseError::Invalid));
        }
    }

    #[test]
    fn cuts_very_long_notes() {
        let notes = "ä".repeat(MAX_NOTES_CHARS + 50);
        let body = format!(r#"{{"version":"1.0.0","notes":"{notes}"}}"#);
        let release = parse(body.as_bytes()).unwrap();
        assert_eq!(release.notes.chars().count(), MAX_NOTES_CHARS);
    }

    #[tokio::test]
    async fn refuses_plain_http() {
        let client = ReleaseClient::new("test");
        assert_eq!(
            client.fetch("http://127.0.0.1:9/latest.json").await,
            Err(ReleaseError::Unreachable)
        );
    }
}
