// Minimal MP4 writer/reader for the promo video: one H.264 track and optionally one AAC track,
// moov before mdat, each track's samples in one chunk.
import { readFileSync } from "node:fs";

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const box = (type, ...parts) => { const body = Buffer.concat(parts.flat().filter(Boolean)); return Buffer.concat([u32(body.length + 8), Buffer.from(type, "ascii"), body]); };
const full = (type, version, flags, ...parts) => box(type, Buffer.from([version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), ...parts);
const matrix = Buffer.concat([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);
const desc = (tag, body) => Buffer.concat([Buffer.from([tag, body.length]), body]); // sizes here stay under 128

/**
 * video: { width, height, fps, avcC: Buffer, samples: [{ key, data }] }
 * audio: { rate, channels, asc: Buffer, samples: [Buffer], delay } (AAC-LC, 1024 samples a frame; delay = priming samples to skip)
 */
export function buildMp4({ video, audio }) {
  const { width: W, height: H, fps } = video;
  const vScale = fps * 1000, vDelta = 1000, vn = video.samples.length;
  const movieMs = Math.round((vn / fps) * 1000);

  // interleave: each chunk holds one second of picture, followed by the sound of that second,
  // so a browser streaming the file gets both from the same place
  const seconds = Math.ceil(vn / fps);
  const vChunks = [], aChunks = [];
  for (let i = 0; i < seconds; i++) {
    vChunks.push(video.samples.slice(i * fps, (i + 1) * fps).map((x) => x.data));
    if (audio) { const per = audio.rate / 1024, a = Math.floor(i * per), b = i === seconds - 1 ? audio.samples.length : Math.floor((i + 1) * per); aChunks.push(audio.samples.slice(a, b)); }
  }
  const stblCommon = (chunks, offsets) => [
    full("stsc", 0, 0, u32(chunks.length), ...chunks.flatMap((c, i) => [u32(i + 1), u32(c.length), u32(1)])),
    full("stsz", 0, 0, u32(0), u32(chunks.flat().length), ...chunks.flat().map((x) => u32(x.length))),
    full("stco", 0, 0, u32(offsets.length), ...offsets.map((o) => u32(o))),
  ];
  const dinf = box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1)));

  function videoTrak(offset) {
    const avc1 = box("avc1", Buffer.alloc(6), u16(1), Buffer.alloc(16), u16(W), u16(H), u32(0x480000), u32(0x480000), u32(0), u16(1),
      Buffer.alloc(32), u16(0x18), u16(0xffff), box("avcC", video.avcC), box("pasp", u32(1), u32(1)));
    const stbl = box("stbl",
      full("stsd", 0, 0, u32(1), avc1),
      full("stts", 0, 0, u32(1), u32(vn), u32(vDelta)),
      full("stss", 0, 0, u32(video.samples.filter((s) => s.key).length), ...video.samples.map((s, i) => (s.key ? u32(i + 1) : null)).filter(Boolean)),
      ...stblCommon(vChunks, offset));
    return box("trak",
      full("tkhd", 0, 3, u32(0), u32(0), u32(1), u32(0), u32(movieMs), Buffer.alloc(8), u16(0), u16(0), u16(0), u16(0), matrix, u32(W << 16), u32(H << 16)),
      box("mdia",
        full("mdhd", 0, 0, u32(0), u32(0), u32(vScale), u32(vn * vDelta), u16(0x55c4), u16(0)),
        full("hdlr", 0, 0, u32(0), Buffer.from("vide"), Buffer.alloc(12), Buffer.from("Rustify video\0")),
        box("minf", full("vmhd", 0, 1, Buffer.alloc(8)), dinf, stbl)));
  }

  function audioTrak(offset) {
    const { rate, channels, asc, samples, delay = 0 } = audio, an = samples.length;
    const play = Math.min(an * 1024 - delay, Math.round((movieMs / 1000) * rate)); // samples to play, after the priming
    const esds = full("esds", 0, 0, desc(3, Buffer.concat([u16(2), Buffer.from([0]),
      desc(4, Buffer.concat([Buffer.from([0x40, 0x15, 0, 0, 0]), u32(192000), u32(192000), desc(5, asc)])),
      desc(6, Buffer.from([2]))])));
    const mp4a = box("mp4a", Buffer.alloc(6), u16(1), Buffer.alloc(8), u16(channels), u16(16), u16(0), u16(0), u32(rate << 16), esds);
    const stbl = box("stbl", full("stsd", 0, 0, u32(1), mp4a), full("stts", 0, 0, u32(1), u32(an), u32(1024)), ...stblCommon(aChunks, offset));
    return box("trak",
      full("tkhd", 0, 3, u32(0), u32(0), u32(2), u32(0), u32(Math.round((play / rate) * 1000)), Buffer.alloc(8), u16(0), u16(1), u16(0x0100), u16(0), matrix, u32(0), u32(0)),
      // edit list: start after the encoder's priming samples, so sound and picture line up
      box("edts", full("elst", 0, 0, u32(1), u32(Math.round((play / rate) * 1000)), u32(delay), u16(1), u16(0))),
      box("mdia",
        full("mdhd", 0, 0, u32(0), u32(0), u32(rate), u32(an * 1024), u16(0x55c4), u16(0)),
        full("hdlr", 0, 0, u32(0), Buffer.from("soun"), Buffer.alloc(12), Buffer.from("Rustify sound\0")),
        box("minf", full("smhd", 0, 0, u16(0), u16(0)), dinf, stbl)));
  }

  const moov = (vOff, aOff) => box("moov",
    full("mvhd", 0, 0, u32(0), u32(0), u32(1000), u32(movieMs), u32(0x10000), u16(0x100), Buffer.alloc(10), matrix, Buffer.alloc(24), u32(audio ? 3 : 2)),
    videoTrak(vOff), audio ? audioTrak(aOff) : null);

  const ftyp = box("ftyp", Buffer.from("isom"), u32(512), Buffer.from("isomiso2avc1mp41"));
  const zeros = (n) => new Array(n).fill(0);
  const moovSize = moov(zeros(vChunks.length), zeros(aChunks.length)).length;
  let p = ftyp.length + moovSize + 8;
  const vOffs = [], aOffs = [], payload = [];
  for (let i = 0; i < seconds; i++) {
    vOffs.push(p); for (const d of vChunks[i]) { payload.push(d); p += d.length; }
    if (audio) { aOffs.push(p); for (const d of aChunks[i]) { payload.push(d); p += d.length; } }
  }
  const bytes = payload.reduce((a, d) => a + d.length, 0);
  return Buffer.concat([ftyp, moov(vOffs, aOffs), u32(8 + bytes), Buffer.from("mdat"), ...payload]);
}

/** Reads back a file this module wrote: { video, audio } (audio is null when there is no sound). */
export function readMp4(file) {
  const buf = readFileSync(file);
  const kids = (start, end) => { const out = []; for (let p = start; p + 8 <= end;) { const size = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8); out.push({ type, start: p + 8, end: p + size }); p += size; } return out; };
  const find = (list, type) => list.find((b) => b.type === type);
  const moov = find(kids(0, buf.length), "moov");
  const tracks = {};
  for (const trak of kids(moov.start, moov.end).filter((b) => b.type === "trak")) {
    const mdia = find(kids(trak.start, trak.end), "mdia"), mk = kids(mdia.start, mdia.end);
    const kind = buf.toString("ascii", find(mk, "hdlr").start + 8, find(mk, "hdlr").start + 12);
    const minf = find(mk, "minf"), stbl = find(kids(minf.start, minf.end), "stbl"), sb = kids(stbl.start, stbl.end);
    // sample sizes, and which chunk (offset) each sample is in
    const stsz = find(sb, "stsz"), n = buf.readUInt32BE(stsz.start + 8), sizes = [];
    for (let i = 0; i < n; i++) sizes.push(buf.readUInt32BE(stsz.start + 12 + i * 4));
    const stco = find(sb, "stco"), offs = []; for (let i = 0; i < buf.readUInt32BE(stco.start + 4); i++) offs.push(buf.readUInt32BE(stco.start + 8 + i * 4));
    const stsc = find(sb, "stsc"), runs = []; for (let i = 0; i < buf.readUInt32BE(stsc.start + 4); i++) runs.push([buf.readUInt32BE(stsc.start + 8 + i * 12), buf.readUInt32BE(stsc.start + 12 + i * 12)]);
    const data = []; let k = 0;
    offs.forEach((off, c) => {
      const per = runs.filter(([first]) => first <= c + 1).pop()[1];
      for (let j = 0; j < per && k < n; j++, k++) { data.push(buf.subarray(off, off + sizes[k])); off += sizes[k]; }
    });
    const stsd = find(sb, "stsd"), entry = stsd.start + 16; // contents of the first sample entry
    if (kind === "vide") {
      const delta = buf.readUInt32BE(find(sb, "stts").start + 12), mdhd = find(mk, "mdhd");
      const stss = find(sb, "stss"), keys = new Set(); for (let i = 0; i < buf.readUInt32BE(stss.start + 4); i++) keys.add(buf.readUInt32BE(stss.start + 8 + i * 4) - 1);
      const avcC = find(kids(entry + 78, stsd.end), "avcC");
      tracks.video = { width: buf.readUInt16BE(entry + 24), height: buf.readUInt16BE(entry + 26), fps: buf.readUInt32BE(mdhd.start + 12) / delta,
        avcC: buf.subarray(avcC.start, avcC.end), samples: data.map((d, i) => ({ key: keys.has(i), data: d })) };
    } else if (kind === "soun") {
      const esds = find(kids(entry + 28, stsd.end), "esds");
      // AudioSpecificConfig: the payload of descriptor tag 5 inside esds
      let p = esds.start + 4, asc = null;
      while (p < esds.end) { const tag = buf[p], len = buf[p + 1]; if (tag === 5) { asc = buf.subarray(p + 2, p + 2 + len); break; } p += tag === 3 ? 5 : tag === 4 ? 15 : 2 + len; }
      tracks.audio = { rate: buf.readUInt32BE(entry + 24) >>> 16, channels: buf.readUInt16BE(entry + 16), asc, samples: data, delay: 0 };
    }
  }
  return { video: tracks.video, audio: tracks.audio ?? null };
}
export const readMp4Video = (file) => readMp4(file).video;
