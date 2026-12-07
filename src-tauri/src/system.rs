//! Sistem entegrasyonu: tepsi simgesi ve menüsü, kapatınca tepsiye inme, Windows ile başlama, bildirimler.

use crate::config::ConfigStore;
use serde::Serialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_notification::NotificationExt as _;

/// Pencereyi öne getirir (tepsiden ya da küçültülmüş halden).
/// Arayüze "window-shown" bildirilir; tepsideyken boşaltılan ekran yeniden çizilir.
pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        let _ = app.emit("window-shown", ());
    }
}

/// Pencereyi tepsiye indirir. Arayüze "window-hidden" bildirilir; ağır ekran (kapak resimleri vb.)
/// boşaltılır ki tepside beklerken bellek az tutulsun. Müzik çalmaya devam eder.
pub fn hide_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
        let _ = app.emit("window-hidden", ());
    }
}

/// Pencere şu an ekranda mı? (Windows açılışında `--minimized` ile başlayınca arayüz bunu sorar.)
#[tauri::command]
pub fn window_visible(app: AppHandle) -> bool {
    app.get_webview_window("main").and_then(|w| w.is_visible().ok()).unwrap_or(true)
}

/// Tepsi menüsü öğeleri (dil değişince yazıları güncellenir). Sıra: aç, oynat, önceki, sonraki, çıkış.
pub struct TrayItems {
    items: Vec<MenuItem<tauri::Wry>>,
}

/// Tepsi menüsünün dilini değiştirir ("en" ya da "tr").
#[tauri::command]
pub fn set_tray_language(tray: State<'_, TrayItems>, lang: String) {
    let labels = if lang == "en" {
        ["Open Rustify", "Play / Pause", "Previous", "Next", "Quit"]
    } else {
        ["Rustify'ı aç", "Oynat / Duraklat", "Önceki", "Sonraki", "Çıkış"]
    };
    for (item, label) in tray.items.iter().zip(labels) {
        let _ = item.set_text(label);
    }
}

/// Tepsi simgesi: sol tık pencereyi açar, sağ tık menüyü gösterir.
/// Menüdeki oynatma komutları arayüze "player-command" olayıyla iletilir.
pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Rustify'ı aç", true, None::<&str>)?;
    let play = MenuItem::with_id(app, "play", "Oynat / Duraklat", true, None::<&str>)?;
    let prev = MenuItem::with_id(app, "prev", "Önceki", true, None::<&str>)?;
    let next = MenuItem::with_id(app, "next", "Sonraki", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&show, &sep1, &play, &prev, &next, &sep2, &quit])?;
    app.manage(TrayItems { items: vec![show, play, prev, next, quit] });

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Rustify")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "quit" => app.exit(0),
            "play" => {
                let _ = app.emit("player-command", "toggle");
            }
            id @ ("prev" | "next") => {
                let _ = app.emit("player-command", id);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSettings {
    close_to_tray: bool,
    autostart: bool,
}

#[tauri::command]
pub fn system_settings(app: AppHandle, cfg: State<'_, ConfigStore>) -> SystemSettings {
    SystemSettings { close_to_tray: cfg.close_to_tray(), autostart: app.autolaunch().is_enabled().unwrap_or(false) }
}

#[tauri::command]
pub fn set_close_to_tray(cfg: State<'_, ConfigStore>, on: bool) -> Result<(), String> {
    cfg.set_close_to_tray(on).map_err(|_| "Ayar kaydedilemedi.".to_string())
}

/// Windows ile başlat: uygulama açılışta doğrudan tepsiye iner (`--minimized`).
#[tauri::command]
pub fn set_autostart(app: AppHandle, on: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    let result = if on { manager.enable() } else { manager.disable() };
    result.map_err(|_| "Windows ile başlatma ayarı değiştirilemedi.".to_string())
}

/// Şarkı değişim bildirimi (arayüz yalnızca pencere arka plandayken ister).
#[tauri::command]
pub fn notify(app: AppHandle, title: String, body: String) {
    let _ = app.notification().builder().title(title).body(body).show();
}

/// Tam ekranı açar/kapatır (F11).
#[tauri::command]
pub fn toggle_fullscreen(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let on = w.is_fullscreen().unwrap_or(false);
        let _ = w.set_fullscreen(!on);
    }
}

/// İlk kurulumda Spotify geliştirici panelini varsayılan tarayıcıda açar (sabit adres; dışarıdan adres alınmaz).
#[tauri::command]
pub fn open_spotify_dashboard() {
    let _ = open::that("https://developer.spotify.com/dashboard");
}

/// Premium olmayan hesaplar için: parçayı/albümü resmi Spotify uygulamasında açar; uygulama kurulu
/// değilse open.spotify.com'da açar. Yalnızca `spotify:tür:kimlik` biçimi kabul edilir.
#[tauri::command]
pub fn open_in_spotify(uri: String) -> Result<(), String> {
    let web = spotify_web_url(&uri).ok_or("Geçersiz Spotify bağlantısı.")?;
    if open::that(&uri).is_ok() {
        return Ok(());
    }
    open::that(web).map_err(|_| "Spotify açılamadı.".to_string())
}

/// `spotify:track:<22 karakter>` -> `https://open.spotify.com/track/<kimlik>`; başka her şey reddedilir.
fn spotify_web_url(uri: &str) -> Option<String> {
    match uri.split(':').collect::<Vec<_>>().as_slice() {
        ["spotify", kind @ ("track" | "album" | "playlist" | "artist" | "episode"), id]
            if id.len() == 22 && id.bytes().all(|b| b.is_ascii_alphanumeric()) =>
        {
            Some(format!("https://open.spotify.com/{kind}/{id}"))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::spotify_web_url;

    #[test]
    fn only_spotify_uris_are_opened() {
        assert_eq!(spotify_web_url("spotify:track:4uLU6hMCjMI75M1A2tKUQC").as_deref(), Some("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC"));
        assert!(spotify_web_url("https://evil.example/x").is_none());
        assert!(spotify_web_url("spotify:track:../../etc").is_none());
        assert!(spotify_web_url("spotify:user:4uLU6hMCjMI75M1A2tKUQC").is_none());
        assert!(spotify_web_url("spotify:track:4uLU6hMCjMI75M1A2tKUQC:extra").is_none());
    }
}

/// Tepsi dahil uygulamayı tamamen kapatır.
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}
