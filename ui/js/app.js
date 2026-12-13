import { h, Icon, IconButton, Button, GlassPanel, SearchField, AlbumCard, TrackRow, NavItem, Cover, LikedCover, coverOf, Toggle, Segmented, Chip, toast, openMenu, askText, askConfirm } from "./components.js";
import * as backend from "./backend.js";
import * as lib from "./library.js";
import * as history from "./history.js";
import { inTauri } from "./backend.js";
import { LoginScreen } from "./login.js";
import * as P from "./player.js";
import { current } from "./player.js";
import { mountPlayerUI, markPlaying, refreshQueue, closeNowPlaying, openNowPlaying } from "./playerui.js";
import { prefs, applyTheme, resolvedTheme } from "./prefs.js";
import { t, lang, locale, setLanguage, applyLanguage, onLanguageChange } from "./i18n.js";
import { paletteFromImage, vivid } from "./ambient.js";

const state = {
  user: null,
  meId: null, // Spotify kullanıcı kimliği: hangi çalma listelerini düzenleyebileceğimizi bilmek için
  view: { type: "home" },
  back: [], // geri gidilecek ekranlar
  playlists: [],
};
const cache = new Map(); // anahtar -> veri; oturum boyunca tekrar istek atmamak için
let likedPromise = null;

const rowOf = (tr) => ({ id: tr.id, title: tr.title, artists: tr.artists, cover: tr.album.cover, durationMs: tr.durationMs });
const fmtCount = (n) => new Intl.NumberFormat(locale(), { notation: "compact", maximumFractionDigits: 1 }).format(n);

// Kitaplığın "canlı" verileri (geçmiş, beğenilenler, çalma listeleri): başka cihazda ya da resmi Spotify uygulamasında
// değişebildikleri için 30 sn'den eskiyse yeniden okunur. Sanatçı/albüm bilgisi gibi durağan veriler oturum boyunca kalır.
const LIVE = /^(recent|playlists|liked:|albums:|followed:|pl:)/;
const LIVE_MS = 10_000;
const stamps = new Map();

async function cached(key, loader) {
  if (cache.has(key) && LIVE.test(key) && Date.now() - (stamps.get(key) ?? 0) > LIVE_MS) cache.delete(key);
  if (!cache.has(key)) { cache.set(key, await loader()); stamps.set(key, Date.now()); }
  return cache.get(key);
}

// Spotify'ın "son çalınanlar"ı (geç yazılır) + Rustify'ın kendi gördükleri, tek listede.
const recentTracks = async () => history.merge(await backend.recentlyPlayed());

/** Beğenilen şarkılardan bir örnek (ilk 200): sanatçı istatistikleri ve profil için. */
function likedSample() {
  likedPromise ??= Promise.all([0, 50, 100, 150].map((o) =>
    cached(`liked:${o}`, () => backend.savedTracks(o)).catch(() => ({ items: [], total: 0, hasMore: false }))))
    .then((pages) => ({ tracks: pages.flatMap((p) => p.items), total: pages[0].total }));
  return likedPromise;
}

async function loadPlaylists() {
  const items = [];
  for (let i = 0, offset = 0; i < 10; i++, offset += 50) {
    const page = await backend.myPlaylists(offset);
    items.push(...page.items);
    if (!page.hasMore) break;
  }
  return items;
}

/* ---------- Gezinme ---------- */
// Üst düzey menü: geçmişi sıfırlar. Alt sayfalar: geçmişe ekler.
function go(view) { state.view = view; state.back = []; renderShell(); }
function open(view) { state.back.push(state.view); state.view = view; renderShell(); }
function goBack() { const v = state.back.pop(); if (v) { state.view = v; renderShell(); } }

const openArtist = (a) => open({ type: "artist", id: a.id, name: a.name });
const openAlbum = (a) => open({ type: "album", ...a });
const playlistView = (p) => ({ type: "playlist", id: p.id, name: p.name, cover: p.cover, owner: p.owner, ownerId: p.ownerId, collaborative: p.collaborative });
const openPlaylist = (p) => open(playlistView(p));

async function queueTrack(track) {
  if (await P.addToQueue(track)) { toast(t("\"{title}\" sıraya eklendi.", { title: track.title })); refreshQueue(); }
}

/* ---------- Beğenme, sağ tık menüsü, çalma listesi düzenleme ---------- */
// Parça eklemek/çıkarmak için listenin sahibi ya da ortak çalışan olmak gerekir.
const canEdit = (p) => !!p && (p.collaborative || (!!state.meId && p.ownerId === state.meId));
const dropPlaylistCache = (id) => { for (const k of [...cache.keys()]) if (k.startsWith(`pl:${id}:`)) cache.delete(k); };
const isRealTrack = (tr) => typeof tr.uri === "string" && tr.uri.startsWith("spotify:track:");

async function createPlaylist() {
  const name = await askText({ title: t("Yeni çalma listesi"), label: t("Çalma listesi adı"), value: t("Yeni çalma listem"), confirm: t("Oluştur") });
  if (!name) return null;
  try {
    const p = await backend.playlistCreate(name);
    state.playlists = [p, ...state.playlists];
    cache.delete("playlists");
    refreshSidebar();
    toast(t("“{name}” oluşturuldu.", { name: p.name }));
    return p;
  } catch (e) { toast(e.message); return null; }
}

async function addToPlaylist(p, tracks) {
  const uris = tracks.filter(isRealTrack).map((tr) => tr.uri);
  if (!uris.length) return;
  try {
    await backend.playlistAdd(p.id, uris);
    dropPlaylistCache(p.id);
    toast(tracks.length === 1 ? t("“{title}”, “{name}” listesine eklendi.", { title: tracks[0].title, name: p.name }) : t("{n} şarkı “{name}” listesine eklendi.", { n: uris.length, name: p.name }));
  } catch (e) { toast(e.message); }
}

async function removeFromPlaylist(tr, source) {
  try {
    await backend.playlistRemove(source.playlistId, [tr.uri]);
    dropPlaylistCache(source.playlistId);
    const list = source.row?.closest(".tracklist");
    list?.querySelectorAll(`.row[data-id="${CSS.escape(tr.id)}"]`).forEach((r) => r.remove());
    list?.querySelectorAll(".row .idx").forEach((el, i) => { el.textContent = i + 1; });
    toast(t("“{title}” listeden çıkarıldı.", { title: tr.title }));
    refreshLive({ lists: false }); // şarkı sayısı/süre satırı ve liste Spotify'daki haline uysun
  } catch (e) { toast(e.message); }
}

function playlistTargets(tr, source) {
  const mine = state.playlists.filter((p) => canEdit(p) && p.id !== source?.playlistId);
  return [
    { label: t("Yeni çalma listesi"), icon: "plus", onClick: async () => { const p = await createPlaylist(); if (p) addToPlaylist(p, [tr]); } },
    ...(mine.length ? [{ separator: true }] : []),
    ...mine.map((p) => ({ label: p.name, icon: "list-music", onClick: () => addToPlaylist(p, [tr]) })),
  ];
}

function trackMenu(tr, source) {
  const real = isRealTrack(tr);
  const withId = tr.artists.filter((a) => a.id);
  const artistItem = withId.length === 1
    ? { label: t("Sanatçıya git"), icon: "user-round", onClick: () => openArtist(withId[0]) }
    : withId.length > 1 ? { label: t("Sanatçıya git"), icon: "user-round", submenu: () => withId.map((a) => ({ label: a.name, onClick: () => openArtist(a) })) } : null;
  const items = [
    { label: t("Sıraya ekle"), icon: "list-plus", onClick: () => queueTrack(tr) },
    real && { label: lib.isSaved(tr.id) ? t("Beğenmekten vazgeç") : t("Beğen"), icon: "heart",
      onClick: () => lib.toggle(tr).then((on) => toast(on ? t("Beğenilen Şarkılar'a eklendi.") : t("Beğenilenlerden çıkarıldı."))).catch((e) => toast(e.message)) },
    real && { label: t("Çalma listesine ekle"), icon: "plus", submenu: () => playlistTargets(tr, source) },
    source?.playlistId && real && { label: t("Bu listeden çıkar"), icon: "trash-2", danger: true, onClick: () => removeFromPlaylist(tr, source) },
    { separator: true },
    artistItem,
    tr.album?.id && { label: t("Albüme git"), icon: "disc-3",
      onClick: () => openAlbum({ id: tr.album.id, name: tr.album.name, cover: tr.album.cover, artist: tr.artists[0]?.name ?? "", artistId: tr.artists[0]?.id ?? null }) },
    real && { label: t("Bağlantıyı kopyala"), icon: "copy",
      onClick: () => navigator.clipboard.writeText(`https://open.spotify.com/track/${tr.id}`).then(() => toast(t("Bağlantı kopyalandı.")), () => toast(t("Kopyalanamadı."))) },
  ];
  return items.filter(Boolean);
}

/** Bir parça satırı: kalp, sıraya ekle, "…" ve sağ tık menüsü hazır. source: düzenlenebilir bir çalma listesinin içindeysek { playlistId }. */
function trackRow(tr, index, { onPlay, source = null }) {
  const ctx = source && { ...source, row: null };
  const row = TrackRow(rowOf(tr), index, {
    playing: current()?.id === tr.id, onClick: onPlay, onArtist: openArtist, onQueue: () => queueTrack(tr),
    like: lib.LikeButton(tr, { onError: (e) => toast(e.message) }),
    onMenu: (x, y) => openMenu(x, y, trackMenu(tr, ctx)),
  });
  if (ctx) ctx.row = row;
  return row;
}

async function newPlaylist() { const p = await createPlaylist(); if (p) go(playlistView(p)); }

/* ---------- Kenar çubuğu ---------- */
function togglePlaylists() { prefs.set("playlistsOpen", !prefs.get("playlistsOpen")); refreshSidebar(); }
function refreshSidebar() { document.querySelector(".sidebar")?.replaceWith(Sidebar()); }

// Çalma listeleri gizliyken kenar çubuğundaki boşluğu dolduran "şu an çalan" kartı.
// Kart hep aynı boyutta altta durur; çalma listeleri açıkken liste kartın hemen üstüne kadar uzanır ve orada kayar.
// Kenar çubuğu yeniden çizilse bile AYNI öğe taşınır ve yerinde güncellenir: kapak yeniden yüklenmez, titreme olmaz.
let nowCard = null;

function nowCardEl() {
  const track = current();
  if (!nowCard) {
    const img = h("img", { alt: "", decoding: "async", draggable: "false" });
    const btn = IconButton("play-fill", t("Oynat"), { onClick: (e) => { e.stopPropagation(); P.togglePlay(); } });
    const title = h("div", { class: "t" });
    const artist = h("div", { class: "a" });
    const el = h("div", { class: "np-card", role: "button", tabindex: "0", onClick: () => openNowPlaying(), onKeydown: (e) => { if (e.key === "Enter") openNowPlaying(); } },
      h("div", { class: "art" }, h("div", { class: "cover" }, img), btn),
      h("div", { class: "txt" }, title, artist));
    nowCard = { el, img, btn, title, artist, shown: null };
  }
  const c = nowCard;
  c.title.textContent = track.title;
  c.artist.textContent = track.artists.map((a) => a.name).join(", ");
  const label = P.player.playing ? t("Duraklat") : t("Oynat");
  c.btn.setAttribute("aria-label", label); c.btn.title = label;
  c.btn.querySelector(".icon")?.style.setProperty("--src", `url("../icons/${P.player.playing ? "pause-fill" : "play-fill"}.svg")`);
  c.el.setAttribute("aria-label", t("Şu an çalan"));
  const src = track.album.cover;
  if (src !== c.shown) { // yeni kapak hazır olana kadar eskisi ekranda kalır
    c.shown = src;
    if (!src) c.img.classList.remove("loaded");
    else {
      const pre = new Image();
      pre.onload = () => { if (c.shown === src) { c.img.src = src; c.img.classList.add("loaded"); } };
      pre.src = src;
    }
  }
  return c.el;
}
const cardVisible = () => !!current();

function Sidebar() {
  const v = state.view;
  const nav = (icon, label, type) => NavItem(icon, label, { active: v.type === type, onClick: () => go({ type }) });
  const open = prefs.get("playlistsOpen");
  const playlistItem = (p) => NavItem("list-music", p.name, { active: v.type === "playlist" && v.id === p.id, onClick: () => go(playlistView(p)) });
  const themeIcon = resolvedTheme() === "dark" ? "sun" : "moon";
  return GlassPanel({ class: "sidebar" },
    h("div", { class: "brand" }, "Rustify"),
    // Beğenilen Şarkılar ana menüde durur; çalma listeleri gizlense de kaybolmaz.
    h("div", { class: "group" },
      nav("house", t("Ana Sayfa"), "home"), nav("search", t("Ara"), "search"), nav("library", t("Kitaplık"), "library"),
      NavItem("heart", t("Beğenilen Şarkılar"), { active: v.type === "liked", onClick: () => go({ type: "liked" }) })),
    h("div", { class: "pl-section" },
      h("div", { class: "pl-bar" },
        h("button", { class: "pl-head", "aria-expanded": String(open), title: open ? t("Çalma listelerini gizle") : t("Çalma listelerini göster"), onClick: togglePlaylists },
          Icon("chevron-right", "sm"),
          h("span", { class: "eyebrow" }, t("Çalma listeleri")),
          state.playlists.length ? h("span", { class: "count" }, state.playlists.length) : null),
        IconButton("plus", t("Yeni çalma listesi"), { size: "sm", onClick: newPlaylist })),
      open ? h("div", { class: "scroll" }, h("div", { class: "group" }, ...state.playlists.map(playlistItem))) : null),
    cardVisible() ? nowCardEl() : null,
    h("div", { class: "foot" },
      withBadge(IconButton("settings", state.update ? t("Ayarlar (yeni sürüm var)") : t("Ayarlar"), { size: "sm", on: v.type === "settings", onClick: () => go({ type: "settings" }) }), !!state.update),
      h("button", { class: `who${v.type === "profile" ? " active" : ""}`, title: t("Profilim"), onClick: () => go({ type: "profile" }) }, state.user ?? ""),
      inTauri && IconButton("log-out", t("Çıkış yap"), { size: "sm", onClick: signOut }),
      IconButton(themeIcon, t("Temayı değiştir"), { size: "sm", onClick: toggleTheme })));
}

/* ---------- Ortak parçalar ---------- */
const withBadge = (btn, on) => { btn.classList.toggle("has-badge", on); return btn; };
const Loading = () => h("div", { class: "loading" }, h("div", { class: "spinner" }));
const ErrorState = (message, retry) => h("div", { class: "state-error" }, h("p", { class: "error", role: "alert" }, message), retry && Button(t("Tekrar dene"), { onClick: retry }));
const Section = (title, body, action) => h("section", {}, h("div", { class: "section-head" }, h("h2", { class: "h2" }, title), action), body);
const TrackList = (tracks, context = null) => h("div", { class: "tracklist" },
  ...tracks.map((tr, i) => trackRow(tr, i + 1, { onPlay: () => P.playQueue(tracks, i, context) })));
const Grid = (cls, ...cards) => h("div", { class: `grid ${cls}` }, ...cards);

// Uzun listelerde ilk bölümü göster, gerisi isteğe bağlı: yüzlerce kapak aynı anda bellekte durmasın.
function LimitedGrid(cls, items, build, limit = 24) {
  const grid = Grid(cls, ...items.slice(0, limit).map(build));
  if (items.length <= limit) return grid;
  const more = h("div", { class: "more-wrap" }, Button(t("Tümünü göster ({n})", { n: items.length }), {
    onClick: () => { grid.append(...items.slice(limit).map(build)); more.remove(); } }));
  return h("div", {}, grid, more);
}
const albumCard = (a) => AlbumCard({ title: a.name, subtitle: a.artist, cover: a.cover, onClick: () => openAlbum(a) });
const KIND = { album: "Albüm", single: "Single / EP", compilation: "Derleme" };
const releaseCard = (a) => AlbumCard({ title: a.name, subtitle: [a.released.slice(0, 4), KIND[a.kind] && t(KIND[a.kind])].filter(Boolean).join(" · "), cover: a.cover, onClick: () => openAlbum(a) });
const playlistCard = (p) => AlbumCard({ title: p.name, subtitle: p.owner, cover: p.cover, onClick: () => openPlaylist(p) });
const artistCard = (a) => AlbumCard({ title: a.name, subtitle: t("Sanatçı"), cover: a.cover, round: true, onClick: () => openArtist(a) });
const BackButton = () => state.back.length ? IconButton("chevron-left", t("Geri"), { size: "sm", onClick: goBack }) : null;

// Async içerik: yüklenirken spinner, hata olursa tekrar dene.
function Async(load, build) {
  const box = h("div", {}, Loading());
  const run = async () => {
    box.replaceChildren(Loading());
    try { box.replaceChildren(build(await load())); }
    catch (e) { box.replaceChildren(ErrorState(e.message, run)); }
  };
  run();
  return box;
}

// Async gibi, ama ekrandayken kendini sessizce tazeleyebilir: veri değişmediyse hiçbir şeye dokunmaz (yanıp sönme/kayma yok),
// değiştiyse yalnızca bu bölümü yerinde yeniler. build(veri, kutu): kutu.dataset.paged ayarlanırsa (kullanıcı "Daha fazla"
// dedi) yenileme atlanır ki yüklenen sayfalar ve kaydırma yeri bozulmasın.
const liveBoxes = new Set();
function Live(load, build) {
  const box = h("div", {}, Loading());
  let sig = null;
  const run = async () => {
    box.replaceChildren(Loading());
    try { const d = await load(); sig = JSON.stringify(d); box.replaceChildren(build(d, box)); }
    catch (e) { box.replaceChildren(ErrorState(e.message, run)); }
  };
  let busy = false;
  box.style.position = "relative";
  box.refresh = async () => {
    if (!box.isConnected || box.dataset.paged || busy) return;
    busy = true;
    let next = null;
    try {
      const d = await load(); const s = JSON.stringify(d);
      if (s === sig || !box.isConnected || box.dataset.paged) return;
      // Yeni görünümü önce görünmez halde, eskisinin üstünde hazırla; kapaklar yüklenip çözülünce tek hamlede değiştir (boş kare/yanıp sönme olmasın).
      next = build(d, box);
      const keep = next.style?.cssText ?? "";
      if (next instanceof HTMLElement) {
        next.style.cssText = "position:absolute;left:0;right:0;top:0;visibility:hidden;pointer-events:none";
        box.append(next);
        const ready = [...next.querySelectorAll("img")].map(async (i) => {
          if (!(i.complete && i.naturalWidth)) await new Promise((r) => { i.addEventListener("load", r, { once: true }); i.addEventListener("error", r, { once: true }); });
          try { await i.decode(); } catch { /* çözülemeyen kapak yedeğe düşer */ }
        });
        await Promise.race([Promise.all(ready), new Promise((r) => setTimeout(r, 900))]);
        next.style.cssText = keep;
      }
      if (!box.isConnected || box.dataset.paged) { next.remove(); return; }
      sig = s; box.replaceChildren(next);
    } catch { next?.remove(); /* sessiz: eldeki görünüm kalır */ }
    finally { busy = false; }
  };
  liveBoxes.add(box);
  run();
  return box;
}

/* ---------- Üst bölüm (sanatçı / profil) ---------- */
// Kapaktan çıkan iki renk, üst bölümün arkasında yumuşak bir renk geçişi oluşturur (ek görsel/bellek harcamaz).
function tintHero(hero, src) {
  if (!src) return;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = src;
  img.decode().then(() => {
    const p = paletteFromImage(img);
    if (!p) return;
    const [a, b] = vivid(p);
    hero.style.setProperty("--hero-a", a.join(" "));
    hero.style.setProperty("--hero-b", b.join(" "));
  }).catch(() => {});
}

/** facts: [Node | string | null]; araya nokta konur. */
function Hero({ cover, alt, eyebrow, title, facts = [], chips = [], actions = [] }) {
  const items = facts.filter(Boolean);
  const hero = h("div", { class: "hero" },
    h("div", { class: "back-float" }, BackButton()),
    Cover(cover, { round: true, alt }),
    h("div", { class: "meta-col" },
      h("div", { class: "eyebrow" }, eyebrow),
      h("h1", { class: "h1" }, title),
      items.length ? h("div", { class: "facts" }, ...items) : null,
      chips.length ? h("div", { class: "chips" }, ...chips.map(Chip)) : null,
      actions.length ? h("div", { class: "actions" }, ...actions) : null));
  tintHero(hero, cover);
  return hero;
}

/* ---------- Ekranlar ---------- */
function Home() {
  return h("div", { class: "content" },
    h("h1", { class: "h1" }, t("Ana Sayfa")),
    Live(() => cached("recent", recentTracks), (tracks) => {
      const seen = new Set();
      const albums = tracks.filter((tr) => tr.album.id && !seen.has(tr.album.id) && seen.add(tr.album.id)).slice(0, 12)
        .map((tr) => ({ id: tr.album.id, name: tr.album.name, artist: tr.artists.map((a) => a.name).join(", "), artistId: tr.artists[0]?.id, cover: tr.album.cover }));
      return albums.length ? Section(t("Son çalınanlar"), Grid("", ...albums.map(albumCard))) : h("p", { class: "empty" }, t("Henüz dinleme geçmişin yok."));
    }),
    // Aynı şarkıyı birkaç kez dinlediysen listede bir kez, en son dinlediğin zamana göre görünür.
    Live(() => cached("recent", recentTracks), (tracks, box) => {
      const seen = new Set();
      const songs = tracks.filter((tr) => !seen.has(tr.id) && seen.add(tr.id));
      if (!songs.length) return h("span");
      const SHOWN = 8;
      const list = TrackList(songs.slice(0, SHOWN));
      if (songs.length <= SHOWN) return Section(t("Son çalınan şarkılar"), list);
      const more = h("div", { class: "more-wrap" }, Button(t("Tümünü göster ({n})", { n: songs.length }), {
        onClick: () => { box.dataset.paged = "1"; list.replaceWith(TrackList(songs)); more.remove(); } }));
      return Section(t("Son çalınan şarkılar"), h("div", {}, list, more));
    }),
    Live(() => cached("liked:0", () => backend.savedTracks(0)), (page) =>
      page.items.length ? Section(t("Beğenilen şarkılar"), TrackList(page.items.slice(0, 8))) : h("span")));
}

function SearchView() {
  const results = h("div", {});
  let timer, seq = 0;
  const view = state.view; // yazılan arama ekranla birlikte saklanır: sanatçı/albümden geri dönünce yerinde durur
  const field = SearchField({ placeholder: t("Şarkı, sanatçı, albüm"), onInput: (q) => { view.query = q; clearTimeout(timer); timer = setTimeout(() => run(q.trim()), 250); } });
  async function run(q) {
    const my = ++seq;
    if (!q) return results.replaceChildren();
    results.replaceChildren(Loading());
    try {
      const r = await cached(`search:${q.toLowerCase()}`, () => backend.search(q));
      if (my !== seq) return; // eski yanıt, yenisi geldi
      const parts = [];
      if (r.artists.length) parts.push(Section(t("Sanatçılar"), Grid("artist-grid", ...r.artists.map(artistCard))));
      if (r.tracks.length) parts.push(Section(t("Şarkılar"), TrackList(r.tracks)));
      if (r.albums.length) parts.push(Section(t("Albümler"), Grid("", ...r.albums.map(albumCard))));
      if (r.playlists.length) parts.push(Section(t("Çalma listeleri"), Grid("", ...r.playlists.map(playlistCard))));
      results.replaceChildren(...(parts.length ? parts : [h("p", { class: "empty" }, t("Sonuç bulunamadı."))]));
    } catch (e) { if (my === seq) results.replaceChildren(ErrorState(e.message, () => run(q))); }
  }
  const page = h("div", { class: "content" }, h("div", { class: "page-head" }, h("h1", { class: "h1" }, t("Ara")), field), results);
  if (view.query) { field.querySelector("input").value = view.query; run(view.query.trim()); }
  queueMicrotask(() => field.querySelector("input").focus());
  return page;
}

function Library() {
  const optional = (load, build, empty) => Async(load, (d) => (d.items.length ? build(d.items) : h("p", { class: "empty" }, empty)));
  return h("div", { class: "content" },
    h("h1", { class: "h1" }, t("Kitaplık")),
    Section(t("Çalma listeleri"), LimitedGrid("", state.playlists, playlistCard)),
    Section(t("Sanatçılar"), Async(() => cached("artists", backend.libraryArtists), (items) =>
      items.length ? LimitedGrid("artist-grid", items, artistCard) : h("p", { class: "empty" }, t("Henüz sanatçı yok. Şarkı beğendikçe burada görünür.")))),
    Section(t("Albümler"), optional(() => cached("albums:0", () => backend.savedAlbums(0)), (items) => LimitedGrid("", items, albumCard), t("Kayıtlı albümün yok."))));
}

/* ---------- Sanatçı profili ---------- */
function ArtistView(v) {
  return h("div", { class: "content flush" },
    Async(() => cached(`artist:${v.id}`, () => backend.artistPage(v.id)), (d) => ArtistProfile(d)));
}

function ArtistProfile(d) {
  const a = d.artist;
  const all = [...d.albums, ...d.singles, ...d.compilations];
  const years = all.map((r) => Number(r.released.slice(0, 4))).filter(Boolean);

  // Kitaplığındaki şarkılar arka planda gelir; sayfa beklemez.
  const likedFact = h("span", { class: "hidden" });
  const likedBox = h("div", {});
  likedSample().then(({ tracks }) => {
    const mine = tracks.filter((tr) => tr.artists.some((x) => x.id === a.id));
    if (!mine.length) return;
    likedFact.textContent = t("Kitaplığında {n} şarkı", { n: mine.length });
    likedFact.classList.remove("hidden");
    likedBox.replaceChildren(Section(t("Beğendiğin şarkılar"), TrackList(mine.slice(0, 5))));
  });

  // Tanıtım yazısı (Vikipedi) arka planda gelir; güvenilir eşleşme yoksa bölüm hiç görünmez.
  const aboutBox = h("div", {});
  cached(`bio:${lang()}:${a.id}`, () => backend.artistBio(a.name).then((b) => b ?? false)).then((bio) => {
    if (bio) aboutBox.replaceChildren(Section(t("Hakkında"), h("div", { class: "about" }, h("p", { class: "text" }, bio.text), h("div", { class: "src" }, t("Kaynak: {src}", { src: t(bio.source) })))));
  }).catch(() => {});

  // Benzer sanatçılar ayrı yüklenir (birçok ek istek); sayfa onları beklemez.
  const relatedBox = h("div", {});
  const counts = new Map();
  for (const tr of d.tracks) for (const x of tr.artists) {
    if (x.id && x.id !== a.id) counts.set(x.id, { name: x.name, n: (counts.get(x.id)?.n ?? 0) + 1 });
  }
  const candidates = [...counts].sort((p, q) => q[1].n - p[1].n || p[1].name.localeCompare(q[1].name)).map(([id, v]) => [id, v.name]);
  cached(`related:${a.id}`, () => backend.artistRelated(a.id, candidates)).then((r) => {
    if (r.items.length) relatedBox.replaceChildren(Section(r.kind === "related" ? t("Hayranların beğendiği") : t("Birlikte çalıştığı sanatçılar"), LimitedGrid("artist-grid", r.items, artistCard, 6)));
  }).catch(() => {});

  const facts = [
    a.followers != null ? h("span", {}, t("{n} takipçi", { n: fmtCount(a.followers) })) : null,
    all.length ? h("span", {}, `${all.length}${all.length >= 20 ? "+" : ""} ${t("Yayın").toLowerCase()}`) : null,
    years.length ? h("span", {}, Math.min(...years) === Math.max(...years) ? String(years[0]) : `${Math.min(...years)} – ${Math.max(...years)}`) : null,
    likedFact,
  ];

  const popular = h("div", {});
  const showPopular = (n) => {
    popular.replaceChildren(TrackList(d.tracks.slice(0, n)));
    if (d.tracks.length > 5) {
      popular.append(h("div", { class: "more-wrap" }, Button(n > 5 ? t("Daha az göster") : t("Daha fazla göster"), { onClick: () => showPopular(n > 5 ? 5 : 10) })));
    }
  };
  showPopular(5);

  // Diskografi: albümler / single'lar / derlemeler arasında geçiş
  const groups = [
    { value: "album", label: t("Albümler"), items: d.albums },
    { value: "single", label: t("Single'lar ve EP'ler"), items: d.singles },
    { value: "compilation", label: t("Derlemeler"), items: d.compilations },
  ].filter((g) => g.items.length);
  const discoGrid = h("div", {});
  const showGroup = (value) => discoGrid.replaceChildren(LimitedGrid("", groups.find((g) => g.value === value).items, releaseCard, 12));
  if (groups.length) showGroup(groups[0].value);
  const discography = groups.length
    ? Section(t("Diskografi"), discoGrid, groups.length > 1 ? Segmented({ options: groups, value: groups[0].value, label: t("Diskografi"), onChange: showGroup }) : null)
    : null;

  return h("div", { class: "stack" },
    Hero({
      cover: a.cover, alt: a.name, eyebrow: t("Sanatçı"), title: a.name, facts,
      chips: a.genres.slice(0, 5),
      actions: d.tracks.length ? [Button(t("Çal"), { primary: true, icon: "play", onClick: () => P.playQueue(d.tracks, 0) })] : [],
    }),
    d.tracks.length ? Section(t("Popüler"), popular) : null,
    likedBox,
    discography,
    relatedBox,
    d.appearsOn.length ? Section(t("Yer aldığı yayınlar"), LimitedGrid("", d.appearsOn, albumCard, 12)) : null,
    aboutBox,
    !all.length && !d.tracks.length ? h("p", { class: "empty" }, t("Bu sanatçı için gösterilecek yayın bulunamadı.")) : null);
}

/* ---------- Kendi profilim ---------- */
const RANGES = () => [
  { value: "short_term", label: t("Son 4 hafta") },
  { value: "medium_term", label: t("Son 6 ay") },
  { value: "long_term", label: t("Tüm zamanlar") },
];

function ProfileView() {
  return h("div", { class: "content flush" },
    Async(() => cached("profile", backend.profile), (me) => ProfileBody(me)));
}

function ProfileBody(me) {
  let range = "medium_term";
  const topBox = h("div", { class: "stack" });

  // Sayılar arka planda gelir; hazır olunca yerine yazılır.
  const fact = (label, load) => {
    const el = h("span", { class: "hidden" });
    load().then((n) => { if (n != null) { el.textContent = `${new Intl.NumberFormat(locale()).format(n)} ${label}`; el.classList.remove("hidden"); } }).catch(() => {});
    return el;
  };

  const rangeSeg = Segmented({ options: RANGES(), value: range, label: t("Zaman aralığı"), onChange: (v) => { range = v; loadTop(); } });

  async function loadTop() {
    const my = range;
    topBox.replaceChildren(Loading());
    const [artists, tracks] = await Promise.allSettled([
      cached(`top-a:${my}`, () => backend.topArtists(my)),
      cached(`top-t:${my}`, () => backend.topTracks(my)),
    ]);
    if (my !== range) return;
    const parts = [];
    if (artists.status === "fulfilled" && artists.value.length) parts.push(Section(t("En çok dinlediğin sanatçılar"), LimitedGrid("artist-grid", artists.value, artistCard, 6), rangeSeg));
    if (tracks.status === "fulfilled" && tracks.value.length) parts.push(Section(t("En çok dinlediğin şarkılar"), TrackList(tracks.value), parts.length ? null : rangeSeg));
    if (!parts.length) {
      parts.push(h("p", { class: "empty" }, artists.status === "rejected" && tracks.status === "rejected"
        ? t("Spotify bu dinleme istatistiklerini bu uygulamaya açmıyor.")
        : t("Bu aralıkta yeterli dinleme verisi yok.")));
    }
    if (!parts.some((p) => p.contains?.(rangeSeg))) parts.unshift(h("div", { class: "section-head" }, h("span"), rangeSeg));
    topBox.replaceChildren(...parts);
  }
  loadTop();

  // Takip ettiğin sanatçılar (Spotify profilindeki "Takip edilenler")
  const followingBox = h("div", {});
  cached("followed:0", () => backend.followedArtists(null)).then((page) => {
    if (page.items.length) followingBox.replaceChildren(Section(t("Takip ettiğin sanatçılar"), LimitedGrid("artist-grid", page.items, artistCard, 6)));
  }).catch(() => {});

  return h("div", { class: "stack" },
    Hero({
      cover: me.avatar, alt: me.name, eyebrow: t("Profil"), title: me.name,
      facts: [
        me.followers != null ? h("span", {}, t("{n} takipçi", { n: fmtCount(me.followers) })) : null,
        state.playlists.length ? h("span", {}, `${state.playlists.length} ${t("Çalma listesi").toLowerCase()}`) : null,
        fact(t("Beğenilen şarkı").toLowerCase(), async () => (await cached("liked:0", () => backend.savedTracks(0))).total),
        fact(t("Kayıtlı albüm").toLowerCase(), async () => (await cached("albums:0", () => backend.savedAlbums(0))).total),
      ],
    }),
    topBox,
    followingBox,
    state.playlists.length ? Section(t("Çalma listelerin"), LimitedGrid("", state.playlists, playlistCard, 12)) : null);
}

/* ---------- Ayarlar ---------- */
function clearCache() {
  cache.clear(); likedPromise = null;
  toast(t("Önbellek temizlendi. Listeler yeniden yüklenecek."));
}

function SettingsView() {
  const row = (title, desc, control) => h("div", { class: "set-row" },
    h("div", { class: "set-text" }, h("div", { class: "set-title" }, title), desc ? h("div", { class: "set-desc" }, desc) : null), control);
  const group = (title, ...rows) => h("section", { class: "set-group" }, h("h2", { class: "h2" }, title), h("div", { class: "set-card" }, ...rows));
  const versionLabel = h("span", {}, "Rustify"), aboutLabel = h("span", {}, "Rustify");
  backend.appVersion().then((v) => { versionLabel.textContent = aboutLabel.textContent = `Rustify ${v}`; }).catch(() => {});
  // Sistem ayarları Rust tarafında tutulur; gelince bölüm görünür.
  const systemBox = h("div", {});
  backend.systemSettings().then((s) => systemBox.replaceChildren(group(t("Sistem"),
    row(t("Kapatınca arka planda çal"), t("Pencereyi kapatınca Rustify sistem tepsisine iner, müzik durmaz. Tamamen kapatmak için tepsi simgesine sağ tıkla."),
      Toggle({ label: t("Kapatınca arka planda çal"), on: s.closeToTray, onChange: (v) => backend.setCloseToTray(v).catch((e) => toast(e.message)) })),
    row(t("Windows ile başlat"), t("Bilgisayar açılınca Rustify tepside sessizce başlar."),
      Toggle({ label: t("Windows ile başlat"), on: s.autostart, onChange: (v) => backend.setAutostart(v).catch((e) => toast(e.message)) })),
    row(t("Şarkı değişince bildirim göster"), t("Yalnızca pencere arka plandayken ya da tepsideyken gösterilir."),
      Toggle({ label: t("Şarkı bildirimi"), on: prefs.get("notify"), onChange: (v) => prefs.set("notify", v) })),
    row(t("Rustify'ı tamamen kapat"), t("Müzik de durur."), Button(t("Uygulamayı kapat"), { onClick: () => backend.quitApp() }))))).catch(() => {});

  return h("div", { class: "content" },
    h("h1", { class: "h1" }, t("Ayarlar")),
    group(t("Görünüm"),
      row(t("Dil"), t("Uygulamanın dilini seç."),
        Segmented({ label: t("Dil"), value: lang(), options: [{ value: "tr", label: "Türkçe" }, { value: "en", label: "English" }], onChange: setLanguage })),
      row(t("Tema"), t("Koyu, açık ya da Windows'un ayarını izle."),
        Segmented({ label: t("Tema"), value: prefs.get("theme"), options: [{ value: "dark", label: t("Koyu") }, { value: "light", label: t("Açık") }, { value: "system", label: t("Sistem") }],
          onChange: (v) => { prefs.set("theme", v); applyTheme(); refreshSidebar(); } })),
      row(t("Kapaktan renk"), t("Çalan şarkının kapağından Şu an çalan ekranının arka plan renklerini üretir."),
        Toggle({ label: t("Kapaktan renk"), on: prefs.get("ambient"), onChange: (v) => prefs.set("ambient", v) })),
      row(t("Arka plan renk yoğunluğu"), t("Arka plandaki renk geçişlerinin ne kadar belirgin olacağını ayarlar."),
        Segmented({ label: t("Arka plan renk yoğunluğu"), value: prefs.get("glow"), options: [{ value: "soft", label: t("Soluk") }, { value: "normal", label: t("Normal") }, { value: "vivid", label: t("Canlı") }],
          onChange: (v) => prefs.set("glow", v) }))),
    group(t("Kitaplık"),
      row(t("Çalma listelerini kenar çubuğunda göster"), t("Gizlediğinde yalnızca çalma listeleri gizlenir; Beğenilen Şarkılar yerinde kalır."),
        Toggle({ label: t("Çalma listelerini göster"), on: prefs.get("playlistsOpen"), onChange: (v) => { prefs.set("playlistsOpen", v); refreshSidebar(); } }))),
    group(t("Çalma"),
      row(t("Ses kalitesi ve normalleştirme"), t("Spotify'ın resmi oynatıcısı bunları kendisi yönetir; buradan değiştirilemez."), h("span", { class: "set-value" }, t("Otomatik"))),
      row(t("Klavye kısayolları"), null, h("div", { class: "keys" },
        h("span", {}, h("kbd", {}, t("Boşluk")), t(" oynat / duraklat")),
        h("span", {}, h("kbd", {}, "Ctrl"), " + ", h("kbd", {}, "→"), t(" sonraki")),
        h("span", {}, h("kbd", {}, "Ctrl"), " + ", h("kbd", {}, "←"), t(" önceki")),
        h("span", {}, h("kbd", {}, "Ctrl"), " + ", h("kbd", {}, "↑"), " / ", h("kbd", {}, "↓"), t(" ses")),
        h("span", {}, h("kbd", {}, "M"), t(" sessize al")),
        h("span", {}, h("kbd", {}, "F11"), t(" tam ekran")),
        h("span", {}, h("kbd", {}, "F5"), t(" verileri yenile")),
        h("span", {}, h("kbd", {}, "Esc"), t(" Şu an çalanı kapat"))))),
    systemBox,
    group(t("Veri"),
      row(t("Önbelleği temizle"), t("Bellekte tutulan listeler silinir ve yeniden yüklenir."), Button(t("Temizle"), { onClick: clearCache }))),
    group(t("Hesap"),
      row(t("Bağlı hesap"), state.user ?? "—", null),
      row(t("Çıkış yap"), t("Giriş ekranından Client ID'yi de değiştirebilirsin."), Button(t("Çıkış yap"), { onClick: signOut }))),
    updateGroup(group, row, versionLabel),
    group(t("Hakkında"),
      row(aboutLabel, t("Müzik Spotify'dan gelir. Şarkı sözleri LRCLIB'den, sanatçı tanıtımları Vikipedi'den alınır; bu servislere yalnızca şarkı ve sanatçı adı gönderilir."), null)));
}

/* ---------- Güncelleme ---------- */
// state.update: { version } ya da null. Denetim yalnızca sürüm numarası sorar; kurulum her zaman kullanıcının onayıyla.
async function checkForUpdate({ silent = false } = {}) {
  try {
    const info = await backend.checkUpdate();
    const was = state.update?.version;
    state.update = info;
    if (info && silent && was !== info.version) toast(t("Yeni sürüm var: {v}. Ayarlar'dan güncelleyebilirsin.", { v: info.version }));
    if (appShown && !trimmed && (!!info) !== (!!was)) refreshSidebar();
    return info;
  } catch (e) {
    if (!silent) throw e;
    return null;
  }
}

async function installUpdate() {
  const ok = await askConfirm({ title: t("Rustify güncellensin mi?"), confirm: t("Güncelle"),
    text: t("Rustify {v} indirilip kurulur ve uygulama yeniden başlar. Çalan müzik durur.", { v: state.update?.version ?? "" }) });
  if (!ok) return false;
  await backend.installUpdate(); // başarılıysa uygulama kapanıp yeniden açılır
  return true;
}

function updateGroup(group, row, versionLabel) {
  const status = h("span", { class: "set-value" }, state.update ? t("Yeni sürüm: {v}", { v: state.update.version }) : "");
  const btn = Button(state.update ? t("Şimdi güncelle") : t("Güncellemeleri denetle"), { onClick: async () => {
    btn.disabled = true;
    try {
      if (state.update) {
        status.textContent = t("İndiriliyor…");
        if (!(await installUpdate())) status.textContent = t("Yeni sürüm: {v}", { v: state.update.version });
      } else {
        status.textContent = t("Denetleniyor…");
        const info = await checkForUpdate();
        status.textContent = info ? t("Yeni sürüm: {v}", { v: info.version }) : t("En son sürümdesin.");
        btn.textContent = info ? t("Şimdi güncelle") : t("Güncellemeleri denetle");
      }
    } catch (e) {
      console.error(e);
      status.textContent = t("Güncelleme denetlenemedi. İnternet bağlantını kontrol et.");
    } finally { btn.disabled = false; }
  } });
  return group(t("Güncelleme"),
    row(versionLabel, t("Yeni sürümler GitHub'dan alınır. Her güncelleme imzalıdır; imzası uyuşmayan paket kurulmaz."), h("div", { class: "upd" }, status, btn)),
    row(t("Açılışta güncellemeleri denetle"), t("Rustify açılırken yeni sürüm olup olmadığına bakar; GitHub'a yalnızca sürüm numarası sorulur. Kurulum her zaman senin onayınla olur."),
      Toggle({ label: t("Açılışta güncellemeleri denetle"), on: prefs.get("autoUpdate"), onChange: (v) => prefs.set("autoUpdate", v) })));
}

/* ---------- Liste / albüm ayrıntısı ---------- */
// "12 şarkı · 48 dk". Liste henüz tam yüklenmediyse (sayfa sayfa gelen uzun listeler) yanlış bir süre göstermemek için yalnızca sayı.
function totalsText(count, ms, partial) {
  const n = t("{n} şarkı", { n: count.toLocaleString(locale()) });
  if (partial) return n;
  const mins = Math.round(ms / 60000);
  return `${n} · ${mins >= 60 ? t("{h} sa {m} dk", { h: Math.floor(mins / 60), m: mins % 60 }) : t("{m} dk", { m: Math.max(mins, 1) })}`;
}

const PAGE = 50; // beğenilenler ve çalma listeleri Spotify'dan 50'şer gelir
// loadPage(offset) -> { items, hasMore }. İlk sayfa hemen gösterilir, gerisi "Daha fazla" ile gelir.
// playlist: çalma listesi görünümüyse kendisi (düzenleme yetkisi ve "…" menüsü için). album: { id, uri } (albüm kalbi için).
function Detail({ title, subtitle, cover, kind, loadPage, context = null, onSubtitle, playlist = null, album = null }) {
  const source = canEdit(playlist) ? { playlistId: playlist.id } : null;
  const stats = h("div", { class: "sub stats" });
  const body = Live(() => loadPage(0), (first, box) => {
    if (!first.items.length && !first.hasMore) return h("p", { class: "empty" }, t("Bu listede gösterilebilecek parça yok."));
    const list = h("div", { class: "tracklist" });
    const wrap = h("div", {}, list);
    const loaded = []; // kuyruk olarak kullanılır: yüklenen tüm parçalar
    // Sonraki sayfa Spotify'daki sıraya göre istenir: yerel/silinmiş parçalar atlandığından yüklenen sayı ondan az olabilir.
    let offset = 0;
    const add = (page) => {
      const base = loaded.length;
      loaded.push(...page.items);
      // Şarkı sayısı Spotify'ın verdiği toplamdan; süre yüklenen parçalardan (liste tam yüklenmediyse "+" ile).
      stats.textContent = totalsText(Math.max(first.total ?? 0, loaded.length), loaded.reduce((s, x) => s + (x.durationMs || 0), 0), page.hasMore);
      list.append(...page.items.map((tr, i) => trackRow(tr, base + i + 1, { onPlay: () => P.playQueue(loaded, base + i, context), source })));
      wrap.querySelector(".more-wrap")?.remove();
      if (page.hasMore) {
        const btn = Button(t("Daha fazla"), { onClick: async () => {
          btn.disabled = true;
          box.dataset.paged = "1";
          try { const page = await loadPage(offset + PAGE); offset += PAGE; add(page); } catch (e) { btn.disabled = false; toast(e.message); }
        } });
        wrap.append(h("div", { class: "more-wrap" }, btn));
      }
    };
    add(first);
    return wrap;
  });
  const heading = h("h1", { class: "h1" }, title);
  const actions = [];
  if (album) actions.push(lib.LikeButton(album, { onError: (e) => toast(e.message) }));
  if (playlist && state.meId && playlist.ownerId === state.meId) {
    actions.push(IconButton("ellipsis", t("Diğer"), { onClick: (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      openMenu(r.left, r.bottom + 4, [
        { label: t("Yeniden adlandır"), icon: "pencil", onClick: () => renamePlaylist(playlist, heading) },
        { label: t("Çalma listesini sil"), icon: "trash-2", danger: true, onClick: () => deletePlaylist(playlist) },
      ]);
    } }));
  }
  return h("div", { class: "content" },
    BackButton(),
    h("div", { class: "detail-head" }, coverOf(cover, title),
      h("div", { class: "meta-col" }, h("div", { class: "eyebrow" }, kind), heading,
        subtitle && (onSubtitle ? h("button", { class: "sub link-sub", onClick: onSubtitle }, subtitle) : h("div", { class: "sub" }, subtitle)),
        stats,
        actions.length ? h("div", { class: "actions" }, ...actions) : null)),
    body);
}

async function renamePlaylist(p, heading) {
  const name = await askText({ title: t("Yeniden adlandır"), label: t("Çalma listesi adı"), value: p.name, confirm: t("Kaydet") });
  if (!name || name === p.name) return;
  try {
    await backend.playlistRename(p.id, name);
    heading.textContent = name;
    p.name = name; state.view.name = name;
    state.playlists = state.playlists.map((x) => (x.id === p.id ? { ...x, name } : x));
    cache.delete("playlists");
    refreshSidebar();
  } catch (e) { toast(e.message); }
}

async function deletePlaylist(p) {
  const ok = await askConfirm({ title: t("Çalma listesi silinsin mi?"), confirm: t("Sil"), danger: true,
    text: t("“{name}” kitaplığından kaldırılır. İstersen Spotify hesap sayfandan geri getirebilirsin.", { name: p.name }) });
  if (!ok) return;
  try {
    await backend.librarySet([`spotify:playlist:${p.id}`], false);
    state.playlists = state.playlists.filter((x) => x.id !== p.id);
    cache.delete("playlists"); dropPlaylistCache(p.id);
    toast(t("“{name}” silindi.", { name: p.name }));
    go({ type: "home" });
  } catch (e) { toast(e.message); }
}

const FORBIDDEN = () => t("Spotify, başkalarına ait ve Spotify'ın kendi çalma listelerinin içeriğini bu tür uygulamalara kapattı. Yalnızca sahibi veya ortağı olduğun listeler açılır.");

function Content() {
  const v = state.view;
  switch (v.type) {
    case "search": return SearchView();
    case "library": return Library();
    case "artist": return ArtistView(v);
    case "profile": return ProfileView();
    case "settings": return SettingsView();
    case "liked":
      return Detail({ title: t("Beğenilen Şarkılar"), subtitle: state.user, cover: LikedCover(), kind: t("Çalma listesi"),
        loadPage: async (o) => { const page = await cached(`liked:${o}`, () => backend.savedTracks(o)); lib.markSaved(page.items); return page; } });
    case "playlist":
      return Detail({ title: v.name, subtitle: v.owner, cover: v.cover, kind: t("Çalma listesi"), context: { uri: `spotify:playlist:${v.id}` }, playlist: v,
        loadPage: (o) => cached(`pl:${v.id}:${o}`, () => backend.playlistItems(v.id, o).catch((e) => { throw new Error(/403|izin|permission|access/i.test(e.message) ? FORBIDDEN() : e.message); })) });
    case "album":
      return Detail({ title: v.name, subtitle: v.artist, cover: v.cover, kind: t("Albüm"), context: { uri: `spotify:album:${v.id}` }, album: { id: v.id, uri: `spotify:album:${v.id}` },
        onSubtitle: v.artistId ? () => openArtist({ id: v.artistId, name: v.artist }) : null,
        loadPage: async (o) => (o ? { items: [], hasMore: false } : { items: await cached(`al:${v.id}`, () => backend.albumTracks(v)), hasMore: false }) });
    default: return Home();
  }
}

function toggleTheme() {
  prefs.set("theme", resolvedTheme() === "dark" ? "light" : "dark");
  applyTheme();
  refreshSidebar();
}

function renderShell() {
  const root = document.getElementById("root");
  root.replaceChildren(h("div", { class: "app" }, Sidebar(), h("main", { class: "main" }, Content())));
  markPlaying();
}

// Beklenmeyen hatalar sessiz kalmasın: kullanıcıya sade mesaj, ayrıntı konsola.
window.addEventListener("error", (e) => { console.error(e.error ?? e.message); toast(t("Beklenmeyen hata: {msg}", { msg: e.message })); });
window.addEventListener("unhandledrejection", (e) => { console.error(e.reason); toast(t("Beklenmeyen hata: {msg}", { msg: e.reason?.message ?? e.reason })); });

// F11: tam ekran aç/kapat
document.addEventListener("keydown", (e) => { if (e.key === "F11") { e.preventDefault(); backend.toggleFullscreen(); } });

/* ---------- Dil ve arka plan rengi ---------- */
function applyGlow() { document.documentElement.dataset.glow = prefs.get("glow") ?? "normal"; }
prefs.onChange((key) => { if (key === "glow") applyGlow(); });

// Şarkı ya da oynat/duraklat durumu değişince kart yenilenir (yalnızca görünürken).
let lastUri = null, recentTimer = 0;
// Yerel geçmiş: bir parça 2 sn çaldıysa (bu bilgisayarda ya da izlediğimiz başka cihazda) geçmişe yazılır; Spotify'ın
// geç/hiç yazmadığı durumlarda (hızlı geçişler hariç) "son çalınanlar" yine de doğru olsun. Tepsideyken de kaydeder.
let listenTimer = 0, listenUri = null, recordedUri = null;
function trackListening() {
  const tr = P.player.track;
  if (!P.player.playing || !tr) { clearTimeout(listenTimer); listenUri = null; return; }
  if (tr.uri === recordedUri || tr.uri === listenUri) return;
  clearTimeout(listenTimer);
  listenUri = tr.uri;
  listenTimer = setTimeout(() => {
    const now = P.player.track;
    if (!P.player.playing || now?.uri !== listenUri) return;
    history.record(now); recordedUri = listenUri;
    cache.delete("recent"); refreshLive({ lists: false });
  }, 2_000);
}

P.subscribe((kind) => {
  if (kind !== "track") return;
  if (appShown) trackListening();
  if (!appShown || trimmed) return;
  // Şarkı değişince bitenin "son çalınanlar"a düşmesi için kısa bir süre sonra canlı bölümleri tazele.
  const uri = P.player.track?.uri ?? null;
  if (uri !== lastUri) { lastUri = uri; clearTimeout(recentTimer); recentTimer = setTimeout(() => refreshLive({ lists: false }), 3000); }
  const shown = document.querySelector(".np-card");
  if (cardVisible() !== !!shown) refreshSidebar(); else if (shown) nowCardEl();
});

onLanguageChange(() => {
  backend.setTrayLanguage(lang());
  if (appShown && !trimmed) renderShell();
});

/* ---------- Tepside bellek tasarrufu ---------- */
// Pencere tepsiye inince ekran (kapaklar, listeler) boşaltılır; çalan müzik etkilenmez.
// Geri açılınca kaldığı sayfa önbellekten yeniden çizilir.
let appShown = false;
let trimmed = false;

function trimView() {
  if (!appShown || trimmed) return;
  trimmed = true;
  closeNowPlaying();
  document.getElementById("root")?.replaceChildren();
}

function restoreView() {
  if (!trimmed) return;
  trimmed = false;
  renderShell();
}

backend.listen("window-hidden", trimView);
backend.listen("window-shown", restoreView);

/* ---------- Açılış ---------- */
// Kullanıcı kimliği (düzenleyebildiğin listeleri ayırt etmek için); ad girişte alınamadıysa buradan tamamlanır.
// İnternet henüz yoksa canlı tazeleme yeniden dener.
function loadMe() {
  cached("profile", backend.profile).then((me) => {
    state.meId = me.id;
    if (!state.user) state.user = me.name;
    refreshSidebar();
    if (state.view.type === "playlist") renderShell(); // düzenleme yetkisi şimdi belli oldu
  }).catch(() => {});
}

async function showApp(status) {
  state.user = status?.name ?? null;
  appShown = true;
  renderShell();
  backend.setTrayLanguage(lang());
  loadMe();
  backend.windowVisible().then((visible) => { if (!visible) trimView(); }).catch(() => {}); // Windows açılışında tepside başladıysa
  P.autoConnect().catch((e) => toast(e.message)); // oynatıcıyı arka planda hazırla
  P.startRemoteSync(); // başka cihazda çalanı izle; bağlantı kurulamadıysa arka planda yeniden dener
  scheduleUpdateChecks();
  try { state.playlists = await cached("playlists", loadPlaylists); refreshSidebar(); } catch { /* kenar çubuğu listesiz kalır */ }
}

// Açılıştan kısa süre sonra ve sonra 6 saatte bir sessizce sürüm sorar (ayar kapalıysa hiç sormaz).
let updateTimers = false;
function scheduleUpdateChecks() {
  if (updateTimers) return;
  updateTimers = true;
  const run = () => { if (prefs.get("autoUpdate")) checkForUpdate({ silent: true }); };
  setTimeout(run, 8000);
  setInterval(run, 6 * 60 * 60 * 1000);
}

async function signOut() {
  try { await backend.logout(); } catch { /* sessizce geç */ }
  appShown = false; trimmed = false;
  cache.clear(); likedPromise = null; lib.reset(); history.clear(); recordedUri = null; state.meId = null; state.playlists = []; state.view = { type: "home" }; state.back = [];
  P.reset(); // mini çubuk ve "Şu an çalan" kendiliğinden kapanır
  boot();
}

// Bir şarkı beğenilince/vazgeçilince "Beğenilen Şarkılar" önbelleği eskir: bir sonraki açılışta yeniden okunur.
document.addEventListener("rustify:saved-changed", () => {
  for (const k of [...cache.keys()]) if (k.startsWith("liked:")) cache.delete(k);
  likedPromise = null;
});

/* ---------- Canlı veri: arka planda sessizce tazele ---------- */
// Başka yerde (telefon, resmi uygulama) çaldığın ya da listene eklediğin şeyler birkaç saniye içinde kendiliğinden görünür.
// Sayfa yeniden çizilmez: açık ekrandaki canlı bölümler (Live) veriyi arka planda çeker, yalnızca değişen bölümü yerinde günceller.
let refreshing = false;
async function refreshLive({ lists = true } = {}) {
  if (!appShown || trimmed || refreshing || document.querySelector(".menu, .modal")) return;
  refreshing = true;
  try {
    if (!state.meId) loadMe();
    likedPromise = null;
    for (const k of [...cache.keys()]) if (LIVE.test(k) && (lists || !k.startsWith("playlists"))) cache.delete(k);
    if (lists) {
      try {
        const fresh = await cached("playlists", loadPlaylists);
        if (fresh.map((p) => p.id + p.name).join() !== state.playlists.map((p) => p.id + p.name).join()) { state.playlists = fresh; refreshSidebar(); }
      } catch { /* kenar çubuğu eski haliyle kalır */ }
    }
    for (const box of [...liveBoxes]) { if (box.isConnected) box.refresh(); else liveBoxes.delete(box); }
  } finally { refreshing = false; }
}

// Pencere açık ve öndeyken 8 sn'de bir (çalma listeleri listesi her 4. turda); arka plandayken hiç harcama yok.
let tick = 0;
setInterval(() => { if (document.hasFocus() && !document.hidden) refreshLive({ lists: ++tick % 4 === 0 }); }, 8000);
let blurredAt = 0;
window.addEventListener("blur", () => { blurredAt = Date.now(); });
window.addEventListener("focus", () => { if (blurredAt && Date.now() - blurredAt > 5000) refreshLive(); });
document.addEventListener("keydown", (e) => {
  // F5 / Ctrl+R sayfayı baştan yüklemesin (giriş durumu sıfırlanırdı); yalnızca verileri tazelesin.
  if (e.key === "F5" || (e.ctrlKey && (e.key === "r" || e.key === "R"))) { e.preventDefault(); refreshLive(); }
});

// Spotify oturumu geri aldıysa ya da süresi dolduysa her istek aynı hatayı vermesin: giriş ekranına dön.
window.addEventListener("rustify:session-expired", () => {
  if (!appShown) return;
  appShown = false; // aynı anda gelen diğer hata bildirimleri ikinci kez çıkış yaptırmasın
  signOut();
  toast(t("Oturum süresi doldu. Yeniden giriş yap."));
});

async function boot() {
  if (!inTauri) { document.getElementById("root").replaceChildren(h("p", { class: "empty", style: "padding:32px" }, t("Rustify'ı masaüstü uygulaması olarak aç."))); return; }
  let status;
  try { status = await backend.authStatus(); } catch { status = { hasClientId: false, loggedIn: false }; }
  if (status.loggedIn) return showApp(status);
  document.getElementById("root").replaceChildren(LoginScreen(status, showApp));
}

applyTheme();
applyLanguage();
applyGlow();
mountPlayerUI({ onArtist: openArtist });
boot();
