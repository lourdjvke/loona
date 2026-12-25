/**
 * Loona Stillwater Fullscreen Player
 * - Exact borderless frosted glass + fractal noise grain + #swLens defocus filter
 * - Exact spring physics loop, horizontal momentum card rail, swipe-to-dismiss sheets
 * - Real <video> playback seamlessly mounted inside #swStage + ambient canvas fallback
 * - Adaptive tabs: hides "Episodes" tab completely when playing a standalone movie
 * - Hold anywhere on stage for 2x / 3x / 4x speed boost
 * - Reuses StreamFlix.CastSheet (tap=invite, long-press=multi-select group request)
 * - Wired to Mach.navigation.pushLayer/popLayer for Android hardware Back
 */
(function (root) {
  'use strict';
  var SF = (root.StreamFlix = root.StreamFlix || {});
  var overlay = null;
  var stage = null;
  var canvas = null;
  var ctx = null;
  var videoSlot = null;
  var sh = null;
  var IN = null;
  var offCanvas = null;
  var offCtx = null;

  var isOpen = false;
  var rafId = 0;
  var lastTime = 0;
  var W = 968, K = 1, rot = false;
  var kind = '', tab = 0, pos = 0, vel = 0, goal = 0, drag = null, shut = false, sp = {}, pull = 0, src = null;
  var focus = 0, shown = -1;
  var step = 10, speed = 1, idleTimer = 0, badgeTimer = 0;
  var boost = 0, hold = null;
  var fitMode = 0; // 0=contain, 1=cover, 2=fill
  var ambientT = 0;
  var videoEl = null;
  var originalParent = null;
  var originalNext = null;
  var hooks = {};
  var dlState = 'idle'; // idle | busy | done

  function getItem() { return (hooks.getItem && hooks.getItem()) || {}; }
  function isMovie() {
    var it = getItem();
    if (it.mediaType === 'movie') return true;
    var eps = getEpisodes();
    return eps.length <= 1;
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
    return typeof hooks.getEpisodeIndex === 'function' ? (Number(hooks.getEpisodeIndex()) || 0) : 0;
  }
  function getCurrentTime() { return videoEl ? (Number(videoEl.currentTime) || 0) : ambientT; }
  function getDuration() {
    if (videoEl && isFinite(videoEl.duration) && videoEl.duration > 0) return videoEl.duration;
    return 1500;
  }
  function isPlaying() { return videoEl ? !videoEl.paused : true; }

  function ensureSvgFilter() {
    if (document.getElementById('swLens')) return;
    var holder = document.createElement('div');
    holder.innerHTML = '<svg width="0" height="0" style="position:absolute;pointer-events:none" aria-hidden="true"><filter id="swLens"><feConvolveMatrix order="7" kernelMatrix="0 0 1 1 1 0 0 0 1 1 1 1 1 0 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 0 1 1 1 1 1 0 0 0 1 1 1 0 0" divisor="37" edgeMode="none"/></filter></svg>';
    document.body.appendChild(holder.firstChild);
  }

  function ensureDom() {
    if (overlay) return;
    ensureSvgFilter();
    overlay = document.createElement('div');
    overlay.className = 'sw-overlay';
    overlay.id = 'loonaStillwaterOverlay';
    overlay.innerHTML =
      '<main id="swStage">' +
        '<canvas id="swCanvas" aria-label="Video stage"></canvas>' +
        '<div id="swVideoSlot"></div>' +
        '<div id="swScrim"></div>' +
        '<div id="swBoostPill">2×</div>' +
        '<button class="sw-ui sw-glass sw-round" id="swBackPage" aria-label="Exit fullscreen">' +
          '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>' +
        '</button>' +
        '<div class="sw-ui sw-title-wrap">' +
          '<h1 id="swTitle">Loona</h1>' +
          '<p id="swMeta"></p>' +
        '</div>' +
        '<button class="sw-ui sw-glass sw-round" id="swSet" aria-label="Skip length">10s</button>' +
        '<div class="sw-ui sw-mid">' +
          '<div id="swTime">00:00</div>' +
          '<p id="swEnds"></p>' +
          '<div id="swBar" role="slider" tabindex="0" aria-label="Seek"><div><i></i></div></div>' +
        '</div>' +
        '<button class="sw-ui sw-glass" id="swEps" style="position:absolute"><span class="sw-th"></span><span id="swEpsLabel">Episodes</span></button>' +
        '<div class="sw-ui sw-right">' +
          '<button class="sw-glass sw-round" id="swBack" aria-label="Rewind"></button>' +
          '<button class="sw-glass sw-round" id="swPlay" aria-label="Play or pause"></button>' +
          '<button class="sw-glass sw-round" id="swFwd" aria-label="Forward"></button>' +
          '<button class="sw-glass" id="swOpt">Options<span id="swBadge" aria-live="polite"></span></button>' +
        '</div>' +
        '<div class="sw-glass sw-sheet" id="swSheet" role="dialog"><div class="sw-in" id="swIn"></div></div>' +
      '</main>';
    document.body.appendChild(overlay);
    stage = overlay.querySelector('#swStage');
    canvas = overlay.querySelector('#swCanvas');
    ctx = canvas.getContext('2d');
    videoSlot = overlay.querySelector('#swVideoSlot');
    sh = overlay.querySelector('#swSheet');
    IN = overlay.querySelector('#swIn');
    offCanvas = document.createElement('canvas');
    offCtx = offCanvas.getContext('2d');
    bindEvents();
  }

  function fit() {
    if (!isOpen || !stage) return;
    var vw = window.innerWidth, vh = window.innerHeight;
    rot = vh > vw;
    var w = rot ? vh : vw, h = rot ? vw : vh;
    var k = Math.min(h / 448, w / 760);
    W = w / k; K = k;
    stage.style.width = W + 'px';
    stage.style.height = (h / k) + 'px';
    stage.style.transform = 'translate(-50%,-50%) rotate(' + (rot ? 90 : 0) + 'deg) scale(' + k + ')';
    var H = h / k, d = Math.min((window.devicePixelRatio || 1) * k, 2.5);
    canvas.width = Math.round(W * d);
    canvas.height = Math.round(H * d);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    drawAmbient();
    if (kind) place();
  }

  function scene(g, w, h, o, hue) {
    function layer(base, amp, f, off, color, trees) {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(0, h + 200);
      for (var i = 0; i <= w + 4; i += 8) {
        var u = (i + off) * f;
        var y = base + Math.sin(u) * amp + Math.sin(u * 2.3 + 1) * amp * .45;
        if (trees) y -= Math.abs(Math.sin((i + off) * .71)) * trees * (.5 + .5 * Math.sin((i + off) * .13));
        g.lineTo(i, y);
      }
      g.lineTo(w + 4, h + 200);
      g.fill();
    }
    g.filter = 'hue-rotate(' + (hue || 0) + 'deg)';
    var gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#132122');
    gr.addColorStop(0.55, '#1d322e');
    gr.addColorStop(1, '#31443c');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    var sx = w * .26, sy = 155;
    var sg = g.createRadialGradient(sx, sy, 12, sx, sy, 130);
    sg.addColorStop(0, 'rgba(229, 9, 20, 0.24)');
    sg.addColorStop(0.55, 'rgba(255, 224, 196, 0.14)');
    sg.addColorStop(1, 'rgba(255, 224, 196, 0)');
    g.fillStyle = sg;
    g.fillRect(sx - 130, sy - 130, 260, 260);
    layer(248, 17, .016, o * .3 + 90, '#1a2b29');
    layer(286, 12, .019, o * .6, '#172522', 6);
    layer(336, 15, .009, o * 1.4 + 260, '#13201d', 10);
    layer(392, 16, .012, o * 2.5 + 40, '#0e1715', 14);
    g.filter = 'none';
  }

  function drawAmbient() {
    if (!ctx || !stage) return;
    var H = Math.max(448, parseFloat(stage.style.height) || 448);
    var hasFrame = videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0;
    if (hasFrame) {
      if (focus > 0.01) {
        ctx.fillStyle = '#0d1412';
        ctx.fillRect(0, 0, W, H);
      }
      return;
    }
    var hue = (getEpIndex() * -18) % 60;
    if (focus < 0.01) {
      scene(ctx, W, H, ambientT * 4, hue);
      return;
    }
    if (offCanvas.width !== Math.round(W / 2)) {
      offCanvas.width = Math.round(W / 2);
      offCanvas.height = Math.round(H / 2);
    }
    offCtx.setTransform(.5, 0, 0, .5, 0, 0);
    scene(offCtx, W, H, ambientT * 4, hue);
    var R = 8 * focus;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.drawImage(offCanvas, -R, -R, W + 2 * R, H + 2 * R);
    ctx.fillStyle = 'rgba(18, 28, 24, ' + (0.28 * focus) + ')';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function mm(s) {
    var sec = Math.max(0, Math.floor(s || 0));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var r = sec % 60;
    if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }
  function sl(v) { return v < 60 ? v + 's' : (v / 60) + 'm'; }
  function icoSkip(f) {
    return '<svg viewBox="0 0 24 24"' + (f ? ' style="transform:scaleX(-1)"' : '') + '><path d="M4 4v6h6M4.5 10a8 8 0 1 1 0 5"/></svg>';
  }
  function svg(d) { return '<svg viewBox="0 0 24 24"><path d="' + d + '"/></svg>'; }
  var DOTS = '<span class="sw-chase" role="img" aria-label="Working"><i></i><i></i><i></i></span>';
  var CHECK = 'M5 13l4 4L19 7';
  var CAST = 'M3 8V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-6M3 12a7 7 0 0 1 7 7M3 16a3 3 0 0 1 3 3M3 19h.01';

  function updateHeader() {
    var it = getItem();
    var eps = getEpisodes();
    var idx = getEpIndex();
    var mv = isMovie();
    var titleEl = overlay.querySelector('#swTitle');
    var metaEl = overlay.querySelector('#swMeta');
    titleEl.textContent = it.cleanTitle || it.displayTitle || it.title || 'Loona';
    if (mv) {
      metaEl.textContent = (it.year ? it.year + ' · ' : '') + 'Feature Film';
      overlay.querySelector('#swEpsLabel').textContent = 'Movies';
    } else {
      var epObj = eps[idx] || {};
      metaEl.textContent = 'Season ' + (epObj.season || (hooks.getSeason ? hooks.getSeason() : 1)) + ', Episode ' + (epObj.episodeNumber || (idx + 1)) + (epObj.title ? ': ' + epObj.title : '');
      overlay.querySelector('#swEpsLabel').textContent = 'Episodes';
    }
    var thumbsWrap = overlay.querySelector('.sw-th');
    var pool = mv ? getMovies() : eps;
    var fallback = it.bg || it.poster || './public/assets/images/loona-splash-christmas.jpg';
    thumbsWrap.innerHTML = [0, 1, 2].map(function (offset) {
      var entry = pool.length ? pool[(idx + offset) % pool.length] : null;
      var img = (entry && (entry.thumb || entry.bg || entry.poster)) || fallback;
      return '<b style="background-image:url(' + img.replace(/"/g, '') + ')"></b>';
    }).join('');
  }

  function updateUi() {
    if (!overlay) return;
    var D = getDuration(), t = Math.min(D, Math.max(0, getCurrentTime()));
    var left = Math.max(0, D - t);
    overlay.querySelector('#swTime').textContent = mm(Math.ceil(left));
    var effSpeed = boost || speed || 1;
    overlay.querySelector('#swEnds').textContent = 'left · ends ' + new Date(Date.now() + (left / effSpeed) * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    overlay.querySelector('#swBar i').style.width = (D > 0 ? (t / D) * 100 : 0) + '%';
    var playBtn = overlay.querySelector('#swPlay');
    var playing = isPlaying();
    playBtn.innerHTML = '<svg viewBox="0 0 24 24" style="fill:currentColor;stroke:none"><path d="' + (playing ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M8 5l11 7-11 7z') + '"/></svg>';
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    overlay.querySelector('#swSet').textContent = sl(step);
    overlay.querySelector('#swBack').innerHTML = icoSkip(false);
    overlay.querySelector('#swFwd').innerHTML = icoSkip(true);
    var bp = overlay.querySelector('#swBoostPill');
    if (boost > 0) {
      bp.textContent = boost + '× Hold Boost';
      bp.classList.add('is-on');
    } else {
      bp.classList.remove('is-on');
    }
  }

  function rectOf(el) {
    var X = 0, Y = 0, e = el;
    while (e && e !== stage) {
      X += e.offsetLeft;
      Y += e.offsetTop;
      e = e.offsetParent;
    }
    return { x: X, y: Y, w: el.offsetWidth, h: el.offsetHeight, r: 28 };
  }
  function target() {
    var H = parseFloat(stage.style.height) || 448;
    if (kind === 'eps') return { x: 10, y: H - 332, w: W - 20, h: 322, r: 34 };
    if (kind === 'set') return { x: W - 362, y: 14, w: 348, h: 112, r: 32 };
    return { x: W - 314, y: H - 356, w: 300, h: 344, r: 32 };
  }
  function place() {
    var to = target();
    for (var k in to) {
      sp[k] = sp[k] || { p: to[k], v: 0 };
      sp[k].to = to[k];
    }
  }
  function openSheet(k, btn) {
    if (kind) return;
    kind = k; shut = false; pull = 0; src = btn;
    var f = rectOf(btn);
    sp = {};
    for (var a in f) sp[a] = { p: f[a], v: 0 };
    place();
    if (k === 'eps') {
      tab = isMovie() ? 1 : 0;
      var T = target();
      for (var tkey in T) sp[tkey] = { p: T[tkey], v: 0, to: T[tkey] };
      sp.q = { p: 0, v: 0, to: 1 };
      stage.classList.add('defocus');
    }
    sh.classList.toggle('clear', k === 'eps');
    renderSheet();
    sh.style.display = 'block';
    btn.style.visibility = 'hidden';
    stage.classList.remove('hide');
    clearTimeout(idleTimer);
    try {
      if (root.Mach && root.Mach.navigation && typeof root.Mach.navigation.pushLayer === 'function') {
        root.Mach.navigation.pushLayer('sw-sheet', function () { closeSheet(true); });
      }
    } catch (_) {}
  }
  function closeSheet(fromBack) {
    if (!kind || shut) return;
    shut = true;
    if (kind === 'eps') {
      sp.q.to = 0;
      stage.classList.remove('defocus');
    } else {
      var f = rectOf(src);
      for (var a in f) sp[a].to = f[a];
    }
    if (!fromBack) {
      try {
        if (root.Mach && root.Mach.navigation && typeof root.Mach.navigation.popLayer === 'function') {
          root.Mach.navigation.popLayer('sw-sheet');
        }
      } catch (_) {}
    }
  }

  function railItems() {
    return tab === 1 ? getMovies() : getEpisodes();
  }
  function clampRail(v) {
    var len = railItems().length;
    return Math.max(0, Math.min(Math.max(0, len - 1), v));
  }
  function updateInfo() {
    var items = railItems();
    var infoEl = overlay.querySelector('#swInfo');
    if (!infoEl) return;
    if (!items.length) {
      infoEl.innerHTML = '<div><h2>Nothing here yet</h2><p>Browse more titles online to populate this shelf.</p></div>';
      return;
    }
    shown = Math.max(0, Math.min(items.length - 1, Math.round(goal)));
    var item = items[shown];
    var sub = tab === 1
      ? ((item.year ? item.year + ' · ' : '') + (item.mediaType === 'series' ? 'Series' : 'Feature Film'))
      : ((item.synopsis || ('Episode ' + (item.episodeNumber || (shown + 1)))));
    infoEl.innerHTML =
      '<div style="min-width:0"><h2>' + String(item.cleanTitle || item.title || ('Item ' + (shown + 1))).replace(/</g, '&lt;') + '</h2>' +
      '<p>' + String(sub).replace(/</g, '&lt;') + '</p></div>' +
      '<button class="sw-chip on" data-sw-play>Play</button>';
  }

  function renderSheet() {
    var chip = function (on, attr, label) { return '<button class="sw-chip ' + (on ? 'on' : '') + '" ' + attr + '>' + label + '</button>'; };
    var optRow = function (attr, label, icon) { return '<button class="sw-opt" ' + attr + '><span>' + label + '</span>' + icon + '</button>'; };
    if (kind === 'set') {
      IN.innerHTML = '<div class="sw-pad"><h3>Skip length</h3><div class="sw-line">' +
        [5, 10, 30, 60, 300].map(function (v) { return chip(v === step, 'data-sw-step="' + v + '"', sl(v)); }).join('') +
        '</div></div>';
      return;
    }
    if (kind === 'opt') {
      var dlLabel = dlState === 'busy' ? 'Downloading' : dlState === 'done' ? 'Downloaded' : 'Download';
      var fitLabel = ['Fit', 'Fill / Zoom', 'Stretch'][fitMode];
      IN.innerHTML =
        '<div class="sw-pad">' +
          '<h3>Playback speed</h3>' +
          '<div class="sw-line">' + [0.75, 1, 1.5, 2].map(function (v) { return chip(v === speed, 'data-sw-speed="' + v + '"', v + '×'); }).join('') + '</div>' +
          optRow('data-sw-dl', dlLabel, dlState === 'busy' ? DOTS : svg(dlState === 'done' ? CHECK : 'M12 4v11m-5-5 5 5 5-5M5 20h14')) +
          optRow('data-sw-cast', 'Cast / Watch Together', svg(CAST)) +
          optRow('data-sw-fit', 'Aspect: ' + fitLabel, svg('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5')) +
          (!isMovie() ? optRow('data-sw-next', 'Next episode', svg('M5 5l10 7-10 7zM19 5v14')) : '') +
          optRow('data-sw-restart', 'Start over', svg('M4 4v6h6M4.5 10a8 8 0 1 1 0 5')) +
        '</div>';
      return;
    }
    // Adaptive Episodes / Movies shelf — HIDE Episodes tab completely for standalone movies!
    var mv = isMovie();
    if (mv) tab = 1;
    var tabsHtml = mv
      ? '<button class="on" data-sw-tab="1">Movies</button>'
      : '<button class="' + (tab === 0 ? 'on' : '') + '" data-sw-tab="0">Episodes</button>' +
        '<button class="' + (tab === 1 ? 'on' : '') + '" data-sw-tab="1">Movies</button>';
    var items = railItems();
    var fallbackImg = getItem().bg || getItem().poster || './public/assets/images/loona-splash-christmas.jpg';
    pos = goal = clampRail(tab === 0 ? getEpIndex() : 0);
    vel = 0; shown = -1;
    var D = getDuration(), t = getCurrentTime(), pct = D > 0 ? Math.min(100, (t / D) * 100) : 0;
    IN.innerHTML =
      '<div class="sw-head">' + tabsHtml + '<button class="x" data-sw-x aria-label="Close">×</button></div>' +
      '<div id="swRail">' +
        items.map(function (it, i) {
          var bg = (it.thumb || it.bg || it.poster || fallbackImg).replace(/"/g, '');
          var activeBar = (!mv && tab === 0 && i === getEpIndex()) ? '<i><b style="width:' + pct + '%"></b></i>' : '';
          return '<button class="sw-card" data-sw-c="' + i + '" aria-label="' + String(it.cleanTitle || it.title || '').replace(/"/g, '') + '" style="background-image:url(' + bg + ')"><em>' + (i + 1) + '</em>' + activeBar + '</button>';
        }).join('') +
      '</div>' +
      '<div id="swInfo"></div>';
    updateInfo();
  }

  function spring(o, to, k, c, dt) {
    o.v += ((to - o.p) * k - o.v * c) * dt;
    o.p += o.v * dt;
  }

  function physics(dt) {
    if (!kind) return;
    var n = 4, h = dt / n, eps = kind === 'eps';
    for (var i = 0; i < n; i++) {
      if (eps) {
        spring(sp.q, sp.q.to, 380, 37, h);
        if (!(drag && drag.axis === 'x')) {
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
    var q = Math.max(0, Math.min(1, eps ? sp.q.p : (sp.h.p - src.offsetHeight) / ((target().h - src.offsetHeight) || 1)));
    sh.style.left = sp.x.p + 'px';
    sh.style.top = (sp.y.p + pull + (eps ? (1 - q) * 50 : 0)) + 'px';
    sh.style.width = Math.max(40, sp.w.p) + 'px';
    sh.style.height = Math.max(40, sp.h.p) + 'px';
    sh.style.borderRadius = sp.r.p + 'px';
    sh.style.transform = eps ? 'none' : ('scale(' + (1 - st - pull / 2500) + ',' + (1 + st + pull / 1200) + ')');
    IN.style.opacity = eps ? q : shut ? (q * q * q) : (q * q);
    if (eps) {
      focus = q;
      drawAmbient();
      var cards = overlay.querySelectorAll('.sw-card');
      cards.forEach(function (c, idx) {
        var d = idx - pos;
        var f = Math.max(0, 1 - Math.abs(d));
        var X = d * 232 + Math.max(0, Math.min(1, d)) * 34;
        c.style.transform = 'translateX(' + X + 'px) scale(' + (1 + f * 0.14) + ')';
        c.style.opacity = d < 0 ? Math.max(0, 1 + d * 1.6) : 1;
      });
      if (Math.round(goal) !== shown) updateInfo();
    }
    if (shut && (eps ? q < 0.02 : Math.abs(sp.h.p - sp.h.to) < 6 && Math.abs(sp.w.p - sp.w.to) < 8)) {
      sh.style.display = 'none';
      if (src) src.style.visibility = '';
      kind = '';
      if (eps) { focus = 0; drawAmbient(); }
      wake();
    }
  }

  function wake() {
    if (!stage) return;
    stage.classList.remove('hide');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      if (isPlaying() && !kind && !(SF.CastSheet && SF.CastSheet.isOpen())) {
        stage.classList.add('hide');
      }
    }, 4500);
  }

  function localDelta(dx, dy) { return rot ? [dy / K, -dx / K] : [dx / K, dy / K]; }

  function setSpeed(s) {
    speed = s;
    if (videoEl) videoEl.playbackRate = boost || speed;
    if (hooks.onSpeed) hooks.onSpeed(s);
    updateUi();
  }

  function act(b) {
    var d = b.dataset;
    if ('swX' in d) closeSheet();
    else if (d.swTab !== undefined) { tab = +d.swTab; renderSheet(); }
    else if (d.swC !== undefined) {
      var ci = +d.swC;
      if (ci === Math.round(goal)) playSelected(ci);
      else goal = ci;
    } else if ('swPlay' in d) playSelected(Math.round(goal));
    else if (d.swStep !== undefined) { step = +d.swStep; updateUi(); renderSheet(); closeSheet(); }
    else if (d.swSpeed !== undefined) { setSpeed(+d.swSpeed); renderSheet(); }
    else if ('swDl' in d) {
      dlState = 'busy';
      renderSheet();
      overlay.querySelector('#swBadge').innerHTML = DOTS;
      Promise.resolve(hooks.onDownload ? hooks.onDownload() : null).then(function () {
        dlState = 'done';
        clearTimeout(badgeTimer);
        overlay.querySelector('#swBadge').innerHTML = svg(CHECK);
        badgeTimer = setTimeout(function () { overlay.querySelector('#swBadge').innerHTML = ''; }, 2400);
        if (kind === 'opt' && !shut) renderSheet();
      }).catch(function () {
        dlState = 'idle';
        overlay.querySelector('#swBadge').innerHTML = '';
        if (kind === 'opt' && !shut) renderSheet();
      });
    } else if ('swCast' in d) {
      closeSheet();
      if (SF.CastSheet) {
        SF.CastSheet.open({
          theme: 'dark',
          getContext: function () { return hooks.getShareContext ? hooks.getShareContext() : { item: getItem() }; }
        });
      }
    } else if ('swFit' in d) {
      fitMode = (fitMode + 1) % 3;
      videoSlot.classList.toggle('is-cover', fitMode === 1);
      videoSlot.classList.toggle('is-fill', fitMode === 2);
      renderSheet();
    } else if ('swNext' in d) {
      if (hooks.onNextEpisode) hooks.onNextEpisode();
      setTimeout(function () { updateHeader(); updateUi(); }, 120);
      closeSheet();
    } else if ('swRestart' in d) {
      if (videoEl) { videoEl.currentTime = 0; videoEl.play().catch(function () {}); }
      ambientT = 0;
      updateUi();
      closeSheet();
    }
  }

  function playSelected(i) {
    var items = railItems();
    var targetItem = items[i];
    if (!targetItem) { closeSheet(); return; }
    if (tab === 1) {
      if (targetItem.url) {
        close();
        window.location.href = './play.html?url=' + encodeURIComponent(targetItem.url) + '&autoplay=1&fs=1';
        return;
      }
    } else if (hooks.onSelectEpisode) {
      hooks.onSelectEpisode(i);
      setTimeout(function () { updateHeader(); updateUi(); }, 150);
    }
    closeSheet();
  }

  function seekEvent(e) {
    var B = overlay.querySelector('#swBar');
    var r = B.getBoundingClientRect();
    var f = rot ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    var pct = Math.min(1, Math.max(0, f));
    var D = getDuration();
    if (videoEl && D > 0) videoEl.currentTime = pct * D;
    ambientT = pct * D;
    updateUi();
  }

  function bindEvents() {
    overlay.querySelector('#swBackPage').onclick = function () { close(); };
    overlay.querySelector('#swEps').onclick = function (e) { openSheet('eps', e.currentTarget); };
    overlay.querySelector('#swSet').onclick = function (e) { openSheet('set', e.currentTarget); };
    overlay.querySelector('#swOpt').onclick = function (e) { openSheet('opt', e.currentTarget); };
    overlay.querySelector('#swPlay').onclick = function () {
      if (videoEl) {
        if (videoEl.paused) videoEl.play().catch(function () {});
        else videoEl.pause();
      }
      updateUi(); wake();
    };
    overlay.querySelector('#swBack').onclick = function () {
      if (videoEl) videoEl.currentTime = Math.max(0, videoEl.currentTime - step);
      updateUi(); wake();
    };
    overlay.querySelector('#swFwd').onclick = function () {
      if (videoEl) videoEl.currentTime = Math.min(getDuration(), videoEl.currentTime + step);
      updateUi(); wake();
    };

    var B = overlay.querySelector('#swBar');
    B.onpointerdown = function (e) { B.setPointerCapture(e.pointerId); seekEvent(e); wake(); };
    B.onpointermove = function (e) { if (B.hasPointerCapture(e.pointerId)) seekEvent(e); };

    sh.onpointerdown = function (e) {
      drag = { x: e.clientX, y: e.clientY, p: pos, axis: '', el: e.target.closest('button'), lt: e.timeStamp, v: 0, dy: 0 };
      sh.setPointerCapture(e.pointerId);
      vel = 0;
    };
    sh.onpointermove = function (e) {
      if (!drag) return;
      var dxy = localDelta(e.clientX - drag.x, e.clientY - drag.y);
      var dx = dxy[0], dy = dxy[1];
      if (!drag.axis && Math.hypot(dx, dy) > 8) {
        drag.axis = (kind === 'eps' && Math.abs(dx) > Math.abs(dy)) ? 'x' : 'y';
      }
      if (drag.axis === 'x') {
        var p = drag.p - dx / 232;
        var c = clampRail(p);
        p = c + (p - c) * 0.3;
        var s = Math.max(0.008, (e.timeStamp - drag.lt) / 1000);
        drag.v = drag.v * 0.25 + ((p - pos) / s) * 0.75;
        pos = p; vel = drag.v; drag.lt = e.timeStamp;
        goal = clampRail(Math.round(p));
      }
      if (drag.axis === 'y') {
        var v = kind === 'set' ? -dy : dy;
        pull = (v > 0 ? v * 0.6 : v * 0.1) * (kind === 'set' ? -1 : 1);
        drag.dy = v;
      }
    };
    sh.onpointerup = sh.onpointercancel = function (e) {
      if (!drag) return;
      var d = drag; drag = null;
      if (d.axis === 'x') {
        goal = clampRail(Math.round(pos + (e.timeStamp - d.lt < 90 ? d.v * 0.22 : 0)));
        return;
      }
      if (d.axis === 'y') {
        if (d.dy > 70) closeSheet();
        return;
      }
      if (e.type === 'pointerup') {
        if (d.el) act(d.el);
        else if (kind === 'eps' && !d.axis) closeSheet();
      }
    };

    // Hold-to-2x / 3x / 4x speed boost on stage canvas
    var tapLayer = overlay.querySelector('#swCanvas');
    tapLayer.onpointerdown = function (e) {
      if (hold) return;
      tapLayer.setPointerCapture(e.pointerId);
      hold = {
        id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, slid: false,
        timer: kind ? 0 : setTimeout(function () {
          boost = 2;
          if (videoEl) videoEl.playbackRate = 2;
          updateUi();
        }, 350)
      };
    };
    tapLayer.onpointermove = function (e) {
      if (!hold || e.pointerId !== hold.id) return;
      var dxy = localDelta(e.clientX - hold.x, e.clientY - hold.y);
      var dx = dxy[0], far = Math.hypot(e.clientX - hold.x, e.clientY - hold.y);
      if (!boost) {
        if (far > 14) { clearTimeout(hold.timer); hold.moved = true; }
        return;
      }
      if (Math.abs(dx) < 30 && !hold.slid) return;
      hold.slid = true;
      var r = tapLayer.getBoundingClientRect();
      var f = rot ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
      var nextBoost = ((f < 0.16 || f > 0.84) && Math.abs(dx) > 60) ? 4 : (f > 0.32 && f < 0.68) ? 3 : 2;
      if (nextBoost !== boost) {
        boost = nextBoost;
        if (videoEl) videoEl.playbackRate = boost;
        updateUi();
      }
    };
    tapLayer.onpointerup = tapLayer.onpointercancel = function (e) {
      if (!hold || e.pointerId !== hold.id) return;
      clearTimeout(hold.timer);
      var wasTap = !boost && !hold.moved && e.type === 'pointerup';
      if (boost > 0) {
        boost = 0;
        if (videoEl) videoEl.playbackRate = speed;
        updateUi();
      }
      hold = null;
      if (wasTap) {
        if (kind) closeSheet();
        else if (stage.classList.contains('hide')) wake();
        else stage.classList.add('hide');
      }
    };
    tapLayer.oncontextmenu = function (e) { e.preventDefault(); };
    stage.addEventListener('pointerdown', function (e) { if (e.target !== tapLayer) wake(); });
    window.addEventListener('resize', fit);
    window.addEventListener('keydown', function (e) {
      if (!isOpen) return;
      if (e.key === 'Escape') { if (kind) closeSheet(); else close(); }
      if (e.key === ' ') { e.preventDefault(); overlay.querySelector('#swPlay').click(); }
    });
  }

  function loop(n) {
    if (!isOpen) return;
    var dt = Math.min((n - lastTime) / 1000, 0.033);
    lastTime = n;
    physics(dt);
    if (isPlaying() || boost > 0) {
      ambientT += dt * (boost || speed || 1);
      if (kind !== 'eps') drawAmbient();
      updateUi();
    }
    rafId = requestAnimationFrame(loop);
  }

  function open(opts) {
    ensureDom();
    hooks = opts || {};
    videoEl = hooks.videoEl || document.getElementById('playVideo');
    if (videoEl && videoEl.parentNode !== videoSlot) {
      originalParent = videoEl.parentNode;
      originalNext = videoEl.nextSibling;
      videoSlot.appendChild(videoEl);
    }
    isOpen = true;
    kind = ''; shut = false; focus = 0;
    overlay.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    try {
      if (root.Mach && root.Mach.display && typeof root.Mach.display.enterFullscreen === 'function') {
        root.Mach.display.enterFullscreen({ orientation: 'landscape' });
      }
    } catch (_) {}
    try {
      if (root.Mach && root.Mach.navigation && typeof root.Mach.navigation.pushLayer === 'function') {
        root.Mach.navigation.pushLayer('sw-player', function () { close(true); });
      }
    } catch (_) {}
    updateHeader();
    updateUi();
    fit();
    wake();
    lastTime = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  function close(fromBack) {
    if (!isOpen) return;
    if (kind) { closeSheet(true); }
    isOpen = false;
    cancelAnimationFrame(rafId);
    clearTimeout(idleTimer);
    if (videoEl && originalParent) {
      if (originalNext && originalNext.parentNode === originalParent) {
        originalParent.insertBefore(videoEl, originalNext);
      } else {
        originalParent.appendChild(videoEl);
      }
    }
    overlay.classList.remove('is-open');
    stage.classList.remove('defocus', 'hide');
    sh.style.display = 'none';
    if (src) { src.style.visibility = ''; src = null; }
    document.body.style.overflow = '';
    try {
      if (root.Mach && root.Mach.display && typeof root.Mach.display.exitFullscreen === 'function') {
        root.Mach.display.exitFullscreen();
      }
    } catch (_) {}
    if (!fromBack) {
      try {
        if (root.Mach && root.Mach.navigation && typeof root.Mach.navigation.popLayer === 'function') {
          root.Mach.navigation.popLayer('sw-player');
        }
      } catch (_) {}
    }
    if (hooks.onExit) hooks.onExit();
  }

  SF.StillwaterPlayer = {
    open: open,
    close: close,
    isOpen: function () { return isOpen; },
    refresh: function () { if (isOpen) { updateHeader(); updateUi(); } }
  };
})(window);
