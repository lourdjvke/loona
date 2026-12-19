/**
 * Loona Liquid Physics HUD & Chromatic Gather Ripple
 * - Gather Ripple ported from Mach UI 'ripple-send' WebGL2 shader
 * - Liquid Physics Volume/Brightness HUD inspired by Mach UI 'lg-slider' springs
 */
(function (root) {
  'use strict';
  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});

  /* ========================================================================
     1. WEBG2 CHROMATIC GATHER RIPPLE (Mach UI: ripple-send)
     ======================================================================== */
  var GATHER = {
    span: 420, reach: 1.15, in: 340, release: 220, run: 1050,
    ramp: 140, ringIn: 120, peek: 0.08, tight: 28,
    pull: 0.16, falloff: 0.45, haze: 16, crest: 22, trough: 8, wake: 14, split: 2.2,
  };
  var gSvgCache = new Map();
  var gCleanCache = new WeakMap();
  var gCorsImages = new Map();

  function gClamp(v, min, max) {
    if (min === undefined) min = 0;
    if (max === undefined) max = 1;
    return Math.min(Math.max(v, min), max);
  }
  function gEase(t) { return t * t * (3 - 2 * t); }

  function gVisibleColor(c) {
    if (!c || c === 'transparent') return false;
    var m = /rgba?\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(c);
    if (m && parseFloat(m[1]) <= 0.002) return false;
    return !/rgba\(0,\s*0,\s*0,\s*0\)/.test(c);
  }
  function gSurfaceColor(el) {
    for (var a = el; a; a = a.parentElement) {
      var c = getComputedStyle(a).backgroundColor;
      if (gVisibleColor(c)) return c;
    }
    return '#060606';
  }
  function gIsClean(source, key) {
    if (!source) return false;
    var known = gCleanCache.get(source);
    if (known && known.key === (key || '')) return known.ok;
    var ok = false;
    try {
      var probe = document.createElement('canvas');
      probe.width = probe.height = 1;
      var pctx = probe.getContext('2d', { willReadFrequently: true });
      if (pctx) {
        pctx.drawImage(source, 0, 0, 1, 1);
        pctx.getImageData(0, 0, 1, 1);
        ok = true;
      }
    } catch (_) {}
    try { gCleanCache.set(source, { key: key || '', ok: ok }); } catch (_) {}
    return ok;
  }
  function gImageCopy(src) {
    var img = gCorsImages.get(src);
    if (!img) {
      if (gCorsImages.size > 80) gCorsImages.clear();
      img = new Image();
      try {
        var u = new URL(src, location.href);
        if (u.protocol !== 'data:' && u.protocol !== 'blob:' && u.origin !== location.origin) {
          img.crossOrigin = 'anonymous';
        }
      } catch (_) {}
      img.decoding = 'async';
      img.src = src;
      gCorsImages.set(src, img);
    }
    return img;
  }
  function gDrawSvg(ctx, svg, color, box, onStale) {
    try {
      var clone = svg.cloneNode(true);
      clone.setAttribute('width', String(Math.max(1, box.w)));
      clone.setAttribute('height', String(Math.max(1, box.h)));
      if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      var serialized = new XMLSerializer().serializeToString(clone).replace(/currentColor/g, color);
      var key = box.w.toFixed(1) + 'x' + box.h.toFixed(1) + ':' + serialized;
      var img = gSvgCache.get(key);
      if (!img) {
        img = new Image();
        img.onload = function () { if (onStale) onStale(); };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serialized);
        gSvgCache.set(key, img);
      }
      if (img.complete && img.naturalWidth > 0 && gIsClean(img, key)) {
        ctx.drawImage(img, box.x, box.y, box.w, box.h);
      }
    } catch (_) {}
  }

  function gDrawDom(ctx, rootEl, opts) {
    var originX = opts.origin.left;
    var originY = opts.origin.top;
    var region = opts.region;
    var skip = opts.skip;
    var onStale = opts.onStale;
    var range = document.createRange();
    function intersects(rect) {
      return !region || (rect.right > region.left && rect.left < region.right && rect.bottom > region.top && rect.top < region.bottom);
    }
    function drawText(node, style, opacity) {
      var text = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) return;
      range.selectNodeContents(node);
      var rects = Array.from(range.getClientRects()).filter(function (r) { return r.width > 0.5 && r.height > 0.5; });
      if (!rects.some(intersects)) return;
      var outText = style.textTransform === 'uppercase' ? text.toUpperCase() : text;
      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = style.color;
      var metrics = ctx.measureText('Hg');
      var ascent = metrics.fontBoundingBoxAscent || parseFloat(style.fontSize) * 0.82;
      var descent = metrics.fontBoundingBoxDescent || parseFloat(style.fontSize) * 0.18;
      var r = rects[0];
      if (r) ctx.fillText(outText, r.left - originX, r.top - originY + (r.height + ascent - descent) / 2);
      ctx.restore();
    }
    function walk(el, parentOpacity) {
      if (skip && skip(el)) return;
      var style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      var opacity = parentOpacity * (parseFloat(style.opacity) || 0);
      if (opacity <= 0.002) return;
      function drawChildren() {
        for (var i = 0; i < el.childNodes.length; i++) {
          var child = el.childNodes[i];
          if (child.nodeType === 1) walk(child, opacity);
          else if (child.nodeType === 3) drawText(child, style, opacity);
        }
      }
      if (style.display === 'contents') { drawChildren(); return; }
      var rect = el.getBoundingClientRect();
      if (rect.width <= 0.05 || rect.height <= 0.05 || !intersects(rect)) return;
      var box = { x: rect.left - originX, y: rect.top - originY, w: rect.width, h: rect.height };
      var radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, box.w / 2, box.h / 2);
      ctx.save();
      ctx.globalAlpha = opacity;
      if (style.backgroundClip !== 'text' && gVisibleColor(style.backgroundColor)) {
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(box.x, box.y, box.w, box.h, radius);
        else ctx.rect(box.x, box.y, box.w, box.h);
        ctx.fillStyle = style.backgroundColor;
        ctx.fill();
      }
      if (el instanceof HTMLImageElement) {
        var src = el.currentSrc || el.src;
        if (src) {
          var safeImg = el.complete && el.naturalWidth > 0 && gIsClean(el, src) ? el : gImageCopy(src);
          if (safeImg.complete && safeImg.naturalWidth > 0 && gIsClean(safeImg, src)) {
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(box.x, box.y, box.w, box.h, radius);
            else ctx.rect(box.x, box.y, box.w, box.h);
            ctx.clip();
            try { ctx.drawImage(safeImg, box.x, box.y, box.w, box.h); } catch (_) {}
          }
        }
        ctx.restore();
        return;
      }
      if (el instanceof SVGSVGElement) {
        ctx.restore();
        gDrawSvg(ctx, el, style.color, box, onStale);
        return;
      }
      ctx.restore();
      drawChildren();
    }
    walk(rootEl, 1);
    ctx.globalAlpha = 1;
  }

  var GATHER_VS = '#version 300 es\nin vec2 aPos;\nout vec2 vUV;\nvoid main() {\n  vUV = aPos * 0.5 + 0.5;\n  vUV.y = 1.0 - vUV.y;\n  gl_Position = vec4(aPos, 0.0, 1.0);\n}';
  var GATHER_FS = '#version 300 es\nprecision highp float;\nin vec2 vUV;\nout vec4 outColor;\nuniform sampler2D uPage;\nuniform vec2 uRes;\nuniform float uDpr;\nuniform vec2 uO;\nuniform float uSpan, uReach, uScale, uGather, uHaze, uFront, uWidth, uRing;\nuniform vec2 uLean;\nuniform vec4 uWave;\nuniform float uSplit;\nuniform vec4 uKeep;\nuniform float uKeepR;\nvec4 page(vec2 p, float lod) {\n  return textureLod(uPage, clamp(p / uRes, vec2(0.0), vec2(1.0)), lod);\n}\nvec4 soft(vec2 p, float r) {\n  if (r < 0.4) return page(p, 0.0);\n  float lod = max(0.0, log2(r * uDpr / 5.0));\n  vec4 acc = page(p, lod);\n  for (int i = 1; i < 12; i++) {\n    float fi = float(i);\n    float a = fi * 2.39996;\n    acc += page(p + vec2(cos(a), sin(a)) * sqrt(fi / 12.0) * r, lod);\n  }\n  return acc / 12.0;\n}\nvoid main() {\n  vec2 px = vUV * uRes;\n  vec2 d = px - uO;\n  float dist = length(d);\n  vec2 dir = dist > 0.001 ? d / dist : vec2(0.0);\n  float within = 1.0 - smoothstep(0.6 * uReach, uReach, dist);\n  float near = exp(-dist / (uLean.y * uSpan));\n  vec2 move = d * uGather * uLean.x * near;\n  float blur = uHaze * uWave.x * uScale * near * near * smoothstep(48.0, 48.0 + 0.22 * uSpan, dist);\n  float u = (dist - uFront) / uWidth;\n  float crest = exp(-u * u);\n  float trough = exp(-pow((u + 2.6) / 1.4, 2.0));\n  move -= dir * (crest * uWave.y - trough * uWave.z) * uRing * uScale;\n  blur += uWave.w * uScale * uRing * exp(-pow((u * 0.5 + 0.2) / 0.9, 2.0));\n  move *= within;\n  blur *= within;\n  float shown = smoothstep(0.2, 1.2, length(move) + blur);\n  if (uKeep.z > 0.0) {\n    vec2 q = abs(px - uKeep.xy) - uKeep.zw + uKeepR;\n    shown *= smoothstep(-0.5, 0.5, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uKeepR);\n  }\n  if (shown <= 0.0) { outColor = vec4(0.0); return; }\n  vec2 sp = px + move;\n  vec4 col = soft(sp, blur);\n  float split = crest * uRing * uSplit * uScale * within;\n  if (split > 0.3) {\n    float lod = max(0.0, log2(blur * uDpr / 5.0));\n    col.r = page(sp + dir * split, lod).r;\n    col.b = page(sp - dir * split, lod).b;\n  }\n  outColor = vec4(col.rgb * shown, shown);\n}';

  function getGatherField() {
    var key = '__LOONA_GATHER_FIELD__';
    var existing = root[key];
    if (existing && existing.gl && !existing.gl.isContextLost()) return existing;
    if (existing === null) root[key] = undefined;
    var canvas = document.createElement('canvas');
    var gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    var picture = document.createElement('canvas');
    var ctx = picture.getContext('2d');
    if (!gl || !ctx) { root[key] = null; return null; }
    function compile(type, src) {
      var sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    }
    var prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, GATHER_VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, GATHER_FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { root[key] = null; return null; }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var attr = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(attr);
    gl.vertexAttribPointer(attr, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1i(gl.getUniformLocation(prog, 'uPage'), 0);
    var at = {};
    ['uRes','uDpr','uO','uSpan','uReach','uScale','uGather','uHaze','uFront','uWidth','uRing','uLean','uWave','uSplit','uKeep','uKeepR']
      .forEach(function (n) { at[n] = gl.getUniformLocation(prog, n); });
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('data-glass-skip', '');
    canvas.style.cssText = 'position:fixed;z-index:10050;pointer-events:none;margin:0';
    var field = { canvas: canvas, gl: gl, at: at, tex: null, tw: 0, th: 0, picture: picture, ctx: ctx, run: null };
    root[key] = field;
    return field;
  }

  function triggerCssRippleFallback(point) {
    try {
      var el = document.createElement('div');
      el.setAttribute('data-glass-skip', '');
      el.style.cssText =
        'position:fixed;left:' + point.x + 'px;top:' + point.y + 'px;width:24px;height:24px;' +
        'margin:-12px 0 0 -12px;border-radius:50%;pointer-events:none;z-index:10050;' +
        'border:2px solid rgba(255,255,255,0.65);box-shadow:0 0 28px rgba(229,9,20,0.65),inset 0 0 18px rgba(50,145,255,0.45);' +
        'transform:scale(0.5);opacity:0.95;transition:transform 650ms cubic-bezier(0.16,1,0.3,1),opacity 650ms ease;';
      document.body.appendChild(el);
      requestAnimationFrame(function () {
        el.style.transform = 'scale(14)';
        el.style.opacity = '0';
      });
      setTimeout(function () { el.remove(); }, 700);
    } catch (_) {}
  }

  function triggerGatherRipple(point, options) {
    var o = options || {};
    try {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
      var f = getGatherField();
      if (!f) { triggerCssRippleFallback(point); return null; }
      var canvas = f.canvas, gl = f.gl, at = f.at, picture = f.picture, ctx = f.ctx;
      var span = Math.max(120, o.span || GATHER.span);
      var reach = span * GATHER.reach;
      var left = Math.max(0, Math.floor(point.x - reach));
      var top = Math.max(0, Math.floor(point.y - reach));
      var right = Math.min(innerWidth, Math.ceil(point.x + reach));
      var bottom = Math.min(innerHeight, Math.ceil(point.y + reach));
      var w = right - left, h = bottom - top;
      if (w < 8 || h < 8) return null;
      var dpr = Math.min(2, devicePixelRatio || 1);
      var from = f.run ? f.run.gather : 0;
      if (f.run) f.run.end();
      var skip = function (el) { return el.hasAttribute('data-glass-skip') || (o.skip && o.skip(el)); };
      function take() {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = gSurfaceColor(o.surface || document.body);
        ctx.fillRect(0, 0, w, h);
        gDrawDom(ctx, document.body, { origin: { left: left, top: top }, region: { left: left, top: top, right: right, bottom: bottom }, skip: skip });
        if (!gIsClean(picture)) return false;
        gl.bindTexture(gl.TEXTURE_2D, f.tex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, picture);
        gl.generateMipmap(gl.TEXTURE_2D);
        return true;
      }
      picture.width = Math.round(w * dpr);
      picture.height = Math.round(h * dpr);
      canvas.width = picture.width;
      canvas.height = picture.height;
      canvas.style.left = left + 'px';
      canvas.style.top = top + 'px';
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.activeTexture(gl.TEXTURE0);
      if (!f.tex || f.tw !== picture.width || f.th !== picture.height) {
        if (f.tex) gl.deleteTexture(f.tex);
        f.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, f.tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(picture.width, picture.height))) + 1, gl.RGBA8, picture.width, picture.height);
        f.tw = picture.width;
        f.th = picture.height;
      } else {
        gl.bindTexture(gl.TEXTURE_2D, f.tex);
      }
      if (!take()) { triggerCssRippleFallback(point); return null; }
      var scale = gClamp(span / 600, 0.25, 1);
      var width = (0.5 * reach) / Math.sqrt(GATHER.tight);
      gl.uniform2f(at.uRes, w, h);
      gl.uniform1f(at.uDpr, dpr);
      gl.uniform2f(at.uO, point.x - left, point.y - top);
      gl.uniform1f(at.uSpan, span);
      gl.uniform1f(at.uReach, reach);
      gl.uniform1f(at.uScale, scale);
      gl.uniform1f(at.uWidth, width);
      gl.uniform2f(at.uLean, GATHER.pull, GATHER.falloff);
      gl.uniform4f(at.uWave, GATHER.haze, GATHER.crest, GATHER.trough, GATHER.wake);
      gl.uniform1f(at.uSplit, GATHER.split);
      var keepR = o.keep ? parseFloat(getComputedStyle(o.keep).borderTopLeftRadius) || 0 : 0;
      function updateKeep() {
        if (!o.keep || !o.keep.isConnected) {
          gl.uniform4f(at.uKeep, 0, 0, 0, 0);
          gl.uniform1f(at.uKeepR, 0);
          return;
        }
        var kr = o.keep.getBoundingClientRect();
        gl.uniform4f(at.uKeep, kr.left + kr.width / 2 - left, kr.top + kr.height / 2 - top, kr.width / 2, kr.height / 2);
        gl.uniform1f(at.uKeepR, Math.min(kr.width / 2, kr.height / 2, keepR));
      }
      updateKeep();
      var began = performance.now();
      var ended = false, rafId = 0, top0 = 1;
      function end() {
        if (ended) return;
        ended = true;
        if (rafId) cancelAnimationFrame(rafId);
        canvas.remove();
        if (f.run === run) f.run = null;
      }
      var run = { end: end, gather: from };
      f.run = run;
      function tick() {
        if (ended) return;
        var t = performance.now() - began;
        updateKeep();
        var frame;
        if (t < GATHER.in) {
          var pull = t / GATHER.in;
          top0 = from + (1 - from) * gEase(pull) * pull;
          frame = { gather: top0, haze: top0, front: 0, ring: 0 };
        } else {
          var since = t - GATHER.in;
          var k = gClamp(since / GATHER.run);
          if (k >= 1) { end(); return; }
          var gather = top0 * Math.pow(Math.max(0, 1 - since / GATHER.release), 2);
          var front = (GATHER.peek + (1 - GATHER.peek) * (1 - Math.pow(1 - k, 2.4))) * reach;
          var ring = Math.pow(1 - k, 1.2) * gEase(gClamp(since / GATHER.ramp)) * gEase(gClamp(since / GATHER.ringIn));
          frame = { gather: gather, haze: gather, front: front, ring: ring };
        }
        run.gather = frame.gather;
        gl.uniform1f(at.uGather, frame.gather);
        gl.uniform1f(at.uHaze, frame.haze);
        gl.uniform1f(at.uFront, frame.front);
        gl.uniform1f(at.uRing, frame.ring);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        rafId = requestAnimationFrame(tick);
      }
      document.body.appendChild(canvas);
      rafId = requestAnimationFrame(tick);
      return end;
    } catch (_) {
      triggerCssRippleFallback(point);
      return null;
    }
  }

  /* ========================================================================
     2. LIQUID PHYSICS SLIDER HUD (Landscape Left=Brightness / Right=Volume)
     ======================================================================== */
  function stepSpring(state, target, omega, zeta, dt) {
    var d = state.x - target;
    var wd = omega * Math.sqrt(Math.max(0.01, 1 - zeta * zeta));
    var b = (state.v + zeta * omega * d) / wd;
    var e = Math.exp(-zeta * omega * dt);
    var cos = Math.cos(wd * dt);
    var sin = Math.sin(wd * dt);
    var x = (d * cos + b * sin) * e;
    state.x = target + x;
    state.v = e * wd * (b * cos - d * sin) - zeta * omega * x;
    var settled = Math.abs(state.x - target) < 0.0008 && Math.abs(state.v) < 0.005;
    if (settled) { state.x = target; state.v = 0; }
    return !settled;
  }

  function createLiquidHudController(container) {
    if (!container) return null;
    var hud = document.createElement('div');
    hud.className = 'liquid-gesture-hud';
    hud.setAttribute('aria-hidden', 'true');
    hud.innerHTML =
      '<div class="lgh-pill">' +
      '  <div class="lgh-lens-sheen"></div>' +
      '  <div class="lgh-track">' +
      '    <div class="lgh-fill"></div>' +
      '  </div>' +
      '  <div class="lgh-bottom">' +
      '    <span class="lgh-icon"></span>' +
      '    <span class="lgh-pct">50%</span>' +
      '  </div>' +
      '</div>';
    container.appendChild(hud);

    var pillEl = hud.querySelector('.lgh-pill');
    var fillEl = hud.querySelector('.lgh-fill');
    var iconEl = hud.querySelector('.lgh-icon');
    var pctEl = hud.querySelector('.lgh-pct');

    var springVal = { x: 0.5, v: 0 };
    var springStretch = { x: 0, v: 0 };
    var springPress = { x: 0, v: 0 };
    var targetVal = 0.5;
    var targetPress = 0;
    var lastRaw = 0.5;
    var raf = 0;
    var prevTime = 0;
    var hideTimer = 0;
    var activeKind = 'volume';

    var VOL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
    var VOL_MUTE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
    var SUN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';

    function tick(now) {
      var dt = prevTime ? Math.min(0.033, (now - prevTime) / 1000) : 0.016;
      prevTime = now;
      var vel = (targetVal - springVal.x);
      var targetStretch = Math.max(-0.22, Math.min(0.22, vel * 1.45));
      var a1 = stepSpring(springVal, targetVal, 22, 0.72, dt);
      var a2 = stepSpring(springStretch, targetStretch, 18, 0.52, dt);
      var a3 = stepSpring(springPress, targetPress, 16, 0.6, dt);

      var pct = Math.max(0, Math.min(100, Math.round(springVal.x * 100)));
      var stretchMag = Math.abs(springStretch.x);
      var sy = (1 + stretchMag * 0.42 + springPress.x * 0.05).toFixed(4);
      var sx = (1 - stretchMag * 0.22 + springPress.x * 0.04).toFixed(4);
      var ty = (springStretch.x * -16).toFixed(2);

      if (pillEl) {
        pillEl.style.transform = 'translate3d(0,' + ty + 'px,0) scaleX(' + sx + ') scaleY(' + sy + ')';
      }
      if (fillEl) {
        fillEl.style.height = (springVal.x * 100).toFixed(1) + '%';
      }
      if (pctEl) pctEl.textContent = pct + '%';

      if (a1 || a2 || a3) {
        raf = requestAnimationFrame(tick);
      } else {
        raf = 0;
        prevTime = 0;
      }
    }

    function ensureTick() {
      if (!raf) {
        prevTime = 0;
        raf = requestAnimationFrame(tick);
      }
    }

    return {
      update: function (kind, pct, isPressed) {
        activeKind = kind === 'brightness' ? 'brightness' : 'volume';
        var clamped = Math.max(0, Math.min(100, Number(pct) || 0));
        targetVal = clamped / 100;
        targetPress = isPressed ? 1 : 0;
        if (Math.abs(targetVal - lastRaw) > 0.002) {
          springStretch.v += (targetVal - lastRaw) * 4.5;
          lastRaw = targetVal;
        }
        hud.dataset.side = activeKind === 'brightness' ? 'left' : 'right';
        hud.dataset.kind = activeKind;
        hud.classList.add('is-visible');
        if (iconEl) {
          iconEl.innerHTML =
            activeKind === 'brightness'
              ? SUN_SVG
              : (clamped <= 0 ? VOL_MUTE_SVG : VOL_SVG);
        }
        ensureTick();
        if (hideTimer) clearTimeout(hideTimer);
        if (!isPressed) {
          hideTimer = setTimeout(function () {
            targetPress = 0;
            hud.classList.remove('is-visible');
          }, 950);
        }
      },
      release: function () {
        targetPress = 0;
        ensureTick();
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
          hud.classList.remove('is-visible');
        }, 850);
      },
    };
  }

  StreamFlix.LiquidHud = {
    triggerGatherRipple: triggerGatherRipple,
    createLiquidHudController: createLiquidHudController,
  };
})(window);
