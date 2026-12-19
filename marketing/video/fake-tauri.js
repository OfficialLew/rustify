// Fake backend for the promo video: answers the app's Tauri calls from a recording of real data
// (data/recording.json, made from the read-only calls the app did) and plays tracks with a fake
// Spotify player, so the real interface runs in a browser with nothing sent anywhere.
(() => {
  const q = new URLSearchParams(location.search);
  const lang = q.get("lang") === "tr" ? "tr" : "en";
  localStorage.setItem("rustify.prefs", JSON.stringify({ theme: "dark", ambient: true, playlistsOpen: false, notify: false, volume: 0.62, lang, glow: "normal", autoUpdate: false }));

  const xhr = new XMLHttpRequest();
  xhr.open("GET", "/marketing/video/data/recording.json", false);
  xhr.send();
  const rec = xhr.status === 200 ? JSON.parse(xhr.responseText) : [];
  const first = (cmd, test = () => true) => rec.find((r) => r.cmd === cmd && !r.error && !r.blocked && test(r.args ?? {}))?.result;

  // what is in the library, and every track we know, from the recorded answers
  const saved = new Map();
  for (const r of rec) if (r.cmd === "library_contains" && Array.isArray(r.result)) r.args.uris.forEach((u, i) => saved.set(u, !!r.result[i]));
  const tracks = new Map();
  const addTracks = (list) => (list ?? []).forEach((t) => t?.uri && tracks.set(t.uri, t));
  for (const r of rec) {
    if (r.cmd === "artist_page") addTracks(r.result?.tracks);
    if (r.cmd === "search") addTracks(r.result?.tracks);
    if (r.cmd === "saved_tracks") addTracks(r.result?.items);
  }

  // load the covers of the pages the video shows before it starts (both ways the app asks for them)
  const covers = new Set();
  for (const r of rec) if (/^(artist_page|search|artist_related)$/.test(r.cmd)) JSON.stringify(r.result ?? null, (k, v) => { if (typeof v === "string" && /^https:\/\/[^/]*(scdn|spotifycdn)/.test(v)) covers.add(v); return v; });
  const load = (u, cors) => new Promise((res) => { const i = new Image(); if (cors) i.crossOrigin = "anonymous"; i.onload = i.onerror = res; i.src = u; });
  window.__videoPreload = Promise.all([...covers].flatMap((u) => [load(u, false), load(u, true)]));

  const NEXT = ["SICKO MODE", "GASS (feat. Travis Scott)"].map((n) => [...tracks.values()].find((t) => t.title === n)).filter(Boolean);
  window.__videoNextCovers = NEXT.map((t) => t.album.cover);

  const later = (value, ms) => new Promise((res) => setTimeout(() => res(typeof value === "function" ? value() : value), ms));
  const emptySearch = { artists: [], tracks: [], albums: [], playlists: [] };

  const handlers = {
    auth_status: () => ({ hasClientId: true, loggedIn: true, name: "" }),
    profile: () => ({ ...(first("profile") ?? {}), id: "video", name: "" }),
    my_playlists: () => ({ items: [], total: 0, hasMore: false }), // the user's own lists stay private
    recently_played: () => [],
    saved_tracks: ({ offset = 0 }) => first("saved_tracks", (a) => (a.offset ?? 0) === offset) ?? { items: [], total: 0, hasMore: false },
    search: ({ query = "" }) => later(/^tr/i.test(query.trim()) ? first("search") : emptySearch, 320),
    artist_page: ({ id }) => later(first("artist_page", (a) => a.id === id) ?? first("artist_page"), 380),
    artist_related: () => later(first("artist_related") ?? { kind: "related", items: [] }, 500),
    artist_bio: () => null,
    library_contains: ({ uris = [] }) => uris.map((u) => saved.get(u) ?? false),
    library_set: ({ uris = [], saved: on }) => later(() => { uris.forEach((u) => saved.set(u, !!on)); return null; }, 120),
    web_token: () => "video",
    web_play: ({ uris = [], offsetUri }) => later(() => { const t = tracks.get(offsetUri ?? uris[0]); if (t) fake.play(t); return null; }, 220),
    queue: () => ({ current: fake.track, queue: [] }),
    devices: () => [],
    playback_state: () => null,
    lyrics: () => null,
    check_update: () => null,
    app_version: () => "0.2.1",
    window_visible: () => true,
    system_settings: () => ({ closeToTray: true, autostart: false }),
  };
  const invoke = async (cmd, args = {}) => (handlers[cmd] ? handlers[cmd](args) : null);
  window.__TAURI__ = { core: { invoke }, event: { listen: async () => () => {} } };

  // Fake Web Playback SDK
  const sdkTrack = (t) => ({
    id: t.id, uri: t.uri, name: t.title, duration_ms: t.durationMs,
    artists: t.artists.map((a) => ({ uri: `spotify:artist:${a.id}`, name: a.name })),
    album: { uri: `spotify:album:${t.album.id}`, name: t.album.name, images: t.album.cover ? [{ url: t.album.cover, width: 300 }] : [] },
  });
  const fake = {
    players: new Set(), track: null, paused: true, pos: 0, at: 0,
    position() { return this.paused ? this.pos : this.pos + (performance.now() - this.at); },
    emit() {
      const s = { paused: this.paused, position: Math.round(this.position()), loading: false, shuffle: false, repeat_mode: 0,
        track_window: { current_track: this.track && sdkTrack(this.track), previous_tracks: [], next_tracks: [] } };
      for (const p of this.players) (p.l.player_state_changed ?? []).forEach((fn) => fn(s));
    },
    play(t) { this.track = t; this.pos = 0; this.at = performance.now(); this.paused = false; this.emit(); },
  };
  class Player {
    constructor(opts) { this.opts = opts; this.l = {}; }
    addListener(ev, fn) { (this.l[ev] ??= []).push(fn); return true; }
    removeListener(ev) { delete this.l[ev]; return true; }
    connect() { fake.players.add(this); setTimeout(() => (this.l.ready ?? []).forEach((fn) => fn({ device_id: "video" })), 150); return Promise.resolve(true); }
    disconnect() { fake.players.delete(this); }
    activateElement() { return Promise.resolve(); }
    getCurrentState() { return Promise.resolve(null); }
    togglePlay() { fake.pos = fake.position(); fake.at = performance.now(); fake.paused = !fake.paused; fake.emit(); return Promise.resolve(); }
    seek(ms) { fake.pos = ms; fake.at = performance.now(); fake.emit(); return Promise.resolve(); }
    setVolume() { return Promise.resolve(); }
    getVolume() { return Promise.resolve(0.6); }
    // "next" walks through songs with colourful covers, to show the window taking each cover's colour
    nextTrack() { const t = NEXT.shift(); if (t) fake.play(t); return Promise.resolve(); }
    previousTrack() { return Promise.resolve(); }
  }
  const Spotify = { Player };
  Object.defineProperty(window, "Spotify", { get: () => Spotify, set: () => {}, configurable: false });
  window.__videoFake = fake;
})();
