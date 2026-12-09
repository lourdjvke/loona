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

  var escapeHtml = Normalizer.escapeHtml;
  var decodeEntities = Normalizer.decodeEntities;
  var clampPercent = Normalizer.clampPercent;
  var formatTime = Normalizer.formatTime;

  var DEFAULT_SEEDS = {
    witcher: {
      id: 'witcher',
      cleanTitle: 'The Witcher',
      displayTitle: 'THE WITCHER',
      kicker: 'SERIES',
      mediaType: 'series',
      genres: ['Action', 'Supernatural', 'Mysterious'],
      bg: './public/assets/images/witcher-bg.png',
      poster: './public/assets/images/witcher-bg.png',
      synopsis:
        'Geralt of Rivia, a solitary monster hunter, struggles to find his place in a world where people often prove more wicked than beasts.',
      match: '98% Match',
      year: 2021,
      seasonsLabel: '2 Seasons',
      rating: '16+',
      url: '/api/URL/the-witcher-s04-complete-tv-series?source=1',
      seasons: {
        1: [
          {chapter: 'S1 • E1', title: "The End's Beginning", thumb: './public/assets/images/ep-witcher-1.png'},
          {chapter: 'S1 • E2', title: 'Four Marks', thumb: './public/assets/images/cw-witcher.png'},
        ],
        2: [
          {chapter: 'S2 • E1', title: 'A Grain of Truth', thumb: './public/assets/images/cw-witcher.png'},
          {chapter: 'S2 • E2', title: 'Kaer Morhen', thumb: './public/assets/images/ep-witcher-1.png'},
        ],
      },
    },
    stocks: {
      id: 'stocks',
      cleanTitle: 'Stocks',
      displayTitle: 'STOCKS',
      kicker: 'SERIES',
      mediaType: 'series',
      genres: ['Finance', 'Documentary', 'Drama'],
      bg: './public/assets/images/cw-stocks.png',
      poster: './public/assets/images/cw-stocks.png',
      synopsis:
        'Inside the high-stakes trading floors and algorithmic desks where fortunes shift in milliseconds and market legends are forged.',
      match: '94% Match',
      year: 2023,
      seasonsLabel: '1 Season',
      rating: '13+',
      seasons: {
        1: [{chapter: 'S1 • E3', title: 'Opening Bell', thumb: './public/assets/images/cw-stocks.png'}],
      },
    },
    interior: {
      id: 'interior',
      cleanTitle: 'Interior design',
      displayTitle: 'INTERIOR DESIGN',
      kicker: 'SERIES',
      mediaType: 'series',
      genres: ['Lifestyle', 'Architecture', 'Inspiring'],
      bg: './public/assets/images/cw-interior.png',
      poster: './public/assets/images/cw-interior.png',
      synopsis:
        'Visionary architects and minimalist designers transform overlooked urban spaces into warm, light-filled sanctuaries.',
      match: '96% Match',
      year: 2024,
      seasonsLabel: '1 Season',
      rating: 'ALL',
      seasons: {
        1: [{chapter: 'S1 • E2', title: 'Nordic Light', thumb: './public/assets/images/cw-interior.png'}],
      },
    },
  };

  /* DOM References */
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
    DEFAULT_SEEDS[parsed.title] ||
    Storage.lookupCachedTitle(parsed.title) || {
      id: parsed.title || 'witcher',
      cleanTitle: parsed.name || 'The Witcher',
      displayTitle: (parsed.name || 'THE WITCHER').toUpperCase(),
      kicker: parsed.mtype === 'series' ? 'SERIES' : 'FILM',
      mediaType: parsed.mtype || 'movie',
      year: parsed.myear || 2026,
      poster: parsed.mposter || './public/assets/images/witcher-bg.png',
      bg: parsed.mbg || parsed.mposter || './public/assets/images/witcher-bg.png',
      url: parsed.url || '',
    };

  var currentSeason = parsed.season || 1;
  var currentEpIndex = parsed.ep || 0;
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
    durationSec: currentItem.mediaType === 'series' ? 2700 : 5400,
    isPlaying: true,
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
  var cachedDownloads = [];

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

  function applyFitMode(idx) {
    playbackState.fitIndex = idx % FIT_MODES.length;
    var mode = FIT_MODES[playbackState.fitIndex];
    if (playVideo) playVideo.style.objectFit = mode.key;
    if (playPosterBackdrop) playPosterBackdrop.style.objectFit = mode.key;
    if (playFitLabel) playFitLabel.textContent = mode.label;
  }

  function updateFullscreenLayoutClass() {
    if (!cinemaPlayer) return;
    document.body.classList.toggle('is-player-fullscreen', playbackState.isFullscreen);
    cinemaPlayer.classList.toggle('is-fullscreen', playbackState.isFullscreen);
    var shouldRotateLandscape =
      playbackState.isFullscreen && window.innerHeight > window.innerWidth;
    cinemaPlayer.classList.toggle('is-landscape-rotated', shouldRotateLandscape);

    if (playFsEnterIcon) playFsEnterIcon.style.display = playbackState.isFullscreen ? 'none' : 'block';
    if (playFsExitIcon) playFsExitIcon.style.display = playbackState.isFullscreen ? 'block' : 'none';
  }

  async function enterFullscreenLandscape() {
    playbackState.isFullscreen = true;
    applyFitMode(playbackState.fitIndex);
    updateFullscreenLayoutClass();
    showControlsAndScheduleHide();

    if (cinemaPlayer && cinemaPlayer.requestFullscreen) {
      try {
        await cinemaPlayer.requestFullscreen();
      } catch (_) {}
    } else if (cinemaPlayer && cinemaPlayer.webkitRequestFullscreen) {
      try {
        cinemaPlayer.webkitRequestFullscreen();
      } catch (_) {}
    }

    if (window.screen && window.screen.orientation && window.screen.orientation.lock) {
      try {
        await window.screen.orientation.lock('landscape');
      } catch (_) {}
    }
    updateFullscreenLayoutClass();
  }

  async function exitFullscreenLandscape() {
    playbackState.isFullscreen = false;
    updateFullscreenLayoutClass();
    showControlsAndScheduleHide();

    if (document.fullscreenElement && document.exitFullscreen) {
      try {
        await document.exitFullscreen();
      } catch (_) {}
    }
    if (window.screen && window.screen.orientation && window.screen.orientation.unlock) {
      try {
        window.screen.orientation.unlock();
      } catch (_) {}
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
    if (Array.isArray(item.availableSeasons) && item.availableSeasons.length > 0) {
      return item.availableSeasons.slice().sort(function (a, b) {
        return a - b;
      });
    }
    if (item.seasonUrls && Object.keys(item.seasonUrls).length > 0) {
      return Object.keys(item.seasonUrls)
        .map(Number)
        .filter(function (n) {
          return isFinite(n) && n > 0;
        })
        .sort(function (a, b) {
          return a - b;
        });
    }
    return [item.seasonNumber || currentSeason || 1];
  }

  function buildSpecs(item, downloads) {
    if (item.seasons) {
      var eps = item.seasons[currentSeason] || item.seasons[1] || [];
      return eps.map(function (ep, idx) {
        var sizeInfo = Normalizer.resolveDownloadSizeInfo(
          {quality: '1080p HD', format: 'mkv', isMovie: false},
          item,
          OPFS.getEpisodeRecord(item.id, 's' + currentSeason + '-e' + (idx + 1)),
          0
        );
        return {
          epKey: 's' + currentSeason + '-e' + (idx + 1),
          isMovie: false,
          season: currentSeason,
          episodeNumber: idx + 1,
          episodeIndex: idx,
          shortCode: 'S' + currentSeason + ' • E' + (idx + 1),
          title: ep.title,
          sub: '1080p HD • ' + currentSeason + 'x0' + (idx + 1),
          thumb: ep.thumb || item.poster,
          streamUrl: '',
          quality: '1080p HD',
          sizeBytes: sizeInfo.bytes,
          sizeLabel: sizeInfo.label,
        };
      });
    }
    if (downloads && downloads.length > 0) {
      return downloads.slice(0, 32).map(function (dl, idx) {
        var isSingleMovie = item.mediaType === 'movie' && downloads.length === 1;
        var norm = Normalizer.normalizeEpisodeLabel(
          dl.label || (isSingleMovie ? item.cleanTitle : 'Episode ' + (idx + 1)),
          idx,
          currentSeason
        );
        var streamUrl = dl.streamUrl || dl.watch_url || dl.url || '';
        var epKey = isSingleMovie ? 'movie' : 's' + norm.seasonNumber + '-e' + norm.episodeNumber;
        var opfsRec = OPFS.getEpisodeRecord(item.id, epKey);
        var probed = Api.getProbedSize ? Api.getProbedSize(streamUrl) : 0;
        var sizeInfo = Normalizer.resolveDownloadSizeInfo(
          Object.assign({}, dl, {isMovie: isSingleMovie}),
          item,
          opfsRec,
          probed
        );
        var parts = [dl.quality || '1080p HD', dl.format ? dl.format.toUpperCase() : ''].filter(
          Boolean
        );
        return {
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
        };
      });
    }
    var isMovie = item.mediaType === 'movie';
    var fbKey = isMovie ? 'movie' : 's' + currentSeason + '-e1';
    var fbSize = Normalizer.resolveDownloadSizeInfo(
      {quality: '1080p HD', format: 'mkv', isMovie: isMovie},
      item,
      OPFS.getEpisodeRecord(item.id, fbKey),
      0
    );
    return [
      {
        epKey: fbKey,
        isMovie: isMovie,
        season: currentSeason,
        episodeNumber: 1,
        episodeIndex: 0,
        shortCode: isMovie ? 'Movie' : 'S' + currentSeason + ' • E1',
        title: isMovie ? item.cleanTitle : 'Episode 1',
        sub: item.year + ' • 1080p HD',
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
    return specs[currentEpIndex] || specs[0];
  }

  function syncPlayerUrl() {
    var pctClean = Math.round(clampPercent(playbackState.percent) * 10) / 10;
    var nextQs = UrlState.buildPlayPageUrl({
      profileId: activeProfileId,
      item: currentItem,
      season: currentSeason,
      ep: currentEpIndex,
      pct: pctClean,
      streamUrl: playbackState.activeStreamUrl,
    }).replace('./play.html?', '');
    UrlState.applyQueryString(nextQs, false);
  }

  function persistProgress() {
    var spec = getActiveSpec();
    var res = Storage.recordWatchProgress(profileKey, currentItem, {
      percent: playbackState.percent,
      season: currentSeason,
      episodeIndex: currentEpIndex,
      episodeLabel:
        currentItem.mediaType === 'series'
          ? spec.shortCode + ' • ' + spec.title
          : currentItem.year + ' Film',
      durationSec: playbackState.durationSec,
    });
    if (res) watchMap = res.watchMap;
    syncPlayerUrl();
  }

  function renderTimelineUI() {
    var pct = clampPercent(playbackState.percent);
    var rounded = Math.round(pct);
    var elapsed = (pct / 100) * playbackState.durationSec;
    var remaining = Math.max(0, playbackState.durationSec - elapsed);

    if (playElapsed) playElapsed.textContent = formatTime(elapsed);
    if (playDuration) {
      playDuration.textContent = playbackState.isFullscreen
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
    fallbackTimer = window.setInterval(function () {
      if (!playbackState.isPlaying || playbackState.isNativeVideoActive) return;
      playbackState.percent = clampPercent(
        playbackState.percent + (100 / playbackState.durationSec) * playbackState.speed
      );
      if (playbackState.percent >= 100) {
        playbackState.percent = 100;
        playbackState.isPlaying = false;
      }
      renderTimelineUI();
      if (Math.floor(playbackState.percent * 10) % 5 === 0) {
        persistProgress();
      }
    }, 1000);
  }

  async function loadStreamIntoVideo(streamUrl) {
    var specs = buildSpecs(currentItem, cachedDownloads);
    var spec = specs[currentEpIndex] || specs[0];
    if (playHeaderEp) {
      playHeaderEp.textContent =
        currentItem.cleanTitle +
        (currentItem.mediaType === 'series'
          ? '  •  ' + spec.shortCode + ' "' + spec.title + '"'
          : '');
    }
    if (playNextEpBtn) {
      playNextEpBtn.hidden = currentEpIndex >= specs.length - 1;
    }

    if (playbackState.activeBlobUrl) {
      try {
        URL.revokeObjectURL(playbackState.activeBlobUrl);
      } catch (_) {}
      playbackState.activeBlobUrl = null;
    }

    var opfsBlob = await OPFS.getPlayableBlobUrl(currentItem.id, spec.epKey);
    var resolvedSrc = opfsBlob || streamUrl || spec.streamUrl || '';
    if (opfsBlob) {
      playbackState.activeBlobUrl = opfsBlob;
      showToast('Playing offline copy from OPFS');
    }

    playbackState.activeStreamUrl = streamUrl || spec.streamUrl || '';
    playbackState.isNativeVideoActive = false;

    if (!playVideo) return;
    applyFitMode(playbackState.fitIndex);

    if (!resolvedSrc) {
      playVideo.removeAttribute('src');
      playVideo.load();
      playbackState.isPlaying = true;
      startFallbackClock();
      renderTimelineUI();
      showControlsAndScheduleHide();
      return;
    }

    playVideo.src = resolvedSrc;
    playVideo.playbackRate = playbackState.speed;

    var appliedResume = false;
    var applyInitialSeek = function () {
      if (appliedResume) return;
      appliedResume = true;
      if (isFinite(playVideo.duration) && playVideo.duration > 5) {
        playbackState.durationSec = Math.round(playVideo.duration);
        playbackState.isNativeVideoActive = true;
        if (playbackState.percent > 0 && playbackState.percent < 99) {
          playVideo.currentTime = (playbackState.percent / 100) * playVideo.duration;
        }
      }
      playVideo.play().catch(function () {});
      renderTimelineUI();
    };

    playVideo.addEventListener('loadedmetadata', applyInitialSeek, {once: true});
    playVideo.addEventListener(
      'error',
      function () {
        playbackState.isNativeVideoActive = false;
        playbackState.isPlaying = true;
        startFallbackClock();
      },
      {once: true}
    );

    startFallbackClock();
    renderTimelineUI();
    showControlsAndScheduleHide();
  }

  function updateDownloadButtonUI() {
    if (!playDownloadBtn || !playDownloadLabel) return;
    var spec = getActiveSpec();
    var rec = OPFS.getEpisodeRecord(currentItem.id, spec.epKey);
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
    } else if (rec.status === 'completed') {
      playDownloadBtn.classList.add('is-complete');
      playDownloadLabel.textContent =
        currentItem.mediaType === 'movie'
          ? 'Downloaded Offline'
          : 'Downloaded ' + spec.shortCode;
    } else if (rec.status === 'downloading') {
      playDownloadLabel.textContent =
        'Downloading • ' + Math.round(rec.percent || 0) + '%';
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
    if (playSeasonLabel) playSeasonLabel.textContent = 'Season ' + currentSeason;
    renderSeasonMenu();

    if (currentItem.seasons) {
      renderEpisodeRows();
      updateDownloadButtonUI();
      persistProgress();
      return;
    }

    if (playEpisodesList) {
      playEpisodesList.innerHTML =
        '<div class="sheet-empty">Loading Season ' + currentSeason + ' episodes...</div>';
    }
    var det = await Api.fetchSeasonDownloads(currentItem, currentSeason);
    cachedDownloads = (det && det.downloads) || [];
    renderEpisodeRows();
    updateDownloadButtonUI();
    persistProgress();
  }

  function renderIconSvg(rec) {
    if (rec && rec.status === 'completed') {
      return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';
    }
    if (rec && (rec.status === 'downloading' || rec.status === 'paused')) {
      return '<span class="ep-dl-pct">' + Math.round(rec.percent || 0) + '%</span>';
    }
    if (rec && rec.status === 'queued') {
      return '<span class="ep-dl-pct">•••</span>';
    }
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>';
  }

  function renderDetailsBody() {
    if (playPosterBackdrop) {
      playPosterBackdrop.src = currentItem.bg || currentItem.poster;
    }
    if (playKickerLabel) {
      playKickerLabel.textContent =
        currentItem.kicker || (currentItem.mediaType === 'series' ? 'SERIES' : 'FILM');
    }
    if (playTitle) {
      playTitle.textContent = (currentItem.displayTitle || currentItem.cleanTitle).toUpperCase();
    }
    if (playGenres) {
      var genres = currentItem.genres || [
        currentItem.mediaType === 'series' ? 'TV Series' : 'Movie',
        currentItem.seasonsLabel || currentItem.seasonInfo || 'HD',
        String(currentItem.year || 2026),
      ];
      playGenres.innerHTML = genres
        .map(function (g) {
          return '<span>' + escapeHtml(g) + '</span>';
        })
        .join('<span class="genre-dot" aria-hidden="true"></span>');
    }
    if (playSynopsis) {
      playSynopsis.textContent =
        currentItem.synopsis ||
        currentItem.cleanTitle + ' (' + (currentItem.year || 2026) + ') — Stream & offline OPFS playback.';
    }
    if (playMatch) playMatch.textContent = currentItem.match || '97% Match';
    if (playYear) playYear.textContent = String(currentItem.year || 2026);
    if (playSeasons) {
      playSeasons.textContent =
        currentItem.seasonsLabel ||
        currentItem.seasonInfo ||
        (currentItem.mediaType === 'series' ? 'Season ' + currentSeason : 'Feature');
    }
    if (playRating) playRating.textContent = currentItem.rating || '16+';
    if (playSaveBtn) playSaveBtn.classList.toggle('is-saved', savedSet.has(currentItem.id));

    renderEpisodeRows();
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
      var opfsRec = OPFS.getEpisodeRecord(currentItem.id, spec.epKey);

      var row = document.createElement('div');
      row.className = 'episode-card';

      var playZone = document.createElement('button');
      playZone.type = 'button';
      playZone.className = 'episode-play-zone';
      playZone.innerHTML =
        '<div class="episode-thumb">' +
        '<img src="' +
        escapeHtml(spec.thumb) +
        '" alt="' +
        escapeHtml(spec.title) +
        '" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=\'./public/assets/images/cw-witcher.png\';" />' +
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
        (opfsRec && opfsRec.status === 'completed'
          ? ' is-done'
          : opfsRec && (opfsRec.status === 'downloading' || opfsRec.status === 'paused')
            ? ' is-active'
            : '');
      dlBtn.setAttribute('aria-label', 'Download ' + spec.title);
      dlBtn.innerHTML = renderIconSvg(opfsRec);
      dlBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (opfsRec && opfsRec.status === 'completed') {
          showToast('Saved offline • ' + spec.shortCode);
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

      if (spec.streamUrl && Api.probeDownloadSize && spec.sizeLabel.indexOf('~') === 0) {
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

  function currentEpisodeSwitch(spec) {
    currentSeason = spec.season;
    currentEpIndex = spec.episodeIndex;
    watchMap = Storage.loadWatchMap(profileKey);
    var rec = watchMap[currentItem.id];
    var epPct =
      (rec && rec.episodes && rec.episodes['s' + currentSeason + '-e' + currentEpIndex]) || 0;
    playbackState.percent = clampPercent(epPct >= 99 ? 0 : epPct);
    loadStreamIntoVideo(spec.streamUrl);
    updateDownloadButtonUI();
    persistProgress();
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
  // - Long press on video: plays at 2x speed as long as hand is held down
  // - Double tap on either side: skips 10s back (left) or 10s forward (right)
  // - Single tap: toggles/shows player controls
  if (cinemaPlayer) {
    cinemaPlayer.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button, input, a')) return;
      pointerMoved = false;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;

      if (longPressTimer) window.clearTimeout(longPressTimer);
      longPressTimer = window.setTimeout(function () {
        if (pointerMoved) return;
        isLongPressActive = true;
        speedBeforeLongPress = (playVideo && playVideo.playbackRate) || playbackState.speed || 1;
        if (playVideo) playVideo.playbackRate = 2.0;
        if (speedHudBadge) speedHudBadge.classList.add('is-visible');
      }, 340);
    });

    cinemaPlayer.addEventListener('pointermove', function (e) {
      if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 14) {
        pointerMoved = true;
        if (longPressTimer) {
          window.clearTimeout(longPressTimer);
          longPressTimer = null;
        }
      }
    });

    cinemaPlayer.addEventListener('pointerup', function (e) {
      if (longPressTimer) {
        window.clearTimeout(longPressTimer);
        longPressTimer = null;
      }

      if (isLongPressActive) {
        isLongPressActive = false;
        if (playVideo) playVideo.playbackRate = speedBeforeLongPress;
        if (speedHudBadge) speedHudBadge.classList.remove('is-visible');
        return;
      }

      if (pointerMoved) return;
      if (e.target.closest('button, input, a')) {
        showControlsAndScheduleHide();
        return;
      }

      var rect = cinemaPlayer.getBoundingClientRect();
      var tapX = pointerDownX - rect.left;
      var now = Date.now();

      // Double-Tap detection within 320ms and within 48px
      if (now - lastTapTime < 320 && Math.abs(pointerDownX - lastTapX) < 48) {
        if (singleTapTimer) {
          window.clearTimeout(singleTapTimer);
          singleTapTimer = null;
        }
        lastTapTime = 0;

        if (tapX < rect.width * 0.45) {
          seekSeconds(-10);
          triggerDoubleTapAnimation('left');
        } else if (tapX > rect.width * 0.55) {
          seekSeconds(10);
          triggerDoubleTapAnimation('right');
        } else {
          // Center tap toggles controls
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

      // Single Tap delay to distinguish from double tap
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
    });

    cinemaPlayer.addEventListener('pointercancel', function () {
      if (longPressTimer) {
        window.clearTimeout(longPressTimer);
        longPressTimer = null;
      }
      if (isLongPressActive) {
        isLongPressActive = false;
        if (playVideo) playVideo.playbackRate = speedBeforeLongPress;
        if (speedHudBadge) speedHudBadge.classList.remove('is-visible');
      }
    });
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

  function seekSeconds(deltaSec) {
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
    playbackState.speed = speeds[idx];
    if (playVideo) playVideo.playbackRate = playbackState.speed;
    if (playSpeedBtn) playSpeedBtn.textContent = playbackState.speed + 'x';
    if (playFsSpeedLabel) playFsSpeedLabel.textContent = 'Speed (' + playbackState.speed + 'x)';
    showControlsAndScheduleHide();
  }

  if (playSpeedBtn) playSpeedBtn.addEventListener('click', cycleSpeed);
  if (playFsSpeedBtn) playFsSpeedBtn.addEventListener('click', cycleSpeed);

  if (playFitBtn) {
    playFitBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      applyFitMode(playbackState.fitIndex + 1);
      var mode = FIT_MODES[playbackState.fitIndex];
      showToast('Video Mode: ' + mode.label);
      showControlsAndScheduleHide();
    });
  }

  if (playNextEpBtn) {
    playNextEpBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var specs = buildSpecs(currentItem, cachedDownloads);
      if (currentEpIndex + 1 < specs.length) {
        currentEpisodeSwitch(specs[currentEpIndex + 1]);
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
      window.location.href = UrlState.buildBackToBrowseUrl({
        profileId: activeProfileId,
        title: currentItem.id,
        url: currentItem.url,
        name: currentItem.cleanTitle,
        myear: currentItem.year,
        mtype: currentItem.mediaType,
        mposter: currentItem.poster,
        season: currentSeason,
        ep: currentEpIndex,
        pct: Math.round(clampPercent(playbackState.percent) * 10) / 10,
      });
    });
  }

  if (playDownloadBtn) {
    playDownloadBtn.addEventListener('click', function () {
      var spec = getActiveSpec();
      var existing = OPFS.getEpisodeRecord(currentItem.id, spec.epKey);
      if (existing && existing.status === 'completed') {
        showToast('Already saved offline in OPFS');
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
    OPFS.init(function () {
      updateDownloadButtonUI();
      renderEpisodeRows();
    });

    renderDetailsBody();
    await loadStreamIntoVideo(playbackState.activeStreamUrl);

    if (currentItem.url && !currentItem.seasons) {
      var det = await Api.fetchItemDetails(currentItem, currentSeason);
      if (det) {
        if (det.synopsis) currentItem.synopsis = decodeEntities(det.synopsis);
        if (det.poster && currentItem.poster.indexOf('image.tmdb.org') === -1) {
          currentItem.poster = det.poster;
        }
        if (playSeasons && currentItem.seasonsLabel) {
          playSeasons.textContent = currentItem.seasonsLabel;
        }
        cachedDownloads = det.downloads || [];
        Storage.cacheTitleSnapshot(currentItem);
        renderDetailsBody();
        if (!playbackState.activeStreamUrl) {
          var firstSpec = getActiveSpec();
          if (firstSpec && firstSpec.streamUrl) {
            await loadStreamIntoVideo(firstSpec.streamUrl);
          }
        }
      }
    }
    persistProgress();
  }

  initWatchPage();
})();
