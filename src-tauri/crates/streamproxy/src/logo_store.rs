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
use std::sync::{Mutex, OnceLock, PoisonError};
use std::time::{Duration, SystemTime};

/// Above this size the oldest logos are deleted ...
const CAP_BYTES: u64 = 20 * 1024 * 1024;
/// ... until the cache is down to this size.
const TARGET_BYTES: u64 = 16 * 1024 * 1024;

/// A logo not used for this long is not served and is deleted by the next eviction.
const MAX_AGE: Duration = Duration::from_secs(30 * 86_400);

/// Running size of the cache directory, so that saving does not have to scan it.
#[derive(Default)]
struct Usage {
    /// Whether `bytes` was measured (once, at the first save; again after a failed write).
    measured: bool,
    bytes: u64,
}

pub struct LogoStore {
    dir: OnceLock<PathBuf>,
    usage: Mutex<Usage>,
    cap: u64,
    target: u64,
    /// How often the directory was scanned for eviction (tests only).
    #[cfg(test)]
    evictions: std::sync::atomic::AtomicUsize,
}

impl Default for LogoStore {
    fn default() -> Self {
        Self::with_limits(CAP_BYTES, TARGET_BYTES)
    }
}

impl LogoStore {
    fn with_limits(cap: u64, target: u64) -> Self {
        Self {
            dir: OnceLock::new(),
            usage: Mutex::default(),
            cap,
            target,
            #[cfg(test)]
            evictions: Default::default(),
        }
    }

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
    pub async fn put(self: &std::sync::Arc<Self>, url: &str, value: (String, Bytes)) {
        let Some(dir) = self.dir.get().cloned() else {
            return;
        };
        let name = file_name(url);
        let store = self.clone();
        let result = tokio::task::spawn_blocking(move || store.save(&dir, &name, &value)).await;
        match result {
            Ok(Ok(())) => {}
            Ok(Err(e)) => log::debug!("logo cache write failed: {e}"),
            Err(e) => log::debug!("logo cache task failed: {e}"),
        }
    }

    /// Writes one logo and counts it; scans the directory only once the cap is exceeded.
    fn save(&self, dir: &Path, name: &str, value: &(String, Bytes)) -> std::io::Result<()> {
        // The lock also keeps saves in order, which the counter needs.
        let mut usage = self.usage.lock().unwrap_or_else(PoisonError::into_inner);
        if !usage.measured {
            usage.bytes = dir_size(dir);
            usage.measured = true;
        }
        // An overwrite replaces the old files; they must not be counted twice.
        let old = pair_size(dir, name);
        if let Err(e) = write(dir, name, value) {
            // Unknown what is left behind (a temporary file, one of the two files): measure anew.
            usage.measured = false;
            return Err(e);
        }
        usage.bytes = usage.bytes.saturating_sub(old) + pair_size(dir, name);
        if usage.bytes > self.cap {
            #[cfg(test)]
            self.evictions
                .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            usage.bytes = evict(dir, self.cap, self.target)?;
        }
        Ok(())
    }
}

fn pair_size(dir: &Path, name: &str) -> u64 {
    ["bin", "type"]
        .iter()
        .filter_map(|ext| fs::metadata(dir.join(format!("{name}.{ext}"))).ok())
        .map(|m| m.len())
        .sum()
}

fn dir_size(dir: &Path) -> u64 {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.metadata().ok())
        .map(|m| m.len())
        .sum()
}

/// Whether `modified` is older than `MAX_AGE`. A time in the future (the clock went back)
/// counts as fresh.
fn is_stale(modified: SystemTime, now: SystemTime) -> bool {
    now.duration_since(modified).is_ok_and(|age| age > MAX_AGE)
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
    let meta = fs::metadata(&path).ok()?;
    // The age counts from the save (`.type` is never touched on reads), so a logo that is used
    // every day still gets replaced. An unreadable time counts as fresh, as in `evict`.
    let saved = fs::metadata(dir.join(format!("{name}.type")))
        .and_then(|m| m.modified())
        .ok();
    if saved.is_some_and(|m| is_stale(m, SystemTime::now())) {
        return None;
    }
    if meta.len() > MAX_LOGO_BYTES as u64 {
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

/// Deletes files that are not part of a complete logo and logos older than `MAX_AGE`, then the
/// least recently used logos once the pairs add up to more than `cap`, until at most `target`
/// bytes remain. Returns the bytes left in complete logos.
fn evict(dir: &Path, cap: u64, target: u64) -> std::io::Result<u64> {
    let now = SystemTime::now();
    // (last use, name, total size of the logo's files, time of the save)
    let mut logos: Vec<(SystemTime, String, u64, Option<SystemTime>)> = Vec::new();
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
            logos.push((
                modified,
                name.to_owned(),
                meta.len() + side.len(),
                side.modified().ok(),
            ));
        }
    }
    logos.sort();
    // Stale: saved more than `MAX_AGE` ago (an unreadable time counts as fresh, as in `read`).
    for (_, name, size, saved) in &logos {
        if saved.is_some_and(|m| is_stale(m, now)) {
            remove_logo(dir, name);
            total = total.saturating_sub(*size);
        }
    }
    logos.retain(|(.., saved)| !saved.is_some_and(|m| is_stale(m, now)));
    if total <= cap {
        return Ok(total);
    }
    for (_, name, size, _) in logos {
        if total <= target {
            break;
        }
        remove_logo(dir, &name);
        total = total.saturating_sub(size);
    }
    Ok(total)
}

fn remove_logo(dir: &Path, name: &str) {
    let _ = fs::remove_file(dir.join(format!("{name}.bin")));
    let _ = fs::remove_file(dir.join(format!("{name}.type")));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::Ordering;
    use std::sync::Arc;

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
        let first = Arc::new(LogoStore::default());
        first.set_dir(dir.clone());
        first.put("https://a.example/x.png", png(10)).await;
        let second = Arc::new(LogoStore::default());
        second.set_dir(dir.clone());
        assert_eq!(second.get("https://a.example/x.png").await, Some(png(10)));
        assert_eq!(second.get("https://a.example/y.png").await, None);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn never_writes_non_images() {
        let dir = temp_dir("nonimage");
        let store = Arc::new(LogoStore::default());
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

    #[test]
    fn stale_logos_older_than_thirty_days_are_not_served() {
        let dir = temp_dir("stale");
        write(&dir, "old", &png(10)).unwrap();
        write(&dir, "fresh", &png(10)).unwrap();
        write(&dir, "future", &png(10)).unwrap();
        let set = |name: &str, time: SystemTime| {
            fs::File::options()
                .write(true)
                .open(dir.join(format!("{name}.type")))
                .unwrap()
                .set_modified(time)
                .unwrap();
        };
        let now = SystemTime::now();
        set("old", now - MAX_AGE - Duration::from_secs(3600));
        set("fresh", now - MAX_AGE + Duration::from_secs(3600));
        // A clock that went back: not stale, no panic.
        set("future", now + Duration::from_secs(86_400));
        assert_eq!(read(&dir, "old"), None);
        assert!(read(&dir, "fresh").is_some());
        assert!(read(&dir, "future").is_some());
        // The stale files stay until the next eviction removes them, even under the cap.
        assert!(dir.join("old.bin").exists());
        evict(&dir, u64::MAX, 0).unwrap();
        assert!(!dir.join("old.bin").exists() && !dir.join("old.type").exists());
        assert!(dir.join("fresh.bin").exists() && dir.join("future.bin").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn age_counts_from_the_save_not_from_the_last_use() {
        let dir = temp_dir("age");
        write(&dir, "daily", &png(10)).unwrap();
        let old = SystemTime::now() - MAX_AGE - Duration::from_secs(3600);
        fs::File::options()
            .write(true)
            .open(dir.join("daily.type"))
            .unwrap()
            .set_modified(old)
            .unwrap();
        // Used just now (fresh .bin time), saved 31 days ago.
        assert_eq!(read(&dir, "daily"), None);
        fs::File::options()
            .write(true)
            .open(dir.join("daily.bin"))
            .unwrap()
            .set_modified(SystemTime::now())
            .unwrap();
        assert_eq!(read(&dir, "daily"), None);
        evict(&dir, u64::MAX, 0).unwrap();
        assert!(!dir.join("daily.bin").exists() && !dir.join("daily.type").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn saving_does_not_scan_the_directory_until_the_cap_is_near() {
        let dir = temp_dir("lazy");
        let store = Arc::new(LogoStore::with_limits(10_000, 5_000));
        store.set_dir(dir.clone());
        for i in 0..5 {
            store
                .put(&format!("https://a.example/{i}"), png(1000))
                .await;
        }
        // The same logo again and again is an overwrite, not growth.
        for _ in 0..10 {
            store.put("https://a.example/0", png(1000)).await;
        }
        assert_eq!(store.evictions.load(Ordering::SeqCst), 0);
        for i in 5..12 {
            store
                .put(&format!("https://a.example/{i}"), png(1000))
                .await;
        }
        assert_eq!(store.evictions.load(Ordering::SeqCst), 1);
        assert!(dir_size(&dir) <= 5_000 + 2 * 1009);
        // The counter follows the eviction: the next save does not scan again.
        store.put("https://a.example/99", png(1000)).await;
        assert_eq!(store.evictions.load(Ordering::SeqCst), 1);
        fs::remove_dir_all(&dir).unwrap();
    }
}
