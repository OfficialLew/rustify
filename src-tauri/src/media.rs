//! Windows medya katmanı (SMTC): klavyedeki medya tuşları ve ses kaplamasındaki "şu an çalıyor" kartı.
//! Arayüz şarkı/durum bilgisini buraya bildirir; Windows'tan gelen komutlar arayüze olay olarak döner.

use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

/// Windows medya denetimi. Kurulamadıysa (`None`) medya tuşları çalışmaz ama uygulama etkilenmez.
pub struct Media(Mutex<Option<MediaControls>>);

/// Ana pencereye bağlı medya denetimini kurar.
pub fn setup(app: &AppHandle) -> Media {
    Media(Mutex::new(create(app)))
}

fn create(app: &AppHandle) -> Option<MediaControls> {
    let window = app.get_webview_window("main")?;
    let hwnd = window.hwnd().ok()?;
    let config = PlatformConfig { display_name: "Rustify", dbus_name: "rustify", hwnd: Some(hwnd.0 as _) };
    let mut controls = match MediaControls::new(config) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("Medya tuşları kurulamadı: {e}");
            return None;
        }
    };
    let handle = app.clone();
    let attached = controls.attach(move |event| match event {
        MediaControlEvent::Play => emit(&handle, "resume"),
        MediaControlEvent::Pause => emit(&handle, "pause"),
        MediaControlEvent::Toggle => emit(&handle, "toggle"),
        MediaControlEvent::Next => emit(&handle, "next"),
        MediaControlEvent::Previous => emit(&handle, "prev"),
        MediaControlEvent::SetPosition(MediaPosition(at)) => {
            let _ = handle.emit("player-seek", at.as_millis() as u64);
        }
        _ => {}
    });
    if let Err(e) = attached {
        eprintln!("Medya tuşları bağlanamadı: {e}");
        return None;
    }
    Some(controls)
}

fn emit(app: &AppHandle, command: &str) {
    let _ = app.emit("player-command", command);
}

/// Çalan şarkının bilgisi (kapak adresi Spotify'ın herkese açık görsel sunucusundandır).
#[tauri::command]
pub fn media_track(media: State<'_, Media>, title: String, artist: String, album: String, cover: Option<String>, duration_ms: u64) {
    if let Ok(mut guard) = media.0.lock() {
        if let Some(controls) = guard.as_mut() {
            let _ = controls.set_metadata(MediaMetadata {
                title: Some(&title),
                artist: Some(&artist),
                album: Some(&album),
                cover_url: cover.as_deref(),
                duration: Some(Duration::from_millis(duration_ms)),
            });
        }
    }
}

/// Çalma durumu: "playing", "paused" ya da "stopped".
#[tauri::command]
pub fn media_state(media: State<'_, Media>, state: String, position_ms: u64) {
    let progress = Some(MediaPosition(Duration::from_millis(position_ms)));
    let playback = match state.as_str() {
        "playing" => MediaPlayback::Playing { progress },
        "paused" => MediaPlayback::Paused { progress },
        _ => MediaPlayback::Stopped,
    };
    if let Ok(mut guard) = media.0.lock() {
        if let Some(controls) = guard.as_mut() {
            let _ = controls.set_playback(playback);
        }
    }
}
