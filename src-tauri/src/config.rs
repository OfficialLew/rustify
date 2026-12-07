//! Gizli olmayan ayarlar (Client ID bir sır değildir). Token'lar burada DEĞİL, Credential Manager'da.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

fn default_true() -> bool {
    true
}

#[derive(Serialize, Deserialize, Clone)]
struct Config {
    #[serde(default)]
    client_id: String,
    /// Pencere kapatılınca uygulama çıkmak yerine sistem tepsisine insin.
    #[serde(default = "default_true")]
    close_to_tray: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self { client_id: String::new(), close_to_tray: true }
    }
}

pub struct ConfigStore {
    path: PathBuf,
    inner: Mutex<Config>,
}

impl ConfigStore {
    pub fn load(dir: PathBuf) -> Self {
        let path = dir.join("config.json");
        let cfg = std::fs::read_to_string(&path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        Self { path, inner: Mutex::new(cfg) }
    }

    pub fn client_id(&self) -> String {
        self.inner.lock().map(|c| c.client_id.clone()).unwrap_or_default()
    }

    pub fn close_to_tray(&self) -> bool {
        self.inner.lock().map(|c| c.close_to_tray).unwrap_or(true)
    }

    pub fn set_client_id(&self, id: String) -> std::io::Result<()> {
        self.update(|c| c.client_id = id)
    }

    pub fn set_close_to_tray(&self, on: bool) -> std::io::Result<()> {
        self.update(|c| c.close_to_tray = on)
    }

    /// Ayarı değiştirir ve diske yazar.
    fn update(&self, change: impl FnOnce(&mut Config)) -> std::io::Result<()> {
        let snapshot = {
            let mut c = self.inner.lock().map_err(|_| std::io::Error::other("kilit hatası"))?;
            change(&mut c);
            c.clone()
        };
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let json = serde_json::to_string_pretty(&snapshot).map_err(std::io::Error::other)?;
        std::fs::write(&self.path, json)
    }
}
