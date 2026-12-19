<p align="center">
  <img src="docs/banner.png" alt="Rustify: a lightweight, beautiful Spotify client for Windows 11" width="100%">
</p>

<p align="center">
  <a href="https://github.com/OfficialLew/rustify/releases/latest"><img alt="Download" src="https://img.shields.io/github/v/release/OfficialLew/rustify?label=download&style=for-the-badge&color=e2632d"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/OfficialLew/rustify?style=for-the-badge&color=3b4a8f"></a>
  <img alt="Windows 10/11" src="https://img.shields.io/badge/windows-10%20%7C%2011-2b2d36?style=for-the-badge">
</p>

<p align="center">
  <b>English</b> · <a href="README.tr.md">Türkçe</a> · <a href="https://officiallew.github.io/rustify/">Website</a>
</p>

A lightweight, good-looking Spotify client for Windows 11, built with Rust and Tauri.

https://github.com/user-attachments/assets/fbece545-a155-4e0f-ad38-b3522170b614

<p align="center">
  <img src="docs/screenshot-nowplaying.png" alt="Now Playing with colors from the cover" width="49%">
  <img src="docs/screenshot-artist.png" alt="Artist page with the player bar" width="49%">
  <img src="docs/screenshot-album.png" alt="Album page with song count and length" width="49%">
  <img src="docs/screenshot-menu.png" alt="Right-click menu: like, add to playlist, queue" width="49%">
  <img src="docs/screenshot-discography.png" alt="Artist discography" width="49%">
  <img src="docs/screenshot-setup.png" alt="First start: choosing a Client ID" width="49%">
</p>

> Rustify is an independent, non-commercial open-source project. It is not affiliated with, endorsed by or sponsored by Spotify. Spotify is a trademark of Spotify AB.

## Features

- Home, search, library, liked songs, playlists, album and artist pages, your profile and top tracks
- Now Playing screen with synced lyrics, queue and colors taken from the cover
- Like songs and albums, add songs to playlists, create, rename and delete your own playlists (right-click any song)
- Spotify Connect: play on this computer or control your phone, speaker or TV
- Live library: Home, liked songs and playlists refresh quietly in the background, plus a local "recently played" that shows songs right away (Spotify can lag behind)
- Album and playlist totals (song count and length)
- Signed automatic updates from GitHub releases (asks before installing, can be switched off)
- Media keys and the Windows media overlay, tray icon, notifications, start with Windows
- English and Turkish, dark and light theme
- Small: the installer is about 3 MB

## Download

**[⬇ Download the latest version](https://github.com/OfficialLew/rustify/releases/latest)**: get `Rustify_x.y.z_x64-setup.exe` and run it. No administrator rights are needed.

Windows may show "Windows protected your PC" because the installer isn't code-signed yet. Click **More info → Run anyway**.

## First start: the Client ID

Spotify only lets apps talk to its servers with an app key called a **Client ID**. Spotify doesn't allow one shared key for an open-source app like this, so each person (or a small group of friends) uses their own. On first start Rustify offers two ways:

### My own key (needs Spotify Premium)

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and create an app (any name).
2. Add `http://127.0.0.1:8898/callback` as the **Redirect URI**.
3. Under **APIs used**, tick **Web API** and **Web Playback SDK**, then save.
4. Copy the **Client ID** into Rustify.

You can share your key with up to 4 friends: add their Spotify email addresses under **Settings → User Management** in the dashboard.

### A friend's key (Premium optional)

Ask a friend with Premium to add your Spotify email under **Settings → User Management** of their app, then paste the Client ID they give you.

### Without Premium

Playing music inside Rustify requires Premium; this is a Spotify rule for every third-party player. Without Premium you can still browse everything, and pressing play opens the song in the official Spotify app (or open.spotify.com if the app isn't installed).

## Privacy

- You sign in on Spotify's own page; Rustify never sees your password.
- Sign-in tokens are stored in Windows Credential Manager, not in plain files.
- Rustify talks only to Spotify, to [LRCLIB](https://lrclib.net) for lyrics (artist, title, album and length) and to Wikipedia for artist bios (artist name). There is no analytics or tracking.
- Updates: Rustify asks GitHub for the latest release number at startup (you can turn this off in Settings). Updates are signed and only installed after you confirm.
- The local "recently played" list is kept only on your computer and removed when you sign out.

## Build from source

Requirements: Windows 10/11, [Rust](https://rustup.rs) (stable) and [Node.js](https://nodejs.org) 18 or newer (only for the Tauri command-line tool).

```powershell
git clone https://github.com/OfficialLew/rustify.git
cd rustify
cargo run -p rustify                          # development build
npx --yes "@tauri-apps/cli@2" build           # installer in target\release\bundle\nsis
```

Checks used by CI:

```powershell
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

### Project layout

| Folder | What it contains |
| --- | --- |
| `crates/auth` | Spotify sign-in (Authorization Code + PKCE) and token storage |
| `crates/api` | Spotify Web API client, lyrics and artist bios |
| `src-tauri` | The desktop app: window, tray, media keys, commands for the UI |
| `ui` | The interface: plain HTML, CSS and JavaScript modules, no build step |

## License

[MIT](LICENSE). Bundled third-party assets keep their own licenses: the Inter font ([OFL](ui/fonts/Inter-OFL-LICENSE.txt)) and Lucide icons ([ISC](ui/icons/Lucide-LICENSE.txt)).
