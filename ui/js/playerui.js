// Oynatıcı arayüzü: mini çubuk + "Şu an çalan" ekranı (şarkı sözü ve kuyruk panelleriyle).
// Parçalar BİR KEZ kurulur ve durum değiştikçe yerinde güncellenir; böylece şarkı değişiminde titreme/yeniden yükleme olmaz.
import { h, Icon, IconButton, GlassPanel, Slider, Cover, fmtTime, toast } from "./components.js";
import { LikeButton } from "./library.js";
import { paletteFromImage, applyAmbient, resetAmbient } from "./ambient.js";
import * as backend from "./backend.js";
import * as P from "./player.js";
import { player, current } from "./player.js";
import { prefs } from "./prefs.js";
import { t, onLanguageChange } from "./i18n.js";

// Dil değişince yeniden yazılacak etiketli öğeler (parçalar bir kez kurulduğu için).
const labelled = [];
const L = (el, key) => { labelled.push([el, key]); return el; };
function applyLabels() {
  for (const [el, key] of labelled) {
    el.setAttribute("aria-label", t(key));
    if (el.classList.contains("ibtn")) el.title = t(key);
  }
}

const setIcon = (btn, name) => btn.querySelector(".icon")?.style.setProperty("--src", `url("../icons/${name}.svg")`);
const spinner = () => h("div", { class: "lyr-state" }, h("div", { class: "spinner" }));

/* ---------- Kapak (kaynak değişince eskisi, yenisi hazır olana kadar ekranda kalır) ---------- */
function CoverSlot() {
  const img = h("img", { alt: "", decoding: "async", draggable: "false" });
  const box = h("div", { class: "cover" }, img);
  let shown;
  box.set = (src) => {
    if (src === shown) return;
    shown = src;
    box.querySelector(".icon")?.remove();
    box.classList.toggle("empty-cover", !src);
    if (!src) { img.classList.remove("loaded"); img.removeAttribute("src"); box.append(Icon("music", "lg")); return; }
    const pre = new Image();
    pre.onload = () => { if (shown === src) { img.src = src; img.classList.add("loaded"); } };
    pre.src = src;
  };
  return box;
}

/* ---------- Kumanda düğmeleri ---------- */
function makeControls(size) {
  const c = {
    shuffle: L(IconButton("shuffle", t("Karıştır"), { onClick: P.toggleShuffle }), "Karıştır"),
    prev: L(IconButton("skip-back", t("Önceki"), { onClick: P.previous }), "Önceki"),
    play: IconButton("play-fill", t("Oynat"), { size: `play ${size}`.trim(), onClick: P.togglePlay }),
    next: L(IconButton("skip-forward", t("Sonraki"), { onClick: P.next }), "Sonraki"),
    repeat: L(IconButton("repeat", t("Tekrarla"), { onClick: P.cycleRepeat }), "Tekrarla"),
  };
  c.el = h("div", { class: "btns" }, c.shuffle, c.prev, c.play, c.next, c.repeat);
  return c;
}

function syncControls(c) {
  setIcon(c.play, player.playing ? "pause-fill" : "play-fill");
  const label = player.playing ? t("Duraklat") : t("Oynat");
  c.play.setAttribute("aria-label", label); c.play.title = label;
  c.play.classList.toggle("busy", player.loading);
  c.shuffle.classList.toggle("on", player.shuffle);
  c.repeat.classList.toggle("on", player.repeat !== "off");
  setIcon(c.repeat, player.repeat === "one" ? "repeat-1" : "repeat");
}

/* ---------- Ortak parçalar ---------- */
const seekTo = (v) => { const tr = current(); if (tr) P.seek(v * tr.durationMs); };
const miniBar = L(Slider({ label: t("İlerleme"), smooth: true, onChange: seekTo }), "İlerleme");
const npBar = L(Slider({ label: t("İlerleme"), smooth: true, onChange: seekTo }), "İlerleme");
const elapsed = [h("span", {}, "0:00"), h("span", {}, "0:00")];
const total = [h("span"), h("span")];
// İki ses çubuğu "volume" olayıyla birbirine eşlenir (syncVolume); sürüklenen çubuk kendi konumunu kendisi yönetir.
const volOptions = { label: t("Ses"), ease: true, tip: true, wheel: 0.04, value: player.volume, onInput: (v) => P.setVolume(v) };
const miniVol = L(Slider(volOptions), "Ses");
const npVol = L(Slider(volOptions), "Ses");
const miniMute = IconButton("volume-2", t("Sesi kapat"), { size: "sm", onClick: P.toggleMute });
const npMute = IconButton("volume-1", t("Sesi kapat"), { size: "sm", onClick: P.toggleMute });

function syncVolume() {
  const silent = player.muted || player.volume === 0;
  const shown = player.muted ? 0 : player.volume;
  miniVol.setValue(shown); npVol.setValue(shown);
  const icon = silent ? "volume-x" : player.volume < 0.5 ? "volume-1" : "volume-2";
  const label = silent ? t("Sesi aç") : t("Sesi kapat");
  for (const b of [miniMute, npMute]) { setIcon(b, icon); b.title = label; b.setAttribute("aria-label", label); }
}
const miniControls = makeControls("");
const npControls = makeControls("xl");
const miniCover = CoverSlot();
const npCover = CoverSlot();
const miniTitle = h("div", { class: "t" });
const miniArtist = h("div", { class: "a" });
const npTitle = h("div", { class: "t" });
const npArtist = h("div", { class: "a" });

let onArtist = () => {};
let npOpen = false;
let panel = null; // null | "lyrics" | "queue"

/* ---------- Şarkı sözü paneli ---------- */
const lyricsPanel = (() => {
  const el = h("div", { class: "lyrics" });
  const cache = new Map();
  let st = { id: null, status: "idle", lines: [], nodes: [], active: -1 };

  const show = (...nodes) => el.replaceChildren(...nodes);
  const note = (msg) => h("p", { class: "lyr-state" }, msg);

  function render(data) {
    if (data?.synced?.length) {
      const nodes = data.synced.map((l) => h("div", { class: "line", onClick: () => P.seek(l.ms) }, l.text || "♪"));
      st = { ...st, status: "synced", lines: data.synced, nodes, active: -1 };
      show(h("div", { class: "pad" }), ...nodes, h("div", { class: "pad" }));
      sync(true);
    } else if (data?.plain) {
      st = { ...st, status: "plain", lines: [], nodes: [], active: -1 };
      show(...data.plain.split(/\n{2,}/).map((p) => h("p", { class: "plain" }, p)));
    } else {
      st = { ...st, status: data?.instrumental ? "instrumental" : "none" };
      retext();
    }
  }

  async function load(tr) {
    if (!tr || (st.id === tr.id && st.status !== "error")) return;
    st = { id: tr.id, status: "loading", lines: [], nodes: [], active: -1 };
    show(spinner());
    el.scrollTop = 0;
    try {
      if (!cache.has(tr.id)) {
        cache.set(tr.id, await backend.lyrics(tr));
        if (cache.size > 40) cache.delete(cache.keys().next().value); // bellek sınırı
      }
      if (st.id === tr.id) render(cache.get(tr.id));
    } catch (e) {
      if (st.id !== tr.id) return;
      st.status = "error"; // geçici: panel yeniden açılınca ya da düğmeyle tekrar sorulur
      show(h("div", { class: "lyr-state" }, h("p", {}, e.message), h("button", { class: "btn", onClick: () => load(tr) }, t("Tekrar dene"))));
    }
  }

  // Çalan satırı vurgula ve ortaya kaydır.
  function sync(force = false) {
    if (st.status !== "synced") return;
    const pos = player.positionMs + 300; // gözün okuması için biraz erken
    let idx = -1;
    for (let i = 0; i < st.lines.length; i++) { if (st.lines[i].ms <= pos) idx = i; else break; }
    if (idx === st.active && !force) return;
    st.active = idx;
    st.nodes.forEach((n, i) => { n.classList.toggle("active", i === idx); n.classList.toggle("past", i < idx); });
    const node = st.nodes[Math.max(idx, 0)];
    if (node) el.scrollTo({ top: node.offsetTop - el.clientHeight * 0.38 + node.offsetHeight / 2, behavior: force ? "auto" : "smooth" });
  }

  function retext() {
    if (st.status === "none") show(note(t("Bu şarkı için söz bulunamadı.")));
    if (st.status === "instrumental") show(note(t("Bu parça enstrümantal, sözü yok.")));
  }
  return { el, load, sync, retext };
})();

/* ---------- Kuyruk paneli ---------- */
const queuePanel = (() => {
  const el = h("div", { class: "queue" });
  let seq = 0;

  const row = (tr, onClick) => h("button", { class: "qrow", onClick },
    Cover(tr.album.cover, { alt: "", small: true }),
    h("div", { class: "qmeta" }, h("div", { class: "t" }, tr.title), h("div", { class: "a" }, tr.artists.map((a) => a.name).join(", "))));

  function render(q) {
    const nodes = [];
    if (q.current) nodes.push(h("div", { class: "eyebrow" }, t("Şimdi çalıyor")), row(q.current, () => {}));
    nodes.push(h("div", { class: "eyebrow" }, t("Sıradakiler")));
    if (!q.queue.length) nodes.push(h("p", { class: "lyr-state" }, t("Sırada başka şarkı yok.")));
    // Bir satıra tıklamak, o şarkıdan itibaren çalar.
    q.queue.forEach((tr, i) => nodes.push(row(tr, () => P.playQueue(q.queue, i))));
    el.replaceChildren(...nodes);
  }

  async function refresh() {
    const my = ++seq;
    if (!el.children.length) el.replaceChildren(spinner());
    try {
      const q = await backend.queue();
      if (my === seq) render(q);
    } catch (e) {
      if (my === seq) el.replaceChildren(h("p", { class: "lyr-state" }, e.message), h("button", { class: "btn", onClick: refresh }, t("Tekrar dene")));
    }
  }
  return { el, refresh };
})();

/* ---------- Cihaz seçici (Spotify Connect) ---------- */
const DEVICE_ICON = { Computer: "laptop", Smartphone: "smartphone", Tablet: "smartphone", TV: "tv", CastVideo: "tv", STB: "tv", GameConsole: "gamepad-2", Automobile: "car" };
const DEVICE_KIND = { Computer: "Bilgisayar", Smartphone: "Telefon", Tablet: "Tablet", TV: "TV", CastVideo: "Yayın cihazı", CastAudio: "Yayın cihazı", Speaker: "Hoparlör", AVR: "Ses sistemi", AudioDongle: "Ses adaptörü", GameConsole: "Oyun konsolu", Automobile: "Araba", STB: "Medya kutusu" }; // t() ile çevrilir

const deviceMenu = (() => {
  const el = h("div", { class: "dev-menu glass raised hidden", role: "menu" });
  let seq = 0;
  let anchor = null;

  const close = () => { el.classList.add("hidden"); anchor = null; };
  const note = (msg) => h("p", { class: "dev-note" }, msg);

  function item(d) {
    const here = d.id === P.localDeviceId();
    const sub = d.active ? t("Şu an çalıyor") : t(DEVICE_KIND[d.kind] ?? "Cihaz");
    return h("button", { class: `dev${d.active ? " active" : ""}`, role: "menuitem", onClick: () => { close(); P.transferTo(here ? null : d); } },
      Icon(DEVICE_ICON[d.kind] ?? "speaker"),
      h("div", { class: "dm" }, h("div", { class: "n" }, here ? t("Bu bilgisayar") : d.name), h("div", { class: "s" }, sub)),
      d.active ? Icon("check", "sm") : null);
  }

  async function load() {
    const my = ++seq;
    el.replaceChildren(h("div", { class: "head" }, t("Cihazlar")), h("div", { class: "lyr-state" }, h("div", { class: "spinner" })));
    try {
      const list = await backend.devices();
      if (my !== seq) return;
      const rows = list.length
        ? list.sort((a, b) => Number(b.id === P.localDeviceId()) - Number(a.id === P.localDeviceId())).map(item)
        : [note(t("Cihaz bulunamadı."))];
      el.replaceChildren(
        h("div", { class: "head" }, t("Cihazlar")), ...rows,
        note(t("Telefonunda ya da başka bir cihazda Spotify açıksa burada görünür.")),
        h("button", { class: "btn dev-refresh", onClick: load }, t("Yenile")));
    } catch (e) {
      if (my === seq) el.replaceChildren(h("div", { class: "head" }, t("Cihazlar")), note(e.message), h("button", { class: "btn dev-refresh", onClick: load }, t("Tekrar dene")));
    }
  }

  function toggle(btn) {
    if (anchor === btn) return close();
    anchor = btn;
    const r = btn.getBoundingClientRect();
    el.style.right = `${Math.max(8, window.innerWidth - r.right - 4)}px`;
    el.style.bottom = `${window.innerHeight - r.top + 12}px`;
    el.classList.remove("hidden");
    load();
  }

  // Menü dışına tıklayınca kapanır
  document.addEventListener("pointerdown", (e) => {
    if (anchor && !el.contains(e.target) && !anchor.contains(e.target)) close();
  });
  return { el, toggle, close };
})();

const devBtn = IconButton("cast", t("Cihazlar"), { size: "sm", onClick: () => deviceMenu.toggle(devBtn) });
const npDevBtn = IconButton("cast", t("Cihazlar"), { onClick: () => deviceMenu.toggle(npDevBtn) });
const devLabel = h("span", { class: "dev-label hidden" });
const remoteNote = h("div", { class: "remote-note hidden" });

// Çalma başka bir cihazdaysa: düğme vurgulanır, cihaz adı gösterilir, ses çubuğu o cihazın sesini yansıtır.
function syncRemote() {
  const r = player.remote;
  for (const b of [devBtn, npDevBtn]) {
    b.classList.toggle("on", !!r);
    const label = r ? t("Çalan cihaz: {name}", { name: r.name }) : t("Cihazlar");
    b.title = label; b.setAttribute("aria-label", label);
  }
  devLabel.textContent = r?.name ?? ""; devLabel.classList.toggle("hidden", !r);
  remoteNote.textContent = r ? t("{name} cihazında çalıyor", { name: r.name }) : ""; remoteNote.classList.toggle("hidden", !r);
}

/* ---------- Mini çubuk ---------- */
const lyricsBtn = L(IconButton("mic-vocal", t("Şarkı sözleri"), { size: "sm", onClick: () => openNowPlaying("lyrics") }), "Şarkı sözleri");
const queueBtn = L(IconButton("list", t("Kuyruk"), { size: "sm", onClick: () => openNowPlaying("queue") }), "Kuyruk");

// Çalan şarkının kalbi: şarkı değişince yuvadaki düğme yenisiyle değişir.
const miniLike = h("span", { class: "like-slot" });
const npLike = h("span", { class: "like-slot" });

const mini = GlassPanel({ class: "mini raised hidden" },
  L(h("button", { class: "meta", "aria-label": t("Şu an çalan"), onClick: () => openNowPlaying() }, miniCover, h("div", {}, miniTitle, miniArtist)), "Şu an çalan"),
  h("div", { class: "transport" }, miniControls.el, h("div", { class: "bar" }, elapsed[0], miniBar, total[0])),
  h("div", { class: "right" }, devLabel, devBtn, miniLike, lyricsBtn, queueBtn, miniMute, miniVol));

/* ---------- Şu an çalan ---------- */
const npLyricsBtn = L(IconButton("mic-vocal", t("Şarkı sözleri"), { onClick: () => setPanel(panel === "lyrics" ? null : "lyrics") }), "Şarkı sözleri");
const npQueueBtn = L(IconButton("list", t("Kuyruk"), { onClick: () => setPanel(panel === "queue" ? null : "queue") }), "Kuyruk");

const np = h("div", { class: "np" },
  h("div", { class: "close" }, L(IconButton("chevron-down", t("Kapat"), { onClick: () => closeNowPlaying() }), "Kapat")),
  h("div", { class: "np-body" },
    h("div", { class: "stage" },
      h("div", { class: "art" }, npCover),
      h("div", { class: "titles" }, npTitle, npArtist, remoteNote),
      h("div", { class: "transport" }, h("div", { class: "bar" }, elapsed[1], npBar, total[1]), npControls.el),
      h("div", { class: "vol" }, npMute, npVol, Icon("volume-2", "sm")),
      h("div", { class: "tools" }, npLike, npLyricsBtn, npQueueBtn, npDevBtn)),
    h("div", { class: "side" }, lyricsPanel.el, queuePanel.el)));

/** Kapağı fare konumuna göre eğer (en fazla ±14°). Kapsayıcı yerinde durur, yalnızca görüntü döner; fare çıkınca yumuşakça yerine oturur. */
function enableTilt(art) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const set = (rx, ry, gx, gy) => {
    art.style.setProperty("--rx", `${rx}deg`); art.style.setProperty("--ry", `${ry}deg`);
    art.style.setProperty("--gx", `${gx}%`); art.style.setProperty("--gy", `${gy}%`);
  };
  art.addEventListener("pointermove", (e) => {
    const r = art.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    art.classList.add("tilting");
    set((-y * 28).toFixed(2), (x * 28).toFixed(2), ((x + 0.5) * 100).toFixed(0), ((y + 0.5) * 100).toFixed(0));
  });
  art.addEventListener("pointerleave", () => { art.classList.remove("tilting"); set(0, 0, 50, 30); });
}
enableTilt(np.querySelector(".art"));

function setPanel(p) {
  panel = p;
  np.classList.toggle("panel-lyrics", p === "lyrics");
  np.classList.toggle("panel-queue", p === "queue");
  npLyricsBtn.classList.toggle("on", p === "lyrics");
  npQueueBtn.classList.toggle("on", p === "queue");
  if (!npOpen) return;
  if (p === "lyrics") { lyricsPanel.load(current()); requestAnimationFrame(() => lyricsPanel.sync(true)); }
  if (p === "queue") queuePanel.refresh();
}

export function openNowPlaying(p) {
  if (!current()) return;
  npOpen = true;
  np.classList.add("open");
  if (p !== undefined) setPanel(p);
  else setPanel(panel);
}

export function closeNowPlaying() { npOpen = false; np.classList.remove("open"); }

/* ---------- Durum -> arayüz ---------- */
let lastUri = null;
let ambientFor = null;

async function updateAmbient(src) {
  if (!prefs.get("ambient") || !src || src === ambientFor) return;
  ambientFor = src;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = src;
    await img.decode();
    applyAmbient(paletteFromImage(img));
  } catch { /* kapak yüklenemezse mevcut renkler kalır */ }
}

function setArtists(el, artists) {
  el.replaceChildren(...artists.flatMap((a, i) => [
    ...(i ? [", "] : []),
    a.id ? h("span", { class: "artist-link", onClick: () => { closeNowPlaying(); onArtist(a); } }, a.name) : a.name,
  ]));
}

function syncProgress() {
  const tr = current();
  const dur = tr?.durationMs || 1;
  miniBar.setValue(player.positionMs / dur); npBar.setValue(player.positionMs / dur);
  elapsed.forEach((e) => (e.textContent = fmtTime(player.positionMs)));
  total.forEach((e) => (e.textContent = fmtTime(tr?.durationMs ?? 0)));
  if (npOpen && panel === "lyrics") lyricsPanel.sync();
}

function renderState() {
  const tr = current();
  mini.classList.toggle("hidden", !tr);
  if (!tr) { closeNowPlaying(); lastUri = null; ambientFor = null; updateMediaSession(null); return; }
  if (tr.uri !== lastUri) {
    if (lastUri !== null || player.playing) maybeNotify(tr);
    lastUri = tr.uri;
    miniCover.set(tr.album.cover); npCover.set(tr.album.cover);
    miniTitle.textContent = npTitle.textContent = tr.title;
    miniArtist.textContent = tr.artists.map((a) => a.name).join(", ");
    setArtists(npArtist, tr.artists);
    miniLike.replaceChildren(LikeButton(tr, { onError: (e) => toast(e.message) }));
    npLike.replaceChildren(LikeButton(tr, { onError: (e) => toast(e.message), size: "" }));
    updateAmbient(tr.album.cover);
    markPlaying();
    if (npOpen && panel === "lyrics") lyricsPanel.load(tr);
    if (npOpen && panel === "queue") setTimeout(queuePanel.refresh, 700); // Spotify sırayı biraz sonra günceller
  }
  syncControls(miniControls); syncControls(npControls);
  syncRemote();
  syncProgress();
  markPlaying();
  updateMediaSession(tr);
}

// Listelerde çalan satırı işaretle (tüm ekranı yeniden çizmeden)
export function markPlaying() {
  const id = current()?.id;
  document.querySelectorAll(".row").forEach((r) => r.classList.toggle("playing", r.dataset.id === id));
}

/* ---------- Windows medya kontrolleri (klavye medya tuşları, ses kaplaması) ---------- */
let mediaTrackId = null;
let mediaStateSig = "";

/** Windows'taki medya kartını (ses kaplaması, kilit ekranı) çalan şarkıyla eşler. */
function updateMediaSession(tr) {
  if (!tr) {
    if (mediaTrackId !== null) backend.mediaState("stopped", 0);
    mediaTrackId = null; mediaStateSig = "";
    return;
  }
  if (mediaTrackId !== tr.id) {
    mediaTrackId = tr.id; mediaStateSig = "";
    backend.mediaTrack({
      title: tr.title,
      artist: tr.artists.map((a) => a.name).join(", "),
      album: tr.album.name,
      cover: tr.album.cover || null,
      durationMs: tr.durationMs,
    });
  }
  const state = player.playing ? "playing" : "paused";
  const sig = tr.id + state;
  if (sig !== mediaStateSig) { mediaStateSig = sig; backend.mediaState(state, player.positionMs); }
}

/** Tepsi menüsü ve Windows medya tuşlarından gelen komutlar. */
function handleCommand(id) {
  if (id === "toggle") P.togglePlay();
  else if (id === "resume") { if (!player.playing) P.togglePlay(); }
  else if (id === "pause") { if (player.playing) P.togglePlay(); }
  else if (id === "next") P.next();
  else if (id === "prev") P.previous();
}

// Pencere arka plandayken (ya da tepsideyken) şarkı değişince bildirim göster.
function maybeNotify(tr) {
  if (!prefs.get("notify") || document.hasFocus()) return;
  backend.notify(tr.title, tr.artists.map((a) => a.name).join(", ")).catch(() => {});
}

/** Kuyruk panelini (açıksa) tazele; "Sıraya ekle" sonrası çağrılır. */
export function refreshQueue() { if (npOpen && panel === "queue") queuePanel.refresh(); }

export function mountPlayerUI(opts) {
  onArtist = opts.onArtist;
  document.body.append(mini, np, deviceMenu.el);
  backend.listen("player-command", handleCommand);
  backend.listen("player-seek", (ms) => P.seek(ms));
  prefs.onChange((key, on) => {
    if (key !== "ambient") return;
    if (on) { ambientFor = null; updateAmbient(current()?.album.cover); } else { ambientFor = null; resetAmbient(); }
  });
  P.subscribe((kind, detail) => {
    if (kind === "position") return syncProgress();
    if (kind === "volume") return syncVolume();
    if (kind === "error" || kind === "notice") return toast(detail);
    renderState();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { deviceMenu.close(); return closeNowPlaying(); }
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === " " && tag !== "BUTTON") { e.preventDefault(); P.togglePlay(); }
    else if (e.ctrlKey && e.key === "ArrowRight") { e.preventDefault(); P.next(); }
    else if (e.ctrlKey && e.key === "ArrowLeft") { e.preventDefault(); P.previous(); }
    else if (e.ctrlKey && e.key === "ArrowUp") { e.preventDefault(); P.setVolume(player.volume + 0.05); }
    else if (e.ctrlKey && e.key === "ArrowDown") { e.preventDefault(); P.setVolume(player.volume - 0.05); }
    else if ((e.key === "m" || e.key === "M") && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); P.toggleMute(); }
  });
  onLanguageChange(() => {
    applyLabels(); syncControls(miniControls); syncControls(npControls); syncVolume(); syncRemote();
    deviceMenu.close(); lyricsPanel.retext();
    if (npOpen && panel === "queue") queuePanel.refresh();
  });
  syncVolume();
  renderState();
}
