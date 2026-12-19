// Opens an MP4 in headless Edge, prints its size/duration and saves stills at the given times.
// node marketing/video/verify.mjs <file.mp4> <outDir> [t1 t2 ...]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, resolve, basename } from "node:path";
import { pathToFileURL } from "node:url";
import os from "node:os";

const [file, outDir, ...times] = process.argv.slice(2);
const port = 9800 + Math.floor(Math.random() * 100);
const edge = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
const profile = join(os.tmpdir(), `rustify-verify-${port}`);
const html = `<body style="margin:0;background:#000"><video id=v muted style="width:960px;height:540px;display:block" src="${pathToFileURL(resolve(file)).href}"></video></body>`;
const page = join(profile + "-page.html");
writeFileSync(page, html);
const b = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--window-size=960,540", "--allow-file-access-from-files", "--mute-audio",
  pathToFileURL(page).href], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl;
for (let i = 0; i < 100 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl; } catch {} if (!wsUrl) await sleep(150); }
const ws = new WebSocket(wsUrl);
await new Promise((r) => (ws.onopen = r));
let id = 1; const wait = new Map();
ws.onmessage = (m) => { const x = JSON.parse(m.data); if (wait.has(x.id)) { wait.get(x.id)(x.result); wait.delete(x.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = id++; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (e) => (await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result.value;
await send("Emulation.setDeviceMetricsOverride", { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
const info = await js(`new Promise((res) => { const v = document.getElementById("v"); const done = () => res({ w: v.videoWidth, h: v.videoHeight, d: v.duration, err: v.error && v.error.code });
  if (v.readyState >= 1 || v.error) done(); v.onloadedmetadata = done; v.onerror = done; setTimeout(done, 8000); })`);
console.log(JSON.stringify(info));
// plays 1.5 s (muted) and reports how much sound was decoded: 0 means the file has no working audio track
console.log("audio", JSON.stringify(await js(`new Promise((res) => { const v = document.getElementById("v"); v.currentTime = 10;
  v.play().then(() => setTimeout(() => { v.pause(); res({ decodedBytes: v.webkitAudioDecodedByteCount, at: +v.currentTime.toFixed(2) }); }, 1500)).catch((e) => res(String(e))); })`)));
// PROBE="x,y;x,y" prints decoded colours at those video pixels after the first seek
const probe = (process.env.PROBE || "").split(";").filter(Boolean);
if (outDir) mkdirSync(outDir, { recursive: true });
for (const t of times) {
  await js(`new Promise((res) => { const v = document.getElementById("v"); v.onseeked = () => requestAnimationFrame(() => requestAnimationFrame(res)); v.currentTime = ${t}; setTimeout(res, 4000); })`);
  if (probe.length) console.log(t, await js(`(() => { const v = document.getElementById("v"); const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
    const x = c.getContext("2d"); x.drawImage(v, 0, 0); return ${JSON.stringify(probe)}.map((s) => { const [a, b] = s.split(",").map(Number); const d = x.getImageData(a, b, 1, 1).data; return s + "=" + d[0] + "," + d[1] + "," + d[2]; }).join("  "); })()`));
  const s = await send("Page.captureScreenshot", { format: "jpeg", quality: 85 });
  const p = join(outDir, `${basename(file, ".mp4")}-${String(t).replace(".", "_")}.jpg`);
  writeFileSync(p, Buffer.from(s.data, "base64"));
  console.log(p);
}
ws.close(); b.kill(); await sleep(400);
try { rmSync(profile, { recursive: true, force: true }); rmSync(page, { force: true }); } catch {}
process.exit(0);
