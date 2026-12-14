//! Local stream proxy on 127.0.0.1. The web view plays `http://127.0.0.1:<port>/stream?...`
//! instead of the station URL, which
//! - makes plain `http:` streams playable from the app's secure origin (loopback is trusted),
//! - lets us ask for ICY metadata and strip it before the audio reaches the player,
//! - reports the current title ("now playing") through a callback.
//!
//! - plays HLS stations: playlists are rewritten so segments also come through here (`hls`),
//! - answers with CORS headers for the app itself, so the equalizer (Web Audio) may process it.
//!
//! Every request needs the random token of this run, so neither other programs nor web pages
//! in a browser can use the proxy.

use crate::hls::{is_playlist, rewrite_playlist, ProxyUrl};
use crate::icy::{stream_title, IcyDemuxer};
use crate::logo_store::LogoStore;
use bytes::Bytes;
use futures_util::future::{BoxFuture, FutureExt, Shared as SharedFuture};
use futures_util::StreamExt;
use http_body_util::{combinators::BoxBody, BodyExt, Full, StreamBody};
use hyper::body::Frame;
use hyper::header::{
    HeaderValue, ACCESS_CONTROL_ALLOW_HEADERS, ACCESS_CONTROL_ALLOW_METHODS,
    ACCESS_CONTROL_ALLOW_ORIGIN, CACHE_CONTROL, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE,
    ORIGIN, RANGE, VARY,
};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::convert::Infallible;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex, PoisonError, RwLock};
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::{mpsc, Semaphore};
use tokio::task::JoinHandle;

/// Logos larger than this are not proxied.
pub(crate) const MAX_LOGO_BYTES: usize = 1024 * 1024;
/// Logo downloads running at once.
const MAX_LOGO_DOWNLOADS: usize = 4;
const LOGO_CACHE_ENTRIES: usize = 300;
/// HLS playlists larger than this are rejected (real ones are a few KB).
const MAX_PLAYLIST_BYTES: usize = 512 * 1024;

/// Origins of the SysRadio web view (Windows, macOS/Linux, `pnpm dev`). Only these get CORS.
const APP_ORIGINS: [&str; 4] = [
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
    "http://localhost:1420",
];

/// "Now playing" changed for the stream started with `session`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleEvent {
    pub session: String,
    pub title: String,
}

pub type TitleSink = Arc<dyn Fn(TitleEvent) + Send + Sync>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyInfo {
    /// e.g. `http://127.0.0.1:51234`
    pub base: String,
    pub token: String,
}

struct Shared {
    base: String,
    token: String,
    /// Secret of this listener, answered on `/health`: proves that the program on the port is
    /// this one, not another that took the port after the system took it back.
    proof: String,
    http: reqwest::Client,
    /// Own client for logos: no revocation checks (see `tls::logo_client_builder`).
    logo_http: reqwest::Client,
    sink: TitleSink,
    logos: Arc<Mutex<LogoCache>>,
    /// Logos being fetched right now, so that parallel requests for one logo share one fetch.
    logo_fetches: Arc<Mutex<HashMap<String, LogoEntry>>>,
    /// Limits parallel logo downloads: a page of results asks for dozens at once, and each
    /// new HTTPS host costs a certificate check.
    logo_downloads: Arc<Semaphore>,
    /// Logos kept on disk between sessions (best effort).
    store: Arc<LogoStore>,
}

type LogoFetch = SharedFuture<BoxFuture<'static, Option<(String, Bytes)>>>;

/// A logo fetch in flight: the shared result, how many requests wait for it and a handle to
/// stop it when the last of them is gone.
struct LogoEntry {
    id: u64,
    fetch: LogoFetch,
    waiters: usize,
    abort: tokio::task::AbortHandle,
}

/// One request waiting for a logo fetch. When the last waiter goes away before the fetch is
/// done (client disconnected, or the task died), the fetch is aborted, which closes its
/// upstream connection and frees its download permit, and its map entry is removed.
struct LogoWaiter {
    fetches: Arc<Mutex<HashMap<String, LogoEntry>>>,
    key: String,
    id: u64,
}

impl Drop for LogoWaiter {
    fn drop(&mut self) {
        let mut fetches = self.fetches.lock().unwrap_or_else(|e| e.into_inner());
        // The id tells this fetch from a later one for the same logo.
        if let Some(entry) = fetches.get_mut(&self.key).filter(|e| e.id == self.id) {
            entry.waiters -= 1;
            if entry.waiters == 0 {
                entry.abort.abort();
                fetches.remove(&self.key);
            }
        }
    }
}

static LOGO_FETCH_IDS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[derive(Default)]
struct LogoCache {
    order: VecDeque<String>,
    entries: HashMap<String, (String, Bytes)>,
}

impl LogoCache {
    fn get(&self, url: &str) -> Option<(String, Bytes)> {
        self.entries.get(url).cloned()
    }

    fn put(&mut self, url: String, value: (String, Bytes)) {
        if self.entries.insert(url.clone(), value).is_none() {
            self.order.push_back(url);
        }
        while self.order.len() > LOGO_CACHE_ENTRIES {
            if let Some(old) = self.order.pop_front() {
                self.entries.remove(&old);
            }
        }
    }
}

/// Starts the proxy on a free loopback port and returns where it listens.
pub async fn start(user_agent: &str, sink: TitleSink) -> std::io::Result<ProxyInfo> {
    spawn_listener(user_agent, sink, Arc::default())
        .await
        .map(|(info, _, _)| info)
}

/// Binds a loopback port and serves it from a new task; the handle ends that task.
async fn spawn_listener(
    user_agent: &str,
    sink: TitleSink,
    store: Arc<LogoStore>,
) -> std::io::Result<(ProxyInfo, JoinHandle<()>, String)> {
    crate::init_tls();
    let listener = TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0))).await?;
    let port = listener.local_addr()?.port();
    let token = format!("{:032x}", rand::random::<u128>());
    let proof = format!("{:032x}", rand::random::<u128>());
    let http = crate::tls::client_builder()
        .user_agent(user_agent)
        .connect_timeout(Duration::from_secs(10))
        // A stalled stream ends the response; the player then reconnects.
        .read_timeout(Duration::from_secs(20))
        .build()
        .map_err(std::io::Error::other)?;
    let logo_http = crate::tls::logo_client_builder()
        .user_agent(user_agent)
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(std::io::Error::other)?;
    let base = format!("http://127.0.0.1:{port}");
    let shared = Arc::new(Shared {
        base: base.clone(),
        token: token.clone(),
        proof: proof.clone(),
        http,
        logo_http,
        sink,
        logos: Default::default(),
        logo_fetches: Default::default(),
        logo_downloads: Arc::new(Semaphore::new(MAX_LOGO_DOWNLOADS)),
        store,
    });
    let task = tokio::spawn(async move {
        loop {
            let (stream, _) = match listener.accept().await {
                Ok(conn) => conn,
                Err(e) => {
                    log::warn!("proxy accept failed: {e}");
                    tokio::time::sleep(Duration::from_millis(200)).await;
                    continue;
                }
            };
            let shared = shared.clone();
            tokio::spawn(async move {
                let service = service_fn(move |req| handle(shared.clone(), req));
                if let Err(e) = http1::Builder::new()
                    .serve_connection(TokioIo::new(stream), service)
                    .await
                {
                    log::debug!("proxy connection ended: {e}");
                }
            });
        }
    });
    Ok((ProxyInfo { base, token }, task, proof))
}

/// A proxy that can be revived. iOS may take back the listening sockets of a suspended app
/// (Apple TN2277); [`Proxy::ensure_alive`] then starts a new listener, possibly on another port
/// and with a new token. Everyone who holds the address (web view, native player) has to be
/// told about it.
pub struct Proxy {
    info: RwLock<ProxyInfo>,
    /// What `/health` of the current listener answers; see [`Shared::proof`].
    proof: RwLock<String>,
    user_agent: String,
    sink: TitleSink,
    /// Disk cache of logos; survives listener restarts.
    store: Arc<LogoStore>,
    /// The accept task; the lock also keeps two revivals from running at once.
    task: tokio::sync::Mutex<JoinHandle<()>>,
}

impl Proxy {
    pub async fn start(user_agent: &str, sink: TitleSink) -> std::io::Result<Proxy> {
        let store = Arc::<LogoStore>::default();
        let (info, task, proof) = spawn_listener(user_agent, sink.clone(), store.clone()).await?;
        Ok(Proxy {
            info: RwLock::new(info),
            proof: RwLock::new(proof),
            user_agent: user_agent.to_owned(),
            sink,
            store,
            task: tokio::sync::Mutex::new(task),
        })
    }

    /// Keeps fetched logos in `dir` from now on. The app calls this once its cache directory
    /// is known (the proxy starts before the app handle exists). Without it logos live in
    /// memory only.
    pub fn set_cache_dir(&self, dir: std::path::PathBuf) {
        self.store.set_dir(dir);
    }

    /// Where the proxy listens now.
    pub fn info(&self) -> ProxyInfo {
        self.info
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    /// Checks that our own listener still answers and starts a new one if not.
    /// Returns the new address after a restart, `None` when nothing changed.
    pub async fn ensure_alive(&self) -> std::io::Result<Option<ProxyInfo>> {
        let mut task = self.task.lock().await;
        if !task.is_finished() && self.answers().await {
            return Ok(None);
        }
        task.abort();
        let (info, fresh, proof) =
            spawn_listener(&self.user_agent, self.sink.clone(), self.store.clone()).await?;
        *task = fresh;
        *self.proof.write().unwrap_or_else(PoisonError::into_inner) = proof;
        *self.info.write().unwrap_or_else(PoisonError::into_inner) = info.clone();
        Ok(Some(info))
    }
}

impl Proxy {
    /// Asks the listener on our port for its proof (`/health`). A port that merely accepts
    /// connections is not enough: after the system took the socket back, another program may
    /// hold the port. Without the token the listener tells nothing.
    async fn answers(&self) -> bool {
        let info = self.info();
        let expected = self
            .proof
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        let Ok(client) = crate::tls::client_builder()
            .no_proxy()
            .timeout(Duration::from_secs(2))
            .build()
        else {
            return false;
        };
        let reply = async {
            let res = client
                .get(format!("{}/health?t={}", info.base, info.token))
                .send()
                .await
                .ok()?;
            if !res.status().is_success() {
                return None;
            }
            res.text().await.ok()
        }
        .await;
        reply.is_some_and(|text| tokens_match(&text, &expected))
    }
}

type Body = BoxBody<Bytes, Infallible>;

/// Compares tokens without stopping at the first differing byte, so response time does not
/// reveal how much of a guess was right (other apps on a phone can reach the loopback port).
/// Only the length may leak; it is fixed and public.
fn tokens_match(given: &str, expected: &str) -> bool {
    let (a, b) = (given.as_bytes(), expected.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    std::hint::black_box(a.iter().zip(b).fold(0u8, |diff, (x, y)| diff | (x ^ y))) == 0
}

fn plain(status: StatusCode, text: &'static str) -> Response<Body> {
    let mut res = Response::new(Full::new(Bytes::from_static(text.as_bytes())).boxed());
    *res.status_mut() = status;
    res.headers_mut().insert(
        CONTENT_TYPE,
        HeaderValue::from_static("text/plain; charset=utf-8"),
    );
    res
}

impl ProxyUrl for Shared {
    fn proxied(&self, kind: &str, target: &url::Url) -> String {
        let query = url::form_urlencoded::Serializer::new(String::new())
            .append_pair("t", &self.token)
            .append_pair("u", target.as_str())
            .finish();
        format!("{}/{kind}?{query}", self.base)
    }
}

/// The request's origin if it is the app itself.
fn app_origin(req: &Request<hyper::body::Incoming>) -> Option<HeaderValue> {
    let origin = req.headers().get(ORIGIN)?;
    APP_ORIGINS
        .iter()
        .any(|o| origin.as_bytes() == o.as_bytes())
        .then(|| origin.clone())
}

async fn handle(
    shared: Arc<Shared>,
    req: Request<hyper::body::Incoming>,
) -> Result<Response<Body>, Infallible> {
    let cors = app_origin(&req);
    let mut res = route(&shared, req).await;
    let headers = res.headers_mut();
    if let Some(origin) = cors {
        headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    }
    // On every response, also without an Origin: a plain `<img>` sends none, and a browser
    // would otherwise serve that cached answer (no CORS headers) to a later CORS-mode load of
    // the same URL, which then fails.
    headers.insert(VARY, HeaderValue::from_static("Origin"));
    Ok(res)
}

async fn route(shared: &Shared, req: Request<hyper::body::Incoming>) -> Response<Body> {
    if req.method() == Method::OPTIONS {
        // CORS preflight (HLS byte ranges send a Range header).
        let mut res = plain(StatusCode::NO_CONTENT, "");
        let headers = res.headers_mut();
        headers.insert(
            ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("GET, HEAD"),
        );
        headers.insert(
            ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("Range"),
        );
        return res;
    }
    if req.method() != Method::GET && req.method() != Method::HEAD {
        return plain(StatusCode::METHOD_NOT_ALLOWED, "method not allowed");
    }
    let params: HashMap<String, String> = req
        .uri()
        .query()
        .map(|q| {
            url::form_urlencoded::parse(q.as_bytes())
                .into_owned()
                .collect()
        })
        .unwrap_or_default();
    if !params
        .get("t")
        .is_some_and(|t| tokens_match(t, &shared.token))
    {
        return plain(StatusCode::FORBIDDEN, "invalid token");
    }
    if req.uri().path() == "/health" {
        let mut res = plain(StatusCode::OK, "");
        *res.body_mut() = Full::new(Bytes::from(shared.proof.clone())).boxed();
        res.headers_mut()
            .insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
        return res;
    }
    let Some(target) = params.get("u").and_then(|u| allowed_url(u)) else {
        return plain(StatusCode::BAD_REQUEST, "missing or unsupported url");
    };
    match req.uri().path() {
        "/stream" => {
            let session = params.get("s").cloned().unwrap_or_default();
            stream(shared, target, session).await
        }
        "/logo" => logo(shared, target).await,
        "/hls" => playlist(shared, target).await,
        "/seg" => {
            let range = req.headers().get(RANGE).cloned();
            segment(shared, target, range).await
        }
        _ => plain(StatusCode::NOT_FOUND, "not found"),
    }
}

/// An HLS playlist with every address pointing back at the proxy.
async fn playlist(shared: &Shared, target: url::Url) -> Response<Body> {
    let fetched = tokio::time::timeout(Duration::from_secs(10), async {
        let res = shared.http.get(target).send().await.ok()?;
        if !res.status().is_success() {
            return None;
        }
        let base = res.url().clone();
        let content_type = res
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_owned();
        let mut body = res.bytes_stream();
        let mut data = Vec::new();
        while let Some(chunk) = body.next().await {
            data.extend_from_slice(&chunk.ok()?);
            if data.len() > MAX_PLAYLIST_BYTES {
                return None;
            }
        }
        Some((base, content_type, data))
    })
    .await;
    let Ok(Some((base, content_type, data))) = fetched else {
        return plain(StatusCode::BAD_GATEWAY, "playlist unavailable");
    };
    if !is_playlist(&content_type, &data) {
        return plain(StatusCode::BAD_GATEWAY, "not a playlist");
    }
    let text = String::from_utf8_lossy(&data);
    let mut res =
        Response::new(Full::new(Bytes::from(rewrite_playlist(&text, &base, shared))).boxed());
    let headers = res.headers_mut();
    headers.insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/vnd.apple.mpegurl"),
    );
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

/// An HLS segment (or key, init section) passed through, byte ranges included.
async fn segment(shared: &Shared, target: url::Url, range: Option<HeaderValue>) -> Response<Body> {
    let mut request = shared.http.get(target);
    if let Some(range) = range {
        request = request.header(RANGE, range);
    }
    let upstream = match request.send().await {
        Ok(res) if res.status().is_success() => res,
        _ => return plain(StatusCode::BAD_GATEWAY, "segment unavailable"),
    };
    let status = upstream.status();
    let copied: Vec<_> = [CONTENT_TYPE, CONTENT_LENGTH, CONTENT_RANGE]
        .into_iter()
        .filter_map(|name| upstream.headers().get(&name).cloned().map(|v| (name, v)))
        .collect();
    let frames = upstream
        .bytes_stream()
        .take_while(|chunk| futures_util::future::ready(chunk.is_ok()))
        .filter_map(|chunk| futures_util::future::ready(chunk.ok()))
        .map(|bytes| Ok::<_, Infallible>(Frame::data(bytes)));
    let mut res = Response::new(BodyExt::boxed(StreamBody::new(frames)));
    *res.status_mut() = StatusCode::from_u16(status.as_u16()).unwrap_or(StatusCode::OK);
    for (name, value) in copied {
        if let Ok(value) = HeaderValue::from_bytes(value.as_bytes()) {
            res.headers_mut().insert(name, value);
        }
    }
    res
}

/// Only `http:` and `https:` targets are fetched.
fn allowed_url(raw: &str) -> Option<url::Url> {
    let url = url::Url::parse(raw).ok()?;
    matches!(url.scheme(), "http" | "https").then_some(url)
}

async fn stream(shared: &Shared, target: url::Url, session: String) -> Response<Body> {
    let upstream = match shared
        .http
        .get(target)
        .header("Icy-MetaData", "1")
        .send()
        .await
    {
        Ok(res) if res.status().is_success() => res,
        Ok(res) => {
            log::info!("stream answered {}", res.status());
            return plain(StatusCode::BAD_GATEWAY, "station answered with an error");
        }
        Err(e) => {
            log::info!("stream unreachable: {e}");
            return plain(StatusCode::BAD_GATEWAY, "station unreachable");
        }
    };
    let content_type = upstream
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .filter(|v| v.starts_with("audio/") || v.starts_with("application/ogg"))
        .unwrap_or("audio/mpeg")
        .to_owned();
    let metaint = upstream
        .headers()
        .get("icy-metaint")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<usize>().ok())
        .filter(|&n| n > 0);

    // Pump upstream into a small channel; when the player disconnects the receiver is dropped,
    // the send fails and the upstream connection is closed.
    let (tx, rx) = mpsc::channel::<Bytes>(16);
    let sink = shared.sink.clone();
    tokio::spawn(async move {
        let mut demux = metaint.map(IcyDemuxer::new);
        let mut body = upstream.bytes_stream();
        let mut last_title: Option<String> = None;
        while let Some(chunk) = body.next().await {
            let chunk = match chunk {
                Ok(chunk) => chunk,
                Err(e) => {
                    log::info!("stream interrupted: {e}");
                    break;
                }
            };
            let audio = match demux.as_mut() {
                None => chunk,
                Some(demux) => {
                    let mut audio = Vec::with_capacity(chunk.len());
                    for block in demux.feed(&chunk, &mut audio) {
                        if let Some(title) = stream_title(&block) {
                            if last_title.as_ref() != Some(&title) {
                                last_title = Some(title.clone());
                                sink(TitleEvent {
                                    session: session.clone(),
                                    title,
                                });
                            }
                        }
                    }
                    Bytes::from(audio)
                }
            };
            if !audio.is_empty() && tx.send(audio).await.is_err() {
                break;
            }
        }
    });

    let frames = futures_util::stream::unfold(rx, |mut rx| async move {
        rx.recv()
            .await
            .map(|bytes| (Ok::<_, Infallible>(Frame::data(bytes)), rx))
    });
    let mut res = Response::new(BodyExt::boxed(StreamBody::new(frames)));
    let headers = res.headers_mut();
    if let Ok(value) = HeaderValue::from_str(&content_type) {
        headers.insert(CONTENT_TYPE, value);
    }
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

async fn logo(shared: &Shared, target: url::Url) -> Response<Body> {
    let key = target.to_string();
    let cached = shared.logos.lock().unwrap().get(&key);
    let (content_type, bytes) = match cached {
        Some(hit) => hit,
        None => match shared.store.get(&key).await {
            Some(value) => {
                shared.logos.lock().unwrap().put(key, value.clone());
                value
            }
            None => match fetch_logo_once(shared, key, target).await {
                Some(value) => value,
                None => return plain(StatusCode::NOT_FOUND, "no logo"),
            },
        },
    };
    let Ok(content_type) = HeaderValue::from_str(&content_type) else {
        return plain(StatusCode::NOT_FOUND, "no logo");
    };
    let mut res = Response::new(Full::new(bytes).boxed());
    let headers = res.headers_mut();
    headers.insert(CONTENT_TYPE, content_type);
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("max-age=86400"));
    headers.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    res
}

/// Parallel requests for one logo wait for the same fetch. The fetch cleans up after itself
/// (also when it fails, so that a later request tries again) and fills both caches. When every
/// request waiting for it is gone, it is aborted (see [`LogoWaiter`]).
/// It must be called inside the runtime (the fetch is spawned).
async fn fetch_logo_once(
    shared: &Shared,
    key: String,
    target: url::Url,
) -> Option<(String, Bytes)> {
    let (fetch, _waiter) = {
        let mut fetches = shared.logo_fetches.lock().unwrap();
        let entry = fetches.entry(key.clone()).or_insert_with(|| {
            let id = LOGO_FETCH_IDS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let (http, downloads) = (shared.logo_http.clone(), shared.logo_downloads.clone());
            let (logos, store) = (shared.logos.clone(), shared.store.clone());
            let map = shared.logo_fetches.clone();
            let task_key = key.clone();
            // A task of its own, so that waiters coming and going do not cancel it; it takes
            // its permit itself, so aborting it releases the permit.
            let handle = tokio::spawn(async move {
                let value = fetch_logo_limited(&http, &downloads, target).await;
                if let Some(value) = &value {
                    logos.lock().unwrap().put(task_key.clone(), value.clone());
                    let (store, key, saved) = (store, task_key.clone(), value.clone());
                    tokio::spawn(async move { store.put(&key, saved).await });
                }
                let mut map = map.lock().unwrap_or_else(|e| e.into_inner());
                if map.get(&task_key).is_some_and(|e| e.id == id) {
                    map.remove(&task_key);
                }
                value
            });
            let abort = handle.abort_handle();
            LogoEntry {
                id,
                fetch: async move { handle.await.ok().flatten() }.boxed().shared(),
                waiters: 0,
                abort,
            }
        });
        entry.waiters += 1;
        let waiter = LogoWaiter {
            fetches: shared.logo_fetches.clone(),
            key,
            id: entry.id,
        };
        (entry.fetch.clone(), waiter)
    };
    fetch.await
}

async fn fetch_logo_limited(
    http: &reqwest::Client,
    downloads: &Semaphore,
    target: url::Url,
) -> Option<(String, Bytes)> {
    let _permit = downloads.acquire().await.ok()?;
    // One deadline for headers and body: a host that trickles bytes must not keep a permit.
    tokio::time::timeout(Duration::from_secs(15), fetch_logo(http, target))
        .await
        .ok()?
}

async fn fetch_logo(http: &reqwest::Client, target: url::Url) -> Option<(String, Bytes)> {
    let res = tokio::time::timeout(Duration::from_secs(10), http.get(target).send())
        .await
        .ok()?
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let content_type = res.headers().get(CONTENT_TYPE)?.to_str().ok()?.to_owned();
    // SVG could carry scripts; raster formats only.
    if !crate::logo_store::is_raster_image(&content_type) {
        return None;
    }
    if res
        .content_length()
        .is_some_and(|n| n as usize > MAX_LOGO_BYTES)
    {
        return None;
    }
    let mut body = res.bytes_stream();
    let mut data = Vec::new();
    while let Some(chunk) = tokio::time::timeout(Duration::from_secs(10), body.next())
        .await
        .ok()?
    {
        data.extend_from_slice(&chunk.ok()?);
        if data.len() > MAX_LOGO_BYTES {
            return None;
        }
    }
    Some((content_type, Bytes::from(data)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// A fake station: answers every request with `head` and `body`, then closes.
    async fn fake_station(head: &'static str, body: Vec<u8>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            loop {
                let (mut sock, _) = listener.accept().await.unwrap();
                let body = body.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 2048];
                    let _ = sock.read(&mut buf).await;
                    let _ = sock.write_all(head.as_bytes()).await;
                    let _ = sock.write_all(&body).await;
                });
            }
        });
        format!("http://{addr}/live")
    }

    fn collecting_sink() -> (TitleSink, Arc<Mutex<Vec<TitleEvent>>>) {
        let events = Arc::new(Mutex::new(Vec::new()));
        let store = events.clone();
        (Arc::new(move |e| store.lock().unwrap().push(e)), events)
    }

    fn proxied(info: &ProxyInfo, path: &str, target: &str, token: &str) -> String {
        let query = url::form_urlencoded::Serializer::new(String::new())
            .append_pair("t", token)
            .append_pair("s", "session-1")
            .append_pair("u", target)
            .finish();
        format!("{}{path}?{query}", info.base)
    }

    #[tokio::test]
    async fn strips_metadata_and_reports_titles() {
        let mut body = b"abcd".to_vec();
        let meta = b"StreamTitle='Artist - Song';";
        let mut block = meta.to_vec();
        block.resize(32, 0);
        body.push(2);
        body.extend(block);
        body.extend(b"efgh");
        body.push(0);
        let station = fake_station(
            "HTTP/1.0 200 OK\r\nContent-Type: audio/aacp\r\nicy-metaint: 4\r\n\r\n",
            body,
        )
        .await;
        let (sink, events) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        let res = reqwest::get(proxied(&info, "/stream", &station, &info.token))
            .await
            .unwrap();
        assert_eq!(res.status(), 200);
        assert_eq!(res.headers()[CONTENT_TYPE], "audio/aacp");
        assert_eq!(&res.bytes().await.unwrap()[..], b"abcdefgh");
        assert_eq!(
            *events.lock().unwrap(),
            [TitleEvent {
                session: "session-1".into(),
                title: "Artist - Song".into()
            }]
        );
    }

    #[tokio::test]
    async fn passes_streams_without_metadata_through() {
        let station = fake_station(
            "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n",
            b"rawaudio".to_vec(),
        )
        .await;
        let (sink, events) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        let res = reqwest::get(proxied(&info, "/stream", &station, &info.token))
            .await
            .unwrap();
        assert_eq!(res.headers()[CONTENT_TYPE], "audio/mpeg");
        assert_eq!(&res.bytes().await.unwrap()[..], b"rawaudio");
        assert!(events.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn limits_parallel_logo_downloads() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let now = Arc::new(AtomicUsize::new(0));
        let max = Arc::new(AtomicUsize::new(0));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let (n, m) = (now.clone(), max.clone());
        tokio::spawn(async move {
            loop {
                let (mut sock, _) = listener.accept().await.unwrap();
                let (n, m) = (n.clone(), m.clone());
                tokio::spawn(async move {
                    let c = n.fetch_add(1, Ordering::SeqCst) + 1;
                    m.fetch_max(c, Ordering::SeqCst);
                    let mut buf = [0u8; 2048];
                    let _ = sock.read(&mut buf).await;
                    tokio::time::sleep(Duration::from_millis(150)).await;
                    let _ = sock
                        .write_all(
                            b"HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 1\r\nConnection: close\r\n\r\nx",
                        )
                        .await;
                    n.fetch_sub(1, Ordering::SeqCst);
                });
            }
        });
        let (sink, _) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        let requests: Vec<_> = (0..10)
            .map(|i| {
                let url = proxied(
                    &info,
                    "/logo",
                    &format!("http://{addr}/{i}.png"),
                    &info.token,
                );
                tokio::spawn(async move { reqwest::get(url).await.unwrap().status() })
            })
            .collect();
        for r in requests {
            assert_eq!(r.await.unwrap(), 200);
        }
        let max = max.load(Ordering::SeqCst);
        assert!((2..=MAX_LOGO_DOWNLOADS).contains(&max), "max {max}");
    }

    #[tokio::test]
    async fn parallel_requests_for_one_logo_fetch_it_once() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let fetches = Arc::new(AtomicUsize::new(0));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let counter = fetches.clone();
        tokio::spawn(async move {
            loop {
                let (mut sock, _) = listener.accept().await.unwrap();
                let counter = counter.clone();
                tokio::spawn(async move {
                    counter.fetch_add(1, Ordering::SeqCst);
                    let mut buf = [0u8; 2048];
                    let _ = sock.read(&mut buf).await;
                    tokio::time::sleep(Duration::from_millis(300)).await;
                    let _ = sock
                        .write_all(
                            b"HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 4\r\nConnection: close\r\n\r\n\x89PNG",
                        )
                        .await;
                });
            }
        });
        let (sink, _) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        let url = proxied(
            &info,
            "/logo",
            &format!("http://{addr}/one.png"),
            &info.token,
        );
        let requests: Vec<_> = (0..5)
            .map(|_| {
                let url = url.clone();
                tokio::spawn(async move {
                    let res = reqwest::get(url).await.unwrap();
                    (res.status(), res.bytes().await.unwrap())
                })
            })
            .collect();
        for r in requests {
            let (status, body) = r.await.unwrap();
            assert_eq!(status, 200);
            assert_eq!(&body[..], b"\x89PNG");
        }
        assert_eq!(fetches.load(Ordering::SeqCst), 1);
    }

    /// Answers `/slow*` after a pause and everything else at once; the first request for
    /// `/flaky` gets a 500. Returns the address.
    async fn logo_server() -> std::net::SocketAddr {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let flaky = Arc::new(AtomicUsize::new(0));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            loop {
                let (mut sock, _) = listener.accept().await.unwrap();
                let flaky = flaky.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 2048];
                    let n = sock.read(&mut buf).await.unwrap_or(0);
                    let request = String::from_utf8_lossy(&buf[..n]).into_owned();
                    if request.contains("GET /slow") {
                        tokio::time::sleep(Duration::from_millis(600)).await;
                    }
                    let head: &[u8] = if request.contains("GET /flaky")
                        && flaky.fetch_add(1, Ordering::SeqCst) == 0
                    {
                        b"HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                    } else {
                        b"HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 4\r\nConnection: close\r\n\r\n\x89PNG"
                    };
                    let _ = sock.write_all(head).await;
                });
            }
        });
        addr
    }

    #[tokio::test]
    async fn abandoned_logo_requests_do_not_block_later_ones() {
        let addr = logo_server().await;
        let (sink, _) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        // More abandoned fetches than permits; each client gives up at once.
        for i in 0..MAX_LOGO_DOWNLOADS + 1 {
            let url = proxied(
                &info,
                "/logo",
                &format!("http://{addr}/slow{i}.png"),
                &info.token,
            );
            let _ = tokio::time::timeout(Duration::from_millis(50), reqwest::get(url)).await;
        }
        let url = proxied(
            &info,
            "/logo",
            &format!("http://{addr}/fast.png"),
            &info.token,
        );
        let res = tokio::time::timeout(Duration::from_secs(5), reqwest::get(url))
            .await
            .expect("a new logo request must not hang")
            .unwrap();
        assert_eq!(res.status(), 200);
    }

    #[tokio::test]
    async fn a_failed_logo_fetch_can_be_retried() {
        let addr = logo_server().await;
        let (sink, _) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        let url = proxied(
            &info,
            "/logo",
            &format!("http://{addr}/flaky.png"),
            &info.token,
        );
        assert_eq!(reqwest::get(&url).await.unwrap().status(), 404);
        let res = reqwest::get(&url).await.unwrap();
        assert_eq!(res.status(), 200);
        assert_eq!(&res.bytes().await.unwrap()[..], b"\x89PNG");
    }

    /// Upstream that never answers `/hang*`: counts the requests it got and the connections
    /// the proxy has closed since (seen as end of stream). Everything else is answered at once.
    async fn hanging_server() -> (
        std::net::SocketAddr,
        Arc<std::sync::atomic::AtomicUsize>,
        Arc<std::sync::atomic::AtomicUsize>,
    ) {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let (received, closed) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let (r, c) = (received.clone(), closed.clone());
        tokio::spawn(async move {
            loop {
                let (mut sock, _) = listener.accept().await.unwrap();
                let (r, c) = (r.clone(), c.clone());
                tokio::spawn(async move {
                    let mut buf = [0u8; 2048];
                    let n = sock.read(&mut buf).await.unwrap_or(0);
                    if String::from_utf8_lossy(&buf[..n]).contains("GET /hang") {
                        r.fetch_add(1, Ordering::SeqCst);
                        // Returns at end of stream or error, i.e. when the proxy hangs up.
                        while sock.read(&mut buf).await.is_ok_and(|n| n > 0) {}
                        c.fetch_add(1, Ordering::SeqCst);
                    } else {
                        let _ = sock
                            .write_all(
                                b"HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 4\r\nConnection: close\r\n\r\n\x89PNG",
                            )
                            .await;
                    }
                });
            }
        });
        (addr, received, closed)
    }

    async fn wait_for(counter: &std::sync::atomic::AtomicUsize, at_least: usize) {
        for _ in 0..100 {
            if counter.load(std::sync::atomic::Ordering::SeqCst) >= at_least {
                return;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("counter stayed below {at_least}");
    }

    #[tokio::test]
    async fn dropping_every_waiter_aborts_the_upstream_fetch() {
        let (addr, received, closed) = hanging_server().await;
        let (sink, _) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        // More hanging fetches than permits (the extra ones wait for a permit), all abandoned
        // after the first batch reached the upstream.
        let clients: Vec<_> = (0..MAX_LOGO_DOWNLOADS + 2)
            .map(|i| {
                let url = proxied(
                    &info,
                    "/logo",
                    &format!("http://{addr}/hang{i}.png"),
                    &info.token,
                );
                tokio::spawn(async move { reqwest::get(url).await })
            })
            .collect();
        wait_for(&received, MAX_LOGO_DOWNLOADS).await;
        for c in &clients {
            c.abort();
        }
        // Without the abort the connections would stay open for up to 10 s.
        wait_for(&closed, MAX_LOGO_DOWNLOADS).await;
        // The permits are free again.
        let url = proxied(
            &info,
            "/logo",
            &format!("http://{addr}/fast.png"),
            &info.token,
        );
        let res = tokio::time::timeout(Duration::from_secs(2), reqwest::get(url))
            .await
            .expect("permits must be released by the abort")
            .unwrap();
        assert_eq!(res.status(), 200);
        // The aborted fetches never started the waiting ones.
        assert_eq!(
            received.load(std::sync::atomic::Ordering::SeqCst),
            MAX_LOGO_DOWNLOADS
        );
    }

    #[tokio::test]
    async fn one_waiter_leaving_does_not_stop_the_fetch_of_the_other() {
        let addr = logo_server().await;
        let (sink, _) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        let url = proxied(
            &info,
            "/logo",
            &format!("http://{addr}/slow-shared.png"),
            &info.token,
        );
        let leaving = tokio::spawn(reqwest::get(url.clone()));
        let staying = tokio::spawn(reqwest::get(url));
        tokio::time::sleep(Duration::from_millis(200)).await;
        leaving.abort();
        let res = staying.await.unwrap().unwrap();
        assert_eq!(res.status(), 200);
        assert_eq!(&res.bytes().await.unwrap()[..], b"\x89PNG");
    }

    #[tokio::test]
    async fn every_response_says_vary_origin_even_without_an_origin() {
        let png = fake_station("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 4\r\nConnection: close\r\n\r\n", b"\x89PNG".to_vec()).await;
        let (sink, _) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        let logo = reqwest::get(proxied(&info, "/logo", &png, &info.token))
            .await
            .unwrap();
        assert_eq!(logo.status(), 200);
        assert_eq!(logo.headers()[VARY], "Origin");
        assert!(logo.headers().get(ACCESS_CONTROL_ALLOW_ORIGIN).is_none());
        let refused = reqwest::get(proxied(&info, "/logo", &png, "wrong"))
            .await
            .unwrap();
        assert_ne!(refused.status(), 200);
        assert_eq!(refused.headers()[VARY], "Origin");
    }

    #[test]
    fn compares_tokens_exactly() {
        let token = "0123456789abcdef0123456789abcdef";
        assert!(tokens_match(token, token));
        assert!(!tokens_match("", token));
        assert!(!tokens_match(&token[..31], token));
        assert!(!tokens_match(&format!("{token}0"), token));
        // A difference in the first and in the last byte are both found.
        assert!(!tokens_match("x123456789abcdef0123456789abcdef", token));
        assert!(!tokens_match("0123456789abcdef0123456789abcdex", token));
    }

    #[tokio::test]
    async fn rejects_wrong_token_and_foreign_schemes() {
        let (sink, _) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        let wrong = reqwest::get(proxied(&info, "/stream", "http://example.org/", "nope")).await;
        assert_eq!(wrong.unwrap().status(), 403);
        for target in ["file:///etc/passwd", "javascript:alert(1)", "not a url"] {
            let res = reqwest::get(proxied(&info, "/stream", target, &info.token))
                .await
                .unwrap();
            assert_eq!(res.status(), 400, "{target}");
        }
    }

    #[tokio::test]
    async fn reports_unreachable_stations_as_bad_gateway() {
        let (sink, _) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        // Port 9 (discard) on loopback is closed on CI machines and developer laptops.
        let res = reqwest::get(proxied(
            &info,
            "/stream",
            "http://127.0.0.1:9/",
            &info.token,
        ))
        .await
        .unwrap();
        assert_eq!(res.status(), 502);
    }

    #[tokio::test]
    async fn serves_raster_logos_but_not_svg() {
        let png = fake_station("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 4\r\nConnection: close\r\n\r\n", b"\x89PNG".to_vec()).await;
        let svg = fake_station("HTTP/1.1 200 OK\r\nContent-Type: image/svg+xml\r\nContent-Length: 6\r\nConnection: close\r\n\r\n", b"<svg/>".to_vec()).await;
        let (sink, _) = collecting_sink();
        let info = start("test", sink).await.unwrap();
        let res = reqwest::get(proxied(&info, "/logo", &png, &info.token))
            .await
            .unwrap();
        assert_eq!(res.status(), 200);
        assert_eq!(&res.bytes().await.unwrap()[..], b"\x89PNG");
        let res = reqwest::get(proxied(&info, "/logo", &svg, &info.token))
            .await
            .unwrap();
        assert_eq!(res.status(), 404);
    }

    #[tokio::test]
    async fn ensure_alive_leaves_a_healthy_listener_alone() {
        let (sink, _) = collecting_sink();
        let proxy = Proxy::start("test", sink).await.unwrap();
        let before = proxy.info();
        assert!(proxy.ensure_alive().await.unwrap().is_none());
        assert_eq!(proxy.info().base, before.base);
        assert_eq!(proxy.info().token, before.token);
    }

    #[tokio::test]
    async fn ensure_alive_restarts_a_listener_the_system_took_back() {
        let (sink, _) = collecting_sink();
        let proxy = Proxy::start("test", sink).await.unwrap();
        let old = proxy.info();
        // iOS closes the socket of a suspended app; ending the accept task has the same effect.
        {
            let task = proxy.task.lock().await;
            task.abort();
            while !task.is_finished() {
                tokio::task::yield_now().await;
            }
        }
        // Give the runtime a moment to drop the listener together with the task.
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(
            reqwest::get(proxied(&old, "/stream", "http://example.org/", &old.token))
                .await
                .is_err()
        );

        let fresh = proxy
            .ensure_alive()
            .await
            .unwrap()
            .expect("the proxy must have been restarted");
        assert_eq!(fresh.base, proxy.info().base);
        assert_ne!(fresh.token, old.token, "a restart brings a new token");
        // The new address answers: a valid token with a foreign scheme is a 400, the old token a 403.
        let res = reqwest::get(proxied(&fresh, "/stream", "file:///x", &fresh.token))
            .await
            .unwrap();
        assert_eq!(res.status(), 400);
        let res = reqwest::get(proxied(&fresh, "/stream", "file:///x", &old.token))
            .await
            .unwrap();
        assert_eq!(res.status(), 403);
        // And now it is healthy again.
        assert!(proxy.ensure_alive().await.unwrap().is_none());
    }

    #[tokio::test]
    async fn health_answers_only_with_the_token() {
        let (sink, _) = collecting_sink();
        let proxy = Proxy::start("test", sink).await.unwrap();
        let info = proxy.info();
        let proof = proxy.proof.read().unwrap().clone();
        let res = reqwest::get(format!("{}/health?t={}", info.base, info.token))
            .await
            .unwrap();
        assert_eq!(res.status(), 200);
        assert_eq!(res.text().await.unwrap(), proof);
        for url in [
            format!("{}/health", info.base),
            format!("{}/health?t=wrong", info.base),
        ] {
            let res = reqwest::get(url).await.unwrap();
            assert_eq!(res.status(), 403);
            assert!(!res.text().await.unwrap().contains(&proof));
        }
    }

    #[tokio::test]
    async fn ensure_alive_restarts_when_a_foreign_listener_took_the_port() {
        let (sink, _) = collecting_sink();
        let proxy = Proxy::start("test", sink).await.unwrap();
        let old = proxy.info();
        {
            let task = proxy.task.lock().await;
            task.abort();
            while !task.is_finished() {
                tokio::task::yield_now().await;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
        // Another program grabs the port and answers every request with 200 and some text.
        let port: u16 = old.base.rsplit(':').next().unwrap().parse().unwrap();
        let foreign = TcpListener::bind(("127.0.0.1", port))
            .await
            .expect("the port is free after the task ended");
        let squatter = tokio::spawn(async move {
            loop {
                let Ok((mut conn, _)) = foreign.accept().await else {
                    break;
                };
                tokio::spawn(async move {
                    use tokio::io::{AsyncReadExt, AsyncWriteExt};
                    let mut buf = [0u8; 1024];
                    let _ = conn.read(&mut buf).await;
                    let _ = conn
                        .write_all(
                            b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok",
                        )
                        .await;
                });
            }
        });
        let fresh = proxy.ensure_alive().await.unwrap();
        squatter.abort();
        let fresh = fresh.expect("a foreign listener is not the proxy");
        assert_ne!(fresh.base, old.base);
        assert!(proxy.ensure_alive().await.unwrap().is_none());
    }
}
