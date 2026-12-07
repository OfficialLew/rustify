//! Spotify dışındaki herkese açık servisler (şarkı sözü, sanatçı tanıtımı) için küçük GET yardımcıları.
//! Bu servislere kullanıcıya ait hiçbir bilgi gönderilmez; yalnızca şarkı/sanatçı adı gider.

use serde_json::Value;
use std::time::Duration;

const USER_AGENT: &str = "Rustify/0.1";

/// Yüzde kodlama (URL yolu/sorgu parçası için).
pub fn encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// JSON döndüren bir GET. 200 dışındaki her yanıt ve her ağ hatası `None` olur (isteğe bağlı veri).
pub fn get_json(url: &str, query: &[(&str, &str)]) -> Option<Value> {
    let mut req = ureq::get(url).header("User-Agent", USER_AGENT);
    for (k, v) in query {
        req = req.query(k, v);
    }
    let mut resp = req.config().http_status_as_error(false).timeout_global(Some(Duration::from_secs(8))).build().call().ok()?;
    if resp.status().as_u16() != 200 {
        return None;
    }
    resp.body_mut().read_json::<Value>().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_non_ascii_and_spaces() {
        assert_eq!(encode("Müslüm Gürses"), "M%C3%BCsl%C3%BCm%20G%C3%BCrses");
        assert_eq!(encode("a-b_c.d~e"), "a-b_c.d~e");
    }
}
