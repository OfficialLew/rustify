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
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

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

/// Anahtar uç noktasının reddettiği isteği, kullanıcıya gösterilebilecek bir hataya çevirir.
/// `refreshing`: istek bir yenileme (true) mi, ilk giriş kod değişimi (false) mi.
fn token_error(status: u16, body: &str, refreshing: bool) -> AuthError {
    let v: serde_json::Value = serde_json::from_str(body).unwrap_or_default();
    let code = v["error"].as_str().unwrap_or("");
    match (status, code) {
        // Yenileme anahtarı geçersiz/iptal: bir daha denemenin anlamı yok.
        (400, "invalid_grant") if refreshing => AuthError::SessionExpired,
        (400, "invalid_grant") => AuthError::Network("Spotify giriş kodunu kabul etmedi. Girişi yeniden başlat.".into()),
        (400 | 401, "invalid_client") => AuthError::Network("Spotify bu Client ID'yi tanımıyor. Anahtarı kontrol et.".into()),
        (500..=599, _) => AuthError::Network(format!("Spotify şu an yanıt vermiyor (HTTP {status}). Biraz sonra tekrar dene.")),
        _ => {
            let why = v["error_description"].as_str().filter(|s| !s.is_empty()).or(Some(code).filter(|s| !s.is_empty()));
            AuthError::Network(match why {
                Some(w) => format!("Spotify isteği reddetti (HTTP {status}: {w})."),
                None => format!("Spotify isteği reddetti (HTTP {status})."),
            })
        }
    }
}

/// Geçici sayılan hatalarda denemeler arasındaki beklemeler: toplam 3 deneme.
const RETRY_WAITS: [Duration; 2] = [Duration::from_millis(500), Duration::from_millis(1500)];

/// Yeniden denemeye değer mi? Spotify arada bir 5xx ya da geçerli bir Client ID için `invalid_client` döndürebiliyor.
fn transient(status: u16, body: &str) -> bool {
    status >= 500 || (matches!(status, 400 | 401) && body.contains("\"invalid_client\""))
}

fn token_request(form: &[(&str, &str)], refreshing: bool) -> Result<TokenResponse, AuthError> {
    let mut waits = RETRY_WAITS.iter();
    loop {
        let sent = ureq::post(TOKEN_URL)
            .config()
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(10)))
            .build()
            .send_form(form.iter().copied());
        let error = match sent {
            Ok(mut resp) => {
                let status = resp.status().as_u16();
                if (200..300).contains(&status) {
                    return resp.body_mut().read_json::<TokenResponse>().map_err(|e| AuthError::Network(e.to_string()));
                }
                let body = resp.body_mut().read_to_string().unwrap_or_default();
                let error = token_error(status, &body, refreshing);
                if !transient(status, &body) {
                    return Err(error);
                }
                error
            }
            Err(e) => {
                eprintln!("Spotify token: {e}");
                AuthError::Network("İnternet bağlantını kontrol et.".into())
            }
        };
        match waits.next() {
            Some(wait) => std::thread::sleep(*wait),
            None => return Err(error),
        }
    }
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
    token_request(
        &[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("redirect_uri", redirect_uri),
            ("client_id", client_id),
            ("code_verifier", &verifier),
        ],
        false,
    )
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

/// Yenilemeler tek tek yapılır. Spotify her yenilemede yeni bir yenileme anahtarı verip eskisini
/// geçersiz kılabildiğinden, aynı anda iki istek yenilemeye kalkarsa ikincisi 400 alırdı.
static REFRESH_LOCK: Mutex<()> = Mutex::new(());

/// Geçerli erişim anahtarını döndürür; süresi dolmak üzereyse yeniler.
pub fn access_token(client_id: &str) -> Result<String, AuthError> {
    let tokens = store::load()?.ok_or(AuthError::NotLoggedIn)?;
    if tokens.expires_at > now() + 60 {
        return Ok(tokens.access);
    }
    refresh(client_id, None)
}

/// Spotify bir erişim anahtarını reddettiyse (HTTP 401) yeni bir tane alır.
/// Başka bir istek anahtarı zaten yenilediyse yeniden yenilemez, onun sonucunu kullanır.
pub fn renew_after_rejection(client_id: &str, rejected: &str) -> Result<String, AuthError> {
    refresh(client_id, Some(rejected))
}

fn refresh(client_id: &str, rejected: Option<&str>) -> Result<String, AuthError> {
    let _guard = REFRESH_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    // Kilidi beklerken başka bir istek yenilemiş olabilir: diskteki en güncel kaydı oku.
    let tokens = store::load()?.ok_or(AuthError::NotLoggedIn)?;
    let fresh_enough = tokens.expires_at > now() + 60;
    if fresh_enough && rejected.is_none_or(|r| r != tokens.access) {
        return Ok(tokens.access);
    }
    let t = match token_request(&[("grant_type", "refresh_token"), ("refresh_token", &tokens.refresh), ("client_id", client_id)], true) {
        Ok(t) => t,
        Err(AuthError::SessionExpired) => {
            let _ = store::clear(); // geçersiz kayıt kalmasın: bir sonraki açılışta giriş ekranı gelir
            return Err(AuthError::SessionExpired);
        }
        Err(e) => return Err(e),
    };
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
    fn only_temporary_token_errors_are_retried() {
        assert!(transient(503, "<html>"));
        assert!(transient(400, r#"{"error":"invalid_client","error_description":"Failed to get client"}"#));
        assert!(!transient(400, r#"{"error":"invalid_grant","error_description":"Refresh token revoked"}"#));
        assert!(!transient(400, r#"{"error":"invalid_request"}"#));
    }

    #[test]
    fn revoked_refresh_token_means_session_expired() {
        let body = r#"{"error":"invalid_grant","error_description":"Refresh token revoked"}"#;
        assert!(matches!(token_error(400, body, true), AuthError::SessionExpired));
        // İlk girişte aynı yanıt "oturum bitti" değil, girişi yeniden başlatma uyarısıdır.
        assert!(matches!(token_error(400, body, false), AuthError::Network(_)));
    }

    #[test]
    fn token_errors_are_readable() {
        let text = |e: AuthError| e.to_string();
        assert!(text(token_error(400, r#"{"error":"invalid_client"}"#, true)).contains("Client ID"));
        assert!(text(token_error(503, "<html>", true)).contains("503"));
        assert!(text(token_error(400, r#"{"error":"invalid_request","error_description":"Missing parameter"}"#, true)).contains("Missing parameter"));
        assert!(text(token_error(418, "", true)).contains("418")); // gövde JSON değilse de çökmez
    }

    #[test]
    fn required_scopes_detected() {
        assert!(has_required(SCOPES));
        assert!(!has_required(""));
        assert!(!has_required("user-read-email user-read-private"));
        // "streaming" kelimesi başka bir iznin parçası olarak sayılmamalı
        assert!(!has_required("xstreaming user-read-email user-read-private user-read-playback-state user-modify-playback-state"));
    }
}
