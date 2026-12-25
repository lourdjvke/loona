/**
 * Loona 3.1 Unified Stillwater Frosted-Glass Player
 * - Single dominant frosted-glass player for BOTH Inline Minified & Landscape Fullscreen
 * - ZERO DOM reparenting of <video id="playVideo"> (never stalls playback)
 * - Left-aligned frosted Play/Pause, -10s, +10s in Inline Minified mode
 * - Real Mach.display.enterFullscreen + sensorLandscape orientation trigger
 * - Vertical swipe Brightness (left) & Volume (right) via Mach.device + LiquidHud + WifiSync
 * - Hold anywhere 2x/3x/4x boost, double-tap +/-10s, Aspect Ratio (Fit/Zoom/Stretch/Original)
 */
(function (root) {
  "use strict";
  var SF = (root.StreamFlix = root.StreamFlix || {});
  var FIT_MODES = [
    { key: "contain", label: "Fit" },
    { key: "cover", label: "Zoom" },
    { key: "fill", label: "Stretch" },
    { key: "none", label: "Original" }
  ];

  var playerRoot = null;
  var stage = null;
  var canvas = null;
  var ctx = null;
  var videoEl = null;
  var sh = null;
  var IN = null;
  var offCanvas = null;
  var offCtx = null;

  var isFullscreen = false;
  var rafId = 0;
  var lastTime = 0;
  var W = 968, K = 1, rot = false;
  var kind = "", tab = 0, pos = 0, vel = 0, goal = 0, drag = null, shut = false, sp = {}, pull = 0, src = null;
  var focus = 0, shown = -1;
  var step = 10, speed = 1, idleTimer = 0, badgeTimer = 0;
  var boost = 0, hold = null;
  var dlState = "idle";
  var hooks = {};
  var initialized = false;
  var swipeGesture = null;

  function el(id) { return document.getElementById(id); }
  function isMachNativeApk() {
    return Boolean(root.Mach && ((typeof root.Mach.isMachApk === "function" && root.Mach.isMachApk()) || root.Mach.isNative));
  }
  function getItem() { return (hooks.getItem && hooks.getItem()) || {}; }
  function isMovie() {
    var it = getItem();
    if (it.mediaType === "movie") return true;
    return getEpisodes().length <= 1;
  }
  function getEpisodes() {
    var list = (hooks.getEpisodes && hooks.getEpisodes()) || [];
    return Array.isArray(list) ? list : [];
  }
  function getMovies() {
    var list = (hooks.getRelatedMovies && hooks.getRelatedMovies()) || [];
    return Array.isArray(list) ? list : [];
  }
  function getEpIndex() {
    return typeof hooks.getEpisodeIndex === "function" ? (Number(hooks.getEpisodeIndex()) || 0) : 0;
  }
  function getCurrentTime() { return videoEl && isFinite(videoEl.currentTime) ? Number(videoEl.currentTime) : 0; }
  function getDuration() {
    if (videoEl && isFinite(videoEl.duration) && videoEl.duration > 0) return videoEl.duration;
    return (hooks.getDuration && Number(hooks.getDuration())) || 0;
  }
  function isPlaying() {
    if (videoEl && !videoEl.paused && !videoEl.ended) return true;
    return Boolean(hooks.isPlaying && hooks.isPlaying());
  }
  function getFitIndex() {
    return typeof hooks.getFitIndex === "function" ? (Number(hooks.getFitIndex()) || 0) : 0;
  }

  function ensureSvgFilter() {
    if (document.getElementById("swLens")) return;
    var holder = document.createElement("div");
    holder.innerHTML = '<svg width="0" height="0" style="position:absolute;pointer-events:none" aria-hidden="true"><filter id="swLens"><feConvolveMatrix order="7" kernelMatrix="0 0 1 1 1 0 0 0 1 1 1 1 1 0 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 0 1 1 1 1 1 0 0 0 1 1 1 0 0" divisor="37" edgeMode="none"/></filter></svg>';
    document.body.appendChild(holder.firstChild);
  }

  function mm(s) {
    var sec = Math.max(0, Math.floor(s || 0));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var r = sec % 60;
    if (h > 0) return h + ":" + String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
    return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
  }
  function sl(v) { return v < 60 ? v + "s" : (v / 60) + "m"; }
  function svgIcon(d) { return '<svg viewBox="0 0 24 24"><path d="' + d + '"/></svg>'; }

  function icoSkip(fwd, compact) {
    var d = fwd ? "M21 12a9 9 0 1 1-3.2-6.9L21 8M21 3v5h-5" : "M3 12a9 9 0 1 0 3.2-6.9L3 8M3 3v5h5";
    var sz = compact ? 18 : 22;
    return '<svg viewBox="0 0 24 24" style="width:' + sz + 'px;height:' + sz + 'px">' +
      '<path d="' + d + '"/><text x="12" y="15.2" text-anchor="middle" fill="currentColor" stroke="none" font-size="7.5" font-weight="800">' + sl(step) + "</text></svg>";
  }

  function icoPlayPause(playing, compact) {
    var sz = compact ? 16 : 22;
    return '<svg viewBox="0 0 24 24" style="width:' + sz + 'px;height:' + sz + 'px;fill:currentColor;stroke:none"><path d="' +
      (playing ? "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" : "M8 5l11 7-11 7z") + '"/></svg>';
  }

  var CHECK = "M4 13l5 5 11-11";
  var CAST = "M3 17a2 2 0 0 1 2 2m-2-6a6 6 0 0 1 6 6m-6-10a10 10 0 0 1 10 10m-11-14h18v14h-5";
  var DOTS = '<span class="sw-chase"><i></i><i></i><i></i></span>';

  function fit() {
    if (!stage || !canvas || !ctx) return;
    if (!isFullscreen) {
      rot = false;
      K = 1;
      stage.style.width = "100%";
      stage.style.height = "100%";
      stage.style.transform = "";
      var rw = stage.clientWidth || 360;
      var rh = stage.clientHeight || 225;
      var d0 = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rw * d0);
      canvas.height = Math.round(rh * d0);
      ctx.setTransform(d0, 0, 0, d0, 0, 0);
      drawAmbient();
      return;
    }
    var vw = window.innerWidth, vh = window.innerHeight;
    rot = vh > vw;
    var w = rot ? vh : vw, h = rot ? vw : vh;
    var k = Math.min(h / 448, w / 760);
    W = w / k; K = k;
    stage.style.width = W + "px";
    stage.style.height = (h / k) + "px";
    stage.style.transform = "translate(-50%,-50%) rotate(" + (rot ? 90 : 0) + "deg) scale(" + k + ")";
    var H = h / k, d = Math.min((window.devicePixelRatio || 1) * k, 2.5);
    canvas.width = Math.round(W * d);
    canvas.height = Math.round(H * d);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    drawAmbient();
    if (kind) place();
  }

  function drawAmbient() {
    if (!ctx || !stage || !canvas) return;
    var cw = stage.clientWidth || W;
    var ch = stage.clientHeight || 448;
    var hasFrame = videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0;
    ctx.clearRect(0, 0, cw, ch);
    if (hasFrame) {
      if (focus > 0.01) {
        ctx.fillStyle = "rgba(8, 12, 10, " + (0.36 * focus) + ")";
        ctx.fillRect(0, 0, cw, ch);
      }
      return;
    }
    var gr = ctx.createLinearGradient(0, 0, 0, ch);
    gr.addColorStop(0, "#101618");
    gr.addColorStop(0.55, "#151d1b");
    gr.addColorStop(1, "#0b0f0e");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, cw, ch);
  }

  function updateHeader() {
    var it = getItem();
    var eps = getEpisodes();
    var epIdx = getEpIndex();
    var curEp = eps[epIdx];
    var titleEl = el("swTitle");
    var metaEl = el("swMeta");
    var epsBtn = el("swEps");
    if (titleEl) titleEl.textContent = it.cleanTitle || it.title || "Loona";
    if (metaEl) {
      metaEl.textContent = curEp && !isMovie()
        ? ((curEp.shortCode || ("E" + (epIdx + 1))) + " · " + (curEp.title || ("Episode " + (epIdx + 1))))
        : (it.year ? it.year + " · Feature Film" : "Loona Cinema");
    }
    if (epsBtn) {
      var label = el("swEpsLabel");
      if (label) label.textContent = isMovie() ? "Movies" : "Episodes";
      var th = epsBtn.querySelector(".sw-th");
      var list = isMovie() ? getMovies() : eps;
      var fb = it.bg || it.poster || "./public/assets/images/loona-splash-christmas.jpg";
      if (th) {
        th.innerHTML = [0, 1, 2].map(function (n) {
          var s = list[n];
          var bg = (s && (s.thumb || s.bg || s.poster)) || fb;
          return '<b style="background-image:url(' + String(bg).replace(/"/g, "") + ')"></b>';
        }).join("");
      }
    }
  }

  function updateUi() {
    if (!stage) return;
    var t = getCurrentTime(), D = getDuration();
    var pct = D > 0 ? Math.min(100, (t / D) * 100) : 0;
    var playing = isPlaying();
    var left = D > 0 ? Math.max(0, D - t) : 0;

    // Inline controls
    var iPlay = el("swInlinePlay");
    var iBack = el("swInlineBack");
    var iFwd = el("swInlineFwd");
    var iEl = el("swInlineElapsed");
    var iDur = el("swInlineDuration");
    var iFill = el("swInlineBarTrack") && el("swInlineBarTrack").querySelector("i");
    if (iPlay) {
      iPlay.innerHTML = icoPlayPause(playing, true);
      iPlay.setAttribute("aria-label", playing ? "Pause" : "Play");
    }
    if (iBack) iBack.innerHTML = icoSkip(false, true);
    if (iFwd) iFwd.innerHTML = icoSkip(true, true);
    if (iEl) iEl.textContent = mm(t);
    if (iDur) iDur.textContent = D > 0 ? mm(D) : "--:--";
    if (iFill) iFill.style.width = pct + "%";

    // Fullscreen controls
    var fTime = el("swTime");
    var fEnds = el("swEnds");
    var fBarI = el("swBar") && el("swBar").querySelector("i");
    var fPlay = el("swPlay");
    var fBack = el("swBack");
    var fFwd = el("swFwd");
    var fSet = el("swSet");
    var fFit = el("swFitQuick");
    if (fTime) fTime.textContent = mm(D > 0 ? left : t);
    if (fEnds) {
      var effSpeed = boost || speed || 1;
      fEnds.textContent = D > 0
        ? "left · ends " + new Date(Date.now() + (left / effSpeed) * 1000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
        : "Buffering stream…";
    }
    if (fBarI) fBarI.style.width = pct + "%";
    if (fPlay) {
      fPlay.innerHTML = icoPlayPause(playing, false);
      fPlay.setAttribute("aria-label", playing ? "Pause" : "Play");
    }
    if (fBack) fBack.innerHTML = icoSkip(false, false);
    if (fFwd) fFwd.innerHTML = icoSkip(true, false);
    if (fSet) fSet.textContent = sl(step);
    if (fFit) {
      var fm = FIT_MODES[getFitIndex() % FIT_MODES.length];
      fFit.textContent = fm.label;
    }

    var bp = el("swBoostPill");
    if (bp) {
      if (boost > 0) {
        bp.textContent = boost + "× Hold Boost";
        bp.classList.add("is-on");
      } else {
        bp.classList.remove("is-on");
      }
    }
  }

  function wake() {
    if (!stage) return;
    stage.classList.remove("hide");
    clearTimeout(idleTimer);
    if (isPlaying() && !kind) {
      idleTimer = setTimeout(function () {
        if (!kind && isPlaying()) stage.classList.add("hide");
      }, isFullscreen ? 3400 : 3800);
    }
  }

  function localDelta(dx, dy) { return rot ? [dy, -dx] : [dx, dy]; }

  function rectOf(b) {
    var X = 0, Y = 0, e = b;
    while (e && e !== stage) { X += e.offsetLeft; Y += e.offsetTop; e = e.offsetParent; }
    return { x: X, y: Y, w: b.offsetWidth, h: b.offsetHeight, r: 28 };
  }
  function target() {
    var H = parseFloat(stage.style.height) || 448;
    if (kind === "eps") return { x: 10, y: H - 332, w: W - 20, h: 322, r: 34 };
    if (kind === "set") return { x: W - 362, y: 14, w: 348, h: 112, r: 32 };
    return { x: W - 314, y: H - 368, w: 300, h: 356, r: 32 };
  }
  function place() {
    var to = target();
    for (var k in to) { sp[k] = sp[k] || { p: to[k], v: 0 }; sp[k].to = to[k]; }
  }
  function openSheet(k, btn) {
    if (kind || !isFullscreen) return;
    kind = k; shut = false; pull = 0; src = btn;
    var f = rectOf(btn);
    sp = {};
    for (var a in f) sp[a] = { p: f[a], v: 0 };
    place();
    if (k === "eps") {
      tab = isMovie() ? 1 : 0;
      var T = target();
      for (var tkey in T) sp[tkey] = { p: T[tkey], v: 0, to: T[tkey] };
      sp.q = { p: 0, v: 0, to: 1 };
      stage.classList.add("defocus");
    }
    sh.classList.toggle("clear", k === "eps");
    renderSheet();
    sh.style.display = "block";
    btn.style.visibility = "hidden";
    stage.classList.remove("hide");
    clearTimeout(idleTimer);
    try {
      if (root.Mach && root.Mach.navigation && typeof root.Mach.navigation.pushLayer === "function") {
        root.Mach.navigation.pushLayer("sw-sheet", function () { closeSheet(true); });
      }
    } catch (_) {}
  }
  function closeSheet(fromBack) {
    if (!kind || shut) return;
    shut = true;
    if (kind === "eps") {
      sp.q.to = 0;
      stage.classList.remove("defocus");
    } else if (src) {
      var f = rectOf(src);
      for (var a in f) sp[a].to = f[a];
    }
    if (!fromBack) {
      try {
        if (root.Mach && root.Mach.navigation && typeof root.Mach.navigation.popLayer === "function") {
          root.Mach.navigation.popLayer("sw-sheet");
        }
      } catch (_) {}
    }
  }
  function railItems() { return tab === 1 ? getMovies() : getEpisodes(); }
  function clampRail(v) { return Math.max(0, Math.min(Math.max(0, railItems().length - 1), v)); }
  function updateInfo() {
    var items = railItems();
    var infoEl = el("swInfo");
    if (!infoEl) return;
    if (!items.length) {
      infoEl.innerHTML = "<div><h2>Nothing here yet</h2><p>Browse more titles online to populate this shelf.</p></div>";
      return;
    }
    shown = Math.max(0, Math.min(items.length - 1, Math.round(goal)));
    var item = items[shown];
    var sub = tab === 1
      ? ((item.year ? item.year + " · " : "") + (item.mediaType === "series" ? "Series" : "Feature Film"))
      : ((item.sub || item.synopsis || ("Episode " + (item.episodeNumber || (shown + 1)))));
    infoEl.innerHTML =
      '<div style="min-width:0"><h2>' + String(item.cleanTitle || item.title || ("Episode " + (shown + 1))).replace(/</g, "&lt;") + "</h2>" +
      "<p>" + String(sub).replace(/</g, "&lt;") + "</p></div>" +
      '<button class="sw-chip on" data-sw-play>Play</button>';
  }
  function renderSheet() {
    var chip = function (on, attr, label) { return '<button class="sw-chip ' + (on ? "on" : "") + '" ' + attr + ">" + label + "</button>"; };
    var optRow = function (attr, label, icon) { return '<button class="sw-opt" ' + attr + "><span>" + label + "</span>" + icon + "</button>"; };
    if (kind === "set") {
      IN.innerHTML = '<div class="sw-pad"><h3>Skip length</h3><div class="sw-line">' +
        [5, 10, 30, 60, 300].map(function (v) { return chip(v === step, 'data-sw-step="' + v + '"', sl(v)); }).join("") +
        "</div></div>";
      return;
    }
    if (kind === "opt") {
      var dlLabel = dlState === "busy" ? "Downloading" : dlState === "done" ? "Downloaded" : "Download";
      var fi = getFitIndex() % FIT_MODES.length;
      IN.innerHTML =
        '<div class="sw-pad">' +
          "<h3>Playback speed</h3>" +
          '<div class="sw-line">' + [0.75, 1, 1.5, 2].map(function (v) { return chip(v === speed, 'data-sw-speed="' + v + '"', v + "×"); }).join("") + "</div>" +
          optRow("data-sw-dl", dlLabel, dlState === "busy" ? DOTS : svgIcon(dlState === "done" ? CHECK : "M12 4v11m-5-5 5 5 5-5M5 20h14")) +
          optRow("data-sw-cast", "Cast / Watch Together", svgIcon(CAST)) +
          optRow("data-sw-fit", "Aspect: " + FIT_MODES[fi].label, svgIcon("M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5")) +
          (!isMovie() ? optRow("data-sw-next", "Next episode", svgIcon("M5 5l10 7-10 7zM19 5v14")) : "") +
          optRow("data-sw-restart", "Start over", svgIcon("M4 4v6h6M4.5 10a8 8 0 1 1 0 5")) +
        "</div>";
      return;
    }
    var mv = isMovie();
    if (mv) tab = 1;
    var tabsHtml = mv
      ? '<button class="on" data-sw-tab="1">Movies</button>'
      : '<button class="' + (tab === 0 ? "on" : "") + '" data-sw-tab="0">Episodes</button>' +
        '<button class="' + (tab === 1 ? "on" : "") + '" data-sw-tab="1">Movies</button>';
    var items = railItems();
    var fallbackImg = getItem().bg || getItem().poster || "./public/assets/images/loona-splash-christmas.jpg";
    pos = goal = clampRail(tab === 0 ? getEpIndex() : 0);
    vel = 0; shown = -1;
    var D = getDuration(), t = getCurrentTime(), pct = D > 0 ? Math.min(100, (t / D) * 100) : 0;
    IN.innerHTML =
      '<div class="sw-head">' + tabsHtml + '<button class="x" data-sw-x aria-label="Close">×</button></div>' +
      '<div id="swRail">' +
        items.map(function (it, i) {
          var cachedFrame = (SF.FrameThumb && SF.FrameThumb.getCached)
            ? SF.FrameThumb.getCached((getItem().id || "") + "::" + (it.epKey || ""))
            : "";
          var bg = (cachedFrame || it.thumb || it.bg || it.poster || fallbackImg).replace(/"/g, "");
          var activeBar = (!mv && tab === 0 && i === getEpIndex()) ? '<i><b style="width:' + pct + '%"></b></i>' : "";
          return '<button class="sw-card" data-sw-c="' + i + '" aria-label="' + String(it.cleanTitle || it.title || "").replace(/"/g, "") + '" style="background-image:url(' + bg + ')"><em>' + (i + 1) + "</em>" + activeBar + "</button>";
        }).join("") +
      "</div>" +
      '<div id="swInfo"></div>';
    updateInfo();
  }
  function spring(o, to, k, c, dt) {
    o.v += ((to - o.p) * k - o.v * c) * dt;
    o.p += o.v * dt;
  }
  function physics(dt) {
    if (!kind || !isFullscreen) return;
    var n = 4, h = dt / n, eps = kind === "eps";
    for (var i = 0; i < n; i++) {
      if (eps) {
        spring(sp.q, sp.q.to, 380, 37, h);
        if (!(drag && drag.axis === "x")) {
          vel += ((goal - pos) * 420 - vel * 41) * h;
          pos += vel * h;
        }
      } else {
        spring(sp.x, sp.x.to, 260, 23, h);
        spring(sp.w, sp.w.to, 230, 20, h);
        spring(sp.y, sp.y.to, 190, 19, h);
        spring(sp.h, sp.h.to, 170, 17, h);
        spring(sp.r, sp.r.to, 200, 28, h);
      }
      if (!drag) pull *= Math.exp(-14 * h);
    }
    var st = eps ? 0 : Math.max(-0.05, Math.min(0.05, sp.h.v / 6000));
    var q = Math.max(0, Math.min(1, eps ? sp.q.p : (sp.h.p - (src ? src.offsetHeight : 44)) / (((target().h - (src ? src.offsetHeight : 44))) || 1)));
    sh.style.left = sp.x.p + "px";
    sh.style.top = (sp.y.p + pull + (eps ? (1 - q) * 50 : 0)) + "px";
    sh.style.width = Math.max(40, sp.w.p) + "px";
    sh.style.height = Math.max(40, sp.h.p) + "px";
    sh.style.borderRadius = sp.r.p + "px";
    sh.style.transform = eps ? ("scale(" + (0.94 + 0.06 * q) + ")") : ("scaleY(" + (1 + st) + ") scaleX(" + (1 - st * 0.4) + ")");
    sh.style.opacity = q;
    IN.style.opacity = q;
    focus = eps ? q : 0;
    if (eps) {
      var cards = IN.querySelectorAll(".sw-card");
      cards.forEach(function (c, idx) {
        var o = idx - pos;
        var a = Math.abs(o);
        var sc = Math.max(0.7, 1 - a * 0.14);
        var tx = (W - 220) / 2 + o * 232 - 26;
        c.style.transform = "translate3d(" + tx + "px," + (a * a * 4) + "px,0) scale(" + sc + ")";
        c.style.opacity = Math.max(0, 1 - a * 0.34);
        c.style.zIndex = Math.round(100 - a * 10);
      });
      if (Math.round(goal) !== shown) updateInfo();
    }
    if (shut && q < 0.03) {
      kind = ""; shut = false; focus = 0;
      sh.style.display = "none";
      stage.classList.remove("defocus");
      if (src) { src.style.visibility = ""; src = null; }
      wake();
    }
  }

  function showDownloadBadge() {
    var B = el("swBadge");
    if (!B) return;
    B.innerHTML = dlState === "done" ? svgIcon(CHECK) : DOTS;
    clearTimeout(badgeTimer);
    if (dlState === "done") badgeTimer = setTimeout(function () { B.innerHTML = ""; }, 2000);
  }

  function triggerPlayToggle() {
    if (hooks.onTogglePlay) { hooks.onTogglePlay(); }
    else if (videoEl) {
      if (videoEl.paused) videoEl.play().catch(function () {});
      else videoEl.pause();
    }
    updateUi();
    wake();
  }

  function triggerSeekDelta(deltaSec, tag) {
    if (hooks.onSeekDelta) hooks.onSeekDelta(deltaSec, tag);
    else if (videoEl) {
      var D = getDuration() || 99999;
      videoEl.currentTime = Math.max(0, Math.min(D, videoEl.currentTime + deltaSec));
    }
    updateUi();
    wake();
  }

  function triggerSeekFraction(f) {
    var pct = Math.min(1, Math.max(0, f));
    if (hooks.onSeekFraction) hooks.onSeekFraction(pct);
    else if (videoEl && isFinite(videoEl.duration)) {
      videoEl.currentTime = pct * videoEl.duration;
    }
    updateUi();
  }

  function act(b) {
    if (b.dataset.swStep) { step = +b.dataset.swStep; renderSheet(); updateUi(); return; }
    if (b.dataset.swSpeed) {
      speed = +b.dataset.swSpeed;
      if (hooks.onSpeedChange) hooks.onSpeedChange(speed, false);
      else if (videoEl) videoEl.playbackRate = speed;
      renderSheet();
      return;
    }
    if ("swX" in b.dataset) { closeSheet(); return; }
    if ("swPlay" in b.dataset) { pickRailItem(Math.round(goal)); return; }
    if ("swTab" in b.dataset) { tab = +b.dataset.swTab; renderSheet(); return; }
    if (b.dataset.swC) {
      var i = +b.dataset.swC;
      if (Math.abs(i - pos) < 0.28) pickRailItem(i);
      else goal = clampRail(i);
      return;
    }
    if ("swRestart" in b.dataset) {
      triggerSeekFraction(0);
      if (videoEl && videoEl.paused) triggerPlayToggle();
      closeSheet();
      return;
    }
    if ("swNext" in b.dataset) {
      if (hooks.onNextEpisode) hooks.onNextEpisode();
      closeSheet();
      return;
    }
    if ("swFit" in b.dataset) {
      if (hooks.onCycleFit) hooks.onCycleFit();
      renderSheet();
      updateUi();
      return;
    }
    if ("swCast" in b.dataset) {
      if (SF.CastSheet && SF.CastSheet.open) {
        var ctxObj = (hooks.getShareContext && hooks.getShareContext()) || { item: getItem() };
        SF.CastSheet.open({ theme: "light", getContext: function () { return ctxObj; } });
      }
      closeSheet();
      return;
    }
    if ("swDl" in b.dataset) {
      if (dlState !== "idle") return;
      dlState = "busy"; renderSheet(); showDownloadBadge();
      if (hooks.onDownload) {
        Promise.resolve(hooks.onDownload()).then(function () {
          dlState = "done";
          if (kind === "opt") renderSheet();
          showDownloadBadge();
        }).catch(function () { dlState = "idle"; });
      } else {
        setTimeout(function () { dlState = "done"; if (kind === "opt") renderSheet(); showDownloadBadge(); }, 1200);
      }
    }
  }

  function pickRailItem(i) {
    var items = railItems();
    var targetItem = items[i];
    if (!targetItem) { closeSheet(); return; }
    if (tab === 1) {
      if (targetItem.url) {
        close();
        root.location.href = "./play.html?url=" + encodeURIComponent(targetItem.url) + "&autoplay=1&fs=1";
        return;
      }
    } else if (hooks.onSelectEpisode) {
      hooks.onSelectEpisode(i);
      setTimeout(function () { updateHeader(); updateUi(); }, 150);
    }
    closeSheet();
  }

  function bindEventsOnce() {
    if (initialized) return;
    initialized = true;

    el("swBackPage").onclick = function (e) {
      e.stopPropagation();
      if (isFullscreen) close(false);
      else if (hooks.onBackPage) hooks.onBackPage();
      else if (root.history.length > 1) root.history.back();
      else root.location.href = "./browse.html";
    };

    el("swInlineFsBtn").onclick = function (e) {
      e.stopPropagation();
      open();
    };

    el("swInlinePlay").onclick = function (e) { e.stopPropagation(); triggerPlayToggle(); };
    el("swInlineBack").onclick = function (e) { e.stopPropagation(); triggerSeekDelta(-step, "skip_back"); };
    el("swInlineFwd").onclick = function (e) { e.stopPropagation(); triggerSeekDelta(step, "skip_fwd"); };

    el("swPlay").onclick = function (e) { e.stopPropagation(); triggerPlayToggle(); };
    el("swBack").onclick = function (e) { e.stopPropagation(); triggerSeekDelta(-step, "skip_back"); };
    el("swFwd").onclick = function (e) { e.stopPropagation(); triggerSeekDelta(step, "skip_fwd"); };
    el("swFitQuick").onclick = function (e) {
      e.stopPropagation();
      if (hooks.onCycleFit) hooks.onCycleFit();
      updateUi();
      wake();
    };

    el("swEps").onclick = function (e) { e.stopPropagation(); openSheet("eps", e.currentTarget); };
    el("swSet").onclick = function (e) { e.stopPropagation(); openSheet("set", e.currentTarget); };
    el("swOpt").onclick = function (e) { e.stopPropagation(); openSheet("opt", e.currentTarget); };

    // Scrubbers (Inline + Fullscreen)
    var B = el("swBar");
    B.onpointerdown = function (e) { e.stopPropagation(); B.setPointerCapture(e.pointerId); var r = B.getBoundingClientRect(); triggerSeekFraction(rot ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width); wake(); };
    B.onpointermove = function (e) { if (B.hasPointerCapture(e.pointerId)) { var r = B.getBoundingClientRect(); triggerSeekFraction(rot ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width); } };

    var IB = el("swInlineBarTrack");
    IB.onpointerdown = function (e) { e.stopPropagation(); IB.setPointerCapture(e.pointerId); var r = IB.getBoundingClientRect(); triggerSeekFraction((e.clientX - r.left) / r.width); wake(); };
    IB.onpointermove = function (e) { if (IB.hasPointerCapture(e.pointerId)) { var r = IB.getBoundingClientRect(); triggerSeekFraction((e.clientX - r.left) / r.width); } };

    // Sheet drag physics
    sh.onpointerdown = function (e) {
      drag = { x: e.clientX, y: e.clientY, p: pos, axis: "", el: e.target.closest("button"), lt: e.timeStamp, v: 0, dy: 0 };
      sh.setPointerCapture(e.pointerId);
      vel = 0;
    };
    sh.onpointermove = function (e) {
      if (!drag) return;
      var dxy = localDelta(e.clientX - drag.x, e.clientY - drag.y);
      var dx = dxy[0], dy = dxy[1];
      if (!drag.axis && Math.hypot(dx, dy) > 8) {
        drag.axis = (kind === "eps" && Math.abs(dx) > Math.abs(dy)) ? "x" : "y";
      }
      if (drag.axis === "x") {
        var p = drag.p - dx / 232;
        var c = clampRail(p);
        p = c + (p - c) * 0.3;
        var s = Math.max(0.008, (e.timeStamp - drag.lt) / 1000);
        drag.v = drag.v * 0.25 + ((p - pos) / s) * 0.75;
        pos = p; vel = drag.v; drag.lt = e.timeStamp;
        goal = clampRail(Math.round(p));
      }
      if (drag.axis === "y") {
        var v = kind === "set" ? -dy : dy;
        pull = (v > 0 ? v * 0.6 : v * 0.1) * (kind === "set" ? -1 : 1);
        drag.dy = v;
      }
    };
    sh.onpointerup = sh.onpointercancel = function (e) {
      if (!drag) return;
      var d = drag; drag = null;
      if (d.axis === "x") {
        goal = clampRail(Math.round(pos + (e.timeStamp - d.lt < 90 ? d.v * 0.22 : 0)));
        return;
      }
      if (d.axis === "y") { if (d.dy > 70) closeSheet(); return; }
      if (e.type === "pointerup") {
        if (d.el) act(d.el);
        else if (kind === "eps" && !d.axis) closeSheet();
      }
    };

    // Stage gestures: Vertical Swipe (Left=Brightness, Right=Volume in Fullscreen), Hold 2x/3x/4x boost, Double-Tap +/-10s, Single Tap HUD
    var tapLayer = el("swCanvas");
    var lastTapTime = 0;
    var lastTapSide = "";
    var singleTapTimer = null;

    tapLayer.onpointerdown = function (e) {
      if (hold) return;
      tapLayer.setPointerCapture(e.pointerId);
      swipeGesture = null;
      if (isFullscreen && hooks.onPrepareHardwareSwipe) hooks.onPrepareHardwareSwipe();
      hold = {
        id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, slid: false,
        timer: kind ? 0 : setTimeout(function () {
          if (swipeGesture) return;
          boost = 2;
          if (hooks.onSpeedChange) hooks.onSpeedChange(2, true);
          else if (videoEl) videoEl.playbackRate = 2;
          updateUi();
        }, 330)
      };
    };

    tapLayer.onpointermove = function (e) {
      if (!hold || e.pointerId !== hold.id) return;
      var rawDx = e.clientX - hold.x;
      var rawDy = e.clientY - hold.y;
      var dxy = localDelta(rawDx, rawDy);
      var dx = dxy[0], dy = dxy[1];
      var far = Math.hypot(rawDx, rawDy);

      if (!boost) {
        if (far > 10) {
          clearTimeout(hold.timer);
          hold.moved = true;
        }
        // Fullscreen / landscape vertical swipe: Left = Brightness, Right = Volume
        if (isFullscreen && !kind && !swipeGesture && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.15) {
          var rect = stage.getBoundingClientRect();
          var relX = rot ? ((hold.y - rect.top) / rect.height) : ((hold.x - rect.left) / rect.width);
          var side = relX >= 0.5 ? "volume" : "brightness";
          var curVal = hooks.getHardwarePct ? hooks.getHardwarePct(side) : 70;
          swipeGesture = {
            side: side,
            startLocalY: dy,
            lastClientX: e.clientX,
            lastClientY: e.clientY,
            startVal: curVal,
            spanPx: Math.max(130, (rot ? rect.width : rect.height) * 0.6)
          };
        }
        if (swipeGesture) {
          var deltaLocal = localDelta(e.clientX - hold.x, e.clientY - hold.y)[1];
          var deltaPct = ((swipeGesture.startLocalY - deltaLocal) / swipeGesture.spanPx) * 100;
          if (hooks.onHardwareSwipe) hooks.onHardwareSwipe(swipeGesture.side, swipeGesture.startVal + deltaPct);
        }
        return;
      }

      if (Math.abs(dx) < 28 && !hold.slid) return;
      hold.slid = true;
      var r = tapLayer.getBoundingClientRect();
      var f = rot ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
      var nextBoost = ((f < 0.16 || f > 0.84) && Math.abs(dx) > 60) ? 4 : (f > 0.32 && f < 0.68) ? 3 : 2;
      if (nextBoost !== boost) {
        boost = nextBoost;
        if (hooks.onSpeedChange) hooks.onSpeedChange(boost, true);
        else if (videoEl) videoEl.playbackRate = boost;
        updateUi();
      }
    };

    tapLayer.onpointerup = tapLayer.onpointercancel = function (e) {
      if (!hold || e.pointerId !== hold.id) return;
      clearTimeout(hold.timer);
      if (swipeGesture) {
        var finSide = swipeGesture.side;
        swipeGesture = null;
        hold = null;
        if (hooks.onHardwareSwipeEnd) hooks.onHardwareSwipeEnd(finSide);
        return;
      }
      var wasTap = !boost && !hold.moved && e.type === "pointerup";
      var downX = hold.x, downY = hold.y;
      if (boost > 0) {
        boost = 0;
        if (hooks.onSpeedChange) hooks.onSpeedChange(speed, true);
        else if (videoEl) videoEl.playbackRate = speed;
        updateUi();
      }
      hold = null;
      if (!wasTap) return;
      if (kind) { closeSheet(); return; }

      var r = tapLayer.getBoundingClientRect();
      var relX = rot ? ((downY - r.top) / r.height) : ((downX - r.left) / r.width);
      var tapSide = relX < 0.4 ? "left" : (relX > 0.6 ? "right" : "center");
      var now = Date.now();
      if (tapSide !== "center" && now - lastTapTime < 300 && lastTapSide === tapSide) {
        clearTimeout(singleTapTimer);
        lastTapTime = 0;
        triggerSeekDelta(tapSide === "left" ? -step : step, tapSide === "left" ? "dt_back" : "dt_fwd");
        if (hooks.onDoubleTapBadge) hooks.onDoubleTapBadge(tapSide);
        return;
      }
      lastTapTime = now;
      lastTapSide = tapSide;
      clearTimeout(singleTapTimer);
      singleTapTimer = setTimeout(function () {
        if (stage.classList.contains("hide")) wake();
        else stage.classList.add("hide");
      }, 240);
    };

    tapLayer.oncontextmenu = function (e) { e.preventDefault(); };
    stage.addEventListener("pointerdown", function (e) { if (e.target !== tapLayer) wake(); });
    root.addEventListener("resize", fit);
    root.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (kind) closeSheet();
        else if (isFullscreen) close(false);
      }
      if (e.key === " " && e.target.tagName !== "INPUT") { e.preventDefault(); triggerPlayToggle(); }
    });
  }

  function loop(n) {
    if (!isFullscreen) return;
    var dt = Math.min((n - lastTime) / 1000, 0.033);
    lastTime = n;
    physics(dt);
    if (isPlaying() || boost > 0) {
      if (kind !== "eps") drawAmbient();
      updateUi();
    }
    rafId = requestAnimationFrame(loop);
  }

  function init(opts) {
    ensureSvgFilter();
    hooks = opts || {};
    playerRoot = el("swPlayerRoot");
    stage = el("swStage");
    canvas = el("swCanvas");
    ctx = canvas ? canvas.getContext("2d") : null;
    videoEl = hooks.videoEl || el("playVideo");
    sh = el("swSheet");
    IN = el("swIn");
    offCanvas = document.createElement("canvas");
    offCtx = offCanvas.getContext("2d");
    bindEventsOnce();
    updateHeader();
    updateUi();
    fit();
    wake();
  }

  async function open(opts) {
    if (!initialized) init(opts);
    else if (opts) hooks = Object.assign({}, hooks, opts);
    if (isFullscreen) return;
    isFullscreen = true;
    kind = ""; shut = false; focus = 0;
    playerRoot.classList.remove("sw-inline");
    playerRoot.classList.add("is-fullscreen");
    document.body.classList.add("is-player-fullscreen");
    if (hooks.onFullscreenChange) hooks.onFullscreenChange(true);

    try {
      if (root.Mach && root.Mach.display) {
        if (typeof root.Mach.display.enterFullscreen === "function") {
          await root.Mach.display.enterFullscreen({ orientation: "sensorLandscape", drawUnderStatusBar: true });
        }
        if (typeof root.Mach.display.setOrientation === "function") {
          await root.Mach.display.setOrientation("landscape");
        }
      } else if (playerRoot.requestFullscreen) {
        await playerRoot.requestFullscreen();
      } else if (playerRoot.webkitRequestFullscreen) {
        playerRoot.webkitRequestFullscreen();
      }
      if (!isMachNativeApk() && root.screen && root.screen.orientation && root.screen.orientation.lock) {
        await root.screen.orientation.lock("landscape");
      }
    } catch (_) {}

    try {
      if (root.Mach && root.Mach.navigation && typeof root.Mach.navigation.pushLayer === "function") {
        root.Mach.navigation.pushLayer("sw-player", function () { close(true); });
      }
    } catch (_) {}

    updateHeader();
    updateUi();
    setTimeout(fit, 60);
    fit();
    wake();
    lastTime = performance.now();
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  }

  async function close(fromBack) {
    if (!isFullscreen) return;
    if (kind) closeSheet(true);
    isFullscreen = false;
    cancelAnimationFrame(rafId);
    clearTimeout(idleTimer);
    kind = ""; shut = false; focus = 0;
    playerRoot.classList.remove("is-fullscreen");
    playerRoot.classList.add("sw-inline");
    document.body.classList.remove("is-player-fullscreen");
    stage.classList.remove("defocus", "hide");
    if (sh) sh.style.display = "none";
    if (src) { src.style.visibility = ""; src = null; }

    try {
      if (root.Mach && root.Mach.display) {
        if (typeof root.Mach.display.exitFullscreen === "function") await root.Mach.display.exitFullscreen();
        if (typeof root.Mach.display.setOrientation === "function") await root.Mach.display.setOrientation("portrait");
        if (typeof root.Mach.display.setDrawUnderStatusBar === "function") await root.Mach.display.setDrawUnderStatusBar(true);
      }
      if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
      if (root.screen && root.screen.orientation && root.screen.orientation.unlock) root.screen.orientation.unlock();
    } catch (_) {}

    if (!fromBack) {
      try {
        if (root.Mach && root.Mach.navigation && typeof root.Mach.navigation.popLayer === "function") {
          root.Mach.navigation.popLayer("sw-player");
        }
      } catch (_) {}
    }

    fit();
    updateUi();
    wake();
    if (hooks.onFullscreenChange) hooks.onFullscreenChange(false);
    if (hooks.onExit) hooks.onExit();
  }

  SF.StillwaterPlayer = {
    init: init,
    open: open,
    close: close,
    isOpen: function () { return isFullscreen; },
    isFullscreen: function () { return isFullscreen; },
    refresh: function () {
      if (!initialized) return;
      updateHeader();
      updateUi();
    },
    setSpeed: function (v) { speed = Number(v) || 1; updateUi(); },
    setDlState: function (st) { dlState = st || "idle"; if (kind === "opt") renderSheet(); },
    wake: wake
  };
})(window);
