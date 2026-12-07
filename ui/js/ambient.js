// Kapaktan baskın renkleri çıkarır ve arka plan değişkenlerine yazar.

function quantize(data) {
  // 4 bitlik kovalara ayır; doygun ve ne çok koyu ne çok açık renkleri öne çıkar.
  const buckets = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 200) continue;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = mx === 0 ? 0 : (mx - mn) / mx;
    const light = (mx + mn) / 510;
    if (light > 0.97) continue; // saf beyaz arka plan renk sayılmaz; koyu renkler sayılır (siyah kapak siyah kalsın)
    const key = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
    const w = 0.6 + sat * 0.8; // alan baskın; canlı renkler hafif öne çıkar
    const e = buckets.get(key) ?? { r: 0, g: 0, b: 0, w: 0 };
    e.r += r * w; e.g += g * w; e.b += b * w; e.w += w;
    buckets.set(key, e);
  }
  return [...buckets.values()]
    .map((e) => ({ rgb: [e.r / e.w, e.g / e.w, e.b / e.w].map(Math.round), w: e.w }))
    .sort((a, b) => b.w - a.w);
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function paletteFromImage(img) {
  const c = document.createElement("canvas");
  c.width = c.height = 24;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, 24, 24);
  const list = quantize(ctx.getImageData(0, 0, 24, 24).data);
  if (!list.length) return null;
  const a = list[0].rgb;
  const b = (list.find((x) => dist(x.rgb, a) > 90) ?? list[Math.min(1, list.length - 1)]).rgb;
  return [a, b];
}

/* Renk geçişi: CSS değişkenleri gradyan içinde kendiliğinden geçiş yapmaz; bu yüzden değerler kare kare ara değerlerle yazılır.
   Şarkı değişince "Şu an çalan" ekranı, ana arka plan ve üst bölümler birlikte yumuşakça renk değiştirir. */
const DEFAULT = [[120, 130, 160], [80, 90, 120]]; // tokens.css ile aynı
const DURATION = 1300;
let current = null;
let frame = 0;

const readCurrent = () => {
  const cs = getComputedStyle(document.documentElement);
  const parse = (name) => cs.getPropertyValue(name).trim().split(/\s+/).map(Number);
  return [parse("--ambient-a"), parse("--ambient-b")];
};
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);
const write = (pair) => {
  const root = document.documentElement.style;
  root.setProperty("--ambient-a", pair[0].map(Math.round).join(" "));
  root.setProperty("--ambient-b", pair[1].map(Math.round).join(" "));
};

function tweenTo(target, done) {
  cancelAnimationFrame(frame);
  const from = current ?? readCurrent();
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { current = target; write(target); done?.(); return; }
  const t0 = performance.now();
  const step = (now) => {
    const k = ease(Math.min(1, (now - t0) / DURATION));
    current = from.map((c, i) => c.map((v, j) => v + (target[i][j] - v) * k));
    write(current);
    if (k < 1) frame = requestAnimationFrame(step); else done?.();
  };
  frame = requestAnimationFrame(step);
}

/** Varsayılan (tokens.css) renklere yumuşakça dön. */
export function resetAmbient() {
  tweenTo(DEFAULT, () => {
    const root = document.documentElement.style;
    root.removeProperty("--ambient-a");
    root.removeProperty("--ambient-b");
    current = null;
  });
}

/** Rengi arka plan için canlandırır: soluk kapaklarda bile geçiş belirgin olsun (doygunluk ve parlaklık aralığa çekilir). */
function boost([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let hue = 0, s = 0, l = (mx + mn) / 2;
  const d = mx - mn;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hue *= 60; if (hue < 0) hue += 360;
  }
  // Renk özü korunur: gri/siyah kapaklar gri/siyah kalır, renkli kapaklar biraz daha doygun olur.
  if (s > 0.18) s = Math.min(0.9, s * 1.2 + 0.05);
  l = Math.min(0.58, Math.max(l, 0.14));
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((hue / 60) % 2) - 1)), m = l - c / 2;
  const [r1, g1, b1] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return [r1, g1, b1].map((v) => Math.round((v + m) * 255));
}

export const vivid = (palette) => palette.map(boost);

export function applyAmbient(palette) {
  if (!palette) return;
  tweenTo(vivid(palette));
}
