// Çalma motoru istemcisi.
// Ses: Spotify Web Playback SDK (resmi, Premium). Kuyruk ve karıştır/tekrar Spotify tarafında yürür;
// bu modül arayüze kaynaktan bağımsız basit bir API sunar (ileride yerel dosya kaynağı aynı API'yi kullanabilir).
import { prefs } from "./prefs.js";
import { t, tError } from "./i18n.js";

const { invoke } = window.__TAURI__?.core ?? {};

const call = async (cmd, args) => {
  try { return await invoke(cmd, args); }
  catch (e) {
    const err = new Error(typeof e === "string" ? tError(e) : t("Beklenmeyen bir hata oluştu."));
    err.raw = String(e); // çevrilmemiş ileti: hatanın türü buradan anlaşılır
    throw err;
  }
};

export const player = {
  ready: false,
  playing: false,
  loading: false,
  positionMs: 0,
  shuffle: false,
  repeat: "off", // "off" | "all" | "one"
  volume: prefs.get("volume"), // kaydırıcı konumu 0..1 (bu bilgisayarda kalıcı; uzak cihazda cihazın sesi)
  muted: false,
  track: null,   // arayüz modeline çevrilmiş geçerli parça
  remote: null,  // Spotify Connect: çalma başka bir cihazdaysa o cihaz ({ id, name, kind }), bu bilgisayardaysa null
  free: false,   // hesap Premium değil: uygulama içinde çalınamaz, şarkılar resmi Spotify uygulamasında açılır
};

const subs = new Set();
/** kind: "track" (parça/oynat durumu değişti) | "position" (yalnızca ilerleme) | "volume" | "error" | "notice" (bilgi mesajı) */
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const emit = (kind, detail) => subs.forEach((fn) => fn(kind, detail));

export const current = () => player.track;
/** Bu uygulamanın Spotify Connect'teki cihaz kimliği (SDK hazır olana kadar null). */
export const localDeviceId = () => deviceId;

let sdk = null;
let deviceId = null;
let readyPromise = null;
let lastSync = { pos: 0, at: 0 };
let ticker = null;

// SDK parçasını uygulamanın ortak Track biçimine çevir
function toTrack(t) {
  if (!t) return null;
  const imgs = t.album?.images ?? [];
  const pick = imgs.find((i) => i.width >= 300) ?? imgs[imgs.length - 1] ?? imgs[0];
  return {
    id: t.id ?? t.uri,
    uri: t.uri,
    title: t.name,
    artists: (t.artists ?? []).map((a) => ({ id: a.uri?.split(":").pop() ?? null, name: a.name })),
    album: { id: t.album?.uri?.split(":").pop() ?? "", name: t.album?.name ?? "", cover: pick?.url ?? null },
    durationMs: t.duration_ms ?? 0,
    source: "spotify",
  };
}

function startTicker() {
  stopTicker();
  ticker = setInterval(() => {
    if (!player.playing || !player.track) return;
    player.positionMs = Math.min(player.track.durationMs, lastSync.pos + (performance.now() - lastSync.at));
    emit("position");
  }, 500);
}
function stopTicker() { clearInterval(ticker); ticker = null; }

// Spotify bir şarkı değişiminde birkaç kez durum bildirir. Arayüz yalnızca gerçekten bir şey
// değiştiğinde yeniden çizilsin diye imza karşılaştırılır; aksi halde sadece ilerleme güncellenir.
let lastSig = "";

function onState(s) {
  if (!s) {
    if (remote) return; // başka cihaza taşındık: durumu uzaktan yoklama belirler
    player.playing = false; lastSig = ""; emit("track"); return;
  }
  if (remote) { remote = null; player.remote = null; restoreLocalVolume(); } // çalma bu bilgisayara döndü
  const t = toTrack(s.track_window?.current_track);
  player.track = t;
  player.playing = !s.paused;
  player.loading = !!s.loading;
  player.shuffle = !!s.shuffle;
  player.repeat = ["off", "all", "one"][s.repeat_mode] ?? "off";
  player.positionMs = s.position;
  lastSync = { pos: s.position, at: performance.now() };
  if (player.playing) startTicker(); else stopTicker();
  const sig = [t?.uri, player.playing, player.loading, player.shuffle, player.repeat].join("|");
  if (sig !== lastSig) { lastSig = sig; emit("track"); } else emit("position");
}

/* ---------- Spotify Connect: başka cihazı uzaktan yönetme ---------- */
// Etkin cihaz bu bilgisayar değilse (telefon, hoparlör...) durum Web API'den yoklanır ve
// kumandalar o cihaza Web API ile gönderilir. Bu bilgisayar etkinken SDK olayları yeterlidir.
let remote = null;
let pollTimer = null;
let polling = false;
let volTimer = null;
// Pencere öndeyken 2 sn'de bir, arkadayken 8 sn'de bir. Spotify hata verirse (ör. çok sık istek) kısa süre yavaşlar.
const POLL_FAST = 2000, POLL_SLOW = 8000, POLL_BACKOFF = 15000;
let pollFailed = false;

const target = () => remote?.id ?? deviceId;

function applyRemote(s) {
  const entering = !remote || remote.id !== s.device.id;
  remote = s.device; player.remote = s.device;
  player.track = s.track; player.playing = s.playing && !!s.track; player.loading = false;
  player.shuffle = s.shuffle; player.repeat = s.repeat; player.positionMs = s.positionMs;
  if (entering && s.device.volume != null) { player.volume = s.device.volume / 100; player.muted = false; emit("volume"); }
  lastSync = { pos: s.positionMs, at: performance.now() };
  if (player.playing) startTicker(); else stopTicker();
  const sig = ["r", s.device.id, s.track?.uri, player.playing, s.shuffle, s.repeat].join("|");
  if (entering || sig !== lastSig) { lastSig = sig; emit("track"); } else emit("position");
}

async function pollRemote() {
  if (polling || !deviceId) return;
  polling = true;
  pollFailed = false;
  const gen = connectGen;
  try {
    const s = await call("playback_state");
    if (gen !== connectGen) return; // bu arada çıkış yapıldı
    if (s && s.device.id !== deviceId) { applyRemote(s); return; }
    if (remote) { // uzak cihaz kapandı ya da çalma bu bilgisayara geçti
      remote = null; player.remote = null; restoreLocalVolume();
      if (!s) { player.playing = false; stopTicker(); }
      lastSig = ""; emit("track");
    }
  } catch { pollFailed = true; /* geçici ağ/Spotify hatası: sonraki yoklamada tekrar denenir */ }
  finally { polling = false; }
}

/** Bu bilgisayar boştayken ya da çalma başka cihazdayken durumu birkaç saniyede bir günceller. */
let syncGen = 0, focusBound = false;
export function startRemoteSync() {
  if (pollTimer) return;
  const gen = ++syncGen; // reset() bunu artırır: eski döngü (çıkış/yeniden giriş sırasında) kendiliğinden durur
  const next = () => {
    const ms = pollFailed ? POLL_BACKOFF : document.hasFocus() && !document.hidden ? POLL_FAST : POLL_SLOW;
    pollTimer = setTimeout(async () => {
      recover(30000);
      if (remote || !player.playing) await pollRemote();
      if (gen === syncGen) next();
    }, ms);
  };
  // Pencereye dönülünce beklemeden yokla: telefondaki şarkı hemen görünsün.
  if (!focusBound) { focusBound = true; window.addEventListener("focus", () => { if (pollTimer && (remote || !player.playing)) pollRemote(); }); }
  next();
  pollRemote();
}

const soon = () => setTimeout(pollRemote, 1200);

async function remoteCmd(command, value = null) {
  try { await call("remote_control", { deviceId: remote.id, command, value }); soon(); }
  catch (e) { emit("error", e.message); pollRemote(); }
}

/** Çalmayı başka bir cihaza (ya da `null` = bu bilgisayara) taşır. */
export async function transferTo(device) {
  try {
    await connect();
    const local = !device || device.id === deviceId;
    await call("transfer_playback", { deviceId: local ? deviceId : device.id, play: true });
    if (local) { sdk?.activateElement?.(); }
    else { remote = device; player.remote = device; lastSig = ""; emit("track"); }
    setTimeout(pollRemote, 1000); setTimeout(pollRemote, 3000);
  } catch (e) { emit("error", e.message); }
}

const READY_TIMEOUT = 20000;       // tek denemede oynatıcının hazır olması için süre
const RETRY_DELAYS = [2000, 5000]; // başarısız denemeden sonra beklenenler: toplam 3 deneme
let connectGen = 0;                // reset() artırır: bekleyen denemeler kendiliğinden bırakılır
let lost = false, lastTry = 0;     // bağlantı kurulamadı: arka planda yeniden denenir
let staleToken = null;             // SDK'nın reddettiği anahtar: bir sonraki istekte yenisi alınır
let renewed = false;               // bu bağlanmada anahtar bir kez yenilendi

function loadSdk() {
  return new Promise((resolve, reject) => {
    if (window.Spotify) return resolve();
    const s = document.createElement("script");
    const fail = () => { clearTimeout(timer); s.remove(); reject(new Error(t("Spotify oynatıcı bileşeni yüklenemedi. İnternet bağlantını kontrol et."))); };
    const timer = setTimeout(fail, READY_TIMEOUT);
    window.onSpotifyWebPlaybackSDKReady = () => { clearTimeout(timer); resolve(); };
    s.src = "https://sdk.scdn.co/spotify-player.js";
    s.onerror = fail;
    document.head.append(s);
  });
}

// Spotify aynı sayfada açılan ikinci oynatıcıya "hazır" der ama onu cihaz olarak kaydetmez (çalma 404 alır).
// Bu yüzden her yeniden bağlanmada SDK tümüyle boşaltılıp baştan yüklenir.
let sdkUsed = false;
function unloadSdk() {
  try { sdk?.disconnect(); } catch { /* önceki oynatıcı zaten kapalı */ }
  sdk = null;
  document.querySelectorAll('iframe[src*="sdk.scdn.co"], script[src*="spotify-player"]').forEach((n) => n.remove());
  window.Spotify = undefined;
  sdkUsed = false;
}

/** Tek bir bağlanma denemesi. Hatanın `retry` alanı false ise yeniden denemenin anlamı yoktur. */
function attempt() {
  return new Promise((resolve, reject) => {
    player.ready = false;
    sdkUsed = true;
    let done = false, token = null;
    const own = new window.Spotify.Player({
      name: "Rustify",
      volume: localGain(),
      getOAuthToken: (cb) => {
        const rejected = staleToken;
        staleToken = null;
        call("web_token", { rejected }).then(
          (fresh) => { token = fresh; cb(fresh); },
          (e) => { if (done) emit("error", e.message); else fail(e.message, true); }, // anahtar yoksa süreyi bekleme
        );
      },
    });
    sdk = own;
    const finish = (err) => {
      if (done) { if (err && own === sdk) { readyPromise = null; lost = true; } return; } // hazır olduktan sonraki hata: yeniden bağlanılır
      done = true; clearTimeout(timer);
      if (!err) return resolve();
      try { own.disconnect(); } catch { /* yok say */ }
      reject(err);
    };
    const fail = (msg, retry) => finish(Object.assign(new Error(msg), { retry }));
    const timer = setTimeout(() => fail(t("Oynatıcı zamanında hazır olmadı. Tekrar dene."), true), READY_TIMEOUT);
    own.addListener("ready", ({ device_id }) => { if (own !== sdk) return; deviceId = device_id; player.ready = true; finish(); });
    own.addListener("not_ready", () => { if (own === sdk) player.ready = false; });
    own.addListener("initialization_error", ({ message }) => fail(t("Oynatıcı başlatılamadı: {msg}", { msg: message }), false));
    own.addListener("authentication_error", () => {
      const first = !renewed; // anahtar iptal edilmiş olabilir: bir kez yenisiyle dene
      renewed = true;
      staleToken = token;
      fail(t("Spotify oturumu ses için yetersiz. Çıkış yapıp yeniden giriş yap."), first);
    });
    own.addListener("account_error", () => {
      player.free = true;
      fail(t("Hesabın Premium değil. Rustify'da gezinebilirsin; şarkılar Spotify uygulamasında açılır."), false);
    });
    own.addListener("playback_error", ({ message }) => emit("error", t("Çalma hatası: {msg}", { msg: message })));
    own.addListener("player_state_changed", (s) => { if (own === sdk) onState(s); });
    own.connect().then(
      (ok) => { if (!ok) fail(t("Spotify oynatıcısına bağlanılamadı."), true); },
      () => fail(t("Spotify oynatıcısına bağlanılamadı."), true),
    );
  });
}

/** SDK'yı hazırlar ve bir cihaz kimliği alana kadar bekler; geçici takılmalarda kendiliğinden yeniden dener. */
export function connect(quiet = false) {
  if (readyPromise) return readyPromise;
  const gen = connectGen;
  lost = false; renewed = false; lastTry = Date.now();
  const abandoned = () => new Promise(() => {}); // çıkış yapıldı: ne hata göster ne de devam et
  readyPromise = (async () => {
    for (let i = 0; ; i++) {
      try {
        if (sdkUsed) unloadSdk();
        await loadSdk();
        if (gen !== connectGen) return abandoned();
        await attempt();
        return gen === connectGen ? undefined : abandoned();
      } catch (e) {
        if (gen !== connectGen) return abandoned();
        if (e.retry === false || i >= RETRY_DELAYS.length) { readyPromise = null; lost = e.retry !== false; throw e; }
        if (!quiet) emit("notice", t("Oynatıcıya bağlanılamadı, yeniden deneniyor…"));
        await new Promise((r) => setTimeout(r, RETRY_DELAYS[i]));
        if (gen !== connectGen) return abandoned();
      }
    }
  })();
  return readyPromise;
}

export async function autoConnect() { await connect(); }

/** Bağlantı daha önce kurulamadıysa (internet yoktu, Spotify yanıt vermedi) sessizce yeniden dener. */
function recover(minGap) {
  if (lost && !readyPromise && Date.now() - lastTry >= minGap) connect(true).catch(() => {});
}
window.addEventListener("online", () => recover(0));
window.addEventListener("focus", () => recover(10000));

/** Cihaz Spotify'da kaybolmuşsa (uyku sonrası, uzak cihaz kapandı) yeniden bağlanıp komutu bir kez daha dener. */
async function onDevice(run) {
  const used = readyPromise; // bu komutun güvendiği bağlantı
  try { return await run(target()); }
  catch (e) {
    if (!e.raw?.includes("Çalma cihazı bulunamadı")) throw e;
    if (remote) { remote = null; player.remote = null; restoreLocalVolume(); } // uzak cihaz gitti: bu bilgisayarda çal
    else if (readyPromise === used) readyPromise = null; // başka bir komut yeniden bağlanmaya başladıysa onu bekle
    await connect();
    return run(target());
  }
}

const MAX_URIS = 100; // Spotify tek istekte en fazla 100 parça kabul eder

/**
 * tracks: kuyruk, startIndex: başlanacak parça.
 * context: { uri } verilirse (albüm/çalma listesi) Spotify tüm bağlamı kendisi yönetir.
 */
export async function playQueue(tracks, startIndex, context = null) {
  if (player.free) return openInSpotify(tracks[startIndex]);
  try {
    if (!player.ready) emit("notice", t("Oynatıcıya bağlanılıyor…"));
    await connect();
    sdk.activateElement?.(); // tarayıcının otomatik çalma kısıtı için kullanıcı hareketiyle etkinleştir
    const picked = tracks[startIndex];
    const what = context?.uri
      ? { uris: [], contextUri: context.uri, offsetUri: picked.uri }
      : { uris: tracks.slice(startIndex, startIndex + MAX_URIS).map((t) => t.uri), contextUri: null, offsetUri: null };
    player.loading = true; lastSig = ""; emit("track"); // sıradaki durum aynı parça olsa da düğme güncellensin
    await onDevice((dev) => call("web_play", { deviceId: dev, ...what })); // çalma başka cihazdaysa orada başlatılır
    if (remote) soon();
  } catch (e) {
    player.loading = false; emit("track");
    if (player.free) return openInSpotify(tracks[startIndex]); // Premium olmadığı bu sırada anlaşıldı
    emit("error", e.message);
  }
}

/** Premium olmayan hesaplar için: parçayı resmi Spotify uygulamasında (yoksa tarayıcıda) açar. */
async function openInSpotify(track) {
  if (!track?.uri) return;
  try {
    await call("open_in_spotify", { uri: track.uri });
    emit("notice", t("“{title}” Spotify'da açıldı.", { title: track.title }));
  } catch (e) { emit("error", e.message); }
}

export async function togglePlay() {
  if (remote) {
    const cmd = player.playing ? "pause" : "play";
    player.playing = !player.playing;
    lastSync = { pos: player.positionMs, at: performance.now() };
    if (player.playing) startTicker(); else stopTicker();
    lastSig = ""; emit("track");
    return remoteCmd(cmd);
  }
  try { await sdk?.togglePlay(); } catch (e) { emit("error", e.message); }
}

export async function next() {
  if (remote) return remoteCmd("next");
  try { await sdk?.nextTrack(); } catch (e) { emit("error", e.message); }
}

export async function previous() {
  if (remote) return player.positionMs > 3000 ? seek(0) : remoteCmd("previous");
  try { if (player.positionMs > 3000) await sdk?.seek(0); else await sdk?.previousTrack(); }
  catch (e) { emit("error", e.message); }
}

export async function seek(ms) {
  player.positionMs = ms; lastSync = { pos: ms, at: performance.now() }; emit("position");
  if (remote) return remoteCmd("seek", Math.round(ms));
  try { await sdk?.seek(Math.round(ms)); } catch (e) { emit("error", e.message); }
}

/* ---------- Ses ---------- */
// Kulak sesi doğrusal değil logaritmik duyar; kaydırıcı konumu doğrudan ses düzeyi olsaydı
// çubuğun alt ucunda küçük bir hareket bile büyük sıçrama gibi gelirdi. Bu yüzden konumun karesi alınır.
const localGain = () => (player.muted ? 0 : player.volume * player.volume);

// SDK sesi yanıtlarken yeni istek yığılmasın diye en son değer kazanır (kaydırırken gecikme birikmez).
let volBusy = false;
let volNext = null;
async function applyLocalVolume() {
  volNext = localGain();
  if (volBusy) return;
  volBusy = true;
  while (volNext !== null) {
    const x = volNext; volNext = null;
    try { await sdk?.setVolume(x); } catch { /* ses ayarlanamadıysa bir sonraki hareket tekrar dener */ }
  }
  volBusy = false;
}

// Bu bilgisayardaki ses ayarı (uzak cihaza geçilince cihazın sesi gösterilir, dönünce bu geri gelir).
let localVolume = player.volume;
let localMuted = false;
let saveTimer = null;

function saveVolume() {
  localVolume = player.volume; localMuted = player.muted;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => prefs.set("volume", localVolume), 400); // sessizlik kaydedilmez: uygulama sesli açılır
}

function pushRemoteVolume() {
  clearTimeout(volTimer); // kaydırırken çok istek gitmesin: kısa aralıkla birleştirilir
  volTimer = setTimeout(() => {
    if (remote) call("remote_control", { deviceId: remote.id, command: "volume", value: Math.round((player.muted ? 0 : player.volume) * 100) }).catch(() => {});
  }, 150);
}

function restoreLocalVolume() {
  player.volume = localVolume; player.muted = localMuted;
  emit("volume");
}

export function setVolume(v) {
  player.volume = Math.min(1, Math.max(0, v));
  if (player.volume > 0) player.muted = false; // sessizdeyken çubuğu oynatmak sesi açar
  if (remote) pushRemoteVolume(); else { applyLocalVolume(); saveVolume(); }
  emit("volume");
}

export function toggleMute() {
  if (player.volume === 0) player.volume = 0.5; // 0'dayken "aç" denirse makul bir düzeye getir
  else player.muted = !player.muted;
  if (remote) pushRemoteVolume(); else { applyLocalVolume(); saveVolume(); }
  emit("volume");
}

// Düğmeler anında tepki versin diye durum önce yerelde değiştirilir; Spotify reddederse geri alınır.
export async function toggleShuffle() {
  const prev = player.shuffle;
  player.shuffle = !prev; lastSig = ""; emit("track");
  try { await call("web_shuffle", { deviceId: target(), on: !prev }); }
  catch (e) { player.shuffle = prev; lastSig = ""; emit("track"); emit("error", e.message); }
}

export async function cycleRepeat() {
  const prev = player.repeat;
  const order = { off: "all", all: "one", one: "off" };
  const apiState = { off: "context", all: "track", one: "off" }[prev];
  player.repeat = order[prev]; lastSig = ""; emit("track");
  try { await call("web_repeat", { deviceId: target(), state: apiState }); }
  catch (e) { player.repeat = prev; lastSig = ""; emit("track"); emit("error", e.message); }
}

/** Parçayı çalma sırasının sonuna ekler. Başarılıysa true. */
export async function addToQueue(track) {
  if (player.free) { emit("notice", t("Sıraya ekleme Spotify Premium gerektirir.")); return false; }
  try { await connect(); await onDevice((dev) => call("add_to_queue", { deviceId: dev, uri: track.uri })); return true; }
  catch (e) { emit("error", e.message); return false; }
}

/** Çıkış yapılırken: sesi durdur ve oynatıcıyı kapat. */
export function reset() {
  connectGen++;
  lost = false; staleToken = null;
  try { sdk?.disconnect(); } catch { /* yok say */ }
  sdk = null; deviceId = null; readyPromise = null; stopTicker();
  if (remote) restoreLocalVolume(); // uzak cihazın ses düzeyi bu bilgisayara kalmasın
  clearTimeout(pollTimer); pollTimer = null; syncGen++; remote = null;
  Object.assign(player, { ready: false, playing: false, loading: false, positionMs: 0, track: null, remote: null, free: false });
  lastSig = "";
  emit("track");
}
