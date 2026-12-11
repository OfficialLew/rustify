// Rust tarafıyla konuşan ince katman. Tauri dışında (tarayıcıda) açılırsa null döner.
import { t, tError, lang } from "./i18n.js";

const invoke = window.__TAURI__?.core?.invoke;

export const inTauri = typeof invoke === "function";

const call = async (cmd, args) => {
  try {
    return await invoke(cmd, args);
  } catch (e) {
    // Rust komutları Türkçe, kullanıcıya gösterilebilir mesaj döndürür.
    throw new Error(typeof e === "string" ? tError(e) : t("Beklenmeyen bir hata oluştu."));
  }
};

export const authStatus = () => call("auth_status");
export const setClientId = (clientId) => call("set_client_id", { clientId });
export const login = () => call("login");
export const savedTracks = (offset = 0) => call("saved_tracks", { offset });
export const savedAlbums = (offset = 0) => call("saved_albums", { offset });
export const followedArtists = (after = null) => call("followed_artists", { after });
export const libraryArtists = () => call("library_artists");
export const artistPage = (id) => call("artist_page", { id });
export const artistRelated = (id, candidates) => call("artist_related", { id, candidates });
export const myPlaylists = (offset = 0) => call("my_playlists", { offset });
export const playlistItems = (id, offset = 0) => call("playlist_items", { id, offset });
export const recentlyPlayed = () => call("recently_played");
export const albumTracks = (album) => call("album_tracks", { id: album.id, name: album.name, cover: album.cover ?? null });
export const search = (query) => call("search", { query });
export const profile = () => call("profile");
export const topArtists = (range) => call("top_artists", { range });
export const topTracks = (range) => call("top_tracks", { range });
export const queue = () => call("queue");
export const devices = () => call("devices");
export const lyrics = (t) => call("lyrics", { artist: t.artists[0]?.name ?? "", title: t.title, album: t.album.name, durationMs: t.durationMs });
export const artistBio = (name) => call("artist_bio", { name, english: lang() === "en" });
export const setTrayLanguage = (l) => call("set_tray_language", { lang: l }).catch(() => {});
export const systemSettings = () => call("system_settings");
export const setCloseToTray = (on) => call("set_close_to_tray", { on });
export const setAutostart = (on) => call("set_autostart", { on });
export const notify = (title, body) => call("notify", { title, body });
export const quitApp = () => call("quit_app");
export const appVersion = () => call("app_version");
export const checkUpdate = () => call("check_update"); // { version, notes } | null
export const installUpdate = () => call("install_update"); // kurar ve yeniden başlatır (başarıda geri dönmez)
export const windowVisible = () => call("window_visible");
export const toggleFullscreen = () => call("toggle_fullscreen").catch(() => {});
/** Windows medya kartına şarkı bilgisi / çalma durumu bildirir (en iyi çaba; hata önemsenmez). */
export const mediaTrack = (t) => call("media_track", t).catch(() => {});
export const mediaState = (state, positionMs) => call("media_state", { state, positionMs: Math.max(0, Math.round(positionMs)) }).catch(() => {});
/** Rust'tan gelen olayları dinler (ör. tepsi menüsü). Tauri dışında sessizce geçer. */
export const listen = (name, fn) => window.__TAURI__?.event?.listen(name, (e) => fn(e.payload));
export const cancelLogin = () => call("cancel_login");
export const openSpotifyDashboard = () => call("open_spotify_dashboard").catch(() => {});
export const logout = () => call("logout");
// Kitaplık ve çalma listesi düzenleme
export const librarySet = (uris, saved) => call("library_set", { uris, saved });
export const libraryContains = (uris) => call("library_contains", { uris });
export const playlistAdd = (id, uris) => call("playlist_add", { id, uris });
export const playlistRemove = (id, uris) => call("playlist_remove", { id, uris });
export const playlistCreate = (name) => call("playlist_create", { name });
export const playlistRename = (id, name) => call("playlist_rename", { id, name });
