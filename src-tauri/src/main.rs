#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod media;
mod system;
mod update;

use config::ConfigStore;
use serde::Serialize;
use tauri::{Manager, State, WindowEvent};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthStatus {
    has_client_id: bool,
    logged_in: bool,
    /// Kayıtlı oturumun izinleri çalma için yetersiz: bir kez yeniden giriş gerekir.
    needs_permissions: bool,
    name: Option<String>,
}

fn fetch_name(client_id: &str) -> Option<String> {
    let token = rustify_auth::access_token(client_id).ok()?;
    Some(rustify_api::me(&token).ok()?.name)
}

/// Spotify dışı (herkese açık) servisler için token'sız, bloklayan iş.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())
}

/// Geçerli token ile bloklayan bir API çağrısını arka plan iş parçacığında çalıştırır.
async fn api<T, F>(cfg: &ConfigStore, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: Fn(&str) -> Result<T, rustify_api::ApiError> + Send + 'static,
{
    let client_id = cfg.client_id();
    tauri::async_runtime::spawn_blocking(move || {
        let token = rustify_auth::access_token(&client_id).map_err(|e| e.to_string())?;
        match f(&token) {
            // Spotify anahtarı reddetti (süresi dolmadan iptal edilmiş olabilir): bir kez yenileyip tekrar dene.
            Err(rustify_api::ApiError::Unauthorized) => {
                let fresh = rustify_auth::renew_after_rejection(&client_id, &token).map_err(|e| e.to_string())?;
                f(&fresh).map_err(|e| e.to_string())
            }
            other => other.map_err(|e| e.to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/* ---------- Giriş ---------- */

#[tauri::command]
async fn auth_status(cfg: State<'_, ConfigStore>) -> Result<AuthStatus, String> {
    let client_id = cfg.client_id();
    // Client ID yoksa (ayar dosyası silinmiş, oturum kasada kalmış) oturum yenilenemez: giriş ekranından başlanır.
    let logged_in = !client_id.is_empty() && rustify_auth::is_logged_in();
    let name = if logged_in { tauri::async_runtime::spawn_blocking(move || fetch_name(&client_id)).await.ok().flatten() } else { None };
    Ok(AuthStatus { has_client_id: !cfg.client_id().is_empty(), logged_in, needs_permissions: rustify_auth::needs_new_permissions(), name })
}

#[tauri::command]
fn set_client_id(cfg: State<'_, ConfigStore>, client_id: String) -> Result<(), String> {
    let id = client_id.trim().to_lowercase();
    if id.len() != 32 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Client ID 32 karakterlik harf-rakam dizisi olmalı. Spotify panelinden kopyaladığından emin ol.".into());
    }
    cfg.set_client_id(id).map_err(|e| e.to_string())
}

const NOT_ALLOWLISTED: &str = "Bu Spotify hesabı, girilen Client ID'nin kullanıcı listesinde yok. Anahtarın sahibi, Spotify geliştirici panelinde Settings > User Management bölümüne e-posta adresini eklemeli.";

#[tauri::command]
async fn login(cfg: State<'_, ConfigStore>) -> Result<AuthStatus, String> {
    let client_id = cfg.client_id();
    let id = client_id.clone();
    tauri::async_runtime::spawn_blocking(move || {
        rustify_auth::login(&id, |url| {
            let _ = open::that(url);
        })
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    // Geliştirici modunda listede olmayan hesap girişi tamamlar ama her istekte 403 alır: bunu hemen söyle.
    let name = tauri::async_runtime::spawn_blocking(move || -> Result<Option<String>, String> {
        let token = rustify_auth::access_token(&client_id).map_err(|e| e.to_string())?;
        match rustify_api::me(&token) {
            Ok(p) => Ok(Some(p.name)),
            Err(rustify_api::ApiError::Forbidden) => {
                let _ = rustify_auth::logout();
                Err(NOT_ALLOWLISTED.into())
            }
            Err(_) => Ok(None),
        }
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(AuthStatus { has_client_id: true, logged_in: true, needs_permissions: false, name })
}

#[tauri::command]
fn cancel_login() {
    rustify_auth::cancel_login();
}

#[tauri::command]
fn logout() -> Result<(), String> {
    rustify_auth::logout().map_err(|e| e.to_string())
}

/* ---------- Kitaplık / arama verisi ---------- */

#[tauri::command]
async fn saved_tracks(cfg: State<'_, ConfigStore>, offset: u32) -> Result<rustify_api::Page<rustify_api::Track>, String> {
    api(&cfg, move |t| rustify_api::saved_tracks(t, offset)).await
}

#[tauri::command]
async fn saved_albums(cfg: State<'_, ConfigStore>, offset: u32) -> Result<rustify_api::Page<rustify_api::Album>, String> {
    api(&cfg, move |t| rustify_api::saved_albums(t, offset)).await
}

#[tauri::command]
async fn followed_artists(cfg: State<'_, ConfigStore>, after: Option<String>) -> Result<rustify_api::CursorPage<rustify_api::Artist>, String> {
    api(&cfg, move |t| rustify_api::followed_artists(t, after.as_deref())).await
}

/// Kitaplığındaki sanatçılar (takip edilenler + en çok dinlenen/beğenilenler).
#[tauri::command]
async fn library_artists(cfg: State<'_, ConfigStore>) -> Result<Vec<rustify_api::Artist>, String> {
    api(&cfg, |t| rustify_api::library_artists(t, 24)).await
}

#[tauri::command]
async fn my_playlists(cfg: State<'_, ConfigStore>, offset: u32) -> Result<rustify_api::Page<rustify_api::Playlist>, String> {
    api(&cfg, move |t| rustify_api::my_playlists(t, offset)).await
}

#[tauri::command]
async fn playlist_items(cfg: State<'_, ConfigStore>, id: String, offset: u32) -> Result<rustify_api::Page<rustify_api::Track>, String> {
    api(&cfg, move |t| rustify_api::playlist_items(t, &id, offset)).await
}

#[tauri::command]
async fn recently_played(cfg: State<'_, ConfigStore>) -> Result<Vec<rustify_api::PlayedTrack>, String> {
    api(&cfg, rustify_api::recently_played).await
}

#[tauri::command]
async fn album_tracks(cfg: State<'_, ConfigStore>, id: String, name: String, cover: Option<String>) -> Result<Vec<rustify_api::Track>, String> {
    let album = rustify_api::AlbumRef { id, name, cover };
    api(&cfg, move |t| rustify_api::album_tracks(t, &album)).await
}

#[tauri::command]
async fn artist_page(cfg: State<'_, ConfigStore>, id: String) -> Result<rustify_api::ArtistPage, String> {
    api(&cfg, move |t| rustify_api::artist_page(t, &id)).await
}

/// Benzer sanatçılar; `candidates` = sayfadaki parçalardan çıkan iş birlikçiler [kimlik, ad] (yedek liste).
#[tauri::command]
async fn artist_related(cfg: State<'_, ConfigStore>, id: String, candidates: Vec<(String, String)>) -> Result<rustify_api::RelatedArtists, String> {
    api(&cfg, move |t| Ok(rustify_api::artist_related(t, &id, &candidates))).await
}

#[tauri::command]
async fn profile(cfg: State<'_, ConfigStore>) -> Result<rustify_api::Profile, String> {
    api(&cfg, rustify_api::me).await
}

#[tauri::command]
async fn top_artists(cfg: State<'_, ConfigStore>, range: String) -> Result<Vec<rustify_api::Artist>, String> {
    api(&cfg, move |t| rustify_api::top_artists(t, &range)).await
}

#[tauri::command]
async fn top_tracks(cfg: State<'_, ConfigStore>, range: String) -> Result<Vec<rustify_api::Track>, String> {
    api(&cfg, move |t| rustify_api::top_tracks(t, &range)).await
}

#[tauri::command]
async fn queue(cfg: State<'_, ConfigStore>) -> Result<rustify_api::QueueInfo, String> {
    api(&cfg, rustify_api::queue).await
}

#[tauri::command]
async fn add_to_queue(cfg: State<'_, ConfigStore>, device_id: String, uri: String) -> Result<(), String> {
    api(&cfg, move |t| rustify_api::add_to_queue(t, &device_id, &uri)).await
}

/// Şarkı sözü (LRCLIB). Bulunamazsa `null`. Servise yalnızca sanatçı ve şarkı adı gider.
#[tauri::command]
async fn lyrics(artists: Vec<String>, title: String, duration_ms: u64) -> Result<Option<rustify_api::Lyrics>, String> {
    blocking(move || rustify_api::fetch_lyrics(&artists, &title, duration_ms / 1000)).await?
}

/// Sanatçı tanıtım yazısı (Vikipedi). Güvenilir eşleşme yoksa `null`.
#[tauri::command]
async fn artist_bio(name: String, english: bool) -> Result<Option<rustify_api::Bio>, String> {
    blocking(move || rustify_api::artist_bio(&name, english)).await
}

#[tauri::command]
async fn search(cfg: State<'_, ConfigStore>, query: String) -> Result<rustify_api::SearchResults, String> {
    api(&cfg, move |t| rustify_api::search(t, &query)).await
}

/* ---------- Çalma (Spotify Web Playback SDK arayüzde çalışır; burası yalnızca token ve kumanda) ---------- */

/// SDK'nın ihtiyaç duyduğu geçerli erişim anahtarı. `rejected`: SDK'nın reddettiği anahtar; yenisi alınır.
#[tauri::command]
async fn web_token(cfg: State<'_, ConfigStore>, rejected: Option<String>) -> Result<String, String> {
    let Some(old) = rejected else { return api(&cfg, |t| Ok(t.to_string())).await };
    let client_id = cfg.client_id();
    blocking(move || rustify_auth::renew_after_rejection(&client_id, &old).map_err(|e| e.to_string())).await?
}

#[tauri::command]
async fn web_play(
    cfg: State<'_, ConfigStore>,
    device_id: String,
    uris: Vec<String>,
    context_uri: Option<String>,
    offset_uri: Option<String>,
) -> Result<(), String> {
    api(&cfg, move |t| rustify_api::play(t, &device_id, &uris, context_uri.as_deref(), offset_uri.as_deref())).await
}

/* ---------- Spotify Connect: cihaz listesi ve uzaktan kumanda ---------- */

#[tauri::command]
async fn devices(cfg: State<'_, ConfigStore>) -> Result<Vec<rustify_api::Device>, String> {
    api(&cfg, rustify_api::devices).await
}

#[tauri::command]
async fn transfer_playback(cfg: State<'_, ConfigStore>, device_id: String, play: bool) -> Result<(), String> {
    api(&cfg, move |t| rustify_api::transfer(t, &device_id, play)).await
}

/// Başka bir cihazda çalan şeyin durumu; hiçbir yerde çalma yoksa `null`.
#[tauri::command]
async fn playback_state(cfg: State<'_, ConfigStore>) -> Result<Option<rustify_api::RemoteState>, String> {
    api(&cfg, rustify_api::playback).await
}

#[tauri::command]
async fn remote_control(cfg: State<'_, ConfigStore>, device_id: String, command: String, value: Option<i64>) -> Result<(), String> {
    api(&cfg, move |t| rustify_api::control(t, &device_id, &command, value.unwrap_or(0))).await
}

#[tauri::command]
async fn web_shuffle(cfg: State<'_, ConfigStore>, device_id: String, on: bool) -> Result<(), String> {
    api(&cfg, move |t| rustify_api::set_shuffle(t, &device_id, on)).await
}

#[tauri::command]
async fn web_repeat(cfg: State<'_, ConfigStore>, device_id: String, state: String) -> Result<(), String> {
    api(&cfg, move |t| rustify_api::set_repeat(t, &device_id, &state)).await
}

/* ---------- Kitaplık ve çalma listesi düzenleme ---------- */

/// Şarkı/albüm kitaplığa kaydedilir (`saved` = true) ya da kitaplıktan çıkarılır.
#[tauri::command]
async fn library_set(cfg: State<'_, ConfigStore>, uris: Vec<String>, saved: bool) -> Result<(), String> {
    api(&cfg, move |t| rustify_api::library_set(t, &uris, saved)).await
}

/// Her bağlantı kitaplıkta kayıtlı mı? Sonuç girişle aynı sırada.
#[tauri::command]
async fn library_contains(cfg: State<'_, ConfigStore>, uris: Vec<String>) -> Result<Vec<bool>, String> {
    api(&cfg, move |t| rustify_api::library_contains(t, &uris)).await
}

#[tauri::command]
async fn playlist_add(cfg: State<'_, ConfigStore>, id: String, uris: Vec<String>) -> Result<(), String> {
    api(&cfg, move |t| rustify_api::playlist_add(t, &id, &uris)).await
}

#[tauri::command]
async fn playlist_remove(cfg: State<'_, ConfigStore>, id: String, uris: Vec<String>) -> Result<(), String> {
    api(&cfg, move |t| rustify_api::playlist_remove(t, &id, &uris)).await
}

#[tauri::command]
async fn playlist_create(cfg: State<'_, ConfigStore>, name: String) -> Result<rustify_api::Playlist, String> {
    api(&cfg, move |t| rustify_api::playlist_create(t, &name)).await
}

#[tauri::command]
async fn playlist_rename(cfg: State<'_, ConfigStore>, id: String, name: String) -> Result<(), String> {
    api(&cfg, move |t| rustify_api::playlist_rename(t, &id, &name)).await
}

fn main() {
    let result = tauri::Builder::default()
        // Uygulama zaten açıksa (ör. tepside) ikinci kez başlatmak yeni pencere değil, mevcut pencereyi açar.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| system::show_main(app)))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            app.manage(ConfigStore::load(dir));
            system::setup_tray(app.handle())?;
            let media = media::setup(app.handle());
            app.manage(media);
            // Pencere gizli doğar; Windows açılışında başlatıldıysa (--minimized) tepside kalır.
            if !std::env::args().any(|a| a == "--minimized") {
                system::show_main(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Kapatma: ayar açıksa uygulama çıkmaz, tepsiye iner (müzik çalmaya devam eder).
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.state::<ConfigStore>().close_to_tray() {
                    api.prevent_close();
                    system::hide_main(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            system::system_settings,
            system::set_close_to_tray,
            system::set_autostart,
            system::notify,
            system::quit_app,
            system::window_visible,
            system::set_tray_language,
            system::toggle_fullscreen,
            system::open_spotify_dashboard,
            system::open_in_spotify,
            media::media_track,
            media::media_state,
            update::app_version,
            update::check_update,
            update::install_update,
            auth_status,
            set_client_id,
            login,
            cancel_login,
            logout,
            saved_tracks,
            saved_albums,
            followed_artists,
            library_artists,
            my_playlists,
            playlist_items,
            recently_played,
            album_tracks,
            artist_page,
            artist_related,
            profile,
            top_artists,
            top_tracks,
            queue,
            add_to_queue,
            lyrics,
            artist_bio,
            search,
            web_token,
            web_play,
            devices,
            transfer_playback,
            playback_state,
            remote_control,
            web_shuffle,
            web_repeat,
            library_set,
            library_contains,
            playlist_add,
            playlist_remove,
            playlist_create,
            playlist_rename
        ])
        .run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("Rustify başlatılamadı: {e}");
        std::process::exit(1);
    }
}
