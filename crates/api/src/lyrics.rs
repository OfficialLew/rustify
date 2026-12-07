//! Şarkı sözleri: LRCLIB (açık, anahtarsız servis). Zamanlı (LRC) söz varsa satır satır, yoksa düz metin döner.

use crate::model::{LyricLine, Lyrics};
use crate::web::get_json;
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

/// Önce tam eşleşme, olmazsa arama. Bulunamazsa `None`.
pub fn fetch_lyrics(artist: &str, title: &str, album: &str, duration_s: u64) -> Option<Lyrics> {
    let dur = duration_s.to_string();
    if let Some(v) = get_json(&format!("{BASE}/get"), &[("artist_name", artist), ("track_name", title), ("album_name", album), ("duration", &dur)]) {
        if let Some(l) = to_lyrics(&v) {
            return Some(l);
        }
    }
    let cleaned = clean_title(title);
    for t in [title, cleaned.as_str()] {
        let Some(Value::Array(list)) = get_json(&format!("{BASE}/search"), &[("track_name", t), ("artist_name", artist)]) else { continue };
        // Süresi yakın olan (±4 sn) zamanlı sonuç tercih edilir; yoksa süreye bakmadan ilk zamanlı, sonra ilk düz sonuç.
        let near = |x: &&Value| x["duration"].as_f64().map(|d| (d - duration_s as f64).abs() <= 4.0).unwrap_or(false);
        let has_sync = |x: &&Value| x["syncedLyrics"].as_str().map(|s| !s.is_empty()).unwrap_or(false);
        let pick = list
            .iter()
            .find(|x| near(x) && has_sync(x))
            .or_else(|| list.iter().find(|x| near(x)))
            .or_else(|| list.iter().find(has_sync))
            .or_else(|| list.first());
        if let Some(l) = pick.and_then(to_lyrics) {
            return Some(l);
        }
    }
    None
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
    fn cleans_titles() {
        assert_eq!(clean_title("Song - Remastered 2011"), "Song");
        assert_eq!(clean_title("Song (feat. X)"), "Song");
        assert_eq!(clean_title("Plain"), "Plain");
    }
}
