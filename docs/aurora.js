// Aurora background for the Rustify site.
// A WebGL2 shader (flowing glowing ribbons that react to the mouse), adapted from
// the "AuroraFlow" Framer component supplied by the site owner and rewritten
// without React. Returns false when WebGL2 is not available so the caller can
// fall back to the simple wave lines.
(function () {
  "use strict";

  var COLORS = { background: "#0B0B0F", color1: "#E2632D", color2: "#FFB36B" };
  var SPEED = 1;        // 1 = default speed
  var SIZE = 1;
  var ANGLE = -Math.PI; // -180 degrees
  var HOVER = 1;        // strength of the mouse effect
  var REACH = 240;      // radius of the mouse effect in px
  var SCALE = 0.4;      // inner render resolution (lower = faster)
  var MAX_FPS = 30;
  var LAYERS = 84;
  var TWIST = 1.25;
  var DRAG = 0.18;

  var VERT_SRC = "#version 300 es\n" +
    "const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));\n" +
    "void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }\n";

  var FIELD_SRC = "#version 300 es\n" +
    "precision highp float;\n" +
    "uniform vec2 uRes;\n" +
    "uniform float uTime;\n" +
    "uniform vec3 uC1;\n" +
    "uniform vec3 uC2;\n" +
    "uniform float uSize;\n" +
    "uniform float uAngle;\n" +
    "uniform vec2 uMouse;\n" +
    "uniform float uOn;\n" +
    "uniform float uReach;\n" +
    "uniform vec2 uVel;\n" +
    "out vec4 o;\n" +
    "const float TAU = 6.28318530718;\n" +
    "const float LAYERS = " + LAYERS.toFixed(1) + ";\n" +
    "const float TWIST = " + TWIST.toFixed(3) + ";\n" +
    "const float DRAG = " + DRAG.toFixed(3) + ";\n" +
    "const float GAIN = 0.62;\n" +
    "const vec2 CENTRE = vec2(-0.62, 0.24);\n" +
    "const float TILT = 0.6;\n" +
    "const float ZOOM = 1.05;\n" +
    "const float THETA = 2.13;\n" +
    "const float SHEAR = 0.963;\n" +
    "const float SHRINK = 0.953;\n" +
    "const vec2 WARP_FREQ = vec2(0.42, 2.4);\n" +
    "const vec2 WARP_AMP = vec2(0.13, 0.027);\n" +
    "const vec2 ASPECT = vec2(2.1, 0.17);\n" +
    "const float OFFSET = 0.36;\n" +
    "const float GLOW = 0.0021;\n" +
    "const float SOFT = 0.0019;\n" +
    "const float FALLOFF = 0.37;\n" +
    "const float PHASE = 12.0;\n" +
    "const float CYCLE = 0.16;\n" +
    "const float HUE_TRAVEL = 2.0;\n" +
    "mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }\n" +
    "void main() {\n" +
    "  vec2 R = uRes;\n" +
    "  vec2 pos = (gl_FragCoord.xy - 0.5 * R) / R.y;\n" +
    "  vec2 d = pos - uMouse;\n" +
    "  float w = uOn * exp(-dot(d, d) / (uReach * uReach));\n" +
    "  if (w > 1e-4) pos = uMouse + rot(w * TWIST) * d * (1.0 - 0.3 * min(w, 1.0)) - uVel * min(w, 1.0) * DRAG;\n" +
    "  pos = rot(uAngle) * pos / uSize;\n" +
    "  float t = uTime * 0.49 + PHASE;\n" +
    "  float breath = (-sin(uTime * 0.735) + sin(uTime * 0.49 + 1.0)) * 0.25 + 0.5;\n" +
    "  vec2 u = rot(TILT) * ((pos - CENTRE) * (ZOOM - breath * 0.085));\n" +
    "  mat2 fold = mat2(cos(THETA), sin(THETA), -SHEAR, cos(THETA));\n" +
    "  vec3 col = vec3(0.0);\n" +
    "  for (float i = 1.0; i <= LAYERS; i += 1.0) {\n" +
    "    u.x -= sin(u.y * WARP_FREQ.x + t + i * 0.007) * WARP_AMP.x;\n" +
    "    u.y -= sin(u.x * WARP_FREQ.y - t + i * 0.02) * WARP_AMP.y;\n" +
    "    u = fold * u * SHRINK;\n" +
    "    vec2 q = (u - vec2(OFFSET + breath * 0.1, 0.0)) * ASPECT;\n" +
    "    float g = GLOW / (dot(q, q) + SOFT) * (0.25 + breath * 0.4);\n" +
    "    float r = length(u);\n" +
    "    float k = sin(i * CYCLE + t * 1.2 + r * HUE_TRAVEL) * 0.5 + 0.5;\n" +
    "    col += g * mix(uC1, uC2, k) * (0.62 + 0.5 * k) * exp2(-r * FALLOFF);\n" +
    "  }\n" +
    "  vec3 x = max(col * GAIN, 0.0);\n" +
    "  col = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);\n" +
    "  col = pow(clamp(col, 0.0, 1.0), vec3(0.85, 0.92, 0.98));\n" +
    "  col *= 1.0 - smoothstep(0.5, 1.6, length(pos)) * 0.07;\n" +
    "  o = vec4(col, 1.0);\n" +
    "}\n";

  var FINISH_SRC = "#version 300 es\n" +
    "precision highp float;\n" +
    "uniform sampler2D uField;\n" +
    "uniform vec2 uRes;\n" +
    "uniform float uTime;\n" +
    "uniform vec3 uBg;\n" +
    "out vec4 o;\n" +
    "float ign(vec2 p, float f) { p += 5.588238 * mod(f, 64.0); return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y)); }\n" +
    "void main() {\n" +
    "  vec2 frag = gl_FragCoord.xy;\n" +
    "  vec3 L = max(texture(uField, frag / uRes).rgb, 0.0);\n" +
    "  vec3 col = uBg + L * (1.0 - uBg);\n" +
    "  col += (ign(frag, floor(uTime * 24.0)) - 0.5) / 255.0;\n" +
    "  o = vec4(clamp(col, 0.0, 1.0), 1.0);\n" +
    "}\n";

  function hex(s) {
    var h = s.replace("#", "");
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
  }

  function compile(gl, frag, label) {
    function shader(type, src) {
      var sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.warn("Aurora " + label + " shader:", gl.getShaderInfoLog(sh));
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    }
    var vs = shader(gl.VERTEX_SHADER, VERT_SRC);
    var fs = shader(gl.FRAGMENT_SHADER, frag);
    if (!vs || !fs) return null;
    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn("Aurora " + label + " link:", gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      return null;
    }
    return prog;
  }

  function uniforms(gl, prog, names) {
    var out = {};
    names.forEach(function (n) { out[n] = gl.getUniformLocation(prog, n); });
    return out;
  }

  function start(opts) {
    opts = opts || {};
    var reduce = !!opts.reduce;

    var canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:-1;pointer-events:none;opacity:" + (opts.opacity || 0.7);
    document.body.insertBefore(canvas, document.body.firstChild);

    var gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false });
    if (!gl) { canvas.remove(); return false; }

    var field, finish, uf, un, vao, fbo, tex, tw = 0, th = 0, half;
    var c1 = hex(COLORS.color1), c2 = hex(COLORS.color2), bg = hex(COLORS.background);

    function build() {
      field = compile(gl, FIELD_SRC, "field");
      finish = compile(gl, FINISH_SRC, "finish");
      if (!field || !finish) return false;
      uf = uniforms(gl, field, ["uRes", "uTime", "uC1", "uC2", "uSize", "uAngle", "uMouse", "uOn", "uReach", "uVel"]);
      un = uniforms(gl, finish, ["uField", "uRes", "uTime", "uBg"]);
      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      fbo = gl.createFramebuffer();
      tex = null; tw = 0; th = 0;
      half = !!gl.getExtension("EXT_color_buffer_float");
      return true;
    }

    function resizeTarget(nw, nh) {
      if (nw === tw && nh === th && tex) return;
      for (var attempt = 0; attempt < 2; attempt++) {
        if (tex) gl.deleteTexture(tex);
        tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, half ? gl.RGBA16F : gl.RGBA8, nw, nh, 0, gl.RGBA, half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (ok || !half) break;
        half = false;
      }
      tw = nw; th = nh;
    }

    if (!build()) { canvas.remove(); return false; }

    // mouse
    var ptr = { tx: 0, ty: 0, inside: false };
    var onMove = function (e) {
      ptr.tx = e.clientX; ptr.ty = e.clientY;
      ptr.inside = e.clientX >= 0 && e.clientX <= window.innerWidth && e.clientY >= 0 && e.clientY <= window.innerHeight;
    };
    var onOut = function (e) { if (!e.relatedTarget) ptr.inside = false; };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    document.addEventListener("pointerout", onOut);

    var cw = window.innerWidth || 1200, ch = window.innerHeight || 800;
    var mx = 0, my = 0, vx = 0, vy = 0, on = 0, clock = reduce ? 6 : 0, lost = false, dirty = true;
    var raf = 0, last = -1, lastFrame = 0;

    function draw(dt) {
      if (!reduce) clock = (clock + dt * SPEED) % 3600;
      var dpr = Math.min(window.devicePixelRatio || 1, 1);
      var bw = Math.max(1, Math.round(cw * dpr)), bh = Math.max(1, Math.round(ch * dpr));
      if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
      resizeTarget(Math.max(1, Math.round(bw * SCALE)), Math.max(1, Math.round(bh * SCALE)));

      var present = ptr.inside && !reduce ? 1 : 0;
      if (present && on < 0.02) { mx = ptr.tx; my = ptr.ty; }
      on += (present - on) * (1 - Math.exp(-dt * 5));
      var k = 1 - Math.exp(-dt * 16);
      var nx = mx + (ptr.tx - mx) * k, ny = my + (ptr.ty - my) * k;
      if (dt > 0) {
        var kv = 1 - Math.exp(-dt * 8);
        vx += ((nx - mx) / dt - vx) * kv;
        vy += ((ny - my) / dt - vy) * kv;
      }
      mx = nx; my = ny;
      var vLen = Math.hypot(vx, vy) / ch;
      var vCap = vLen > 3 ? 3 / vLen : 1;

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, tw, th);
      gl.useProgram(field);
      gl.uniform2f(uf.uRes, tw, th);
      gl.uniform1f(uf.uTime, clock);
      gl.uniform3f(uf.uC1, c1[0], c1[1], c1[2]);
      gl.uniform3f(uf.uC2, c2[0], c2[1], c2[2]);
      gl.uniform1f(uf.uSize, SIZE);
      gl.uniform1f(uf.uAngle, ANGLE);
      gl.uniform2f(uf.uMouse, (mx - cw / 2) / ch, (ch / 2 - my) / ch);
      gl.uniform1f(uf.uOn, on * HOVER);
      gl.uniform1f(uf.uReach, REACH / ch);
      gl.uniform2f(uf.uVel, vx / ch * vCap, -vy / ch * vCap);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, bw, bh);
      gl.useProgram(finish);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(un.uField, 0);
      gl.uniform2f(un.uRes, bw, bh);
      gl.uniform1f(un.uTime, clock);
      gl.uniform3f(un.uBg, bg[0], bg[1], bg[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (lost) return;
      if (document.hidden) { last = -1; return; }
      if (reduce) {
        if (!dirty) return;
        dirty = false;
        draw(0);
        return;
      }
      if (now - lastFrame < 1000 / MAX_FPS) return;
      lastFrame = now;
      var dt = last < 0 ? 0 : Math.min((now - last) / 1000, 0.1);
      last = now;
      draw(dt);
    }

    function onResize() { cw = window.innerWidth || 1; ch = window.innerHeight || 1; dirty = true; }
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", function () { last = -1; });

    canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); lost = true; });
    canvas.addEventListener("webglcontextrestored", function () { lost = false; if (!build()) { stop(); } dirty = true; });

    function stop() {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("pointerout", onOut);
      canvas.remove();
    }

    raf = requestAnimationFrame(frame);
    return true;
  }

  window.RustifyAurora = { start: start };
})();
