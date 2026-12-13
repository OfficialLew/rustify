//! Şarkı sözleri: LRCLIB (açık, anahtarsız servis). Zamanlı (LRC) söz varsa satır satır, yoksa düz metin döner.
//! Servis bir adresten dakikada ancak belli sayıda istek kabul ediyor; bu yüzden şarkı başına çoğu zaman tek,
//! en fazla üç arama gönderilir.

use crate::model::{LyricLine, Lyrics};
use crate::web::{fetch_json, Fetched};
use serde_json::Value;

const BASE: &str = "https://lrclib.net/api";

/// Süresi bundan fazla farklı kayıt başka bir sürümdür (uzun miks, yavaşlatılmış...): zaman damgaları kayar.
const SYNC_TOLERANCE_S: f64 = 8.0;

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

/// "Şarkı - Remastered 2011", "Şarkı (feat. X)", "Şarkı [Radio Edit]" gibi ekleri atar; eşleşmeyi artırır.
fn clean_title(t: &str) -> String {
    let mut cut = t;
    for mark in [" - ", " (", " [", " feat. ", " Feat. ", " ft. ", " Ft. "] {
        cut = cut.split(mark).next().unwrap_or(cut);
    }
    cut.trim().to_string()
}

/// Aksanlı harfi yalın haline indirir: aynı ad iki yerde farklı yazılmış olabiliyor ("Altuğ" / "Altug").
fn plain_letter(c: char) -> char {
    match c {
        'á' | 'à' | 'â' | 'ä' | 'ã' | 'å' => 'a',
        'ç' => 'c',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'ğ' => 'g',
        'ı' | 'í' | 'ì' | 'î' | 'ï' => 'i',
        'ñ' => 'n',
        'ó' | 'ò' | 'ô' | 'ö' | 'õ' => 'o',
        'ş' => 's',
        'ú' | 'ù' | 'û' | 'ü' => 'u',
        'ё' => 'е',
        c => c,
    }
}

/// Karşılaştırma için: küçük harf, aksanlar yalın, harf/rakam dışındakiler atılır ("Üç Kalp" == "Uc kalp!").
/// Latin olmayan alfabeler (Kiril, Japonca...) korunur.
fn fold(s: &str) -> String {
    s.chars().flat_map(char::to_lowercase).map(plain_letter).filter(|c| c.is_alphanumeric()).collect()
}

/// Bir başlığın karşılaştırılabilir biçimleri: olduğu gibi ve eklerden arındırılmış (boş olanlar atılır).
fn forms(title: &str) -> Vec<String> {
    [fold(title), fold(&clean_title(title))].into_iter().filter(|f| !f.is_empty()).collect()
}

/// Kayıttaki sanatçı alanı ("A, B", "A & B" olabilir) şarkının sanatçılarından birini taşıyor mu?
fn same_artist(found: &str, wanted: &[String]) -> bool {
    let found = fold(found);
    let inside = |long: &str, short: &str| short.chars().count() >= 3 && long.contains(short);
    !found.is_empty() && wanted.iter().map(|w| fold(w)).any(|w| !w.is_empty() && (found == w || inside(&found, &w) || inside(&w, &found)))
}

/// Aranan şarkı.
struct Song<'a> {
    artists: &'a [String],
    title: &'a str,
    duration_s: u64,
}

impl Song<'_> {
    fn gap(&self, x: &Value) -> Option<f64> {
        x["duration"].as_f64().map(|d| (d - self.duration_s as f64).abs())
    }

    /// Başlık (ekleri atılmış haliyle de) birebir aynı ve sanatçı tutuyor. Süre tek başına yetmez:
    /// aynı adlı bambaşka şarkılar çok, yanlış söz göstermektense hiç göstermemek iyidir.
    fn matches(&self, x: &Value) -> bool {
        let want = forms(self.title);
        forms(x["trackName"].as_str().unwrap_or("")).iter().any(|f| want.contains(f))
            && same_artist(x["artistName"].as_str().unwrap_or(""), self.artists)
    }

    /// Bundan iyisi aranmaz: aynı şarkı, süresi tutuyor, zamanlı sözü var.
    fn ideal(&self, x: &Value) -> bool {
        has_sync(x) && self.gap(x).is_some_and(|g| g <= 4.0) && self.matches(x)
    }

    fn lyrics(&self, x: &Value) -> Option<Lyrics> {
        let mut synced = x["syncedLyrics"].as_str().map(parse_lrc).unwrap_or_default();
        let mut plain = x["plainLyrics"].as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
        if !synced.is_empty() && self.gap(x).is_some_and(|g| g > SYNC_TOLERANCE_S) {
            // Başka sürümün zamanları: satır vurgulama kayardı, metin olarak gösterilir.
            if plain.is_none() {
                let text = synced.iter().map(|l| l.text.as_str()).collect::<Vec<_>>().join("\n");
                plain = Some(text.trim().to_string()).filter(|s| !s.is_empty());
            }
            synced.clear();
        }
        if synced.is_empty() && plain.is_none() {
            return None;
        }
        // Zamanlı söz varsa düz metne gerek yok (bellek).
        Some(Lyrics { plain: if synced.is_empty() { plain } else { None }, synced, instrumental: false })
    }

    /// Arama sonuçları içinden bu şarkıya ait en iyi sözü seçer: süresi tutan zamanlı, sonra süresi tutan,
    /// sonra zamanlı, sonra süresi en yakın olan.
    fn pick(&self, list: &[Value]) -> Option<Lyrics> {
        let mut ok: Vec<&Value> = list.iter().filter(|x| self.matches(x)).collect();
        ok.sort_by_key(|x| {
            let gap = self.gap(x);
            let near = gap.is_some_and(|g| g <= 4.0);
            (!(near && has_sync(x)), !near, !has_sync(x), gap.map_or(u64::MAX, |g| g as u64))
        });
        ok.into_iter().find_map(|x| self.lyrics(x))
    }

    /// Sözü olmadığı biliniyor mu: servis "enstrümantal" diyor ya da sürümün adı bunu söylüyor.
    fn instrumental(&self, list: &[Value]) -> bool {
        fold(self.title).contains("instrumental")
            || list.iter().any(|x| x["instrumental"].as_bool() == Some(true) && self.gap(x).is_none_or(|g| g <= SYNC_TOLERANCE_S) && self.matches(x))
    }
}

fn has_sync(x: &Value) -> bool {
    x["syncedLyrics"].as_str().is_some_and(|s| !s.is_empty())
}

/// `artists`: parçanın sanatçıları (ilki asıl sanatçı). `Ok(None)`: LRCLIB'de yok. `Err`: servise ulaşılamadı
/// (bu "yok" diye hatırlanmamalı, sonra yeniden denenebilir).
pub fn fetch_lyrics(artists: &[String], title: &str, duration_s: u64) -> Result<Option<Lyrics>, String> {
    let song = Song { artists, title, duration_s };
    let first = artists.first().map_or("", String::as_str);
    // "(Sittin' On) The Dock" gibi başlıklarda temizleme boş kalabilir: o zaman asıl başlık kullanılır.
    let short = Some(clean_title(title)).filter(|c| !c.is_empty()).unwrap_or_else(|| title.to_string());
    let both = format!("{first} {short}");
    let queries: [&[(&str, &str)]; 3] = [
        &[("track_name", &short), ("artist_name", first)],
        &[("q", &both)],           // sanatçı başka alanda ya da başka sırayla yazılmış
        &[("track_name", &short)], // sanatçı adı farklı harflerle yazılmış
    ];

    let mut found: Vec<Value> = Vec::new();
    let mut unreachable = false;
    for q in queries {
        match fetch_json(&format!("{BASE}/search"), q) {
            Fetched::Found(Value::Array(list)) => found.extend(list),
            Fetched::Failed => {
                unreachable = true;
                break;
            }
            _ => {}
        }
        if found.iter().any(|x| song.ideal(x)) {
            break;
        }
    }

    if let Some(lyrics) = song.pick(&found) {
        return Ok(Some(lyrics));
    }
    if unreachable {
        return Err("Söz servisi (LRCLIB) şu an yanıt vermiyor.".to_string());
    }
    Ok(song.instrumental(&found).then(|| Lyrics { synced: Vec::new(), plain: None, instrumental: true }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    fn pick(list: &[Value], artists: &[&str], title: &str, duration_s: u64) -> Option<Lyrics> {
        let artists = names(artists);
        Song { artists: &artists, title, duration_s }.pick(list)
    }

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
    fn folds_accents_and_keeps_other_alphabets() {
        assert_eq!(fold("Üç Kalp!"), "uckalp");
        assert_eq!(fold("ÇAĞRI Işık"), "cagriisik");
        assert_eq!(fold("İŞLER"), "isler");
        assert_eq!(fold("Обнял, поцеловал"), "обнялпоцеловал");
        assert_eq!(fold("ベサメ・ムーチョ"), "ベサメムーチョ");
        assert!(same_artist("Hüseyin Ay", &names(&["huseyin ay"])));
        assert!(same_artist("Lvbel C5 & ElGrandeToto", &names(&["Lvbel C5"])));
        assert!(same_artist("Hepsi, Yaşar", &names(&["Kürşat Başar", "Yaşar"])));
        assert!(!same_artist("Hepsi", &names(&["Ajda Pekkan"])));
        assert!(!same_artist("Yenice", &names(&["Ye"])));
    }

    #[test]
    fn picks_the_right_song_or_nothing() {
        let list = [
            json!({"trackName":"Üç Kalp","artistName":"Ajda Pekkan","duration":227,"plainLyrics":"yanlış"}),
            json!({"trackName":"Uc Kalp","artistName":"Kürşat Başar, Yeşim Salkım","duration":300,"plainLyrics":"başka sürüm"}),
            json!({"trackName":"Uc Kalp","artistName":"Kürşat Başar","duration":227,"syncedLyrics":"[00:01.00] doğru"}),
        ];
        let got = pick(&list, &["Kürşat Başar"], "Üç Kalp", 227).unwrap();
        assert_eq!(got.synced[0].text, "doğru");
        // Süre birebir aynı olsa da sanatçı tutmuyorsa seçilmez.
        assert!(pick(&list[..1], &["Biri"], "Üç Kalp", 227).is_none());
        // Latin olmayan başlıklar da eşleşir.
        let ru = [json!({"trackName":"Моя любовь","artistName":"Полина Крапива","duration":145,"plainLyrics":"да"})];
        assert!(pick(&ru, &["Полина Крапива"], "Моя любовь", 145).is_some());
    }

    #[test]
    fn another_version_is_shown_without_timestamps() {
        let list =
            [json!({"trackName":"Missing","artistName":"Everything But the Girl","duration":289,"syncedLyrics":"[00:01.00] bir\n[00:02.00] iki"})];
        let got = pick(&list, &["Everything But The Girl"], "Missing - 2013 Remaster", 247).unwrap();
        assert!(got.synced.is_empty());
        assert_eq!(got.plain.as_deref(), Some("bir\niki"));
    }

    #[test]
    fn does_not_match_a_longer_title_with_the_same_start() {
        let list = [json!({"trackName":"Aşkın Hali","artistName":"Tarkan","duration":200,"plainLyrics":"yanlış şarkı"})];
        assert!(pick(&list, &["Tarkan"], "Aşk", 200).is_none());
        // Ek içeren sürüm aynı şarkıdır.
        let list = [json!({"trackName":"Aşk - Remastered 2011","artistName":"Tarkan","duration":200,"plainLyrics":"doğru"})];
        assert!(pick(&list, &["Tarkan"], "Aşk", 200).is_some());
    }

    #[test]
    fn knows_instrumentals() {
        let list = [json!({"trackName":"Dharma","artistName":"Don Carlos","duration":302,"instrumental":true})];
        let artists = names(&["Don Carlos"]);
        assert!(Song { artists: &artists, title: "Dharma", duration_s: 302 }.instrumental(&list));
        assert!(!Song { artists: &artists, title: "Başka", duration_s: 302 }.instrumental(&list));
        assert!(Song { artists: &artists, title: "Recall - Instrumental", duration_s: 100 }.instrumental(&[]));
    }

    #[test]
    fn cleans_titles() {
        assert_eq!(clean_title("Song - Remastered 2011"), "Song");
        assert_eq!(clean_title("Song (feat. X)"), "Song");
        assert_eq!(clean_title("Song [Radio Edit]"), "Song");
        assert_eq!(clean_title("Song ft. X"), "Song");
        assert_eq!(clean_title("Plain"), "Plain");
    }
}
