/**
 * Pure Vanilla JS Helper: Resumable Persistent OPFS Download Manager & Offline Storage
 * - Requests persistent browser storage (navigator.storage.persist)
 * - Flushes streamed chunks incrementally (512 KB segments + unload commit) so reloads/page
 *   transitions never lose already-downloaded bytes
 * - Continues strictly from exact committed byte offset via Range: bytes=<offset>-
 *   (and fast-skips already-stored bytes if an upstream returns 200 instead of 206)
 * - Auto-continues all unpaused downloads seamlessly across index, profiles, browse, and play pages
 * - Persists rich show metadata & season episode lists inside opfs_manifest.json for offline browsing
 */
(function (root) {
  'use strict';

  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});
  var INDEX_KEY = 'streamflix_opfs_downloads_v1';
  var DELETED_KEY = 'loona_deleted_dl_ids_v1';
  var FOLDER_CFG_KEY = 'loona_folder_bridge_v1';
  var MANIFEST_FILE = 'opfs_manifest.json';
  var OPFS_DIR_NAME = 'streamflix_offline';
  var SEGMENT_FLUSH_BYTES = 512 * 1024;
  var MIN_VALID_VIDEO_BYTES = 16384;

  var db = {};
  var activeControllers = new Map();
  var activeFlushPromises = new Map();
  var nativeListenersAttached = false;
  var bgUnrestrictedRequested = false;

  function loadTombstones() {
    try {
      var raw = root.localStorage && root.localStorage.getItem(DELETED_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') {
        return { ids: parsed.ids || {}, keys: parsed.keys || {} };
      }
    } catch (_) {}
    return { ids: {}, keys: {} };
  }

  function saveTombstones(t) {
    try {
      if (!root.localStorage) return;
      var now = Date.now();
      var cutoff = now - 7 * 24 * 60 * 60 * 1000;
      Object.keys(t.ids || {}).forEach(function (k) { if ((t.ids[k] || 0) < cutoff) delete t.ids[k]; });
      Object.keys(t.keys || {}).forEach(function (k) { if ((t.keys[k] || 0) < cutoff) delete t.keys[k]; });
      root.localStorage.setItem(DELETED_KEY, JSON.stringify(t));
    } catch (_) {}
  }

  function addTombstone(taskId, showId, epKey) {
    var t = loadTombstones();
    var now = Date.now();
    if (taskId) t.ids[String(taskId)] = now;
    if (showId && epKey) t.keys[showId + "::" + epKey] = now;
    else if (showId) t.keys[showId + "::*"] = now;
    saveTombstones(t);
  }

  function clearTombstone(showId, epKey, taskId) {
    var t = loadTombstones();
    if (taskId) delete t.ids[String(taskId)];
    if (showId && epKey) delete t.keys[showId + "::" + epKey];
    if (showId) delete t.keys[showId + "::*"];
    saveTombstones(t);
  }

  function isTombstoned(taskId, showId, epKey) {
    var t = loadTombstones();
    if (taskId && t.ids[String(taskId)]) return true;
    if (showId && epKey && t.keys[showId + "::" + epKey]) return true;
    if (showId && t.keys[showId + "::*"]) return true;
    return false;
  }

  function getFolderConfig() {
    try {
      var raw = root.localStorage && root.localStorage.getItem(FOLDER_CFG_KEY);
      if (raw) {
        var c = JSON.parse(raw);
        if (c && typeof c === 'object') {
          return {
            mode: c.mode === 'saf' && c.folderUri ? 'saf' : 'opfs',
            treeUri: c.treeUri || '',
            folderUri: c.folderUri || '',
            label: c.label || (c.mode === 'saf' ? 'Device Loona Folder' : 'App OPFS • Loona'),
          };
        }
      }
    } catch (_) {}
    return { mode: 'opfs', treeUri: '', folderUri: '', label: 'App OPFS • Loona' };
  }

  function setFolderConfig(cfg) {
    try {
      if (root.localStorage) {
        root.localStorage.setItem(FOLDER_CFG_KEY, JSON.stringify(cfg || {}));
      }
    } catch (_) {}
    notify(false);
  }

  function cleanMediaTitle(rawName) {
    var s = String(rawName || '').trim();
    if (!s) return 'Untitled Video';
    s = s.replace(/\.(mkv|mp4|webm|mov|avi|m4v|ts)$/i, '');
    s = s.replace(/\[[\s\S]*?(?:nkiri|thenkiri|fzmovies|netnaija|seriesloaded|seriezloaded|toxicwap|waploaded|awafim|9jarocks|1080p|720p|480p|web-?dl|hdrip|bluray|x264|x265|hevc)[\s\S]*?\]/gi, ' ');
    s = s.replace(/\([^)]*(?:nkiri|thenkiri|fzmovies|netnaija|seriesloaded|waploaded|awafim|com|net|org)[^)]*\)/gi, ' ');
    s = s.replace(/[._]+/g, ' ');
    s = s.replace(/\b(?:1080p|720p|480p|360p|2160p|4k|uhd|webrip|web-?dl|hdrip|bluray|brrip|hdtv|x264|x265|h264|h265|hevc|aac|dts|hdr|10bit)\b/gi, ' ');
    s = s.replace(/\s+/g, ' ').trim();
    return s || 'Video';
  }

  function inferVideoExtAndMime(url, formatHint, fileNameHint) {
    var f = String(formatHint || '').toLowerCase();
    var u = String(url || '').toLowerCase();
    var n = String(fileNameHint || '').toLowerCase();
    var combined = f + ' ' + n + ' ' + u;
    if (/\.webm\b|video\/webm/.test(combined)) return { ext: '.webm', mime: 'video/webm' };
    if (/\.mkv\b|matroska|\bmkv\b/.test(combined)) return { ext: '.mkv', mime: 'video/x-matroska' };
    if (/\.mov\b|quicktime/.test(combined)) return { ext: '.mov', mime: 'video/quicktime' };
    return { ext: '.mp4', mime: 'video/mp4' };
  }

  function isValidDownloadUrl(url) {
    if (!url || typeof url !== 'string') return false;
    var t = url.trim();
    if (!t || !/^https?:\/\//i.test(t)) return false;
    if (/\.(?:m3u8|rss|xml|html?)(?:[?#]|$)/i.test(t) || /\/feed\/?(?:[?#]|$)/i.test(t)) return false;
    if (t.indexOf('offline-sample.mp4') !== -1) return false;
    return true;
  }

  function checkMediaMagic(bytes) {
    if (!bytes || bytes.length < 12) return 'unknown';
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'video/x-matroska';
    if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return 'video/mp4';
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return 'video/x-msvideo';
    var headText = '';
    for (var i = 0; i < Math.min(64, bytes.length); i++) headText += String.fromCharCode(bytes[i]);
    var low = headText.trim().toLowerCase();
    if (/^(?:<!doctype|<html|<head|<\?xml|<rss|<error|#extm3u|\{"error|\{"ok":false|upstream |direct download)/.test(low)) {
      return 'invalid/non-media';
    }
    return 'unknown';
  }

  function hasMachDownloads() {
    try {
      return Boolean(
        root.Mach &&
        ((typeof root.Mach.isMachApk === 'function' && root.Mach.isMachApk()) || root.Mach.isNative) &&
        root.Mach.downloads &&
        typeof root.Mach.downloads.start === 'function'
      );
    } catch (_) {
      return false;
    }
  }

  function findRecordByNativeTask(task) {
    if (!task) return null;
    var tid = task.id || task.taskId || '';
    var tFile = task.fileName || task.filename || '';
    var shows = Object.values(db);
    for (var i = 0; i < shows.length; i++) {
      var s = shows[i];
      if (!s || !s.episodes) continue;
      var eps = Object.values(s.episodes);
      for (var j = 0; j < eps.length; j++) {
        var ep = eps[j];
        if (!ep) continue;
        if (tid && ep.nativeTaskId === tid) return { show: s, rec: ep };
        if (tFile && ep.nativeFileName && ep.nativeFileName === tFile) return { show: s, rec: ep };
        if (tFile) {
          var base = safeSegment(s.showId) + '_' + safeSegment(ep.epKey);
          if (tFile.indexOf(base + '.') === 0) return { show: s, rec: ep };
        }
      }
    }
    return null;
  }

  async function verifyNativeOnDisk(rec) {
    if (!hasMachDownloads() || !rec) return true;
    var verifyId = rec.opfsRelPath || rec.nativeTaskId || '';
    if (!verifyId || typeof root.Mach.downloads.verifyFile !== 'function') return true;
    try {
      var vf = await root.Mach.downloads.verifyFile(verifyId);
      if (vf && vf.ok) {
        if (!vf.exists || Number(vf.size || 0) < MIN_VALID_VIDEO_BYTES || String(vf.mimeType || '').indexOf('invalid/') === 0) {
          // Do NOT wipe existing completed metadata (may still exist in Browser OPFS or IndexedDB!)
          return false;
        }
        if (vf.mimeType) rec.mimeType = vf.mimeType;
        if (vf.streamUrl) rec.opfsStreamUrl = vf.streamUrl;
        if (vf.opfsRelPath) rec.opfsRelPath = vf.opfsRelPath;
        if (vf.path) rec.nativePath = vf.path;
        if (vf.uri) rec.nativeUri = vf.uri;
        if (vf.size) {
          rec.bytesWritten = Number(vf.size);
          rec.totalBytes = Number(vf.size);
        }
        notify(true);
      }
    } catch (_) {}
    return true;
  }

  function applyNativeTaskToRecord(task, eventKind) {
    if (!task) return false;
    var tid = task.id || task.taskId || '';
    if (tid && isTombstoned(tid, '', '')) {
      if (hasMachDownloads() && typeof root.Mach.downloads.remove === 'function') {
        try { root.Mach.downloads.remove(tid).catch(function () {}); } catch (_) {}
      }
      return false;
    }
    var hit = findRecordByNativeTask(task);
    if (!hit) return false;
    var show = hit.show;
    var rec = hit.rec;
    if (isTombstoned(tid, show.showId, rec.epKey)) return false;

    if (tid && !rec.nativeTaskId) rec.nativeTaskId = tid;
    if (task.fileName) rec.nativeFileName = task.fileName;
    if (task.detectedMimeType || task.mimeType) {
      var dm = String(task.detectedMimeType || task.mimeType);
      if (dm.indexOf('invalid/') !== 0 && dm !== 'application/octet-stream') {
        rec.mimeType = dm;
      }
    }
    var bw = Number(task.bytesDownloaded || task.bytesWritten || 0);
    var tb = Number(task.totalBytes || 0);
    if (bw > 0) rec.bytesWritten = bw;
    if (tb > 0) rec.totalBytes = tb;
    if (task.streamUrl) rec.nativeStreamUrl = task.streamUrl;
    if (task.opfsRelPath) rec.opfsRelPath = task.opfsRelPath;
    if (task.opfsStreamUrl) rec.opfsStreamUrl = task.opfsStreamUrl;
    if (task.uri) rec.nativeUri = task.uri;
    if (task.path) rec.nativePath = task.path;

    var st = String(task.status || eventKind || '').toLowerCase();
    if (st === 'removed' || st === 'canceled' || st === 'cancelled') {
      if (db[show.showId] && db[show.showId].episodes) {
        delete db[show.showId].episodes[rec.epKey];
        if (Object.keys(db[show.showId].episodes).length === 0) delete db[show.showId];
        notify(true);
      }
      return true;
    }
    if (st === 'completed' || st === 'done') {
      var doneBytes = Number(task.bytesDownloaded || task.bytesWritten || task.totalBytes || rec.bytesWritten || 0);
      var dmDone = String(task.detectedMimeType || task.mimeType || '');
      if (doneBytes < MIN_VALID_VIDEO_BYTES || dmDone.indexOf('invalid/') === 0) {
        rec.status = 'failed';
        rec.percent = 0;
        rec.bytesWritten = 0;
        rec.lastError = task.error || 'Download did not return a playable video';
        rec.updatedAt = Date.now();
        notify(true);
        return true;
      }
      rec.status = 'completed';
      rec.percent = 100;
      rec.mode = 'mach-native';
      if (!rec.totalBytes && rec.bytesWritten) rec.totalBytes = rec.bytesWritten;
      if (!rec.bytesWritten && rec.totalBytes) rec.bytesWritten = rec.totalBytes;
      var mRef = rec.nativeUri || rec.nativePath || '';
      if (mRef && root.location && root.location.origin && /^https?:/i.test(root.location.origin)) {
        rec.nativeStreamUrl = root.location.origin + '/__mach_media__?uri=' + encodeURIComponent(mRef);
      }
      rec.userPaused = false;
      if (rec.opfsRelPath || rec.saveTo === 'opfs') {
        verifyNativeOnDisk(rec);
      }
    } else if (st === 'paused') {
      rec.status = 'paused';
      rec.userPaused = true;
    } else if (st === 'failed' || st === 'error') {
      rec.status = 'failed';
      rec.userPaused = true;
      rec.lastError = task.error || 'Download failed';
    } else if (st === 'downloading' || st === 'queued' || st === 'progress') {
      rec.mode = 'mach-native';
      if (!rec.userPaused) {
        rec.status = st === 'queued' ? 'queued' : 'downloading';
      }
      if (typeof task.percent === 'number' && isFinite(task.percent)) {
        rec.percent = Math.min(99.9, Math.max(rec.percent || 0, task.percent));
      } else if (rec.totalBytes > 0 && rec.bytesWritten > 0) {
        rec.percent = Math.min(99.9, (rec.bytesWritten / rec.totalBytes) * 100);
      }
    }
    rec.updatedAt = Date.now();
    notify(st === 'completed' || st === 'paused' || st === 'failed');
    return true;
  }

  function attachNativeDownloadListeners() {
    if (nativeListenersAttached || !hasMachDownloads()) return;
    nativeListenersAttached = true;
    var dl = root.Mach.downloads;
    if (typeof dl.onProgress === 'function') {
      dl.onProgress(function (evt) { applyNativeTaskToRecord(evt, 'downloading'); });
    }
    if (typeof dl.onComplete === 'function') {
      dl.onComplete(function (evt) { applyNativeTaskToRecord(evt, 'completed'); });
    }
    if (typeof dl.onError === 'function') {
      dl.onError(function (evt) { applyNativeTaskToRecord(evt, 'failed'); });
    }
  }

  async function reconcileNativeDownloadsQueue() {
    if (!hasMachDownloads() || typeof root.Mach.downloads.getQueue !== 'function') return [];
    attachNativeDownloadListeners();
    try {
      var q = await root.Mach.downloads.getQueue();
      var list = Array.isArray(q)
        ? q
        : (q && Array.isArray(q.items)
            ? q.items
            : (q && Array.isArray(q.tasks)
                ? q.tasks
                : (q && Array.isArray(q.downloads) ? q.downloads : [])));
      list.forEach(function (t) { applyNativeTaskToRecord(t); });
      return list;
    } catch (_) {
      return [];
    }
  }
  var activeQueue = [];
  var isProcessing = false;
  var listeners = [];
  var rootDirPromise = null;
  var persistTimer = null;
  var initPromise = null;
  var hasInitialized = false;
  var isPageUnloading = false;
  var syncChannel = null;

  try {
    if (typeof root.BroadcastChannel === 'function') {
      syncChannel = new root.BroadcastChannel('streamflix_opfs_sync_v1');
      syncChannel.onmessage = function () {
        if (!isProcessing && !isPageUnloading) {
          loadIndexLocal();
          listeners.forEach(function (fn) {
            try {
              fn();
            } catch (_) {}
          });
        }
      };
    }
  } catch (_) {}

  var LEGACY_MOCK_IMG_RE = /(?:^|\/)(?:witcher-bg|geralt-popout|cw-witcher|cw-stocks|cw-interior|ep-witcher-1)\.png(?:$|\?)/i;

  function cleanPosterUrl(url) {
    if (!url || typeof url !== 'string') return '';
    if (LEGACY_MOCK_IMG_RE.test(url)) return '';
    if (StreamFlix.Normalizer && StreamFlix.Normalizer.cleanImageUrl) {
      return StreamFlix.Normalizer.cleanImageUrl(url);
    }
    return url;
  }

  function sanitizeShowRecord(show) {
    if (!show || typeof show !== 'object') return;
    show.poster = cleanPosterUrl(show.poster);
    show.bg = cleanPosterUrl(show.bg);
  }

  function loadIndexLocal() {
    try {
      var raw = root.localStorage ? root.localStorage.getItem(INDEX_KEY) : null;
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          Object.keys(parsed).forEach(function (k) {
            sanitizeShowRecord(parsed[k]);
          });
          db = parsed;
        }
      }
    } catch (_) {}
  }

  // Hydrate synchronous local index immediately on script load
  loadIndexLocal();

  function saveIndexLocal() {
    try {
      if (root.localStorage) {
        root.localStorage.setItem(INDEX_KEY, JSON.stringify(db));
      }
    } catch (_) {}
  }

  function broadcastUpdate() {
    if (syncChannel && !isPageUnloading) {
      try {
        syncChannel.postMessage({ type: 'sync', ts: Date.now() });
      } catch (_) {}
    }
  }

  function safeSegment(name) {
    return String(name || 'item')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .slice(0, 64);
  }

  function normalizeTitleKey(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .trim();
  }

  function normalizeUrlPath(raw) {
    if (!raw || typeof raw !== 'string') return '';
    try {
      var u = new URL(raw, 'https://placeholder.local');
      return (u.pathname + u.search).replace(/\/+$/, '').toLowerCase();
    } catch (_) {
      return raw.trim().toLowerCase();
    }
  }

  function stripQueryFromUrlPath(raw) {
    if (!raw || typeof raw !== 'string') return '';
    try {
      var u = new URL(raw, 'https://placeholder.local');
      return u.pathname.replace(/\/+$/, '').toLowerCase();
    } catch (_) {
      return raw.split('?')[0].trim().toLowerCase();
    }
  }

  function compactSeasonDownloads(seasonDownloads) {
    if (!seasonDownloads || typeof seasonDownloads !== 'object') return undefined;
    var out = {};
    Object.keys(seasonDownloads).forEach(function (sKey) {
      var list = seasonDownloads[sKey];
      if (!Array.isArray(list)) return;
      out[sKey] = list.slice(0, 36).map(function (dl) {
        return {
          label: dl.label || '',
          quality: dl.quality || '',
          format: dl.format || '',
          streamUrl: dl.streamUrl || dl.watch_url || dl.url || '',
          url: dl.url || '',
          size_bytes: dl.size_bytes || 0,
          size: dl.size || '',
          size_human: dl.size_human || '',
        };
      });
    });
    return out;
  }

  async function requestPersistentStorage() {
    try {
      if (root.navigator && root.navigator.storage && root.navigator.storage.persist) {
        var already = root.navigator.storage.persisted ? await root.navigator.storage.persisted() : false;
        if (!already) {
          await root.navigator.storage.persist();
        }
      }
    } catch (_) {}
  }

  async function getMediaDir() {
    if (!root.navigator || !root.navigator.storage || !root.navigator.storage.getDirectory) {
      return null;
    }
    if (!rootDirPromise) {
      rootDirPromise = root.navigator.storage
        .getDirectory()
        .then(function (opfsRoot) {
          return opfsRoot.getDirectoryHandle(OPFS_DIR_NAME, { create: true });
        })
        .catch(function () {
          return null;
        });
    }
    return rootDirPromise;
  }

  async function writeOpfsManifestNow() {
    if (persistTimer) {
      root.clearTimeout(persistTimer);
      persistTimer = null;
    }
    try {
      var dir = await getMediaDir();
      if (!dir) return;
      var fh = await dir.getFileHandle(MANIFEST_FILE, { create: true });
      var w = await fh.createWritable();
      await w.write(JSON.stringify(db));
      await w.close();
    } catch (_) {}
  }

  function scheduleOpfsManifestWrite() {
    if (persistTimer) return;
    persistTimer = root.setTimeout(function () {
      persistTimer = null;
      writeOpfsManifestNow();
    }, 300);
  }

  function notify(immediateManifest) {
    saveIndexLocal();
    if (immediateManifest) {
      writeOpfsManifestNow();
    } else {
      scheduleOpfsManifestWrite();
    }
    broadcastUpdate();
    listeners.forEach(function (fn) {
      try {
        fn();
      } catch (_) {}
    });
  }

  async function readOpfsManifest() {
    try {
      var dir = await getMediaDir();
      if (!dir) return null;
      var fh = await dir.getFileHandle(MANIFEST_FILE, { create: false });
      var file = await fh.getFile();
      var txt = await file.text();
      return JSON.parse(txt);
    } catch (_) {
      return null;
    }
  }

  async function getShowDir(showId, create) {
    var mediaDir = await getMediaDir();
    if (!mediaDir) return null;
    try {
      return await mediaDir.getDirectoryHandle(safeSegment(showId), { create: Boolean(create) });
    } catch (_) {
      return null;
    }
  }

  function ensureShowRecord(item) {
    var showId = item.id || item.showId;
    if (!showId) return null;
    var compactedSeasons = compactSeasonDownloads(item._seasonDownloads);
    var cleanPoster = cleanPosterUrl(item.poster);
    var cleanBg = cleanPosterUrl(item.bg) || cleanPoster;
    if (!db[showId]) {
      db[showId] = {
        showId: showId,
        title: item.cleanTitle || item.title || showId,
        poster: cleanPoster,
        bg: cleanBg,
        mediaType: item.mediaType || 'movie',
        year: item.year || null,
        url: item.url || '',
        synopsis: item.synopsis || '',
        genres: Array.isArray(item.genres) ? item.genres.slice() : undefined,
        rating: item.rating || '',
        match: item.match || '',
        seasonsLabel: item.seasonsLabel || '',
        availableSeasons: Array.isArray(item.availableSeasons) ? item.availableSeasons.slice() : undefined,
        seasonUrls: item.seasonUrls || undefined,
        _seasonDownloads: compactedSeasons,
        expanded: false,
        episodes: {},
        updatedAt: Date.now(),
      };
    } else {
      if (cleanPoster) db[showId].poster = cleanPoster;
      if (cleanBg) db[showId].bg = cleanBg;
      if (item.cleanTitle || item.title) db[showId].title = item.cleanTitle || item.title;
      if (item.url) db[showId].url = item.url;
      if (item.synopsis) db[showId].synopsis = item.synopsis;
      if (Array.isArray(item.genres) && item.genres.length > 0) db[showId].genres = item.genres.slice();
      if (item.rating) db[showId].rating = item.rating;
      if (item.match) db[showId].match = item.match;
      if (item.seasonsLabel) db[showId].seasonsLabel = item.seasonsLabel;
      if (Array.isArray(item.availableSeasons) && item.availableSeasons.length > 0) {
        db[showId].availableSeasons = item.availableSeasons.slice();
      }
      if (item.seasonUrls) {
        db[showId].seasonUrls = Object.assign({}, db[showId].seasonUrls || {}, item.seasonUrls);
      }
      if (compactedSeasons) {
        db[showId]._seasonDownloads = Object.assign({}, db[showId]._seasonDownloads || {}, compactedSeasons);
      }
      db[showId].updatedAt = Date.now();
    }
    return db[showId];
  }

  function updateShowMetadata(item) {
    if (!item) return null;
    var showId = item.id || item.showId;
    if (!showId || !db[showId]) return null;
    var updated = ensureShowRecord(item);
    saveIndexLocal();
    scheduleOpfsManifestWrite();
    return updated;
  }

  function makeEpKey(epSpec) {
    if (epSpec.epKey) return epSpec.epKey;
    if (epSpec.isMovie) return 'movie';
    return 's' + (epSpec.season || 1) + '-e' + (epSpec.episodeNumber || 1);
  }

  function parseTotalBytesFromHeaders(res, resumeOffset) {
    var cr = res.headers ? res.headers.get('content-range') : '';
    if (cr) {
      var m = cr.match(/\/(\d+)\s*$/);
      if (m) return Number(m[1]);
    }
    var cl = res.headers ? res.headers.get('content-length') : '';
    if (cl) {
      var n = Number(cl);
      if (isFinite(n) && n > 0) {
        return res.status === 206 ? resumeOffset + n : n;
      }
    }
    return 0;
  }

  function parseRangeStart(res) {
    var cr = res.headers ? res.headers.get('content-range') : '';
    if (!cr) return null;
    var m = cr.match(/bytes\s+(\d+)-/i);
    return m ? Number(m[1]) : null;
  }

  function concatUint8Arrays(chunks, totalLen) {
    var out = new Uint8Array(totalLen);
    var offset = 0;
    for (var i = 0; i < chunks.length; i++) {
      out.set(chunks[i], offset);
      offset += chunks[i].byteLength;
    }
    return out;
  }

  /**
   * Streams directly into OPFS committing bounded 512 KB segments with `writable.close()`
   * so already-streamed chunks are durably persisted on disk across abrupt reloads and
   * cross-page navigation, resuming seamlessly from exact `bytesWritten` via `Range: bytes=<offset>-`.
   */
  async function fetchStreamWithFallbacks(rawStreamUrl, reqHeaders, signal) {
    var candidates = [];
    if (rawStreamUrl.indexOf('/api/stream?url=') !== -1 || rawStreamUrl.indexOf('/watch?url=') !== -1 || rawStreamUrl.indexOf('localhost') !== -1 || rawStreamUrl.indexOf('/__mach_') !== -1) {
      candidates.push(rawStreamUrl);
    } else {
      candidates.push('https://movies-worker.codalchemy.workers.dev/api/stream?url=' + encodeURIComponent(rawStreamUrl));
      candidates.push('https://chartdrama-api.levity-build.workers.dev/watch?url=' + encodeURIComponent(rawStreamUrl));
      candidates.push(rawStreamUrl);
    }
    var lastErr = null;
    for (var i = 0; i < candidates.length; i++) {
      try {
        var r = await fetch(candidates[i], { headers: reqHeaders, signal: signal });
        if (r && (r.ok || r.status === 206) && r.body) {
          var ct = (r.headers.get('content-type') || '').toLowerCase();
          if (!/xml|html|json|rss|mpegurl|text\/plain/.test(ct)) {
            return r;
          }
          lastErr = new Error('Source returned ' + ct + ' instead of playable video');
        } else if (r) {
          lastErr = new Error('HTTP ' + r.status);
        }
      } catch (err) {
        if (err && err.name === 'AbortError') throw err;
        lastErr = err;
      }
    }
    throw lastErr || new Error('All stream endpoints failed');
  }

  /**
   * MadHata-style primary OPFS downloader:
   * - Streams directly via Web OPFS (navigator.storage.getDirectory()) -> createWritable()
   *   so playback works identically on Web, PWA, AND inside the installed Mutable Loona APK
   *   via URL.createObjectURL(file.slice(0, file.size, mime))!
   * - Only delegates to Mach.downloads when user explicitly selected an external SAF folder
   *   OR when Web OPFS is unavailable.
   * - Never substitutes fake sample videos; validates magic bytes & reports live MB/s speed.
   */
  async function downloadSingleEpisode(showId, epKey) {
    var show = db[showId];
    if (!show || !show.episodes[epKey]) return;
    var rec = show.episodes[epKey];
    if (rec.userPaused) {
      rec.status = 'paused';
      return;
    }
    if (rec.status === 'completed' && rec.mode !== 'opfs-package' && rec.bytesWritten >= MIN_VALID_VIDEO_BYTES) return;
    var rawStreamUrl = rec.streamUrl || '';
    if (!isValidDownloadUrl(rawStreamUrl)) {
      rec.status = 'failed';
      rec.userPaused = true;
      rec.bytesWritten = 0;
      rec.percent = 0;
      rec.lastError = 'No direct downloadable video stream for this episode';
      rec.updatedAt = Date.now();
      notify(true);
      return;
    }
    var isRemote = /^https?:\/\//i.test(rawStreamUrl);
    if (isRemote && root.navigator && root.navigator.onLine === false) {
      rec.status = 'waiting';
      rec.updatedAt = Date.now();
      notify(true);
      return;
    }
    var fmtInfo = inferVideoExtAndMime(rawStreamUrl, rec.format, rec.fileName || rec.title);
    rec.mimeType = fmtInfo.mime;

    var fCfg = getFolderConfig();
    var opfsSupported = Boolean(root.navigator && root.navigator.storage && root.navigator.storage.getDirectory);
    var forceNativeSaf = Boolean(hasMachDownloads() && isRemote && fCfg.mode === 'saf' && fCfg.folderUri);
    var fallbackNativeNoOpfs = Boolean(hasMachDownloads() && isRemote && !opfsSupported);

    if (forceNativeSaf || fallbackNativeNoOpfs) {
      attachNativeDownloadListeners();
      var fetchUrlNative = rawStreamUrl;
      if (fetchUrlNative.indexOf('/api/stream?url=') === -1 && fetchUrlNative.indexOf('localhost') === -1 && fetchUrlNative.indexOf('/__mach_') === -1) {
        fetchUrlNative = 'https://movies-worker.codalchemy.workers.dev/api/stream?url=' + encodeURIComponent(fetchUrlNative);
      }
      if (!bgUnrestrictedRequested && root.Mach.background && typeof root.Mach.background.ensureUnrestricted === 'function') {
        bgUnrestrictedRequested = true;
        root.Mach.background.ensureUnrestricted().catch(function () {});
      }
      var cleanBase = cleanMediaTitle(show.title || rec.title || showId).replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) + '_' + safeSegment(epKey);
      var nFileName = cleanBase + fmtInfo.ext;
      rec.nativeFileName = nFileName;
      rec.fileName = nFileName;
      rec.mode = 'mach-native';
      rec.saveTo = forceNativeSaf ? 'saf' : 'opfs';
      rec.status = 'downloading';
      rec.userPaused = false;
      rec.lastError = '';
      rec.updatedAt = Date.now();
      notify(true);
      try {
        var dlOpts = {
          url: fetchUrlNative,
          fileName: nFileName,
          subFolder: forceNativeSaf ? 'Loona' : ('Loona/' + safeSegment(showId)),
          saveTo: rec.saveTo,
          mimeType: fmtInfo.mime,
          notifyProgress: true,
        };
        if (forceNativeSaf && fCfg.folderUri) dlOpts.folderUri = fCfg.folderUri;
        var dlRes = await root.Mach.downloads.start(dlOpts);
        if (dlRes && (dlRes.taskId || dlRes.id)) {
          rec.nativeTaskId = dlRes.taskId || dlRes.id;
        } else if (dlRes && dlRes.ok === false) {
          rec.status = 'failed';
          rec.userPaused = true;
          rec.lastError = dlRes.error || 'Download failed to start';
        }
        notify(true);
        return;
      } catch (_) {}
    }

    var taskKey = showId + '::' + epKey;
    var ctrl = new AbortController();
    activeControllers.set(taskKey, ctrl);
    rec.status = 'downloading';
    rec.userPaused = false;
    rec.lastError = '';
    rec.speedMBps = 0;
    rec.updatedAt = Date.now();
    notify(false);

    var showDir = await getShowDir(showId, true);
    var fileHandle = null;
    var resumeOffset = 0;
    if (showDir) {
      try {
        if (!rec.fileName || rec.fileName.endsWith('.bin')) {
          rec.fileName = safeSegment(epKey) + fmtInfo.ext;
        }
        fileHandle = await showDir.getFileHandle(rec.fileName, { create: true });
        var existingFile = await fileHandle.getFile();
        resumeOffset = existingFile.size || 0;
        rec.bytesWritten = resumeOffset;
        if (rec.totalBytes >= MIN_VALID_VIDEO_BYTES && resumeOffset >= rec.totalBytes) {
          rec.status = 'completed';
          rec.percent = 100;
          rec.mode = 'opfs-video';
          activeControllers.delete(taskKey);
          notify(true);
          return;
        }
        if (rec.totalBytes > 0 && resumeOffset > 0) {
          rec.percent = Math.min(99.9, (resumeOffset / rec.totalBytes) * 100);
        }
      } catch (_) {
        fileHandle = null;
      }
    }

    var completedVideo = false;
    var userAborted = false;
    var unloadingAborted = false;
    var offlineOrNetError = false;
    var invalidPayloadError = '';
    var writable = null;
    var committedOffset = resumeOffset;

    try {
      var reqHeaders = {};
      if (fileHandle && resumeOffset > 0 && rec.mode === 'opfs-video') {
        reqHeaders.Range = 'bytes=' + resumeOffset + '-';
      }
      var res = await fetchStreamWithFallbacks(rawStreamUrl, reqHeaders, ctrl.signal);
      var ct = (res.headers.get('content-type') || '').toLowerCase();
      rec.mimeType = ct && (ct.indexOf('video') !== -1 || ct.indexOf('matroska') !== -1)
        ? ct.split(';')[0].trim()
        : fmtInfo.mime;

      if (fileHandle) {
        rec.mode = 'opfs-video';
        var rangeStart = parseRangeStart(res);
        var serverSupportsResume = res.status === 206 && (rangeStart === null || rangeStart === resumeOffset);
        var bytesToSkip = 0;
        if (!serverSupportsResume && resumeOffset > 0) {
          bytesToSkip = rangeStart !== null && rangeStart < resumeOffset ? resumeOffset - rangeStart : resumeOffset;
          committedOffset = resumeOffset;
        }
        var parsedTotal = parseTotalBytesFromHeaders(res, serverSupportsResume ? resumeOffset : 0);
        if (parsedTotal > 0 && parsedTotal >= committedOffset) {
          rec.totalBytes = parsedTotal;
        }

        writable = await fileHandle.createWritable({ keepExistingData: committedOffset > 0 });
        if (committedOffset > 0 && serverSupportsResume) {
          await writable.seek(committedOffset);
        }

        var reader = res.body.getReader();
        var checkedMagic = committedOffset > 0;
        var lastTickTime = performance.now ? performance.now() : Date.now();
        var lastTickBytes = committedOffset;

        while (true) {
          var chunk = await reader.read();
          if (chunk.done) break;
          if (ctrl.signal.aborted || rec.userPaused || isPageUnloading) {
            if (rec.userPaused) userAborted = true;
            else if (isPageUnloading) unloadingAborted = true;
            break;
          }
          var val = chunk.value;
          if (!val || val.byteLength === 0) continue;
          if (bytesToSkip > 0) {
            if (val.byteLength <= bytesToSkip) {
              bytesToSkip -= val.byteLength;
              continue;
            }
            val = val.subarray(bytesToSkip);
            bytesToSkip = 0;
          }
          if (!checkedMagic && val.byteLength >= 4) {
            checkedMagic = true;
            var magic = checkMediaMagic(val);
            if (magic === 'invalid/non-media') {
              invalidPayloadError = 'Source returned HTML/XML/error instead of playable video';
              throw new Error(invalidPayloadError);
            }
            if (magic !== 'unknown') rec.mimeType = magic;
          }
          await writable.write(val);
          committedOffset += val.byteLength;
          rec.bytesWritten = committedOffset;
          if (rec.totalBytes > 0) {
            rec.percent = Math.min(99.9, (committedOffset / rec.totalBytes) * 100);
          }
          var nowT = performance.now ? performance.now() : Date.now();
          if (nowT - lastTickTime > 450) {
            var deltaMb = (committedOffset - lastTickBytes) / 1048576;
            var deltaSec = Math.max(0.001, (nowT - lastTickTime) / 1000);
            rec.speedMBps = Math.max(0.1, Math.round((deltaMb / deltaSec) * 10) / 10);
            lastTickTime = nowT;
            lastTickBytes = committedOffset;
            notify(false);
          }
        }

        await writable.close();
        writable = null;

        if (!userAborted && !unloadingAborted && !ctrl.signal.aborted && !invalidPayloadError) {
          if (committedOffset >= MIN_VALID_VIDEO_BYTES) {
            rec.bytesWritten = committedOffset;
            if (!rec.totalBytes || rec.totalBytes < rec.bytesWritten) rec.totalBytes = rec.bytesWritten;
            rec.percent = 100;
            rec.speedMBps = 0;
            rec.status = 'completed';
            rec.mode = 'opfs-video';
            completedVideo = true;
            // Save lightweight metadata.json inside show folder (MadHata pattern)
            try {
              var mf = await showDir.getFileHandle('metadata.json', { create: true });
              var mw = await mf.createWritable();
              await mw.write(JSON.stringify({
                showId: showId,
                title: show.title,
                year: show.year || '',
                poster: show.poster || '',
                mediaType: show.mediaType || 'movie',
                updatedAt: Date.now()
              }));
              await mw.close();
            } catch (_) {}
          } else {
            invalidPayloadError = 'Downloaded file too small (' + committedOffset + ' bytes)';
            try { await showDir.removeEntry(rec.fileName); } catch (_) {}
          }
        }
      } else if (StreamFlix.IndexedDB) {
        var idbBuf = await res.arrayBuffer();
        var idbBytes = new Uint8Array(idbBuf);
        var idbMagic = checkMediaMagic(idbBytes);
        if (idbMagic === 'invalid/non-media' || idbBuf.byteLength < MIN_VALID_VIDEO_BYTES) {
          invalidPayloadError = 'Source returned invalid or empty video payload';
        } else if (!ctrl.signal.aborted && !rec.userPaused) {
          if (idbMagic !== 'unknown') rec.mimeType = idbMagic;
          var idbBlob = new Blob([idbBuf], { type: rec.mimeType });
          var stored = await StreamFlix.IndexedDB.putVideoBlob(showId, epKey, idbBlob, {
            title: rec.title,
            label: rec.label,
          });
          if (stored) {
            rec.mode = 'idb-video';
            rec.bytesWritten = idbBuf.byteLength;
            rec.totalBytes = idbBuf.byteLength;
            rec.percent = 100;
            rec.speedMBps = 0;
            rec.status = 'completed';
            completedVideo = true;
          }
        }
      }
    } catch (err) {
      if (writable) {
        try { await writable.close(); } catch (_) {}
        writable = null;
      }
      if (rec.userPaused || (err && err.reason === 'user')) {
        userAborted = true;
      } else if (isPageUnloading || ctrl.signal.reason === 'pagehide') {
        unloadingAborted = true;
      } else if (err && err.name === 'AbortError') {
        if (rec.userPaused) userAborted = true;
        else unloadingAborted = true;
      } else if (!invalidPayloadError) {
        if (/HTTP 4\d\d|not a playable|HTML\/XML/i.test(String(err && err.message || ''))) {
          invalidPayloadError = String(err.message);
        } else {
          offlineOrNetError = true;
        }
      }
    }

    if (!completedVideo) {
      rec.speedMBps = 0;
      if (invalidPayloadError) {
        rec.status = 'failed';
        rec.userPaused = true;
        rec.bytesWritten = committedOffset > 0 && !invalidPayloadError.includes('HTML') ? committedOffset : 0;
        rec.percent = rec.totalBytes > 0 ? Math.min(99.9, (rec.bytesWritten / rec.totalBytes) * 100) : 0;
        rec.lastError = invalidPayloadError;
      } else if (userAborted || rec.userPaused) {
        rec.status = 'paused';
      } else if (unloadingAborted || isPageUnloading) {
        rec.status = 'downloading';
        rec.userPaused = false;
      } else if (offlineOrNetError || (root.navigator && root.navigator.onLine === false)) {
        rec.status = 'waiting';
        rec.userPaused = false;
      } else {
        rec.status = 'paused';
      }
    }
    rec.updatedAt = Date.now();
    activeControllers.delete(taskKey);
    activeFlushPromises.delete(taskKey);
    notify(true);
  }
  async function processQueue() {
    if (isProcessing || isPageUnloading) return;
    isProcessing = true;
    try {
      while (activeQueue.length > 0 && !isPageUnloading) {
        var next = activeQueue.shift();
        if (!next) continue;
        var show = db[next.showId];
        var rec = show && show.episodes ? show.episodes[next.epKey] : null;
        if (!rec || rec.status === 'completed' || rec.userPaused || rec.status === 'paused') continue;
        await downloadSingleEpisode(next.showId, next.epKey);
      }
    } finally {
      isProcessing = false;
    }
  }

  function enqueueKey(showId, epKey) {
    if (isPageUnloading) return;
    var exists = activeQueue.some(function (t) {
      return t.showId === showId && t.epKey === epKey;
    });
    if (!exists) {
      activeQueue.push({ showId: showId, epKey: epKey });
    }
    processQueue();
  }

  function queueEpisode(item, epSpec) {
    if (!item || !(item.id || item.showId) || !epSpec) return null;
    if (!isValidDownloadUrl(epSpec.streamUrl)) {
      var prev = db[item.id || item.showId] && db[item.id || item.showId].episodes && db[item.id || item.showId].episodes[makeEpKey(epSpec)];
      if (!prev || prev.status !== 'completed') return null;
    }
    var show = ensureShowRecord(item);
    var showId = show.showId;
    var epKey = makeEpKey(epSpec);
    clearTombstone(showId, epKey);
    var existing = show.episodes[epKey];

    if (existing) {
      if (existing.status === 'completed' && existing.mode !== 'opfs-package' && existing.bytesWritten > 0) {
        return existing;
      }
      if (existing.status === 'downloading') {
        pauseTask(showId, epKey);
        return existing;
      }
      if (epSpec.streamUrl) existing.streamUrl = epSpec.streamUrl;
      if (epSpec.title) existing.title = epSpec.title;
      existing.userPaused = false;
      existing.status = 'queued';
      existing.updatedAt = Date.now();
      notify(true);
      enqueueKey(showId, epKey);
      return existing;
    }

    var rec = {
      epKey: epKey,
      isMovie: Boolean(epSpec.isMovie),
      season: epSpec.season || 1,
      episodeNumber: epSpec.episodeNumber || 1,
      episodeIndex: epSpec.episodeIndex !== undefined ? epSpec.episodeIndex : Math.max(0, (epSpec.episodeNumber || 1) - 1),
      label:
        epSpec.label ||
        epSpec.shortCode ||
        (epSpec.isMovie ? 'Full Movie' : 'S' + (epSpec.season || 1) + ' • E' + (epSpec.episodeNumber || 1)),
      title: epSpec.title || item.cleanTitle || show.title,
      streamUrl: epSpec.streamUrl || '',
      format: epSpec.format || '',
      quality: epSpec.quality || '1080p HD',
      fileName: safeSegment(epKey) + inferVideoExtAndMime(epSpec.streamUrl, epSpec.format, epSpec.title).ext,
      bytesWritten: 0,
      totalBytes: 0,
      percent: 0,
      status: 'queued',
      userPaused: false,
      mode: 'opfs-video',
      mimeType: inferVideoExtAndMime(epSpec.streamUrl, epSpec.format, epSpec.title).mime,
      updatedAt: Date.now(),
    };
    show.episodes[epKey] = rec;
    notify(true);
    enqueueKey(showId, epKey);
    return rec;
  }

  function queueBatch(item, epSpecs) {
    if (!item || !Array.isArray(epSpecs) || epSpecs.length === 0) return 0;
    var show = ensureShowRecord(item);
    var showId = show.showId;
    var queuedCount = 0;
    epSpecs.forEach(function (epSpec) {
      var epKey = makeEpKey(epSpec);
      if (!isValidDownloadUrl(epSpec.streamUrl) && !(show.episodes[epKey] && show.episodes[epKey].status === 'completed')) {
        return;
      }
      clearTombstone(showId, epKey);
      var existing = show.episodes[epKey];
      if (existing && existing.status === 'completed' && existing.mode !== 'opfs-package' && existing.bytesWritten > 0) {
        return;
      }
      if (existing) {
        if (existing.status !== 'downloading') {
          existing.userPaused = false;
          existing.status = 'queued';
          if (epSpec.streamUrl) existing.streamUrl = epSpec.streamUrl;
          enqueueKey(showId, epKey);
          queuedCount++;
        }
        return;
      }
      show.episodes[epKey] = {
        epKey: epKey,
        isMovie: Boolean(epSpec.isMovie),
        season: epSpec.season || 1,
        episodeNumber: epSpec.episodeNumber || 1,
        episodeIndex: epSpec.episodeIndex !== undefined ? epSpec.episodeIndex : Math.max(0, (epSpec.episodeNumber || 1) - 1),
        label:
          epSpec.label ||
          epSpec.shortCode ||
          'S' + (epSpec.season || 1) + ' • E' + (epSpec.episodeNumber || 1),
        title: epSpec.title || 'Episode ' + (epSpec.episodeNumber || 1),
        streamUrl: epSpec.streamUrl || '',
        format: epSpec.format || '',
        quality: epSpec.quality || '1080p HD',
        fileName: safeSegment(epKey) + inferVideoExtAndMime(epSpec.streamUrl, epSpec.format, epSpec.title).ext,
        bytesWritten: 0,
        totalBytes: 0,
        percent: 0,
        status: 'queued',
        userPaused: false,
        mode: 'opfs-video',
        mimeType: inferVideoExtAndMime(epSpec.streamUrl, epSpec.format, epSpec.title).mime,
        updatedAt: Date.now(),
      };
      enqueueKey(showId, epKey);
      queuedCount++;
    });
    notify(true);
    return queuedCount;
  }

  function pauseTask(showId, epKey) {
    var show = db[showId];
    if (!show || !show.episodes[epKey]) return;
    show.episodes[epKey].status = 'paused';
    show.episodes[epKey].userPaused = true;
    if (hasMachDownloads() && show.episodes[epKey].nativeTaskId && typeof root.Mach.downloads.pause === 'function') {
      try { root.Mach.downloads.pause(show.episodes[epKey].nativeTaskId).catch(function () {}); } catch (_) {}
    }
    var taskKey = showId + '::' + epKey;
    var ctrl = activeControllers.get(taskKey);
    if (ctrl) {
      try {
        ctrl.abort('user');
      } catch (_) {
        ctrl.abort();
      }
      activeControllers.delete(taskKey);
    }
    notify(true);
  }

  function resumeTask(showId, epKey) {
    var show = db[showId];
    if (!show || !show.episodes[epKey]) return;
    if (show.episodes[epKey].status === 'completed' && show.episodes[epKey].bytesWritten > 0) return;
    if (hasMachDownloads() && show.episodes[epKey].nativeTaskId && typeof root.Mach.downloads.resume === 'function') {
      show.episodes[epKey].userPaused = false;
      show.episodes[epKey].status = 'downloading';
      notify(true);
      try { root.Mach.downloads.resume(show.episodes[epKey].nativeTaskId).catch(function () {}); } catch (_) {}
      return;
    }
    show.episodes[epKey].userPaused = false;
    show.episodes[epKey].status = 'queued';
    notify(true);
    enqueueKey(showId, epKey);
  }

  function resumeWaitingTasks() {
    if (root.navigator && root.navigator.onLine === false) return 0;
    var resumed = 0;
    Object.values(db).forEach(function (show) {
      if (!show || !show.episodes) return;
      Object.values(show.episodes).forEach(function (ep) {
        if (!ep || ep.userPaused || ep.status === 'completed') return;
        if (ep.status === 'waiting' || ep.status === 'queued' || (ep.status === 'downloading' && !activeControllers.has(show.showId + '::' + ep.epKey))) {
          ep.status = 'queued';
          enqueueKey(show.showId, ep.epKey);
          resumed++;
        }
      });
    });
    if (resumed > 0) notify(false);
    return resumed;
  }

  async function deleteEpisode(showId, epKey) {
    var show = db[showId];
    var recDel = show && show.episodes ? show.episodes[epKey] : null;
    var nativeTaskId = recDel && recDel.nativeTaskId ? recDel.nativeTaskId : '';
    var nativeUri = recDel && recDel.nativeUri ? recDel.nativeUri : '';
    var nativePath = recDel && recDel.nativePath ? recDel.nativePath : '';
    var fileName = recDel && recDel.fileName ? recDel.fileName : '';

    addTombstone(nativeTaskId, showId, epKey);

    // Abort active web fetch + prune queue immediately
    var taskKey = showId + '::' + epKey;
    activeQueue = activeQueue.filter(function (q) { return !(q.showId === showId && q.epKey === epKey); });
    var ctrl = activeControllers.get(taskKey);
    if (ctrl) {
      try { ctrl.abort('user'); } catch (_) {}
      activeControllers.delete(taskKey);
    }

    var deletedLastOfShow = false;
    if (show && show.episodes && show.episodes[epKey]) {
      delete show.episodes[epKey];
      if (Object.keys(show.episodes).length === 0) {
        delete db[showId];
        deletedLastOfShow = true;
      }
    }
    // Synchronously flush state & trigger Downloads UI refresh BEFORE awaiting native/disk IO
    notify(true);

    if (hasMachDownloads() && nativeTaskId && typeof root.Mach.downloads.remove === 'function') {
      try { await root.Mach.downloads.remove(nativeTaskId); } catch (_) {}
    } else if (hasMachDownloads() && nativeTaskId && typeof root.Mach.downloads.cancel === 'function') {
      try { await root.Mach.downloads.cancel(nativeTaskId); } catch (_) {}
    }
    if (root.Mach && root.Mach.files && typeof root.Mach.files.deleteFile === 'function') {
      if (nativeUri) try { await root.Mach.files.deleteFile(nativeUri); } catch (_) {}
      if (nativePath && nativePath !== nativeUri) try { await root.Mach.files.deleteFile(nativePath); } catch (_) {}
    }
    if (StreamFlix.IndexedDB) {
      try { await StreamFlix.IndexedDB.deleteVideoBlob(showId, epKey); } catch (_) {}
    }
    var mediaDir = await getMediaDir();
    if (mediaDir) {
      if (deletedLastOfShow) {
        try { await mediaDir.removeEntry(safeSegment(showId), { recursive: true }); } catch (_) {}
      } else if (fileName) {
        var sDir = await getShowDir(showId, false);
        if (sDir) {
          try { await sDir.removeEntry(fileName); } catch (_) {}
        }
      }
    }
    writeOpfsManifestNow();
  }

  async function deleteShow(showId) {
    var show = db[showId];
    if (!show) return;
    var eps = Object.values(show.episodes || {});
    addTombstone('', showId, '');
    eps.forEach(function (ep) {
      if (!ep) return;
      addTombstone(ep.nativeTaskId || '', showId, ep.epKey);
      var tKey = showId + '::' + ep.epKey;
      var c = activeControllers.get(tKey);
      if (c) { try { c.abort('user'); } catch (_) {} activeControllers.delete(tKey); }
    });
    activeQueue = activeQueue.filter(function (q) { return q.showId !== showId; });
    delete db[showId];
    notify(true);

    for (var i = 0; i < eps.length; i++) {
      var ep = eps[i];
      if (!ep) continue;
      if (hasMachDownloads() && ep.nativeTaskId && typeof root.Mach.downloads.remove === 'function') {
        try { await root.Mach.downloads.remove(ep.nativeTaskId); } catch (_) {}
      }
      if (root.Mach && root.Mach.files && typeof root.Mach.files.deleteFile === 'function') {
        if (ep.nativeUri) try { await root.Mach.files.deleteFile(ep.nativeUri); } catch (_) {}
        if (ep.nativePath && ep.nativePath !== ep.nativeUri) try { await root.Mach.files.deleteFile(ep.nativePath); } catch (_) {}
      }
    }
    if (StreamFlix.IndexedDB) {
      try { await StreamFlix.IndexedDB.deleteShow(showId); } catch (_) {}
    }
    var mediaDir = await getMediaDir();
    if (mediaDir) {
      try { await mediaDir.removeEntry(safeSegment(showId), { recursive: true }); } catch (_) {}
    }
    writeOpfsManifestNow();
  }

  function toggleShowExpanded(showId) {
    if (!db[showId]) return false;
    db[showId].expanded = !db[showId].expanded;
    notify(false);
    return db[showId].expanded;
  }

  function findShow(query) {
    if (!query) return null;
    if (typeof query === 'string') {
      if (db[query]) return db[query];
      query = { id: query, url: query.indexOf('/') !== -1 ? query : '' };
    }

    var qId = query.id || query.showId || '';
    if (qId && db[qId]) return db[qId];

    var allShows = Object.values(db);
    if (allShows.length === 0) return null;

    var candidateUrls = [];
    if (query.url) candidateUrls.push(query.url);
    if (query.streamUrl) candidateUrls.push(query.streamUrl);
    if (query.seasonUrls && typeof query.seasonUrls === 'object') {
      Object.values(query.seasonUrls).forEach(function (arr) {
        if (Array.isArray(arr)) {
          arr.forEach(function (entry) {
            if (entry && entry.url) candidateUrls.push(entry.url);
          });
        }
      });
    }

    var normTargets = candidateUrls.map(normalizeUrlPath).filter(Boolean);
    var baseTargets = candidateUrls.map(stripQueryFromUrlPath).filter(Boolean);

    for (var i = 0; i < allShows.length; i++) {
      var show = allShows[i];
      if (!show) continue;
      var sUrl = normalizeUrlPath(show.url);
      var sBase = stripQueryFromUrlPath(show.url);
      if (sUrl && normTargets.indexOf(sUrl) !== -1) return show;
      if (sBase && sBase.length > 8 && baseTargets.indexOf(sBase) !== -1) return show;

      var eps = Object.values(show.episodes || {});
      for (var e = 0; e < eps.length; e++) {
        var epUrl = normalizeUrlPath(eps[e] && eps[e].streamUrl);
        if (epUrl && normTargets.indexOf(epUrl) !== -1) return show;
      }
    }

    var qTitleKey = normalizeTitleKey(query.cleanTitle || query.title || '');
    if (qTitleKey && qTitleKey.length >= 2) {
      for (var k = 0; k < allShows.length; k++) {
        var candidate = allShows[k];
        if (!candidate) continue;
        if (normalizeTitleKey(candidate.title) === qTitleKey) {
          if (!query.mediaType || !candidate.mediaType || query.mediaType === candidate.mediaType) {
            return candidate;
          }
        }
      }
    }

    return null;
  }

  function getShowEpisodes(showOrQuery, seasonFilter) {
    var show = findShow(showOrQuery);
    if (!show || !show.episodes) return [];
    var eps = Object.values(show.episodes).filter(function (ep) {
      if (!ep) return false;
      if (seasonFilter !== undefined && seasonFilter !== null && !ep.isMovie) {
        return Number(ep.season || 1) === Number(seasonFilter);
      }
      return true;
    });
    return eps.sort(function (a, b) {
      if ((a.season || 1) !== (b.season || 1)) return (a.season || 1) - (b.season || 1);
      return (a.episodeNumber || 1) - (b.episodeNumber || 1);
    });
  }

  function resolveEpisodeRecord(showOrQuery, opts) {
    var o = opts || {};
    var show = findShow(showOrQuery);
    if (!show || !show.episodes) return { show: show, rec: null, epKey: o.epKey || '' };

    var epsMap = show.episodes;
    if (o.epKey && epsMap[o.epKey]) {
      return { show: show, rec: epsMap[o.epKey], epKey: o.epKey };
    }

    if (o.season && o.episodeNumber) {
      var directKey = 's' + o.season + '-e' + o.episodeNumber;
      if (epsMap[directKey]) {
        return { show: show, rec: epsMap[directKey], epKey: directKey };
      }
    }

    var list = Object.values(epsMap);
    if (o.streamUrl) {
      var targetStream = normalizeUrlPath(o.streamUrl);
      for (var i = 0; i < list.length; i++) {
        if (list[i] && normalizeUrlPath(list[i].streamUrl) === targetStream) {
          return { show: show, rec: list[i], epKey: list[i].epKey };
        }
      }
    }

    if (o.season !== undefined && o.episodeNumber !== undefined) {
      for (var j = 0; j < list.length; j++) {
        var r = list[j];
        if (r && Number(r.season || 1) === Number(o.season) && Number(r.episodeNumber || 1) === Number(o.episodeNumber)) {
          return { show: show, rec: r, epKey: r.epKey };
        }
      }
    }

    if (o.season !== undefined && o.episodeIndex !== undefined) {
      for (var k = 0; k < list.length; k++) {
        var r2 = list[k];
        if (r2 && Number(r2.season || 1) === Number(o.season) && Number(r2.episodeIndex) === Number(o.episodeIndex)) {
          return { show: show, rec: r2, epKey: r2.epKey };
        }
      }
    }

    if (o.epKey === 'movie' || show.mediaType === 'movie') {
      if (epsMap.movie) return { show: show, rec: epsMap.movie, epKey: 'movie' };
      if (list.length === 1) return { show: show, rec: list[0], epKey: list[0].epKey };
    }

    return { show: show, rec: null, epKey: o.epKey || '' };
  }

  function getEpisodeRecord(showOrQuery, epKey, opts) {
    var resolved = resolveEpisodeRecord(showOrQuery, Object.assign({ epKey: epKey }, opts || {}));
    return resolved ? resolved.rec : null;
  }

  function hasOfflineVideo(showOrQuery, epKey, opts) {
    var rec = getEpisodeRecord(showOrQuery, epKey, opts);
    return Boolean(
      rec &&
        rec.status === 'completed' &&
        rec.mode !== 'opfs-package' &&
        (rec.bytesWritten >= MIN_VALID_VIDEO_BYTES ||
          rec.totalBytes >= MIN_VALID_VIDEO_BYTES ||
          rec.mode === 'idb-video' ||
          rec.opfsRelPath ||
          rec.opfsStreamUrl ||
          rec.nativeUri ||
          rec.nativePath ||
          rec.nativeStreamUrl)
    );
  }

  function getShowDownloads(showId) {
    return findShow(showId);
  }

  function getAllShows() {
    return Object.values(db).sort(function (a, b) {
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }

  function getTotalStorageBytes() {
    var sum = 0;
    Object.values(db).forEach(function (show) {
      Object.values(show.episodes || {}).forEach(function (ep) {
        sum += Number(ep.bytesWritten) || 0;
      });
    });
    return sum;
  }

  async function ensureLoonaFolderReady() {
    if (!root.Mach || !root.Mach.files || typeof root.Mach.files.ensureFolder !== 'function') return null;
    try {
      var cfg = getFolderConfig();
      var res = await root.Mach.files.ensureFolder('Loona', cfg.mode === 'saf' ? cfg.treeUri : '');
      return res;
    } catch (_) {
      return null;
    }
  }

  async function chooseLoonaFolder() {
    if (!root.Mach || !root.Mach.files || typeof root.Mach.files.requestFolderAccess !== 'function') {
      return { ok: false, error: 'Folder bridge requires Loona Android APK' };
    }
    try {
      var picked = await root.Mach.files.requestFolderAccess();
      if (!picked || !picked.granted) {
        return { ok: false, error: 'Folder permission not granted' };
      }
      var treeUri = picked.uri || picked.treeUri || '';
      var folderUri = treeUri;
      if (typeof root.Mach.files.ensureFolder === 'function') {
        var ensured = await root.Mach.files.ensureFolder('Loona', treeUri);
        if (ensured && ensured.ok && ensured.folderUri) {
          folderUri = ensured.folderUri;
        }
      }
      var cfg = {
        mode: 'saf',
        treeUri: treeUri,
        folderUri: folderUri,
        label: (picked.name ? picked.name + ' / Loona' : 'Device Loona Folder'),
      };
      setFolderConfig(cfg);
      await scanLoonaFolder();
      return { ok: true, config: cfg };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : 'Failed to configure folder' };
    }
  }

  function useOpfsFolder() {
    var cfg = { mode: 'opfs', treeUri: '', folderUri: '', label: 'App OPFS • Loona' };
    setFolderConfig(cfg);
    ensureLoonaFolderReady();
    return cfg;
  }

  function ingestLocalFolderFiles(files, sourceMode) {
    if (!Array.isArray(files) || files.length === 0) return 0;
    var VIDEO_EXT_RE = /\.(mp4|mkv|webm|mov|avi|m4v)$/i;
    var knownPaths = new Set();
    Object.values(db).forEach(function (show) {
      Object.values((show && show.episodes) || {}).forEach(function (ep) {
        if (ep && ep.nativePath) knownPaths.add(ep.nativePath);
        if (ep && ep.nativeUri) knownPaths.add(ep.nativeUri);
        if (ep && ep.opfsRelPath) knownPaths.add(ep.opfsRelPath);
      });
    });

    var imported = 0;
    files.forEach(function (f) {
      if (!f || f.isDirectory) return;
      var fname = f.name || '';
      var size = Number(f.size || 0);
      if (!VIDEO_EXT_RE.test(fname) || (size > 0 && size < MIN_VALID_VIDEO_BYTES)) return;
      var fUri = f.uri || '';
      var fPath = f.path || '';
      var fRel = f.relPath || '';
      if ((fPath && knownPaths.has(fPath)) || (fUri && knownPaths.has(fUri)) || (fRel && knownPaths.has(fRel))) return;

      var cleanTitle = cleanMediaTitle(fname);
      var showId = 'local_' + safeSegment(cleanTitle);
      if (isTombstoned('', showId, 'movie')) return;
      var fmtInfo = inferVideoExtAndMime(fname, '', fname);
      db[showId] = {
        showId: showId,
        title: cleanTitle,
        poster: '',
        bg: '',
        mediaType: 'movie',
        year: null,
        url: '',
        synopsis: 'Local video loaded from your Loona folder.',
        expanded: false,
        episodes: {
          movie: {
            epKey: 'movie',
            isMovie: true,
            season: 1,
            episodeNumber: 1,
            episodeIndex: 0,
            label: 'Local File',
            title: cleanTitle,
            streamUrl: '',
            quality: 'Local',
            fileName: fname,
            nativeFileName: fname,
            nativeUri: fUri,
            nativePath: fPath,
            opfsRelPath: fRel,
            opfsStreamUrl: f.streamUrl || '',
            bytesWritten: size || MIN_VALID_VIDEO_BYTES,
            totalBytes: size || MIN_VALID_VIDEO_BYTES,
            percent: 100,
            status: 'completed',
            userPaused: false,
            mode: sourceMode || 'mach-native',
            mimeType: f.mimeType || fmtInfo.mime,
            updatedAt: Number(f.modifiedAt || Date.now()),
          }
        },
        updatedAt: Number(f.modifiedAt || Date.now()),
      };
      imported++;
    });
    if (imported > 0) notify(true);
    return imported;
  }

  async function scanLoonaFolder() {
    if (!root.Mach) return 0;
    var count = 0;
    try {
      if (root.Mach.downloads && typeof root.Mach.downloads.listOpfsFiles === 'function') {
        var opfsRes = await root.Mach.downloads.listOpfsFiles();
        if (opfsRes && opfsRes.ok && Array.isArray(opfsRes.files)) {
          count += ingestLocalFolderFiles(opfsRes.files, 'mach-native');
        }
      }
      var cfg = getFolderConfig();
      if (cfg.mode === 'saf' && cfg.folderUri && root.Mach.files && typeof root.Mach.files.listFolder === 'function') {
        var safRes = await root.Mach.files.listFolder(cfg.folderUri);
        if (safRes && safRes.ok && Array.isArray(safRes.items)) {
          count += ingestLocalFolderFiles(safRes.items, 'mach-native');
        }
      }
    } catch (_) {}
    return count;
  }

  async function getPlayableCandidates(showOrId, epKey, opts) {
    await ready();
    var o = Object.assign({ epKey: epKey }, opts || {});
    var resolved = resolveEpisodeRecord(showOrId, o);
    var show = resolved ? resolved.show : null;
    var rec = resolved ? resolved.rec : null;
    var targetShowId = show ? show.showId : (typeof showOrId === 'string' ? showOrId : (showOrId && showOrId.id) || '');
    var matchedEpKey = (rec && rec.epKey) || (resolved && resolved.epKey) || o.epKey || '';
    if (!rec && targetShowId && db[targetShowId] && db[targetShowId].episodes) {
      rec = db[targetShowId].episodes[matchedEpKey] || null;
    }
    var urls = [];
    function pushUrl(u) {
      if (u && urls.indexOf(u) === -1) urls.push(u);
    }

    // 1. PRIMARY (Exact MadHata method): Browser OPFS -> getFile() -> file.slice(0, size, mime) -> URL.createObjectURL()
    if (targetShowId) {
      try {
        var showDir = await getShowDir(targetShowId, false);
        if (showDir) {
          var candidates = [];
          if (rec && rec.fileName) candidates.push(rec.fileName);
          if (rec && rec.nativeFileName) candidates.push(rec.nativeFileName);
          if (matchedEpKey) {
            candidates.push(safeSegment(matchedEpKey) + '.mkv');
            candidates.push(safeSegment(matchedEpKey) + '.mp4');
            candidates.push(safeSegment(matchedEpKey) + '.webm');
            candidates.push(safeSegment(matchedEpKey) + '.bin');
          }
          candidates.push('stream.mp4');
          candidates.push('stream.bin');
          var seen = {};
          for (var i = 0; i < candidates.length; i++) {
            var fname = candidates[i];
            if (!fname || seen[fname]) continue;
            seen[fname] = true;
            try {
              var fh = await showDir.getFileHandle(fname, { create: false });
              var file = await fh.getFile();
              if (file && file.size >= MIN_VALID_VIDEO_BYTES) {
                var head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
                var magic = checkMediaMagic(head);
                if (magic !== 'invalid/non-media') {
                  var mime = magic !== 'unknown' ? magic : ((rec && rec.mimeType) || inferVideoExtAndMime('', '', fname).mime || 'video/mp4');
                  pushUrl(URL.createObjectURL(file.slice(0, file.size, mime)));
                  break;
                }
              }
            } catch (_) {}
          }
        }
      } catch (_) {}
    }

    // 2. IndexedDB Blob fallback -> URL.createObjectURL()
    if (StreamFlix.IndexedDB && targetShowId && ((rec && rec.epKey) || matchedEpKey)) {
      try {
        var idbBlob = await StreamFlix.IndexedDB.getVideoBlob(targetShowId, (rec && rec.epKey) || matchedEpKey);
        if (idbBlob && idbBlob.size >= MIN_VALID_VIDEO_BYTES) {
          var idbMime = (rec && rec.mimeType) || idbBlob.type || 'video/mp4';
          pushUrl(URL.createObjectURL(idbBlob.slice(0, idbBlob.size, idbMime)));
        }
      } catch (_) {}
    }

    // 3. Existing Native APK downloads fallback (keeps EVERY previously downloaded video working — zero nulls!)
    if (rec && rec.status === 'completed') {
      if (hasMachDownloads() && (rec.opfsRelPath || rec.nativeTaskId) && typeof root.Mach.downloads.verifyFile === 'function') {
        try {
          var vf = await root.Mach.downloads.verifyFile(rec.opfsRelPath || rec.nativeTaskId);
          if (vf && vf.ok && vf.exists && Number(vf.size || 0) >= MIN_VALID_VIDEO_BYTES) {
            if (vf.mimeType) rec.mimeType = vf.mimeType;
            if (vf.streamUrl) pushUrl(vf.streamUrl);
            if (vf.uri) {
              var vo = (root.location && /^https?:/i.test(root.location.origin)) ? root.location.origin : 'https://appassets.androidplatform.net';
              pushUrl(vo + '/__mach_media__?uri=' + encodeURIComponent(vf.uri));
            }
          }
        } catch (_) {}
      }
      if (rec.opfsStreamUrl) pushUrl(rec.opfsStreamUrl);
      if (rec.opfsRelPath && root.Mach && root.Mach.downloads && typeof root.Mach.downloads.getOpfsUrl === 'function') {
        pushUrl(root.Mach.downloads.getOpfsUrl(rec.opfsRelPath));
      }
      var mediaRef = rec.nativeUri || rec.nativePath;
      if (mediaRef) {
        var baseOrigin = (root.location && root.location.origin && /^https?:/i.test(root.location.origin))
          ? root.location.origin
          : 'https://appassets.androidplatform.net';
        pushUrl(baseOrigin + '/__mach_media__?uri=' + encodeURIComponent(mediaRef));
      }
      if (rec.nativeStreamUrl) pushUrl(rec.nativeStreamUrl);
    }

    return urls;
  }
  async function getPlayableBlobUrl(showOrId, epKey, opts) {
    var list = await getPlayableCandidates(showOrId, epKey, opts);
    return list.length > 0 ? list[0] : null;
  }

  function subscribe(fn) {
    if (typeof fn === 'function' && listeners.indexOf(fn) === -1) {
      listeners.push(fn);
    }
  }

  function mergeManifestData(diskManifest) {
    if (!diskManifest || typeof diskManifest !== 'object') return;
    Object.keys(diskManifest).forEach(function (showId) {
      var dShow = diskManifest[showId];
      if (!dShow || !dShow.episodes) return;
      sanitizeShowRecord(dShow);
      if (!db[showId]) {
        db[showId] = dShow;
        return;
      }
      var lShow = db[showId];
      sanitizeShowRecord(lShow);
      if (!lShow.url && dShow.url) lShow.url = dShow.url;
      if (!lShow.synopsis && dShow.synopsis) lShow.synopsis = dShow.synopsis;
      if (!lShow.genres && dShow.genres) lShow.genres = dShow.genres;
      if (!lShow.rating && dShow.rating) lShow.rating = dShow.rating;
      if (!lShow.match && dShow.match) lShow.match = dShow.match;
      if (!lShow.seasonsLabel && dShow.seasonsLabel) lShow.seasonsLabel = dShow.seasonsLabel;
      if (!lShow.availableSeasons && dShow.availableSeasons) lShow.availableSeasons = dShow.availableSeasons;
      if (!lShow.seasonUrls && dShow.seasonUrls) lShow.seasonUrls = dShow.seasonUrls;
      if (!lShow._seasonDownloads && dShow._seasonDownloads) lShow._seasonDownloads = dShow._seasonDownloads;
      if (!lShow.episodes) lShow.episodes = {};
      Object.keys(dShow.episodes).forEach(function (epKey) {
        var dEp = dShow.episodes[epKey];
        var lEp = lShow.episodes[epKey];
        if (!lEp) {
          lShow.episodes[epKey] = dEp;
        } else if (dEp && dEp.status === 'completed' && dEp.mode !== 'opfs-package' && lEp.status !== 'completed') {
          lShow.episodes[epKey] = dEp;
        } else if (dEp && (dEp.bytesWritten || 0) > (lEp.bytesWritten || 0) && !lEp.userPaused) {
          lShow.episodes[epKey].bytesWritten = dEp.bytesWritten;
          lShow.episodes[epKey].percent = dEp.percent;
        }
      });
    });
  }

  async function init(onChange) {
    if (onChange) subscribe(onChange);
    if (initPromise) return initPromise;

    initPromise = (async function () {
      await requestPersistentStorage();
      loadIndexLocal();

      await ensureLoonaFolderReady();
      var diskManifest = await readOpfsManifest();
      await reconcileNativeDownloadsQueue();
      await scanLoonaFolder();
      if (diskManifest) {
        mergeManifestData(diskManifest);
      }

      var resumedCount = 0;
      var showIds = Object.keys(db);
      var isOfflineNow = Boolean(root.navigator && root.navigator.onLine === false);

      for (var i = 0; i < showIds.length; i++) {
        var show = db[showIds[i]];
        if (!show || !show.showId) continue;
        var showDir = await getShowDir(show.showId, false);
        var epKeys = Object.keys(show.episodes || {});
        for (var j = 0; j < epKeys.length; j++) {
          var ep = show.episodes[epKeys[j]];
          if (!ep) continue;

          if (ep.mode === 'opfs-package') {
            ep.mode = 'opfs-video';
            ep.status = 'paused';
            ep.userPaused = true;
            ep.percent = 0;
            ep.bytesWritten = 0;
            continue;
          }

          if (showDir && ep.fileName) {
            try {
              var fh = await showDir.getFileHandle(ep.fileName, { create: false });
              var f = await fh.getFile();
              if (f.size > 0) {
                ep.bytesWritten = f.size;
                if (ep.status === 'completed') {
                  if (!ep.totalBytes || ep.totalBytes < f.size) ep.totalBytes = f.size;
                  ep.percent = 100;
                } else if (ep.totalBytes > 0) {
                  if (f.size >= ep.totalBytes) {
                    ep.status = 'completed';
                    ep.percent = 100;
                  } else {
                    ep.percent = Math.min(99.9, (f.size / ep.totalBytes) * 100);
                  }
                }
              }
            } catch (_) {}
          }

          var shouldAutoContinue =
            !ep.userPaused &&
            (ep.status === 'downloading' || ep.status === 'queued' || ep.status === 'waiting');

          if (shouldAutoContinue) {
            if (isOfflineNow) {
              ep.status = 'waiting';
            } else {
              ep.status = 'queued';
              enqueueKey(show.showId, ep.epKey);
              resumedCount++;
            }
          }
        }
      }

      hasInitialized = true;
      notify(true);
      return resumedCount;
    })();

    return initPromise;
  }

  function ready() {
    if (hasInitialized && initPromise) return initPromise;
    return init();
  }

  function handleUnload() {
    isPageUnloading = true;
    saveIndexLocal();
    activeControllers.forEach(function (ctrl, key) {
      // Do not mark userPaused; keep downloading/queued so next page continues from exact bytes
      var parts = key.split('::');
      if (parts.length === 2 && db[parts[0]] && db[parts[0]].episodes[parts[1]]) {
        var r = db[parts[0]].episodes[parts[1]];
        if (!r.userPaused && r.status !== 'completed') {
          r.status = 'downloading';
        }
      }
      try {
        ctrl.abort('pagehide');
      } catch (_) {
        try {
          ctrl.abort();
        } catch (_) {}
      }
    });
    saveIndexLocal();
    writeOpfsManifestNow();
  }

  root.addEventListener('pagehide', handleUnload);
  root.addEventListener('beforeunload', handleUnload);
  root.addEventListener('online', function () {
    resumeWaitingTasks();
  });

  // Auto-hydrate OPFS background downloads on whichever page the user navigates to
  var bootstrapAutoInit = function () {
    init().catch(function () {});
  };
  if (root.document && root.document.readyState === 'loading') {
    root.document.addEventListener('DOMContentLoaded', bootstrapAutoInit, { once: true });
  } else {
    root.setTimeout(bootstrapAutoInit, 0);
  }

  async function getPlayableLanLoopbackUrl(showOrQuery, epKey, opts) {
    await ready();
    if (!root.Mach || !root.Mach.wifi || typeof root.Mach.wifi.exposeMedia !== 'function') return '';
    var share = getHostShareSource(showOrQuery, epKey, opts);
    if (!share || !share.uri) {
      await reconcileNativeDownloadsQueue();
      share = getHostShareSource(showOrQuery, epKey, opts);
    }
    if (!share || !share.uri) return '';
    var resolved = resolveEpisodeRecord(showOrQuery, Object.assign({ epKey: epKey }, opts || {}));
    var sId = (resolved && resolved.show && resolved.show.showId) || 'loona';
    var eId = (resolved && resolved.epKey) || epKey || 'movie';
    var cleanId = (sId + '_' + eId).replace(/[^a-zA-Z0-9._-]/g, '_');
    try {
      var res = await root.Mach.wifi.exposeMedia({
        uriOrPath: share.uri,
        id: cleanId,
        mimeType: (resolved && resolved.rec && resolved.rec.mimeType) || inferVideoExtAndMime(share.uri, '', share.fileName).mime,
        title: (resolved && resolved.rec && resolved.rec.title) || 'Loona Offline',
      });
      if (res && res.ok !== false && res.port && (res.id || res.mediaId)) {
        var rawLocal = 'http://127.0.0.1:' + Number(res.port) + '/media/' + encodeURIComponent(String(res.id || res.mediaId));
        if (typeof root.Mach.wifi.getLanProxyUrl === 'function') {
          return root.Mach.wifi.getLanProxyUrl(rawLocal);
        }
        return rawLocal;
      }
    } catch (_) {}
    return '';
  }

  function getCompletedLocalCatalog() {
    var out = [];
    Object.values(db).forEach(function (show) {
      if (!show || !show.episodes) return;
      Object.values(show.episodes).forEach(function (ep) {
        if (!ep || ep.status !== 'completed' || ep.mode === 'opfs-package') return;
        var uri = ep.nativeUri || ep.nativePath || '';
        if (!uri) return;
        out.push({
          showId: show.showId,
          title: show.title || ep.title || 'Movie',
          epKey: ep.epKey || 'movie',
          epLabel: ep.isMovie ? 'Full Movie' : (ep.label || 'S' + (ep.season || 1) + ' • E' + (ep.episodeNumber || 1)),
          epTitle: ep.title || show.title || 'Episode',
          isMovie: Boolean(ep.isMovie),
          mediaType: show.mediaType || (ep.isMovie ? 'movie' : 'series'),
          season: Number(ep.season) || 1,
          episodeNumber: Number(ep.episodeNumber) || 1,
          episodeIndex: Number(ep.episodeIndex) || 0,
          year: show.year || null,
          poster: show.poster || '',
          bg: show.bg || show.poster || '',
          url: show.url || '',
          bytes: Number(ep.bytesWritten || ep.totalBytes || 0),
          mimeType: ep.mimeType || inferVideoExtAndMime(uri, ep.format, ep.fileName).mime,
          uri: uri,
        });
      });
    });
    return out;
  }

  function getHostShareSource(showOrQuery, epKey, opts) {
    var resolved = resolveEpisodeRecord(showOrQuery, Object.assign({ epKey: epKey }, opts || {}));
    var rec = resolved && resolved.rec;
    if (!rec || rec.status !== 'completed') return null;
    if (rec.nativeUri || rec.nativePath || rec.opfsRelPath) {
      return {
        uri: rec.nativeUri || rec.nativePath || ('opfs://' + rec.opfsRelPath),
        mimeType: rec.mimeType || 'video/mp4',
        fileName: rec.nativeFileName || rec.fileName || 'video.mp4',
        bytes: rec.bytesWritten || rec.totalBytes || 0,
      };
    }
    return null;
  }

  StreamFlix.OPFS = {
    getHostShareSource: getHostShareSource,
    getPlayableLanLoopbackUrl: getPlayableLanLoopbackUrl,
    getCompletedLocalCatalog: getCompletedLocalCatalog,
    reconcileNativeDownloadsQueue: reconcileNativeDownloadsQueue,
    init: init,
    ready: ready,
    subscribe: subscribe,
    queueEpisode: queueEpisode,
    queueBatch: queueBatch,
    pauseTask: pauseTask,
    resumeTask: resumeTask,
    resumeWaitingTasks: resumeWaitingTasks,
    deleteEpisode: deleteEpisode,
    deleteShow: deleteShow,
    toggleShowExpanded: toggleShowExpanded,
    findShow: findShow,
    getShowEpisodes: getShowEpisodes,
    resolveEpisodeRecord: resolveEpisodeRecord,
    getEpisodeRecord: getEpisodeRecord,
    hasOfflineVideo: hasOfflineVideo,
    getShowDownloads: getShowDownloads,
    getAllShows: getAllShows,
    getTotalStorageBytes: getTotalStorageBytes,
    getFolderConfig: getFolderConfig,
    chooseLoonaFolder: chooseLoonaFolder,
    useOpfsFolder: useOpfsFolder,
    scanLoonaFolder: scanLoonaFolder,
    cleanMediaTitle: cleanMediaTitle,
    getPlayableCandidates: getPlayableCandidates,
    getPlayableBlobUrl: getPlayableBlobUrl,
    updateShowMetadata: updateShowMetadata,
  };
})(window);
