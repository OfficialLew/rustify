// Soundtrack for the promo video, made from scratch in code (Web Audio, rendered offline), so it
// belongs to the project: no samples, no licences. Music on a 100 BPM grid in A minor
// (Am F C G), plus sound effects timed to what happens on screen (cues read from index.html).
//
// window.renderSoundtrack()  -> Promise<AudioBuffer>, 48 kHz stereo, DURATION seconds
// window.soundtrackAac()     -> Promise<{ asc, chunks, rate, channels }> (AAC-LC, base64 chunks)
"use strict";
(() => {
  const SR = 48000, CH = 2;
  const BEAT = 0.6, BAR = 4 * BEAT, T0 = -0.5; // downbeats at 4.3, 9.1, 18.7, ... (the first big cuts)
  const beat = (i) => T0 + i * BEAT;
  const late = (u) => (u < HOLD_AT ? u : u + HOLD); // time of a later scene (see remap in index.html)

  // A minor: Am, F, C, G (one bar each)
  const N = (name) => { const m = /^([A-G])(#?)(\d)$/.exec(name); const k = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1]] + (m[2] ? 1 : 0); return 440 * 2 ** ((k + (m[3] - 4) * 12) / 12); };
  const CHORDS = [
    { pad: ["A3", "C4", "E4", "B4"], bass: "A1", arp: ["A4", "C5", "E5", "B5"] },
    { pad: ["F3", "A3", "C4", "E4"], bass: "F1", arp: ["F4", "A4", "C5", "E5"] },
    { pad: ["C4", "E4", "G4", "D5"], bass: "C2", arp: ["C5", "E5", "G5", "D5"] },
    { pad: ["G3", "B3", "D4", "A4"], bass: "G1", arp: ["G4", "B4", "D5", "A5"] },
  ];
  const chordAt = (t) => CHORDS[((Math.floor((t - T0) / BAR) % 4) + 4) % 4];

  // sections (video seconds)
  const S = { drop: 4.3, groove: 9.1, colour: 18.7, back: 22.9, brk: beat(58) /* 34.3 */, end: beat(63) /* 37.3 */ };

  function build(ctx, dur) {
    // deterministic noise
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const noise = ctx.createBuffer(1, SR * 2, SR);
    { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1; }

    // buses: music and effects -> master (compressor), with a shared reverb
    const master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 3; comp.attack.value = 0.006; comp.release.value = 0.2;
    master.connect(comp).connect(ctx.destination);
    const verb = ctx.createConvolver();
    { const len = SR * 2.6, ir = ctx.createBuffer(2, len, SR);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (rnd() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
      verb.buffer = ir; }
    const verbOut = ctx.createGain(); verbOut.gain.value = 0.32;
    verb.connect(verbOut).connect(master);
    const bus = (gain, send = 0) => { const g = ctx.createGain(); g.gain.value = gain; g.connect(master); if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s).connect(verb); } return g; };
    const padBus = bus(0.5, 0.6), bassBus = bus(0.55), drumBus = bus(0.62, 0.08), arpBus = bus(0.24, 0.5), fxBus = bus(0.55, 0.35);

    const env = (param, t, pts) => { param.setValueAtTime(pts[0][1], t + pts[0][0]); for (const [dt, v] of pts.slice(1)) param.linearRampToValueAtTime(v, t + dt); };
    const osc = (type, f, t, stop, out, detune = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; o.connect(out); o.start(t); o.stop(stop); return o; };
    const noiseSrc = (t, stop, out) => { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; s.connect(out); s.start(t, rnd() * 1.5); s.stop(stop); return s; };
    const filter = (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const pan = (p, out) => { const s = ctx.createStereoPanner(); s.pan.value = p; s.connect(out); return s; };

    // ---------- instruments ----------
    function pad(t, len, notes, cutoff, level = 1, attack = 0.25) {
      const lp = filter("lowpass", cutoff, 0.5), g = ctx.createGain();
      lp.connect(g).connect(padBus);
      env(g.gain, t, [[0, 0], [attack, 0.06 * level], [len, 0.05 * level], [len + 0.7, 0]]);
      notes.forEach((n, i) => {
        const p = pan((i % 2 ? 1 : -1) * 0.35, lp);
        for (const d of [-9, 9]) osc("sawtooth", N(n), t, t + len + 0.8, p, d);
      });
      return lp;
    }
    function bass(t, f, len, level = 1) {
      const lp = filter("lowpass", 520, 0.9), g = ctx.createGain();
      lp.connect(g).connect(bassBus);
      env(g.gain, t, [[0, 0], [0.008, 0.5 * level], [len * 0.7, 0.36 * level], [len, 0]]);
      osc("triangle", f * 2, t, t + len + 0.05, lp);
      osc("sine", f, t, t + len + 0.05, lp);
    }
    function kick(t, level = 1) {
      const g = ctx.createGain(); g.connect(drumBus);
      const o = osc("sine", 150, t, t + 0.5, g);
      o.frequency.setValueAtTime(155, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
      env(g.gain, t, [[0, 1.0 * level], [0.32, 0.25 * level], [0.48, 0]]);
      const c = ctx.createGain(), hp = filter("highpass", 2500); c.connect(drumBus); hp.connect(c);
      noiseSrc(t, t + 0.02, hp); env(c.gain, t, [[0, 0.25 * level], [0.015, 0]]);
    }
    function snare(t, level = 1) {
      const g = ctx.createGain(), bp = filter("bandpass", 2200, 0.6); bp.connect(g).connect(pan(0.05, drumBus));
      noiseSrc(t, t + 0.25, bp); env(g.gain, t, [[0, 0.42 * level], [0.2, 0]]);
      const tg = ctx.createGain(); tg.connect(drumBus);
      const o = osc("triangle", 210, t, t + 0.15, tg); o.frequency.exponentialRampToValueAtTime(160, t + 0.1);
      env(tg.gain, t, [[0, 0.3 * level], [0.12, 0]]);
    }
    function hat(t, level = 1, open = false) {
      const g = ctx.createGain(), hp = filter("highpass", 8000); hp.connect(g).connect(pan(0.25, drumBus));
      const len = open ? 0.18 : 0.045;
      noiseSrc(t, t + len + 0.02, hp); env(g.gain, t, [[0, 0.16 * level], [len, 0]]);
    }
    function pluck(t, f, level = 1, bright = 2600, p = 0) {
      const lp = filter("lowpass", bright, 2), g = ctx.createGain(); lp.connect(g).connect(pan(p, arpBus));
      lp.frequency.setValueAtTime(bright, t); lp.frequency.exponentialRampToValueAtTime(500, t + 0.3);
      env(g.gain, t, [[0, 0], [0.004, 0.32 * level], [0.35, 0]]);
      osc("triangle", f, t, t + 0.4, lp); osc("square", f, t, t + 0.4, lp, 5);
    }
    function bell(t, f, level = 1, p = 0) {
      const g = ctx.createGain(); g.connect(pan(p, fxBus));
      env(g.gain, t, [[0, 0], [0.005, 0.11 * level], [2.2, 0]]);
      osc("sine", f, t, t + 2.3, g); const g2 = ctx.createGain(); g2.gain.value = 0.35; g2.connect(g); osc("sine", f * 2.76, t, t + 1.2, g2);
    }

    // ---------- sound effects ----------
    function whoosh(t, len = 0.7, up = true, level = 1) {
      const bp = filter("bandpass", up ? 350 : 3500, 1.1), g = ctx.createGain(); bp.connect(g).connect(fxBus);
      bp.frequency.setValueAtTime(up ? 350 : 3800, t); bp.frequency.exponentialRampToValueAtTime(up ? 4200 : 380, t + len);
      noiseSrc(t, t + len + 0.05, bp);
      env(g.gain, t, [[0, 0], [len * 0.65, 0.55 * level], [len, 0]]);
    }
    function riser(t, len, level = 1) {
      const bp = filter("bandpass", 200, 1.4), g = ctx.createGain(); bp.connect(g).connect(fxBus);
      bp.frequency.setValueAtTime(200, t); bp.frequency.exponentialRampToValueAtTime(6000, t + len);
      noiseSrc(t, t + len, bp); env(g.gain, t, [[0, 0], [len * 0.95, 0.4 * level], [len, 0]]);
    }
    function impact(t, level = 1) {
      const g = ctx.createGain(); g.connect(fxBus);
      const o = osc("sine", 90, t, t + 1.4, g); o.frequency.exponentialRampToValueAtTime(38, t + 0.5);
      env(g.gain, t, [[0, 0.9 * level], [1.3, 0]]);
      const ng = ctx.createGain(), lp = filter("lowpass", 1800); lp.connect(ng).connect(fxBus);
      noiseSrc(t, t + 0.6, lp); env(ng.gain, t, [[0, 0.5 * level], [0.5, 0]]);
    }
    function click(t, level = 1) {
      const g = ctx.createGain(); g.connect(fxBus);
      osc("sine", 2100, t, t + 0.05, g); env(g.gain, t, [[0, 0.22 * level], [0.035, 0]]);
      const ng = ctx.createGain(), hp = filter("highpass", 3000); hp.connect(ng).connect(fxBus);
      noiseSrc(t, t + 0.01, hp); env(ng.gain, t, [[0, 0.25 * level], [0.008, 0]]);
    }
    function tick(t, level = 1) {
      const g = ctx.createGain(), bp = filter("bandpass", 3800 + rnd() * 1400, 3); bp.connect(g).connect(pan(rnd() * 0.4 - 0.2, fxBus));
      noiseSrc(t, t + 0.02, bp); env(g.gain, t, [[0, 0.55 * level], [0.018, 0]]);
    }
    function pop(t, f = 650, level = 1) {
      const g = ctx.createGain(); g.connect(fxBus);
      const o = osc("sine", f, t, t + 0.2, g); o.frequency.exponentialRampToValueAtTime(f * 1.7, t + 0.07);
      env(g.gain, t, [[0, 0], [0.006, 0.3 * level], [0.16, 0]]);
    }
    function shimmer(t, notes, level = 1) {
      notes.forEach((n, i) => bell(t + i * 0.045, N(n), 0.8 * level, (i % 2 ? 0.5 : -0.5)));
      const g = ctx.createGain(), hp = filter("highpass", 6000); hp.connect(g).connect(fxBus);
      noiseSrc(t, t + 1.0, hp); env(g.gain, t, [[0, 0], [0.08, 0.1 * level], [0.9, 0]]);
    }
    function hit(t, level = 1) { impact(t, 0.8 * level); kick(t, 1.1 * level); snare(t + 0.005, 0.7 * level); }

    // ---------- music ----------
    const endAt = S.end;
    for (let k = -1; T0 + k * BAR < endAt; k++) {
      const t = Math.max(0, T0 + k * BAR), len = Math.min(T0 + (k + 1) * BAR, endAt) - t;
      if (len <= 0.05) continue;
      const c = chordAt(t + 0.01);
      const cutoff = t < S.drop ? 500 + t * 260 : t < S.groove ? 1500 : t >= S.colour && t < S.back ? 3600 : t >= S.brk ? 1100 : 2000;
      pad(t, len, c.pad, cutoff, t < S.drop ? 1.3 : 1, t === 0 ? 1.6 : 0.2);
    }
    // intro: a soft arpeggio that grows into the first drop, with a riser before it
    for (let i = 0; beat(i) < S.drop; i++) {
      const t = beat(i);
      if (t < 1.0) continue;
      const c = chordAt(t + 0.01);
      for (let s = 0; s < 2; s++) pluck(t + (s * BEAT) / 2, N(c.arp[(i * 2 + s) % 4]), 0.35 + 0.35 * (t / S.drop), 1400 + t * 300, s ? 0.3 : -0.3);
    }
    riser(S.drop - 1.2, 1.2, 0.6); riser(S.groove - 1.2, 1.2, 0.45);
    // every beat: bass, drums, arpeggio (busier and brighter in the colour part)
    for (let i = 0; T0 + i * BEAT < dur; i++) {
      const t = beat(i);
      if (t < 0) continue;
      const c = chordAt(t + 0.01), b = ((i % 4) + 4) % 4;
      const inGroove = t >= S.groove && t < S.brk, inDrop = t >= S.drop && t < S.groove;
      // bass
      if (inDrop && b % 2 === 0) bass(t, N(c.bass), BEAT * 2 - 0.05, 0.9);
      if (inGroove) { bass(t, N(c.bass), BEAT / 2 - 0.03); bass(t + BEAT / 2, N(c.bass) * (b === 3 ? 2 : 1), BEAT / 2 - 0.03, 0.8); }
      // drums
      if (inDrop && b % 2 === 0) kick(t, 0.85);
      if (inDrop) hat(t + BEAT / 2, 0.6);
      if (inGroove) {
        kick(t);
        if (b === 1 || b === 3) snare(t);
        hat(t + BEAT / 2, 1, b === 3);
        if (t >= S.colour && t < S.back) { hat(t + BEAT / 4, 0.5); hat(t + 3 * BEAT / 4, 0.5); }
      }
      // arpeggio: eighths in the groove, sixteenths in the colour part
      if (inGroove) {
        const fast = t >= S.colour && t < S.back, steps = fast ? 4 : 2;
        for (let s = 0; s < steps; s++) {
          const n = c.arp[(i * steps + s) % c.arp.length];
          pluck(t + (s * BEAT) / steps, N(n), fast ? 0.85 : 0.7, fast ? 4200 : 2400, (s % 2 ? 0.3 : -0.3));
        }
      }
    }
    // ending: big C major chord, a bell arpeggio and a long fade
    pad(endAt, dur - endAt - 0.8, ["C3", "G3", "B3", "D4", "E4"], 2400, 1.3, 0.05);
    bass(endAt, N("C2"), 3.2, 1);
    ["C5", "E5", "G5", "B5", "D6", "G6"].forEach((n, i) => bell(endAt + 0.25 + i * 0.16, N(n), 1, (i % 2 ? 0.4 : -0.4)));

    // ---------- effects, timed to the picture ----------
    riser(0, 0.5, 0.7); impact(0.45, 0.9); bell(0.5, N("A5"), 0.8);
    for (let i = 0; i < 7; i++) tick(1.08 + i * 0.06, 0.6);                 // letters of "Rustify"
    whoosh(3.85, 0.75, false, 0.8);
    for (let i = 0; i < 3; i++) pop(5.45 + i * 0.18, 520 + i * 120, 0.9);   // the three cards
    whoosh(8.7, 0.7, false, 0.8);
    whoosh(9.1, 0.95, true, 1);                                             // window flies in
    for (const [tc, b] of CLICKS) click(tc, b === "right" ? 0.9 : 1);
    [...TYPED.text].forEach((ch, i) => { if (ch !== " ") tick(TYPED.at + i * TYPED.every, 0.8); });
    pop(17.03, 880, 1); bell(17.06, N("E6"), 0.9);                          // heart fills
    whoosh(18.02, 0.55, true, 0.6);                                         // "Now playing" opens
    NEXT_AT.forEach((tc, i) => { shimmer(tc + 0.05, i ? ["A5", "C6", "E6", "A6"] : ["G5", "B5", "D6", "G6"], 1); whoosh(tc + 0.05, 1.2, true, 0.5); });
    whoosh(late(18.68), 0.9, true, 0.8);                                    // window slides left
    pop(late(19.3), 560, 0.7);                                              // lyrics card
    whoosh(late(24.55), 0.8, false, 0.8);
    for (let i = 0; i < 8; i++) { const order = (i % 4) + Math.floor(i / 4) * 0.5; pop(late(25.85 + order * 0.13), 560 + (i % 4) * 90, 0.55); }
    whoosh(late(29.65), 0.7, false, 0.8);
    hit(late(30.3), 0.8); hit(late(31.15), 0.9); hit(late(32.1), 1.15);     // Free. Open source. Yours.
    impact(late(33.4), 0.9);
    pop(late(34.35), 700, 0.8);                                             // download button

    // fade out at the very end
    master.gain.setValueAtTime(0.9, dur - 2.6);
    master.gain.linearRampToValueAtTime(0, dur - 0.1);
  }

  window.renderSoundtrack = async () => {
    const dur = window.DURATION;
    const ctx = new OfflineAudioContext(CH, Math.round(SR * dur), SR);
    build(ctx, dur);
    const buf = await ctx.startRendering();
    // peak-normalise to -1 dBFS
    let peak = 0;
    for (let c = 0; c < CH; c++) for (const v of buf.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
    const k = peak > 0 ? 0.89 / peak : 1;
    for (let c = 0; c < CH; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= k; }
    return buf;
  };

  const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };

  // levels, for checking without listening: peak and RMS (dBFS) per second
  window.soundtrackLevels = async () => {
    const buf = await window.renderSoundtrack(), L = buf.getChannelData(0), R = buf.getChannelData(1);
    const out = [];
    for (let s = 0; s < buf.duration; s++) {
      let pk = 0, sum = 0; const a = s * SR, b = Math.min(L.length, a + SR);
      for (let i = a; i < b; i++) { const v = (L[i] + R[i]) / 2; pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); sum += v * v; }
      out.push([s, +(20 * Math.log10(pk || 1e-9)).toFixed(1), +(10 * Math.log10(sum / (b - a) || 1e-12)).toFixed(1)]);
    }
    return out;
  };

  // 16-bit WAV of the mix (base64), to listen to on its own
  window.soundtrackWav = async () => {
    const buf = await window.renderSoundtrack(), n = buf.length;
    const out = new DataView(new ArrayBuffer(44 + n * 4));
    const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
    str(0, "RIFF"); out.setUint32(4, 36 + n * 4, true); str(8, "WAVEfmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true);
    out.setUint16(22, 2, true); out.setUint32(24, SR, true); out.setUint32(28, SR * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true);
    str(36, "data"); out.setUint32(40, n * 4, true);
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    for (let i = 0; i < n; i++) { out.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true); out.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true); }
    return b64(new Uint8Array(out.buffer));
  };

  window.soundtrackAac = async () => {
    const buf = await window.renderSoundtrack();
    const cfg = { codec: "mp4a.40.2", sampleRate: SR, numberOfChannels: CH, bitrate: 192000 };
    const sup = await AudioEncoder.isConfigSupported(cfg);
    if (!sup.supported) throw new Error("AAC encoding not supported here");
    const chunks = []; let asc = null, err = null;
    const enc = new AudioEncoder({
      output: (c, meta) => { if (meta?.decoderConfig?.description && !asc) asc = new Uint8Array(meta.decoderConfig.description); const b = new Uint8Array(c.byteLength); c.copyTo(b); chunks.push({ ts: c.timestamp, data: b }); },
      error: (e) => (err = String(e)),
    });
    enc.configure(cfg);
    const L = buf.getChannelData(0), R = buf.getChannelData(1), step = 4800;
    for (let off = 0; off < buf.length; off += step) {
      const n = Math.min(step, buf.length - off), d = new Float32Array(n * 2);
      d.set(L.subarray(off, off + n), 0); d.set(R.subarray(off, off + n), n);
      enc.encode(new AudioData({ format: "f32-planar", sampleRate: SR, numberOfFrames: n, numberOfChannels: CH, timestamp: Math.round((off / SR) * 1e6), data: d }));
    }
    await enc.flush();
    if (err) throw new Error(err);
    return { rate: SR, channels: CH, asc: asc ? b64(asc) : null, firstTs: chunks[0]?.ts ?? 0, chunks: chunks.map((c) => b64(c.data)) };
  };
})();
