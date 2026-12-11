//! Şarkı sözleri: LRCLIB (açık, anahtarsız servis). Zamanlı (LRC) söz varsa satır satır, yoksa düz metin döner.

use crate::model::{LyricLine, Lyrics};
use crate::web::{fetch_json, Fetched};
use serde_json::Value;

const BASE: &str = "https://lrclib.net/api";

/// `[dk:sn.xx]` zaman damgalı LRC metnini satırlara çevirir. Birden çok damga ve künye satırları (`[ar:..]`) desteklenir.
pub fn parse_lrc(text: &str) -> Vec<LyricLine> {
    let mut out = Vec::new();
    for raw in text.lines() {
        let mut rest = raw.trim();
        let mut stamps = Vec::new();
        while let Some(stripped) = rest.strip_prefix('[') {
            let Some(end) = stripped.find(']') else { break };
            match parse_stamp(&stripped[..end]) {
                Some(ms) => stamps.push(ms),
                None => {
                    stamps.clear();
                    rest = "";
                    break;
                }
            }
            rest = stripped[end + 1..].trim_start();
        }
        for ms in stamps {
            out.push(LyricLine { ms, text: rest.trim().to_string() });
        }
    }
    out.sort_by_key(|l| l.ms);
    out
}

fn parse_stamp(s: &str) -> Option<u64> {
    let (min, sec) = s.split_once(':')?;
    let min: u64 = min.trim().parse().ok()?;
    let sec: f64 = sec.trim().parse().ok()?;
    if !(0.0..60.0).contains(&sec) {
        return None;
    }
    Some(min * 60_000 + (sec * 1000.0).round() as u64)
}

/// "Şarkı - Remastered 2011", "Şarkı (feat. X)" gibi ekleri atar; eşleşmeyi artırır.
fn clean_title(t: &str) -> String {
    let cut = t.split(" - ").next().unwrap_or(t);
    let cut = cut.split(" (").next().unwrap_or(cut);
    cut.trim().to_string()
}

fn to_lyrics(v: &Value) -> Option<Lyrics> {
    let synced = v["syncedLyrics"].as_str().map(parse_lrc).unwrap_or_default();
    let plain = v["plainLyrics"].as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    if synced.is_empty() && plain.is_none() {
        return None;
    }
    // Zamanlı söz varsa düz metne gerek yok (bellek).
    Some(Lyrics { plain: if synced.is_empty() { plain } else { None }, synced })
}

/// Karşılaştırma için: küçük harf, Türkçe harfler ASCII'ye, harf/rakam dışındakiler atılır ("Üç Kalp" == "Uc kalp!").
fn fold(s: &str) -> String {
    s.chars()
        .flat_map(|c| c.to_lowercase())
        .map(|c| match c {
            'ç' => 'c',
            'ğ' => 'g',
            'ı' => 'i',
            'ö' => 'o',
            'ş' => 's',
            'ü' => 'u',
            c => c,
        })
        .filter(|c| c.is_ascii_alphanumeric())
        .collect()
}

/// Bir başlığın karşılaştırılabilir biçimleri: olduğu gibi ve eklerden arındırılmış (boş olanlar atılır).
fn forms(title: &str) -> Vec<String> {
    [fold(title), fold(&clean_title(title))].into_iter().filter(|f| !f.is_empty()).collect()
}

fn same_artist(a: &str, b: &str) -> bool {
    let (a, b) = (fold(a), fold(b));
    !a.is_empty() && !b.is_empty() && (a.contains(&b) || b.contains(&a))
}

/// Arama sonuçları içinden gerçekten bu şarkı olanı seçer. Yanlış şarkının sözünü göstermektense hiç göstermemeyi seçer.
fn pick<'a>(list: &'a [Value], artist: &str, title: &str, duration_s: u64) -> Option<&'a Value> {
    let want = forms(title);
    let gap = |x: &Value| x["duration"].as_f64().map(|d| (d - duration_s as f64).abs());
    let has_sync = |x: &Value| x["syncedLyrics"].as_str().is_some_and(|s| !s.is_empty());
    let mut ok: Vec<&Value> = list
        .iter()
        .filter(|x| {
            // Başlık, ek (remix/feat/remaster) atılmış haliyle de birebir aynı olmalı; "Aşk" ile "Aşkın Hali" karışmasın.
            let same_title = forms(x["trackName"].as_str().unwrap_or("")).iter().any(|f| want.contains(f));
            // Başlık tutmalı; ayrıca sanatçı tutmalı ya da süre neredeyse birebir olmalı.
            same_title && (same_artist(x["artistName"].as_str().unwrap_or(""), artist) || gap(x).is_some_and(|g| g <= 2.0))
        })
        .collect();
    // Süresi yakın + zamanlı olan en iyisi; sonra yalnız süresi yakın; sonra zamanlı; sonra kalan.
    ok.sort_by_key(|x| {
        let near = gap(x).is_some_and(|g| g <= 4.0);
        (!(near && has_sync(x)), !near, !has_sync(x))
    });
    ok.into_iter().find(|x| to_lyrics(x).is_some())
}

/// Önce tam eşleşme, sonra gevşek eşleşme, sonra aramalar. `Ok(None)`: LRCLIB'de yok. `Err`: servise ulaşılamadı
/// (bu "yok" diye hatırlanmamalı, sonra yeniden denenebilir).
pub fn fetch_lyrics(artist: &str, title: &str, album: &str, duration_s: u64) -> Result<Option<Lyrics>, String> {
    let dur = duration_s.to_string();
    let unreachable = std::cell::Cell::new(false);
    let ask = |path: &str, q: &[(&str, &str)]| -> Option<Value> {
        match fetch_json(&format!("{BASE}/{path}"), q) {
            Fetched::Found(v) => Some(v),
            Fetched::Missing => None,
            Fetched::Failed => {
                unreachable.set(true);
                None
            }
        }
    };
    // 1) Tam eşleşme (albüm adı dahil), 2) albümsüz: albüm adı çoğu zaman sürümler arasında farklı yazılıyor.
    for q in [
        vec![("artist_name", artist), ("track_name", title), ("album_name", album), ("duration", dur.as_str())],
        vec![("artist_name", artist), ("track_name", title), ("duration", dur.as_str())],
    ] {
        if let Some(l) = ask("get", &q).and_then(|v| to_lyrics(&v)) {
            return Ok(Some(l));
        }
        if unreachable.get() {
            break;
        }
    }
    // 3) Aramalar: başlık+sanatçı, temizlenmiş başlık+sanatçı, yalnız başlık (sanatçı yazımı farklıysa).
    // "(Sittin' On) The Dock" gibi başlıklarda temizleme boş kalabilir: o zaman asıl başlık kullanılır.
    let cleaned = Some(clean_title(title)).filter(|c| !c.is_empty()).unwrap_or_else(|| title.to_string());
    if !unreachable.get() {
        let mut tried: Vec<(String, bool)> = Vec::new();
        for (t, with_artist) in [(title, true), (cleaned.as_str(), true), (title, false), (cleaned.as_str(), false)] {
            if tried.iter().any(|(x, a)| x == t && *a == with_artist) {
                continue;
            }
            tried.push((t.to_string(), with_artist));
            let q: Vec<(&str, &str)> = if with_artist { vec![("track_name", t), ("artist_name", artist)] } else { vec![("track_name", t)] };
            if let Some(Value::Array(list)) = ask("search", &q) {
                if let Some(l) = pick(&list, artist, title, duration_s).and_then(to_lyrics) {
                    return Ok(Some(l));
                }
            }
            if unreachable.get() {
                break;
            }
        }
    }
    if unreachable.get() {
        Err("Söz servisi (LRCLIB) şu an yanıt vermiyor.".to_string())
    } else {
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_lrc_with_metadata_and_multiple_stamps() {
        let lrc = "[ar:Biri]\n[00:12.50] ilk satır\n[01:02.00][01:30.25] tekrar eden\n[00:05.1]\nsıradan satır";
        let l = parse_lrc(lrc);
        assert_eq!(l.len(), 4);
        assert_eq!((l[0].ms, l[0].text.as_str()), (5100, ""));
        assert_eq!((l[1].ms, l[1].text.as_str()), (12500, "ilk satır"));
        assert_eq!(l[2].ms, 62000);
        assert_eq!(l[3].ms, 90250);
    }

    #[test]
    fn folds_turkish_letters_and_punctuation() {
        assert_eq!(fold("Üç Kalp!"), "uckalp");
        assert_eq!(fold("ÇAĞRI Işık"), "cagriisik");
        assert!(same_artist("Hüseyin Ay", "huseyin ay"));
        assert!(!same_artist("Hepsi", "Ajda Pekkan"));
    }

    #[test]
    fn picks_the_right_song_or_nothing() {
        let list: Vec<Value> = serde_json::from_str(
            r#"[
              {"trackName":"Üç Kalp","artistName":"Ajda Pekkan","duration":213,"plainLyrics":"yanlış"},
              {"trackName":"Uc Kalp","artistName":"Kürşat Başar, Yeşim Salkım","duration":300,"plainLyrics":"düz"},
              {"trackName":"Uc Kalp","artistName":"Kürşat Başar","duration":227,"syncedLyrics":"[00:01.00] doğru"}
            ]"#,
        )
        .unwrap();
        let got = pick(&list, "Kürşat Başar", "Üç Kalp", 227).unwrap();
        assert_eq!(got["artistName"], "Kürşat Başar");
        // Sanatçı da süre de tutmuyorsa hiçbir şey seçilmez.
        assert!(pick(&list[..1], "Biri", "Üç Kalp", 100).is_none());
    }

    #[test]
    fn does_not_match_a_longer_title_with_the_same_start() {
        let list: Vec<Value> =
            serde_json::from_str(r#"[{"trackName":"Aşkın Hali","artistName":"Tarkan","duration":200,"plainLyrics":"yanlış şarkı"}]"#).unwrap();
        assert!(pick(&list, "Tarkan", "Aşk", 200).is_none());
        // Ek içeren sürüm aynı şarkıdır.
        let list: Vec<Value> =
            serde_json::from_str(r#"[{"trackName":"Aşk - Remastered 2011","artistName":"Tarkan","duration":200,"plainLyrics":"doğru"}]"#).unwrap();
        assert!(pick(&list, "Tarkan", "Aşk", 200).is_some());
    }

    #[test]
    fn cleans_titles() {
        assert_eq!(clean_title("Song - Remastered 2011"), "Song");
        assert_eq!(clean_title("Song (feat. X)"), "Song");
        assert_eq!(clean_title("Plain"), "Plain");
    }
}
