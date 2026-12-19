// Renders marketing/video/index.html to an MP4 without extra tools:
// headless Edge draws each frame (the page exposes window.seek(t)), Edge's own
// WebCodecs H.264 encoder compresses it, and this script writes the MP4 box by box.
//
// node marketing/video/render.mjs [--lang en|tr] [--fps 60] [--from 0] [--to <end>] [--out file.mp4] [--page index.html]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";
import { serve } from "./serve.mjs";
import { buildMp4, readMp4, readMp4Video } from "./mp4.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const lang = args.lang || "en";
const fps = Number(args.fps || 60);
const W = 1920, H = 1080;
const out = resolve(args.out || join(here, "..", "out", `rustify-${lang}.mp4`));
const port = 9333 + Math.floor(Math.random() * 400);
// the page is served over local HTTP so it can embed the real app UI (see serve.mjs); --page loads a file instead
const { port: httpPort } = await serve(0);
const url = args.page
  ? pathToFileURL(resolve(args.page)).href + `?lang=${lang}&render=1`
  : `http://127.0.0.1:${httpPort}/marketing/video/index.html?lang=${lang}&render=1`;

const edgeCandidates = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];
const edge = edgeCandidates.find(existsSync);
if (!edge) throw new Error("Microsoft Edge not found");

const profile = join(os.tmpdir(), `rustify-video-${port}`);
const browser = spawn(edge, [
  "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  `--window-size=${W},${H}`, "--hide-scrollbars", "--force-device-scale-factor=1", "--mute-audio",
  "--no-first-run", "--disable-extensions", "--allow-file-access-from-files", "--enable-unsafe-swiftshader", url,
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pageSocket() {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page" && (t.url.startsWith("file:") || t.url.includes(`127.0.0.1:${httpPort}`)));
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(150);
  }
  throw new Error("Edge did not start");
}

const ws = new WebSocket(await pageSocket());
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let nextId = 1;
const waiting = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && waiting.has(msg.id)) {
    const { res, rej } = waiting.get(msg.id);
    waiting.delete(msg.id);
    msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
  }
};
const send = (method, params = {}) => new Promise((res, rej) => { const id = nextId++; waiting.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
async function js(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}

await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });

// ---- sound (soundtrack.js renders it in the page; AAC from Edge's own encoder) ----
async function soundtrack() {
  const a = await js("window.soundtrackAac()");
  const samples = a.chunks.map((c) => Buffer.from(c, "base64"));
  const total = Math.round((await js("window.DURATION")) * a.rate);
  // the encoder puts priming samples before the sound; the edit list in the MP4 skips them
  const delay = Math.max(0, samples.length * 1024 - Math.ceil(total / 1024) * 1024);
  return { rate: a.rate, channels: a.channels, asc: Buffer.from(a.asc, "base64"), samples, delay, firstTs: a.firstTs };
}
const quit = async (code = 0) => { ws.close(); browser.kill(); await sleep(400); try { rmSync(profile, { recursive: true, force: true }); } catch {} process.exit(code); };
// --web in.mp4 --out out.mp4 [--width 1280] [--bitrate 3500000]: a lighter copy for the website
// (Edge decodes the picture and encodes it again smaller; the sound is copied as it is)
if (args.web) {
  if (!args.out) throw new Error("--web needs --out");
  for (let i = 0; i < 200 && !(await js("!!window.seek && typeof VideoEncoder === 'function'")); i++) await sleep(100);
  const src = readMp4(resolve(args.web));
  const v = src.video, w = Number(args.width || 1280), h = Math.round((w * v.height) / v.width / 2) * 2, br = Number(args.bitrate || 3_500_000);
  const codec = "avc1." + [...v.avcC.subarray(1, 4)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const ok = await js(`(async () => {
    const W = ${w}, H = ${h}, fps = ${v.fps};
    const cv = new OffscreenCanvas(W, H), cx = cv.getContext("2d", { willReadFrequently: true });
    cx.imageSmoothingQuality = "high";
    const yuv = new Uint8Array(W * H * 3 / 2), W2 = W / 2, uOff = W * H, vOff = W * H + W2 * (H / 2);
    window.__out = []; window.__desc = null; window.__err = null; let n = 0;
    const enc = new VideoEncoder({ output: (c, m) => { if (m?.decoderConfig?.description && !window.__desc) window.__desc = new Uint8Array(m.decoderConfig.description); const b = new Uint8Array(c.byteLength); c.copyTo(b); window.__out.push({ key: c.type === "key", data: b }); }, error: (e) => (window.__err = String(e)) });
    const ecfg = { codec: "avc1.64002A", width: W, height: H, bitrate: ${br}, framerate: fps, avc: { format: "avc" }, latencyMode: "quality" };
    if (!(await VideoEncoder.isConfigSupported(ecfg)).supported) return "encoder";
    enc.configure(ecfg);
    window.__dec = new VideoDecoder({ output: (f) => {
      cx.drawImage(f, 0, 0, W, H); f.close();
      const px = cx.getImageData(0, 0, W, H).data;
      for (let i = 0, j = 0; i < W * H; i++, j += 4) yuv[i] = 16 + ((47 * px[j] + 157 * px[j + 1] + 16 * px[j + 2] + 128) >> 8);
      for (let y = 0; y < H / 2; y++) for (let x = 0; x < W2; x++) {
        const p = (2 * y * W + 2 * x) * 4, q = p + W * 4;
        const r = (px[p] + px[p + 4] + px[q] + px[q + 4]) / 4, g = (px[p + 1] + px[p + 5] + px[q + 1] + px[q + 5]) / 4, b = (px[p + 2] + px[p + 6] + px[q + 2] + px[q + 6]) / 4;
        yuv[uOff + y * W2 + x] = Math.round(128 + (-0.1146 * r - 0.3854 * g + 0.5 * b) * 224 / 255);
        yuv[vOff + y * W2 + x] = Math.round(128 + (0.5 * r - 0.4542 * g - 0.0458 * b) * 224 / 255);
      }
      const fr = new VideoFrame(yuv, { format: "I420", codedWidth: W, codedHeight: H, timestamp: Math.round(n * 1e6 / fps), duration: Math.round(1e6 / fps), colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } });
      enc.encode(fr, { keyFrame: n % (fps * 2) === 0 }); fr.close(); n++;
    }, error: (e) => (window.__err = String(e)) });
    const d = atob(${JSON.stringify(v.avcC.toString("base64"))}); const desc = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) desc[i] = d.charCodeAt(i);
    window.__dec.configure({ codec: ${JSON.stringify(codec)}, description: desc, hardwareAcceleration: "prefer-software" });
    window.__feed = async (list, start) => { list.forEach(([key, b64], i) => { const s = atob(b64), u = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) u[k] = s.charCodeAt(k);
      window.__dec.decode(new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp: Math.round((start + i) * 1e6 / fps), data: u })); });
      while (window.__dec.decodeQueueSize > 4 || enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5)); if (window.__err) throw new Error(window.__err); };
    window.__finish = async () => { await window.__dec.flush(); await enc.flush(); };
    const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    window.__take = () => window.__out.splice(0).map((c) => [c.key, b64(c.data)]);
    window.__descB64 = () => b64(window.__desc);
    return "ok";
  })()`);
  if (ok !== "ok") throw new Error("web copy: " + ok);
  const samples = [], t0 = Date.now();
  const take = async () => { for (const [key, b] of await js("window.__take()")) samples.push({ key, data: Buffer.from(b, "base64") }); };
  for (let i = 0; i < v.samples.length; i += 30) {
    await js(`window.__feed(${JSON.stringify(v.samples.slice(i, i + 30).map((s) => [s.key, s.data.toString("base64")]))}, ${i})`);
    await take();
    process.stdout.write(`\rweb copy: ${i}/${v.samples.length} frames, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await js("window.__finish()"); await take();
  const avcC = Buffer.from(await js("window.__descB64()"), "base64");
  const file = buildMp4({ video: { width: w, height: h, fps: v.fps, avcC, samples }, audio: src.audio });
  writeFileSync(out, file);
  console.log(`\n${out}: ${samples.length} frames ${w}x${h}, ${(file.length / 1048576).toFixed(1)} MB${src.audio ? ", with sound" : ""}`);
  await quit();
}

if (args["audio-for"] || args.wav || "levels" in args) {
  for (let i = 0; i < 200 && !(await js("!!window.soundtrackAac")); i++) await sleep(100);
  if ("levels" in args) console.log(JSON.stringify(await js("window.soundtrackLevels()")));
  if (args.wav) { writeFileSync(resolve(args.wav), Buffer.from(await js("window.soundtrackWav()"), "base64")); console.log(resolve(args.wav)); }
  // --audio-for file.mp4: put the soundtrack on a video made earlier (written to --out, or over the file)
  if (args["audio-for"]) {
    const video = readMp4Video(resolve(args["audio-for"]));
    const audio = await soundtrack();
    const target = args.out ? out : resolve(args["audio-for"]);
    writeFileSync(target, buildMp4({ video, audio }));
    console.log(`${target}: sound added (${audio.samples.length} AAC frames, priming ${audio.delay}, first ts ${audio.firstTs})`);
  }
  await quit();
}

let ok = false;
for (let i = 0; i < 400 && !(ok = await js("!!window.seek && document.fonts.status === 'loaded' && (window.ready ? window.ready() : true)")); i++) await sleep(100);
if (!ok) throw new Error("page did not get ready");
const duration = await js("window.DURATION");
const from = Number(args.from || 0), to = Math.min(Number(args.to || duration), duration);

// one frame: first the mouse/keyboard input the page asks for (real input, so hover works), then draw
async function step(t) {
  const evs = await js(`window.inputFor ? window.inputFor(${t}) : []`);
  for (const e of evs) {
    if (e.type === "text") await send("Input.insertText", { text: e.text });
    else await send("Input.dispatchMouseEvent", { button: "none", ...e });
  }
  await js(`window.seek(${t})`);
}
// the app in the page only moves forward, so every frame before the start is still played (not captured)
for (let i = 0; i < Math.round(from * fps); i++) await step(i / fps);

// --stills "1,4.5,10": save those frames as JPEGs next to the output instead of making a video
if (args.stills) {
  mkdirSync(dirname(out), { recursive: true });
  const want = args.stills.split(",").map(Number).sort((a, b) => a - b);
  for (let i = Math.round(from * fps); want.length; i++) {
    const t = i / fps;
    await step(t);
    if (Math.round(want[0] * fps) > i) continue;
    want.shift();
    const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
    const p = join(dirname(out), `still-${lang}-${String(t).replace(".", "_")}.jpg`);
    writeFileSync(p, Buffer.from(shot.data, "base64"));
    console.log(p);
  }
  ws.close(); browser.kill(); await sleep(400);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(0);
}

// encoder lives in the same page; frames arrive as JPEG and leave as H.264 chunks
const support = await js(`(async () => {
  const cfg = { codec: "avc1.640033", width: ${W}, height: ${H}, bitrate: 16_000_000, framerate: ${fps}, avc: { format: "avc" }, latencyMode: "quality" };
  const s = await VideoEncoder.isConfigSupported(cfg);
  if (!s.supported) return "unsupported";
  window.__chunks = []; window.__desc = null; window.__err = null;
  window.__encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description && !window.__desc) window.__desc = new Uint8Array(meta.decoderConfig.description);
      const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b);
      window.__chunks.push({ key: chunk.type === "key", ts: chunk.timestamp, data: b });
    },
    error: (e) => { window.__err = String(e); },
  });
  window.__encoder.configure(cfg);
  const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  window.__drain = () => { const c = window.__chunks.splice(0); return c.map((x) => ({ key: x.key, ts: x.ts, b64: b64(x.data) })); };
  window.__descB64 = () => window.__desc ? b64(window.__desc) : null;
  // RGB -> limited-range BT.709 I420 done here, so players show the same colours as the page
  const cv = new OffscreenCanvas(${W}, ${H}); const cx = cv.getContext("2d", { willReadFrequently: true });
  const yuv = new Uint8Array(${W * H * 3 / 2});
  window.__encode = async (jpegB64, i) => {
    const bin = atob(jpegB64); const u8 = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
    const bmp = await createImageBitmap(new Blob([u8], { type: "image/jpeg" }));
    cx.drawImage(bmp, 0, 0); bmp.close();
    const px = cx.getImageData(0, 0, ${W}, ${H}).data;
    const W2 = ${W / 2}, uOff = ${W * H}, vOff = ${W * H + (W / 2) * (H / 2)};
    for (let y = 0; y < ${H}; y++) for (let x = 0; x < ${W}; x++) {
      const p = (y * ${W} + x) * 4;
      yuv[y * ${W} + x] = 16 + ((47 * px[p] + 157 * px[p + 1] + 16 * px[p + 2] + 128) >> 8); // 709 weights already scaled by 219/255
    }
    for (let y = 0; y < ${H / 2}; y++) for (let x = 0; x < W2; x++) {
      const p = (2 * y * ${W} + 2 * x) * 4, q = p + ${W * 4};
      const r = (px[p] + px[p + 4] + px[q] + px[q + 4]) / 4, g = (px[p + 1] + px[p + 5] + px[q + 1] + px[q + 5]) / 4, b = (px[p + 2] + px[p + 6] + px[q + 2] + px[q + 6]) / 4;
      yuv[uOff + y * W2 + x] = Math.round(128 + (-0.1146 * r - 0.3854 * g + 0.5 * b) * 224 / 255);
      yuv[vOff + y * W2 + x] = Math.round(128 + (0.5 * r - 0.4542 * g - 0.0458 * b) * 224 / 255);
    }
    const frame = new VideoFrame(yuv, { format: "I420", codedWidth: ${W}, codedHeight: ${H}, timestamp: Math.round(i * 1e6 / ${fps}), duration: Math.round(1e6 / ${fps}),
      colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } });
    while (window.__encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5));
    window.__encoder.encode(frame, { keyFrame: i % ${fps * 2} === 0 });
    frame.close();
    if (window.__err) throw new Error(window.__err);
  };
  return "ok " + (s.config.hardwareAcceleration || "");
})()`);
if (!support.startsWith("ok")) throw new Error("H.264 encoding not supported: " + support);

const samples = [];
const take = (list) => { for (const c of list) samples.push({ key: c.key, data: Buffer.from(c.b64, "base64") }); };
const total = Math.round((to - from) * fps);
const t0 = Date.now();
for (let i = 0; i < total; i++) {
  await step(from + i / fps);
  const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 95, captureBeyondViewport: false, optimizeForSpeed: false });
  await js(`window.__encode(${JSON.stringify(shot.data)}, ${i})`);
  if (i % 30 === 29) take(await js("window.__drain()"));
  if (i % (fps * 2) === 0) process.stdout.write(`\r${lang}: ${i}/${total} frames, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
await js("window.__encoder.flush()");
take(await js("window.__drain()"));
const desc = Buffer.from(await js("window.__descB64()"), "base64");
// sound for the whole video (only when it starts at 0), then the MP4
const audio = from === 0 && !("no-audio" in args) ? await soundtrack() : null;
ws.close();
browser.kill();
await sleep(500);
try { rmSync(profile, { recursive: true, force: true }); } catch {}

const file = buildMp4({ video: { width: W, height: H, fps, avcC: desc, samples }, audio });
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, file);
console.log(`\n${out}: ${samples.length} frames, ${(samples.length / fps).toFixed(2)} s, ${audio ? "with sound, " : ""}${(file.length / 1048576).toFixed(1)} MB, encoder ${support}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(0);
