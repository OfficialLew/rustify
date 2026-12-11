// Kullanıcı tercihleri: yalnızca bu cihazda (localStorage), hiçbir yere gönderilmez.
const KEY = "rustify.prefs";
const defaults = { theme: "dark", ambient: true, playlistsOpen: true, notify: false, volume: 0.85, lang: null, glow: "normal", autoUpdate: true };

function load() {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; }
  catch { return { ...defaults }; }
}

const data = load();
const listeners = new Set();

export const prefs = {
  get: (key) => data[key],
  set(key, value) {
    data[key] = value;
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* depolama kapalıysa bu oturumluk geçerli */ }
    listeners.forEach((fn) => fn(key, value));
  },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

// "system" seçiliyse Windows'un açık/koyu tercihini izler.
const media = window.matchMedia?.("(prefers-color-scheme: light)");

export function resolvedTheme() {
  const t = data.theme;
  if (t === "system") return media?.matches ? "light" : "dark";
  return t === "light" ? "light" : "dark";
}

export function applyTheme() {
  document.documentElement.dataset.theme = resolvedTheme();
}

media?.addEventListener?.("change", () => { if (data.theme === "system") applyTheme(); });
