//! Kaynaktan bağımsız ortak modeller. `source` alanı sayesinde ileride yerel dosyalar aynı modeli kullanır.

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistRef {
    pub id: Option<String>,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AlbumRef {
    pub id: String,
    pub name: String,
    pub cover: Option<String>,
}

/// Parçanın hangi kaynaktan çalınacağı. Yerel dosyalar eklenince `Local` kullanılacak.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Spotify,
    Local,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    /// Spotify için `spotify:track:...`, yerel dosya için dosya yolu.
    pub uri: String,
    pub title: String,
    pub artists: Vec<ArtistRef>,
    pub album: AlbumRef,
    pub duration_ms: u64,
    pub source: Source,
}

/// "Son çalınanlar" kaydı: parça + Spotify'ın yazdığı dinleme zamanı (ISO 8601, UTC).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayedTrack {
    pub track: Track,
    pub played_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Album {
    pub id: String,
    pub name: String,
    pub artist: String,
    /// Ana sanatçının kimliği (sanatçı sayfasına bağlantı için)
    pub artist_id: Option<String>,
    pub cover: Option<String>,
    /// Çıkış tarihi ("2024", "2024-05" ya da "2024-05-17"); bilinmiyorsa boş.
    pub released: String,
    /// "album" | "single" | "compilation"
    pub kind: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Artist {
    pub id: String,
    pub name: String,
    pub cover: Option<String>,
    /// Takipçi sayısı (Spotify bu alanı vermeyebilir)
    pub followers: Option<u64>,
    pub genres: Vec<String>,
}

/// Kullanıcının kendi profili.
#[derive(Debug, Clone, Serialize)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub avatar: Option<String>,
    pub followers: Option<u64>,
}

/// Çalma sırası: şu an çalan + sıradakiler.
#[derive(Debug, Clone, Serialize)]
pub struct QueueInfo {
    pub current: Option<Track>,
    pub queue: Vec<Track>,
}

/// Spotify Connect cihazı (bu bilgisayar, telefon, hoparlör...).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    pub name: String,
    /// "Computer" | "Smartphone" | "Speaker" | "TV" ... (Spotify'ın verdiği tür)
    pub kind: String,
    pub active: bool,
    /// 0-100; bazı cihazlar ses ayarını desteklemez.
    pub volume: Option<u8>,
}

impl Device {
    pub fn from_json(v: &Value) -> Option<Device> {
        // Kimliği olmayan (kısıtlı) cihazlar uzaktan yönetilemez.
        let id = v["id"].as_str()?.to_string();
        Some(Device {
            id,
            name: v["name"].as_str().unwrap_or("Bilinmeyen cihaz").to_string(),
            kind: v["type"].as_str().unwrap_or("Unknown").to_string(),
            active: v["is_active"].as_bool().unwrap_or(false),
            volume: v["volume_percent"].as_u64().map(|p| p.min(100) as u8),
        })
    }
}

/// Başka bir cihazda süren çalmanın anlık durumu (uzaktan kumanda için).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteState {
    pub track: Option<Track>,
    pub playing: bool,
    pub position_ms: u64,
    pub shuffle: bool,
    /// "off" | "all" | "one" (arayüzün kullandığı adlar)
    pub repeat: String,
    pub device: Device,
}

#[derive(Debug, Clone, Serialize)]
pub struct LyricLine {
    pub ms: u64,
    pub text: String,
}

/// Şarkı sözü: zamanlı satırlar varsa `synced`, yoksa düz metin. `instrumental`: parçanın sözü olmadığı biliniyor.
#[derive(Debug, Clone, Serialize)]
pub struct Lyrics {
    pub synced: Vec<LyricLine>,
    pub plain: Option<String>,
    pub instrumental: bool,
}

/// Sanatçı hakkında kısa tanıtım yazısı ve kaynağı.
#[derive(Debug, Clone, Serialize)]
pub struct Bio {
    pub text: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    pub id: String,
    pub name: String,
    pub owner: String,
    /// Sahibin kullanıcı kimliği: düzenleme yetkisini anlamak için.
    pub owner_id: String,
    /// Ortak çalışılan liste: sahibi olmayanlar da parça ekleyip çıkarabilir.
    pub collaborative: bool,
    pub cover: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Page<T> {
    pub items: Vec<T>,
    pub total: u64,
    #[serde(rename = "hasMore")]
    pub has_more: bool,
}

/// İmleç tabanlı sayfa (takip edilen sanatçılar gibi).
#[derive(Debug, Clone, Serialize)]
pub struct CursorPage<T> {
    pub items: Vec<T>,
    pub after: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistPage {
    pub artist: Artist,
    /// Stüdyo albümleri (yeniden eskiye)
    pub albums: Vec<Album>,
    /// Single ve EP'ler (yeniden eskiye)
    pub singles: Vec<Album>,
    /// Sanatçının konuk olduğu yayınlar
    pub appears_on: Vec<Album>,
    /// Derlemeler
    pub compilations: Vec<Album>,
    /// "Popüler": top-tracks ucu kaldırıldığı için arama sonucundan türetilir.
    pub tracks: Vec<Track>,
}

/// Sanatçı sayfasının "benzer sanatçılar" bölümü. Sayfadan ayrı yüklenir ki sayfa beklemesin.
#[derive(Debug, Clone, Serialize)]
pub struct RelatedArtists {
    /// "related" (Spotify önerisi) | "collab" (parçalardan türetilen iş birlikleri)
    pub kind: String,
    pub items: Vec<Artist>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SearchResults {
    pub tracks: Vec<Track>,
    pub albums: Vec<Album>,
    pub artists: Vec<Artist>,
    pub playlists: Vec<Playlist>,
}

/// Arayüzde ~200 px kartlar için yeterli en küçük görseli seç (RAM/bant genişliği).
fn pick_image(images: &Value, want: u64) -> Option<String> {
    let arr = images.as_array()?;
    let mut best: Option<(&Value, u64)> = None;
    for img in arr {
        let w = img["width"].as_u64().unwrap_or(0);
        let ok = w >= want;
        match best {
            None => best = Some((img, w)),
            Some((_, bw)) => {
                let best_ok = bw >= want;
                // yeterli olanlar arasında en küçüğü; hiçbiri yeterli değilse en büyüğü
                if (ok && !best_ok) || (ok && best_ok && w < bw) || (!ok && !best_ok && w > bw) {
                    best = Some((img, w));
                }
            }
        }
    }
    best.and_then(|(i, _)| i["url"].as_str().map(str::to_string))
}

/// `pick_image`'in crate dışına açık hali.
pub(crate) fn pick_image_pub(images: &Value, want: u64) -> Option<String> {
    pick_image(images, want)
}

fn s(v: &Value) -> String {
    v.as_str().unwrap_or_default().to_string()
}

impl Track {
    pub fn artist_line(&self) -> String {
        self.artists.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", ")
    }

    pub fn from_json(v: &Value) -> Option<Track> {
        if !v.is_object() || v["id"].is_null() {
            return None; // yerel dosya/silinmiş parça vb.
        }
        let album = AlbumRef { id: s(&v["album"]["id"]), name: s(&v["album"]["name"]), cover: pick_image(&v["album"]["images"], 300) };
        Self::build(v, album)
    }

    pub fn from_json_with_album(v: &Value, album: &AlbumRef) -> Option<Track> {
        if !v.is_object() || v["id"].is_null() {
            return None;
        }
        Self::build(v, album.clone())
    }

    fn build(v: &Value, album: AlbumRef) -> Option<Track> {
        Some(Track {
            id: s(&v["id"]),
            uri: s(&v["uri"]),
            title: s(&v["name"]),
            artists: v["artists"]
                .as_array()
                .map(|a| a.iter().map(|x| ArtistRef { id: x["id"].as_str().map(str::to_string), name: s(&x["name"]) }).collect())
                .unwrap_or_default(),
            album,
            duration_ms: v["duration_ms"].as_u64().unwrap_or(0),
            source: Source::Spotify,
        })
    }
}

impl Album {
    pub fn from_json(v: &Value) -> Option<Album> {
        if !v.is_object() || v["id"].is_null() {
            return None;
        }
        Some(Album {
            id: s(&v["id"]),
            name: s(&v["name"]),
            artist: v["artists"].as_array().map(|a| a.iter().map(|x| s(&x["name"])).collect::<Vec<_>>().join(", ")).unwrap_or_default(),
            artist_id: v["artists"][0]["id"].as_str().map(str::to_string),
            cover: pick_image(&v["images"], 300),
            released: s(&v["release_date"]),
            kind: match v["album_type"].as_str() {
                Some("single") => "single",
                Some("compilation") => "compilation",
                _ => "album",
            }
            .to_string(),
        })
    }
}

impl Artist {
    pub fn from_json(v: &Value) -> Option<Artist> {
        if !v.is_object() || v["id"].is_null() {
            return None;
        }
        Some(Artist {
            id: s(&v["id"]),
            name: s(&v["name"]),
            cover: pick_image(&v["images"], 300),
            followers: v["followers"]["total"].as_u64(),
            genres: v["genres"].as_array().map(|g| g.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default(),
        })
    }
}

impl Playlist {
    pub fn from_json(v: &Value) -> Option<Playlist> {
        if !v.is_object() || v["id"].is_null() {
            return None;
        }
        Some(Playlist {
            id: s(&v["id"]),
            name: s(&v["name"]),
            owner: s(&v["owner"]["display_name"]),
            owner_id: s(&v["owner"]["id"]),
            collaborative: v["collaborative"].as_bool().unwrap_or(false),
            cover: pick_image(&v["images"], 300),
        })
    }
}
