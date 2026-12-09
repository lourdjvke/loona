/**
 * Pure Vanilla JS Helper: Resumable OPFS Download Manager & Offline Storage
 * Stores downloads inside the browser Origin Private File System (OPFS),
 * batches series episodes continuously, resumes interrupted downloads cleanly,
 * and resolves offline files by showId, URL, season, episode, or epKey.
 */
(function (root) {
  'use strict';

  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});
  var INDEX_KEY = 'streamflix_opfs_downloads_v1';
  var MANIFEST_FILE = 'opfs_manifest.json';
  var OPFS_DIR_NAME = 'streamflix_offline';
  var SAMPLE_OFFLINE_VIDEO = './public/assets/videos/offline-sample.mp4';

  var db = {}; // { [showId]: { showId, title, poster, bg, mediaType, year, url, expanded, episodes: { [epKey]: rec } } }
  var activeControllers = new Map(); // key: showId + '::' + epKey -> AbortController
  var activeQueue = [];
  var isProcessing = false;
  var listeners = [];
  var rootDirPromise = null;
  var persistTimer = null;
  var initPromise = null;
  var hasInitialized = false;

  function loadIndexLocal() {
    try {
      var raw = root.localStorage ? root.localStorage.getItem(INDEX_KEY) : null;
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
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
    if (!db[showId]) {
      db[showId] = {
        showId: showId,
        title: item.cleanTitle || item.title || showId,
        poster: item.poster || './public/assets/images/witcher-bg.png',
        bg: item.bg || item.poster || './public/assets/images/witcher-bg.png',
        mediaType: item.mediaType || 'movie',
        year: item.year || 2026,
        url: item.url || '',
        synopsis: item.synopsis || '',
        genres: Array.isArray(item.genres) ? item.genres.slice() : undefined,
        rating: item.rating || '',
        match: item.match || '',
        seasonsLabel: item.seasonsLabel || '',
        availableSeasons: Array.isArray(item.availableSeasons) ? item.availableSeasons.slice() : undefined,
        expanded: false,
        episodes: {},
        updatedAt: Date.now(),
      };
    } else {
      if (item.poster) db[showId].poster = item.poster;
      if (item.bg) db[showId].bg = item.bg;
      if (item.cleanTitle || item.title) db[showId].title = item.cleanTitle || item.title;
      if (item.url) db[showId].url = item.url;
      if (item.synopsis) db[showId].synopsis = item.synopsis;
      if (Array.isArray(item.genres) && item.genres.length > 0) db[showId].genres = item.genres.slice();
      if (item.seasonsLabel) db[showId].seasonsLabel = item.seasonsLabel;
      if (Array.isArray(item.availableSeasons) && item.availableSeasons.length > 0) {
        db[showId].availableSeasons = item.availableSeasons.slice();
      }
      db[showId].updatedAt = Date.now();
    }
    return db[showId];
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

  /**
   * Streams directly to OPFS with Range: bytes=<offset>- resume.
   * Falls back to IndexedDB ONLY when the browser lacks OPFS write access.
   * Never creates fake 'opfs-package' completions when offline or when a video fetch fails.
   */
  async function downloadSingleEpisode(showId, epKey) {
    var show = db[showId];
    if (!show || !show.episodes[epKey]) return;
    var rec = show.episodes[epKey];
    if (rec.status === 'completed' && rec.mode !== 'opfs-package' && rec.bytesWritten > 0) return;

    var rawStreamUrl = rec.streamUrl || SAMPLE_OFFLINE_VIDEO;
    var isRemote = /^https?:\/\//i.test(rawStreamUrl);
    if (isRemote && root.navigator && root.navigator.onLine === false) {
      rec.status = 'paused';
      rec.updatedAt = Date.now();
      notify(true);
      return;
    }

    var taskKey = showId + '::' + epKey;
    var ctrl = new AbortController();
    activeControllers.set(taskKey, ctrl);
    rec.status = 'downloading';
    rec.updatedAt = Date.now();
    notify(false);

    var showDir = await getShowDir(showId, true);
    var fileHandle = null;
    var resumeOffset = 0;

    if (showDir) {
      try {
        fileHandle = await showDir.getFileHandle(rec.fileName || safeSegment(epKey) + '.bin', { create: true });
        if (!rec.fileName) rec.fileName = safeSegment(epKey) + '.bin';
        var existingFile = await fileHandle.getFile();
        resumeOffset = existingFile.size || 0;
        rec.bytesWritten = resumeOffset;
      } catch (_) {
        fileHandle = null;
      }
    }

    var completedVideo = false;
    var aborted = false;

    try {
      var fetchUrl = rawStreamUrl;
      if (isRemote && fetchUrl.indexOf('/api/stream?url=') === -1 && fetchUrl.indexOf('localhost') === -1) {
        fetchUrl = 'https://movies-worker.codalchemy.workers.dev/api/stream?url=' + encodeURIComponent(fetchUrl);
      }

      var reqHeaders = {};
      if (fileHandle && resumeOffset > 0 && rec.mode === 'opfs-video') {
        reqHeaders.Range = 'bytes=' + resumeOffset + '-';
      }

      var res = await fetch(fetchUrl, {
        headers: reqHeaders,
        signal: ctrl.signal,
      });

      if (res.ok || res.status === 206) {
        var ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.indexOf('xml') === -1 && ct.indexOf('html') === -1 && ct.indexOf('json') === -1) {
          rec.mimeType = ct && ct.indexOf('video') !== -1 ? ct : 'video/mp4';

          if (fileHandle) {
            rec.mode = 'opfs-video';
            var serverSupportsResume = res.status === 206;
            if (!serverSupportsResume && resumeOffset > 0) {
              resumeOffset = 0;
              rec.bytesWritten = 0;
            }
            var parsedTotal = parseTotalBytesFromHeaders(res, resumeOffset);
            if (parsedTotal > 0) rec.totalBytes = parsedTotal;

            var writable = await fileHandle.createWritable({
              keepExistingData: serverSupportsResume,
            });
            if (serverSupportsResume && resumeOffset > 0) {
              await writable.seek(resumeOffset);
            }

            var reader = res.body ? res.body.getReader() : null;
            var lastUiTick = 0;
            if (reader) {
              while (true) {
                var chunk = await reader.read();
                if (chunk.done) break;
                if (ctrl.signal.aborted) {
                  aborted = true;
                  break;
                }
                await writable.write(chunk.value);
                rec.bytesWritten += chunk.value.byteLength;
                if (rec.totalBytes > 0) {
                  rec.percent = Math.min(99.9, (rec.bytesWritten / rec.totalBytes) * 100);
                }
                var now = Date.now();
                if (now - lastUiTick > 220) {
                  lastUiTick = now;
                  notify(false);
                }
              }
            } else {
              var buf = new Uint8Array(await res.arrayBuffer());
              await writable.write(buf);
              rec.bytesWritten += buf.byteLength;
            }
            await writable.close();

            if (!aborted && rec.bytesWritten > 0) {
              rec.status = 'completed';
              rec.percent = 100;
              if (!rec.totalBytes || rec.totalBytes < rec.bytesWritten) {
                rec.totalBytes = rec.bytesWritten;
              }
              completedVideo = true;
            }
          } else if (StreamFlix.IndexedDB) {
            // Browser lacks OPFS: persist real Blob into IndexedDB
            var idbBuf = await res.arrayBuffer();
            if (!ctrl.signal.aborted && idbBuf.byteLength > 0) {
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
                rec.status = 'completed';
                completedVideo = true;
              }
            }
          }
        }
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        aborted = true;
      }
    }

    if (!completedVideo) {
      rec.status = 'paused';
    }
    rec.updatedAt = Date.now();
    activeControllers.delete(taskKey);
    notify(true);
  }

  async function processQueue() {
    if (isProcessing) return;
    isProcessing = true;
    try {
      while (activeQueue.length > 0) {
        var next = activeQueue.shift();
        if (!next) continue;
        var show = db[next.showId];
        var rec = show && show.episodes ? show.episodes[next.epKey] : null;
        if (!rec || rec.status === 'completed' || rec.status === 'paused') continue;
        await downloadSingleEpisode(next.showId, next.epKey);
      }
    } finally {
      isProcessing = false;
    }
  }

  function enqueueKey(showId, epKey) {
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
    var show = ensureShowRecord(item);
    var showId = show.showId;
    var epKey = makeEpKey(epSpec);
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
      quality: epSpec.quality || '1080p HD',
      fileName: safeSegment(epKey) + '.bin',
      bytesWritten: 0,
      totalBytes: 0,
      percent: 0,
      status: 'queued',
      mode: 'opfs-video',
      mimeType: 'video/mp4',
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
      var existing = show.episodes[epKey];
      if (existing && existing.status === 'completed' && existing.mode !== 'opfs-package' && existing.bytesWritten > 0) {
        return;
      }
      if (existing) {
        if (existing.status !== 'downloading') {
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
        quality: epSpec.quality || '1080p HD',
        fileName: safeSegment(epKey) + '.bin',
        bytesWritten: 0,
        totalBytes: 0,
        percent: 0,
        status: 'queued',
        mode: 'opfs-video',
        mimeType: 'video/mp4',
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
    var taskKey = showId + '::' + epKey;
    var ctrl = activeControllers.get(taskKey);
    if (ctrl) {
      ctrl.abort();
      activeControllers.delete(taskKey);
    }
    notify(true);
  }

  function resumeTask(showId, epKey) {
    var show = db[showId];
    if (!show || !show.episodes[epKey]) return;
    if (show.episodes[epKey].status === 'completed' && show.episodes[epKey].bytesWritten > 0) return;
    show.episodes[epKey].status = 'queued';
    notify(true);
    enqueueKey(showId, epKey);
  }

  async function deleteEpisode(showId, epKey) {
    pauseTask(showId, epKey);
    var show = db[showId];
    if (!show || !show.episodes[epKey]) return;
    var fileName = show.episodes[epKey].fileName;
    delete show.episodes[epKey];

    if (StreamFlix.IndexedDB) {
      try {
        await StreamFlix.IndexedDB.deleteVideoBlob(showId, epKey);
      } catch (_) {}
    }

    var remainingKeys = Object.keys(show.episodes);
    if (remainingKeys.length === 0) {
      delete db[showId];
      var mediaDir = await getMediaDir();
      if (mediaDir) {
        try {
          await mediaDir.removeEntry(safeSegment(showId), { recursive: true });
        } catch (_) {}
      }
    } else {
      var showDir = await getShowDir(showId, false);
      if (showDir && fileName) {
        try {
          await showDir.removeEntry(fileName);
        } catch (_) {}
      }
    }
    notify(true);
  }

  async function deleteShow(showId) {
    var show = db[showId];
    if (!show) return;
    Object.keys(show.episodes).forEach(function (epKey) {
      pauseTask(showId, epKey);
    });
    delete db[showId];
    if (StreamFlix.IndexedDB) {
      try {
        await StreamFlix.IndexedDB.deleteShow(showId);
      } catch (_) {}
    }
    var mediaDir = await getMediaDir();
    if (mediaDir) {
      try {
        await mediaDir.removeEntry(safeSegment(showId), { recursive: true });
      } catch (_) {}
    }
    notify(true);
  }

  function toggleShowExpanded(showId) {
    if (!db[showId]) return false;
    db[showId].expanded = !db[showId].expanded;
    notify(false);
    return db[showId].expanded;
  }

  /**
   * Canonical OPFS show lookup by exact showId, URL (or slug path), streamUrl, seasonUrls, or normalized title.
   */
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

    // 1. Exact URL / streamUrl / slug path match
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

    // 2. Normalized cleanTitle match (with optional mediaType check)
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
        (rec.bytesWritten > 0 || rec.mode === 'idb-video')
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

  async function getPlayableBlobUrl(showOrId, epKey, opts) {
    await ready();
    var o = opts || {};
    var query = o.item || showOrId;
    var resolved = resolveEpisodeRecord(query, Object.assign({ epKey: epKey }, o));
    var show = resolved && resolved.show;
    var rec = resolved && resolved.rec;
    var matchedEpKey = (resolved && resolved.epKey) || epKey || '';
    var targetShowId =
      (show && show.showId) ||
      (typeof showOrId === 'string' ? showOrId : showOrId && (showOrId.id || showOrId.showId)) ||
      '';

    if (rec && rec.mode === 'opfs-package') {
      return null;
    }

    if (rec && rec.mode === 'idb-video' && StreamFlix.IndexedDB) {
      try {
        var idbBlob = await StreamFlix.IndexedDB.getVideoBlob(targetShowId, rec.epKey || matchedEpKey);
        if (idbBlob && idbBlob.size > 0) {
          return URL.createObjectURL(idbBlob);
        }
      } catch (_) {}
      return null;
    }

    if (targetShowId) {
      try {
        var showDir = await getShowDir(targetShowId, false);
        if (showDir) {
          var candidates = [];
          if (rec && rec.fileName) candidates.push(rec.fileName);
          if (matchedEpKey) {
            candidates.push(safeSegment(matchedEpKey) + '.bin');
            candidates.push(safeSegment(matchedEpKey) + '.mp4');
          }
          if (epKey && epKey !== matchedEpKey) {
            candidates.push(safeSegment(epKey) + '.bin');
            candidates.push(safeSegment(epKey) + '.mp4');
          }

          var seen = {};
          for (var i = 0; i < candidates.length; i++) {
            var fname = candidates[i];
            if (!fname || seen[fname]) continue;
            seen[fname] = true;
            try {
              var fh = await showDir.getFileHandle(fname, { create: false });
              var file = await fh.getFile();
              if (file && file.size > 0) {
                var isComplete =
                  (rec && rec.status === 'completed') ||
                  (rec && rec.totalBytes > 0 && file.size >= rec.totalBytes) ||
                  (!rec && file.size > 1024);
                if (isComplete) {
                  if (rec && rec.status !== 'completed') {
                    rec.status = 'completed';
                    rec.percent = 100;
                    rec.bytesWritten = file.size;
                    notify(true);
                  }
                  var mime = (rec && rec.mimeType) || 'video/mp4';
                  var typedFile = file.slice(0, file.size, mime);
                  return URL.createObjectURL(typedFile);
                }
              }
            } catch (_) {}
          }
        }
      } catch (_) {}
    }

    // Secondary fallback to IndexedDB if present
    if (StreamFlix.IndexedDB && targetShowId && matchedEpKey) {
      try {
        var fallbackBlob = await StreamFlix.IndexedDB.getVideoBlob(targetShowId, matchedEpKey);
        if (fallbackBlob && fallbackBlob.size > 0) {
          return URL.createObjectURL(fallbackBlob);
        }
      } catch (_) {}
    }

    return null;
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
      if (!db[showId]) {
        db[showId] = dShow;
        return;
      }
      var lShow = db[showId];
      if (!lShow.url && dShow.url) lShow.url = dShow.url;
      if (!lShow.synopsis && dShow.synopsis) lShow.synopsis = dShow.synopsis;
      if (!lShow.episodes) lShow.episodes = {};
      Object.keys(dShow.episodes).forEach(function (epKey) {
        var dEp = dShow.episodes[epKey];
        var lEp = lShow.episodes[epKey];
        if (!lEp) {
          lShow.episodes[epKey] = dEp;
        } else if (dEp && dEp.status === 'completed' && dEp.mode !== 'opfs-package' && lEp.status !== 'completed') {
          lShow.episodes[epKey] = dEp;
        }
      });
    });
  }

  async function init(onChange) {
    if (onChange) subscribe(onChange);
    if (initPromise) return initPromise;

    initPromise = (async function () {
      loadIndexLocal();

      // Always merge disk OPFS manifest so clearing localStorage or partial updates stay intact
      var diskManifest = await readOpfsManifest();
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

          // Clean up legacy fake opfs-package records that lack actual video data
          if (ep.mode === 'opfs-package') {
            ep.mode = 'opfs-video';
            ep.status = 'paused';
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
                    ep.percent = Math.min(99, Math.round((f.size / ep.totalBytes) * 100));
                  }
                }
              } else if (ep.status === 'completed' && ep.mode === 'opfs-video') {
                ep.status = 'paused';
                ep.percent = 0;
                ep.bytesWritten = 0;
              }
            } catch (_) {}
          }

          if (ep.status === 'downloading' || ep.status === 'queued') {
            if (isOfflineNow) {
              ep.status = 'paused';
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

  // Safely close active OPFS write streams and flush index if user closes tab
  root.addEventListener('pagehide', function () {
    activeControllers.forEach(function (ctrl) {
      try {
        ctrl.abort();
      } catch (_) {}
    });
    saveIndexLocal();
  });

  StreamFlix.OPFS = {
    init: init,
    ready: ready,
    subscribe: subscribe,
    queueEpisode: queueEpisode,
    queueBatch: queueBatch,
    pauseTask: pauseTask,
    resumeTask: resumeTask,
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
    getPlayableBlobUrl: getPlayableBlobUrl,
  };
})(window);
