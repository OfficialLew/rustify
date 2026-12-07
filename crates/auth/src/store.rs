use crate::AuthError;
use keyring::Entry;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone)]
pub struct Tokens {
    pub access: String,
    pub refresh: String,
    /// Unix saniyesi
    pub expires_at: u64,
    /// Spotify'ın verdiği izinler (boşlukla ayrılmış). Eski kayıtlarda yoktur.
    #[serde(default)]
    pub scope: String,
}

fn entry() -> Result<Entry, AuthError> {
    Entry::new("Rustify", "spotify-tokens").map_err(|e| AuthError::Storage(e.to_string()))
}

pub fn save(t: &Tokens) -> Result<(), AuthError> {
    let json = serde_json::to_string(t).map_err(|e| AuthError::Storage(e.to_string()))?;
    entry()?.set_password(&json).map_err(|e| AuthError::Storage(e.to_string()))
}

pub fn load() -> Result<Option<Tokens>, AuthError> {
    match entry()?.get_password() {
        Ok(s) => Ok(serde_json::from_str(&s).ok()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(AuthError::Storage(e.to_string())),
    }
}

pub fn clear() -> Result<(), AuthError> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AuthError::Storage(e.to_string())),
    }
}
