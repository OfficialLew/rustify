// Yerel dinleme geçmişi. Spotify "son çalınanlar"ı geç yazar (30 sn dinlemeden sonra, bazen dakikalar sonra; özel oturumda hiç),
// o yüzden Rustify'ın gördüğü çalanlar da burada, yalnızca bu bilgisayarda (localStorage) tutulur ve Spotify'ın listesiyle birleştirilir.
// Hiçbir yere gönderilmez.
const KEY = "rustify.history.v1";
const MAX = 50;

function load() {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** Çalan parçayı geçmişin başına yazar (aynı parça varsa yukarı taşınır). */
export function record(track) {
  if (!track?.id) return;
  const entry = {
    id: track.id, uri: track.uri, title: track.title, durationMs: track.durationMs ?? 0, source: track.source ?? "spotify",
    artists: (track.artists ?? []).map((a) => ({ id: a.id ?? null, name: a.name })),
    album: { id: track.album?.id ?? "", name: track.album?.name ?? "", cover: track.album?.cover ?? null },
    playedAt: Date.now(),
  };
  const list = [entry, ...load().filter((x) => (x.uri || x.id) !== (entry.uri || entry.id))].slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* dolu/engelli: yok say */ }
}

export function clear() { try { localStorage.removeItem(KEY); } catch { /* yok say */ } }

/** Spotify'ın [{ track, playedAt }] listesiyle yerel geçmişi birleştirir: en yeni üstte, her parça bir kez. */
export function merge(remote) {
  const best = new Map();
  // Anahtar uri: Spotify listesinde ve oynatıcıda aynı şarkı aynı uri ile gelir (id'si olmayan/ilişkilendirilmiş parçalarda bile).
  const put = (track, at) => { const key = track.uri || track.id; const old = best.get(key); if (!old || at > old.at) best.set(key, { track, at }); };
  for (const r of remote) put(r.track, Date.parse(r.playedAt) || 0);
  for (const { playedAt, ...track } of load()) put(track, playedAt);
  return [...best.values()].sort((a, b) => b.at - a.at).slice(0, MAX).map((x) => x.track);
}
