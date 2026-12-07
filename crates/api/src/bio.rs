//! Sanatçı tanıtım yazısı: Spotify API'si biyografi vermiyor; Vikipedi özetinden (önce Türkçe, sonra İngilizce) alınır.
//! Yanlış kişi gelmesin diye sayfa başlığı sanatçı adıyla birebir eşleşmeli ve açıklama müzikle ilgili olmalı.

use crate::model::Bio;
use crate::web::{encode, get_json};
use serde_json::Value;

const MUSIC_WORDS: [&str; 24] = [
    "singer",
    "rapper",
    "musician",
    "band",
    "dj",
    "producer",
    "songwriter",
    "composer",
    "vocalist",
    "duo",
    "trio",
    "group",
    "hip hop",
    "şarkıcı",
    "rapçi",
    "müzisyen",
    "grup",
    "besteci",
    "söz yazarı",
    "yapımcı",
    "orkestra",
    "müzik",
    "ses sanatçısı",
    "sanatçı",
];

/// Harf/rakam dışını atıp küçültür; "Lvbel C5" ile "lvbel c5" aynı sayılsın.
fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

fn base_title(t: &str) -> &str {
    t.split(" (").next().unwrap_or(t)
}

fn is_music(v: &Value) -> bool {
    let desc = v["description"].as_str().unwrap_or_default().to_lowercase();
    let head: String = v["extract"].as_str().unwrap_or_default().chars().take(240).collect::<String>().to_lowercase();
    MUSIC_WORDS.iter().any(|w| desc.contains(w) || head.contains(w))
}

fn summary(lang: &str, title: &str) -> Option<Value> {
    let url = format!("https://{lang}.wikipedia.org/api/rest_v1/page/summary/{}", encode(&title.replace(' ', "_")));
    get_json(&url, &[("redirect", "true")])
}

/// Sanatçının kısa tanıtımını getirir; güvenilir bir eşleşme yoksa `None` (arayüz bölümü gizler).
/// `prefer_en`: arayüz İngilizceyse önce İngilizce Vikipedi, değilse önce Türkçe denenir.
pub fn artist_bio(name: &str, prefer_en: bool) -> Option<Bio> {
    let tr = [name.to_string(), format!("{name} (şarkıcı)"), format!("{name} (müzisyen)")];
    let en = [name.to_string(), format!("{name} (singer)"), format!("{name} (rapper)"), format!("{name} (band)"), format!("{name} (musician)")];
    let want = norm(name);
    let mut sources = [("tr", "Vikipedi", tr.as_slice()), ("en", "Wikipedia", en.as_slice())];
    if prefer_en {
        sources.reverse();
    }
    for (lang, source, titles) in sources {
        for t in titles {
            let Some(v) = summary(lang, t) else { continue };
            if v["type"].as_str() != Some("standard") {
                continue; // anlam ayrımı sayfası vb.
            }
            let title = v["title"].as_str().unwrap_or_default();
            if norm(base_title(title)) != want || !is_music(&v) {
                continue;
            }
            let text = v["extract"].as_str().unwrap_or_default().trim();
            if text.len() < 40 {
                continue;
            }
            return Some(Bio { text: text.to_string(), source: source.to_string() });
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalizes_names() {
        assert_eq!(norm("Lvbel C5"), norm("lvbel  c5"));
        assert_eq!(norm("Mabel Matiz"), "mabelmatiz");
        assert_eq!(base_title("Cakal (rapper)"), "Cakal");
    }

    #[test]
    fn detects_music_pages() {
        assert!(is_music(&json!({"description":"Turkish rapper","extract":""})));
        assert!(is_music(&json!({"description":"","extract":"Mabel Matiz, Türk şarkıcı ve söz yazarı."})));
        assert!(!is_music(&json!({"description":"Ottoman statesman","extract":"He was a politician in the 19th century."})));
    }
}
