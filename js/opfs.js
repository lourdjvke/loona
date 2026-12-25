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
  var MANIFEST_FILE = 'opfs_manifest.json';
  var OPFS_DIR_NAME = 'streamflix_offline';
  var SAMPLE_OFFLINE_VIDEO = './public/assets/videos/offline-sample.mp4';
  var SEGMENT_FLUSH_BYTES = 512 * 1024;

  var db = {}; // { [showId]: { showId, title, poster, bg, mediaType, year, url, expanded, ..., episodes: { [epKey]: rec } } }
  var activeControllers = new Map(); // key: showId + '::' + epKey -> AbortController
  var activeFlushPromises = new Map();
  var nativeListenersAttached = false;
  var bgUnrestrictedRequested = false;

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
          var expected = safeSegment(s.showId) + '_' + safeSegment(ep.epKey) + '.mp4';
          if (tFile === expected) return { show: s, rec: ep };
        }
      }
    }
    return null;
  }

  function applyNativeTaskToRecord(task, eventKind) {
    var hit = findRecordByNativeTask(task);
    if (!hit) return false;
    var rec = hit.rec;
    if (task.id && !rec.nativeTaskId) rec.nativeTaskId = task.id;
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
    if (st === 'completed' || st === 'done') {
      var doneBytes = Number(task.bytesDownloaded || task.bytesWritten || task.totalBytes || rec.bytesWritten || 0);
      if (doneBytes > 0 && doneBytes < 4096) {
        rec.status = 'waiting';
        rec.lastError = 'Downloaded file appears incomplete or invalid';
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
    } else if (st === 'paused') {
      rec.status = 'paused';
      rec.userPaused = true;
    } else if (st === 'failed' || st === 'error') {
      rec.status = 'waiting';
      rec.lastError = task.error || 'Download interrupted';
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
  async function downloadSingleEpisode(showId, epKey) {
    var show = db[showId];
    if (!show || !show.episodes[epKey]) return;
    var rec = show.episodes[epKey];
    if (rec.userPaused) {
      rec.status = 'paused';
      return;
    }
    if (rec.status === 'completed' && rec.mode !== 'opfs-package' && rec.bytesWritten > 0) return;

    var rawStreamUrl = rec.streamUrl || SAMPLE_OFFLINE_VIDEO;
    var isRemote = /^https?:\/\//i.test(rawStreamUrl);
    if (isRemote && root.navigator && root.navigator.onLine === false) {
      rec.status = 'waiting';
      rec.updatedAt = Date.now();
      notify(true);
      return;
    }

    if (hasMachDownloads() && isRemote) {
      attachNativeDownloadListeners();
      var fetchUrlNative = rawStreamUrl;
      if (fetchUrlNative.indexOf('/api/stream?url=') === -1 && fetchUrlNative.indexOf('localhost') === -1 && fetchUrlNative.indexOf('/__mach_') === -1) {
        fetchUrlNative = 'https://movies-worker.codalchemy.workers.dev/api/stream?url=' + encodeURIComponent(fetchUrlNative);
      }
      if (!bgUnrestrictedRequested && root.Mach.background && typeof root.Mach.background.ensureUnrestricted === 'function') {
        bgUnrestrictedRequested = true;
        root.Mach.background.ensureUnrestricted().catch(function () {});
      }
      var nFileName = safeSegment(showId) + '_' + safeSegment(epKey) + '.mp4';
      rec.nativeFileName = nFileName;
      rec.mode = 'mach-native';
      rec.status = 'downloading';
      rec.userPaused = false;
      rec.updatedAt = Date.now();
      notify(true);
      try {
        var dlRes = await root.Mach.downloads.start({
          url: fetchUrlNative,
          fileName: nFileName,
          subFolder: 'Loona/' + safeSegment(showId),
          saveTo: 'opfs',
          mimeType: 'video/mp4',
          notifyProgress: true,
        });
        if (dlRes && dlRes.taskId) {
          rec.nativeTaskId = dlRes.taskId;
        } else if (dlRes && dlRes.id) {
          rec.nativeTaskId = dlRes.id;
        }
        notify(true);
        return;
      } catch (nativeErr) {
        // Fall through cleanly to WebView OPFS stream download if native call rejected
      }
    }

    var taskKey = showId + '::' + epKey;
    var ctrl = new AbortController();
    activeControllers.set(taskKey, ctrl);
    rec.status = 'downloading';
    rec.userPaused = false;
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
        if (rec.totalBytes > 0 && resumeOffset >= rec.totalBytes) {
          rec.status = 'completed';
          rec.percent = 100;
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

    var pendingChunks = [];
    var pendingLength = 0;
    var committedOffset = resumeOffset;

    async function flushPendingChunksToOpfs() {
      if (!fileHandle || pendingLength <= 0) return;
      var payload = concatUint8Arrays(pendingChunks, pendingLength);
      pendingChunks = [];
      pendingLength = 0;
      var writable = await fileHandle.createWritable({
        keepExistingData: committedOffset > 0,
      });
      if (committedOffset > 0) {
        await writable.seek(committedOffset);
      }
      await writable.write(payload);
      await writable.close();
      committedOffset += payload.byteLength;
      rec.bytesWritten = committedOffset;
      if (rec.totalBytes > 0) {
        rec.percent = Math.min(99.9, (rec.bytesWritten / rec.totalBytes) * 100);
      }
      notify(true);
    }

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
            var rangeStart = parseRangeStart(res);
            var serverSupportsResume = res.status === 206 && (rangeStart === null || rangeStart === resumeOffset);
            var bytesToSkip = 0;

            if (!serverSupportsResume && resumeOffset > 0) {
              // Server returned full 200 stream from byte 0 instead of 206:
              // preserve committed 0..resumeOffset chunks on OPFS disk and fast-skip duplicate leading bytes!
              bytesToSkip = rangeStart !== null && rangeStart < resumeOffset
                ? resumeOffset - rangeStart
                : resumeOffset;
              committedOffset = resumeOffset;
            }

            var parsedTotal = parseTotalBytesFromHeaders(res, serverSupportsResume ? resumeOffset : 0);
            if (parsedTotal > 0 && parsedTotal >= committedOffset) {
              rec.totalBytes = parsedTotal;
            }

            var reader = res.body ? res.body.getReader() : null;
            var lastUiTick = 0;
            if (reader) {
              while (true) {
                var chunk = await reader.read();
                if (chunk.done) break;
                if (ctrl.signal.aborted || rec.userPaused || isPageUnloading) {
                  if (rec.userPaused) userAborted = true;
                  else if (isPageUnloading) unloadingAborted = true;
                  break;
                }

                var val = chunk.value;
                if (bytesToSkip > 0) {
                  if (val.byteLength <= bytesToSkip) {
                    bytesToSkip -= val.byteLength;
                    continue;
                  } else {
                    val = val.subarray(bytesToSkip);
                    bytesToSkip = 0;
                  }
                }

                if (val.byteLength > 0) {
                  pendingChunks.push(val);
                  pendingLength += val.byteLength;
                  rec.bytesWritten = committedOffset + pendingLength;
                  if (rec.totalBytes > 0) {
                    rec.percent = Math.min(99.9, (rec.bytesWritten / rec.totalBytes) * 100);
                  }
                }

                if (pendingLength >= SEGMENT_FLUSH_BYTES) {
                  var fp = flushPendingChunksToOpfs();
                  activeFlushPromises.set(taskKey, fp);
                  await fp;
                  activeFlushPromises.delete(taskKey);
                } else {
                  var now = Date.now();
                  if (now - lastUiTick > 220) {
                    lastUiTick = now;
                    notify(false);
                  }
                }
              }
            } else {
              var fullBuf = new Uint8Array(await res.arrayBuffer());
              if (bytesToSkip > 0) {
                fullBuf = bytesToSkip < fullBuf.byteLength ? fullBuf.subarray(bytesToSkip) : new Uint8Array(0);
              }
              if (fullBuf.byteLength > 0) {
                pendingChunks.push(fullBuf);
                pendingLength += fullBuf.byteLength;
              }
            }

            if (pendingLength > 0) {
              var finalFp = flushPendingChunksToOpfs();
              activeFlushPromises.set(taskKey, finalFp);
              await finalFp;
              activeFlushPromises.delete(taskKey);
            }

            if (!userAborted && !unloadingAborted && !ctrl.signal.aborted && committedOffset > 0) {
              rec.bytesWritten = committedOffset;
              if (!rec.totalBytes || rec.totalBytes < rec.bytesWritten) {
                rec.totalBytes = rec.bytesWritten;
              }
              rec.status = 'completed';
              rec.percent = 100;
              completedVideo = true;
            }
          } else if (StreamFlix.IndexedDB) {
            var idbBuf = await res.arrayBuffer();
            if (!ctrl.signal.aborted && !rec.userPaused && idbBuf.byteLength > 0) {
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
      } else {
        offlineOrNetError = res.status >= 500 || (root.navigator && root.navigator.onLine === false);
      }
    } catch (err) {
      // Flush any buffered chunks that arrived right before abort/reload/disconnect!
      if (pendingLength > 0) {
        try {
          await flushPendingChunksToOpfs();
        } catch (_) {}
      }
      if (rec.userPaused || (err && err.reason === 'user')) {
        userAborted = true;
      } else if (isPageUnloading || ctrl.signal.reason === 'pagehide') {
        unloadingAborted = true;
      } else if (err && err.name === 'AbortError') {
        if (rec.userPaused) userAborted = true;
        else unloadingAborted = true;
      } else {
        offlineOrNetError = true;
      }
    }

    if (!completedVideo) {
      if (userAborted || rec.userPaused) {
        rec.status = 'paused';
      } else if (unloadingAborted || isPageUnloading) {
        // Preserve active status so reloaded or navigated-to page auto-resumes from committedOffset!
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
      quality: epSpec.quality || '1080p HD',
      fileName: safeSegment(epKey) + '.bin',
      bytesWritten: 0,
      totalBytes: 0,
      percent: 0,
      status: 'queued',
      userPaused: false,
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
        quality: epSpec.quality || '1080p HD',
        fileName: safeSegment(epKey) + '.bin',
        bytesWritten: 0,
        totalBytes: 0,
        percent: 0,
        status: 'queued',
        userPaused: false,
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
    var recDel = db[showId] && db[showId].episodes ? db[showId].episodes[epKey] : null;
    if (hasMachDownloads() && recDel && recDel.nativeTaskId && typeof root.Mach.downloads.cancel === 'function') {
      try { await root.Mach.downloads.cancel(recDel.nativeTaskId); } catch (_) {}
    }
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
        (rec.bytesWritten > 0 || rec.mode === 'idb-video' || rec.mode === 'mach-native')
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
    if (hasMachDownloads() && (!rec || rec.status !== 'completed' || (!rec.nativeUri && !rec.nativePath && !rec.nativeStreamUrl))) {
      await reconcileNativeDownloadsQueue();
      resolved = resolveEpisodeRecord(query, Object.assign({ epKey: epKey }, o));
      show = resolved && resolved.show;
      rec = resolved && resolved.rec;
      matchedEpKey = (resolved && resolved.epKey) || matchedEpKey;
    }
    if (rec && rec.status === 'completed' && (rec.opfsStreamUrl || rec.opfsRelPath || rec.nativeUri || rec.nativePath || rec.nativeStreamUrl)) {
      if (rec.opfsStreamUrl) return rec.opfsStreamUrl;
      if (rec.opfsRelPath && root.Mach && root.Mach.downloads && typeof root.Mach.downloads.getOpfsUrl === 'function') {
        var u = root.Mach.downloads.getOpfsUrl(rec.opfsRelPath);
        if (u) return u;
      }
      var mediaRef = rec.nativeUri || rec.nativePath;
      if (mediaRef && root.location && root.location.origin && /^https?:/i.test(root.location.origin)) {
        return root.location.origin + '/__mach_media__?uri=' + encodeURIComponent(mediaRef);
      }
      if (rec.nativeStreamUrl) return rec.nativeStreamUrl;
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

      var diskManifest = await readOpfsManifest();
      await reconcileNativeDownloadsQueue();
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
              } else if (ep.status === 'completed' && ep.mode === 'opfs-video') {
                ep.status = 'paused';
                ep.percent = 0;
                ep.bytesWritten = 0;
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
        mimeType: 'video/mp4',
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
          mimeType: 'video/mp4',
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
    getPlayableBlobUrl: getPlayableBlobUrl,
    updateShowMetadata: updateShowMetadata,
  };
})(window);
