use crate::AuthError;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use sha2::{Digest, Sha256};

const CHARSET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";

pub fn random_string(len: usize) -> Result<String, AuthError> {
    let mut buf = vec![0u8; len];
    getrandom::fill(&mut buf).map_err(|_| AuthError::Random)?;
    // 256 % 66 != 0 olduğundan çok küçük bir yanlılık var; PKCE/state için sorun değil.
    Ok(buf.iter().map(|b| CHARSET[*b as usize % CHARSET.len()] as char).collect())
}

pub fn challenge_for(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

/// (verifier, challenge)
pub fn generate() -> Result<(String, String), AuthError> {
    let verifier = random_string(64)?;
    let challenge = challenge_for(&verifier);
    Ok((verifier, challenge))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rfc7636_test_vector() {
        let v = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(challenge_for(v), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn verifier_is_valid_length_and_charset() {
        let (v, _) = generate().unwrap();
        assert_eq!(v.len(), 64);
        assert!(v.bytes().all(|b| CHARSET.contains(&b)));
    }
}
