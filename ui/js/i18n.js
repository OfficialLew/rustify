// Dil desteği (Türkçe / İngilizce). Anahtar, Türkçe metnin kendisidir: Türkçe'de metin olduğu gibi,
// İngilizce'de aşağıdaki sözlükten gelir; sözlükte yoksa Türkçe metin gösterilir (hiçbir zaman boş kalmaz).
// Değişken: t("{n} şarkı", { n: 3 }).
import { prefs } from "./prefs.js";

const EN = {
  // Gezinme
  "Ana Sayfa": "Home", "Ara": "Search", "Kitaplık": "Library", "Beğenilen Şarkılar": "Liked Songs",
  "Çalma listeleri": "Playlists", "Çalma listelerini gizle": "Hide playlists", "Çalma listelerini göster": "Show playlists",
  "Ayarlar": "Settings", "Profilim": "My profile", "Çıkış yap": "Sign out", "Temayı değiştir": "Switch theme", "Geri": "Back",
  // Ortak
  "Tekrar dene": "Try again", "Tümünü göster ({n})": "Show all ({n})", "Daha fazla": "Load more", "Daha fazla göster": "Show more", "Daha az göster": "Show less",
  "Çal": "Play", "Karıştır": "Shuffle", "Sıraya ekle": "Add to queue", "\"{title}\" sıraya eklendi.": "\"{title}\" added to the queue.",
  "Beklenmeyen hata: {msg}": "Unexpected error: {msg}", "Beklenmeyen bir hata oluştu.": "Something went wrong.",
  "Rustify'ı masaüstü uygulaması olarak aç.": "Open Rustify as a desktop app.",
  // Ana sayfa
  "Son çalınanlar": "Recently played", "Son çalınan şarkılar": "Recently played songs", "{h} sa {m} dk": "{h} hr {m} min", "{m} dk": "{m} min",
  "Ayarlar (yeni sürüm var)": "Settings (update available)", "Güncelleme": "Updates",
  "Yeni sürüm var: {v}. Ayarlar'dan güncelleyebilirsin.": "New version available: {v}. You can update from Settings.",
  "Rustify güncellensin mi?": "Update Rustify?", "Güncelle": "Update",
  "Rustify {v} indirilip kurulur ve uygulama yeniden başlar. Çalan müzik durur.": "Rustify {v} will be downloaded and installed, and the app will restart. Music will stop.",
  "Yeni sürüm: {v}": "New version: {v}", "Şimdi güncelle": "Update now", "Güncellemeleri denetle": "Check for updates",
  "İndiriliyor…": "Downloading…", "Denetleniyor…": "Checking…", "En son sürümdesin.": "You're on the latest version.",
  "Zaten en son sürümdesin.": "You're already on the latest version.",
  "Güncelleme denetlenemedi. İnternet bağlantını kontrol et.": "Couldn't check for updates. Check your internet connection.",
  "Yeni sürümler GitHub'dan alınır. Her güncelleme imzalıdır; imzası uyuşmayan paket kurulmaz.": "New versions come from GitHub. Every update is signed; a package with a bad signature is never installed.",
  "Açılışta güncellemeleri denetle": "Check for updates on startup",
  "Rustify açılırken yeni sürüm olup olmadığına bakar; GitHub'a yalnızca sürüm numarası sorulur. Kurulum her zaman senin onayınla olur.": "Rustify checks for a new version at startup; only the version number is sent to GitHub. Installing always needs your OK.", "Söz servisi (LRCLIB) şu an yanıt vermiyor.": "The lyrics service (LRCLIB) is not responding right now.", "Henüz dinleme geçmişin yok.": "You have no listening history yet.", "Beğenilen şarkılar": "Liked songs",
  // Arama
  "Şarkı, sanatçı, albüm": "Song, artist, album", "Sanatçılar": "Artists", "Şarkılar": "Songs", "Albümler": "Albums", "Sonuç bulunamadı.": "No results found.",
  // Kitaplık
  "Henüz sanatçı yok. Şarkı beğendikçe burada görünür.": "No artists yet. They appear here as you like songs.", "Kayıtlı albümün yok.": "You have no saved albums.",
  // Tür adları
  "Albüm": "Album", "Single / EP": "Single / EP", "Derleme": "Compilation", "Sanatçı": "Artist", "Profil": "Profile",
  // Sanatçı sayfası
  "Takipçi": "Followers", "{n} takipçi": "{n} followers", "Kitaplığında {n} şarkı": "{n} songs in your library", "{n} şarkı": "{n} songs", "Takip ettiğin sanatçılar": "Artists you follow", "Yayın": "Releases", "Yayın yılları": "Active years",
  "Kaynak: {src}": "Source: {src}", "Popüler": "Popular", "Single'lar ve EP'ler": "Singles & EPs", "Derlemeler": "Compilations", "Yer aldığı yayınlar": "Appears on",
  "Hakkında": "About", "Beğendiğin şarkılar": "Songs you like", "Diskografi": "Discography", "Tümü": "All", "Popüler sürümler": "Popular releases",
  "Hayranların beğendiği": "Fans also like", "Birlikte çalıştığı sanatçılar": "Collaborators",
  "Bu sanatçı için gösterilecek yayın bulunamadı.": "No releases to show for this artist.", "Vikipedi": "Wikipedia",
  "Sanatçıyı karıştır": "Shuffle artist",
  // Profil
  "Çalma listesi": "Playlist", "Beğenilen şarkı": "Liked songs", "Kayıtlı albüm": "Saved albums", "Sanatçı sayısı": "Artists", "Kitaplıktaki sanatçı": "Artists in library",
  "Dinleme alışkanlıkların": "Your listening", "En çok dinlediğin sanatçılar": "Your top artists", "En çok dinlediğin şarkılar": "Your top tracks",
  "Son 4 hafta": "Last 4 weeks", "Son 6 ay": "Last 6 months", "Tüm zamanlar": "All time", "Zaman aralığı": "Time range",
  "Spotify bu dinleme istatistiklerini bu uygulamaya açmıyor.": "Spotify doesn't share these listening stats with this app.",
  "Bu aralıkta yeterli dinleme verisi yok.": "Not enough listening data in this range.", "Çalma listelerin": "Your playlists",
  // Ayarlar
  "Görünüm": "Appearance", "Tema": "Theme", "Koyu, açık ya da Windows'un ayarını izle.": "Dark, light, or follow Windows.", "Koyu": "Dark", "Açık": "Light", "Sistem": "System",
  "Kapaktan renk": "Cover colors", "Çalan şarkının kapağından Şu an çalan ekranının arka plan renklerini üretir.": "Builds the background glow of the app and Now Playing from the cover art.",
  "Arka plan renk yoğunluğu": "Background glow", "Arka plandaki renk geçişlerinin ne kadar belirgin olacağını ayarlar.": "How strong the colored glow behind the app is.",
  "Soluk": "Soft", "Normal": "Normal", "Canlı": "Vivid",
  "Dil": "Language", "Uygulamanın dilini seç.": "Choose the language of the app.", "Türkçe": "Türkçe", "English": "English",
  "Çalma listelerini kenar çubuğunda göster": "Show playlists in the sidebar", "Gizlediğinde yalnızca çalma listeleri gizlenir; Beğenilen Şarkılar yerinde kalır.": "Hiding only hides playlists; Liked Songs stays in place.",
  "Çalma": "Playback", "Ses kalitesi ve normalleştirme": "Audio quality and normalization", "Spotify'ın resmi oynatıcısı bunları kendisi yönetir; buradan değiştirilemez.": "Spotify's official player manages these; they can't be changed here.", "Otomatik": "Automatic",
  "Klavye kısayolları": "Keyboard shortcuts", "Boşluk": "Space", " oynat / duraklat": " play / pause", " sonraki": " next", " önceki": " previous", " ses": " volume", " sessize al": " mute", " tam ekran": " fullscreen", " verileri yenile": " refresh data", " Şu an çalanı kapat": " close Now Playing",
  "Kapatınca arka planda çal": "Keep playing in background when closed", "Pencereyi kapatınca Rustify sistem tepsisine iner, müzik durmaz. Tamamen kapatmak için tepsi simgesine sağ tıkla.": "Closing the window sends Rustify to the system tray and the music keeps playing. Right-click the tray icon to quit completely.",
  "Windows ile başlat": "Start with Windows", "Bilgisayar açılınca Rustify tepside sessizce başlar.": "Rustify starts quietly in the tray when your computer starts.",
  "Şarkı değişince bildirim göster": "Show a notification when the song changes", "Yalnızca pencere arka plandayken ya da tepsideyken gösterilir.": "Only shown while the window is in the background or in the tray.", "Şarkı bildirimi": "Song notification",
  "Rustify'ı tamamen kapat": "Quit Rustify completely", "Müzik de durur.": "The music stops too.", "Uygulamayı kapat": "Quit",
  "Veri": "Data", "Önbelleği temizle": "Clear cache", "Bellekte tutulan listeler silinir ve yeniden yüklenir.": "Lists kept in memory are discarded and reloaded.", "Temizle": "Clear",
  "Önbellek temizlendi. Listeler yeniden yüklenecek.": "Cache cleared. Lists will reload.",
  "Hesap": "Account", "Bağlı hesap": "Connected account", "Giriş ekranından Client ID'yi de değiştirebilirsin.": "You can also change the Client ID on the sign-in screen.",
  "Müzik Spotify'dan gelir. Şarkı sözleri LRCLIB'den, sanatçı tanıtımları Vikipedi'den alınır; bu servislere yalnızca şarkı ve sanatçı adı gönderilir.": "Music comes from Spotify. Lyrics come from LRCLIB and artist bios from Wikipedia; only the song and artist name are sent to these services.",
  // Liste / albüm
  "Bu listede gösterilebilecek parça yok.": "There are no tracks to show in this list.",
  "Spotify, başkalarına ait ve Spotify'ın kendi çalma listelerinin içeriğini bu tür uygulamalara kapattı. Yalnızca sahibi veya ortağı olduğun listeler açılır.": "Spotify has closed the contents of other people's playlists and Spotify's own playlists to apps like this one. Only playlists you own or collaborate on can be opened.",
  // Oynatıcı
  "Önceki": "Previous", "Oynat": "Play", "Sonraki": "Next", "Tekrarla": "Repeat", "Duraklat": "Pause", "İlerleme": "Progress", "Ses": "Volume",
  "Sesi aç": "Unmute", "Sesi kapat": "Mute", "Şu an çalan": "Now Playing", "Şarkı sözleri": "Lyrics", "Kuyruk": "Queue", "Cihazlar": "Devices", "Kapat": "Close",
  "Bu şarkı için söz bulunamadı.": "No lyrics found for this song.", "Bu parça enstrümantal, sözü yok.": "This track is instrumental, it has no lyrics.","Şimdi çalıyor": "Now playing", "Sıradakiler": "Up next", "Sırada başka şarkı yok.": "Nothing else in the queue.",
  "Bilgisayar": "Computer", "Telefon": "Phone", "TV": "TV", "Yayın cihazı": "Cast device", "Hoparlör": "Speaker", "Ses sistemi": "Audio system", "Ses adaptörü": "Audio adapter", "Oyun konsolu": "Game console", "Araba": "Car", "Medya kutusu": "Set-top box", "Cihaz": "Device",
  "Şu an çalıyor": "Playing now", "Bu bilgisayar": "This computer", "Cihaz bulunamadı.": "No devices found.", "Telefonunda ya da başka bir cihazda Spotify açıksa burada görünür.": "If Spotify is open on your phone or another device, it shows up here.", "Yenile": "Refresh",
  "Çalan cihaz: {name}": "Playing on: {name}", "{name} cihazında çalıyor": "Playing on {name}",
  // Giriş
  "Client ID (32 karakter)": "Client ID (32 characters)",
  "Rustify'ın Spotify'a bağlanması için bir Client ID (uygulama anahtarı) gerekiyor. Şifren hiçbir yerde saklanmaz.": "Rustify needs a Client ID (app key) to connect to Spotify. Your password is never stored anywhere.",
  "Kendi anahtarım": "My own key", "Arkadaşımın anahtarı": "A friend's key", "Anahtar türü": "Key type",
  "Premium hesabı olan bir arkadaşın, kendi anahtarını oluşturmuş olsun.": "A friend with a Premium account creates their own key.",
  "Arkadaşın, Spotify geliştirici panelinde Settings > User Management bölümüne senin Spotify e-posta adresini eklesin.": "Your friend adds your Spotify email address under Settings > User Management in the Spotify developer dashboard.",
  "Sana verdiği Client ID'yi aşağıya yapıştır.": "Paste the Client ID they gave you below.",
  "Bu yol için Spotify Premium gerekir. Anahtarını en fazla 4 arkadaşınla paylaşabilirsin.": "This option requires Spotify Premium. You can share your key with up to 4 friends.",
  "Premium değilsen de olur: Rustify'da gezinirsin, şarkılar Spotify uygulamasında açılır. Bir anahtarı en fazla 5 kişi kullanabilir.": "No Premium? No problem: you browse in Rustify and songs open in the Spotify app. Up to 5 people can use one key.",
  "Hesabın Premium değil. Rustify'da gezinebilirsin; şarkılar Spotify uygulamasında açılır.": "Your account isn't Premium. You can browse in Rustify; songs open in the Spotify app.",
  "“{title}” Spotify'da açıldı.": "Opened “{title}” in Spotify.", "Sıraya ekleme Spotify Premium gerektirir.": "Adding to the queue requires Spotify Premium.",
  "Geçersiz Spotify bağlantısı.": "Invalid Spotify link.", "Spotify açılamadı.": "Couldn't open Spotify.",
  "Bu Spotify hesabı, girilen Client ID'nin kullanıcı listesinde yok. Anahtarın sahibi, Spotify geliştirici panelinde Settings > User Management bölümüne e-posta adresini eklemeli.": "This Spotify account isn't on the user list of this Client ID. The key's owner must add your email address under Settings > User Management in the Spotify developer dashboard.",
  "Spotify geliştirici panelini aç": "Open the Spotify developer dashboard", " ve yeni bir uygulama oluştur.": " and create a new app.", "Kopyala": "Copy", "Kopyalandı": "Copied",
  "Kullanılacak API olarak Web API ve Web Playback SDK'yı işaretle, kaydet.": "Under APIs used, tick Web API and Web Playback SDK, then save.",
  "Redirect URI olarak ": "Add ", " ekle.": " as the Redirect URI.", "Client ID'yi aşağıya yapıştır.": "Paste the Client ID below.", "Devam": "Continue",
  "Müzik çalabilmek için Spotify'dan birkaç ek izin gerekiyor. Bir kez daha giriş yap; tarayıcın açılacak, onayladıktan sonra buraya dönersin.": "Spotify needs a few more permissions to play music. Sign in once more; your browser will open and you come back here after approving.",
  "Spotify hesabınla giriş yap. Tarayıcın açılacak, onayladıktan sonra buraya dönersin.": "Sign in with your Spotify account. Your browser will open and you come back here after approving.",
  "Tarayıcıda onay bekleniyor…": "Waiting for approval in the browser…", "Spotify ile giriş yap": "Sign in with Spotify", "İptal": "Cancel", "Client ID'yi değiştir": "Change Client ID",
  // Oynatıcı hataları
  "Spotify oynatıcı bileşeni yüklenemedi. İnternet bağlantını kontrol et.": "Couldn't load the Spotify player. Check your internet connection.",
  "Oynatıcı başlatılamadı: {msg}": "Couldn't start the player: {msg}", "Spotify oturumu ses için yetersiz. Çıkış yapıp yeniden giriş yap.": "Your Spotify session isn't enough for audio. Sign out and sign in again.",
  "Çalma hatası: {msg}": "Playback error: {msg}", "Spotify oynatıcısına bağlanılamadı.": "Couldn't connect to the Spotify player.", "Oynatıcıya bağlanılamadı, yeniden deneniyor…": "Couldn't connect to the player, trying again…", "Oynatıcıya bağlanılıyor…": "Connecting to the player…", "İnternet bağlantını kontrol et.": "Check your internet connection.",
  "Oynatıcı zamanında hazır olmadı. Tekrar dene.": "The player wasn't ready in time. Try again.",
  // Beğenme, menü, çalma listesi düzenleme
  "Beğen": "Like", "Beğenmekten vazgeç": "Unlike", "Diğer": "More", "Vazgeç": "Cancel", "Tamam": "OK", "Kaydet": "Save", "Sil": "Delete", "Oluştur": "Create",
  "Yeni çalma listesi": "New playlist", "Çalma listesi adı": "Playlist name", "Yeni çalma listem": "My new playlist",
  "“{name}” oluşturuldu.": "“{name}” created.", "“{name}” silindi.": "“{name}” deleted.",
  "“{title}”, “{name}” listesine eklendi.": "“{title}” added to “{name}”.", "{n} şarkı “{name}” listesine eklendi.": "{n} songs added to “{name}”.",
  "“{title}” listeden çıkarıldı.": "“{title}” removed from the playlist.",
  "Beğenilen Şarkılar'a eklendi.": "Added to Liked Songs.", "Beğenilenlerden çıkarıldı.": "Removed from Liked Songs.",
  "Çalma listesine ekle": "Add to playlist", "Bu listeden çıkar": "Remove from this playlist", "Sanatçıya git": "Go to artist", "Albüme git": "Go to album",
  "Bağlantıyı kopyala": "Copy link", "Bağlantı kopyalandı.": "Link copied.", "Kopyalanamadı.": "Couldn't copy.",
  "Yeniden adlandır": "Rename", "Çalma listesini sil": "Delete playlist", "Çalma listesi silinsin mi?": "Delete this playlist?",
  "“{name}” kitaplığından kaldırılır. İstersen Spotify hesap sayfandan geri getirebilirsin.": "“{name}” will be removed from your library. You can restore it from your Spotify account page.",
  // Rust'tan gelen hata iletileri (tam eşleşme)
  "Geçersiz çalma listesi.": "Invalid playlist.", "Çalma listesi adı boş olamaz.": "The playlist name can't be empty.", "Çalma listesi oluşturulamadı.": "Couldn't create the playlist.",
  "Oturum geçersiz. Yeniden giriş yap.": "Your session is no longer valid. Please sign in again.",
  "Oturum süresi doldu. Yeniden giriş yap.": "Your session has expired. Please sign in again.",
  "Bu içeriğe erişim izni yok (HTTP 403).": "You don't have access to this content (HTTP 403).", "İçerik bulunamadı (HTTP 404).": "Content not found (HTTP 404).",
  "Desteklenmeyen istek türü.": "Unsupported request type.", "Bu işlem için Spotify Premium gerekiyor veya izin yok (HTTP 403).": "This action needs Spotify Premium or you don't have permission (HTTP 403).",
  "Çalma cihazı bulunamadı (HTTP 404). Birkaç saniye sonra tekrar dene.": "Playback device not found (HTTP 404). Try again in a few seconds.", "Bilinmeyen kumanda komutu.": "Unknown control command.",
  "Okuma kesildi.": "Reading was interrupted.", "Sanatçılar okunamadı.": "Couldn't read artists.", "Sanatçı bilgisi okunamadı.": "Couldn't read artist info.", "Albümler okunamadı.": "Couldn't read albums.",
  "Önce Spotify Client ID'ni gir.": "Enter your Spotify Client ID first.", "Giriş yapılmamış.": "You're not signed in.", "Spotify erişimi onaylanmadı.": "Spotify access wasn't approved.",
  "Giriş iptal edildi.": "Sign-in was cancelled.", "Giriş zaman aşımına uğradı. Tekrar dene.": "Sign-in timed out. Try again.", "Spotify'dan beklenmeyen bir yanıt geldi. Tekrar dene.": "Spotify sent an unexpected response. Try again.",
  "Güvenli rastgele sayı üretilemedi.": "Couldn't generate a secure random number.", "Client ID 32 karakterlik harf-rakam dizisi olmalı. Spotify panelinden kopyaladığından emin ol.": "The Client ID must be 32 letters and digits. Make sure you copied it from the Spotify dashboard.",
  "Ayar kaydedilemedi.": "Couldn't save the setting.", "Windows ile başlatma ayarı değiştirilemedi.": "Couldn't change the start-with-Windows setting.",
};

// Değişken içeren Rust iletileri: [desen, İngilizce karşılık]
const EN_PATTERNS = [
  [/^Spotify isteği sınırladı\. (\d+) saniye sonra tekrar dene\.$/, "Spotify is rate-limiting requests. Try again in $1 seconds."],
  [/^Spotify isteği başarısız: (.*)$/, "Spotify request failed: $1"],
  [/^(\d+) numaralı port başka bir program tarafından kullanılıyor\.$/, "Port $1 is being used by another program."],
  [/^Spotify'a bağlanılamadı: (.*)$/, "Couldn't connect to Spotify: $1"],
  [/^Spotify şu an yanıt vermiyor \(HTTP (\d+)\)\. Biraz sonra tekrar dene\.$/, "Spotify isn't responding right now (HTTP $1). Try again in a moment."],
  [/^Spotify isteği reddetti \(HTTP (.*)\)\.$/, "Spotify rejected the request (HTTP $1)."],
  [/^Spotify bu Client ID'yi tanımıyor\. Anahtarı kontrol et\.$/, "Spotify doesn't recognise this Client ID. Check the key."],
  [/^Spotify giriş kodunu kabul etmedi\. Girişi yeniden başlat\.$/, "Spotify didn't accept the sign-in code. Start sign-in again."],
  [/^Güvenli depoya erişilemedi: (.*)$/, "Couldn't access secure storage: $1"],
  [/^Spotify yenileme anahtarı vermedi\.$/, "Spotify didn't provide a refresh key."],
];

const LOCALE = { tr: "tr-TR", en: "en-US" };

function detect() {
  return (navigator.language ?? "tr").toLowerCase().startsWith("tr") ? "tr" : "en";
}

export const lang = () => (prefs.get("lang") === "en" ? "en" : prefs.get("lang") === "tr" ? "tr" : detect());
export const locale = () => LOCALE[lang()];

export function t(text, vars) {
  let out = lang() === "en" ? (EN[text] ?? text) : text;
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return out;
}

/** Rust'tan gelen (Türkçe) hata iletisini geçerli dile çevirir; tanımazsa olduğu gibi bırakır. */
export function tError(msg) {
  // Spotify yenileme anahtarını reddettiyse (iptal/süre) uygulama giriş ekranına döner.
  if (msg === "Oturum süresi doldu. Yeniden giriş yap.") window.dispatchEvent(new Event("rustify:session-expired"));
  if (lang() !== "en" || typeof msg !== "string") return msg;
  if (EN[msg]) return EN[msg];
  for (const [re, out] of EN_PATTERNS) {
    const m = msg.match(re);
    if (m) return out.replace("$1", () => (m[1] === undefined ? "" : tError(m[1]))); // içteki ileti de çevrilir
  }
  return msg;
}

const listeners = new Set();
export const onLanguageChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function applyLanguage() {
  document.documentElement.lang = lang();
  document.title = "Rustify";
}

/** Dili değiştirir; dinleyiciler (kenar çubuğu, oynatıcı, tepsi) kendini yeniler. */
export function setLanguage(l) {
  prefs.set("lang", l);
  applyLanguage();
  listeners.forEach((fn) => fn(l));
}
