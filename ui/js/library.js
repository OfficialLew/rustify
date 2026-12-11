// "Kitaplığımda" durumu (şarkı ve albüm kalpleri): kimlik -> kayıtlı mı.
// Kalp düğmeleri ekranda nerede olursa olsun buradan beslenir; bir öğenin durumu değişince hepsi birlikte
// güncellenir (liste yeniden çizilmez). Durumu bilinmeyen öğeler tek seferde, toplu sorulur.
import * as backend from "./backend.js";
import { h, IconButton } from "./components.js";
import { t } from "./i18n.js";

const saved = new Map(); // id -> true/false
const asked = new Set(); // sorgusu gönderilmiş ya da yolda olan kimlikler
let queue = [];
let timer = null;

/** item: { id, uri }. Yalnızca Spotify şarkıları ve albümleri kaydedilebilir (yerel dosya olamaz). */
const savable = (item) => !!item?.id && typeof item.uri === "string" && /^spotify:(track|album):/.test(item.uri);
export const isSaved = (id) => saved.get(id) === true;

/** Ekrandaki tüm kalp düğmelerini güncel duruma getirir. */
function paint(ids) {
  const sel = ids ? ids.map((i) => `[data-like="${CSS.escape(i)}"]`).join(",") : "[data-like]";
  for (const el of document.querySelectorAll(sel)) setState(el, isSaved(el.dataset.like));
}

function setState(el, on) {
  el.classList.toggle("liked", on);
  el.setAttribute("aria-pressed", String(on));
  const label = on ? t("Beğenmekten vazgeç") : t("Beğen");
  el.title = label; el.setAttribute("aria-label", label);
}

/** Beğenilen Şarkılar listesinden gelen öğeler kesin olarak kayıtlıdır: ek sorgu gerekmez. */
export function markSaved(items) {
  const ids = [];
  for (const it of items) if (savable(it)) { saved.set(it.id, true); asked.add(it.id); ids.push(it.id); }
  if (ids.length) paint(ids);
}

/** Durumu bilinmeyen öğeyi sıraya alır; kısa bir bekleyişten sonra hepsi birlikte sorulur. */
function want(item) {
  if (!savable(item) || asked.has(item.id)) return;
  asked.add(item.id);
  queue.push(item);
  timer ??= setTimeout(flush, 40);
}

async function flush() {
  timer = null;
  const batch = queue; queue = [];
  if (!batch.length) return;
  try {
    const res = await backend.libraryContains(batch.map((it) => it.uri));
    batch.forEach((it, i) => { if (!saved.has(it.id)) saved.set(it.id, !!res[i]); });
    paint(batch.map((it) => it.id));
  } catch {
    batch.forEach((it) => asked.delete(it.id)); // bir sonraki gösterimde tekrar denenir
  }
}

/** Kaydet / vazgeç. Ekran hemen değişir; Spotify reddederse geri alınır ve hata fırlatılır. */
export async function toggle(item) {
  const was = isSaved(item.id);
  saved.set(item.id, !was); asked.add(item.id); paint([item.id]);
  try { await backend.librarySet([item.uri], !was); }
  catch (e) { saved.set(item.id, was); paint([item.id]); throw e; }
  document.dispatchEvent(new CustomEvent("rustify:saved-changed", { detail: { id: item.id, saved: !was } }));
  return !was;
}

/** Kalp düğmesi. Öğe kaydedilemiyorsa (yerel dosya) hiçbir şey çizilmez. */
export function LikeButton(item, { size = "sm", onError } = {}) {
  if (!savable(item)) return h("span");
  const b = IconButton("heart", t("Beğen"), { size, onClick: (e) => {
    e.stopPropagation();
    toggle(item).then((on) => { if (on) { b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop"); } }).catch((err) => onError?.(err));
  } });
  b.classList.add("like");
  b.dataset.like = item.id;
  setState(b, isSaved(item.id));
  want(item);
  return b;
}

/** Oturum kapanınca bellekteki durum silinir. */
export function reset() { saved.clear(); asked.clear(); queue = []; clearTimeout(timer); timer = null; }
