//! Otomatik güncelleme: GitHub sürümlerindeki imzalı `latest.json` denetlenir (adres ve açık anahtar `tauri.conf.json`'da).
//! İmza uyuşmayan hiçbir paket kurulmaz. Yalnızca sürüm numarası sorulur; kullanıcıya ait hiçbir bilgi gönderilmez.

use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub notes: Option<String>,
}

/// Çalışan uygulamanın sürümü.
#[tauri::command]
pub fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// Yeni sürüm var mı? Varsa sürüm numarası ve notları döner, yoksa `None`.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    let update = updater.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| UpdateInfo { version: u.version.clone(), notes: u.body.clone() }))
}

/// Yeni sürümü indirir, imzasını doğrular, kurar ve uygulamayı yeniden başlatır.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Err("Zaten en son sürümdesin.".into());
    };
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart()
}
