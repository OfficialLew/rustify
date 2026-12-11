// Small visual effects for the Rustify site: slow sound-wave background,
// scroll reveal and a light tilt on the hero screenshot. No dependencies.
(function () {
  "use strict";

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------- sound-wave background ---------------- */
  var canvas = document.getElementById("wave");
  if (canvas && canvas.getContext) {
    var ctx = canvas.getContext("2d");
    var w = 0, h = 0, dpr = 1;
    var lines = [
      { y: 0.22, amp: 46, f: 0.0042, s: 0.00042, p: 0.0, e: 0.0011, a: 0.20, lw: 1.6 },
      { y: 0.34, amp: 70, f: 0.0031, s: -0.00031, p: 1.7, e: 0.0008, a: 0.15, lw: 1.3 },
      { y: 0.46, amp: 38, f: 0.0058, s: 0.00055, p: 3.1, e: 0.0014, a: 0.22, lw: 1.8 },
      { y: 0.58, amp: 84, f: 0.0024, s: -0.00026, p: 4.6, e: 0.0007, a: 0.12, lw: 1.2 },
      { y: 0.70, amp: 52, f: 0.0037, s: 0.00036, p: 2.2, e: 0.0010, a: 0.17, lw: 1.5 },
      { y: 0.82, amp: 34, f: 0.0066, s: -0.00048, p: 5.4, e: 0.0013, a: 0.13, lw: 1.2 }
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
          var env = 0.5 + 0.5 * Math.sin(x * l.e + t * 0.00022 + l.p);
          var y = base
            + Math.sin(x * l.f + t * l.s + l.p) * l.amp * env
            + Math.sin(x * l.f * 2.3 + t * l.s * 1.6 + l.p * 2) * l.amp * 0.28 * env;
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

  /* ---------------- light tilt on the hero screenshot ---------------- */
  var hero = document.querySelector(".shot-hero");
  if (hero && !reduce && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    var img = hero.querySelector("img");
    hero.addEventListener("mousemove", function (e) {
      var r = hero.getBoundingClientRect();
      var px = (e.clientX - r.left) / r.width - 0.5;
      var py = (e.clientY - r.top) / r.height - 0.5;
      img.style.transform = "rotateY(" + (px * 6).toFixed(2) + "deg) rotateX(" + (-py * 5).toFixed(2) + "deg) scale(1.01)";
    });
    hero.addEventListener("mouseleave", function () { img.style.transform = ""; });
  }
})();
