//! Station logos on disk, so they show at once in the next session. Best effort: every error
//! is logged and ignored, the proxy then simply fetches the logo again.
//!
//! A logo is two files named after the SHA-256 of its URL: `<hash>.bin` (the bytes) and
//! `<hash>.type` (the content type). Files are written to a temporary name and renamed, the
//! `.bin` last, so a `.bin` is always complete.

use crate::proxy::MAX_LOGO_BYTES;
use bytes::Bytes;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::SystemTime;

/// Above this size the oldest logos are deleted ...
const CAP_BYTES: u64 = 20 * 1024 * 1024;
/// ... until the cache is down to this size.
const TARGET_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Default)]
pub struct LogoStore {
    dir: OnceLock<PathBuf>,
}

impl LogoStore {
    pub fn set_dir(&self, dir: PathBuf) {
        let _ = self.dir.set(dir);
    }

    pub async fn get(&self, url: &str) -> Option<(String, Bytes)> {
        let dir = self.dir.get()?.clone();
        let name = file_name(url);
        tokio::task::spawn_blocking(move || read(&dir, &name))
            .await
            .ok()?
    }

    /// Callers pass only what `fetch_logo` accepted (raster images).
    pub async fn put(&self, url: &str, value: (String, Bytes)) {
        let Some(dir) = self.dir.get().cloned() else {
            return;
        };
        let name = file_name(url);
        let result = tokio::task::spawn_blocking(move || {
            write(&dir, &name, &value)?;
            evict(&dir, CAP_BYTES, TARGET_BYTES)
        })
        .await;
        match result {
            Ok(Ok(())) => {}
            Ok(Err(e)) => log::debug!("logo cache write failed: {e}"),
            Err(e) => log::debug!("logo cache task failed: {e}"),
        }
    }
}

fn file_name(url: &str) -> String {
    let digest = Sha256::digest(url.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Media types are case-insensitive; SVG could carry scripts, so raster formats only.
pub(crate) fn is_raster_image(content_type: &str) -> bool {
    let lower = content_type.to_ascii_lowercase();
    lower.starts_with("image/") && !lower.contains("svg")
}

fn read(dir: &Path, name: &str) -> Option<(String, Bytes)> {
    let content_type = fs::read_to_string(dir.join(format!("{name}.type"))).ok()?;
    if !is_raster_image(&content_type) {
        return None;
    }
    let path = dir.join(format!("{name}.bin"));
    if fs::metadata(&path).ok()?.len() > MAX_LOGO_BYTES as u64 {
        let _ = fs::remove_file(&path);
        let _ = fs::remove_file(dir.join(format!("{name}.type")));
        return None;
    }
    let data = fs::read(&path).ok()?;
    // Marks the logo as recently used for the eviction.
    if let Ok(file) = fs::File::options().write(true).open(&path) {
        let _ = file.set_modified(SystemTime::now());
    }
    Some((content_type, Bytes::from(data)))
}

fn write(dir: &Path, name: &str, (content_type, data): &(String, Bytes)) -> std::io::Result<()> {
    if !is_raster_image(content_type) {
        return Ok(());
    }
    fs::create_dir_all(dir)?;
    for (ext, bytes) in [("type", content_type.as_bytes()), ("bin", &data[..])] {
        let tmp = dir.join(format!("{name}.{ext}.{:016x}.tmp", rand::random::<u64>()));
        fs::write(&tmp, bytes)?;
        fs::rename(&tmp, dir.join(format!("{name}.{ext}")))?;
    }
    Ok(())
}

/// Strays (temporary files, a `.bin` without `.type` or the reverse) younger than this may
/// belong to a write in progress.
const STRAY_GRACE: std::time::Duration = std::time::Duration::from_secs(60);

/// Deletes files that are not part of a complete logo, then the least recently used logos once
/// the pairs add up to more than `cap`, until at most `target` bytes remain.
fn evict(dir: &Path, cap: u64, target: u64) -> std::io::Result<()> {
    let now = SystemTime::now();
    // (modified, name, total size of the logo's files)
    let mut logos: Vec<(SystemTime, String, u64)> = Vec::new();
    let mut total = 0;
    for entry in fs::read_dir(dir)?.flatten() {
        let Ok(meta) = entry.metadata() else { continue };
        let file = entry.file_name().to_string_lossy().into_owned();
        let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
        let partner = file
            .strip_suffix(".bin")
            .map(|n| format!("{n}.type"))
            .or_else(|| file.strip_suffix(".type").map(|n| format!("{n}.bin")));
        let side = partner.and_then(|p| fs::metadata(dir.join(p)).ok());
        let Some(side) = side else {
            if now.duration_since(modified).unwrap_or_default() > STRAY_GRACE {
                let _ = fs::remove_file(entry.path());
            }
            continue;
        };
        total += meta.len();
        if let Some(name) = file.strip_suffix(".bin") {
            logos.push((modified, name.to_owned(), meta.len() + side.len()));
        }
    }
    if total <= cap {
        return Ok(());
    }
    logos.sort();
    for (_, name, size) in logos {
        if total <= target {
            break;
        }
        let _ = fs::remove_file(dir.join(format!("{name}.bin")));
        let _ = fs::remove_file(dir.join(format!("{name}.type")));
        total = total.saturating_sub(size);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("sysradio-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    fn png(len: usize) -> (String, Bytes) {
        ("image/png".to_owned(), Bytes::from(vec![7u8; len]))
    }

    #[tokio::test]
    async fn keeps_logos_for_a_new_store_on_the_same_dir() {
        let dir = temp_dir("keep");
        let first = LogoStore::default();
        first.set_dir(dir.clone());
        first.put("https://a.example/x.png", png(10)).await;
        let second = LogoStore::default();
        second.set_dir(dir.clone());
        assert_eq!(second.get("https://a.example/x.png").await, Some(png(10)));
        assert_eq!(second.get("https://a.example/y.png").await, None);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn never_writes_non_images() {
        let dir = temp_dir("nonimage");
        let store = LogoStore::default();
        store.set_dir(dir.clone());
        for kind in ["text/html", "image/svg+xml"] {
            store
                .put(
                    "https://a.example/z",
                    (kind.to_owned(), Bytes::from_static(b"x")),
                )
                .await;
        }
        assert!(!dir.exists() || fs::read_dir(&dir).unwrap().next().is_none());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn rejects_tampered_types_and_oversized_files() {
        let dir = temp_dir("tamper");
        for (i, kind) in ["image/svg+xml", "text/html", "IMAGE/SVG+XML"]
            .iter()
            .enumerate()
        {
            let name = format!("t{i}");
            write(&dir, &name, &png(5)).unwrap();
            fs::write(dir.join(format!("{name}.type")), kind).unwrap();
            assert_eq!(read(&dir, &name), None, "{kind}");
        }
        write(&dir, "big", &png(5)).unwrap();
        fs::write(dir.join("big.bin"), vec![0u8; MAX_LOGO_BYTES + 1]).unwrap();
        assert_eq!(read(&dir, "big"), None);
        assert!(!dir.join("big.bin").exists() && !dir.join("big.type").exists());
        write(
            &dir,
            "upper",
            &("IMAGE/PNG".to_owned(), Bytes::from_static(b"x")),
        )
        .unwrap();
        assert!(read(&dir, "upper").is_some());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn evicts_strays_but_not_fresh_ones() {
        let dir = temp_dir("strays");
        write(&dir, "ok", &png(10)).unwrap();
        for stray in ["a.bin.1.tmp", "orphan.type", "old.tmp"] {
            fs::write(dir.join(stray), "x").unwrap();
        }
        let old = SystemTime::now() - Duration::from_secs(3600);
        for stray in ["orphan.type", "old.tmp"] {
            let file = fs::File::options()
                .write(true)
                .open(dir.join(stray))
                .unwrap();
            file.set_modified(old).unwrap();
        }
        evict(&dir, u64::MAX, 0).unwrap();
        let mut left: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, ["a.bin.1.tmp", "ok.bin", "ok.type"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn evicts_the_oldest_logos_down_to_the_target() {
        let dir = temp_dir("evict");
        let now = SystemTime::now();
        for i in 0..10u64 {
            let name = format!("{i:02}");
            write(&dir, &name, &png(1000)).unwrap();
            let age = Duration::from_secs(100 - i * 10);
            let file = fs::File::options()
                .write(true)
                .open(dir.join(format!("{name}.bin")))
                .unwrap();
            file.set_modified(now - age).unwrap();
        }
        // About 10 * 1009 bytes: under the cap nothing happens ...
        evict(&dir, 20_000, 5_000).unwrap();
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 20);
        // ... over it, the oldest go first.
        evict(&dir, 9_000, 5_000).unwrap();
        let left: Vec<_> = (0..10)
            .filter(|i| dir.join(format!("{i:02}.bin")).exists())
            .collect();
        assert_eq!(left, [6, 7, 8, 9]);
        assert!(!dir.join("00.type").exists());
        fs::remove_dir_all(&dir).unwrap();
    }
}
