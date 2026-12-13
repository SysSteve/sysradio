//! Networking core of SysRadio, kept free of Tauri so it can be tested on any machine.

pub mod directory;
pub mod hls;
pub mod icy;
mod logo_store;
pub mod proxy;
pub mod release;
pub mod resolve;
pub mod tls;

/// Installs the TLS crypto provider (ring). Call once at startup, before any request.
pub fn init_tls() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}
