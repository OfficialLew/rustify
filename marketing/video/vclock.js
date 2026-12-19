// Frame clock for rendering: replaces the page's timers, rAF, performance.now and Date with a virtual
// clock that only moves when window.__vt.advance(ms) is called, and holds CSS transitions/animations at
// the matching time. So the real app UI animates exactly as fast in the video as it does live.
(() => {
  const realSetTimeout = window.setTimeout.bind(window);
  const EPOCH = Date.parse("2026-12-19T12:00:00Z");
  let now = 0, seq = 0;
  const timers = new Map(), rafs = new Map();

  window.setTimeout = (fn, ms = 0, ...a) => { const id = ++seq; timers.set(id, { id, at: now + Math.max(0, Number(ms) || 0), fn, a, every: 0 }); return id; };
  window.setInterval = (fn, ms = 0, ...a) => { const id = ++seq; const every = Math.max(1, Number(ms) || 0); timers.set(id, { id, at: now + every, fn, a, every }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => { const id = ++seq; rafs.set(id, fn); return id; };
  window.cancelAnimationFrame = (id) => { rafs.delete(id); };
  window.requestIdleCallback = (fn) => window.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 10 }), 1);
  performance.now = () => now;
  const RealDate = Date;
  class VDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(EPOCH + now); }
    static now() { return EPOCH + now; }
  }
  window.Date = VDate;

  // let every queued promise callback run (they may schedule more timers)
  const drain = () => new Promise((r) => realSetTimeout(r, 0));
  const run = (fn, a) => { try { typeof fn === "function" ? fn(...a) : (0, eval)(String(fn)); } catch (e) { console.error(e); } };

  const started = new WeakMap();
  function hold() {
    for (const an of document.getAnimations()) {
      if (!started.has(an)) { started.set(an, now - (an.currentTime ?? 0)); an.pause(); }
      an.currentTime = Math.max(0, now - started.get(an));
    }
  }

  window.__vt = {
    get now() { return now; },
    async advance(ms) {
      const target = now + ms;
      for (let guard = 0; guard < 2000; guard++) {
        let next = null;
        for (const t of timers.values()) if (t.at <= target && (!next || t.at < next.at || (t.at === next.at && t.id < next.id))) next = t;
        if (!next) break;
        now = Math.max(now, next.at);
        if (next.every) next.at += next.every; else timers.delete(next.id);
        run(next.fn, next.a);
        await drain();
      }
      now = target;
      hold(); // animations started by the timers above begin at their own start time
      const frame = [...rafs.values()]; rafs.clear();
      for (const fn of frame) run(fn, [now]);
      await drain();
      hold();
    },
  };
})();
