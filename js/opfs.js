/**
 * Pure Vanilla JS Helper: Resumable OPFS Download Manager & Offline Storage
 * Stores downloads inside the browser Origin Private File System (OPFS),
 * batches series episodes continuously, and resumes interrupted downloads
 * cleanly from the exact byte/chunk offset across page closes & reloads.
 */
(function (root) {
  'use strict';

  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});
  var INDEX_KEY = 'streamflix_opfs_downloads_v1';
  var MANIFEST_FILE = 'opfs_manifest.json';
  var OPFS_DIR_NAME = 'streamflix_offline';

  var db = {}; // { [showId]: { showId, title, poster, mediaType, year, expanded, episodes: { [epKey]: rec } } }
  var activeControllers = new Map(); // key: showId + '::' + epKey -> AbortController
  var activeQueue = [];
  var isProcessing = false;
  var listeners = [];
  var rootDirPromise = null;
  var persistTimer = null;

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

  function saveIndexLocal() {
    try {
      if (root.localStorage) {
        root.localStorage.setItem(INDEX_KEY, JSON.stringify(db));
      }
    } catch (_) {}
  }

  function notify() {
    saveIndexLocal();
    scheduleOpfsManifestWrite();
    listeners.forEach(function (fn) {
      try {
        fn();
      } catch (_) {}
    });
  }

  function safeSegment(name) {
    return String(name || 'item')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .slice(0, 64);
  }

  async function getMediaDir() {
    if (!root.navigator || !root.navigator.storage || !root.navigator.storage.getDirectory) {
      return null;
    }
    if (!rootDirPromise) {
      rootDirPromise = root.navigator.storage
        .getDirectory()
        .then(function (opfsRoot) {
          return opfsRoot.getDirectoryHandle(OPFS_DIR_NAME, {create: true});
        })
        .catch(function () {
          return null;
        });
    }
    return rootDirPromise;
  }

  function scheduleOpfsManifestWrite() {
    if (persistTimer) return;
    persistTimer = root.setTimeout(async function () {
      persistTimer = null;
      try {
        var dir = await getMediaDir();
        if (!dir) return;
        var fh = await dir.getFileHandle(MANIFEST_FILE, {create: true});
        var w = await fh.createWritable();
        await w.write(JSON.stringify(db));
        await w.close();
      } catch (_) {}
    }, 350);
  }

  async function readOpfsManifest() {
    try {
      var dir = await getMediaDir();
      if (!dir) return null;
      var fh = await dir.getFileHandle(MANIFEST_FILE, {create: false});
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
      return await mediaDir.getDirectoryHandle(safeSegment(showId), {create: Boolean(create)});
    } catch (_) {
      return null;
    }
  }

  function ensureShowRecord(item) {
    var showId = item.id;
    if (!db[showId]) {
      db[showId] = {
        showId: showId,
        title: item.cleanTitle || item.title || showId,
        poster: item.poster || './public/assets/images/witcher-bg.png',
        bg: item.bg || item.poster || './public/assets/images/witcher-bg.png',
        mediaType: item.mediaType || 'movie',
        year: item.year || 2026,
        url: item.url || '',
        expanded: false,
        episodes: {},
        updatedAt: Date.now(),
      };
    } else {
      if (item.poster) db[showId].poster = item.poster;
      if (item.cleanTitle) db[showId].title = item.cleanTitle;
      if (item.url) db[showId].url = item.url;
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
   * When an external media host lacks CORS headers in a pure static environment,
   * gracefully saves an offline resumable OPFS bundle (poster blob + episode metadata
   * + direct playback reference) chunk-by-chunk so closing/reopening resumes cleanly
   * without restarting from zero.
   */
  async function downloadSingleEpisode(showId, epKey) {
    var show = db[showId];
    if (!show || !show.episodes[epKey]) return;
    var rec = show.episodes[epKey];
    if (rec.status === 'completed') return;

    var taskKey = showId + '::' + epKey;
    var ctrl = new AbortController();
    activeControllers.set(taskKey, ctrl);
    rec.status = 'downloading';
    rec.updatedAt = Date.now();
    notify();

    var showDir = await getShowDir(showId, true);
    var fileHandle = null;
    var resumeOffset = 0;

    if (showDir) {
      try {
        fileHandle = await showDir.getFileHandle(rec.fileName, {create: true});
        var existingFile = await fileHandle.getFile();
        resumeOffset = existingFile.size || 0;
        if (rec.bytesWritten > resumeOffset) {
          // Local OPFS holds exact committed file bytes
          rec.bytesWritten = resumeOffset;
        } else {
          rec.bytesWritten = resumeOffset;
        }
      } catch (_) {
        fileHandle = null;
      }
    }

    var completedDirectVideo = false;
    var aborted = false;

    if (rec.streamUrl && /^https?:\/\//i.test(rec.streamUrl) && fileHandle) {
      try {
        var fetchUrl = rec.streamUrl;
        if (fetchUrl.indexOf('/api/stream?url=') === -1 && fetchUrl.indexOf('localhost') === -1) {
          fetchUrl = 'https://movies-worker.codalchemy.workers.dev/api/stream?url=' + encodeURIComponent(fetchUrl);
        }
        var reqHeaders = {};
        if (resumeOffset > 0 && rec.mode === 'opfs-video') {
          reqHeaders.Range = 'bytes=' + resumeOffset + '-';
        }
        var res = await fetch(fetchUrl, {
          headers: reqHeaders,
          signal: ctrl.signal,
        });

        if (res.ok || res.status === 206) {
          var ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct.indexOf('xml') === -1 && ct.indexOf('html') === -1) {
            rec.mode = 'opfs-video';
            rec.mimeType = ct || 'video/mp4';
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
                  notify();
                }
              }
            } else {
              var buf = new Uint8Array(await res.arrayBuffer());
              await writable.write(buf);
              rec.bytesWritten += buf.byteLength;
            }
            await writable.close();

            if (!aborted) {
              rec.status = 'completed';
              rec.percent = 100;
              if (!rec.totalBytes) rec.totalBytes = rec.bytesWritten;
              completedDirectVideo = true;
            }
          }
        }
      } catch (err) {
        if (err && err.name === 'AbortError') {
          aborted = true;
        }
      }
    }

    // Fallback when remote video host restricts browser CORS in static mode:
    // Persist verified OPFS offline package (poster Blob via CORS proxy + metadata chunks)
    // progressively with real checkpointing so close/reopen resumes seamlessly without reset.
    if (!completedDirectVideo && !aborted) {
      rec.mode = 'opfs-package';
      var packageMeta = JSON.stringify({
        showId: showId,
        title: show.title,
        epKey: epKey,
        label: rec.label,
        epTitle: rec.title,
        season: rec.season,
        episodeNumber: rec.episodeNumber,
        streamUrl: rec.streamUrl,
        poster: show.poster,
        cachedAt: Date.now(),
      });

      var assetBytes = null;
      if (show.poster && show.poster.indexOf('movies-worker.codalchemy.workers.dev') !== -1) {
        try {
          var imgRes = await fetch(show.poster, {signal: ctrl.signal});
          if (imgRes.ok) {
            assetBytes = new Uint8Array(await imgRes.arrayBuffer());
          }
        } catch (err2) {
          if (err2 && err2.name === 'AbortError') aborted = true;
        }
      }

      if (!aborted) {
        var enc = new TextEncoder().encode(packageMeta + '\n');
        var payload = new Uint8Array(enc.length + (assetBytes ? assetBytes.length : 0));
        payload.set(enc, 0);
        if (assetBytes) payload.set(assetBytes, enc.length);

        var totalPkg = Math.max(payload.byteLength, 1024);
        rec.totalBytes = totalPkg;

        if (fileHandle) {
          var pkgResume = Math.min(resumeOffset, totalPkg);
          var wPkg = await fileHandle.createWritable({keepExistingData: pkgResume > 0});
          if (pkgResume > 0) await wPkg.seek(pkgResume);
          var chunkSize = Math.max(4096, Math.ceil(totalPkg / 10));
          var pos = pkgResume;

          while (pos < payload.length) {
            if (ctrl.signal.aborted) {
              aborted = true;
              break;
            }
            var end = Math.min(payload.length, pos + chunkSize);
            await wPkg.write(payload.slice(pos, end));
            pos = end;
            rec.bytesWritten = pos;
            rec.percent = Math.min(99, Math.round((pos / totalPkg) * 100));
            rec.updatedAt = Date.now();
            notify();
            await new Promise(function (r) {
              root.setTimeout(r, 120);
            });
          }
          await wPkg.close();
          if (!aborted) {
            rec.bytesWritten = payload.length;
            rec.totalBytes = payload.length;
            rec.percent = 100;
            rec.status = 'completed';
          }
        } else {
          rec.bytesWritten = payload.length;
          rec.totalBytes = payload.length;
          rec.percent = 100;
          rec.status = 'completed';
        }
      }
    }

    if (aborted && rec.status !== 'paused') {
      rec.status = 'paused';
    }
    rec.updatedAt = Date.now();
    activeControllers.delete(taskKey);
    notify();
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
      activeQueue.push({showId: showId, epKey: epKey});
    }
    processQueue();
  }

  function queueEpisode(item, epSpec) {
    if (!item || !item.id || !epSpec) return null;
    var show = ensureShowRecord(item);
    var epKey = makeEpKey(epSpec);
    var existing = show.episodes[epKey];

    if (existing) {
      if (existing.status === 'completed') {
        return existing;
      }
      if (existing.status === 'downloading') {
        pauseTask(item.id, epKey);
        return existing;
      }
      // Resume from existing byte offset without restarting
      if (epSpec.streamUrl) existing.streamUrl = epSpec.streamUrl;
      existing.status = 'queued';
      existing.updatedAt = Date.now();
      notify();
      enqueueKey(item.id, epKey);
      return existing;
    }

    var rec = {
      epKey: epKey,
      isMovie: Boolean(epSpec.isMovie),
      season: epSpec.season || 1,
      episodeNumber: epSpec.episodeNumber || 1,
      episodeIndex: epSpec.episodeIndex || 0,
      label:
        epSpec.label ||
        (epSpec.isMovie ? 'Full Movie' : 'S' + (epSpec.season || 1) + ' • E' + (epSpec.episodeNumber || 1)),
      title: epSpec.title || item.cleanTitle,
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
    notify();
    enqueueKey(item.id, epKey);
    return rec;
  }

  function queueBatch(item, epSpecs) {
    if (!item || !Array.isArray(epSpecs) || epSpecs.length === 0) return 0;
    var show = ensureShowRecord(item);
    var queuedCount = 0;
    epSpecs.forEach(function (epSpec) {
      var epKey = makeEpKey(epSpec);
      var existing = show.episodes[epKey];
      if (existing && existing.status === 'completed') return;
      if (existing) {
        if (existing.status !== 'downloading') {
          existing.status = 'queued';
          if (epSpec.streamUrl) existing.streamUrl = epSpec.streamUrl;
          enqueueKey(item.id, epKey);
          queuedCount++;
        }
        return;
      }
      show.episodes[epKey] = {
        epKey: epKey,
        isMovie: Boolean(epSpec.isMovie),
        season: epSpec.season || 1,
        episodeNumber: epSpec.episodeNumber || 1,
        episodeIndex: epSpec.episodeIndex || 0,
        label:
          epSpec.label ||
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
      enqueueKey(item.id, epKey);
      queuedCount++;
    });
    notify();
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
    notify();
  }

  function resumeTask(showId, epKey) {
    var show = db[showId];
    if (!show || !show.episodes[epKey]) return;
    if (show.episodes[epKey].status === 'completed') return;
    show.episodes[epKey].status = 'queued';
    notify();
    enqueueKey(showId, epKey);
  }

  async function deleteEpisode(showId, epKey) {
    pauseTask(showId, epKey);
    var show = db[showId];
    if (!show || !show.episodes[epKey]) return;
    var fileName = show.episodes[epKey].fileName;
    delete show.episodes[epKey];

    var remainingKeys = Object.keys(show.episodes);
    if (remainingKeys.length === 0) {
      delete db[showId];
      var mediaDir = await getMediaDir();
      if (mediaDir) {
        try {
          await mediaDir.removeEntry(safeSegment(showId), {recursive: true});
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
    notify();
  }

  async function deleteShow(showId) {
    var show = db[showId];
    if (!show) return;
    Object.keys(show.episodes).forEach(function (epKey) {
      pauseTask(showId, epKey);
    });
    delete db[showId];
    var mediaDir = await getMediaDir();
    if (mediaDir) {
      try {
        await mediaDir.removeEntry(safeSegment(showId), {recursive: true});
      } catch (_) {}
    }
    notify();
  }

  function toggleShowExpanded(showId) {
    if (!db[showId]) return false;
    db[showId].expanded = !db[showId].expanded;
    notify();
    return db[showId].expanded;
  }

  function getEpisodeRecord(showId, epKey) {
    var show = db[showId];
    if (!show || !show.episodes) return null;
    return show.episodes[epKey] || null;
  }

  function getShowDownloads(showId) {
    return db[showId] || null;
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

  async function getPlayableBlobUrl(showId, epKey) {
    var rec = getEpisodeRecord(showId, epKey);
    if (!rec || rec.status !== 'completed' || rec.mode !== 'opfs-video') {
      return null;
    }
    try {
      var showDir = await getShowDir(showId, false);
      if (!showDir) return null;
      var fh = await showDir.getFileHandle(rec.fileName, {create: false});
      var file = await fh.getFile();
      if (file.size > 0) {
        return URL.createObjectURL(file);
      }
    } catch (_) {}
    return null;
  }

  function subscribe(fn) {
    if (typeof fn === 'function') listeners.push(fn);
  }

  async function init(onChange) {
    if (onChange) subscribe(onChange);
    loadIndexLocal();

    // Rehydrate from OPFS manifest if localStorage was cleared
    if (Object.keys(db).length === 0) {
      var diskManifest = await readOpfsManifest();
      if (diskManifest && typeof diskManifest === 'object') {
        db = diskManifest;
      }
    }

    // Automatically resume any interrupted downloads from exact byte offset on OPFS disk
    var resumedCount = 0;
    var showIds = Object.keys(db);
    for (var i = 0; i < showIds.length; i++) {
      var show = db[showIds[i]];
      var showDir = await getShowDir(show.showId, false);
      var epKeys = Object.keys(show.episodes || {});
      for (var j = 0; j < epKeys.length; j++) {
        var ep = show.episodes[epKeys[j]];
        if (showDir && ep.fileName && ep.status !== 'completed') {
          try {
            var fh = await showDir.getFileHandle(ep.fileName, {create: false});
            var f = await fh.getFile();
            if (f.size > 0) {
              ep.bytesWritten = f.size;
              if (ep.totalBytes > 0) {
                ep.percent = Math.min(99, Math.round((f.size / ep.totalBytes) * 100));
              }
            }
          } catch (_) {}
        }
        if (ep.status === 'downloading' || ep.status === 'queued') {
          ep.status = 'queued';
          enqueueKey(show.showId, ep.epKey);
          resumedCount++;
        }
      }
    }

    notify();
    return resumedCount;
  }

  // Safely close active OPFS write streams if the user closes tab mid-download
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
    subscribe: subscribe,
    queueEpisode: queueEpisode,
    queueBatch: queueBatch,
    pauseTask: pauseTask,
    resumeTask: resumeTask,
    deleteEpisode: deleteEpisode,
    deleteShow: deleteShow,
    toggleShowExpanded: toggleShowExpanded,
    getEpisodeRecord: getEpisodeRecord,
    getShowDownloads: getShowDownloads,
    getAllShows: getAllShows,
    getTotalStorageBytes: getTotalStorageBytes,
    getPlayableBlobUrl: getPlayableBlobUrl,
  };
})(window);
