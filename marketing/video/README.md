# Promo video

A wordless 42-second promo (1920×1080, 60 fps) in English and Turkish.

- `index.html` – the whole video as an animated page. `window.seek(t)` draws second `t`.
  The app part is the **real Rustify interface** (`/ui/index.html`) running in an iframe.
- `fake-tauri.js` – stands in for the Rust backend in that iframe: answers the app's calls from
  `data/recording.json` and plays songs with a fake Spotify player. Nothing is sent anywhere.
- `vclock.js` – frame clock for rendering: the app's timers, animations and transitions move only
  with the video's frames, so they look the same speed as in the real app.
- `serve.mjs` – small local server (ES modules do not load from `file://`).
- `render.mjs` – turns the page into an MP4 with nothing but Node and Microsoft Edge: headless Edge
  draws each frame, real mouse and keyboard input drives the app (`window.inputFor(t)`), Edge's
  H.264 encoder compresses it and the script writes the MP4.
- `soundtrack.js` – the music and sound effects, made from scratch in code (Web Audio): no samples,
  no licences. 100 BPM, A minor; effects follow the cues in `index.html` (clicks, typing, scene cuts).
- `mp4.mjs` – writes the MP4 (H.264 picture, AAC sound) and reads one back.
- `verify.mjs` – opens an MP4 in Edge, prints its size and length, checks the sound and saves stills.

```powershell
node marketing/video/render.mjs --lang en
node marketing/video/render.mjs --lang tr
node marketing/video/render.mjs --fps 30 --stills "12,17,21"
node marketing/video/serve.mjs
node marketing/video/render.mjs --audio-for marketing/out/rustify-en.mp4   # new sound on an existing video
node marketing/video/render.mjs --wav marketing/out/rustify-soundtrack.wav --levels 1
```

The last one serves the page at http://127.0.0.1:5178/marketing/video/index.html to watch it live
(space pauses, arrow keys skip, `?lang=tr`); there the app runs on its own and is not scripted.

`data/recording.json` holds real answers from a Spotify account (search, artist page, liked songs,
covers) and is ignored by git. To make a new one, record the read-only backend calls of a running
copy of the app while searching for an artist and opening its page. Videos go to `marketing/out/`
(also ignored).
