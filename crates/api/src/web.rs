//! Spotify dışındaki herkese açık servisler (şarkı sözü, sanatçı tanıtımı) için küçük GET yardımcıları.
//! Bu servislere kullanıcıya ait hiçbir bilgi gönderilmez; yalnızca şarkı/sanatçı adı gider.

use serde_json::Value;
use std::time::Duration;

/// LRCLIB, adını söyleyen uygulamalara daha yüksek istek sınırı tanıyor.
const USER_AGENT: &str = "Rustify/0.2";

/// Ortak HTTP istemcisi: bağlantıları havuzda tutar, böylece her istekte yeni TLS el sıkışması (yüzlerce ms) yapılmaz.
/// (`ureq::get` gibi kısayollar her çağrıda yeni, havuzsuz bir istemci kurar.)
/// Süre sınırı olmadan, takılan bir bağlantıda ekran sonsuza dek "yükleniyor"da kalırdı.
pub(crate) static AGENT: std::sync::LazyLock<ureq::Agent> =
    std::sync::LazyLock::new(|| ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(15))).build().into());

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

/// Bir GET'in sonucu: veri, "yok" (404) ya da geçici hata (ağ, 429, 5xx). Geçici hata "yok" gibi hatırlanmamalı.
pub enum Fetched {
    Found(Value),
    Missing,
    Failed,
}

/// JSON döndüren GET. Geçici hatalarda kısa bir bekleyişle yeniden dener: hız sınırında (429) servisin
/// söylediği süre kadar en çok iki kez, ağ ve sunucu hatasında bir kez.
pub fn fetch_json(url: &str, query: &[(&str, &str)]) -> Fetched {
    for attempt in 0..3 {
        let mut req = AGENT.get(url).header("User-Agent", USER_AGENT);
        for (k, v) in query {
            req = req.query(k, v);
        }
        let sent = req.config().http_status_as_error(false).timeout_global(Some(Duration::from_secs(8))).build().call();
        let (wait, last) = match sent {
            Ok(mut resp) => match resp.status().as_u16() {
                200 => return resp.body_mut().read_json::<Value>().map_or(Fetched::Failed, Fetched::Found),
                404 => return Fetched::Missing,
                429 => {
                    let wait = resp.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|s| s.parse::<u64>().ok());
                    (wait.unwrap_or(1).clamp(1, 5), 2)
                }
                s if s >= 500 => (1, 1),
                _ => return Fetched::Missing,
            },
            Err(_) => (1, 1),
        };
        if attempt >= last {
            break;
        }
        std::thread::sleep(Duration::from_secs(wait));
    }
    Fetched::Failed
}

/// JSON döndüren bir GET. 200 dışındaki her yanıt ve her ağ hatası `None` olur (isteğe bağlı veri).
pub fn get_json(url: &str, query: &[(&str, &str)]) -> Option<Value> {
    match fetch_json(url, query) {
        Fetched::Found(v) => Some(v),
        _ => None,
    }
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
