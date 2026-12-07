//! Spotify girişi: Authorization Code + PKCE. Client secret yok.
//! Token'lar Windows Credential Manager'da saklanır, düz dosyaya yazılmaz.

mod callback;
mod error;
mod pkce;
mod store;

pub use error::AuthError;
pub use store::Tokens;

use serde::Deserialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

/// Spotify panelinde birebir bu adres kayıtlı olmalı.
pub const REDIRECT_PORT: u16 = 8898;
pub const REDIRECT_URI: &str = "http://127.0.0.1:8898/callback";

const AUTH_URL: &str = "https://accounts.spotify.com/authorize";
const TOKEN_URL: &str = "https://accounts.spotify.com/api/token";
const SCOPES: &str = "streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state \
user-read-currently-playing user-read-recently-played user-top-read user-library-read user-library-modify \
playlist-read-private playlist-read-collaborative playlist-modify-public playlist-modify-private user-follow-read";

/// Çalma ve kitaplık için şart olan izinler. Kayıtlı oturumda biri eksikse yeniden giriş istenir.
const REQUIRED_SCOPES: [&str; 5] = ["streaming", "user-read-email", "user-read-private", "user-read-playback-state", "user-modify-playback-state"];

fn has_required(granted: &str) -> bool {
    REQUIRED_SCOPES.iter().all(|r| granted.split_whitespace().any(|g| g == *r))
}

static CANCEL: AtomicBool = AtomicBool::new(false);

/// Bekleyen girişi iptal eder (dinleyici kapanır, port serbest kalır).
pub fn cancel_login() {
    CANCEL.store(true, Ordering::Relaxed);
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: u64,
    scope: Option<String>,
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn percent_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn token_request(form: &[(&str, &str)]) -> Result<TokenResponse, AuthError> {
    let mut resp = ureq::post(TOKEN_URL).send_form(form.iter().copied()).map_err(|e| AuthError::Network(e.to_string()))?;
    resp.body_mut().read_json::<TokenResponse>().map_err(|e| AuthError::Network(e.to_string()))
}

/// Genel PKCE akışı: tarayıcıyı açıp onayı bekler, erişim + yenileme anahtarını döndürür.
/// `redirect_uri` http://127.0.0.1:PORT/yol biçiminde olmalı ve istemci kimliğine kayıtlı olmalı.
fn authorize(client_id: &str, redirect_uri: &str, scopes: &str, open: impl FnOnce(&str)) -> Result<TokenResponse, AuthError> {
    CANCEL.store(false, Ordering::Relaxed);
    let (port, route) = callback::parse_redirect(redirect_uri).ok_or(AuthError::BadCallback)?;
    let (verifier, challenge) = pkce::generate()?;
    let state = pkce::random_string(24)?;

    // Dinleyiciyi tarayıcıyı açmadan ÖNCE kur ki yönlendirme kaçmasın.
    let listener = callback::bind(port)?;

    let url = format!(
        "{AUTH_URL}?client_id={}&response_type=code&redirect_uri={}&scope={}&state={}&code_challenge_method=S256&code_challenge={}",
        percent_encode(client_id),
        percent_encode(redirect_uri),
        percent_encode(scopes),
        percent_encode(&state),
        percent_encode(&challenge),
    );
    open(&url);

    let code = callback::wait_for_code(listener, &state, &route)?;
    token_request(&[
        ("grant_type", "authorization_code"),
        ("code", &code),
        ("redirect_uri", redirect_uri),
        ("client_id", client_id),
        ("code_verifier", &verifier),
    ])
}

/// Web API girişi (kullanıcının kendi Client ID'si). Token'lar Credential Manager'a yazılır.
pub fn login(client_id: &str, open: impl FnOnce(&str)) -> Result<(), AuthError> {
    if client_id.trim().is_empty() {
        return Err(AuthError::MissingClientId);
    }
    let t = authorize(client_id, REDIRECT_URI, SCOPES, open)?;
    let refresh = t.refresh_token.ok_or_else(|| AuthError::Network("Spotify yenileme anahtarı vermedi.".into()))?;
    let scope = t.scope.unwrap_or_else(|| SCOPES.to_string());
    store::save(&Tokens { access: t.access_token, refresh, expires_at: now() + t.expires_in, scope })
}

/// Geçerli erişim anahtarını döndürür; süresi dolmak üzereyse yeniler.
pub fn access_token(client_id: &str) -> Result<String, AuthError> {
    let tokens = store::load()?.ok_or(AuthError::NotLoggedIn)?;
    if tokens.expires_at > now() + 60 {
        return Ok(tokens.access);
    }
    let t = token_request(&[("grant_type", "refresh_token"), ("refresh_token", &tokens.refresh), ("client_id", client_id)])?;
    let new = Tokens {
        access: t.access_token,
        refresh: t.refresh_token.unwrap_or(tokens.refresh),
        expires_at: now() + t.expires_in,
        scope: t.scope.unwrap_or(tokens.scope),
    };
    store::save(&new)?;
    Ok(new.access)
}

/// Geçerli ve yeterli izinli bir oturum var mı?
pub fn is_logged_in() -> bool {
    matches!(store::load(), Ok(Some(t)) if has_required(&t.scope))
}

/// Oturum var ama izinleri eksik (uygulama güncellendi): kullanıcıdan bir kez yeniden giriş istenir.
pub fn needs_new_permissions() -> bool {
    matches!(store::load(), Ok(Some(t)) if !has_required(&t.scope))
}

pub fn logout() -> Result<(), AuthError> {
    store::clear()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn required_scopes_detected() {
        assert!(has_required(SCOPES));
        assert!(!has_required(""));
        assert!(!has_required("user-read-email user-read-private"));
        // "streaming" kelimesi başka bir iznin parçası olarak sayılmamalı
        assert!(!has_required("xstreaming user-read-email user-read-private user-read-playback-state user-modify-playback-state"));
    }
}
