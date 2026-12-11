use std::fmt;

/// Kullanıcıya doğrudan gösterilebilecek sade mesajlar.
#[derive(Debug)]
pub enum AuthError {
    MissingClientId,
    NotLoggedIn,
    /// Spotify yenileme anahtarını kabul etmedi (süresi doldu, erişim geri alındı): yeniden giriş gerekir.
    SessionExpired,
    Denied,
    Cancelled,
    Timeout,
    PortBusy(u16),
    BadCallback,
    Network(String),
    Storage(String),
    Random,
}

impl fmt::Display for AuthError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MissingClientId => write!(f, "Önce Spotify Client ID'ni gir."),
            Self::NotLoggedIn => write!(f, "Giriş yapılmamış."),
            Self::SessionExpired => write!(f, "Oturum süresi doldu. Yeniden giriş yap."),
            Self::Denied => write!(f, "Spotify erişimi onaylanmadı."),
            Self::Cancelled => write!(f, "Giriş iptal edildi."),
            Self::Timeout => write!(f, "Giriş zaman aşımına uğradı. Tekrar dene."),
            Self::PortBusy(p) => write!(f, "{p} numaralı port başka bir program tarafından kullanılıyor."),
            Self::BadCallback => write!(f, "Spotify'dan beklenmeyen bir yanıt geldi. Tekrar dene."),
            Self::Network(e) => write!(f, "Spotify'a bağlanılamadı: {e}"),
            Self::Storage(e) => write!(f, "Güvenli depoya erişilemedi: {e}"),
            Self::Random => write!(f, "Güvenli rastgele sayı üretilemedi."),
        }
    }
}

impl std::error::Error for AuthError {}
