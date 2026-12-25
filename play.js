/**
 * Pure Vanilla JS Controller — Dedicated Watch Page (play.html)
 * Renders MovieBox + Netflix Fullscreen Video Player (click-anywhere toggle controls,
 * forced horizontal landscape fullscreen, Zoom/Stretch/Fit/Original cycling),
 * copied Details view below, URL parameter reload recovery, and OPFS support.
 */
(function () {
  'use strict';

  var SF = window.StreamFlix;
  var Normalizer = SF.Normalizer;
  var Storage = SF.Storage;
  var UrlState = SF.UrlState;
  var Api = SF.Api;
  var OPFS = SF.OPFS;
  var Loader = SF.Loader;

  var escapeHtml = Normalizer.escapeHtml;
  var decodeEntities = Normalizer.decodeEntities;
  var clampPercent = Normalizer.clampPercent;
  var formatTime = Normalizer.formatTime;

  function renderPlayEpisodeSkeletons(container, count) {
    if (!container) return;
    container.innerHTML = '';
    for (var i = 0; i < (count || 3); i++) {
      var row = document.createElement('div');
      row.className = 'skeleton-ep-row';
      row.innerHTML =
        '<div class="skeleton-ep-thumb"></div>' +
        '<div class="skeleton-ep-info">' +
        '<div class="sk-bar sk-syn-2"></div>' +
        '<div class="sk-bar sk-syn-3"></div>' +
        '</div>';
      container.appendChild(row);
    }
  }

  /* DOM References */
  var phoneShell = document.querySelector('.phone-shell');
  var cinemaPlayer = document.getElementById('cinemaPlayer');
  var playPosterBackdrop = document.getElementById('playPosterBackdrop');
  var playVideo = document.getElementById('playVideo');
  var playBackBtn = document.getElementById('playBackBtn');
  var playHeaderEp = document.getElementById('playHeaderEp');
  var playSpeedBtn = document.getElementById('playSpeedBtn');
  var playMuteBtn = document.getElementById('playMuteBtn');
  var playVolOnIcon = document.getElementById('playVolOnIcon');
  var playVolOffIcon = document.getElementById('playVolOffIcon');
  var playRewindBtn = document.getElementById('playRewindBtn');
  var playToggleBtn = document.getElementById('playToggleBtn');
  var playPauseIcon = document.getElementById('playPauseIcon');
  var playPlayIcon = document.getElementById('playPlayIcon');
  var playForwardBtn = document.getElementById('playForwardBtn');
  var playElapsed = document.getElementById('playElapsed');
  var playPctBadge = document.getElementById('playPctBadge');
  var playDuration = document.getElementById('playDuration');
  var playScrubber = document.getElementById('playScrubber');
  var playFullscreenBtn = document.getElementById('playFullscreenBtn');
  var playFsEnterIcon = document.getElementById('playFsEnterIcon');
  var playFsExitIcon = document.getElementById('playFsExitIcon');

  // Netflix Fullscreen Bottom Toolbar Buttons
  var playFitBtn = document.getElementById('playFitBtn');
  var playFitLabel = document.getElementById('playFitLabel');
  var playFsSpeedBtn = document.getElementById('playFsSpeedBtn');
  var playFsSpeedLabel = document.getElementById('playFsSpeedLabel');
  var playNextEpBtn = document.getElementById('playNextEpBtn');
  var playFsExitBtn = document.getElementById('playFsExitBtn');

  var playKickerLabel = document.getElementById('playKickerLabel');
  var playTitle = document.getElementById('playTitle');
  var playGenres = document.getElementById('playGenres');
  var playDownloadBtn = document.getElementById('playDownloadBtn');
  var playDownloadLabel = document.getElementById('playDownloadLabel');
  var playDownloadSize = document.getElementById('playDownloadSize');
  var playSaveBtn = document.getElementById('playSaveBtn');
  var playShareBtn = document.getElementById('playShareBtn');
  var playProgressWrap = document.getElementById('playProgressWrap');
  var playProgressFill = document.getElementById('playProgressFill');
  var playProgressText = document.getElementById('playProgressText');
  var playSynopsis = document.getElementById('playSynopsis');
  var playSynopsisSkeleton = document.getElementById('playSynopsisSkeleton');
  var playMatch = document.getElementById('playMatch');
  var playYear = document.getElementById('playYear');
  var playSeasons = document.getElementById('playSeasons');
  var playRating = document.getElementById('playRating');
  var playSeasonDropdownWrap = document.getElementById('playSeasonDropdownWrap');
  var playSeasonBtn = document.getElementById('playSeasonBtn');
  var playSeasonLabel = document.getElementById('playSeasonLabel');
  var playSeasonMenu = document.getElementById('playSeasonMenu');
  var playBatchBtn = document.getElementById('playBatchBtn');
  var playBatchLabel = document.getElementById('playBatchLabel');
  var playBatchSize = document.getElementById('playBatchSize');
  var playEpisodesList = document.getElementById('playEpisodesList');
  var playToastPill = document.getElementById('playToastPill');

  var parsed = UrlState.parseBrowseState();
  var activeProfileId = parsed.profile || Storage.getActiveProfileId();
  var profileKey = activeProfileId || 'default';
  var savedSet = Storage.loadSavedSet(profileKey);
  var watchMap = Storage.loadWatchMap(profileKey);

  var currentItem =
    Storage.lookupCachedTitle(parsed.title) ||
    (Storage.lookupCachedTitleByUrl && Storage.lookupCachedTitleByUrl(parsed.url)) || {
      id: parsed.title || parsed.url || 'title',
      cleanTitle: parsed.name || '',
      displayTitle: (parsed.name || '').toUpperCase(),
      kicker: parsed.mtype === 'series' ? 'SERIES' : 'FILM',
      mediaType: parsed.mtype || 'movie',
      year: parsed.myear || null,
      poster: Normalizer.cleanImageUrl(parsed.mposter),
      bg: Normalizer.cleanImageUrl(parsed.mbg || parsed.mposter),
      url: parsed.url || '',
    };

  var currentSeason = parsed.season || 1;
  var currentEpIndex = parsed.ep || 0;
  var currentEpKey = parsed.epKey || '';
  var currentEpNum = parsed.epNum || 0;
  var hasExplicitEpSelection = Boolean(parsed.epKey || parsed.hasEpParam || parsed.epNum);
  var savedRec = watchMap[currentItem.id];
  var savedEpPct =
    savedRec && savedRec.episodes && savedRec.episodes['s' + currentSeason + '-e' + currentEpIndex];
  var initialPct =
    parsed.pct !== null && (!savedRec || parsed.pct > (savedEpPct || savedRec.percent || 0))
      ? parsed.pct
      : savedEpPct !== undefined
        ? savedEpPct
        : savedRec
          ? savedRec.percent
          : 0;

  var FIT_MODES = [
    {key: 'contain', label: 'Fit'},
    {key: 'cover', label: 'Zoom'},
    {key: 'fill', label: 'Stretch'},
    {key: 'none', label: 'Original'},
  ];

  var playbackState = {
    percent: clampPercent(initialPct >= 99 ? 0 : initialPct),
    durationSec: 0,
    isPlaying: false,
    isNativeVideoActive: false,
    speed: 1,
    fitIndex: 0,
    isFullscreen: false,
    activeStreamUrl: parsed.stream || '',
    activeBlobUrl: null,
  };

  var fallbackTimer = null;
  var toastTimer = null;
  var hideControlsTimer = null;
  var activeLoadedMetaHandler = null;
  var activeVideoErrorHandler = null;
  var rawQs = new URLSearchParams(window.location.search || '');
  var watchPartyParams = rawQs.get('watchParty') === '1'
    ? {
        role: rawQs.get('wpRole') || 'guest',
        hostIp: rawQs.get('hostIp') || '',
        hostPort: Number(rawQs.get('hostPort') || '47890'),
        hostName: rawQs.get('hostName') || 'Friend',
        mediaPort: Number(rawQs.get('mediaPort') || '0'),
        mediaId: rawQs.get('mediaId') || '',
        sessionId: rawQs.get('wpSession') || '',
        initialTimeSec: rawQs.get('wpTime') !== null ? Number(rawQs.get('wpTime')) : null,
        initialPlaying: rawQs.get('wpPlaying') === '1' ? true : (rawQs.get('wpPlaying') === '0' ? false : null),
        initialLandscape: rawQs.get('wpLand') === '1',
        initialVol: rawQs.get('wpVol') !== null ? Number(rawQs.get('wpVol')) : null,
        initialBright: rawQs.get('wpBright') !== null ? Number(rawQs.get('wpBright')) : null,
        initialFit: rawQs.get('wpFit') !== null ? Number(rawQs.get('wpFit')) : null,
        initialSpeed: rawQs.get('wpSpeed') !== null ? Number(rawQs.get('wpSpeed')) : null,
      }
    : null;
  var lastRemoteSyncAppliedAt = 0;
  var receivedFirstRemoteSync = false;
  var guestTriedLanFallback = false;
  var triedLocalLoopbackFallback = false;
  var activePatchedLanKey = '';
  var lastAutoSwitchEpKey = '';

  var cachedDownloads =
    (currentItem._seasonDownloads && currentItem._seasonDownloads[currentSeason]) || [];

  function showToast(msg) {
    if (!playToastPill) return;
    playToastPill.textContent = msg;
    playToastPill.classList.add('is-visible');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      playToastPill.classList.remove('is-visible');
    }, 2200);
  }

  function showControlsAndScheduleHide() {
    if (!cinemaPlayer) return;
    cinemaPlayer.classList.remove('is-controls-hidden');
    if (hideControlsTimer) window.clearTimeout(hideControlsTimer);
    if (playbackState.isPlaying) {
      hideControlsTimer = window.setTimeout(function () {
        cinemaPlayer.classList.add('is-controls-hidden');
      }, 3600);
    }
  }

  function applyFitMode(idx, fromRemote) {
    var count = FIT_MODES.length;
    playbackState.fitIndex = ((Number(idx) || 0) % count + count) % count;
    var mode = FIT_MODES[playbackState.fitIndex];
    if (playVideo) playVideo.style.objectFit = mode.key;
    if (playPosterBackdrop) playPosterBackdrop.style.objectFit = mode.key;
    if (playFitLabel) playFitLabel.textContent = mode.label;
    if (!fromRemote && typeof broadcastWatchSync === 'function') {
      broadcastWatchSync({ event: 'fit', fitIndex: playbackState.fitIndex });
    }
  }

  function applyPlaybackSpeed(nextSpeed, opts) {
    var o = opts || {};
    var spd = Number(nextSpeed);
    if (!isFinite(spd) || spd < 0.25 || spd > 4) spd = 1;
    if (o.tempHold) {
      if (playVideo) playVideo.playbackRate = spd;
      if (speedHudBadge) {
        speedHudBadge.classList.toggle('is-visible', spd > 1.01);
        var hudSpan = speedHudBadge.querySelector('span');
        if (hudSpan && spd > 1.01) hudSpan.textContent = spd + '×';
      }
    } else {
      playbackState.speed = spd;
      if (playVideo) playVideo.playbackRate = spd;
      if (playSpeedBtn) playSpeedBtn.textContent = spd + 'x';
      if (playFsSpeedLabel) playFsSpeedLabel.textContent = 'Speed (' + spd + 'x)';
      if (!o.keepHud && speedHudBadge) speedHudBadge.classList.remove('is-visible');
    }
    if (!o.fromRemote && typeof broadcastWatchSync === 'function') {
      broadcastWatchSync({
        event: o.tempHold ? 'speed_hold' : 'speed',
        speed: spd,
        speedHold: Boolean(o.tempHold && spd > 1.01),
      });
    }
  }

  function isMachNativeApk() {
    return Boolean(window.Mach && ((typeof window.Mach.isMachApk === 'function' && window.Mach.isMachApk()) || window.Mach.isNative));
  }

  function isVideoInLandscapeMode() {
    return Boolean(playbackState.isFullscreen || window.innerWidth > window.innerHeight * 1.05);
  }

  function updateFullscreenLayoutClass() {
    if (!cinemaPlayer) return;
    document.body.classList.toggle('is-player-fullscreen', playbackState.isFullscreen);
    cinemaPlayer.classList.toggle('is-fullscreen', playbackState.isFullscreen);
    var shouldRotateLandscape =
      playbackState.isFullscreen && window.innerHeight > window.innerWidth && !isMachNativeApk();
    cinemaPlayer.classList.toggle('is-landscape-rotated', shouldRotateLandscape);

    if (playFsEnterIcon) playFsEnterIcon.style.display = playbackState.isFullscreen ? 'none' : 'block';
    if (playFsExitIcon) playFsExitIcon.style.display = playbackState.isFullscreen ? 'block' : 'none';
  }

  async function enterFullscreenLandscape(skipSyncBroadcast) {
    playbackState.isFullscreen = true;
    applyFitMode(playbackState.fitIndex);
    updateFullscreenLayoutClass();
    showControlsAndScheduleHide();

    if (window.Mach && window.Mach.display && typeof window.Mach.display.enterFullscreen === 'function') {
      try {
        await window.Mach.display.enterFullscreen({
          orientation: 'sensorLandscape',
          drawUnderStatusBar: true,
        });
      } catch (_) {}
    } else if (cinemaPlayer && cinemaPlayer.requestFullscreen) {
      try { await cinemaPlayer.requestFullscreen(); } catch (_) {}
    } else if (cinemaPlayer && cinemaPlayer.webkitRequestFullscreen) {
      try { cinemaPlayer.webkitRequestFullscreen(); } catch (_) {}
    }

    if (!isMachNativeApk() && window.screen && window.screen.orientation && window.screen.orientation.lock) {
      try { await window.screen.orientation.lock('landscape'); } catch (_) {}
    }
    updateFullscreenLayoutClass();
    if (!skipSyncBroadcast && typeof broadcastWatchSync === 'function') {
      broadcastWatchSync({ event: 'orientation', isLandscape: true });
    }
  }

  async function exitFullscreenLandscape(skipSyncBroadcast) {
    playbackState.isFullscreen = false;
    updateFullscreenLayoutClass();
    showControlsAndScheduleHide();

    if (window.Mach && window.Mach.display) {
      try {
        if (typeof window.Mach.display.exitFullscreen === 'function') {
          await window.Mach.display.exitFullscreen();
        }
        if (typeof window.Mach.display.setOrientation === 'function') {
          await window.Mach.display.setOrientation('portrait');
        }
        if (typeof window.Mach.display.setDrawUnderStatusBar === 'function') {
          await window.Mach.display.setDrawUnderStatusBar(true);
        }
      } catch (_) {}
    }

    if (document.fullscreenElement && document.exitFullscreen) {
      try { await document.exitFullscreen(); } catch (_) {}
    }
    if (window.screen && window.screen.orientation && window.screen.orientation.unlock) {
      try { window.screen.orientation.unlock(); } catch (_) {}
    }
    if (!skipSyncBroadcast && typeof broadcastWatchSync === 'function') {
      broadcastWatchSync({ event: 'orientation', isLandscape: false });
    }
  }

  document.addEventListener('fullscreenchange', function () {
    if (!document.fullscreenElement && playbackState.isFullscreen) {
      playbackState.isFullscreen = false;
      updateFullscreenLayoutClass();
    } else {
      updateFullscreenLayoutClass();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && playbackState.isFullscreen) {
      exitFullscreenLandscape();
    }
  });

  window.addEventListener('resize', updateFullscreenLayoutClass);

  function getAvailableSeasonsList(item) {
    if (!item) return [1];
    if (item.seasons) {
      return Object.keys(item.seasons)
        .map(Number)
        .filter(function (n) {
          return isFinite(n) && n > 0;
        })
        .sort(function (a, b) {
          return a - b;
        });
    }

    var seasonSet = new Set();
    if (Array.isArray(item.availableSeasons)) {
      item.availableSeasons.forEach(function (n) {
        if (isFinite(Number(n)) && Number(n) > 0) seasonSet.add(Number(n));
      });
    }
    if (item.seasonUrls) {
      Object.keys(item.seasonUrls).forEach(function (k) {
        if (isFinite(Number(k)) && Number(k) > 0) seasonSet.add(Number(k));
      });
    }
    if (item._seasonDownloads) {
      Object.keys(item._seasonDownloads).forEach(function (k) {
        if (isFinite(Number(k)) && Number(k) > 0) seasonSet.add(Number(k));
      });
    }
    if (OPFS.getShowEpisodes) {
      OPFS.getShowEpisodes(item).forEach(function (ep) {
        if (ep && !ep.isMovie && isFinite(Number(ep.season)) && Number(ep.season) > 0) {
          seasonSet.add(Number(ep.season));
        }
      });
    }
    if (seasonSet.size > 0) {
      return Array.from(seasonSet).sort(function (a, b) {
        return a - b;
      });
    }
    return [item.seasonNumber || currentSeason || 1];
  }

  function buildSpecs(item, downloads) {
    if (item.seasons) {
      var eps = item.seasons[currentSeason] || item.seasons[1] || [];
      return eps.map(function (ep, idx) {
        var epKey = 's' + currentSeason + '-e' + (idx + 1);
        var opfsRec = OPFS.getEpisodeRecord(item, epKey, { season: currentSeason, episodeNumber: idx + 1 });
        var sizeInfo = Normalizer.resolveDownloadSizeInfo(
          {quality: '1080p HD', format: 'mkv', isMovie: false},
          item,
          opfsRec,
          0
        );
        return {
          epKey: epKey,
          isMovie: false,
          season: currentSeason,
          episodeNumber: idx + 1,
          episodeIndex: idx,
          shortCode: 'S' + currentSeason + ' • E' + (idx + 1),
          title: ep.title,
          sub:
            (opfsRec && opfsRec.status === 'completed' && opfsRec.mode !== 'opfs-package'
              ? 'Offline Ready • '
              : '') +
            '1080p HD • ' +
            currentSeason +
            'x0' +
            (idx + 1),
          thumb: ep.thumb || item.poster,
          streamUrl: (opfsRec && opfsRec.streamUrl) || '',
          quality: '1080p HD',
          sizeBytes: sizeInfo.bytes,
          sizeLabel: sizeInfo.label,
        };
      });
    }

    var specs = [];
    var seenKeys = new Set();

    if (downloads && downloads.length > 0) {
      downloads.slice(0, 32).forEach(function (dl, idx) {
        var isSingleMovie = item.mediaType === 'movie' && downloads.length === 1;
        var norm = Normalizer.normalizeEpisodeLabel(
          dl.label || (isSingleMovie ? item.cleanTitle : 'Episode ' + (idx + 1)),
          idx,
          currentSeason
        );
        var streamUrl = dl.streamUrl || dl.watch_url || dl.url || '';
        var epKey = isSingleMovie ? 'movie' : 's' + norm.seasonNumber + '-e' + norm.episodeNumber;
        var opfsRec = OPFS.getEpisodeRecord(item, epKey, {
          season: norm.seasonNumber,
          episodeNumber: norm.episodeNumber,
          streamUrl: streamUrl,
        });
        var probed = Api.getProbedSize ? Api.getProbedSize(streamUrl) : 0;
        var sizeInfo = Normalizer.resolveDownloadSizeInfo(
          Object.assign({}, dl, {isMovie: isSingleMovie}),
          item,
          opfsRec,
          probed
        );
        var isOfflineReady = Boolean(
          opfsRec && opfsRec.status === 'completed' && opfsRec.mode !== 'opfs-package' && opfsRec.bytesWritten > 0
        );
        var parts = [
          isOfflineReady ? 'Offline Ready' : '',
          dl.quality || '1080p HD',
          dl.format ? dl.format.toUpperCase() : '',
        ].filter(Boolean);
        seenKeys.add(epKey);
        specs.push({
          epKey: epKey,
          isMovie: isSingleMovie,
          season: norm.seasonNumber,
          episodeNumber: norm.episodeNumber,
          episodeIndex: idx,
          shortCode: isSingleMovie ? 'Movie' : norm.shortCode,
          title: isSingleMovie ? item.cleanTitle : norm.title,
          sub: parts.join(' • '),
          thumb: item.poster,
          streamUrl: streamUrl,
          quality: dl.quality || '1080p HD',
          sizeBytes: sizeInfo.bytes,
          sizeLabel: sizeInfo.label,
        });
      });
    }

    // Reconstruct/merge episodes stored in OPFS so offline Episode 3 etc. are ALWAYS listed & resolved
    if (OPFS.getShowEpisodes) {
      var opfsSeasonEps = OPFS.getShowEpisodes(item, item.mediaType === 'movie' ? null : currentSeason);
      opfsSeasonEps.forEach(function (opfsEp) {
        if (!opfsEp || seenKeys.has(opfsEp.epKey)) return;
        seenKeys.add(opfsEp.epKey);
        var epNum = opfsEp.episodeNumber || 1;
        var epIdx = opfsEp.episodeIndex !== undefined ? opfsEp.episodeIndex : Math.max(0, epNum - 1);
        var isMovieEp = Boolean(opfsEp.isMovie || item.mediaType === 'movie');
        var isOfflineReady =
          opfsEp.status === 'completed' && opfsEp.mode !== 'opfs-package' && (opfsEp.bytesWritten > 0 || opfsEp.mode === 'idb-video');
        var sizeBytes = opfsEp.bytesWritten || opfsEp.totalBytes || 0;
        specs.push({
          epKey: opfsEp.epKey,
          isMovie: isMovieEp,
          season: opfsEp.season || currentSeason,
          episodeNumber: epNum,
          episodeIndex: epIdx,
          shortCode: isMovieEp ? 'Movie' : 'S' + (opfsEp.season || currentSeason) + ' • E' + epNum,
          title: isMovieEp ? item.cleanTitle : opfsEp.title || 'Episode ' + epNum,
          sub:
            (isOfflineReady ? 'Offline Ready • ' : '') +
            (opfsEp.quality || '1080p HD') +
            (!isMovieEp ? ' • Episode ' + epNum : ''),
          thumb: item.poster,
          streamUrl: opfsEp.streamUrl || '',
          quality: opfsEp.quality || '1080p HD',
          sizeBytes: sizeBytes,
          sizeLabel: sizeBytes > 0 ? Normalizer.formatBytes(sizeBytes) : 'Offline',
        });
      });
    }

    if (specs.length > 0) {
      specs.sort(function (a, b) {
        return (a.episodeNumber || 1) - (b.episodeNumber || 1);
      });
      return specs;
    }

    var isMovie = item.mediaType === 'movie';
    var fbKey = isMovie ? 'movie' : currentEpKey || ('s' + currentSeason + '-e' + (currentEpNum || 1));
    var fbNum = currentEpNum || 1;
    var fbSize = Normalizer.resolveDownloadSizeInfo(
      {quality: '1080p HD', format: 'mkv', isMovie: isMovie},
      item,
      OPFS.getEpisodeRecord(item, fbKey, { season: currentSeason, episodeNumber: fbNum, streamUrl: playbackState.activeStreamUrl }),
      0
    );
    return [
      {
        epKey: fbKey,
        isMovie: isMovie,
        season: currentSeason,
        episodeNumber: fbNum,
        episodeIndex: currentEpIndex || 0,
        shortCode: isMovie ? 'Movie' : 'S' + currentSeason + ' • E' + fbNum,
        title: isMovie ? (item.cleanTitle || 'Feature Film') : 'Episode ' + fbNum,
        sub: [item.year, '1080p HD'].filter(Boolean).join(' • '),
        thumb: item.poster,
        streamUrl: playbackState.activeStreamUrl || '',
        quality: '1080p HD',
        sizeBytes: fbSize.bytes,
        sizeLabel: fbSize.label,
      },
    ];
  }

  function getActiveSpec() {
    var specs = buildSpecs(currentItem, cachedDownloads);
    if (currentEpKey) {
      var byKey = specs.find(function (s) {
        return s.epKey === currentEpKey;
      });
      if (byKey) return byKey;
    }
    if (currentEpNum > 0) {
      var byNum = specs.find(function (s) {
        return Number(s.episodeNumber) === Number(currentEpNum) && Number(s.season) === Number(currentSeason);
      });
      if (byNum) return byNum;
    }
    var byIdx = specs.find(function (s) {
      return Number(s.episodeIndex) === Number(currentEpIndex);
    });
    if (byIdx) {
      if (
        !hasExplicitEpSelection &&
        navigator.onLine === false &&
        OPFS.hasOfflineVideo &&
        !OPFS.hasOfflineVideo(currentItem, byIdx.epKey, byIdx)
      ) {
        var offlineAlt = specs.find(function (s) {
          return OPFS.hasOfflineVideo(currentItem, s.epKey, s);
        });
        if (offlineAlt) return offlineAlt;
      }
      return byIdx;
    }
    if (playbackState.activeStreamUrl) {
      var byStream = specs.find(function (s) {
        return s.streamUrl && s.streamUrl === playbackState.activeStreamUrl;
      });
      if (byStream) return byStream;
    }
    if (!hasExplicitEpSelection && navigator.onLine === false && OPFS.hasOfflineVideo) {
      var offlineFirst = specs.find(function (s) {
        return OPFS.hasOfflineVideo(currentItem, s.epKey, s);
      });
      if (offlineFirst) return offlineFirst;
    }
    return specs[currentEpIndex] || specs[0];
  }

  function syncPlayerUrl() {
    var spec = getActiveSpec();
    var pctClean = Math.round(clampPercent(playbackState.percent) * 10) / 10;
    var nextQs = UrlState.buildPlayPageUrl({
      profileId: activeProfileId,
      item: currentItem,
      season: currentSeason,
      ep: currentEpIndex,
      epKey: (spec && spec.epKey) || currentEpKey,
      episodeNumber: (spec && spec.episodeNumber) || currentEpNum || undefined,
      pct: pctClean,
      streamUrl: playbackState.activeStreamUrl,
      sheet: parsed.sheet || '',
    }).replace('./play.html?', '');
    UrlState.applyQueryString(nextQs, false);
  }

  function persistProgress() {
    if (!currentItem || !currentItem.cleanTitle) return;
    var spec = getActiveSpec();
    var res = Storage.recordWatchProgress(profileKey, currentItem, {
      percent: playbackState.percent,
      season: currentSeason,
      episodeIndex: spec ? spec.episodeIndex : currentEpIndex,
      episodeLabel:
        currentItem.mediaType === 'series'
          ? spec.shortCode + ' • ' + spec.title
          : [currentItem.year, 'Film'].filter(Boolean).join(' '),
      durationSec: playbackState.durationSec,
    });
    if (res) watchMap = res.watchMap;
    syncPlayerUrl();
  }

  function renderTimelineUI() {
    var pct = clampPercent(playbackState.percent);
    var rounded = Math.round(pct);
    var hasDuration = isFinite(playbackState.durationSec) && playbackState.durationSec > 0;
    var elapsed = hasDuration ? (pct / 100) * playbackState.durationSec : 0;
    var remaining = hasDuration ? Math.max(0, playbackState.durationSec - elapsed) : 0;

    if (playElapsed) playElapsed.textContent = hasDuration ? formatTime(elapsed) : '00:00';
    if (playDuration) {
      playDuration.textContent = !hasDuration
        ? '--:--'
        : playbackState.isFullscreen
          ? '-' + formatTime(remaining)
          : formatTime(playbackState.durationSec);
    }
    if (playPctBadge) playPctBadge.textContent = rounded + '% watched';
    if (playScrubber) {
      playScrubber.value = String(pct);
      playScrubber.style.background =
        'linear-gradient(to right, #e50914 ' + pct + '%, rgba(255,255,255,0.28) ' + pct + '%)';
    }
    if (playPauseIcon) playPauseIcon.style.display = playbackState.isPlaying ? 'block' : 'none';
    if (playPlayIcon) playPlayIcon.style.display = playbackState.isPlaying ? 'none' : 'block';

    if (playProgressWrap && playProgressFill && playProgressText) {
      if (pct > 0) {
        playProgressWrap.hidden = false;
        playProgressFill.style.width = pct + '%';
        playProgressText.textContent = rounded + '% watched';
      } else {
        playProgressWrap.hidden = true;
      }
    }
  }

  function startFallbackClock() {
    if (fallbackTimer) window.clearInterval(fallbackTimer);
    fallbackTimer = null;
  }

  async function loadStreamIntoVideo(streamUrl) {
    if (Loader && cinemaPlayer) Loader.show(cinemaPlayer, 'playerSettleLoader');
    var playerLoaderDismissed = false;
    var safetyPlayerTimer = null;
    function dismissPlayerLoader() {
      if (playerLoaderDismissed) return;
      playerLoaderDismissed = true;
      if (safetyPlayerTimer) {
        window.clearTimeout(safetyPlayerTimer);
        safetyPlayerTimer = null;
      }
      if (Loader && cinemaPlayer) Loader.hide(cinemaPlayer, 'playerSettleLoader');
    }
    safetyPlayerTimer = window.setTimeout(dismissPlayerLoader, 1100);

    try {
      var specs = buildSpecs(currentItem, cachedDownloads);
      var spec = getActiveSpec();
      if (spec) {
        currentEpKey = spec.epKey;
        currentEpNum = spec.episodeNumber;
        currentEpIndex = spec.episodeIndex;
      }

      if (playHeaderEp) {
        var headerTitle = currentItem.cleanTitle || 'Stream unavailable';
        playHeaderEp.textContent =
          headerTitle +
          (currentItem.mediaType === 'series' && spec && currentItem.cleanTitle
            ? '  •  ' + spec.shortCode + ' "' + spec.title + '"'
            : '');
      }
      if (playNextEpBtn) {
        var specArrayIdx = specs.indexOf(spec);
        playNextEpBtn.hidden = specArrayIdx < 0 || specArrayIdx >= specs.length - 1;
      }

      if (playbackState.activeBlobUrl) {
        try {
          URL.revokeObjectURL(playbackState.activeBlobUrl);
        } catch (_) {}
        playbackState.activeBlobUrl = null;
      }

      triedLocalLoopbackFallback = false;
      guestTriedLanFallback = false;
      var opfsBlob = await OPFS.getPlayableBlobUrl(currentItem, spec.epKey, {
        item: currentItem,
        epKey: currentEpKey || spec.epKey,
        season: spec.season,
        episodeNumber: spec.episodeNumber,
        episodeIndex: spec.episodeIndex,
        streamUrl: streamUrl || spec.streamUrl || '',
      });
      if (!opfsBlob && OPFS.getPlayableLanLoopbackUrl) {
        try {
          var lbInit = await OPFS.getPlayableLanLoopbackUrl(currentItem, spec.epKey, {
            item: currentItem,
            epKey: currentEpKey || spec.epKey,
            season: spec.season,
            episodeNumber: spec.episodeNumber,
            episodeIndex: spec.episodeIndex,
            streamUrl: streamUrl || spec.streamUrl || '',
          });
          if (lbInit) {
            opfsBlob = lbInit;
            triedLocalLoopbackFallback = true;
          }
        } catch (_) {}
      }

      var remoteOrLocalUrl = streamUrl || spec.streamUrl || '';
      var isLocalPrecachedAsset =
        remoteOrLocalUrl.indexOf('./') === 0 ||
        (remoteOrLocalUrl.indexOf('/') === 0 && remoteOrLocalUrl.indexOf('/api') !== 0);
      var isOfflineNow = Boolean(navigator.onLine === false);

      var resolvedSrc = '';
      if (opfsBlob) {
        resolvedSrc = opfsBlob;
        if (opfsBlob.indexOf('blob:') === 0) playbackState.activeBlobUrl = opfsBlob;
        showToast('Playing offline copy');
      } else if (watchPartyParams && watchPartyParams.hostIp && watchPartyParams.mediaPort && watchPartyParams.mediaId && (isOfflineNow || !remoteOrLocalUrl || guestTriedLanFallback)) {
        resolvedSrc = StreamFlix.WifiSync
          ? StreamFlix.WifiSync.resolvePeerLanStreamUrl(watchPartyParams.hostIp, watchPartyParams.mediaPort, watchPartyParams.mediaId)
          : '';
        if (resolvedSrc) {
          activePatchedLanKey = watchPartyParams.hostIp + ':' + watchPartyParams.mediaPort + ':' + watchPartyParams.mediaId;
          showToast('Streaming via Wi-Fi LAN from ' + (watchPartyParams.hostName || 'Host'));
        }
      } else if (isOfflineNow && !isLocalPrecachedAsset) {
        if (watchPartyParams && watchPartyParams.hostIp && watchPartyParams.mediaPort && watchPartyParams.mediaId && StreamFlix.WifiSync) {
          resolvedSrc = StreamFlix.WifiSync.resolvePeerLanStreamUrl(watchPartyParams.hostIp, watchPartyParams.mediaPort, watchPartyParams.mediaId);
          activePatchedLanKey = watchPartyParams.hostIp + ':' + watchPartyParams.mediaPort + ':' + watchPartyParams.mediaId;
          showToast('Streaming via Wi-Fi LAN');
        } else {
          resolvedSrc = '';
          showToast('Offline • Download this episode while online to watch');
        }
      } else {
        resolvedSrc = remoteOrLocalUrl;
      }

      playbackState.activeStreamUrl = remoteOrLocalUrl;
      playbackState.isNativeVideoActive = false;

      if (!playVideo) {
        dismissPlayerLoader();
        return;
      }
      applyFitMode(playbackState.fitIndex);

      if (activeLoadedMetaHandler) {
        playVideo.removeEventListener('loadedmetadata', activeLoadedMetaHandler);
        activeLoadedMetaHandler = null;
      }
      if (activeVideoErrorHandler) {
        playVideo.removeEventListener('error', activeVideoErrorHandler);
        activeVideoErrorHandler = null;
      }

      if (!resolvedSrc) {
        playVideo.removeAttribute('src');
        playVideo.load();
        playbackState.isPlaying = false;
        playbackState.isNativeVideoActive = false;
        playbackState.durationSec = 0;
        renderTimelineUI();
        showControlsAndScheduleHide();
        window.setTimeout(dismissPlayerLoader, 120);
        return;
      }

      playVideo.src = resolvedSrc;
      playVideo.playbackRate = playbackState.speed;

      var appliedResume = false;
      activeLoadedMetaHandler = function () {
        if (appliedResume) return;
        appliedResume = true;
        if (isFinite(playVideo.duration) && playVideo.duration > 5) {
          playbackState.durationSec = Math.round(playVideo.duration);
          playbackState.isNativeVideoActive = true;
          if (watchPartyParams && typeof watchPartyParams.initialTimeSec === 'number' && isFinite(watchPartyParams.initialTimeSec) && watchPartyParams.initialTimeSec > 0) {
            playVideo.currentTime = Math.min(playVideo.duration - 1, watchPartyParams.initialTimeSec);
            playbackState.percent = clampPercent((playVideo.currentTime / playVideo.duration) * 100);
            watchPartyParams.initialTimeSec = null;
          } else if (playbackState.percent > 0 && playbackState.percent < 99) {
            playVideo.currentTime = (playbackState.percent / 100) * playVideo.duration;
          }
        }
        var shouldAutoPlay = true;
        if (watchPartyParams && typeof watchPartyParams.initialPlaying === 'boolean') {
          shouldAutoPlay = watchPartyParams.initialPlaying;
          watchPartyParams.initialPlaying = null;
        }
        if (shouldAutoPlay) {
          playbackState.isPlaying = true;
          playVideo.play().catch(function () {
            playbackState.isPlaying = false;
            renderTimelineUI();
          });
        } else {
          playbackState.isPlaying = false;
          try { playVideo.pause(); } catch (_) {}
        }
        renderTimelineUI();
        dismissPlayerLoader();
      };

      activeVideoErrorHandler = async function () {
        // Fallback 1: instant RandomAccessFile HTTP 206 loopback for local Android downloads
        if (!triedLocalLoopbackFallback && OPFS.getPlayableLanLoopbackUrl) {
          triedLocalLoopbackFallback = true;
          try {
            var specErr = getActiveSpec();
            var lbUrl = await OPFS.getPlayableLanLoopbackUrl(currentItem, specErr ? specErr.epKey : currentEpKey, {
              item: currentItem,
              epKey: currentEpKey || (specErr ? specErr.epKey : ''),
              season: specErr ? specErr.season : currentSeason,
              episodeNumber: specErr ? specErr.episodeNumber : currentEpNum,
              episodeIndex: specErr ? specErr.episodeIndex : currentEpIndex,
              streamUrl: playbackState.activeStreamUrl || (specErr && specErr.streamUrl) || '',
            });
            if (lbUrl && playVideo.src !== lbUrl) {
              showToast('Playing offline via LAN loopback…');
              playVideo.src = lbUrl;
              playVideo.load();
              return;
            }
          } catch (_) {}
        }
        // Fallback 2: Watch Party / Shared Download direct host LAN stream
        if (!guestTriedLanFallback && watchPartyParams && watchPartyParams.hostIp && watchPartyParams.mediaPort && watchPartyParams.mediaId && StreamFlix.WifiSync) {
          guestTriedLanFallback = true;
          var lanFallback = StreamFlix.WifiSync.resolvePeerLanStreamUrl(watchPartyParams.hostIp, watchPartyParams.mediaPort, watchPartyParams.mediaId);
          if (lanFallback && playVideo.src !== lanFallback) {
            activePatchedLanKey = watchPartyParams.hostIp + ':' + watchPartyParams.mediaPort + ':' + watchPartyParams.mediaId;
            showToast('Switching to host Wi-Fi LAN stream…');
            playVideo.src = lanFallback;
            playVideo.load();
            return;
          }
        }
        playbackState.isNativeVideoActive = false;
        playbackState.isPlaying = false;
        playbackState.durationSec = 0;
        renderTimelineUI();
        dismissPlayerLoader();
      };

      playVideo.addEventListener('loadedmetadata', activeLoadedMetaHandler, {once: true});
      playVideo.addEventListener('error', activeVideoErrorHandler, {once: true});

      renderTimelineUI();
      showControlsAndScheduleHide();
    } catch (_) {
      dismissPlayerLoader();
    }
  }

  function updateDownloadButtonUI() {
    if (!playDownloadBtn || !playDownloadLabel) return;
    var spec = getActiveSpec();
    var rec = OPFS.getEpisodeRecord(currentItem, spec.epKey, spec);
    var baseLabel =
      currentItem.mediaType === 'movie'
        ? 'Download Movie'
        : 'Download ' + spec.shortCode;

    if (playDownloadSize) {
      playDownloadSize.textContent = spec.sizeLabel || '';
    }

    playDownloadBtn.classList.remove('is-complete');
    if (!rec) {
      playDownloadLabel.textContent = baseLabel;
    } else if (rec.status === 'completed' && rec.mode !== 'opfs-package') {
      playDownloadBtn.classList.add('is-complete');
      playDownloadLabel.textContent =
        currentItem.mediaType === 'movie'
          ? 'Downloaded Offline'
          : 'Downloaded ' + spec.shortCode;
    } else if (rec.status === 'downloading') {
      playDownloadLabel.textContent =
        'Downloading • ' + Math.round(rec.percent || 0) + '%';
    } else if (rec.status === 'waiting') {
      playDownloadLabel.textContent =
        'Waiting network • ' + Math.round(rec.percent || 0) + '%';
    } else if (rec.status === 'paused') {
      playDownloadLabel.textContent =
        'Resume ' + (currentItem.mediaType === 'movie' ? 'Movie' : spec.shortCode) + ' • ' + Math.round(rec.percent || 0) + '%';
    } else {
      playDownloadLabel.textContent = 'Queued • ' + spec.shortCode;
    }
  }

  function renderSeasonMenu() {
    if (!playSeasonMenu || !playSeasonBtn) return;
    var seasons = getAvailableSeasonsList(currentItem);
    playSeasonMenu.innerHTML = '';

    if (currentItem.mediaType !== 'series' || seasons.length === 0) {
      playSeasonBtn.disabled = true;
      playSeasonMenu.hidden = true;
      return;
    }

    playSeasonBtn.disabled = seasons.length <= 1;
    seasons.forEach(function (sNum) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'season-menu-item' + (sNum === currentSeason ? ' is-current' : '');
      var sEntry = currentItem.seasonUrls && currentItem.seasonUrls[sNum] && currentItem.seasonUrls[sNum][0];
      var sYear = sEntry && sEntry.year ? String(sEntry.year) : '';
      btn.innerHTML =
        '<span>Season ' +
        sNum +
        '</span>' +
        (sYear ? '<span class="season-menu-year">' + escapeHtml(sYear) + '</span>' : '');
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        playSeasonMenu.hidden = true;
        playSeasonBtn.classList.remove('is-open');
        playSeasonBtn.setAttribute('aria-expanded', 'false');
        if (sNum !== currentSeason) {
          switchPlaySeason(sNum);
        }
      });
      playSeasonMenu.appendChild(btn);
    });
  }

  async function switchPlaySeason(sNum) {
    currentSeason = sNum;
    currentEpIndex = 0;
    currentEpKey = '';
    currentEpNum = 0;
    hasExplicitEpSelection = false;
    if (playSeasonLabel) playSeasonLabel.textContent = 'Season ' + currentSeason;
    renderSeasonMenu();

    if (currentItem.seasons) {
      renderEpisodeRows();
      updateDownloadButtonUI();
      persistProgress();
      return;
    }

    var cachedSeasonList =
      (currentItem._seasonDownloads && currentItem._seasonDownloads[currentSeason]) || [];
    if (cachedSeasonList.length > 0) {
      cachedDownloads = cachedSeasonList;
      renderEpisodeRows();
      updateDownloadButtonUI();
      persistProgress();
      return;
    }

    if (playEpisodesList) {
      renderPlayEpisodeSkeletons(playEpisodesList, 3);
    }
    var det = null;
    try {
      det = await Api.fetchSeasonDownloads(currentItem, currentSeason);
    } catch (_) {}
    cachedDownloads = (det && det.downloads) || [];
    if (cachedDownloads.length > 0) {
      currentItem._seasonDownloads = currentItem._seasonDownloads || {};
      currentItem._seasonDownloads[currentSeason] = cachedDownloads;
      Storage.cacheTitleSnapshot(currentItem);
    }
    renderEpisodeRows();
    updateDownloadButtonUI();
    persistProgress();
  }

  function renderIconSvg(rec) {
    if (rec && rec.status === 'completed') {
      return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';
    }
    if (rec && (rec.status === 'downloading' || rec.status === 'paused' || rec.status === 'waiting')) {
      return '<span class="ep-dl-pct">' + Math.round(rec.percent || 0) + '%</span>';
    }
    if (rec && rec.status === 'queued') {
      return '<span class="ep-dl-pct">•••</span>';
    }
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>';
  }

  function renderDetailsBody(isLoadingMetadata) {
    if (playPosterBackdrop) {
      playPosterBackdrop.src = Normalizer.toImgSrc(currentItem.bg || currentItem.poster);
      playPosterBackdrop.alt = (currentItem.cleanTitle || 'Video') + ' artwork';
    }
    if (playKickerLabel) {
      playKickerLabel.textContent =
        currentItem.kicker || (currentItem.mediaType === 'series' ? 'SERIES' : 'FILM');
    }
    if (playTitle) {
      playTitle.textContent = (currentItem.displayTitle || currentItem.cleanTitle || '').toUpperCase();
    }
    if (playGenres) {
      if (isLoadingMetadata && !currentItem.cleanTitle) {
        playGenres.innerHTML = '';
      } else {
        var genres =
          (currentItem.genres && currentItem.genres.length > 0 ? currentItem.genres : null) ||
          [
            currentItem.mediaType === 'series' ? 'TV Series' : 'Movie',
            currentItem.seasonsLabel || currentItem.seasonInfo || '',
            currentItem.year ? String(currentItem.year) : '',
          ].filter(Boolean);
        playGenres.innerHTML = genres
          .map(function (g) {
            return '<span>' + escapeHtml(g) + '</span>';
          })
          .join('<span class="genre-dot" aria-hidden="true"></span>');
      }
    }
    if (playSynopsis && playSynopsisSkeleton) {
      if (currentItem.synopsis) {
        playSynopsis.textContent = currentItem.synopsis;
        playSynopsis.hidden = false;
        playSynopsisSkeleton.hidden = true;
      } else if (isLoadingMetadata) {
        playSynopsis.textContent = '';
        playSynopsis.hidden = true;
        playSynopsisSkeleton.hidden = false;
      } else {
        playSynopsisSkeleton.hidden = true;
        playSynopsis.hidden = false;
        playSynopsis.textContent =
          navigator.onLine === false
            ? 'Synopsis unavailable offline.'
            : currentItem.cleanTitle
              ? currentItem.cleanTitle + (currentItem.year ? ' (' + currentItem.year + ')' : '') + ' — Synopsis not provided.'
              : 'Select a title from Browse to stream or play offline downloads.';
      }
    }
    if (playMatch) playMatch.textContent = currentItem.match || '';
    if (playYear) playYear.textContent = currentItem.year ? String(currentItem.year) : '';
    if (playSeasons) {
      playSeasons.textContent =
        currentItem.seasonsLabel ||
        currentItem.seasonInfo ||
        (currentItem.mediaType === 'series' ? 'Season ' + currentSeason : 'Feature');
    }
    if (playRating) playRating.textContent = currentItem.rating || '';
    if (playSaveBtn) playSaveBtn.classList.toggle('is-saved', savedSet.has(currentItem.id));

    if (isLoadingMetadata && cachedDownloads.length === 0 && (!OPFS.getShowEpisodes || OPFS.getShowEpisodes(currentItem).length === 0)) {
      renderPlayEpisodeSkeletons(playEpisodesList, 3);
    } else {
      renderEpisodeRows();
    }
    updateDownloadButtonUI();
    renderTimelineUI();
  }

  function renderEpisodeRows() {
    if (!playEpisodesList || !playSeasonLabel) return;
    playEpisodesList.innerHTML = '';
    watchMap = Storage.loadWatchMap(profileKey);
    var rec = watchMap[currentItem.id];
    var epMap = (rec && rec.episodes) || {};
    var specs = buildSpecs(currentItem, cachedDownloads);
    var totalSeasonBytes = specs.reduce(function (acc, s) {
      return acc + (s.sizeBytes || 0);
    }, 0);

    if (currentItem.mediaType === 'series') {
      playSeasonLabel.textContent = 'Season ' + currentSeason;
      if (playBatchBtn && playBatchLabel) {
        playBatchBtn.hidden = specs.length <= 1;
        playBatchLabel.textContent = 'Download S' + currentSeason + ' (' + specs.length + ')';
        if (playBatchSize) {
          playBatchSize.textContent = totalSeasonBytes > 0 ? '~' + Normalizer.formatBytes(totalSeasonBytes) : '';
        }
      }
    } else {
      playSeasonLabel.textContent = 'Feature Film';
      if (playBatchBtn) playBatchBtn.hidden = true;
    }

    renderSeasonMenu();

    specs.forEach(function (spec) {
      var epPct =
        epMap['s' + spec.season + '-e' + spec.episodeIndex] !== undefined
          ? epMap['s' + spec.season + '-e' + spec.episodeIndex]
          : rec && rec.episodeIndex === spec.episodeIndex
            ? rec.percent
            : 0;
      var opfsRec = OPFS.getEpisodeRecord(currentItem, spec.epKey, spec);

      var row = document.createElement('div');
      row.className = 'episode-card';

      var playZone = document.createElement('button');
      playZone.type = 'button';
      playZone.className = 'episode-play-zone';
      playZone.innerHTML =
        '<div class="episode-thumb">' +
        '<img src="' +
        escapeHtml(Normalizer.toImgSrc(spec.thumb)) +
        '" alt="' +
        escapeHtml(spec.title) +
        '" referrerpolicy="no-referrer" />' +
        '<span class="episode-thumb-play" aria-hidden="true">' +
        '<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="8 5 19 12 8 19 8 5"/></svg>' +
        '</span>' +
        (epPct > 0
          ? '<div class="episode-thumb-progress"><div class="episode-thumb-progress-fill" style="width:' +
            clampPercent(epPct) +
            '%"></div></div>'
          : '') +
        '</div>' +
        '<div class="episode-info">' +
        '<div class="episode-title">' +
        escapeHtml(spec.title) +
        '</div>' +
        '<div class="episode-sub">' +
        escapeHtml(spec.sub) +
        (epPct > 0 ? ' • ' + Math.round(epPct) + '% watched' : '') +
        '</div>' +
        '</div>';

      playZone.addEventListener('click', function () {
        currentEpisodeSwitch(spec);
      });

      var dlCol = document.createElement('div');
      dlCol.className = 'ep-dl-col';

      var dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className =
        'ep-dl-btn' +
        (opfsRec && opfsRec.status === 'completed' && opfsRec.mode !== 'opfs-package'
          ? ' is-done'
          : opfsRec && (opfsRec.status === 'downloading' || opfsRec.status === 'paused' || opfsRec.status === 'waiting')
            ? ' is-active'
            : '');
      dlBtn.setAttribute('aria-label', 'Download ' + spec.title);
      dlBtn.innerHTML = renderIconSvg(opfsRec);
      dlBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (opfsRec && opfsRec.status === 'completed' && opfsRec.mode !== 'opfs-package') {
          currentEpisodeSwitch(spec);
          return;
        }
        if (navigator.onLine === false && (!spec.streamUrl || /^https?:\/\//i.test(spec.streamUrl))) {
          showToast('Offline • Connect to internet to download');
          return;
        }
        var res = OPFS.queueEpisode(currentItem, spec);
        if (res && res.status === 'paused') {
          showToast('Paused • Resumable anytime');
        } else {
          showToast('Downloading ' + spec.shortCode + ' to OPFS');
        }
        updateDownloadButtonUI();
      });

      var sizeEl = document.createElement('span');
      sizeEl.className = 'ep-dl-size';
      sizeEl.textContent = spec.sizeLabel;

      dlCol.appendChild(dlBtn);
      dlCol.appendChild(sizeEl);

      row.appendChild(playZone);
      row.appendChild(dlCol);
      playEpisodesList.appendChild(row);

      if (spec.streamUrl && Api.probeDownloadSize && (!spec.sizeBytes || !spec.sizeLabel) && navigator.onLine !== false) {
        Api.probeDownloadSize(spec.streamUrl).then(function (realBytes) {
          if (realBytes > 0 && sizeEl.isConnected) {
            spec.sizeBytes = realBytes;
            spec.sizeLabel = Normalizer.formatBytes(realBytes);
            sizeEl.textContent = spec.sizeLabel;
            if (spec.episodeIndex === currentEpIndex && playDownloadSize) {
              playDownloadSize.textContent = spec.sizeLabel;
            }
          }
        });
      }
    });
  }

  async function currentEpisodeSwitch(spec, opts) {
    var o = opts || {};
    if (!spec) return;
    currentSeason = spec.season;
    currentEpIndex = spec.episodeIndex;
    currentEpKey = spec.epKey;
    currentEpNum = spec.episodeNumber;
    hasExplicitEpSelection = true;
    lastAutoSwitchEpKey = spec.epKey || '';
    watchMap = Storage.loadWatchMap(profileKey);
    var rec = watchMap[currentItem.id];
    var epPct =
      (rec && rec.episodes && rec.episodes['s' + currentSeason + '-e' + currentEpIndex]) || 0;
    playbackState.percent = o.restart ? 0 : clampPercent(epPct >= 99 ? 0 : epPct);
    playbackState.activeStreamUrl = spec.streamUrl || '';
    await loadStreamIntoVideo(spec.streamUrl);
    updateDownloadButtonUI();
    persistProgress();
    if (!o.fromRemote && typeof broadcastWatchSync === 'function') {
      var lanInfo = null;
      if (StreamFlix.WifiSync && StreamFlix.WifiSync.ensureMediaExposedForInvite) {
        try { lanInfo = await StreamFlix.WifiSync.ensureMediaExposedForInvite(currentItem, spec); } catch (_) {}
      }
      broadcastWatchSync({
        event: 'episode',
        forcePatch: true,
        epKey: spec.epKey,
        season: spec.season,
        episodeIndex: spec.episodeIndex,
        episodeNumber: spec.episodeNumber,
        streamUrl: spec.streamUrl || '',
        mediaPort: lanInfo && lanInfo.port ? Number(lanInfo.port) : 0,
        mediaId: lanInfo && lanInfo.id ? String(lanInfo.id) : '',
        hostIp: lanInfo && lanInfo.ipAddress ? lanInfo.ipAddress : '',
        currentTimeSec: 0,
        percent: 0,
        isPlaying: true,
      });
    }
  }

  /* Video Events & Reliable Tap Controls */
  if (playVideo) {
    playVideo.addEventListener('timeupdate', function () {
      if (!playbackState.isNativeVideoActive || !isFinite(playVideo.duration) || playVideo.duration <= 0) {
        return;
      }
      playbackState.percent = clampPercent((playVideo.currentTime / playVideo.duration) * 100);
      renderTimelineUI();
      if (Math.floor(playVideo.currentTime) % 3 === 0) {
        persistProgress();
      }
    });

    playVideo.addEventListener('ended', function () {
      playbackState.percent = 100;
      playbackState.isPlaying = false;
      persistProgress();
      renderTimelineUI();
      var specs = buildSpecs(currentItem, cachedDownloads);
      var active = getActiveSpec();
      var curIdx = specs.indexOf(active);
      if (curIdx < 0 && active) {
        curIdx = specs.findIndex(function (s) { return s.epKey === active.epKey; });
      }
      if (currentItem.mediaType === 'series' && curIdx >= 0 && curIdx + 1 < specs.length) {
        var nextSpec = specs[curIdx + 1];
        showToast('Up Next · ' + (nextSpec.shortCode || nextSpec.title));
        window.setTimeout(function () {
          currentEpisodeSwitch(nextSpec, { restart: true });
        }, 420);
        return;
      }
      showToast('Finished ' + currentItem.cleanTitle);
    });
  }

  var speedHudBadge = document.getElementById('speedHudBadge');
  var doubleTapLeftBadge = document.getElementById('doubleTapLeftBadge');
  var doubleTapRightBadge = document.getElementById('doubleTapRightBadge');

  var longPressTimer = null;
  var isLongPressActive = false;
  var speedBeforeLongPress = 1;
  var lastTapTime = 0;
  var lastTapX = 0;
  var singleTapTimer = null;
  var pointerDownX = 0;
  var pointerDownY = 0;
  var pointerMoved = false;

  function triggerDoubleTapAnimation(side) {
    var el = side === 'left' ? doubleTapLeftBadge : doubleTapRightBadge;
    if (!el) return;
    el.classList.remove('is-animating');
    void el.offsetWidth;
    el.classList.add('is-animating');
  }

  // Touch and pointer gestures on the player:
  // - Landscape ONLY: Vertical drag on LEFT = Native Brightness, RIGHT = Native Volume w/ Liquid Physics HUD
  // - Long press on video: plays at 2x speed as long as hand is held down
  // - Double tap on either side: skips 10s back (left) or 10s forward (right)
  // - Single tap: toggles/shows player controls
  var brightnessTintOverlay = document.getElementById('brightnessTintOverlay');
  var liquidHudCtrl = (StreamFlix.LiquidHud && cinemaPlayer)
    ? StreamFlix.LiquidHud.createLiquidHudController(cinemaPlayer)
    : null;
  var currentVolumePct = 70;
  var currentBrightnessPct = 75;
  var swipeGesture = null;
  var lastHardwareSyncMs = 0;

  async function syncNativeHardwareBaseline() {
    if (window.Mach && window.Mach.device) {
      try {
        if (typeof window.Mach.device.getVolume === 'function') {
          var vRes = await window.Mach.device.getVolume();
          if (vRes && typeof vRes.percent === 'number' && isFinite(vRes.percent)) {
            currentVolumePct = Math.max(0, Math.min(100, Math.round(vRes.percent)));
          }
        }
        if (typeof window.Mach.device.getBrightness === 'function') {
          var bRes = await window.Mach.device.getBrightness();
          if (bRes && typeof bRes.percent === 'number' && isFinite(bRes.percent) && bRes.percent >= 0) {
            currentBrightnessPct = Math.max(5, Math.min(100, Math.round(bRes.percent)));
          }
        }
      } catch (_) {}
    } else if (playVideo) {
      currentVolumePct = Math.round((playVideo.volume || 0.7) * 100);
    }
  }

  function applyVolumePct(pct, fromRemote) {
    var clamped = Math.max(0, Math.min(100, Math.round(pct)));
    currentVolumePct = clamped;
    if (playVideo) {
      try {
        playVideo.muted = clamped === 0;
        playVideo.volume = clamped / 100;
      } catch (_) {}
    }
    if (window.Mach && window.Mach.device && typeof window.Mach.device.setVolume === 'function') {
      try { window.Mach.device.setVolume(clamped, { stream: 'music', showUi: false }).catch(function () {}); } catch (_) {}
    }
    if (liquidHudCtrl && (isVideoInLandscapeMode() || fromRemote)) {
      liquidHudCtrl.update('volume', clamped, !fromRemote);
    }
    if (!fromRemote && Date.now() - lastHardwareSyncMs > 120) {
      lastHardwareSyncMs = Date.now();
      if (typeof broadcastWatchSync === 'function') {
        broadcastWatchSync({ event: 'hardware', volumePct: clamped });
      }
    }
  }

  function applyBrightnessPct(pct, fromRemote) {
    var clamped = Math.max(5, Math.min(100, Math.round(pct)));
    currentBrightnessPct = clamped;
    if (window.Mach && window.Mach.device && typeof window.Mach.device.setBrightness === 'function') {
      try { window.Mach.device.setBrightness(clamped).catch(function () {}); } catch (_) {}
    } else if (brightnessTintOverlay) {
      // Visual dimmer fallback in non-APK preview
      brightnessTintOverlay.style.opacity = String(Math.max(0, Math.min(0.72, (100 - clamped) / 130)));
    }
    if (liquidHudCtrl && (isVideoInLandscapeMode() || fromRemote)) {
      liquidHudCtrl.update('brightness', clamped, !fromRemote);
    }
    if (!fromRemote && Date.now() - lastHardwareSyncMs > 120) {
      lastHardwareSyncMs = Date.now();
      if (typeof broadcastWatchSync === 'function') {
        broadcastWatchSync({ event: 'hardware', brightnessPct: clamped });
      }
    }
  }

  if (cinemaPlayer) {
    cinemaPlayer.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button, input, a')) return;
      pointerMoved = false;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      swipeGesture = null;

      if (isVideoInLandscapeMode()) {
        syncNativeHardwareBaseline();
      }

      if (longPressTimer) window.clearTimeout(longPressTimer);
      longPressTimer = window.setTimeout(function () {
        if (pointerMoved || swipeGesture) return;
        isLongPressActive = true;
        speedBeforeLongPress = (playVideo && playVideo.playbackRate) || playbackState.speed || 1;
        applyPlaybackSpeed(2.0, { tempHold: true, fromRemote: false });
      }, 320);
    });

    cinemaPlayer.addEventListener('pointermove', function (e) {
      var dx = e.clientX - pointerDownX;
      var dy = e.clientY - pointerDownY;
      if (Math.hypot(dx, dy) > 10) {
        pointerMoved = true;
        if (longPressTimer) {
          window.clearTimeout(longPressTimer);
          longPressTimer = null;
        }
      }

      // Landscape-ONLY vertical swipe for Brightness (left) and Volume (right)
      if (!isLongPressActive && isVideoInLandscapeMode()) {
        if (!swipeGesture && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.15) {
          var rect = cinemaPlayer.getBoundingClientRect();
          var localX = pointerDownX - rect.left;
          var side = localX >= rect.width * 0.5 ? 'volume' : 'brightness';
          swipeGesture = {
            side: side,
            startY: pointerDownY,
            startVal: side === 'volume' ? currentVolumePct : currentBrightnessPct,
            spanPx: Math.max(130, rect.height * 0.62),
          };
        }
        if (swipeGesture) {
          var deltaPct = ((swipeGesture.startY - e.clientY) / swipeGesture.spanPx) * 100;
          var nextVal = swipeGesture.startVal + deltaPct;
          if (swipeGesture.side === 'volume') {
            applyVolumePct(nextVal, false);
          } else {
            applyBrightnessPct(nextVal, false);
          }
          e.preventDefault();
        }
      }
    });

    function finishPointerInteraction(e, isCancel) {
      if (longPressTimer) {
        window.clearTimeout(longPressTimer);
        longPressTimer = null;
      }

      if (swipeGesture) {
        var finSide = swipeGesture.side;
        swipeGesture = null;
        if (liquidHudCtrl) liquidHudCtrl.release();
        if (typeof broadcastWatchSync === 'function') {
          broadcastWatchSync(
            finSide === 'volume'
              ? { event: 'hardware', volumePct: currentVolumePct }
              : { event: 'hardware', brightnessPct: currentBrightnessPct }
          );
        }
        return;
      }

      if (isLongPressActive) {
        isLongPressActive = false;
        applyPlaybackSpeed(speedBeforeLongPress, { tempHold: true, fromRemote: false });
        return;
      }

      if (isCancel || pointerMoved) return;
      if (e.target.closest('button, input, a')) {
        showControlsAndScheduleHide();
        return;
      }

      var rect = cinemaPlayer.getBoundingClientRect();
      var tapX = pointerDownX - rect.left;
      var now = Date.now();

      if (now - lastTapTime < 320 && Math.abs(pointerDownX - lastTapX) < 48) {
        if (singleTapTimer) {
          window.clearTimeout(singleTapTimer);
          singleTapTimer = null;
        }
        lastTapTime = 0;

        if (tapX < rect.width * 0.45) {
          seekSeconds(-10, 'dt_back');
          triggerDoubleTapAnimation('left');
        } else if (tapX > rect.width * 0.55) {
          seekSeconds(10, 'dt_fwd');
          triggerDoubleTapAnimation('right');
        } else {
          if (cinemaPlayer.classList.contains('is-controls-hidden')) {
            showControlsAndScheduleHide();
          } else {
            if (hideControlsTimer) window.clearTimeout(hideControlsTimer);
            cinemaPlayer.classList.add('is-controls-hidden');
          }
        }
        return;
      }

      lastTapTime = now;
      lastTapX = pointerDownX;

      if (singleTapTimer) window.clearTimeout(singleTapTimer);
      singleTapTimer = window.setTimeout(function () {
        singleTapTimer = null;
        if (cinemaPlayer.classList.contains('is-controls-hidden')) {
          showControlsAndScheduleHide();
        } else {
          if (hideControlsTimer) window.clearTimeout(hideControlsTimer);
          cinemaPlayer.classList.add('is-controls-hidden');
        }
      }, 260);
    }

    cinemaPlayer.addEventListener('pointerup', function (e) { finishPointerInteraction(e, false); });
    cinemaPlayer.addEventListener('pointercancel', function (e) { finishPointerInteraction(e, true); });
  }

  if (playToggleBtn) {
    playToggleBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (playbackState.isPlaying) {
        playbackState.isPlaying = false;
        if (playbackState.isNativeVideoActive && playVideo) playVideo.pause();
      } else {
        playbackState.isPlaying = true;
        if (playbackState.percent >= 100) playbackState.percent = 0;
        if (playbackState.isNativeVideoActive && playVideo) {
          if (isFinite(playVideo.duration)) {
            playVideo.currentTime = (playbackState.percent / 100) * playVideo.duration;
          }
          playVideo.play().catch(function () {});
        }
      }
      renderTimelineUI();
      persistProgress();
      showControlsAndScheduleHide();
    });
  }

  function seekSeconds(deltaSec, syncTag) {
    if (playbackState.isNativeVideoActive && playVideo && isFinite(playVideo.duration)) {
      var next = Math.max(0, Math.min(playVideo.duration, playVideo.currentTime + deltaSec));
      playVideo.currentTime = next;
      playbackState.percent = clampPercent((next / playVideo.duration) * 100);
    } else {
      playbackState.percent = clampPercent(
        playbackState.percent + (deltaSec / playbackState.durationSec) * 100
      );
    }
    renderTimelineUI();
    persistProgress();
    showControlsAndScheduleHide();
    if (typeof broadcastWatchSync === 'function') {
      broadcastWatchSync({
        event: syncTag || 'seek',
        deltaSec: deltaSec,
        forceTime: true,
      });
    }
  }

  if (playRewindBtn) {
    playRewindBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      seekSeconds(-10);
    });
  }
  if (playForwardBtn) {
    playForwardBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      seekSeconds(10);
    });
  }

  if (playScrubber) {
    playScrubber.addEventListener('input', function (e) {
      e.stopPropagation();
      var pct = clampPercent(e.target.value);
      playbackState.percent = pct;
      if (playbackState.isNativeVideoActive && playVideo && isFinite(playVideo.duration)) {
        playVideo.currentTime = (pct / 100) * playVideo.duration;
      }
      renderTimelineUI();
      persistProgress();
      showControlsAndScheduleHide();
    });
  }

  function cycleSpeed(e) {
    if (e) e.stopPropagation();
    var speeds = [1, 1.25, 1.5, 2];
    var idx = (speeds.indexOf(playbackState.speed) + 1) % speeds.length;
    applyPlaybackSpeed(speeds[idx], { tempHold: false, fromRemote: false });
    showControlsAndScheduleHide();
  }

  if (playSpeedBtn) playSpeedBtn.addEventListener('click', cycleSpeed);
  if (playFsSpeedBtn) playFsSpeedBtn.addEventListener('click', cycleSpeed);

  if (playFitBtn) {
    playFitBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      applyFitMode(playbackState.fitIndex + 1, false);
      var mode = FIT_MODES[playbackState.fitIndex];
      showToast('Video Mode: ' + mode.label);
      showControlsAndScheduleHide();
    });
  }

  if (playNextEpBtn) {
    playNextEpBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var specs = buildSpecs(currentItem, cachedDownloads);
      var active = getActiveSpec();
      var idx = specs.indexOf(active);
      if (idx >= 0 && idx + 1 < specs.length) {
        currentEpisodeSwitch(specs[idx + 1]);
      }
    });
  }

  if (playMuteBtn && playVideo) {
    playMuteBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      playVideo.muted = !playVideo.muted;
      if (playVolOnIcon) playVolOnIcon.style.display = playVideo.muted ? 'none' : 'block';
      if (playVolOffIcon) playVolOffIcon.style.display = playVideo.muted ? 'block' : 'none';
      showControlsAndScheduleHide();
    });
  }

  if (playFullscreenBtn) {
    playFullscreenBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (playbackState.isFullscreen) {
        exitFullscreenLandscape();
      } else {
        enterFullscreenLandscape();
      }
    });
  }

  if (playFsExitBtn) {
    playFsExitBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      exitFullscreenLandscape();
    });
  }

  if (playBackBtn) {
    playBackBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (playbackState.isFullscreen) {
        exitFullscreenLandscape();
        return;
      }
      persistProgress();
      var activeSpec = getActiveSpec();
      window.location.href = UrlState.buildBackToBrowseUrl({
        profileId: activeProfileId,
        sheet: parsed.sheet || '',
        title: currentItem.id,
        url: currentItem.url,
        name: currentItem.cleanTitle,
        myear: currentItem.year,
        mtype: currentItem.mediaType,
        mposter: currentItem.poster,
        season: currentSeason,
        ep: currentEpIndex,
        epKey: (activeSpec && activeSpec.epKey) || currentEpKey,
        pct: Math.round(clampPercent(playbackState.percent) * 10) / 10,
      });
    });
  }

  if (playDownloadBtn) {
    playDownloadBtn.addEventListener('click', function () {
      var spec = getActiveSpec();
      var existing = OPFS.getEpisodeRecord(currentItem, spec.epKey, spec);
      if (existing && existing.status === 'completed' && existing.mode !== 'opfs-package') {
        showToast('Already saved offline in OPFS');
        return;
      }
      if (navigator.onLine === false && (!spec.streamUrl || /^https?:\/\//i.test(spec.streamUrl))) {
        showToast('Offline • Connect to internet to download');
        return;
      }
      var res = OPFS.queueEpisode(currentItem, spec);
      if (res && res.status === 'paused') {
        showToast('Paused at ' + Math.round(res.percent || 0) + '%');
      } else {
        showToast('Downloading ' + spec.shortCode + ' to OPFS');
      }
      updateDownloadButtonUI();
    });
  }

  if (playBatchBtn) {
    playBatchBtn.addEventListener('click', function () {
      var specs = buildSpecs(currentItem, cachedDownloads);
      var added = OPFS.queueBatch(currentItem, specs);
      if (added > 0) showToast('Queued ' + added + ' episodes for offline download');
    });
  }

  if (playSaveBtn) {
    playSaveBtn.addEventListener('click', function () {
      if (savedSet.has(currentItem.id)) {
        savedSet.delete(currentItem.id);
        showToast('Removed from My List');
      } else {
        savedSet.add(currentItem.id);
        Storage.cacheTitleSnapshot(currentItem);
        showToast('Saved to My List');
      }
      Storage.persistSavedSet(profileKey, savedSet);
      playSaveBtn.classList.toggle('is-saved', savedSet.has(currentItem.id));
    });
  }

  if (playShareBtn) {
    playShareBtn.addEventListener('click', function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(window.location.href).catch(function () {});
      }
      showToast('Watch link copied');
    });
  }

  if (playSeasonBtn) {
    playSeasonBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var seasons = getAvailableSeasonsList(currentItem);
      if (seasons.length <= 1) {
        showToast(currentItem.seasonsLabel || 'Season ' + currentSeason);
        return;
      }
      if (playSeasonMenu) {
        var willOpen = playSeasonMenu.hidden;
        playSeasonMenu.hidden = !willOpen;
        playSeasonBtn.classList.toggle('is-open', willOpen);
        playSeasonBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      }
    });
  }

  document.addEventListener('click', function (e) {
    if (playSeasonMenu && !playSeasonMenu.hidden && playSeasonDropdownWrap && !playSeasonDropdownWrap.contains(e.target)) {
      playSeasonMenu.hidden = true;
      if (playSeasonBtn) {
        playSeasonBtn.classList.remove('is-open');
        playSeasonBtn.setAttribute('aria-expanded', 'false');
      }
    }
  });

  window.addEventListener('pagehide', persistProgress);

  /* Hydration & Initialization */
  async function initWatchPage() {
    UrlState.syncThemeColorMeta('#060606');
    if (Loader && phoneShell) Loader.show(phoneShell, 'playShellLoader');
    try {
      // Await OPFS disk reconciliation BEFORE checking for offline blobs or building episode specs
      await OPFS.init(function () {
        updateDownloadButtonUI();
        renderEpisodeRows();
      });

      // Enrich currentItem from OPFS store when navigated directly offline by URL/showId
      var opfsMatched = OPFS.findShow
        ? OPFS.findShow({
            id: parsed.title || currentItem.id,
            url: parsed.url || currentItem.url,
            cleanTitle: parsed.name || currentItem.cleanTitle,
            streamUrl: parsed.stream || playbackState.activeStreamUrl,
          })
        : null;

      if (opfsMatched) {
        if (!Storage.lookupCachedTitle(currentItem.id)) {
          currentItem.id = opfsMatched.showId;
          currentItem.cleanTitle = opfsMatched.title || currentItem.cleanTitle;
          currentItem.displayTitle = String(currentItem.cleanTitle || '').toUpperCase();
          currentItem.mediaType = opfsMatched.mediaType || currentItem.mediaType;
          currentItem.kicker = currentItem.mediaType === 'series' ? 'SERIES' : 'FILM';
          currentItem.poster = Normalizer.cleanImageUrl(opfsMatched.poster) || currentItem.poster;
          currentItem.bg = Normalizer.cleanImageUrl(opfsMatched.bg || opfsMatched.poster) || currentItem.bg;
          currentItem.year = opfsMatched.year || currentItem.year;
          currentItem.url = opfsMatched.url || currentItem.url;
        }
        if (!currentItem.synopsis && opfsMatched.synopsis) currentItem.synopsis = opfsMatched.synopsis;
        if (!currentItem.genres && opfsMatched.genres) currentItem.genres = opfsMatched.genres;
        if (!currentItem.rating && opfsMatched.rating) currentItem.rating = opfsMatched.rating;
        if (!currentItem.match && opfsMatched.match) currentItem.match = opfsMatched.match;
        if (!currentItem.availableSeasons && opfsMatched.availableSeasons) {
          currentItem.availableSeasons = opfsMatched.availableSeasons;
        }
        if (!currentItem.seasonsLabel && opfsMatched.seasonsLabel) {
          currentItem.seasonsLabel = opfsMatched.seasonsLabel;
        }
        if (!currentItem.seasonUrls && opfsMatched.seasonUrls) {
          currentItem.seasonUrls = opfsMatched.seasonUrls;
        }
        if (opfsMatched._seasonDownloads) {
          currentItem._seasonDownloads = Object.assign({}, opfsMatched._seasonDownloads, currentItem._seasonDownloads || {});
        }

        if (!parsed.hasSeasonParam && currentItem.mediaType === 'series' && navigator.onLine === false) {
          var opfsEps = OPFS.getShowEpisodes(opfsMatched);
          if (opfsEps.length > 0 && !opfsEps[0].isMovie) {
            currentSeason = opfsEps[0].season || currentSeason;
          }
        }
      }

      if (currentItem._seasonDownloads && currentItem._seasonDownloads[currentSeason]) {
        cachedDownloads = currentItem._seasonDownloads[currentSeason];
      }

      var willFetchOnline = Boolean(currentItem.url && !currentItem.seasons && navigator.onLine !== false);
      renderDetailsBody(willFetchOnline);
      if (phoneShell && !willFetchOnline) {
        phoneShell.classList.remove('is-loading');
      }
      await loadStreamIntoVideo(playbackState.activeStreamUrl);

      // Dismiss outer shell settle blur immediately once local OPFS/metadata & stream init complete
      if (Loader && phoneShell) Loader.hide(phoneShell, 'playShellLoader');

      if (willFetchOnline) {
        var det = null;
        try {
          det = await Api.fetchItemDetails(currentItem, currentSeason);
        } catch (_) {}
        if (det) {
          if (det.synopsis) currentItem.synopsis = decodeEntities(det.synopsis);
          if (det.poster && (!currentItem.poster || currentItem.poster.indexOf('image.tmdb.org') === -1)) {
            currentItem.poster = det.poster;
          }
          if (playSeasons && currentItem.seasonsLabel) {
            playSeasons.textContent = currentItem.seasonsLabel;
          }
          if (det.downloads && det.downloads.length > 0) {
            cachedDownloads = det.downloads;
            currentItem._seasonDownloads = currentItem._seasonDownloads || {};
            currentItem._seasonDownloads[currentSeason] = cachedDownloads;
          }
          Storage.cacheTitleSnapshot(currentItem);
          if (OPFS.updateShowMetadata) OPFS.updateShowMetadata(currentItem);
          if (phoneShell) phoneShell.classList.remove('is-loading');
          renderDetailsBody(false);
          if (!playbackState.activeBlobUrl && !playbackState.activeStreamUrl && navigator.onLine !== false) {
            var firstSpec = getActiveSpec();
            if (firstSpec && firstSpec.streamUrl) {
              await loadStreamIntoVideo(firstSpec.streamUrl);
            }
          }
        } else {
          if (phoneShell) phoneShell.classList.remove('is-loading');
          renderDetailsBody(false);
        }
      }
      persistProgress();
    } finally {
      if (phoneShell) phoneShell.classList.remove('is-loading');
      if (Loader && phoneShell) Loader.hide(phoneShell, 'playShellLoader', true);
    }
  }

  function normalizeOverlayStreamUrl(raw) {
    var u = String(raw || '').trim();
    if (!u || u.indexOf('blob:') === 0) return '';
    // Overlay WebView runs from https://appassets.androidplatform.net/, so rewrite Mach proxy paths
    var matchMach = u.match(/(\/__(?:mach_media|mach_file|mach_lan)__\?[^#]+)/);
    if (matchMach) {
      return 'https://appassets.androidplatform.net' + matchMach[1];
    }
    if (u.indexOf('http://127.0.0.1') === 0 || u.indexOf('http://localhost') === 0 || /^http:\/\/(?:192\.168\.|10\.|172\.)/.test(u)) {
      return 'https://appassets.androidplatform.net/__mach_lan__?url=' + encodeURIComponent(u);
    }
    return u;
  }

  function resolveOverlayStreamPair() {
    var curSrc = (playVideo && (playVideo.currentSrc || playVideo.src)) || '';
    var primary = normalizeOverlayStreamUrl(curSrc);
    var fallback = '';
    var remoteUrl = normalizeOverlayStreamUrl(playbackState.activeStreamUrl || '');
    if (!primary && remoteUrl) primary = remoteUrl;
    if (remoteUrl && remoteUrl !== primary) fallback = remoteUrl;
    if (!fallback && watchPartyParams && watchPartyParams.hostIp && watchPartyParams.mediaPort && watchPartyParams.mediaId && StreamFlix.WifiSync) {
      var lanUrl = normalizeOverlayStreamUrl(StreamFlix.WifiSync.resolvePeerLanStreamUrl(watchPartyParams.hostIp, watchPartyParams.mediaPort, watchPartyParams.mediaId));
      if (lanUrl && lanUrl !== primary) fallback = lanUrl;
    }
    if (!fallback && curSrc && /^http:\/\/(?:127\.0\.0\.1|localhost|192\.168\.|10\.|172\.)/.test(curSrc) && curSrc !== primary) {
      fallback = curSrc;
    }
    return { streamUrl: primary, fallbackStreamUrl: fallback };
  }

  function getOverlayWifiSyncInfo() {
    var snap = StreamFlix.WifiSync && StreamFlix.WifiSync.getSnapshot ? StreamFlix.WifiSync.getSnapshot() : {};
    var sess = snap && snap.activeSession ? snap.activeSession : null;
    var active = Boolean(watchPartyParams || sess);
    var spec = getActiveSpec();
    return {
      active: active,
      sessionId: (sess && sess.sessionId) || (watchPartyParams && watchPartyParams.sessionId) || '',
      peerIp: (sess && (sess.peerIp || sess.hostIp)) || (watchPartyParams && watchPartyParams.hostIp) || '',
      hostPort: Number((sess && sess.hostPort) || (watchPartyParams && watchPartyParams.hostPort) || 47890),
      itemId: currentItem && currentItem.id ? String(currentItem.id) : '',
      epKey: spec ? spec.epKey : (currentEpKey || ''),
    };
  }

  function pushIslandPlaybackState(expanded, forceRecreate) {
    if (!StreamFlix.Island) return;
    var spec = getActiveSpec();
    var specs = buildSpecs(currentItem, cachedDownloads);
    var curIdx = specs.indexOf(spec);
    var nextList = curIdx >= 0 ? specs.slice(curIdx + 1, curIdx + 4) : specs.slice(1, 4);
    var dur = (playVideo && isFinite(playVideo.duration) && playVideo.duration > 0)
      ? playVideo.duration
      : (isFinite(playbackState.durationSec) && playbackState.durationSec > 0 ? playbackState.durationSec : 0);
    var el = (playVideo && isFinite(playVideo.currentTime))
      ? playVideo.currentTime
      : (dur > 0 ? (playbackState.percent / 100) * dur : 0);
    var pair = resolveOverlayStreamPair();
    StreamFlix.Island.showOrUpdateMediaIsland({
      title: currentItem.cleanTitle || 'Loona',
      subtitle: currentItem.mediaType === 'series' && spec ? spec.shortCode + ' · ' + spec.title : (currentItem.year || 'Now Playing'),
      poster: currentItem.poster || './public/assets/images/loona-icon-christmas.jpg',
      itemId: currentItem && currentItem.id ? String(currentItem.id) : '',
      epKey: spec ? spec.epKey : (currentEpKey || ''),
      streamUrl: pair.streamUrl,
      fallbackStreamUrl: pair.fallbackStreamUrl,
      percent: dur > 0 ? (el / dur) * 100 : playbackState.percent,
      elapsedSec: el,
      durationSec: dur,
      isPlaying: Boolean(playVideo ? (!playVideo.paused && !playVideo.ended) : playbackState.isPlaying),
      muted: Boolean(playVideo ? playVideo.muted : false),
      speed: (playVideo && playVideo.playbackRate) || playbackState.speed || 1,
      fitIndex: playbackState.fitIndex || 0,
      wifiSync: getOverlayWifiSyncInfo(),
      route: window.location.pathname.split('/').pop() + (window.location.search || ''),
      queue: nextList.map(function (n) {
        return {
          title: n.title,
          sub: n.shortCode || n.quality || 'Up Next',
          thumb: n.thumb || currentItem.poster,
          epKey: n.epKey,
          episodeIndex: n.episodeIndex,
        };
      }),
    }, Boolean(expanded), Boolean(forceRecreate));
  }

  function broadcastWatchSync(extra) {
    if (!StreamFlix.WifiSync) return;
    var snap = StreamFlix.WifiSync.getSnapshot();
    var isWatchActive = Boolean(watchPartyParams || snap.activeSession);
    if (!isWatchActive) return;
    if (Date.now() - lastRemoteSyncAppliedAt < 260) return;
    var spec = getActiveSpec();
    StreamFlix.WifiSync.broadcastPlaybackState(
      Object.assign(
        {
          itemId: currentItem.id,
          epKey: spec ? spec.epKey : currentEpKey,
          season: currentSeason,
          episodeIndex: currentEpIndex,
          isPlaying: playbackState.isPlaying,
          currentTimeSec: playVideo && isFinite(playVideo.currentTime) ? playVideo.currentTime : 0,
          percent: playbackState.percent,
          isLandscape: isVideoInLandscapeMode(),
          fitIndex: playbackState.fitIndex,
          speed: (playVideo && playVideo.playbackRate) || playbackState.speed || 1,
        },
        extra || {}
      )
    );
  }

  function initPlayV2Controllers() {
    if (StreamFlix.MachConfig) {
      StreamFlix.MachConfig.bootstrapMachRuntime();
      StreamFlix.MachConfig.updateForegroundMonitoringCopy(
        'Loona · Watching',
        currentItem.cleanTitle ? currentItem.cleanTitle + ' · Watch Sync Ready' : 'Christmas Watch Sync'
      );
    }

    var playWifiBtn = document.getElementById('playWifiBtn');
    var playWifiCount = document.getElementById('playWifiCount');
    var playWifiModal = document.getElementById('playWifiModal');
    var playWpCloseBtn = document.getElementById('playWpCloseBtn');
    var playWpList = document.getElementById('playWpList');
    var playWpBroadcastBtn = document.getElementById('playWpBroadcastBtn');

    function renderPlayerPeersList(snap) {
      var peers = (snap && snap.peers) || [];
      if (playWifiBtn) playWifiBtn.classList.toggle('has-peers', peers.length > 0);
      if (playWifiCount) {
        playWifiCount.hidden = peers.length === 0;
        playWifiCount.textContent = String(peers.length);
      }
      if (!playWpList) return;
      playWpList.innerHTML = '';
      if (peers.length === 0) {
        playWpList.innerHTML = '<div class="sheet-empty" style="padding:3cqw 0;">No Loona peers detected on Wi-Fi yet</div>';
        return;
      }
      peers.forEach(function (peer) {
        var row = document.createElement('div');
        row.className = 'wp-peer-row';
        row.innerHTML =
          '<div class="wp-peer-info">' +
          '<img class="wp-peer-avatar" src="' + escapeHtml(peer.avatar || './public/assets/images/avatar-bw.png') + '" alt="" />' +
          '<div>' +
          '<div class="wp-peer-name">' + escapeHtml(peer.name) + '</div>' +
          '<div class="wp-peer-meta">' + (peer.hasLoona ? 'Loona Installed' : 'Same Wi-Fi') + ' • ' + escapeHtml(peer.ip) + '</div>' +
          '</div>' +
          '</div>' +
          '<button type="button" class="wp-invite-btn">Invite</button>';
        var btn = row.querySelector('.wp-invite-btn');
        btn.addEventListener('click', async function (e) {
          if (StreamFlix.LiquidHud && StreamFlix.LiquidHud.triggerGatherRipple) {
            var r = btn.getBoundingClientRect();
            StreamFlix.LiquidHud.triggerGatherRipple({ x: e.clientX || (r.left + r.width / 2), y: e.clientY || (r.top + r.height / 2) }, { keep: btn, span: 360 });
          }
          btn.textContent = 'Sending…';
          var spec = getActiveSpec();
          var invRes = await StreamFlix.WifiSync.sendWatchInvite(peer, {
            item: currentItem,
            season: currentSeason,
            epSpec: spec,
            streamUrl: playbackState.activeStreamUrl || (spec && spec.streamUrl) || '',
            currentTimeSec: playVideo ? playVideo.currentTime : 0,
            percent: playbackState.percent,
            isPlaying: playbackState.isPlaying,
            isLandscape: isVideoInLandscapeMode(),
            volumePct: currentVolumePct,
            brightnessPct: currentBrightnessPct,
            fitIndex: playbackState.fitIndex,
            speed: playbackState.speed,
          });
          if (invRes && invRes.ok) {
            btn.textContent = 'Sent ✓';
            showToast('Watch Together invite sent to ' + peer.name);
          } else {
            btn.textContent = 'Invite';
            showToast('Could not reach ' + peer.name + ' on Wi-Fi');
          }
        });
        playWpList.appendChild(row);
      });
    }

    function ensurePlayInviteBanner() {
      var existing = document.getElementById('playWpInviteBanner');
      if (existing) return existing;
      var el = document.createElement('div');
      el.id = 'playWpInviteBanner';
      el.className = 'play-wp-invite-banner';
      el.hidden = true;
      el.innerHTML =
        '<div class="play-wp-ib-left">' +
          '<span class="play-wp-ib-icon" aria-hidden="true">❄</span>' +
          '<div class="play-wp-ib-copy">' +
            '<div class="play-wp-ib-title" id="playWpIbTitle">Watch Together Invite</div>' +
            '<div class="play-wp-ib-sub" id="playWpIbSub">Tap Join to sync stream</div>' +
          '</div>' +
        '</div>' +
        '<div class="play-wp-ib-actions">' +
          '<button type="button" class="play-wp-ib-join" id="playWpIbJoin">Join</button>' +
          '<button type="button" class="play-wp-ib-close" id="playWpIbClose" aria-label="Dismiss invite">✕</button>' +
        '</div>';
      document.body.appendChild(el);
      var jBtn = el.querySelector('#playWpIbJoin');
      var cBtn = el.querySelector('#playWpIbClose');
      if (jBtn) {
        jBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (!StreamFlix.WifiSync) return;
          var route = StreamFlix.WifiSync.acceptActiveInvite();
          if (route) window.location.href = route;
        });
      }
      if (cBtn) {
        cBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (StreamFlix.WifiSync) StreamFlix.WifiSync.dismissActiveInvite();
          el.hidden = true;
        });
      }
      return el;
    }

    if (StreamFlix.WifiSync) {
      StreamFlix.WifiSync.subscribe(renderPlayerPeersList);
      StreamFlix.WifiSync.init();

      // Show floating in-app invite banner on play.html when invited while watching
      StreamFlix.WifiSync.onInvite(function (inv) {
        if (!inv) {
          var hideEl = document.getElementById('playWpInviteBanner');
          if (hideEl) hideEl.hidden = true;
          return;
        }
        if (watchPartyParams && watchPartyParams.sessionId && inv.sessionId === watchPartyParams.sessionId) {
          StreamFlix.WifiSync.dismissActiveInvite();
          return;
        }
        var banner = ensurePlayInviteBanner();
        var tEl = banner.querySelector('#playWpIbTitle');
        var sEl = banner.querySelector('#playWpIbSub');
        if (tEl) tEl.textContent = (inv.hostName || 'Friend') + ' · ' + (inv.title || 'Watch Together');
        if (sEl) sEl.textContent = inv.mediaId ? 'Direct Wi-Fi LAN stream ready' : 'Tap Join to sync stream';
        banner.hidden = false;
      });

      // Direct launch via push notification or Dynamic Island -> activate guest session & handshake host immediately
      if (watchPartyParams && watchPartyParams.role === 'guest') {
        StreamFlix.WifiSync.setActiveSession({
          sessionId: watchPartyParams.sessionId || '',
          role: 'guest',
          peerIp: watchPartyParams.hostIp || '',
          peerName: watchPartyParams.hostName || 'Host',
          hostIp: watchPartyParams.hostIp || '',
          hostPort: watchPartyParams.hostPort || 47890,
          mediaId: watchPartyParams.mediaId || '',
          mediaPort: watchPartyParams.mediaPort || 0,
        });
        if (watchPartyParams.sessionId) {
          var curInv = StreamFlix.WifiSync.getActiveInvite && StreamFlix.WifiSync.getActiveInvite();
          if (curInv && curInv.sessionId === watchPartyParams.sessionId) {
            StreamFlix.WifiSync.dismissActiveInvite();
          }
        }
        if (watchPartyParams.initialLandscape && !playbackState.isFullscreen) {
          window.setTimeout(function () { enterFullscreenLandscape(true); }, 180);
        }
        if (typeof watchPartyParams.initialVol === 'number' && isFinite(watchPartyParams.initialVol)) {
          applyVolumePct(watchPartyParams.initialVol, true);
        }
        if (typeof watchPartyParams.initialBright === 'number' && isFinite(watchPartyParams.initialBright)) {
          applyBrightnessPct(watchPartyParams.initialBright, true);
        }
        if (typeof watchPartyParams.initialFit === 'number' && isFinite(watchPartyParams.initialFit)) {
          applyFitMode(watchPartyParams.initialFit, true);
        }
        if (typeof watchPartyParams.initialSpeed === 'number' && isFinite(watchPartyParams.initialSpeed)) {
          applyPlaybackSpeed(watchPartyParams.initialSpeed, { tempHold: false, fromRemote: true });
        }
        try {
          if (window.Mach && Mach.background && Mach.background.start) {
            Mach.background.start({ title: 'Loona · Watch Sync', body: 'Synced with ' + (watchPartyParams.hostName || 'Host'), intervalMs: 15000 });
          }
        } catch (_) {}
        showToast('Syncing with ' + (watchPartyParams.hostName || 'Host') + '…');
        var fireJoinAck = function () {
          StreamFlix.WifiSync.sendJoinAck(watchPartyParams.hostIp, watchPartyParams.hostPort, watchPartyParams.sessionId);
        };
        window.setTimeout(fireJoinAck, 300);
        window.setTimeout(function () {
          if (!receivedFirstRemoteSync) fireJoinAck();
        }, 1800);
      }

      StreamFlix.WifiSync.onSyncState(async function (msg) {
        if (!msg) return;

        // HOST: guest just joined -> expose local file if available and send full live sync + stream URL immediately!
        if (msg.type === 'loona_watch_join') {
          showToast((msg.guestName || 'Friend') + ' joined Watch Together');
          var spec = getActiveSpec();
          var lanInfo = null;
          if (StreamFlix.WifiSync.ensureMediaExposedForInvite) {
            try { lanInfo = await StreamFlix.WifiSync.ensureMediaExposedForInvite(currentItem, spec); } catch (_) {}
          }
          broadcastWatchSync({
            event: 'join_reply',
            forcePatch: true,
            streamUrl: playbackState.activeStreamUrl || (spec && spec.streamUrl) || '',
            mediaPort: lanInfo && lanInfo.port ? Number(lanInfo.port) : 0,
            mediaId: lanInfo && lanInfo.id ? String(lanInfo.id) : '',
            hostIp: lanInfo && lanInfo.ipAddress ? lanInfo.ipAddress : '',
            isPlaying: playbackState.isPlaying,
            currentTimeSec: playVideo && isFinite(playVideo.currentTime) ? playVideo.currentTime : 0,
            percent: playbackState.percent,
            isLandscape: isVideoInLandscapeMode(),
            volumePct: currentVolumePct,
            brightnessPct: currentBrightnessPct,
            fitIndex: playbackState.fitIndex,
            speed: (playVideo && playVideo.playbackRate) || playbackState.speed || 1,
          });
          return;
        }

        // GUEST/PEER: apply live stream patch + episode + fit + speed/2x + double-tap + orientation + vol/bright + transit-compensated timeline
        receivedFirstRemoteSync = true;
        lastRemoteSyncAppliedAt = Date.now();

        if (msg.event === 'episode' && msg.epKey && msg.epKey !== currentEpKey && msg.epKey !== lastAutoSwitchEpKey) {
          var specsAll = buildSpecs(currentItem, cachedDownloads);
          var matchSpec = specsAll.find(function (s) { return s.epKey === msg.epKey; });
          if (matchSpec) {
            showToast('Host switched to ' + (matchSpec.shortCode || matchSpec.title));
            currentEpisodeSwitch(matchSpec, { fromRemote: true, restart: true });
            return;
          }
        }
        if (typeof msg.fitIndex === 'number' && isFinite(msg.fitIndex) && msg.fitIndex !== playbackState.fitIndex) {
          applyFitMode(msg.fitIndex, true);
        }
        if (msg.event === 'speed_hold' && typeof msg.speed === 'number') {
          applyPlaybackSpeed(msg.speed, { tempHold: true, fromRemote: true });
        } else if (typeof msg.speed === 'number' && isFinite(msg.speed) && !msg.speedHold && Math.abs((playbackState.speed || 1) - msg.speed) > 0.05) {
          applyPlaybackSpeed(msg.speed, { tempHold: false, fromRemote: true });
        }
        if (msg.event === 'dt_back') triggerDoubleTapAnimation('left');
        if (msg.event === 'dt_fwd') triggerDoubleTapAnimation('right');

        if (msg.mediaPort && msg.mediaId && (msg.hostIp || msg.fromIp)) {
          var peerHostIp = msg.hostIp || msg.fromIp;
          var lanKey = peerHostIp + ':' + msg.mediaPort + ':' + msg.mediaId;
          if (watchPartyParams) {
            watchPartyParams.hostIp = peerHostIp;
            watchPartyParams.mediaPort = Number(msg.mediaPort);
            watchPartyParams.mediaId = String(msg.mediaId);
          }
          var hasPlayableSrc = Boolean(playVideo && playVideo.getAttribute('src'));
          if ((!hasPlayableSrc || (msg.forcePatch && activePatchedLanKey !== lanKey && (navigator.onLine === false || !playbackState.activeStreamUrl))) && StreamFlix.WifiSync.resolvePeerLanStreamUrl) {
            var patchedLan = StreamFlix.WifiSync.resolvePeerLanStreamUrl(peerHostIp, msg.mediaPort, msg.mediaId);
            if (patchedLan) {
              activePatchedLanKey = lanKey;
              if (playVideo) {
                playVideo.src = patchedLan;
                playVideo.load();
              }
              showToast('Patched stream via Wi-Fi LAN');
            }
          }
        } else if (msg.streamUrl && navigator.onLine !== false && (!playVideo || !playVideo.getAttribute('src') || (msg.forcePatch && playbackState.activeStreamUrl !== msg.streamUrl))) {
          playbackState.activeStreamUrl = msg.streamUrl;
          if (playVideo) {
            playVideo.src = msg.streamUrl;
            playVideo.load();
          }
          showToast('Synced stream with host');
        }

        if (typeof msg.isLandscape === 'boolean') {
          if (msg.isLandscape && !playbackState.isFullscreen) {
            enterFullscreenLandscape(true);
          } else if (!msg.isLandscape && playbackState.isFullscreen) {
            exitFullscreenLandscape(true);
          }
        }
        if (typeof msg.volumePct === 'number') {
          applyVolumePct(msg.volumePct, true);
        }
        if (typeof msg.brightnessPct === 'number') {
          applyBrightnessPct(msg.brightnessPct, true);
        }
        if (playVideo && typeof msg.currentTimeSec === 'number' && isFinite(msg.currentTimeSec)) {
          var transitSec = (typeof msg.transitMs === 'number' && isFinite(msg.transitMs) && msg.transitMs > 0)
            ? Math.min(1.5, msg.transitMs / 1000)
            : 0;
          var targetRate = (typeof msg.speed === 'number' && isFinite(msg.speed)) ? msg.speed : 1;
          var targetTime = msg.currentTimeSec + (msg.isPlaying ? transitSec * targetRate : 0);
          if (isFinite(playVideo.duration) && playVideo.duration > 1) {
            var driftThreshold = msg.forceTime ? 0.35 : 0.75;
            if (Math.abs((playVideo.currentTime || 0) - targetTime) > driftThreshold) {
              playVideo.currentTime = Math.max(0, Math.min(playVideo.duration - 0.4, targetTime));
              playbackState.percent = clampPercent((playVideo.currentTime / playVideo.duration) * 100);
            }
          } else if (watchPartyParams) {
            watchPartyParams.initialTimeSec = targetTime;
          }
        }
        if (typeof msg.isPlaying === 'boolean') {
          if (playVideo && isFinite(playVideo.duration) && playVideo.duration > 1) {
            if (msg.isPlaying !== playbackState.isPlaying) {
              playbackState.isPlaying = msg.isPlaying;
              if (msg.isPlaying) playVideo.play().catch(function () {});
              else playVideo.pause();
              renderTimelineUI();
            }
          } else if (watchPartyParams) {
            watchPartyParams.initialPlaying = msg.isPlaying;
          }
        }
      });
    }

    if (playWifiBtn && playWifiModal) {
      playWifiBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        playWifiModal.hidden = false;
        if (StreamFlix.WifiSync) StreamFlix.WifiSync.refreshPeers();
      });
    }
    if (playWpCloseBtn && playWifiModal) {
      playWpCloseBtn.addEventListener('click', function () {
        playWifiModal.hidden = true;
      });
    }
    if (playWifiModal) {
      playWifiModal.addEventListener('click', function (e) {
        if (e.target === playWifiModal) playWifiModal.hidden = true;
      });
    }
    if (playWpBroadcastBtn) {
      playWpBroadcastBtn.addEventListener('click', async function (e) {
        if (StreamFlix.LiquidHud && StreamFlix.LiquidHud.triggerGatherRipple) {
          var r = playWpBroadcastBtn.getBoundingClientRect();
          StreamFlix.LiquidHud.triggerGatherRipple({ x: e.clientX || (r.left + r.width / 2), y: e.clientY || (r.top + r.height / 2) }, { keep: playWpBroadcastBtn, span: 400 });
        }
        var spec = getActiveSpec();
        var bcRes = await StreamFlix.WifiSync.sendWatchInvite(null, {
          item: currentItem,
          season: currentSeason,
          epSpec: spec,
          streamUrl: playbackState.activeStreamUrl || (spec && spec.streamUrl) || '',
          currentTimeSec: playVideo ? playVideo.currentTime : 0,
          percent: playbackState.percent,
          isPlaying: playbackState.isPlaying,
          isLandscape: isVideoInLandscapeMode(),
          volumePct: currentVolumePct,
          brightnessPct: currentBrightnessPct,
            fitIndex: playbackState.fitIndex,
            speed: playbackState.speed,
          });
        showToast(bcRes && bcRes.ok ? 'Sent Watch Invite to nearby Loona peers' : 'Connect to Wi-Fi to broadcast invites');
      });
    }

    var islandHandoffActive = false;
    var suppressPauseBroadcastOnce = false;
    var lastIslandHandoffAt = 0;

    function resumeFromIslandSnapshot() {
      if (!StreamFlix.Island || !StreamFlix.Island.readHandoffSnapshot) return false;
      var snap = StreamFlix.Island.readHandoffSnapshot();
      if (!snap || !snap.updatedAt || (Date.now() - snap.updatedAt > 30 * 60 * 1000)) return false;
      if (!playVideo) return false;
      var applied = false;
      if (typeof snap.currentTimeSec === 'number' && isFinite(snap.currentTimeSec) && snap.currentTimeSec > 0.5) {
        if (isFinite(playVideo.duration) && playVideo.duration > 1) {
          var clampedT = Math.min(playVideo.duration - 0.5, Math.max(0, snap.currentTimeSec));
          if (Math.abs((playVideo.currentTime || 0) - clampedT) > 0.8) {
            try { playVideo.currentTime = clampedT; } catch (_) {}
          }
          playbackState.percent = clampPercent((clampedT / playVideo.duration) * 100);
          applied = true;
        } else {
          playbackState.percent = clampPercent(Number(snap.percent) || playbackState.percent);
        }
      }
      if (typeof snap.muted === 'boolean') playVideo.muted = snap.muted;
      if (typeof snap.fitIndex === 'number' && isFinite(snap.fitIndex)) applyFitMode(snap.fitIndex, true);
      if (typeof snap.speed === 'number' && isFinite(snap.speed)) applyPlaybackSpeed(snap.speed, { tempHold: false, fromRemote: true });
      if (typeof snap.isPlaying === 'boolean') {
        playbackState.isPlaying = snap.isPlaying;
        if (snap.isPlaying && playVideo.paused) {
          playVideo.play().catch(function () {});
        } else if (!snap.isPlaying && !playVideo.paused) {
          suppressPauseBroadcastOnce = true;
          try { playVideo.pause(); } catch (_) {}
        }
        applied = true;
      }
      try { StreamFlix.Island.saveHandoffSnapshot(null); } catch (_) {}
      renderTimelineUI();
      persistProgress();
      return applied;
    }

    if (playVideo) {
      playVideo.addEventListener("play", function () {
        broadcastWatchSync({ event: "play", isPlaying: true });
        if (StreamFlix.Island && !islandHandoffActive && (document.hidden || (StreamFlix.Island.isUserEnabled && StreamFlix.Island.isUserEnabled()))) {
          pushIslandPlaybackState(false, false);
        }
      });
      playVideo.addEventListener("pause", function () {
        if (suppressPauseBroadcastOnce) {
          suppressPauseBroadcastOnce = false;
          return;
        }
        broadcastWatchSync({ event: "pause", isPlaying: false });
        if (StreamFlix.Island && !islandHandoffActive && (document.hidden || (StreamFlix.Island.isUserEnabled && StreamFlix.Island.isUserEnabled()))) {
          pushIslandPlaybackState(false, false);
        }
      });
      playVideo.addEventListener('seeked', function () {
        if (islandHandoffActive) return;
        broadcastWatchSync({ event: 'seek' });
      });
    }

    if (StreamFlix.Island) {
      StreamFlix.Island.onCommand(function (cmd) {
        if (!cmd || !cmd.type) return;
        if (cmd.type === 'mediaSync') {
          if (playVideo) {
            if (typeof cmd.currentTimeSec === 'number' && isFinite(cmd.currentTimeSec) && isFinite(playVideo.duration) && playVideo.duration > 1) {
              var ct = Math.min(playVideo.duration - 0.5, Math.max(0, cmd.currentTimeSec));
              if (Math.abs((playVideo.currentTime || 0) - ct) > 1.2) {
                try { playVideo.currentTime = ct; } catch (_) {}
              }
              playbackState.percent = clampPercent((ct / playVideo.duration) * 100);
            } else if (typeof cmd.percent === 'number' && isFinite(cmd.percent)) {
              playbackState.percent = clampPercent(cmd.percent);
            }
            if (typeof cmd.muted === 'boolean') playVideo.muted = cmd.muted;
            if (typeof cmd.fitIndex === 'number' && isFinite(cmd.fitIndex)) applyFitMode(cmd.fitIndex, true);
            if (typeof cmd.speed === 'number' && isFinite(cmd.speed)) applyPlaybackSpeed(cmd.speed, { tempHold: false, fromRemote: true });
            if (typeof cmd.isPlaying === 'boolean') {
              playbackState.isPlaying = cmd.isPlaying;
            }
            renderTimelineUI();
          }
          // Video state only is linked over Wi-Fi sync; Island UI mode is never mirrored to peers
          broadcastWatchSync({
            event: 'island_sync',
            isPlaying: typeof cmd.isPlaying === 'boolean' ? cmd.isPlaying : playbackState.isPlaying,
            currentTimeSec: typeof cmd.currentTimeSec === 'number' ? cmd.currentTimeSec : (playVideo ? playVideo.currentTime : 0),
            percent: typeof cmd.percent === 'number' ? cmd.percent : playbackState.percent,
            fitIndex: typeof cmd.fitIndex === 'number' ? cmd.fitIndex : playbackState.fitIndex,
            speed: typeof cmd.speed === 'number' ? cmd.speed : playbackState.speed,
          });
        } else if (cmd.type === 'togglePlay') {
          if (playToggleBtn) playToggleBtn.click();
          pushIslandPlaybackState(true, false);
        } else if (cmd.type === 'nextTrack' || cmd.type === 'prevTrack') {
          var specs = buildSpecs(currentItem, cachedDownloads);
          var cur = getActiveSpec();
          var idx = specs.indexOf(cur);
          var nextIdx = cmd.type === 'nextTrack' ? Math.min(specs.length - 1, idx + 1) : Math.max(0, idx - 1);
          if (specs[nextIdx] && nextIdx !== idx) {
            currentEpisodeSwitch(specs[nextIdx]);
            window.setTimeout(function () { pushIslandPlaybackState(true, true); }, 250);
          }
        } else if (cmd.type === 'playQueueItem' && cmd.epKey) {
          var specs2 = buildSpecs(currentItem, cachedDownloads);
          var target = specs2.find(function (s) { return s.epKey === cmd.epKey; });
          if (target) {
            currentEpisodeSwitch(target);
            window.setTimeout(function () { pushIslandPlaybackState(true, true); }, 250);
          }
        } else if (cmd.type === 'dismissed') {
          islandHandoffActive = false;
        }
      });

      var handoffToIslandOnLeave = function () {
        if (!currentItem || !currentItem.id) return;
        var now = Date.now();
        if (now - lastIslandHandoffAt < 900) return;
        var wasPlaying = Boolean(playbackState.isPlaying || (playVideo && !playVideo.paused && !playVideo.ended));
        if (!wasPlaying && !islandHandoffActive) return;
        lastIslandHandoffAt = now;
        try {
          if (window.Mach && Mach.background && Mach.background.start) {
            Mach.background.start({ title: "Loona Playing", body: currentItem.cleanTitle || "Movie active in Dynamic Island", intervalMs: 15000 });
          }
        } catch (_) {}
        // Capture current playback state & hand video off directly to the Dynamic Island
        pushIslandPlaybackState(false, true);
        islandHandoffActive = true;
        // Pause main WebView player quietly so Island plays audio with zero double audio & no false pause broadcast
        if (playVideo && !playVideo.paused) {
          suppressPauseBroadcastOnce = true;
          try { playVideo.pause(); } catch (_) {}
        }
      };

      var reclaimFromIslandOnReturn = function () {
        if (!islandHandoffActive) {
          // Even after page reload from tapping Open App in Island, apply any fresh snapshot
          resumeFromIslandSnapshot();
          return;
        }
        islandHandoffActive = false;
        resumeFromIslandSnapshot();
        // Dismiss overlay Island video so there is no double audio when back in full player
        try {
          if (StreamFlix.Island && StreamFlix.Island.dismiss) StreamFlix.Island.dismiss();
        } catch (_) {}
      };

      document.addEventListener("visibilitychange", function () {
        if (document.hidden) handoffToIslandOnLeave();
        else reclaimFromIslandOnReturn();
      });
      window.addEventListener("focus", function () {
        if (!document.hidden && islandHandoffActive) reclaimFromIslandOnReturn();
      });
      window.addEventListener("pagehide", handoffToIslandOnLeave);
      window.addEventListener("mach-app-leaving", handoffToIslandOnLeave);
      window.addEventListener("mach-app-paused", handoffToIslandOnLeave);
      window.addEventListener("mach-app-resumed", reclaimFromIslandOnReturn);

      // Apply pending handoff snapshot if play.html was freshly reopened from Dynamic Island
      window.setTimeout(function () {
        if (!document.hidden && StreamFlix.Island && StreamFlix.Island.readHandoffSnapshot) {
          var pendingSnap = StreamFlix.Island.readHandoffSnapshot();
          if (pendingSnap && pendingSnap.updatedAt && (Date.now() - pendingSnap.updatedAt < 30 * 60 * 1000)) {
            resumeFromIslandSnapshot();
            if (StreamFlix.Island.dismiss) StreamFlix.Island.dismiss();
          }
        }
      }, 450);
    }

    // Physical phone rotation -> triggers native Mach APK sensorLandscape & fullscreen automatically
    window.addEventListener('orientationchange', function () {
      window.setTimeout(function () {
        if (window.innerWidth > window.innerHeight * 1.1 && !playbackState.isFullscreen) {
          enterFullscreenLandscape(false);
        }
      }, 160);
    });
  }

  initPlayV2Controllers();
  initWatchPage();
})();

/* Peak Loona 3.0 — Stillwater Fullscreen Player & Reusable CastSheet Integration */
(function () {
  function getPlayMeta() {
    var titleEl = document.getElementById('playTitle');
    var yearEl = document.getElementById('playYear');
    var seasonsEl = document.getElementById('playSeasons');
    var epRows = Array.from(document.querySelectorAll('#playEpisodesList .episode-row'));
    var episodes = epRows.map(function (row, idx) {
      var img = row.querySelector('img');
      var t = row.querySelector('.episode-title');
      var s = row.querySelector('.episode-synopsis');
      return {
        episodeNumber: idx + 1,
        title: (t && t.textContent) || ('Episode ' + (idx + 1)),
        synopsis: (s && s.textContent) || '',
        thumb: (img && img.src) || '',
        _el: row
      };
    });
    var activeIdx = epRows.findIndex(function (r) { return r.classList.contains('is-active') || r.classList.contains('is-playing'); });
    var isSeries = epRows.length > 1 || /season/i.test((seasonsEl && seasonsEl.textContent) || '');
    return {
      item: {
        cleanTitle: (titleEl && titleEl.textContent) || 'Loona',
        year: (yearEl && yearEl.textContent) || '',
        mediaType: isSeries ? 'series' : 'movie'
      },
      episodes: episodes,
      activeIdx: Math.max(0, activeIdx)
    };
  }

  function launchStillwater() {
    if (!window.StreamFlix || !window.StreamFlix.StillwaterPlayer) return false;
    var videoEl = document.getElementById('playVideo');
    var related = [];
    try {
      var raw = localStorage.getItem('loona_title_snapshots_v1');
      if (raw) {
        var map = JSON.parse(raw) || {};
        related = Object.values(map).filter(function (x) { return x && x.url && x.cleanTitle; }).slice(0, 12);
      }
    } catch (_) {}
    window.StreamFlix.StillwaterPlayer.open({
      videoEl: videoEl,
      getItem: function () { return getPlayMeta().item; },
      getEpisodes: function () { return getPlayMeta().episodes; },
      getEpisodeIndex: function () { return getPlayMeta().activeIdx; },
      getRelatedMovies: function () { return related; },
      getShareContext: function () { return { item: getPlayMeta().item }; },
      onSelectEpisode: function (i) {
        var meta = getPlayMeta();
        if (meta.episodes[i] && meta.episodes[i]._el) meta.episodes[i]._el.click();
      },
      onNextEpisode: function () {
        var nextBtn = document.getElementById('playNextEpBtn');
        if (nextBtn) nextBtn.click();
      },
      onDownload: function () {
        var dlBtn = document.getElementById('playDownloadBtn');
        if (dlBtn) dlBtn.click();
        return Promise.resolve();
      }
    });
    return true;
  }

  document.addEventListener('DOMContentLoaded', function () {
    var fsBtn = document.getElementById('playFullscreenBtn');
    if (fsBtn) {
      fsBtn.addEventListener('click', function (e) {
        if (launchStillwater()) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);
    }
    var wifiBtn = document.getElementById('playWifiBtn');
    if (wifiBtn) {
      wifiBtn.addEventListener('click', function (e) {
        if (window.StreamFlix && window.StreamFlix.CastSheet) {
          e.preventDefault();
          e.stopPropagation();
          window.StreamFlix.CastSheet.open({
            theme: 'dark',
            getContext: function () { return { item: getPlayMeta().item }; }
          });
        }
      }, true);
    }
    // Auto-open Stillwater fullscreen when navigated with ?fs=1
    try {
      var sp = new URLSearchParams(window.location.search || '');
      if (sp.get('fs') === '1') {
        setTimeout(launchStillwater, 380);
      }
    } catch (_) {}
  });
})();
