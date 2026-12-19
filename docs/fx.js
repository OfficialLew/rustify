// Small visual effects for the Rustify site: slow sound-wave background,
// scroll reveal and a light tilt on the hero screenshot. No dependencies.
(function () {
  "use strict";

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------- background ---------------- */
  // Preferred: the WebGL aurora (aurora.js). If WebGL2 is not available the
  // simple sound-wave lines below are used instead.
  var auroraOk = !!(window.RustifyAurora && window.RustifyAurora.start({ reduce: reduce, opacity: 0.45 }));
  var canvas = document.getElementById("wave");
  if (auroraOk && canvas) canvas.style.display = "none";
  if (!auroraOk && canvas && canvas.getContext) {
    var ctx = canvas.getContext("2d");
    var w = 0, h = 0, dpr = 1;
    // y: vertical position (share of the screen), amp: height of the waves,
    // f: how tight the waves are, s: speed, e: how often the line swells
    var lines = [
      { y: 0.20, amp: 70,  f: 0.0042, s: 0.00042,  p: 0.0, e: 0.0016, a: 0.26, lw: 1.6 },
      { y: 0.34, amp: 100, f: 0.0031, s: -0.00031, p: 1.7, e: 0.0012, a: 0.20, lw: 1.4 },
      { y: 0.47, amp: 64,  f: 0.0058, s: 0.00055,  p: 3.1, e: 0.0019, a: 0.28, lw: 1.8 },
      { y: 0.60, amp: 116, f: 0.0024, s: -0.00026, p: 4.6, e: 0.0010, a: 0.17, lw: 1.3 },
      { y: 0.72, amp: 78,  f: 0.0037, s: 0.00036,  p: 2.2, e: 0.0015, a: 0.23, lw: 1.5 },
      { y: 0.84, amp: 58,  f: 0.0066, s: -0.00048, p: 5.4, e: 0.0018, a: 0.19, lw: 1.3 }
    ];

    var resize = function () {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, "rgba(240,138,75,0)");
      g.addColorStop(0.2, "rgba(240,138,75,1)");
      g.addColorStop(0.5, "rgba(226,99,45,1)");
      g.addColorStop(0.8, "rgba(240,138,75,1)");
      g.addColorStop(1, "rgba(240,138,75,0)");
      lines.forEach(function (l) { l.g = g; });
    };

    var draw = function (t) {
      ctx.clearRect(0, 0, w, h);
      var sy = window.scrollY || 0;
      for (var i = 0; i < lines.length; i++) {
        var l = lines[i];
        var base = l.y * h - sy * (0.03 + i * 0.012);
        ctx.beginPath();
        for (var x = -10; x <= w + 10; x += 8) {
          // the envelope makes the line swell and calm down like an audio signal
          var env = 0.22 + 0.78 * Math.pow(Math.abs(Math.sin(x * l.e + t * 0.00022 + l.p)), 1.4);
          // several waves of different sizes on top of each other give a rugged, jagged shape
          var y = base + env * l.amp * (
            Math.sin(x * l.f + t * l.s + l.p)
            + 0.45 * Math.sin(x * l.f * 2.3 + t * l.s * 1.6 + l.p * 2)
            + 0.25 * Math.sin(x * l.f * 4.7 + t * l.s * 2.3 + l.p * 3)
            + 0.12 * Math.sin(x * l.f * 9.1 - t * l.s * 3.1 + l.p)
          );
          if (x === -10) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = l.g;
        ctx.lineJoin = "round";
        // soft glow first, then the thin bright line on top
        ctx.globalAlpha = l.a * 0.35;
        ctx.lineWidth = l.lw * 6;
        ctx.stroke();
        ctx.globalAlpha = Math.min(l.a * 1.9, 0.6);
        ctx.lineWidth = l.lw * 1.2;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    resize();
    window.addEventListener("resize", resize);

    if (reduce) {
      draw(4000);
      window.addEventListener("resize", function () { draw(4000); });
    } else {
      var last = 0;
      var running = false;
      // about 30 frames per second is plenty for slow lines and saves battery;
      // the loop stops while the tab is hidden
      var step = function (now) {
        if (document.hidden) { running = false; return; }
        if (now - last >= 33) { last = now; draw(now); }
        requestAnimationFrame(step);
      };
      var start = function () { if (!running) { running = true; requestAnimationFrame(step); } };
      document.addEventListener("visibilitychange", function () { if (!document.hidden) start(); });
      start();
    }
  }

  /* ---------------- scroll reveal ---------------- */
  if (!reduce && "IntersectionObserver" in window) {
    document.documentElement.classList.add("js");
    var targets = [];
    document.querySelectorAll(".card, .shots figure, .steps li, details, section h2, section > .lead, .cta > *").forEach(function (el) {
      targets.push(el);
    });
    targets.forEach(function (el) {
      var sibs = el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0;
      el.classList.add("reveal");
      el.style.setProperty("--d", Math.min(sibs % 4, 3) * 0.08 + "s");
    });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          var el = en.target;
          el.classList.add("in");
          io.unobserve(el);
          // hand the element back to its own hover transitions once it has appeared
          setTimeout(function () {
            el.classList.remove("reveal", "in");
            el.style.removeProperty("--d");
          }, 1100);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
    targets.forEach(function (el) { io.observe(el); });
  }

  /* ---------------- promo video: sound button, pause when not visible ---------------- */
  var video = document.querySelector(".shot-hero video");
  if (video) {
    var btn = document.querySelector(".shot-hero .sound");
    var setLabel = function () {
      var on = !video.muted;
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.classList.toggle("on", on);
      btn.querySelector(".txt").textContent = btn.getAttribute(on ? "data-on" : "data-off");
    };
    btn.addEventListener("click", function () {
      video.muted = !video.muted;
      if (!video.muted) { video.currentTime = 0; video.play(); } // with sound, start from the beginning
      setLabel();
    });
    // clicking the video pauses / plays it
    video.addEventListener("click", function () {
      if (video.paused) { delete video.dataset.userPaused; video.play(); } else { video.dataset.userPaused = "1"; video.pause(); }
    });
    if (reduce) { video.removeAttribute("autoplay"); video.pause(); video.controls = true; }
    else if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { if (!video.dataset.userPaused) video.play().catch(function () {}); } else video.pause(); });
      }, { threshold: 0.25 }).observe(video);
    }
  }

  /* ---------------- light tilt on the hero screenshot ---------------- */
  var hero = document.querySelector(".shot-hero");
  if (hero && !reduce && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    var img = hero.querySelector("img, video");
    hero.addEventListener("mousemove", function (e) {
      var r = hero.getBoundingClientRect();
      var px = (e.clientX - r.left) / r.width - 0.5;
      var py = (e.clientY - r.top) / r.height - 0.5;
      img.style.transform = "rotateY(" + (px * 6).toFixed(2) + "deg) rotateX(" + (-py * 5).toFixed(2) + "deg) scale(1.01)";
    });
    hero.addEventListener("mouseleave", function () { img.style.transform = ""; });
  }
})();
