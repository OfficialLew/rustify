// Ortak bileşen kütüphanesi. Her ekran yalnızca bunları kullanır.
import { t } from "./i18n.js";

export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "style") node.style.cssText = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const Icon = (name, size = "") =>
  h("i", { class: `icon ${size}`, style: `--src:url("../icons/${name}.svg")`, "aria-hidden": "true" });

export const Button = (label, { primary = false, icon, onClick } = {}) =>
  h("button", { class: `btn${primary ? " primary" : ""}`, onClick }, icon && Icon(icon, "sm"), label);

export const IconButton = (icon, label, { size = "", on = false, onClick } = {}) =>
  h("button", { class: `ibtn ${size}${on ? " on" : ""}`, "aria-label": label, title: label, onClick }, Icon(icon, size.includes("xl") ? "lg" : ""));

export const GlassPanel = (props = {}, ...children) =>
  h("div", { ...props, class: `glass ${props.class ?? ""}` }, ...children);

export function SearchField({ placeholder = t("Ara"), onInput } = {}) {
  const input = h("input", { type: "text", placeholder, spellcheck: "false", "aria-label": placeholder });
  if (onInput) input.addEventListener("input", () => onInput(input.value));
  return h("label", { class: "search" }, Icon("search", "sm"), input);
}

// Kapak: görünür olunca yüklenir (lazy), sabit boyutlu.
const coverObserver = "IntersectionObserver" in window
  ? new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target._load?.(); coverObserver.unobserve(e.target); }
    }, { rootMargin: "200px" })
  : null;

const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();

// Spotify albüm kapağı adresleri boyutu adın başındaki kodda taşır (640 px: b273, 300 px: 1e02, 64 px: 4851).
// Liste satırı gibi küçük yuvalara 64 px'lik sürüm yeter: ~4 KB iner ve çözülmüş hali 20 kat daha az bellek tutar.
// Desen tanınmazsa ya da küçük sürüm yoksa özgün adres kullanılır.
export function smallCover(url) {
  const m = /^(https:\/\/i\.scdn\.co\/image\/ab67616d0000)(?:b273|1e02)([0-9a-f]+)$/.exec(url ?? "");
  return m ? `${m[1]}4851${m[2]}` : url;
}

// Kapak yoksa ya da yüklenemezse: yuvarlak kapaklarda (sanatçı) baş harfler, diğerlerinde nota simgesi.
// small: küçük yuva (liste satırı); 64 px'lik sürümü yükler.
export function Cover(src, { round = false, alt = "", small = false } = {}) {
  const img = h("img", { alt, decoding: "async", draggable: "false" });
  const box = h("div", { class: `cover${round ? " round" : ""}` }, img);
  const fallback = () => {
    img.remove();
    box.classList.add("empty-cover");
    box.append(round && alt ? h("span", { class: "initials" }, initials(alt)) : Icon("music", "lg"));
  };
  box._load = () => {
    const url = small ? smallCover(src) : src;
    img.onload = () => img.classList.add("loaded");
    img.onerror = () => { if (url !== src) { img.onerror = fallback; img.src = src; } else fallback(); };
    img.src = url;
  };
  if (!src) { fallback(); return box; }
  coverObserver ? coverObserver.observe(box) : box._load();
  return box;
}

export const LikedCover = () => h("div", { class: "cover liked-cover", "aria-hidden": "true" }, Icon("heart", "lg"));

// cover: görsel adresi ya da hazır bir kapak öğesi (ör. LikedCover)
export const coverOf = (cover, alt, round = false) => (cover instanceof Node ? cover : Cover(cover, { alt, round }));

export const AlbumCard = ({ title, subtitle, cover, round = false, onClick }) =>
  h("button", { class: `card${round ? " round" : ""}`, onClick },
    coverOf(cover, title, round),
    h("div", {}, h("div", { class: "title" }, title), h("div", { class: "sub" }, subtitle)));

let toastTimer;
export function toast(message) {
  document.querySelector(".toast")?.remove();
  const el = GlassPanel({ class: "toast raised", role: "status" }, message);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3200);
}

export const fmtTime = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

// track.artists: [{ id, name }]. onArtist(artist) verilirse isimler tıklanabilir olur.
export const TrackRow = (track, index, { playing = false, onClick, onArtist, onQueue } = {}) =>
  h("div", { class: `row${playing ? " playing" : ""}`, "data-id": track.id, role: "button", tabindex: "0", onClick,
      onKeydown: (e) => { if (e.key === "Enter") onClick?.(e); } },
    h("div", { class: "idx" }, index),
    Cover(track.cover, { alt: "", small: true }),
    h("div", { class: "name" }, track.title),
    h("div", { class: "artist" }, ...track.artists.flatMap((a, i) => [
      i ? ", " : null,
      onArtist && a.id
        ? h("span", { class: "artist-link", onClick: (e) => { e.stopPropagation(); onArtist(a); } }, a.name)
        : a.name,
    ])),
    onQueue
      ? h("button", { class: "ibtn sm q", title: t("Sıraya ekle"), "aria-label": t("Sıraya ekle"), onClick: (e) => { e.stopPropagation(); onQueue(); } }, Icon("list-plus", "sm"))
      : h("span"),
    h("div", { class: "dur" }, fmtTime(track.durationMs)));

// Açma/kapama anahtarı. onChange(yeniDeğer)
export function Toggle({ on = false, label, onChange } = {}) {
  const el = h("button", { class: `toggle${on ? " on" : ""}`, role: "switch", "aria-checked": String(on), "aria-label": label }, h("span", { class: "knob" }));
  el.addEventListener("click", () => {
    on = !on;
    el.classList.toggle("on", on);
    el.setAttribute("aria-checked", String(on));
    onChange?.(on);
  });
  return el;
}

// Birkaç seçenekten biri. options: [{ value, label }]
export function Segmented({ options, value, label = "", onChange } = {}) {
  const wrap = h("div", { class: "segmented", role: "radiogroup", "aria-label": label });
  const buttons = options.map((o) => {
    const b = h("button", { class: `seg${o.value === value ? " on" : ""}`, role: "radio", "aria-checked": String(o.value === value) }, o.label);
    b.addEventListener("click", () => {
      buttons.forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", String(x === b)); });
      onChange?.(o.value);
    });
    return b;
  });
  wrap.append(...buttons);
  return wrap;
}

export const Chip = (text) => h("span", { class: "chip" }, text);

export function NavItem(icon, label, { active = false, onClick } = {}) {
  return h("button", { class: `nav${active ? " active" : ""}`, onClick }, Icon(icon), h("span", {}, label));
}

// Slider: 0..1 arası değer. Sürükleme, tıklama, klavye (ok/Home/End) ve isteğe bağlı fare tekerleği destekler.
//  smooth: ilerleme çubuğu gibi yavaş akan değerler için kareler arası doğrusal geçiş
//  ease:   ses gibi tekerlek/klavye/sessize alma ile değişen değerler için kısa yumuşak geçiş (sürüklerken anında)
//  tip:    sürüklerken değeri (yüzde) küçük bir baloncukta gösterir
//  wheel:  tekerlek çentiği başına değişim miktarı (0 = tekerlek kapalı)
export function Slider({ value = 0, label = "", onInput, onChange, smooth = false, ease = false, tip = false, wheel = 0 } = {}) {
  const fill = h("div", { class: "fill" });
  const thumb = h("div", { class: "thumb" });
  const rail = h("div", { class: "rail" }, fill, thumb);
  const cls = `slider${smooth ? " smooth" : ""}${ease ? " ease" : ""}${tip ? " tip" : ""}`;
  const el = h("div", { class: cls, role: "slider", tabindex: "0", "aria-label": label, "aria-valuemin": "0", "aria-valuemax": "100" }, rail);
  let v = value;
  const set = (x, emit = true) => {
    v = Math.min(1, Math.max(0, x));
    el.style.setProperty("--v", v);
    const pct = Math.round(v * 100);
    el.setAttribute("aria-valuenow", String(pct));
    if (tip) el.dataset.val = String(pct);
    if (emit) onInput?.(v);
  };
  const fromEvent = (e) => { const r = rail.getBoundingClientRect(); return (e.clientX - r.left) / r.width; };
  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId); el.classList.add("drag"); set(fromEvent(e));
  });
  el.addEventListener("pointermove", (e) => { if (el.classList.contains("drag")) set(fromEvent(e)); });
  const end = () => { if (el.classList.contains("drag")) { el.classList.remove("drag"); onChange?.(v); } };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("keydown", (e) => {
    if (e.key === "Home" || e.key === "End") { e.preventDefault(); set(e.key === "Home" ? 0 : 1); onChange?.(v); return; }
    const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? 0.05 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -0.05 : 0;
    if (d) { e.preventDefault(); set(v + d); onChange?.(v); }
  });
  if (wheel) {
    el.addEventListener("wheel", (e) => { e.preventDefault(); set(v + (e.deltaY < 0 ? wheel : -wheel)); onChange?.(v); }, { passive: false });
  }
  set(value, false);
  el.setValue = (x) => {
    if (el.classList.contains("drag")) return;
    if (smooth && Math.abs(x - v) > 0.04) { // parça değişti / atlandı: geçişsiz zıpla (geriye doğru kayma görünmesin)
      el.classList.add("snap");
      set(x, false);
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove("snap")));
    } else set(x, false);
  };
  return el;
}
