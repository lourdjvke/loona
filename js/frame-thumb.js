/**
 * Loona 20s Frame Thumbnail Extractor + Cache
 * Captures a real ~20s frame from video streams/local files (when CORS/loopback permits),
 * persists compact JPEG thumbnails in localStorage (LRU), and settles image glass loaders cleanly.
 */
(function (root) {
  "use strict";
  var SF = (root.StreamFlix = root.StreamFlix || {});
  var CACHE_KEY = "loona_frame_thumbs_v1";
  var MAX_ENTRIES = 32;
  var cacheMap = null;
  var inFlight = new Map();
  var queue = [];
  var activeJobs = 0;
  var MAX_JOBS = 2;

  function loadCache() {
    if (cacheMap) return cacheMap;
    try {
      var raw = root.localStorage && root.localStorage.getItem(CACHE_KEY);
      cacheMap = raw ? JSON.parse(raw) : {};
      if (!cacheMap || typeof cacheMap !== "object") cacheMap = {};
    } catch (_) {
      cacheMap = {};
    }
    return cacheMap;
  }

  function saveCache() {
    try {
      var map = loadCache();
      var keys = Object.keys(map);
      if (keys.length > MAX_ENTRIES) {
        keys.sort(function (a, b) {
          return ((map[a] && map[a].t) || 0) - ((map[b] && map[b].t) || 0);
        });
        keys.slice(0, keys.length - MAX_ENTRIES).forEach(function (k) {
          delete map[k];
        });
      }
      if (root.localStorage) {
        root.localStorage.setItem(CACHE_KEY, JSON.stringify(map));
      }
    } catch (_) {}
  }

  function normalizeKey(key) {
    return String(key || "").trim().slice(0, 160);
  }

  function getCached(key) {
    var k = normalizeKey(key);
    if (!k) return "";
    var map = loadCache();
    var rec = map[k];
    return rec && rec.d ? rec.d : "";
  }

  function setCached(key, dataUrl) {
    var k = normalizeKey(key);
    if (!k || !dataUrl || dataUrl.length > 90000) return false;
    var map = loadCache();
    map[k] = { d: dataUrl, t: Date.now() };
    saveCache();
    return true;
  }

  function drawVideoFrame(videoEl) {
    if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
      return "";
    }
    try {
      var w = 320;
      var h = 180;
      var c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      var ctx = c.getContext("2d");
      if (!ctx) return "";
      var vw = videoEl.videoWidth;
      var vh = videoEl.videoHeight;
      var scale = Math.max(w / vw, h / vh);
      var dw = vw * scale;
      var dh = vh * scale;
      ctx.drawImage(videoEl, (w - dw) / 2, (h - dh) / 2, dw, dh);
      return c.toDataURL("image/jpeg", 0.72);
    } catch (_) {
      return "";
    }
  }

  function captureFromVideo(videoEl, key) {
    var dataUrl = drawVideoFrame(videoEl);
    if (dataUrl && key) setCached(key, dataUrl);
    return dataUrl;
  }

  function syncDomThumbs(key, dataUrl) {
    if (!key || !dataUrl) return;
    try {
      var imgs = document.querySelectorAll("img[data-thumb-key]");
      for (var i = 0; i < imgs.length; i++) {
        if (imgs[i].getAttribute("data-thumb-key") === key) {
          imgs[i].src = dataUrl;
        }
      }
    } catch (_) {}
  }

  function attachLiveCapture(videoEl, key, onCaptured) {
    if (!videoEl || !key) return function () {};
    var k = normalizeKey(key);
    if (getCached(k)) return function () {};
    var done = false;
    var failed = false;
    var onTime = function () {
      if (done || failed) return;
      if (!isFinite(videoEl.currentTime)) return;
      var dur = isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 120;
      var target = Math.min(20, Math.max(3, dur * 0.16));
      if (videoEl.currentTime >= target) {
        var url = captureFromVideo(videoEl, k);
        if (url) {
          done = true;
          syncDomThumbs(k, url);
          if (typeof onCaptured === "function") onCaptured(url);
          videoEl.removeEventListener("timeupdate", onTime);
        } else if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
          // Cross-origin stream tainted canvas; stop retrying on this stream
          failed = true;
          videoEl.removeEventListener("timeupdate", onTime);
        }
      }
    };
    videoEl.addEventListener("timeupdate", onTime);
    return function () {
      videoEl.removeEventListener("timeupdate", onTime);
    };
  }

  function pumpQueue() {
    while (activeJobs < MAX_JOBS && queue.length > 0) {
      var job = queue.shift();
      runJob(job);
    }
  }

  function runJob(job) {
    activeJobs++;
    var finished = false;
    var v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "metadata";
    try { v.crossOrigin = "anonymous"; } catch (_) {}

    function cleanup(result) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      v.onloadedmetadata = null;
      v.onseeked = null;
      v.onerror = null;
      try {
        v.pause();
        v.removeAttribute("src");
        v.load();
      } catch (_) {}
      activeJobs = Math.max(0, activeJobs - 1);
      inFlight.delete(job.key);
      job.resolve(result || "");
      pumpQueue();
    }

    var timer = setTimeout(function () { cleanup(""); }, 6500);

    v.onloadedmetadata = function () {
      if (finished) return;
      var dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      var target = dur > 0 ? Math.min(20, Math.max(1.8, dur * 0.18)) : 20;
      if (dur > 0 && target >= dur - 0.5) target = Math.max(0.5, dur * 0.5);
      try {
        v.currentTime = target;
      } catch (_) {
        cleanup("");
      }
    };

    v.onseeked = function () {
      if (finished) return;
      var url = drawVideoFrame(v);
      if (url) {
        setCached(job.key, url);
        syncDomThumbs(job.key, url);
      }
      cleanup(url);
    };

    v.onerror = function () {
      cleanup("");
    };

    try {
      v.src = job.streamUrl;
      v.load();
    } catch (_) {
      cleanup("");
    }
  }

  function extractTwentySecondFrame(key, streamUrl) {
    var k = normalizeKey(key);
    var url = String(streamUrl || "").trim();
    if (!k || !url || url.indexOf("blob:") === 0) return Promise.resolve("");
    var hit = getCached(k);
    if (hit) return Promise.resolve(hit);
    if (inFlight.has(k)) return inFlight.get(k);
    var p = new Promise(function (resolve) {
      queue.push({ key: k, streamUrl: url, resolve: resolve });
      pumpQueue();
    });
    inFlight.set(k, p);
    return p;
  }

  function resolve(opts) {
    var o = opts || {};
    var key = normalizeKey(o.key || o.streamUrl || "");
    var imgEl = o.imgEl || null;
    var loaderHost = o.loaderHostEl || (imgEl && imgEl.parentElement) || null;
    var fallbackPoster = o.fallbackPoster || "";

    if (imgEl && key) imgEl.setAttribute("data-thumb-key", key);
    if (loaderHost && SF.Loader && SF.Loader.attachImgLoader && imgEl) {
      SF.Loader.attachImgLoader(loaderHost, imgEl);
    }

    var cached = key ? getCached(key) : "";
    if (cached && imgEl) {
      imgEl.src = cached;
      return Promise.resolve(cached);
    }

    if (imgEl && fallbackPoster && !imgEl.getAttribute("src")) {
      imgEl.src = fallbackPoster;
    }

    var streamUrl = String(o.streamUrl || "").trim();
    if (!streamUrl || navigator.onLine === false) {
      return Promise.resolve(fallbackPoster);
    }

    // Defer offscreen video seek slightly so main UI renders crisply first
    return new Promise(function (done) {
      setTimeout(function () {
        extractTwentySecondFrame(key, streamUrl).then(function (captured) {
          if (captured && imgEl && imgEl.isConnected) {
            imgEl.src = captured;
          }
          done(captured || fallbackPoster);
        });
      }, o.delayMs || 180);
    });
  }

  SF.FrameThumb = {
    getCached: getCached,
    setCached: setCached,
    captureFromVideo: captureFromVideo,
    attachLiveCapture: attachLiveCapture,
    extract: extractTwentySecondFrame,
    resolve: resolve,
  };
})(window);
