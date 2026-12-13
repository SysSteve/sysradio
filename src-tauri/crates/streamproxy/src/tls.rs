//! TLS setup shared by every HTTP client of the proxy.
//!
//! On Android, certificates are checked by the platform verifier, which calls into the JVM's
//! `CertPathValidator` with revocation checking (kept on deliberately). Without OCSP the JVM
//! downloads the CA's CRL and parses it on the Java heap; a large list takes tens of
//! megabytes once parsed. Many handshakes at once (a page of station logos from different
//! hosts) parse the same list in parallel and exhaust the heap, so Android verifies one
//! certificate chain at a time. Other targets keep reqwest's default TLS setup.

#[cfg(any(target_os = "android", test))]
use std::path::Path;
#[cfg(target_os = "android")]
use std::sync::{Arc, OnceLock};
use std::sync::{Mutex, PoisonError};

use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
#[cfg(any(target_os = "android", test))]
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
#[cfg(any(target_os = "android", test))]
use rustls::RootCertStore;
use rustls::{DigitallySignedStruct, DistinguishedName, Error, SignatureScheme};

/// Wraps a certificate verifier so that only one `verify_server_cert` call runs at a time in
/// the whole process (one CRL parse at a time on Android, see the module docs). The other
/// methods are pure computation and delegate without the lock.
#[derive(Debug)]
pub struct Serialized<V> {
    inner: V,
}

/// Process-wide: all clients, and all their connections, share the one lock.
static VERIFY_LOCK: Mutex<()> = Mutex::new(());

impl<V> Serialized<V> {
    pub fn new(inner: V) -> Self {
        Self { inner }
    }
}

impl<V: ServerCertVerifier> ServerCertVerifier for Serialized<V> {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        server_name: &ServerName<'_>,
        ocsp_response: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, Error> {
        let _guard = VERIFY_LOCK.lock().unwrap_or_else(PoisonError::into_inner);
        self.inner
            .verify_server_cert(end_entity, intermediates, server_name, ocsp_response, now)
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, Error> {
        self.inner.verify_tls12_signature(message, cert, dss)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, Error> {
        self.inner.verify_tls13_signature(message, cert, dss)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.inner.supported_verify_schemes()
    }

    fn requires_raw_public_keys(&self) -> bool {
        self.inner.requires_raw_public_keys()
    }

    fn root_hint_subjects(&self) -> Option<&[DistinguishedName]> {
        self.inner.root_hint_subjects()
    }
}

/// A `reqwest` client builder with the proxy's TLS setup. Every client in this crate starts
/// from here.
pub fn client_builder() -> reqwest::ClientBuilder {
    let builder = reqwest::Client::builder();
    #[cfg(target_os = "android")]
    let builder = match android_config() {
        Some(config) => builder.tls_backend_preconfigured(config),
        None => builder,
    };
    builder
}

/// A `reqwest` client builder for station logos. Logos are display-only, raster-only and
/// size-capped, so their certificates are checked against the system roots without
/// revocation lists (the lists are parsed on the Java heap, see the module docs, and a
/// serialized check would queue logos behind them). Chain and host name are still verified.
/// Only the system's own CA directories count: user-installed CAs are not trusted for logos.
/// Other targets keep reqwest's default.
pub fn logo_client_builder() -> reqwest::ClientBuilder {
    #[cfg(target_os = "android")]
    {
        match logo_config() {
            Some(config) => return reqwest::Client::builder().tls_backend_preconfigured(config),
            None => log::error!("no system CA roots found, logos use the shared verifier"),
        }
    }
    client_builder()
}

/// reqwest uses a preconfigured config as is, so ALPN is set here the way reqwest sets it for
/// its own config (HTTP/2 preferred, HTTP/1.1 fallback).
#[cfg(target_os = "android")]
fn finish_config(
    provider: Arc<rustls::crypto::CryptoProvider>,
    verifier: impl FnOnce(
        rustls::ConfigBuilder<rustls::ClientConfig, rustls::WantsVerifier>,
    ) -> rustls::ConfigBuilder<
        rustls::ClientConfig,
        rustls::client::WantsClientCert,
    >,
) -> Option<rustls::ClientConfig> {
    let builder = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| log::error!("TLS protocol versions: {e}"))
        .ok()?;
    let mut config = verifier(builder).with_no_client_auth();
    config.alpn_protocols = vec![b"h2".to_vec(), b"http/1.1".to_vec()];
    Some(config)
}

#[cfg(target_os = "android")]
fn android_config() -> Option<rustls::ClientConfig> {
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let verifier = rustls_platform_verifier::Verifier::new(provider.clone())
        .map_err(|e| log::error!("platform certificate verifier: {e}"))
        .ok()?;
    finish_config(provider, |b| {
        b.dangerous()
            .with_custom_certificate_verifier(Arc::new(Serialized::new(verifier)))
    })
}

#[cfg(target_os = "android")]
fn logo_config() -> Option<rustls::ClientConfig> {
    static ROOTS: OnceLock<Arc<RootCertStore>> = OnceLock::new();
    let roots = ROOTS.get_or_init(|| {
        // Android 14+ serves the roots from the conscrypt module; older versions from /system.
        for dir in [
            "/apex/com.android.conscrypt/cacerts",
            "/system/etc/security/cacerts",
        ] {
            let roots = load_roots(Path::new(dir));
            if !roots.is_empty() {
                return Arc::new(roots);
            }
        }
        Arc::new(RootCertStore::empty())
    });
    if roots.is_empty() {
        return None;
    }
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let verifier = rustls::client::WebPkiServerVerifier::builder_with_provider(
        roots.clone(),
        provider.clone(),
    )
    .build()
    .map_err(|e| log::error!("logo certificate verifier: {e}"))
    .ok()?;
    finish_config(provider, |b| b.with_webpki_verifier(verifier))
}

/// Reads every certificate of every file in `dir`. The files hold a PEM block, on Android
/// followed by a text dump of the certificate, which the PEM parser skips.
#[cfg(any(target_os = "android", test))]
fn load_roots(dir: &Path) -> RootCertStore {
    let mut roots = RootCertStore::empty();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return roots;
    };
    for entry in entries.flatten() {
        let Ok(data) = std::fs::read(entry.path()) else {
            continue;
        };
        for cert in CertificateDer::pem_slice_iter(&data).flatten() {
            let _ = roots.add(cert);
        }
    }
    roots
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::time::Duration;

    #[derive(Debug, Default)]
    struct Fake {
        now: AtomicUsize,
        max: AtomicUsize,
    }

    impl ServerCertVerifier for Fake {
        fn verify_server_cert(
            &self,
            _: &CertificateDer<'_>,
            _: &[CertificateDer<'_>],
            _: &ServerName<'_>,
            _: &[u8],
            _: UnixTime,
        ) -> Result<ServerCertVerified, Error> {
            let n = self.now.fetch_add(1, Ordering::SeqCst) + 1;
            self.max.fetch_max(n, Ordering::SeqCst);
            std::thread::sleep(Duration::from_millis(20));
            self.now.fetch_sub(1, Ordering::SeqCst);
            Ok(ServerCertVerified::assertion())
        }

        fn verify_tls12_signature(
            &self,
            _: &[u8],
            _: &CertificateDer<'_>,
            _: &DigitallySignedStruct,
        ) -> Result<HandshakeSignatureValid, Error> {
            Ok(HandshakeSignatureValid::assertion())
        }

        fn verify_tls13_signature(
            &self,
            _: &[u8],
            _: &CertificateDer<'_>,
            _: &DigitallySignedStruct,
        ) -> Result<HandshakeSignatureValid, Error> {
            Ok(HandshakeSignatureValid::assertion())
        }

        fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
            vec![SignatureScheme::ED25519]
        }
    }

    #[test]
    fn loads_roots_from_pem_files_with_text_tail() {
        let dir = std::env::temp_dir().join(format!("sysradio-roots-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        assert!(load_roots(&dir).is_empty());
        let pem = include_str!("testdata/isrg-root-x1.pem");
        std::fs::write(
            dir.join("root.0"),
            format!("{pem}Certificate:\n    Data:\n        Version: 3 (0x2)\n"),
        )
        .unwrap();
        assert_eq!(load_roots(&dir).len(), 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn verifies_one_chain_at_a_time() {
        let verifier = Arc::new(Serialized::new(Fake::default()));
        let threads: Vec<_> = (0..8)
            .map(|_| {
                let verifier = verifier.clone();
                std::thread::spawn(move || {
                    let cert = CertificateDer::from(vec![0u8]);
                    let name = ServerName::try_from("example.com").unwrap();
                    verifier
                        .verify_server_cert(&cert, &[], &name, &[], UnixTime::now())
                        .unwrap();
                })
            })
            .collect();
        for t in threads {
            t.join().unwrap();
        }
        assert_eq!(verifier.inner.max.load(Ordering::SeqCst), 1);
    }
}
