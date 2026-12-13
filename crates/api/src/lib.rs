//! Spotify Web API istemcisi (Şubat 2026 sonrası uçlar).
//! Not: toplu getirme (/tracks?ids=) ve sanatçı top-tracks uçları kaldırıldı; kullanılmıyor.
//! Yanıtlar `serde_json::Value` üzerinden esnek okunur: Spotify alan değiştirirse uygulama çökmez, alan boş kalır.

mod bio;
mod lyrics;
mod model;
mod web;

pub use bio::artist_bio;
pub use lyrics::fetch_lyrics;
pub use model::*;

use serde_json::Value;
use std::fmt;
use web::AGENT;

const BASE: &str = "https://api.spotify.com/v1";

#[derive(Debug)]
pub enum ApiError {
    /// Erişim anahtarı geçersiz; yeniden giriş veya yenileme gerekir.
    Unauthorized,
    /// Spotify hız sınırı; bu kadar saniye sonra tekrar dene.
    RateLimited(u64),
    /// HTTP 403: içerik kapalı ya da hesap, Client ID'nin kullanıcı listesinde değil.
    Forbidden,
    /// Geçici sorun (ağ, Spotify 5xx, cihaz henüz kayıtlı değil): yeniden denemeye değer.
    Transient(String),
    Other(String),
}

impl fmt::Display for ApiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Unauthorized => write!(f, "Oturum geçersiz. Yeniden giriş yap."),
            Self::RateLimited(s) => write!(f, "Spotify isteği sınırladı. {s} saniye sonra tekrar dene."),
            Self::Forbidden => write!(f, "Spotify isteği başarısız: Bu içeriğe erişim izni yok (HTTP 403)."),
            Self::Transient(e) | Self::Other(e) => write!(f, "Spotify isteği başarısız: {e}"),
        }
    }
}

impl std::error::Error for ApiError {}

/// Geçici hatalarda denemeler arasındaki beklemeler (ms): toplam 3 deneme.
const RETRY_WAITS: [u64; 2] = [400, 1200];

/// Geçici hataları ve kısa hız sınırını (429) kullanıcıya göstermeden yeniden dener.
fn retrying<T>(mut request: impl FnMut() -> Result<T, ApiError>) -> Result<T, ApiError> {
    let mut waits = RETRY_WAITS.iter();
    loop {
        let result = request();
        let pause = match &result {
            Err(ApiError::Transient(_)) => waits.next().copied(),
            Err(ApiError::RateLimited(s)) if *s <= 3 => waits.next().map(|_| (*s).max(1) * 1000),
            _ => None,
        };
        match pause {
            Some(ms) => std::thread::sleep(std::time::Duration::from_millis(ms)),
            None => return result,
        }
    }
}

/// Bağlantı kurulamadı: ayrıntı kayda yazılır, kullanıcıya sade bir cümle gider.
fn offline(e: ureq::Error) -> String {
    eprintln!("Spotify bağlantı hatası: {e}");
    "İnternet bağlantını kontrol et.".into()
}

/// GET isteği; geçici hatalarda kendiliğinden yeniden dener.
fn get_value(token: &str, path: &str, query: &[(&str, &str)]) -> Result<Value, ApiError> {
    retrying(|| get_once(token, path, query))
}

fn get_once(token: &str, path: &str, query: &[(&str, &str)]) -> Result<Value, ApiError> {
    let mut req = AGENT.get(format!("{BASE}{path}")).header("Authorization", format!("Bearer {token}"));
    for (k, v) in query {
        req = req.query(k, v);
    }
    let mut resp = req.config().http_status_as_error(false).build().call().map_err(|e| ApiError::Transient(offline(e)))?;
    match resp.status().as_u16() {
        204 => Ok(Value::Null),
        200..=299 => resp.body_mut().read_json::<Value>().map_err(|e| ApiError::Other(e.to_string())),
        401 => Err(ApiError::Unauthorized),
        429 => {
            let wait = resp.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).unwrap_or(5);
            Err(ApiError::RateLimited(wait))
        }
        403 => Err(ApiError::Forbidden),
        404 => Err(ApiError::Other("İçerik bulunamadı (HTTP 404).".into())),
        s => {
            // Ayrıntıyı kayda yaz (hata ayıklama için); kullanıcıya sade mesaj gider.
            let body = resp.body_mut().read_to_string().unwrap_or_default();
            eprintln!("Spotify HTTP {s} {path}: {}", body.chars().take(300).collect::<String>());
            let text = format!("HTTP {s}");
            Err(if s >= 500 { ApiError::Transient(text) } else { ApiError::Other(text) })
        }
    }
}

/// Yazma isteği (PUT/POST/DELETE; gövde isteğe bağlı). 2xx başarılıdır; yanıt gövdesi varsa JSON olarak döner.
fn write(method: &str, token: &str, path: &str, query: &[(&str, &str)], body: Option<&Value>) -> Result<Value, ApiError> {
    retrying(|| write_once(method, token, path, query, body))
}

fn write_once(method: &str, token: &str, path: &str, query: &[(&str, &str)], body: Option<&Value>) -> Result<Value, ApiError> {
    // Yanıtı gelmeyen bir POST sunucuda işlenmiş olabilir (ör. şarkı sıraya iki kez girer): o yeniden denenmez.
    let failed = |text: String| if method == "POST" { ApiError::Other(text) } else { ApiError::Transient(text) };
    let url = format!("{BASE}{path}");
    let auth = format!("Bearer {token}");
    let mut resp = match method {
        "PUT" | "POST" => {
            let mut req = if method == "PUT" { AGENT.put(&url) } else { AGENT.post(&url) }.header("Authorization", &auth);
            for (k, v) in query {
                req = req.query(k, v);
            }
            let req = req.config().http_status_as_error(false).build();
            match body {
                Some(b) => req.send_json(b),
                None => req.send_empty(),
            }
        }
        "DELETE" => {
            let mut req = AGENT.delete(&url).header("Authorization", &auth);
            for (k, v) in query {
                req = req.query(k, v);
            }
            let req = req.config().http_status_as_error(false).build();
            match body {
                Some(b) => req.force_send_body().send_json(b),
                None => req.call(),
            }
        }
        _ => return Err(ApiError::Other("Desteklenmeyen istek türü.".into())),
    }
    .map_err(|e| failed(offline(e)))?;
    let status = resp.status().as_u16();
    let retry = resp.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).unwrap_or(5);
    let text = resp.body_mut().read_to_string().unwrap_or_default();
    let json: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    match status {
        200..=299 => Ok(json),
        401 => Err(ApiError::Unauthorized),
        403 => Err(ApiError::Other("Bu işlem için Spotify Premium gerekiyor veya izin yok (HTTP 403).".into())),
        // Yeni bağlanan cihazı Spotify birkaç saniye tanımayabiliyor; istek işlenmediği için yeniden denemek güvenli.
        404 if path.starts_with("/me/player") => {
            Err(ApiError::Transient("Çalma cihazı bulunamadı (HTTP 404). Birkaç saniye sonra tekrar dene.".into()))
        }
        404 => Err(ApiError::Other("İçerik bulunamadı (HTTP 404).".into())),
        429 => Err(ApiError::RateLimited(retry)),
        s => {
            // Spotify'ın verdiği gerekçeyi kayda yaz ve kısaca göster: "HTTP 400" tek başına bir şey anlatmaz.
            let why = json["error"]["message"].as_str().unwrap_or_default();
            eprintln!("Spotify HTTP {s} {method} {path}: {}", text.chars().take(300).collect::<String>());
            let text = if why.is_empty() { format!("HTTP {s}") } else { format!("HTTP {s}, {why}") };
            Err(if s >= 500 { failed(text) } else { ApiError::Other(text) })
        }
    }
}

fn send(method: &str, token: &str, path: &str, query: &[(&str, &str)], body: Option<&Value>) -> Result<(), ApiError> {
    write(method, token, path, query, body).map(|_| ())
}

/// Belirtilen cihazda çalmayı başlatır. `uris` doluysa o liste, değilse `context_uri` çalınır.
/// `offset_uri`: bağlam/listede başlanacak parça.
pub fn play(token: &str, device_id: &str, uris: &[String], context_uri: Option<&str>, offset_uri: Option<&str>) -> Result<(), ApiError> {
    let mut body = serde_json::Map::new();
    if let Some(c) = context_uri {
        body.insert("context_uri".into(), c.into());
    } else {
        body.insert("uris".into(), uris.into());
    }
    if let Some(o) = offset_uri {
        body.insert("offset".into(), serde_json::json!({ "uri": o }));
    }
    send("PUT", token, "/me/player/play", &[("device_id", device_id)], Some(&Value::Object(body)))
}

pub fn set_shuffle(token: &str, device_id: &str, on: bool) -> Result<(), ApiError> {
    send("PUT", token, "/me/player/shuffle", &[("state", if on { "true" } else { "false" }), ("device_id", device_id)], None)
}

/// `state`: "off" | "context" | "track"
pub fn set_repeat(token: &str, device_id: &str, state: &str) -> Result<(), ApiError> {
    send("PUT", token, "/me/player/repeat", &[("state", state), ("device_id", device_id)], None)
}

/// Hesaba bağlı Spotify Connect cihazları (GET /me/player/devices).
pub fn devices(token: &str) -> Result<Vec<Device>, ApiError> {
    let v = get_value(token, "/me/player/devices", &[])?;
    Ok(v["devices"].as_array().map(|a| a.iter().filter_map(Device::from_json).collect()).unwrap_or_default())
}

/// Çalmayı başka bir cihaza taşır (PUT /me/player).
pub fn transfer(token: &str, device_id: &str, play: bool) -> Result<(), ApiError> {
    send("PUT", token, "/me/player", &[], Some(&serde_json::json!({ "device_ids": [device_id], "play": play })))
}

/// Etkin cihazdaki çalma durumu (GET /me/player). Hiçbir yerde çalma yoksa `None`.
pub fn playback(token: &str) -> Result<Option<RemoteState>, ApiError> {
    let v = get_value(token, "/me/player", &[])?;
    if v.is_null() {
        return Ok(None);
    }
    let Some(device) = Device::from_json(&v["device"]) else { return Ok(None) };
    let repeat = match v["repeat_state"].as_str() {
        Some("context") => "all",
        Some("track") => "one",
        _ => "off",
    };
    Ok(Some(RemoteState {
        track: Track::from_json(&v["item"]),
        playing: v["is_playing"].as_bool().unwrap_or(false),
        position_ms: v["progress_ms"].as_u64().unwrap_or(0),
        shuffle: v["shuffle_state"].as_bool().unwrap_or(false),
        repeat: repeat.to_string(),
        device,
    }))
}

/// Uzak cihaza kumanda komutu gönderir. `command`: play | pause | next | previous | seek | volume.
/// `value`: seek için milisaniye, volume için yüzde (0-100); diğerlerinde kullanılmaz.
pub fn control(token: &str, device_id: &str, command: &str, value: i64) -> Result<(), ApiError> {
    match command {
        "play" => send("PUT", token, "/me/player/play", &[("device_id", device_id)], None),
        "pause" => send("PUT", token, "/me/player/pause", &[("device_id", device_id)], None),
        "next" => send("POST", token, "/me/player/next", &[("device_id", device_id)], None),
        "previous" => send("POST", token, "/me/player/previous", &[("device_id", device_id)], None),
        "seek" => send("PUT", token, "/me/player/seek", &[("position_ms", &value.max(0).to_string()), ("device_id", device_id)], None),
        "volume" => send("PUT", token, "/me/player/volume", &[("volume_percent", &value.clamp(0, 100).to_string()), ("device_id", device_id)], None),
        _ => Err(ApiError::Other("Bilinmeyen kumanda komutu.".into())),
    }
}

/// GET /me. Not: `product`/`country` alanları artık dönmüyor, Premium kontrolü buradan yapılamaz.
pub fn me(token: &str) -> Result<Profile, ApiError> {
    let v = get_value(token, "/me", &[])?;
    let id = v["id"].as_str().unwrap_or_default().to_string();
    Ok(Profile {
        name: v["display_name"].as_str().map(str::to_string).unwrap_or_else(|| id.clone()),
        id,
        avatar: model::pick_image_pub(&v["images"], 300),
        followers: v["followers"]["total"].as_u64(),
    })
}

fn check_range(range: &str) -> &'static str {
    match range {
        "short_term" => "short_term",
        "long_term" => "long_term",
        _ => "medium_term",
    }
}

/// En çok dinlenen sanatçılar (GET /me/top/artists). `range`: short_term | medium_term | long_term
pub fn top_artists(token: &str, range: &str) -> Result<Vec<Artist>, ApiError> {
    let v = get_value(token, "/me/top/artists", &[("limit", "10"), ("time_range", check_range(range))])?;
    Ok(page_of(&v, "", Artist::from_json).items)
}

/// En çok dinlenen şarkılar (GET /me/top/tracks).
pub fn top_tracks(token: &str, range: &str) -> Result<Vec<Track>, ApiError> {
    let v = get_value(token, "/me/top/tracks", &[("limit", "10"), ("time_range", check_range(range))])?;
    Ok(page_of(&v, "", Track::from_json).items)
}

/// Çalma sırası (GET /me/player/queue).
pub fn queue(token: &str) -> Result<QueueInfo, ApiError> {
    let v = get_value(token, "/me/player/queue", &[])?;
    Ok(QueueInfo {
        current: Track::from_json(&v["currently_playing"]),
        queue: v["queue"].as_array().map(|a| a.iter().filter_map(Track::from_json).collect()).unwrap_or_default(),
    })
}

/// Parçayı çalma sırasının sonuna ekler.
pub fn add_to_queue(token: &str, device_id: &str, uri: &str) -> Result<(), ApiError> {
    send("POST", token, "/me/player/queue", &[("uri", uri), ("device_id", device_id)], None)
}

fn page_of<T>(v: &Value, key: &str, map: impl Fn(&Value) -> Option<T>) -> Page<T> {
    let node = if key.is_empty() { v } else { &v[key] };
    let items = node["items"].as_array().map(|a| a.iter().filter_map(&map).collect()).unwrap_or_default();
    Page { items, total: node["total"].as_u64().unwrap_or(0), has_more: !node["next"].is_null() }
}

/// Beğenilen şarkılar (GET /me/tracks)
pub fn saved_tracks(token: &str, offset: u32) -> Result<Page<Track>, ApiError> {
    let off = offset.to_string();
    let v = get_value(token, "/me/tracks", &[("limit", "50"), ("offset", &off)])?;
    Ok(page_of(&v, "", |i| Track::from_json(&i["track"])))
}

/// Kayıtlı albümler (GET /me/albums)
pub fn saved_albums(token: &str, offset: u32) -> Result<Page<Album>, ApiError> {
    let off = offset.to_string();
    let v = get_value(token, "/me/albums", &[("limit", "50"), ("offset", &off)])?;
    Ok(page_of(&v, "", |i| Album::from_json(&i["album"])))
}

/// Takip edilen sanatçılar (GET /me/following?type=artist). İmleç tabanlıdır.
pub fn followed_artists(token: &str, after: Option<&str>) -> Result<CursorPage<Artist>, ApiError> {
    let mut q = vec![("type", "artist"), ("limit", "50")];
    if let Some(a) = after {
        q.push(("after", a));
    }
    let v = get_value(token, "/me/following", &q)?;
    let node = &v["artists"];
    let items = node["items"].as_array().map(|a| a.iter().filter_map(Artist::from_json).collect()).unwrap_or_default();
    let after = if node["next"].is_null() { None } else { node["cursors"]["after"].as_str().map(str::to_string) };
    Ok(CursorPage { items, after })
}

/// "Sanatçılarım": takip ettiklerin + beğendiğin şarkılar ve kayıtlı albümlerde en sık geçenler.
/// Spotify takip listesi boş dönse bile (ör. hiç sanatçı takip edilmemişse) kitaplığından sanatçılar çıkar.
pub fn library_artists(token: &str, limit: usize) -> Result<Vec<Artist>, ApiError> {
    let (tracks, albums, followed) = std::thread::scope(|s| {
        let t: Vec<_> = (0..4u32).map(|i| s.spawn(move || saved_tracks(token, i * 50))).collect();
        let a = s.spawn(|| saved_albums(token, 0));
        let f = s.spawn(|| followed_artists(token, None));
        (t.into_iter().map(|h| h.join()).collect::<Vec<_>>(), a.join(), f.join())
    });
    let tracks: Vec<Result<Page<Track>, ApiError>> =
        tracks.into_iter().map(|r| r.unwrap_or_else(|_| Err(ApiError::Other("Okuma kesildi.".into())))).collect();
    let albums = albums.unwrap_or_else(|_| Err(ApiError::Other("Okuma kesildi.".into())));
    let followed = followed.unwrap_or_else(|_| Err(ApiError::Other("Okuma kesildi.".into())));

    // Hiçbir kaynak okunamadıysa gerçek hatayı göster (ör. oturum süresi doldu).
    if tracks.iter().all(Result::is_err) && albums.is_err() && followed.is_err() {
        if let Some(Err(e)) = tracks.into_iter().next() {
            return Err(e);
        }
        return Err(ApiError::Other("Sanatçılar okunamadı.".into()));
    }

    // kimlik -> (ad, puan). Takip edilenler öne geçsin diye yüksek ağırlık alır.
    let mut score: std::collections::HashMap<String, (String, u32)> = std::collections::HashMap::new();
    let mut bump = |id: &str, name: &str, w: u32| score.entry(id.to_string()).or_insert_with(|| (name.to_string(), 0)).1 += w;
    if let Ok(f) = &followed {
        f.items.iter().for_each(|a| bump(&a.id, &a.name, 1000));
    }
    for page in tracks.iter().flatten() {
        for t in &page.items {
            for a in &t.artists {
                if let Some(id) = &a.id {
                    bump(id, &a.name, 1);
                }
            }
        }
    }
    if let Ok(p) = &albums {
        for al in &p.items {
            if let Some(id) = &al.artist_id {
                bump(id, &al.artist, 2);
            }
        }
    }
    let mut ranked: Vec<(String, String, u32)> = score.into_iter().map(|(id, (name, n))| (id, name, n)).collect();
    ranked.sort_by(|a, b| b.2.cmp(&a.2).then_with(|| a.1.cmp(&b.1)));
    ranked.truncate(limit);

    // Görselleri için tek tek sorgula (toplu uç kaldırıldı); 5'li gruplarla, sıra korunur.
    let mut out = Vec::with_capacity(ranked.len());
    for chunk in ranked.chunks(5) {
        let part: Vec<Option<Artist>> = std::thread::scope(|s| {
            let hs: Vec<_> = chunk
                .iter()
                .map(|(id, name, _)| {
                    s.spawn(move || {
                        get_value(token, &format!("/artists/{id}"), &[])
                            .ok()
                            .and_then(|v| Artist::from_json(&v))
                            .or_else(|| Some(Artist { id: id.clone(), name: name.clone(), cover: None, followers: None, genres: Vec::new() }))
                    })
                })
                .collect();
            hs.into_iter().map(|h| h.join().ok().flatten()).collect()
        });
        out.extend(part.into_iter().flatten());
    }
    Ok(out)
}

/// Sanatçı sayfası: bilgi + albümler + popüler parçalar.
/// `/artists/{id}/top-tracks` kaldırıldığı için parçalar `artist:"ad"` aramasından, ilgili sanatçıya ait olanlarla süzülür.
pub fn artist_page(token: &str, id: &str) -> Result<ArtistPage, ApiError> {
    let info = get_value(token, &format!("/artists/{id}"), &[])?;
    let artist = Artist::from_json(&info).ok_or_else(|| ApiError::Other("Sanatçı bilgisi okunamadı.".into()))?;
    let name = artist.name.clone();
    let (albums, singles, appears_on, compilations, tracks) = std::thread::scope(|s| {
        let albums = s.spawn(|| artist_releases(token, id, "album", 2));
        let singles = s.spawn(|| artist_releases(token, id, "single", 2));
        let appears = s.spawn(|| artist_releases(token, id, "appears_on", 1));
        let compilations = s.spawn(|| artist_releases(token, id, "compilation", 1));
        let tracks = s.spawn(|| artist_tracks(token, id, &name));
        (albums.join(), singles.join(), appears.join(), compilations.join(), tracks.join())
    });
    // Ana liste (albümler) hata verirse hatayı göster; diğer bölümler eksik kalırsa sayfa yine açılır.
    let albums = albums.map_err(|_| ApiError::Other("Albümler okunamadı.".into()))??;
    Ok(ArtistPage {
        artist,
        albums,
        singles: singles.ok().and_then(Result::ok).unwrap_or_default(),
        appears_on: appears_on.ok().and_then(Result::ok).unwrap_or_default(),
        compilations: compilations.ok().and_then(Result::ok).unwrap_or_default(),
        tracks: tracks.ok().unwrap_or_default(),
    })
}

/// Spotify'ın öneri ucu bu oturumda kapalı çıktıysa (yeni geliştirici uygulamalarında 403/404) bir daha denenmez.
static RELATED_CLOSED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Benzer sanatçılar: önce Spotify'ın "Hayranların beğendiği" önerisi, kapalıysa `candidates` içindeki
/// iş birlikçiler (kimlik, ad; en sık geçenden en aza, çağıran sıralar). Sayfadan ayrı yüklenir.
pub fn artist_related(token: &str, id: &str, candidates: &[(String, String)]) -> RelatedArtists {
    use std::sync::atomic::Ordering;
    if !RELATED_CLOSED.load(Ordering::Relaxed) {
        match get_value(token, &format!("/artists/{id}/related-artists"), &[]) {
            Ok(v) => {
                let items: Vec<Artist> =
                    v["artists"].as_array().map(|a| a.iter().filter_map(Artist::from_json).take(12).collect()).unwrap_or_default();
                if !items.is_empty() {
                    return RelatedArtists { kind: "related".into(), items };
                }
            }
            Err(ApiError::Forbidden | ApiError::Other(_)) => RELATED_CLOSED.store(true, Ordering::Relaxed),
            Err(_) => {}
        }
    }
    RelatedArtists { kind: "collab".into(), items: collaborators(token, candidates) }
}

/// İş birlikçilerin görselleri için tek tek sorgu (toplu uç kaldırıldı). Sıra korunur, en fazla 10.
fn collaborators(token: &str, candidates: &[(String, String)]) -> Vec<Artist> {
    let ranked = &candidates[..candidates.len().min(10)];
    std::thread::scope(|s| {
        let hs: Vec<_> = ranked
            .iter()
            .map(|(aid, name)| {
                s.spawn(move || {
                    get_value(token, &format!("/artists/{aid}"), &[]).ok().and_then(|v| Artist::from_json(&v)).unwrap_or(Artist {
                        id: aid.clone(),
                        name: name.clone(),
                        cover: None,
                        followers: None,
                        genres: Vec::new(),
                    })
                })
            })
            .collect();
        hs.into_iter().filter_map(|h| h.join().ok()).collect()
    })
}

/// Bir sanatçının bir gruptaki yayınları. Spotify bu uçta en fazla 10'luk sayfa kabul ediyor (Şubat 2026),
/// bu yüzden sayfalar paralel çekilir. Yeniden eskiye sıralı, aynı adlı sürümler tekilleştirilmiş döner.
fn artist_releases(token: &str, id: &str, group: &str, pages: u32) -> Result<Vec<Album>, ApiError> {
    let results: Vec<Result<Vec<Album>, ApiError>> = std::thread::scope(|s| {
        let hs: Vec<_> = (0..pages)
            .map(|i| {
                s.spawn(move || {
                    let off = (i * 10).to_string();
                    get_value(token, &format!("/artists/{id}/albums"), &[("include_groups", group), ("limit", "10"), ("offset", &off)])
                        .map(|v| page_of(&v, "", Album::from_json).items)
                })
            })
            .collect();
        hs.into_iter().map(|h| h.join().unwrap_or_else(|_| Err(ApiError::Other("Okuma kesildi.".into())))).collect()
    });
    let mut it = results.into_iter();
    // İlk sayfa hata verirse hatayı ilet; sonraki sayfalar eksik kalabilir.
    let mut out = it.next().unwrap_or_else(|| Ok(Vec::new()))?;
    for page in it.flatten() {
        out.extend(page);
    }
    let mut seen = std::collections::HashSet::new();
    out.retain(|a| seen.insert(a.name.to_lowercase()));
    out.sort_by(|a, b| b.released.cmp(&a.released));
    Ok(out)
}

/// "Popüler" parçalar: top-tracks ucu kaldırıldığı için `artist:"ad"` aramasının iki sayfasından,
/// yalnızca bu sanatçıya ait olanlar (Spotify'ın alaka sırası korunur).
fn artist_tracks(token: &str, id: &str, name: &str) -> Vec<Track> {
    let q = format!("artist:\"{name}\"");
    let pages: Vec<Vec<Track>> = std::thread::scope(|s| {
        let hs: Vec<_> = (0..2u32)
            .map(|i| {
                let q = &q;
                s.spawn(move || {
                    let off = (i * 10).to_string();
                    get_value(token, "/search", &[("q", q), ("type", "track"), ("limit", "10"), ("offset", &off)])
                        .map(|v| page_of(&v, "tracks", Track::from_json).items)
                        .unwrap_or_default()
                })
            })
            .collect();
        hs.into_iter().map(|h| h.join().unwrap_or_default()).collect()
    });
    let mut seen = std::collections::HashSet::new();
    pages
        .into_iter()
        .flatten()
        .filter(|t| t.artists.iter().any(|a| a.id.as_deref() == Some(id)))
        .filter(|t| seen.insert(t.title.to_lowercase()))
        .collect()
}

/// Çalma listelerim (GET /me/playlists)
pub fn my_playlists(token: &str, offset: u32) -> Result<Page<Playlist>, ApiError> {
    let off = offset.to_string();
    let v = get_value(token, "/me/playlists", &[("limit", "50"), ("offset", &off)])?;
    Ok(page_of(&v, "", Playlist::from_json))
}

/// Çalma listesi parçaları. Şubat 2026 sonrası uç `/items`; yalnızca sahibi olduğun/ortak olduğun listeler döner.
pub fn playlist_items(token: &str, id: &str, offset: u32) -> Result<Page<Track>, ApiError> {
    let off = offset.to_string();
    let v = get_value(token, &format!("/playlists/{id}/items"), &[("limit", "50"), ("offset", &off)])?;
    // Yeni şemada `item`, eskisinde `track` alanı.
    Ok(page_of(&v, "", |i| Track::from_json(if i["item"].is_object() { &i["item"] } else { &i["track"] })))
}

/* ---------- Kitaplık ve çalma listesi düzenleme (Şubat 2026 sonrası uçlar) ---------- */

/// Spotify kimliği: yalnızca harf-rakam. Yola/sorguya girmeden önce doğrulanır.
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// `spotify:track|album|playlist|episode:<kimlik>` biçimi.
fn valid_uri(uri: &str) -> bool {
    let mut p = uri.split(':');
    matches!((p.next(), p.next(), p.next(), p.next()), (Some("spotify"), Some("track" | "album" | "playlist" | "episode"), Some(id), None) if valid_id(id))
}

fn check_uris(uris: &[String]) -> Result<(), ApiError> {
    if uris.iter().all(|u| valid_uri(u)) {
        Ok(())
    } else {
        Err(ApiError::Other("Geçersiz Spotify bağlantısı.".into()))
    }
}

fn check_playlist(id: &str) -> Result<(), ApiError> {
    if valid_id(id) {
        Ok(())
    } else {
        Err(ApiError::Other("Geçersiz çalma listesi.".into()))
    }
}

/// Kitaplığa kaydeder (`saved`) ya da kitaplıktan çıkarır: şarkı, albüm, çalma listesi.
/// PUT/DELETE /me/library; istek başına en çok 40 öğe.
pub fn library_set(token: &str, uris: &[String], saved: bool) -> Result<(), ApiError> {
    check_uris(uris)?;
    for chunk in uris.chunks(40) {
        send(if saved { "PUT" } else { "DELETE" }, token, "/me/library", &[("uris", &chunk.join(","))], None)?;
    }
    Ok(())
}

/// Her bağlantı kitaplıkta kayıtlı mı? Sonuç, girişle aynı sırada. GET /me/library/contains (en çok 40).
pub fn library_contains(token: &str, uris: &[String]) -> Result<Vec<bool>, ApiError> {
    check_uris(uris)?;
    let mut out = Vec::with_capacity(uris.len());
    for chunk in uris.chunks(40) {
        let v = get_value(token, "/me/library/contains", &[("uris", &chunk.join(","))])?;
        out.extend((0..chunk.len()).map(|i| v[i].as_bool().unwrap_or(false)));
    }
    Ok(out)
}

/// Çalma listesinin sonuna parça ekler (POST /playlists/{id}/items, istek başına en çok 100).
pub fn playlist_add(token: &str, id: &str, uris: &[String]) -> Result<(), ApiError> {
    check_playlist(id)?;
    check_uris(uris)?;
    for chunk in uris.chunks(100) {
        send("POST", token, &format!("/playlists/{id}/items"), &[], Some(&serde_json::json!({ "uris": chunk })))?;
    }
    Ok(())
}

/// Parçaları çalma listesinden çıkarır (DELETE /playlists/{id}/items). Aynı parça birden çok kez varsa hepsi çıkar.
pub fn playlist_remove(token: &str, id: &str, uris: &[String]) -> Result<(), ApiError> {
    check_playlist(id)?;
    check_uris(uris)?;
    for chunk in uris.chunks(100) {
        let items: Vec<Value> = chunk.iter().map(|u| serde_json::json!({ "uri": u })).collect();
        send("DELETE", token, &format!("/playlists/{id}/items"), &[], Some(&serde_json::json!({ "items": items })))?;
    }
    Ok(())
}

/// Yeni, özel (gizli) çalma listesi oluşturur (POST /me/playlists).
pub fn playlist_create(token: &str, name: &str) -> Result<Playlist, ApiError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(ApiError::Other("Çalma listesi adı boş olamaz.".into()));
    }
    let v = write("POST", token, "/me/playlists", &[], Some(&serde_json::json!({ "name": name, "public": false })))?;
    Playlist::from_json(&v).ok_or_else(|| ApiError::Other("Çalma listesi oluşturulamadı.".into()))
}

/// Çalma listesini yeniden adlandırır (PUT /playlists/{id}).
pub fn playlist_rename(token: &str, id: &str, name: &str) -> Result<(), ApiError> {
    check_playlist(id)?;
    let name = name.trim();
    if name.is_empty() {
        return Err(ApiError::Other("Çalma listesi adı boş olamaz.".into()));
    }
    send("PUT", token, &format!("/playlists/{id}"), &[], Some(&serde_json::json!({ "name": name })))
}

/// Son çalınanlar (GET /me/player/recently-played)
pub fn recently_played(token: &str) -> Result<Vec<PlayedTrack>, ApiError> {
    let v = get_value(token, "/me/player/recently-played", &[("limit", "50")])?;
    let items = v["items"].as_array().map(Vec::as_slice).unwrap_or_default();
    Ok(items
        .iter()
        .filter_map(|i| {
            Some(PlayedTrack { track: Track::from_json(&i["track"])?, played_at: i["played_at"].as_str().unwrap_or_default().to_string() })
        })
        .collect())
}

/// Albüm parçaları (GET /albums/{id}/tracks, sayfa başına 50). Parça nesnelerinde albüm bilgisi yok; çağıran verir.
pub fn album_tracks(token: &str, album: &AlbumRef) -> Result<Vec<Track>, ApiError> {
    let mut out = Vec::new();
    for page in 0..10u32 {
        let off = (page * 50).to_string();
        let v = get_value(token, &format!("/albums/{}/tracks", album.id), &[("limit", "50"), ("offset", &off)])?;
        let part = page_of(&v, "", |i| Track::from_json_with_album(i, album));
        out.extend(part.items);
        if !part.has_more {
            break;
        }
    }
    Ok(out)
}

/// Arama. Şubat 2026'dan beri `limit` en fazla 10.
pub fn search(token: &str, q: &str) -> Result<SearchResults, ApiError> {
    let v = get_value(token, "/search", &[("q", q), ("type", "track,album,artist,playlist"), ("limit", "10")])?;
    Ok(SearchResults {
        tracks: page_of(&v, "tracks", Track::from_json).items,
        albums: page_of(&v, "albums", Album::from_json).items,
        artists: page_of(&v, "artists", Artist::from_json).items,
        playlists: page_of(&v, "playlists", Playlist::from_json).items,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn track_parses_and_picks_cover() {
        let v = json!({
            "id": "t1", "uri": "spotify:track:t1", "name": "Şarkı", "duration_ms": 180000,
            "artists": [{"id":"a1","name":"Sanatçı"}],
            "album": {"id":"al1","name":"Albüm","images":[{"url":"big","width":640},{"url":"mid","width":300},{"url":"small","width":64}]}
        });
        let t = Track::from_json(&v).unwrap();
        assert_eq!(t.title, "Şarkı");
        assert_eq!(t.artist_line(), "Sanatçı");
        assert_eq!(t.album.cover.as_deref(), Some("mid"));
        assert_eq!(t.source, Source::Spotify);
    }

    #[test]
    fn device_parses_and_skips_restricted() {
        let d = Device::from_json(&json!({"id":"d1","name":"Telefon","type":"Smartphone","is_active":true,"volume_percent":150})).unwrap();
        assert_eq!((d.name.as_str(), d.kind.as_str(), d.active, d.volume), ("Telefon", "Smartphone", true, Some(100)));
        // Kimliği olmayan (kısıtlı) cihaz atlanır
        assert!(Device::from_json(&json!({"id":null,"name":"Kısıtlı"})).is_none());
    }

    #[test]
    fn null_track_is_skipped() {
        assert!(Track::from_json(&Value::Null).is_none());
    }

    #[test]
    fn only_wellformed_uris_and_ids_pass() {
        assert!(valid_uri("spotify:track:4iV5W9uYEdYUVa79Axb7Rh"));
        assert!(valid_uri("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"));
        assert!(!valid_uri("spotify:artist:4iV5W9uYEdYUVa79Axb7Rh")); // sanatçı takibi bu sürümde yok
        assert!(!valid_uri("spotify:track:abc,spotify:track:def")); // virgülle ikinci öğe sokulamaz
        assert!(!valid_uri("spotify:track:"));
        assert!(!valid_uri("https://open.spotify.com/track/x"));
        assert!(valid_id("3cEYpjA9oz9GiPac4AsH4n"));
        assert!(!valid_id("../me"));
        assert!(!valid_id("a/b"));
        assert!(!valid_id(""));
    }

    #[test]
    fn playlist_knows_owner_and_collaboration() {
        let v = serde_json::json!({ "id": "p1", "name": "Yol", "owner": { "id": "u1", "display_name": "Ali" }, "collaborative": true, "images": [] });
        let p = Playlist::from_json(&v).unwrap();
        assert_eq!((p.owner_id.as_str(), p.collaborative), ("u1", true));
    }

    #[test]
    fn page_maps_and_skips_nulls() {
        let v =
            json!({"items":[{"track":{"id":"1","name":"a","uri":"u","duration_ms":1,"artists":[],"album":{}}},{"track":null}],"total":2,"next":null});
        let p = page_of(&v, "", |i| Track::from_json(&i["track"]));
        assert_eq!(p.items.len(), 1);
        assert!(!p.has_more);
    }
}
