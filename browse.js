/**
 * Pure Vanilla JavaScript — Browse Home (Dynamic Hero + 7 Carousels),
 * Clean Flat Detail View, Netflix Search Grid Page & OPFS Downloads Manager.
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

  var decodeEntities = Normalizer.decodeEntities;
  var escapeHtml = Normalizer.escapeHtml;
  var clampPercent = Normalizer.clampPercent;
  var formatBytes = Normalizer.formatBytes;

  /* ========================================================================
     1. SPOTLIGHT QUERIES & HONEST IMAGE HELPERS
     ======================================================================== */
  var HERO_SPOTLIGHT_QUERIES = [
    'Spider-Man: Into the Spider-Verse',
    'Rick and Morty',
    'Wednesday',
    'Arcane',
    'Stranger Things',
    'Breaking Bad',
    'Dune',
    'The Boys',
    'Deadpool & Wolverine',
    'Interstellar',
    'Venom',
    'M3GAN',
  ];

  function toImgSrc(url) {
    return Normalizer.toImgSrc(url);
  }

  function renderRailSkeletons(container, count, isWide) {
    if (!container) return;
    container.innerHTML = '';
    for (var i = 0; i < (count || 4); i++) {
      var card = document.createElement('div');
      card.className = 'skeleton-card' + (isWide ? ' is-wide' : '');
      card.innerHTML =
        '<div class="skeleton-thumb"></div>' +
        '<div class="sk-bar sk-card-title"></div>' +
        '<div class="sk-bar sk-card-meta"></div>';
      container.appendChild(card);
    }
    container.scrollLeft = 0;
  }

  function renderEpisodeSkeletons(container, count) {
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

  function renderSearchSkeletonGrid(count) {
    if (!searchGrid) return;
    searchGrid.innerHTML = '';
    for (var i = 0; i < (count || 6); i++) {
      var card = document.createElement('div');
      card.className = 'grid-skeleton-card';
      card.innerHTML =
        '<div class="skeleton-thumb"></div>' +
        '<div class="sk-bar sk-card-title"></div>' +
        '<div class="sk-bar sk-card-meta"></div>';
      searchGrid.appendChild(card);
    }
  }

  /* ========================================================================
     2. DOM REFERENCES & PROFILE STATE
     ======================================================================== */
  var phoneStage = document.getElementById('phoneStage');
  var phoneShell = document.querySelector('.phone-shell');
  var homeScroll = document.getElementById('homeScroll');
  var homeTopbar = document.getElementById('homeTopbar');
  var homeAvatarImg = document.getElementById('homeAvatarImg');
  var homeHeroSection = document.getElementById('homeHeroSection');
  var heroBackdrop = document.getElementById('heroBackdrop');
  var heroBackdropImg = document.getElementById('heroBackdropImg');
  var heroInfoBlock = document.querySelector('.hero-info-block');
  var heroKickerTrigger = document.getElementById('heroKickerTrigger');
  var heroKickerLabel = document.getElementById('heroKickerLabel');
  var heroTitle = document.getElementById('heroTitle');
  var heroGenres = document.getElementById('heroGenres');
  var heroPlayBtn = document.getElementById('heroPlayBtn');
  var heroSaveBtn = document.getElementById('heroSaveBtn');
  var heroSaveLabel = document.getElementById('heroSaveLabel');
  var heroDotsWrap = document.getElementById('heroDots');

  var detailStage = document.getElementById('detailStage');
  var detailScroll = document.getElementById('detailScroll');
  var detailTopbar = document.getElementById('detailTopbar');
  var detailHeroImg = document.getElementById('detailHeroImg');
  var detailKickerLabel = document.getElementById('detailKickerLabel');
  var detailTitle = document.getElementById('detailTitle');
  var detailGenres = document.getElementById('detailGenres');
  var detailPlayBtn = document.getElementById('detailPlayBtn');
  var detailPlayLabel = document.getElementById('detailPlayLabel');
  var detailDownloadBtn = document.getElementById('detailDownloadBtn');
  var detailDownloadLabel = document.getElementById('detailDownloadLabel');
  var detailDownloadSize = document.getElementById('detailDownloadSize');
  var detailProgressWrap = document.getElementById('detailProgressWrap');
  var detailProgressFill = document.getElementById('detailProgressFill');
  var detailProgressText = document.getElementById('detailProgressText');
  var detailBackBtn = document.getElementById('detailBackBtn');
  var detailBookmarkBtn = document.getElementById('detailBookmarkBtn');
  var detailShareBtn = document.getElementById('detailShareBtn');

  var detailSynopsis = document.getElementById('detailSynopsis');
  var detailSynopsisSkeleton = document.getElementById('detailSynopsisSkeleton');
  var detailMatch = document.getElementById('detailMatch');
  var detailYear = document.getElementById('detailYear');
  var detailSeasons = document.getElementById('detailSeasons');
  var detailRating = document.getElementById('detailRating');
  var seasonDropdownWrap = document.getElementById('seasonDropdownWrap');
  var seasonToggleBtn = document.getElementById('seasonToggleBtn');
  var seasonLabel = document.getElementById('seasonLabel');
  var seasonMenu = document.getElementById('seasonMenu');
  var batchDownloadBtn = document.getElementById('batchDownloadBtn');
  var batchDownloadLabel = document.getElementById('batchDownloadLabel');
  var batchDownloadSize = document.getElementById('batchDownloadSize');
  var episodesList = document.getElementById('episodesList');

  var activeCategoryLabel = document.getElementById('activeCategoryLabel');
  var homeYearFilter = document.getElementById('homeYearFilter');
  var homeTypeFilter = document.getElementById('homeTypeFilter');
  var filteredRailCount = document.getElementById('filteredRailCount');

  var railChristmas2026 = document.getElementById('railChristmas2026');
  var dynamicCategoriesWrap = document.getElementById('dynamicCategoriesWrap');
  var railContinue = document.getElementById('railContinue');
  var railFiltered = document.getElementById('railFiltered');
  var railTop10 = document.getElementById('railTop10');
  var railHorror = document.getElementById('railHorror');
  var railNewReleases = document.getElementById('railNewReleases');
  var railAnimation = document.getElementById('railAnimation');
  var railAction = document.getElementById('railAction');
  var railRomance = document.getElementById('railRomance');
  var railThriller = document.getElementById('railThriller');
  var railComedy = document.getElementById('railComedy');

  var tabBtns = Array.from(document.querySelectorAll('.home-tab-btn'));
  var catCards = Array.from(document.querySelectorAll('.cat-card'));
  var navItems = Array.from(document.querySelectorAll('.nav-item'));

  // Search Page Elements
  var searchPage = document.getElementById('searchPage');
  var searchInput = document.getElementById('searchInput');
  var searchClearBtn = document.getElementById('searchClearBtn');
  var searchCategoryChips = Array.from(document.querySelectorAll('.search-chip'));
  var searchGridHeading = document.getElementById('searchGridHeading');
  var searchGridCount = document.getElementById('searchGridCount');
  var searchGrid = document.getElementById('searchGrid');

  // Downloads Page Elements
  var downloadsPage = document.getElementById('downloadsPage');
  var downloadsStorageLabel = document.getElementById('downloadsStorageLabel');
  var downloadsList = document.getElementById('downloadsList');
  var savedListBlock = document.getElementById('savedListBlock');
  var savedGrid = document.getElementById('savedGrid');
  var toastPill = document.getElementById('toastPill');

  var activeProfileId = Storage.getActiveProfileId();
  var profileKey = activeProfileId || 'default';
  if (activeProfileId && homeAvatarImg) {
    var avatarSrc = Storage.getProfileAvatar(activeProfileId);
    if (avatarSrc) homeAvatarImg.src = avatarSrc;
  }

  var watchMap = Storage.loadWatchMap(profileKey);
  var savedSet = Storage.loadSavedSet(profileKey);

  var homeHeroItem = null;
  var activeDetailItem = null;
  var activeHeroSlide = 0;
  var activeTab = 'tv';
  var currentSeason = 1;
  var currentEpisodeIndex = 0;
  var activeDetailEpKey = '';
  var hasExplicitEpSelection = false;
  var isDetailOpen = false;
  var activePageMode = null; // null ('home') | 'search' | 'downloads'
  var selectedApiCategory = 'latest';
  var activeSearchFilterChip = 'all';
  var heroCarouselItems = [];
  var heroAutoTimer = null;
  var heroFadeTimer = null;
  var toastTimer = null;
  var isRestoringFromUrl = false;
  var localHistoryDepth = 0;

  function showToast(msg) {
    if (!toastPill) return;
    toastPill.textContent = msg;
    toastPill.classList.add('is-visible');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastPill.classList.remove('is-visible');
    }, 2200);
  }

  function itemFromOpfsShow(opfsShow, fallbackUrl) {
    if (!opfsShow) return null;
    var opfsEps = OPFS.getShowEpisodes(opfsShow);
    var seasonNums = Array.from(
      new Set(
        opfsEps.map(function (e) {
          return Number(e.season) || 1;
        })
      )
    ).sort(function (a, b) {
      return a - b;
    });
    return {
      id: opfsShow.showId,
      cleanTitle: opfsShow.title || opfsShow.showId,
      displayTitle: String(opfsShow.title || opfsShow.showId || '').toUpperCase(),
      kicker: opfsShow.mediaType === 'series' ? 'SERIES' : 'FILM',
      mediaType: opfsShow.mediaType || 'movie',
      poster: Normalizer.cleanImageUrl(opfsShow.poster),
      bg: Normalizer.cleanImageUrl(opfsShow.bg || opfsShow.poster),
      year: opfsShow.year || null,
      url: opfsShow.url || fallbackUrl || '',
      synopsis: opfsShow.synopsis || '',
      genres: opfsShow.genres,
      rating: opfsShow.rating || '',
      match: opfsShow.match || '',
      seasonsLabel:
        opfsShow.seasonsLabel ||
        (seasonNums.length > 1
          ? seasonNums.length + ' Seasons'
          : opfsShow.mediaType === 'series'
            ? 'Season ' + (seasonNums[0] || 1)
            : 'Feature'),
      availableSeasons:
        Array.isArray(opfsShow.availableSeasons) && opfsShow.availableSeasons.length > 0
          ? opfsShow.availableSeasons
          : seasonNums.length > 0
            ? seasonNums
            : [1],
      seasonUrls: opfsShow.seasonUrls || undefined,
      _seasonDownloads: opfsShow._seasonDownloads || undefined,
    };
  }

  function lookupTitle(id, url) {
    if (id && Api.itemRegistry.get(id)) return Api.itemRegistry.get(id);
    if (id) {
      var cached = Storage.lookupCachedTitle(id);
      if (cached) return cached;
    }
    if (url && Storage.lookupCachedTitleByUrl) {
      var byUrl = Storage.lookupCachedTitleByUrl(url);
      if (byUrl) return byUrl;
    }
    if (OPFS.findShow) {
      var opfsShow = OPFS.findShow({ id: id || '', url: url || '' });
      if (opfsShow) return itemFromOpfsShow(opfsShow, url);
    }
    return null;
  }

  function syncUrlState(usePush) {
    if (isRestoringFromUrl) return;
    var savedRec = activeDetailItem ? watchMap[activeDetailItem.id] : null;
    var activePct = savedRec ? clampPercent(savedRec.percent) : 0;

    var qs = UrlState.buildBrowseQueryString({
      profileId: activeProfileId,
      tab: activeTab,
      category: selectedApiCategory,
      year: homeYearFilter ? homeYearFilter.value : 'all',
      type: homeTypeFilter ? homeTypeFilter.value : 'all',
      slide: activeHeroSlide,
      sheet: activePageMode,
      query: searchInput ? searchInput.value.trim() : '',
      searchType: activeSearchFilterChip !== 'all' ? activeSearchFilterChip : 'all',
      detailOpen: isDetailOpen,
      item: activeDetailItem,
      isStaticFeatured: false,
      season: currentSeason,
      ep: currentEpisodeIndex,
      epKey: activeDetailEpKey,
      pct: activePct,
    });
    if (usePush) localHistoryDepth++;
    UrlState.applyQueryString(qs, usePush);
  }

  /* ========================================================================
     3. LAUNCH DEDICATED WATCH PAGE (play.html) WITH RECOVERABLE PARAMS
     ======================================================================== */
  function openPlayPage(item, opts) {
    if (!item) return;
    var o = opts || {};
    watchMap = Storage.loadWatchMap(profileKey);
    var savedRec = watchMap[item.id];
    var epSeason = o.season || (savedRec && savedRec.season) || currentSeason || 1;
    var epIdx =
      o.episodeIndex !== undefined
        ? o.episodeIndex
        : savedRec && savedRec.episodeIndex !== undefined
          ? savedRec.episodeIndex
          : currentEpisodeIndex || 0;

    var epMap = (savedRec && savedRec.episodes) || {};
    var epKey = o.epKey || (item.mediaType === 'movie' ? 'movie' : 's' + epSeason + '-e' + (o.episodeNumber || epIdx + 1));
    var legacyEpKey = 's' + epSeason + '-e' + epIdx;
    var startPct =
      o.startPercent !== undefined
        ? o.startPercent
        : epMap[legacyEpKey] !== undefined
          ? epMap[legacyEpKey]
          : savedRec
            ? savedRec.percent
            : 0;
    if (startPct >= 99) startPct = 0;

    Storage.cacheTitleSnapshot(item);
    var targetUrl = UrlState.buildPlayPageUrl({
      profileId: activeProfileId,
      item: item,
      season: epSeason,
      ep: epIdx,
      epKey: epKey,
      episodeNumber: o.episodeNumber,
      pct: Math.round(clampPercent(startPct) * 10) / 10,
      streamUrl: o.streamUrl || '',
      sheet: activePageMode || '',
    });
    window.location.href = targetUrl;
  }

  /* ========================================================================
     4. CONTINUE WATCHING RAIL
     ======================================================================== */
  function renderContinueWatching() {
    if (!railContinue) return;
    watchMap = Storage.loadWatchMap(profileKey);
    var entries = Object.values(watchMap)
      .filter(function (entry) {
        return entry && entry.percent > 0;
      })
      .sort(function (a, b) {
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });

    railContinue.innerHTML = '';
    if (entries.length === 0) {
      railContinue.innerHTML =
        '<div class="sheet-empty" style="padding:3cqw 0;">Start watching a title to resume anytime</div>';
      return;
    }

    entries.slice(0, 12).forEach(function (entry) {
      var pct = clampPercent(entry.percent);
      var pctRounded = Math.round(pct);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cw-card';
      btn.setAttribute('data-title-id', entry.id);
      var safeTitle = escapeHtml(entry.cleanTitle);
      var safeImg = escapeHtml(toImgSrc(entry.thumb || entry.poster));
      var sub = entry.episodeLabel || pctRounded + '% watched';
      btn.innerHTML =
        '<div class="cw-thumb">' +
        '<img src="' +
        safeImg +
        '" alt="' +
        safeTitle +
        '" loading="lazy" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
        '</div>' +
        '<div class="cw-progress-track">' +
        '<div class="cw-progress-fill" style="width: ' +
        pct +
        '%;"></div>' +
        '</div>' +
        '<div class="cw-title">' +
        safeTitle +
        '</div>' +
        '<div class="cw-episode">' +
        escapeHtml(sub) +
        ' • ' +
        pctRounded +
        '%</div>';
      btn.addEventListener('click', function () {
        var target = lookupTitle(entry.id) || entry;
        openDetail(target, {
          season: entry.season || 1,
          episodeIndex: entry.episodeIndex || 0,
        });
      });
      railContinue.appendChild(btn);
    });
    railContinue.scrollLeft = 0;
  }

  /* ========================================================================
     5. HORIZONTAL DRAG-TO-SCROLL ON ALL CAROUSELS
     ======================================================================== */
  function enableDragScroll(rail) {
    if (!rail) return;
    var isDown = false;
    var startX = 0;
    var scrollLeft = 0;
    var dragged = false;

    rail.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      isDown = true;
      dragged = false;
      startX = e.pageX;
      scrollLeft = rail.scrollLeft;
      rail.classList.add('is-dragging');
    });

    window.addEventListener('mousemove', function (e) {
      if (!isDown) return;
      var dx = e.pageX - startX;
      if (Math.abs(dx) > 5) dragged = true;
      rail.scrollLeft = scrollLeft - dx;
    });

    window.addEventListener('mouseup', function () {
      if (!isDown) return;
      isDown = false;
      rail.classList.remove('is-dragging');
    });

    rail.addEventListener(
      'click',
      function (e) {
        if (dragged) {
          e.preventDefault();
          e.stopPropagation();
          dragged = false;
        }
      },
      true
    );
  }

  document.querySelectorAll('.rail-scroller').forEach(enableDragScroll);

  /* ========================================================================
     6. RENDERING HELPERS FOR THE 7 CAROUSELS
     ======================================================================== */
  function renderPosterRail(container, items, subtitleMode) {
    if (!container) return;
    container.innerHTML = '';
    if (items.length === 0) {
      container.innerHTML =
        '<div class="sheet-empty" style="padding:3cqw 0;">No titles match this filter</div>';
      return;
    }
    items.slice(0, 14).forEach(function (item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'poster-card';
      var subParts =
        subtitleMode === 'year'
          ? [item.year, item.mediaType === 'series' ? 'Series' : 'Movie'].filter(Boolean)
          : [item.seasonInfo || (item.year ? String(item.year) : '')].filter(Boolean);
      var subText = subParts.join(' • ');
      var safeTitle = escapeHtml(item.cleanTitle);
      var safePoster = escapeHtml(toImgSrc(item.poster));
      btn.innerHTML =
        '<div class="poster-frame">' +
        '<img src="' +
        safePoster +
        '" alt="' +
        safeTitle +
        '" loading="lazy" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
        '</div>' +
        '<div class="poster-title">' +
        safeTitle +
        '</div>' +
        '<div class="poster-meta">' +
        escapeHtml(subText) +
        '</div>';
      btn.addEventListener('click', function () {
        openDetail(item);
      });
      container.appendChild(btn);
    });
    container.scrollLeft = 0;
  }

  function renderTop10Rail(container, items) {
    if (!container) return;
    container.innerHTML = '';
    if (items.length === 0) {
      container.innerHTML =
        '<div class="sheet-empty" style="padding:3cqw 0;">No ranked titles available</div>';
      return;
    }
    items.slice(0, 10).forEach(function (item, idx) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rank-card';
      btn.setAttribute('aria-label', 'Number ' + (idx + 1) + ': ' + item.cleanTitle);
      var safeTitle = escapeHtml(item.cleanTitle);
      var safePoster = escapeHtml(toImgSrc(item.poster));
      btn.innerHTML =
        '<span class="rank-num">' +
        (idx + 1) +
        '</span>' +
        '<div class="rank-poster">' +
        '<img src="' +
        safePoster +
        '" alt="' +
        safeTitle +
        '" loading="lazy" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
        '</div>';
      btn.addEventListener('click', function () {
        openDetail(item);
      });
      container.appendChild(btn);
    });
    container.scrollLeft = 0;
  }

  function renderWideRail(container, items) {
    if (!container) return;
    container.innerHTML = '';
    if (items.length === 0) {
      container.innerHTML =
        '<div class="sheet-empty" style="padding:3cqw 0;">No recent releases available</div>';
      return;
    }
    items.slice(0, 10).forEach(function (item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wide-card';
      var kicker =
        item.mediaType === 'series'
          ? item.seasonInfo || 'NEW SERIES'
          : item.year
            ? item.year + ' FILM'
            : 'FILM';
      var wideSub = [item.year, item.mediaType === 'series' ? 'TV Series' : 'Movie'].filter(Boolean).join(' • ');
      var safeTitle = escapeHtml(item.cleanTitle);
      var safePoster = escapeHtml(toImgSrc(item.poster));
      btn.innerHTML =
        '<div class="wide-thumb">' +
        '<img src="' +
        safePoster +
        '" alt="' +
        safeTitle +
        '" loading="lazy" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
        '<div class="wide-thumb-scrim">' +
        '<span class="wide-kicker">' +
        escapeHtml(kicker) +
        '</span>' +
        '<span class="wide-name">' +
        safeTitle +
        '</span>' +
        '<span class="wide-sub">' +
        escapeHtml(wideSub) +
        '</span>' +
        '</div>' +
        '</div>';
      btn.addEventListener('click', function () {
        openDetail(item);
      });
      container.appendChild(btn);
    });
    container.scrollLeft = 0;
  }

  function renderFamilyRail(container, items) {
    if (!container) return;
    container.innerHTML = '';
    if (items.length === 0) {
      container.innerHTML =
        '<div class="sheet-empty" style="padding:3cqw 0;">No titles available</div>';
      return;
    }
    items.slice(0, 12).forEach(function (item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'family-card';
      var safeTitle = escapeHtml(item.cleanTitle);
      var safePoster = escapeHtml(toImgSrc(item.poster));
      var tag = [item.year, item.mediaType === 'series' ? 'Series' : 'Film'].filter(Boolean).join(' • ');
      btn.innerHTML =
        '<div class="family-thumb">' +
        '<img src="' +
        safePoster +
        '" alt="' +
        safeTitle +
        '" loading="lazy" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
        '</div>' +
        '<div class="family-name">' +
        safeTitle +
        '</div>' +
        '<div class="family-tag">' +
        escapeHtml(tag) +
        '</div>';
      btn.addEventListener('click', function () {
        openDetail(item);
      });
      container.appendChild(btn);
    });
    container.scrollLeft = 0;
  }

  async function updateFilteredCategoryRail() {
    if (!railFiltered) return;
    var yearVal = homeYearFilter ? homeYearFilter.value : 'all';
    var typeVal = homeTypeFilter ? homeTypeFilter.value : 'all';
    if (railFiltered.children.length === 0) {
      renderRailSkeletons(railFiltered, 4, false);
    }
    try {
      var items = await Api.fetchFeed(selectedApiCategory);
      var filtered = Normalizer.applyFilters(items, yearVal, typeVal);
      if (filteredRailCount) {
        filteredRailCount.textContent = filtered.length + ' titles';
      }
      renderPosterRail(railFiltered, filtered, 'year');
    } catch (_) {
      if (filteredRailCount) filteredRailCount.textContent = 'Offline';
      var cachedPool = OPFS.getAllShows ? OPFS.getAllShows().map(function (s) { return itemFromOpfsShow(s); }).filter(Boolean) : [];
      var filteredOffline = Normalizer.applyFilters(cachedPool, yearVal, typeVal);
      if (filteredOffline.length > 0) {
        renderPosterRail(railFiltered, filteredOffline, 'year');
      } else {
        railFiltered.innerHTML = '<div class="sheet-empty" style="padding:3cqw 0;">Offline — Connect to load catalog</div>';
      }
    }
  }

  /* ========================================================================
     7. DYNAMIC SLIDING HERO CAROUSEL WITH SMOOTH TEXT MORPH
     ======================================================================== */
  function renderHeroDots() {
    if (heroDotsWrap) {
      heroDotsWrap.innerHTML = '';
      heroDotsWrap.hidden = true;
    }
  }

  function setHeroUnavailableState(subMessage) {
    homeHeroItem = null;
    if (homeHeroSection) homeHeroSection.classList.remove('is-loading');
    if (heroPlayBtn) heroPlayBtn.disabled = true;
    if (heroSaveBtn) heroSaveBtn.disabled = true;
    if (heroBackdropImg) {
      heroBackdropImg.src = Normalizer.BROKEN_IMAGE_SRC;
      heroBackdropImg.alt = navigator.onLine === false ? 'Featured artwork unavailable offline' : 'Featured artwork unavailable';
    }
    if (heroKickerLabel) {
      heroKickerLabel.textContent = navigator.onLine === false ? 'OFFLINE' : 'CATALOG';
    }
    if (heroTitle) {
      heroTitle.textContent = navigator.onLine === false ? 'CONNECT TO BROWSE' : 'NO FEATURED TITLES';
    }
    if (heroGenres) {
      heroGenres.innerHTML =
        '<span>' +
        escapeHtml(subMessage || 'Saved downloads remain playable offline') +
        '</span>';
    }
    updateSaveUI();
  }

  function commitHeroDom(item) {
    if (!item) return;
    if (homeHeroSection) homeHeroSection.classList.remove('is-loading');
    if (heroPlayBtn) heroPlayBtn.disabled = false;
    if (heroSaveBtn) heroSaveBtn.disabled = false;
    if (heroBackdropImg) {
      if (Loader && Loader.attachImgLoader && heroBackdropImg.parentElement) Loader.attachImgLoader(heroBackdropImg.parentElement, heroBackdropImg);
      heroBackdropImg.src = toImgSrc(item.bg || item.poster);
      heroBackdropImg.alt = (item.cleanTitle || 'Featured title') + ' featured artwork';
    }
    if (heroKickerLabel) {
      heroKickerLabel.textContent = item.kicker || (item.mediaType === 'series' ? 'SERIES' : 'FILM');
    }
    if (heroTitle) {
      heroTitle.textContent = (item.displayTitle || item.cleanTitle || '').toUpperCase();
    }
    if (heroGenres) {
      var genres =
        (item.genres && item.genres.length > 0 ? item.genres : null) ||
        [
          item.mediaType === 'series' ? 'TV Series' : 'Feature Film',
          item.year ? String(item.year) : '',
          item.seasonInfo || '',
        ].filter(Boolean);
      heroGenres.innerHTML = genres
        .map(function (g) {
          return '<span>' + escapeHtml(g) + '</span>';
        })
        .join('<span class="genre-dot" aria-hidden="true"></span>');
    }
    updateSaveUI();
  }

  function applyHomeHero(item, slideIndex, animateTransition) {
    if (!item) return;
    homeHeroItem = item;
    if (typeof slideIndex === 'number') activeHeroSlide = slideIndex;

    if (heroDotsWrap) {
      Array.from(heroDotsWrap.querySelectorAll('.hero-dot')).forEach(function (d, idx) {
        d.classList.toggle('is-active', idx === activeHeroSlide);
      });
    }

    if (!animateTransition) {
      commitHeroDom(item);
      return;
    }

    if (heroFadeTimer) window.clearTimeout(heroFadeTimer);
    if (heroBackdropImg) heroBackdropImg.classList.add('is-fading');
    if (heroInfoBlock) heroInfoBlock.classList.add('is-fading');

    heroFadeTimer = window.setTimeout(function () {
      commitHeroDom(item);
      if (heroBackdropImg) heroBackdropImg.classList.remove('is-fading');
      if (heroInfoBlock) heroInfoBlock.classList.remove('is-fading');
    }, 180);
  }

  function stepHeroSlide(delta) {
    if (heroCarouselItems.length <= 1) return;
    var nextIdx = (activeHeroSlide + delta + heroCarouselItems.length) % heroCarouselItems.length;
    applyHomeHero(heroCarouselItems[nextIdx], nextIdx, true);
  }

  function startHeroAutoSlide() {
    if (heroAutoTimer) window.clearInterval(heroAutoTimer);
    heroAutoTimer = window.setInterval(function () {
      if (isDetailOpen || activePageMode || heroCarouselItems.length <= 1) return;
      stepHeroSlide(1);
    }, 5200);
  }

  // Swipe gesture support on Hero Backdrop
  if (heroBackdrop) {
    var swipeStartX = 0;
    var swiping = false;
    heroBackdrop.addEventListener(
      'touchstart',
      function (e) {
        if (e.touches && e.touches[0]) {
          swipeStartX = e.touches[0].clientX;
          swiping = true;
        }
      },
      {passive: true}
    );
    heroBackdrop.addEventListener('touchend', function (e) {
      if (!swiping || !e.changedTouches || !e.changedTouches[0]) return;
      swiping = false;
      var dx = e.changedTouches[0].clientX - swipeStartX;
      if (Math.abs(dx) > 36) {
        stepHeroSlide(dx < 0 ? 1 : -1);
        startHeroAutoSlide();
      }
    });
  }

  /* ========================================================================
     8. DETAIL VIEW, DARK GREY DOWNLOAD BUTTON & FLAT UNBOXED EPISODE LIST
     ======================================================================== */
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
    return [item.seasonNumber || 1];
  }

  function getCachedSeasonDownloads(item, sNum) {
    if (!item) return [];
    if (item._seasonDownloads && Array.isArray(item._seasonDownloads[sNum])) {
      return item._seasonDownloads[sNum];
    }
    var cached = Storage.lookupCachedTitle(item.id);
    if (cached && cached._seasonDownloads && Array.isArray(cached._seasonDownloads[sNum])) {
      item._seasonDownloads = item._seasonDownloads || {};
      item._seasonDownloads[sNum] = cached._seasonDownloads[sNum];
      return cached._seasonDownloads[sNum];
    }
    return item._cachedDownloads || [];
  }

  function buildEpisodeSpecsForItem(item, downloads) {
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
      downloads.slice(0, 120).forEach(function (dl, idx) {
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
          opfsRec && opfsRec.status === 'completed' && opfsRec.mode !== 'opfs-package' && (opfsRec.bytesWritten > 0 || opfsRec.totalBytes > 0 || opfsRec.mode === 'idb-video' || opfsRec.opfsRelPath || opfsRec.nativeUri || opfsRec.nativePath || opfsRec.nativeStreamUrl)
        );
        var metaParts = [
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
          sub: metaParts.join(' • '),
          thumb: item.poster,
          streamUrl: streamUrl,
          quality: dl.quality || '1080p HD',
          format: dl.format || '',
          sizeBytes: sizeInfo.bytes,
          sizeLabel: sizeInfo.label,
        });
      });
    }

    // Reconstruct/merge episodes saved in OPFS so downloaded Episode 3 etc. are ALWAYS present & playable offline
    if (OPFS.getShowEpisodes) {
      var opfsSeasonEps = OPFS.getShowEpisodes(item, item.mediaType === 'movie' ? null : currentSeason);
      opfsSeasonEps.forEach(function (opfsEp) {
        if (!opfsEp || seenKeys.has(opfsEp.epKey)) return;
        seenKeys.add(opfsEp.epKey);
        var epNum = opfsEp.episodeNumber || 1;
        var epIdx = opfsEp.episodeIndex !== undefined ? opfsEp.episodeIndex : Math.max(0, epNum - 1);
        var isMovieEp = Boolean(opfsEp.isMovie || item.mediaType === 'movie');
        var isOfflineReady =
          opfsEp.status === 'completed' && opfsEp.mode !== 'opfs-package' && (opfsEp.bytesWritten > 0 || opfsEp.totalBytes > 0 || opfsEp.mode === 'idb-video' || opfsEp.opfsRelPath || opfsEp.nativeUri || opfsEp.nativePath || opfsEp.nativeStreamUrl);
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

    var singleMovieFallback = item.mediaType === 'movie';
    var fbKey = singleMovieFallback ? 'movie' : 's' + currentSeason + '-e1';
    var fbSize = Normalizer.resolveDownloadSizeInfo(
      {quality: '1080p HD', format: 'mkv', isMovie: singleMovieFallback},
      item,
      OPFS.getEpisodeRecord(item, fbKey),
      0
    );
    return [
      {
        epKey: fbKey,
        isMovie: singleMovieFallback,
        season: currentSeason,
        episodeNumber: 1,
        episodeIndex: 0,
        shortCode: singleMovieFallback ? 'Movie' : 'S' + currentSeason + ' • E1',
        title: singleMovieFallback ? item.cleanTitle : 'Episode 1',
        sub: [item.year, '1080p HD'].filter(Boolean).join(' • '),
        thumb: item.poster,
        streamUrl: '',
        quality: '1080p HD',
        sizeBytes: fbSize.bytes,
        sizeLabel: fbSize.label,
      },
    ];
  }

  function updateSaveUI() {
    var homeId = homeHeroItem ? homeHeroItem.id : '';
    var detailId = activeDetailItem ? activeDetailItem.id : '';
    if (heroSaveBtn) heroSaveBtn.classList.toggle('is-saved', Boolean(homeId && savedSet.has(homeId)));
    if (heroSaveLabel) heroSaveLabel.textContent = homeId && savedSet.has(homeId) ? 'Saved' : 'Save';
    if (detailBookmarkBtn) detailBookmarkBtn.classList.toggle('is-saved', Boolean(detailId && savedSet.has(detailId)));
  }

  function getActiveEpisodeSpec() {
    var specs = buildEpisodeSpecsForItem(
      activeDetailItem,
      getCachedSeasonDownloads(activeDetailItem, currentSeason)
    );
    if (activeDetailEpKey) {
      var byKey = specs.find(function (s) {
        return s.epKey === activeDetailEpKey;
      });
      if (byKey) return byKey;
    }
    var byIdx = specs.find(function (s) {
      return s.episodeIndex === currentEpisodeIndex;
    });
    if (byIdx) {
      if (
        !hasExplicitEpSelection &&
        navigator.onLine === false &&
        OPFS.hasOfflineVideo &&
        !OPFS.hasOfflineVideo(activeDetailItem, byIdx.epKey, byIdx)
      ) {
        var offlineHit = specs.find(function (s) {
          return OPFS.hasOfflineVideo(activeDetailItem, s.epKey, s);
        });
        if (offlineHit) return offlineHit;
      }
      return byIdx;
    }
    if (navigator.onLine === false && OPFS.hasOfflineVideo) {
      var offlineAny = specs.find(function (s) {
        return OPFS.hasOfflineVideo(activeDetailItem, s.epKey, s);
      });
      if (offlineAny) return offlineAny;
    }
    return specs[currentEpisodeIndex] || specs[0];
  }

  function updateDetailProgressUI() {
    if (!activeDetailItem) return;
    watchMap = Storage.loadWatchMap(profileKey);
    var rec = watchMap[activeDetailItem.id];
    var pct = rec ? clampPercent(rec.percent) : 0;
    var rounded = Math.round(pct);
    var spec = getActiveEpisodeSpec();
    var hasOfflineSpec =
      OPFS.hasOfflineVideo && OPFS.hasOfflineVideo(activeDetailItem, spec.epKey, spec);

    if (detailPlayLabel) {
      if (pct >= 99) {
        detailPlayLabel.textContent = 'Watch Again';
      } else if (pct > 0) {
        detailPlayLabel.textContent =
          navigator.onLine === false && hasOfflineSpec
            ? 'Resume Offline • ' + rounded + '%'
            : 'Resume • ' + rounded + '%';
      } else if (navigator.onLine === false && hasOfflineSpec) {
        detailPlayLabel.textContent =
          activeDetailItem.mediaType === 'movie'
            ? 'Play Offline'
            : 'Play Offline • ' + spec.shortCode;
      } else {
        detailPlayLabel.textContent = 'Play';
      }
    }
    if (detailProgressWrap && detailProgressFill && detailProgressText) {
      if (pct > 0) {
        detailProgressWrap.hidden = false;
        detailProgressFill.style.width = pct + '%';
        detailProgressText.textContent = rounded + '% watched';
      } else {
        detailProgressWrap.hidden = true;
      }
    }
  }

  function updateDetailDownloadButton() {
    if (!detailDownloadBtn || !detailDownloadLabel || !activeDetailItem) return;
    var spec = getActiveEpisodeSpec();
    var opfsRec = OPFS.getEpisodeRecord(activeDetailItem, spec.epKey, spec);
    var baseLabel =
      activeDetailItem.mediaType === 'movie'
        ? 'Download Movie'
        : 'Download ' + spec.shortCode;

    if (detailDownloadSize) {
      detailDownloadSize.textContent = spec.sizeLabel || '';
    }

    detailDownloadBtn.classList.remove('is-complete');
    if (!opfsRec) {
      detailDownloadLabel.textContent = baseLabel;
    } else if (opfsRec.status === 'completed' && opfsRec.mode !== 'opfs-package') {
      detailDownloadBtn.classList.add('is-complete');
      detailDownloadLabel.textContent =
        activeDetailItem.mediaType === 'movie'
          ? 'Downloaded • Watch Offline'
          : 'Downloaded ' + spec.shortCode + ' • Watch';
    } else if (opfsRec.status === 'downloading') {
      detailDownloadLabel.textContent =
        'Downloading ' + (activeDetailItem.mediaType === 'movie' ? 'Movie' : spec.shortCode) +
        ' • ' +
        Math.round(opfsRec.percent || 0) +
        '%';
    } else if (opfsRec.status === 'waiting') {
      detailDownloadLabel.textContent =
        'Waiting network • ' + Math.round(opfsRec.percent || 0) + '%';
    } else if (opfsRec.status === 'paused') {
      detailDownloadLabel.textContent =
        'Resume ' + (activeDetailItem.mediaType === 'movie' ? 'Movie' : spec.shortCode) +
        ' • ' +
        Math.round(opfsRec.percent || 0) +
        '%';
    } else {
      detailDownloadLabel.textContent = 'Queued • ' + spec.shortCode;
    }
  }

  function renderSeasonMenu(item) {
    if (!seasonMenu || !seasonToggleBtn) return;
    var seasons = getAvailableSeasonsList(item);
    seasonMenu.innerHTML = '';

    if (item.mediaType !== 'series' || seasons.length === 0) {
      seasonToggleBtn.disabled = true;
      seasonMenu.hidden = true;
      return;
    }

    seasonToggleBtn.disabled = seasons.length <= 1;
    seasons.forEach(function (sNum) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'season-menu-item' + (sNum === currentSeason ? ' is-current' : '');
      var sEntry = item.seasonUrls && item.seasonUrls[sNum] && item.seasonUrls[sNum][0];
      var sYear = sEntry && sEntry.year ? String(sEntry.year) : '';
      btn.innerHTML =
        '<span>Season ' +
        sNum +
        '</span>' +
        (sYear ? '<span class="season-menu-year">' + escapeHtml(sYear) + '</span>' : '');
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        seasonMenu.hidden = true;
        seasonToggleBtn.classList.remove('is-open');
        seasonToggleBtn.setAttribute('aria-expanded', 'false');
        if (sNum !== currentSeason) {
          switchDetailSeason(sNum);
        }
      });
      seasonMenu.appendChild(btn);
    });
  }

  async function switchDetailSeason(sNum) {
    if (!activeDetailItem) return;
    currentSeason = sNum;
    currentEpisodeIndex = 0;
    activeDetailEpKey = '';
    hasExplicitEpSelection = false;
    if (seasonLabel) seasonLabel.textContent = 'Season ' + currentSeason;
    renderSeasonMenu(activeDetailItem);

    if (activeDetailItem.seasons) {
      renderDetailEpisodes(activeDetailItem, []);
      syncUrlState(false);
      return;
    }

    var existing = getCachedSeasonDownloads(activeDetailItem, currentSeason);
    if (existing.length > 0 && activeDetailItem._seasonDownloads && activeDetailItem._seasonDownloads[currentSeason]) {
      renderDetailEpisodes(activeDetailItem, existing);
      syncUrlState(false);
      return;
    }

    if (episodesList) {
      renderEpisodeSkeletons(episodesList, 3);
    }
    var det = null;
    try {
      det = await Api.fetchSeasonDownloads(activeDetailItem, currentSeason);
    } catch (_) {}
    if (det && activeDetailItem) {
      activeDetailItem._seasonDownloads = activeDetailItem._seasonDownloads || {};
      activeDetailItem._seasonDownloads[currentSeason] = det.downloads || [];
      activeDetailItem._cachedDownloads = det.downloads || [];
      Storage.cacheTitleSnapshot(activeDetailItem);
      renderDetailEpisodes(activeDetailItem, det.downloads || []);
    } else {
      renderDetailEpisodes(activeDetailItem, []);
    }
    syncUrlState(false);
  }

  function renderDownloadIconHtml(opfsRec) {
    if (opfsRec && opfsRec.status === 'completed') {
      return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';
    }
    if (opfsRec && (opfsRec.status === 'downloading' || opfsRec.status === 'paused' || opfsRec.status === 'waiting')) {
      return '<span class="ep-dl-pct">' + Math.round(opfsRec.percent || 0) + '%</span>';
    }
    if (opfsRec && opfsRec.status === 'queued') {
      return '<span class="ep-dl-pct">•••</span>';
    }
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>';
  }

  function renderDetailEpisodes(item, downloads) {
    if (!episodesList || !seasonLabel) return;
    episodesList.innerHTML = '';
    watchMap = Storage.loadWatchMap(profileKey);
    var watchRec = watchMap[item.id];
    var epProgressMap = (watchRec && watchRec.episodes) || {};
    var specs = buildEpisodeSpecsForItem(item, downloads);
    var totalSeasonBytes = specs.reduce(function (acc, s) {
      return acc + (s.sizeBytes || 0);
    }, 0);

    if (item.mediaType === 'series') {
      seasonLabel.textContent = 'Season ' + currentSeason;
      if (batchDownloadBtn && batchDownloadLabel) {
        batchDownloadBtn.hidden = specs.length <= 1;
        batchDownloadLabel.textContent = 'Download S' + currentSeason + ' (' + specs.length + ')';
        if (batchDownloadSize) {
          batchDownloadSize.textContent = totalSeasonBytes > 0 ? '~' + Normalizer.formatBytes(totalSeasonBytes) : '';
        }
      }
    } else {
      seasonLabel.textContent = 'Feature Film';
      if (batchDownloadBtn) batchDownloadBtn.hidden = true;
    }

    renderSeasonMenu(item);

    specs.forEach(function (spec) {
      var epPct =
        epProgressMap['s' + spec.season + '-e' + spec.episodeIndex] !== undefined
          ? epProgressMap['s' + spec.season + '-e' + spec.episodeIndex]
          : watchRec && watchRec.episodeIndex === spec.episodeIndex
            ? watchRec.percent
            : 0;
      var opfsRec = OPFS.getEpisodeRecord(item, spec.epKey, spec);

      var row = document.createElement('div');
      row.className = 'episode-card';

      var playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'episode-play-zone';
      playBtn.innerHTML =
        '<div class="episode-thumb">' +
        '<img src="' +
        escapeHtml(toImgSrc(spec.thumb)) +
        '" alt="' +
        escapeHtml(spec.title) +
        '" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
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

      playBtn.addEventListener('click', function () {
        currentEpisodeIndex = spec.episodeIndex;
        activeDetailEpKey = spec.epKey;
        hasExplicitEpSelection = true;
        openPlayPage(item, {
          season: spec.season,
          episodeIndex: spec.episodeIndex,
          episodeNumber: spec.episodeNumber,
          epKey: spec.epKey,
          startPercent: epPct >= 99 ? 0 : epPct,
          streamUrl: spec.streamUrl,
        });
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
      dlBtn.innerHTML = renderDownloadIconHtml(opfsRec);
      dlBtn.addEventListener('click', async function (e) {
        e.stopPropagation();
        if (opfsRec && opfsRec.status === 'completed' && opfsRec.mode !== 'opfs-package') {
          currentEpisodeIndex = spec.episodeIndex;
          activeDetailEpKey = spec.epKey;
          hasExplicitEpSelection = true;
          openPlayPage(item, {
            season: spec.season,
            episodeIndex: spec.episodeIndex,
            episodeNumber: spec.episodeNumber,
            epKey: spec.epKey,
            startPercent: epPct >= 99 ? 0 : epPct,
            streamUrl: spec.streamUrl,
          });
          return;
        }
        if (navigator.onLine === false && (!spec.streamUrl || /^https?:\/\//i.test(spec.streamUrl))) {
          showToast('Offline • Connect to internet to download');
          return;
        }
        var targetSpec = spec;
        if (!targetSpec.streamUrl && item.url && navigator.onLine !== false) {
          showToast('Fetching episode stream…');
          try {
            var detNow = await Api.fetchItemDetails(item, currentSeason);
            if (detNow && Array.isArray(detNow.downloads) && detNow.downloads.length > 0) {
              item._seasonDownloads = item._seasonDownloads || {};
              item._seasonDownloads[currentSeason] = detNow.downloads;
              item._cachedDownloads = detNow.downloads;
              var freshSpecs = buildEpisodeSpecsForItem(item, detNow.downloads);
              targetSpec = freshSpecs.find(function (fs2) { return fs2.epKey === spec.epKey; }) || freshSpecs[spec.episodeIndex] || spec;
              renderDetailEpisodes(item, detNow.downloads);
            }
          } catch (_) {}
        }
        var resRec = OPFS.queueEpisode(item, targetSpec);
        if (!resRec) {
          showToast('No direct downloadable video stream available');
          return;
        }
        if (resRec.status === 'paused') {
          showToast('Download paused • Resumable anytime');
        } else {
          showToast('Downloading ' + targetSpec.shortCode);
        }
        updateDetailDownloadButton();
      });

      var sizeEl = document.createElement('span');
      sizeEl.className = 'ep-dl-size';
      sizeEl.textContent = spec.sizeLabel;

      dlCol.appendChild(dlBtn);
      dlCol.appendChild(sizeEl);

      row.appendChild(playBtn);
      row.appendChild(dlCol);
      episodesList.appendChild(row);

      if (spec.streamUrl && Api.probeDownloadSize && (!spec.sizeBytes || !spec.sizeLabel) && navigator.onLine !== false) {
        Api.probeDownloadSize(spec.streamUrl).then(function (realBytes) {
          if (realBytes > 0 && sizeEl.isConnected) {
            spec.sizeBytes = realBytes;
            spec.sizeLabel = Normalizer.formatBytes(realBytes);
            sizeEl.textContent = spec.sizeLabel;
            if (spec.episodeIndex === currentEpisodeIndex && detailDownloadSize) {
              detailDownloadSize.textContent = spec.sizeLabel;
            }
          }
        });
      }
    });

    updateDetailDownloadButton();
    updateDetailProgressUI();
  }

  async function openDetail(item, opts) {
    if (!item) return;
    var o = opts || {};
    var settleStart = Date.now();
    if (Loader && detailStage) Loader.show(detailStage, 'detailSettleLoader');

    try {
      await OPFS.ready();
      var opfsMatched = OPFS.findShow ? OPFS.findShow(item) : null;
      if (opfsMatched) {
        if (!item.synopsis && opfsMatched.synopsis) item.synopsis = opfsMatched.synopsis;
        if (!item.url && opfsMatched.url) item.url = opfsMatched.url;
        if (!item.genres && opfsMatched.genres) item.genres = opfsMatched.genres;
        if (!item.rating && opfsMatched.rating) item.rating = opfsMatched.rating;
        if (!item.match && opfsMatched.match) item.match = opfsMatched.match;
        if (!item.seasonsLabel && opfsMatched.seasonsLabel) item.seasonsLabel = opfsMatched.seasonsLabel;
        if ((!item.availableSeasons || item.availableSeasons.length === 0) && opfsMatched.availableSeasons) {
          item.availableSeasons = opfsMatched.availableSeasons;
        }
        if (!item.seasonUrls && opfsMatched.seasonUrls) {
          item.seasonUrls = opfsMatched.seasonUrls;
        }
        if (opfsMatched._seasonDownloads) {
          item._seasonDownloads = Object.assign({}, opfsMatched._seasonDownloads, item._seasonDownloads || {});
        }
      }
      Storage.cacheTitleSnapshot(item);
      Api.itemRegistry.set(item.id, item);
      activeDetailItem = item;
      watchMap = Storage.loadWatchMap(profileKey);
      var savedRec = watchMap[item.id];
      var seasonsAvail = getAvailableSeasonsList(item);
      var opfsAllEps = OPFS.getShowEpisodes ? OPFS.getShowEpisodes(item) : [];
      var completedOpfsEp =
        opfsAllEps.find(function (e) {
          return (
            e &&
            e.status === 'completed' &&
            e.mode !== 'opfs-package' &&
            (e.bytesWritten > 0 || e.totalBytes > 0 || e.mode === 'idb-video' || e.opfsRelPath || e.nativeUri || e.nativePath || e.nativeStreamUrl)
          );
        }) ||
        opfsAllEps[0] ||
        null;
      var preferredOpfsSeason =
        completedOpfsEp && !completedOpfsEp.isMovie ? completedOpfsEp.season || 1 : null;
      var isExplicit = Boolean(o.epKey || o.hasExplicitEp);

      currentSeason =
        o.season ||
        (navigator.onLine === false && !isExplicit && preferredOpfsSeason
          ? preferredOpfsSeason
          : (savedRec && savedRec.season) ||
            (seasonsAvail.length > 0 ? seasonsAvail[0] : item.seasonNumber || 1));
      currentEpisodeIndex =
        o.episodeIndex !== undefined
          ? o.episodeIndex
          : navigator.onLine === false && !isExplicit && completedOpfsEp
            ? completedOpfsEp.episodeIndex !== undefined
              ? completedOpfsEp.episodeIndex
              : Math.max(0, (completedOpfsEp.episodeNumber || 1) - 1)
            : savedRec && savedRec.episodeIndex !== undefined
              ? savedRec.episodeIndex
              : 0;
      activeDetailEpKey =
        o.epKey ||
        (navigator.onLine === false && !isExplicit && completedOpfsEp ? completedOpfsEp.epKey : '');
      hasExplicitEpSelection = isExplicit;

      if (
        o.restorePct !== null &&
        o.restorePct !== undefined &&
        o.restorePct > 0 &&
        (!savedRec || o.restorePct > savedRec.percent)
      ) {
        var res = Storage.recordWatchProgress(profileKey, item, {
          percent: o.restorePct,
          season: currentSeason,
          episodeIndex: currentEpisodeIndex,
        });
        if (res) watchMap = res.watchMap;
        renderContinueWatching();
      }

      if (detailHeroImg) {
        detailHeroImg.src = toImgSrc(item.bg || item.poster);
        detailHeroImg.alt = (item.cleanTitle || 'Title') + ' artwork';
      }
      if (detailKickerLabel) {
        detailKickerLabel.textContent = item.kicker || (item.mediaType === 'series' ? 'SERIES' : 'FILM');
      }
      if (detailTitle) {
        detailTitle.textContent = (item.displayTitle || item.cleanTitle || '').toUpperCase();
      }
      if (detailGenres) {
        var genres =
          (item.genres && item.genres.length > 0 ? item.genres : null) ||
          [
            item.mediaType === 'series' ? 'TV Series' : 'Movie',
            item.seasonsLabel || item.seasonInfo || (item.category ? item.category.charAt(0).toUpperCase() + item.category.slice(1) : ''),
            item.year ? String(item.year) : '',
          ].filter(Boolean);
        detailGenres.innerHTML = genres
          .map(function (g) {
            return '<span>' + escapeHtml(g) + '</span>';
          })
          .join('<span class="genre-dot" aria-hidden="true"></span>');
      }

      var existingSeasonDownloads = getCachedSeasonDownloads(item, currentSeason);
      var needsOnlineDetails = Boolean(item.url && !item.seasons && navigator.onLine !== false);

      if (detailSynopsis && detailSynopsisSkeleton) {
        if (item.synopsis) {
          detailSynopsis.textContent = item.synopsis;
          detailSynopsis.hidden = false;
          detailSynopsisSkeleton.hidden = true;
        } else if (needsOnlineDetails) {
          detailSynopsis.textContent = '';
          detailSynopsis.hidden = true;
          detailSynopsisSkeleton.hidden = false;
        } else {
          detailSynopsisSkeleton.hidden = true;
          detailSynopsis.hidden = false;
          detailSynopsis.textContent =
            opfsAllEps.length > 0
              ? item.cleanTitle + (item.year ? ' (' + item.year + ')' : '') + ' — Downloaded episodes ready for offline OPFS playback.'
              : 'Synopsis unavailable offline.';
        }
      }
      if (detailMatch) detailMatch.textContent = item.match || '';
      if (detailYear) detailYear.textContent = item.year ? String(item.year) : '';
      if (detailSeasons) {
        detailSeasons.textContent =
          item.seasonsLabel || item.seasonInfo || (item.mediaType === 'series' ? 'Season ' + currentSeason : 'Feature');
      }
      if (detailRating) detailRating.textContent = item.rating || '';
      if (seasonMenu) seasonMenu.hidden = true;
      if (seasonToggleBtn) {
        seasonToggleBtn.classList.remove('is-open');
        seasonToggleBtn.setAttribute('aria-expanded', 'false');
      }

      updateSaveUI();
      if (existingSeasonDownloads.length > 0 || opfsAllEps.length > 0 || !needsOnlineDetails) {
        renderDetailEpisodes(item, existingSeasonDownloads);
      } else {
        renderEpisodeSkeletons(episodesList, 3);
        updateDetailDownloadButton();
        updateDetailProgressUI();
      }

      if (detailScroll) detailScroll.scrollTop = 0;
      if (detailTopbar) detailTopbar.classList.remove('is-scrolled');

      isDetailOpen = true;
      if (phoneStage) phoneStage.classList.add('is-detail');
      if (detailStage) detailStage.setAttribute('aria-hidden', 'false');
      UrlState.syncThemeColorMeta(item.themeColor || '#060606');
      if (!o.skipUrlPush) syncUrlState(true);

      if (needsOnlineDetails) {
        var det = null;
        try {
          det = await Api.fetchItemDetails(item, currentSeason, function () {
            if (activeDetailItem && activeDetailItem.id === item.id) {
              renderSeasonMenu(item);
              if (detailSeasons && item.seasonsLabel) {
                detailSeasons.textContent = item.seasonsLabel;
              }
            }
          });
        } catch (_) {}
        if (activeDetailItem && activeDetailItem.id === item.id) {
          if (detailSynopsisSkeleton) detailSynopsisSkeleton.hidden = true;
          if (detailSynopsis) detailSynopsis.hidden = false;

          if (det) {
            if (det.synopsis && detailSynopsis) {
              detailSynopsis.textContent = det.synopsis;
            } else if (detailSynopsis && !item.synopsis) {
              detailSynopsis.textContent =
                item.cleanTitle + (item.year ? ' (' + item.year + ')' : '') + ' — Synopsis not provided by source.';
            }
            if (det.poster && detailHeroImg && (!item.poster || item.poster.indexOf('image.tmdb.org') === -1)) {
              item.poster = det.poster;
              detailHeroImg.src = toImgSrc(item.bg || det.poster);
            }
            if (detailSeasons && item.seasonsLabel) {
              detailSeasons.textContent = item.seasonsLabel;
            }
            item._seasonDownloads = item._seasonDownloads || {};
            item._seasonDownloads[currentSeason] = det.downloads || [];
            item._cachedDownloads = det.downloads || [];
            item.synopsis = det.synopsis || item.synopsis;
            Storage.cacheTitleSnapshot(item);
            if (OPFS.updateShowMetadata) OPFS.updateShowMetadata(item);
            renderDetailEpisodes(item, item._cachedDownloads);
          } else {
            if (detailSynopsis && !item.synopsis) {
              detailSynopsis.textContent =
                opfsAllEps.length > 0
                  ? item.cleanTitle + (item.year ? ' (' + item.year + ')' : '') + ' — Available offline via OPFS.'
                  : 'Synopsis and episode list unavailable right now.';
            }
            if (existingSeasonDownloads.length === 0 && opfsAllEps.length === 0) {
              renderDetailEpisodes(item, []);
            }
          }
        }
      }

      var elapsed = Date.now() - settleStart;
      if (elapsed < 160) {
        await new Promise(function (resolve) {
          window.setTimeout(resolve, 160 - elapsed);
        });
      }
    } finally {
      if (Loader && detailStage) Loader.hide(detailStage, 'detailSettleLoader');
    }
  }

  function closeDetail(skipUrlPush) {
    isDetailOpen = false;
    if (Loader && detailStage) Loader.hide(detailStage, 'detailSettleLoader', true);
    if (phoneStage) phoneStage.classList.remove('is-detail');
    if (detailStage) detailStage.setAttribute('aria-hidden', 'true');
    UrlState.syncThemeColorMeta('#060606');
    updateSaveUI();
    if (!skipUrlPush) syncUrlState(true);
  }

  /* ========================================================================
     9. FULL-SCREEN NETFLIX SEARCH GRID PAGE (NO AUTO-INPUT FOCUS)
     ======================================================================== */
  var searchDebounce = null;
  var searchCatalogPool = [];

  function getMergedBrowsePool() {
    var seen = new Map();
    heroCarouselItems.forEach(function (it) {
      if (it && it.id) seen.set(it.id, it);
    });
    Api.itemRegistry.forEach(function (it, id) {
      seen.set(id, it);
    });
    if (OPFS.getAllShows) {
      OPFS.getAllShows().forEach(function (show) {
        var mapped = itemFromOpfsShow(show);
        if (mapped && !seen.has(mapped.id)) seen.set(mapped.id, mapped);
      });
    }
    return Normalizer.deduplicateItems(Array.from(seen.values()));
  }

  function renderSearchGrid(items, headingText) {
    if (!searchGrid) return;
    if (searchGridHeading) searchGridHeading.textContent = headingText;
    if (searchGridCount) searchGridCount.textContent = items.length + ' titles';

    searchGrid.innerHTML = '';
    if (items.length === 0) {
      searchGrid.innerHTML =
        '<div class="sheet-empty" style="grid-column: 1 / -1;">No matching movies or series found</div>';
      return;
    }

    items.slice(0, 60).forEach(function (item) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'grid-poster-card';
      var safeTitle = escapeHtml(item.cleanTitle);
      var seasonsCount =
        item.availableSeasons && item.availableSeasons.length > 1
          ? item.availableSeasons.length + ' Seasons'
          : item.mediaType === 'series'
            ? item.seasonsLabel || 'Series'
            : 'Movie';
      var cardMeta = [item.year, seasonsCount].filter(Boolean).join(' • ');
      card.innerHTML =
        '<div class="grid-poster-frame">' +
        '<img src="' +
        escapeHtml(toImgSrc(item.poster)) +
        '" alt="' +
        safeTitle +
        '" loading="lazy" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
        '</div>' +
        '<div class="grid-poster-title">' +
        safeTitle +
        '</div>' +
        '<div class="grid-poster-meta">' +
        escapeHtml(cardMeta) +
        '</div>';
      card.addEventListener('click', function () {
        openDetail(item);
      });
      searchGrid.appendChild(card);
    });
  }

  async function refreshSearchView() {
    var q = searchInput ? searchInput.value.trim() : '';
    if (searchClearBtn) searchClearBtn.hidden = !q;

    if (q) {
      if (searchGridHeading) searchGridHeading.textContent = 'Searching "' + q + '"...';
      if (searchGridCount) searchGridCount.textContent = '';
      renderSearchSkeletonGrid(6);
      try {
        var results = await Api.searchCatalog(q);
        searchCatalogPool = results;
        renderSearchGrid(results, 'Top Results');
      } catch (_) {
        renderSearchGrid([], 'Search Offline');
      }
      return;
    }

    // Filter chip browsing without needing keyboard input
    var chip = activeSearchFilterChip || 'all';
    var pool = getMergedBrowsePool();
    var filtered = pool;
    var heading = 'Recommended Movies & TV';

    if (chip === 'movie') {
      filtered = pool.filter(function (i) {
        return i.mediaType === 'movie';
      });
      heading = 'Movies Catalog';
    } else if (chip === 'series') {
      filtered = pool.filter(function (i) {
        return i.mediaType === 'series';
      });
      heading = 'TV Series Catalog';
    } else if (chip === '2026') {
      filtered = pool.filter(function (i) {
        return i.year === 2026;
      });
      heading = '2026 Releases';
    } else if (chip === 'christmas') {
      if (searchGridHeading) searchGridHeading.textContent = 'Loading Christmas 2026...';
      if (searchGridCount) searchGridCount.textContent = '';
      renderSearchSkeletonGrid(6);
      try {
        filtered = await Api.fetchChristmas2026();
      } catch (_) {
        filtered = pool.filter(function (i) { return /christmas|santa|holiday|grinch|klaus/i.test(i.cleanTitle || ''); });
      }
      heading = 'Christmas 2026 & Animations';
    } else if (chip === 'horror' || chip === 'action' || chip === 'korean' || chip === 'animation') {
      if (searchGridHeading) searchGridHeading.textContent = 'Loading ' + chip + '...';
      if (searchGridCount) searchGridCount.textContent = '';
      renderSearchSkeletonGrid(6);
      try {
        var catFeed = await Api.fetchFeed(chip);
        filtered = catFeed;
      } catch (_) {
        filtered = pool.filter(function (i) {
          return i.category === chip;
        });
      }
      heading = chip.charAt(0).toUpperCase() + chip.slice(1) + ' Picks';
    }

    renderSearchGrid(filtered, heading);
  }

  /* ========================================================================
     10. NETFLIX-STYLE OPFS DOWNLOADS VIEW (BATCHED SERIES + EXPAND/WATCH/DELETE)
     ======================================================================== */
  var activeDlDetailShowId = null;

  function buildDlEpisodeCard(show, ep, isCompact) {
    var card = document.createElement('div');
    card.className = 'dl-ep-card';
    var showObj = lookupTitle(show.showId, show.url) || itemFromOpfsShow(show);
    var posterSrc = toImgSrc(ep.thumb || show.poster || './public/assets/images/loona-icon-christmas.jpg');
    var epLabelText = ep.isMovie ? 'Feature Film' : ('Episode ' + (ep.episodeNumber || 1));
    var epTitleClean = ep.title && !/^episode\s+\d+$/i.test(String(ep.title).trim())
      ? ep.title
      : epLabelText;
    var epStatusText = ep.status === 'completed'
      ? (ep.quality || '1080p HD') + ' · Ready Offline'
      : ep.status === 'downloading'
        ? 'Downloading · ' + Math.round(ep.percent) + '%' + (ep.speedMBps > 0 ? ' · ' + ep.speedMBps.toFixed(1) + ' MB/s' : '')
        : ep.status === 'waiting'
          ? 'Waiting network · ' + Math.round(ep.percent) + '%'
          : ep.status === 'paused'
            ? 'Paused · ' + Math.round(ep.percent) + '%'
            : 'Queued';
    var sizeText = formatBytes(ep.bytesWritten || ep.totalBytes || 0);
    card.innerHTML =
      '<button type="button" class="dl-ep-thumb-btn" aria-label="Watch ' + escapeHtml(epLabelText) + '">' +
        '<img src="' + escapeHtml(posterSrc) + '" alt="' + escapeHtml(epTitleClean) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
        '<span class="dl-ep-thumb-pill">' + escapeHtml(epLabelText) + '</span>' +
        (ep.status !== 'completed'
          ? '<span class="dl-ep-thumb-bar"><i style="width:' + clampPercent(ep.percent) + '%"></i></span>'
          : '') +
      '</button>' +
      '<div class="dl-ep-body">' +
        '<div class="dl-ep-badge-row">' +
          '<span class="dl-ep-label-tag">' + escapeHtml(epLabelText) + '</span>' +
          '<span class="dl-ep-size-tag">' + escapeHtml(sizeText) + '</span>' +
        '</div>' +
        '<div class="dl-ep-card-title">' + escapeHtml(epTitleClean) + '</div>' +
        '<div class="dl-ep-card-status">' + escapeHtml(epStatusText) + '</div>' +
        (!isCompact
          ? '<div class="dl-ep-card-actions">' +
              (ep.status === 'downloading'
                ? '<button type="button" class="dl-ep-pill-btn dl-ep-pause">Pause</button>'
                : ep.status === 'paused'
                  ? '<button type="button" class="dl-ep-pill-btn dl-ep-resume">Resume</button>'
                  : '<button type="button" class="dl-ep-pill-btn dl-ep-watch"><svg viewBox="0 0 24 24" fill="currentColor"><polygon points="7 5 19 12 7 19 7 5"/></svg><span>Play</span></button>') +
              '<button type="button" class="dl-icon-btn dl-ep-del" aria-label="Delete episode"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>' +
            '</div>'
          : '') +
      '</div>';

    var goPlay = function () {
      openPlayPage(showObj, {
        season: ep.season,
        episodeIndex: ep.episodeIndex,
        episodeNumber: ep.episodeNumber,
        epKey: ep.epKey,
        streamUrl: ep.streamUrl,
      });
    };
    var thumbBtn = card.querySelector('.dl-ep-thumb-btn');
    if (thumbBtn) thumbBtn.addEventListener('click', goPlay);
    var thumbImg = thumbBtn && thumbBtn.querySelector('img');
    if (thumbImg && StreamFlix.FrameThumb) {
      StreamFlix.FrameThumb.resolve({
        key: show.showId + '::' + ep.epKey,
        streamUrl: ep.streamUrl || '',
        fallbackPoster: posterSrc,
        imgEl: thumbImg,
        loaderHostEl: thumbBtn,
        delayMs: 140,
      });
    } else if (thumbBtn && thumbImg && Loader && Loader.attachImgLoader) {
      Loader.attachImgLoader(thumbBtn, thumbImg);
    }

    var wBtn = card.querySelector('.dl-ep-watch');
    if (wBtn) wBtn.addEventListener('click', goPlay);
    var pBtn = card.querySelector('.dl-ep-pause');
    if (pBtn) pBtn.addEventListener('click', function () { OPFS.pauseTask(show.showId, ep.epKey); });
    var rBtn = card.querySelector('.dl-ep-resume');
    if (rBtn) rBtn.addEventListener('click', function () { OPFS.resumeTask(show.showId, ep.epKey); });
    var dBtn = card.querySelector('.dl-ep-del');
    if (dBtn) dBtn.addEventListener('click', function () {
      OPFS.deleteEpisode(show.showId, ep.epKey);
      showToast('Removed ' + epLabelText);
    });
    return card;
  }

  function renderDlShowDetail(show) {
    var detailView = document.getElementById('dlShowDetailView');
    var listHead = document.getElementById('downloadsListHead');
    var shareRow = document.getElementById('dlShareStatusRow');
    var sharedSection = document.getElementById('dlSharedWifiSection');
    if (!detailView || !downloadsList) return;
    if (!show) {
      activeDlDetailShowId = '';
      detailView.hidden = true;
      downloadsList.hidden = false;
      if (listHead) listHead.hidden = false;
      if (shareRow) shareRow.hidden = false;
      if (sharedSection) sharedSection.hidden = false;
      return;
    }
    var eps = Object.values(show.episodes || {}).sort(function (a, b) {
      if (a.season !== b.season) return a.season - b.season;
      return a.episodeNumber - b.episodeNumber;
    });
    downloadsList.hidden = true;
    if (listHead) listHead.hidden = true;
    if (shareRow) shareRow.hidden = true;
    if (sharedSection) sharedSection.hidden = true;
    detailView.hidden = false;

    var backBtn = document.getElementById('dlDetailBackBtn');
    var delAllBtn = document.getElementById('dlDetailDelAllBtn');
    var posterImg = document.getElementById('dlDetailPosterImg');
    var titleEl = document.getElementById('dlDetailTitle');
    var statsEl = document.getElementById('dlDetailStats');
    var epsListEl = document.getElementById('dlDetailEpisodesList');
    if (backBtn) backBtn.onclick = function () {
      renderDlShowDetail(null);
      renderDownloadsPage();
    };
    if (posterImg) posterImg.src = toImgSrc(show.poster);
    if (titleEl) titleEl.textContent = show.title;
    var totalBytes = eps.reduce(function (a, e) { return a + (e.bytesWritten || 0); }, 0);
    if (statsEl) statsEl.textContent = eps.length + (eps.length === 1 ? ' Episode' : ' Episodes') + ' • ' + formatBytes(totalBytes) + ' offline';
    if (delAllBtn) {
      delAllBtn.onclick = function () {
        OPFS.deleteShow(show.showId);
        showToast('Deleted ' + show.title);
        renderDlShowDetail(null);
        renderDownloadsPage();
      };
    }
    if (!epsListEl) return;
    epsListEl.className = 'dl-ep-carousel';
    epsListEl.innerHTML = '';
    eps.forEach(function (ep) {
      epsListEl.appendChild(buildDlEpisodeCard(show, ep, false));
    });
  }
  function renderDownloadsPage() {
    if (!downloadsList || !downloadsStorageLabel) return;
    var totalBytes = OPFS.getTotalStorageBytes();
    downloadsStorageLabel.textContent = formatBytes(totalBytes) + ' offline';

    var shows = (OPFS.getAllShows ? OPFS.getAllShows() : []).filter(function (s) {
      return s && s.episodes && Object.keys(s.episodes).length > 0;
    });

    // If user is currently inside the dedicated downloaded series view, refresh it in place
    if (activeDlDetailShowId) {
      var openShow = shows.find(function (s) { return s.showId === activeDlDetailShowId; });
      if (openShow) {
        renderDlShowDetail(openShow);
        if (typeof renderLibraryExtras === 'function') renderLibraryExtras();
        return;
      }
      renderDlShowDetail(null);
    } else {
      var dv = document.getElementById('dlShowDetailView');
      if (dv) dv.hidden = true;
      downloadsList.hidden = false;
    }

    downloadsList.innerHTML = '';

    if (shows.length === 0) {
      downloadsList.innerHTML =
        '<div class="dl-empty-state">' +
        '<div class="dl-empty-title">No offline downloads yet</div>' +
        '<div class="dl-empty-sub">Tap Download on any movie or episode to watch offline and share over Wi-Fi with zero data.</div>' +
        '</div>';
    } else {
      shows.forEach(function (show) {
        var eps = Object.values(show.episodes || {}).sort(function (a, b) {
          if (a.season !== b.season) return a.season - b.season;
          return a.episodeNumber - b.episodeNumber;
        });
        if (eps.length === 0) return;

        var isSeriesBatch = show.mediaType === 'series' || eps.length > 1;
        var completedCount = eps.filter(function (e) { return e.status === 'completed'; }).length;
        var activeEp = eps.find(function (e) { return e.status === 'downloading'; });
        var waitingEp = eps.find(function (e) { return e.status === 'waiting'; });
        var pausedEp = eps.find(function (e) { return e.status === 'paused'; });
        var totalShowBytes = eps.reduce(function (acc, e) { return acc + (e.bytesWritten || 0); }, 0);
        var avgPct = eps.reduce(function (acc, e) { return acc + (e.percent || 0); }, 0) / eps.length;

        var groupEl = document.createElement('div');
        groupEl.className = 'dl-show-group';
        var rowEl = document.createElement('div');
        rowEl.className = 'dl-show-row';

        var metaLine = isSeriesBatch
          ? eps.length + (eps.length === 1 ? ' Episode' : ' Episodes') + ' • ' + formatBytes(totalShowBytes) +
            (activeEp ? ' • Downloading ' + Math.round(activeEp.percent) + '%'
              : waitingEp ? ' • Waiting network ' + Math.round(waitingEp.percent) + '%'
                : pausedEp ? ' • Paused (' + completedCount + '/' + eps.length + ')'
                  : completedCount === eps.length ? ' • Offline Ready' : '')
          : (activeEp ? 'Downloading • ' + Math.round(activeEp.percent) + '%'
              : waitingEp ? 'Waiting network • ' + Math.round(waitingEp.percent) + '% saved'
                : pausedEp ? 'Paused • ' + Math.round(pausedEp.percent) + '% • Tap resume'
                  : 'Ready Offline • ' + formatBytes(totalShowBytes));

        rowEl.innerHTML =
          '<button type="button" class="dl-poster-stack' + (isSeriesBatch ? ' is-series' : '') + '" aria-label="Open ' + escapeHtml(show.title) + '">' +
          '<div class="dl-poster-thumb"><img src="' + escapeHtml(toImgSrc(show.poster)) + '" alt="' + escapeHtml(show.title) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" /></div>' +
          '</button>' +
          '<button type="button" class="dl-show-info">' +
          '<div class="dl-show-title">' + escapeHtml(show.title) + '</div>' +
          '<div class="dl-show-meta">' + escapeHtml(metaLine) + '</div>' +
          (avgPct < 100 ? '<div class="dl-bar-track"><div class="dl-bar-fill" style="width:' + clampPercent(avgPct) + '%"></div></div>' : '') +
          '</button>' +
          '<div class="dl-row-actions">' +
          (!isSeriesBatch
            ? '<button type="button" class="dl-icon-btn dl-play-movie-btn" aria-label="Watch offline"><svg viewBox="0 0 24 24" fill="currentColor"><polygon points="7 5 19 12 7 19 7 5"/></svg></button>' +
              (activeEp ? '<button type="button" class="dl-icon-btn dl-pause-btn" aria-label="Pause download"><svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/></svg></button>'
                : pausedEp ? '<button type="button" class="dl-icon-btn dl-resume-btn" aria-label="Resume download"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg></button>' : '') +
              '<button type="button" class="dl-icon-btn dl-del-show-btn" aria-label="Delete download"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>'
            : '<button type="button" class="dl-icon-btn dl-open-detail-btn" aria-label="Open episodes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M9 6l6 6-6 6"/></svg></button>') +
          '</div>';

        var openSeriesOrMovie = function () {
          if (isSeriesBatch) {
            activeDlDetailShowId = show.showId;
            renderDlShowDetail(show);
          } else {
            var firstEp = eps[0];
            var showObj = lookupTitle(show.showId, show.url) || itemFromOpfsShow(show);
            openPlayPage(showObj, {
              season: firstEp.season,
              episodeIndex: firstEp.episodeIndex,
              episodeNumber: firstEp.episodeNumber,
              epKey: firstEp.epKey,
              streamUrl: firstEp.streamUrl,
            });
          }
        };

        var posterBtn = rowEl.querySelector('.dl-poster-stack');
        if (posterBtn) posterBtn.addEventListener('click', openSeriesOrMovie);
        var infoBtn = rowEl.querySelector('.dl-show-info');
        if (infoBtn) infoBtn.addEventListener('click', openSeriesOrMovie);
        var openDetBtn = rowEl.querySelector('.dl-open-detail-btn');
        if (openDetBtn) openDetBtn.addEventListener('click', openSeriesOrMovie);

        var playMovieBtn = rowEl.querySelector('.dl-play-movie-btn');
        if (playMovieBtn) playMovieBtn.addEventListener('click', openSeriesOrMovie);
        var pauseBtn = rowEl.querySelector('.dl-pause-btn');
        if (pauseBtn && activeEp) pauseBtn.addEventListener('click', function () { OPFS.pauseTask(show.showId, activeEp.epKey); });
        var resumeBtn = rowEl.querySelector('.dl-resume-btn');
        if (resumeBtn && pausedEp) resumeBtn.addEventListener('click', function () { OPFS.resumeTask(show.showId, pausedEp.epKey); });
        var delShowBtn = rowEl.querySelector('.dl-del-show-btn');
        if (delShowBtn) delShowBtn.addEventListener('click', function () {
          OPFS.deleteShow(show.showId);
          showToast('Deleted ' + show.title);
        });

        groupEl.appendChild(rowEl);
        if (isSeriesBatch && eps.length > 0) {
          var inlineCarousel = document.createElement('div');
          inlineCarousel.className = 'dl-ep-carousel is-compact';
          eps.forEach(function (ep) {
            inlineCarousel.appendChild(buildDlEpisodeCard(show, ep, true));
          });
          groupEl.appendChild(inlineCarousel);
        }
        downloadsList.appendChild(groupEl);
      });
    }

    if (typeof renderLibraryExtras === 'function') renderLibraryExtras();
    // Saved to My List grid underneath Downloads
    if (savedListBlock && savedGrid) {
      var savedItems = Array.from(savedSet).map(lookupTitle).filter(Boolean);
      if (savedItems.length === 0) {
        savedListBlock.hidden = true;
      } else {
        savedListBlock.hidden = false;
        savedGrid.innerHTML = '';
        savedItems.forEach(function (item) {
          var card = document.createElement('button');
          card.type = 'button';
          card.className = 'grid-poster-card';
          card.innerHTML =
            '<div class="grid-poster-frame">' +
            '<img src="' +
            escapeHtml(toImgSrc(item.poster)) +
            '" alt="' +
            escapeHtml(item.cleanTitle) +
            '" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
            '</div>' +
            '<div class="grid-poster-title">' +
            escapeHtml(item.cleanTitle) +
            '</div>';
          card.addEventListener('click', function () {
            openDetail(item);
          });
          savedGrid.appendChild(card);
        });
      }
    }
  }

  /* ========================================================================
     11. FULL-SCREEN TAB PAGE SWITCHER (HOME | SEARCH | DOWNLOADS)
     ======================================================================== */
  function setTabPage(mode, skipUrlSync, usePush) {
    activePageMode = mode === 'search' || mode === 'downloads' ? mode : null;

    if (phoneStage) {
      phoneStage.classList.toggle('is-tab-page', Boolean(activePageMode));
    }
    if (homeTopbar) {
      homeTopbar.setAttribute('aria-hidden', activePageMode ? 'true' : 'false');
    }

    if (searchPage) {
      var isSearch = activePageMode === 'search';
      searchPage.classList.toggle('is-active', isSearch);
      searchPage.setAttribute('aria-hidden', isSearch ? 'false' : 'true');
    }
    if (downloadsPage) {
      var isDl = activePageMode === 'downloads';
      downloadsPage.classList.toggle('is-active', isDl);
      downloadsPage.setAttribute('aria-hidden', isDl ? 'false' : 'true');
    }

    navItems.forEach(function (n) {
      var navTarget = n.getAttribute('data-nav');
      n.classList.toggle('is-active', (activePageMode || 'home') === navTarget);
    });

    if (activePageMode === 'search') {
      // NEVER auto-focus searchInput here so mobile keyboard stays dismissed & users browse mesh freely
      if (Loader && !isRestoringFromUrl) {
        Loader.settle(searchPage, refreshSearchView, 'searchSettleLoader', 160);
      } else {
        refreshSearchView();
      }
      UrlState.syncThemeColorMeta('#060606');
    } else if (activePageMode === 'downloads') {
      if (Loader && !isRestoringFromUrl) {
        Loader.settle(
          downloadsPage,
          function () {
            renderDownloadsPage();
          },
          'downloadsSettleLoader',
          150
        );
      } else {
        renderDownloadsPage();
      }
      UrlState.syncThemeColorMeta('#060606');
    } else {
      UrlState.syncThemeColorMeta(isDetailOpen && activeDetailItem ? activeDetailItem.themeColor || '#060606' : '#060606');
    }

    if (!skipUrlSync) syncUrlState(Boolean(usePush));
  }

  /* ========================================================================
     12. EVENT WIRING
     ======================================================================== */
  if (homeScroll && homeTopbar) {
    homeScroll.addEventListener(
      'scroll',
      function () {
        homeTopbar.classList.toggle('is-scrolled', homeScroll.scrollTop > 18);
      },
      {passive: true}
    );
  }

  if (detailScroll) {
    detailScroll.addEventListener(
      'scroll',
      function () {
        var st = detailScroll.scrollTop;
        if (detailTopbar) {
          detailTopbar.classList.toggle('is-scrolled', st > 18);
        }
      },
      {passive: true}
    );
  }

  [heroBackdrop, heroKickerTrigger, heroTitle, heroGenres].forEach(function (el) {
    if (!el) return;
    el.addEventListener('click', function () {
      if (homeHeroItem) openDetail(homeHeroItem);
    });
  });

  if (heroBackdrop) {
    heroBackdrop.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && homeHeroItem) {
        e.preventDefault();
        openDetail(homeHeroItem);
      }
    });
  }

  if (heroPlayBtn) {
    heroPlayBtn.addEventListener('click', function () {
      if (homeHeroItem) openPlayPage(homeHeroItem);
    });
  }

  if (detailPlayBtn) {
    detailPlayBtn.addEventListener('click', function () {
      var spec = getActiveEpisodeSpec();
      openPlayPage(activeDetailItem, {
        season: spec.season,
        episodeIndex: spec.episodeIndex,
        episodeNumber: spec.episodeNumber,
        epKey: spec.epKey,
        streamUrl: spec.streamUrl,
      });
    });
  }

  if (detailDownloadBtn) {
    detailDownloadBtn.addEventListener('click', async function () {
      if (!activeDetailItem) return;
      var spec = getActiveEpisodeSpec();
      var existing = OPFS.getEpisodeRecord(activeDetailItem, spec.epKey, spec);
      if (existing && existing.status === 'completed' && existing.mode !== 'opfs-package') {
        openPlayPage(activeDetailItem, {
          season: spec.season,
          episodeIndex: spec.episodeIndex,
          episodeNumber: spec.episodeNumber,
          epKey: spec.epKey,
          streamUrl: spec.streamUrl,
        });
        return;
      }
      if (navigator.onLine === false && (!spec.streamUrl || /^https?:\/\//i.test(spec.streamUrl))) {
        showToast('Offline • Connect to internet to download');
        return;
      }
      if (!spec.streamUrl && activeDetailItem.url && navigator.onLine !== false) {
        showToast('Fetching downloadable streams…');
        try {
          var det = await Api.fetchItemDetails(activeDetailItem, currentSeason);
          if (det && Array.isArray(det.downloads) && det.downloads.length > 0) {
            activeDetailItem._seasonDownloads = activeDetailItem._seasonDownloads || {};
            activeDetailItem._seasonDownloads[currentSeason] = det.downloads;
            activeDetailItem._cachedDownloads = det.downloads;
            renderDetailEpisodes(activeDetailItem, det.downloads);
            spec = getActiveEpisodeSpec();
          }
        } catch (_) {}
      }
      var rec = OPFS.queueEpisode(activeDetailItem, spec);
      if (!rec) {
        showToast('No direct downloadable video stream found');
        return;
      }
      if (rec.status === 'paused') {
        showToast('Paused • Resumable from ' + Math.round(rec.percent || 0) + '%');
      } else {
        showToast(
          activeDetailItem.mediaType === 'movie'
            ? 'Downloading movie to Loona storage'
            : 'Downloading ' + spec.shortCode
        );
      }
      updateDetailDownloadButton();
    });
  }

  if (batchDownloadBtn) {
    batchDownloadBtn.addEventListener('click', async function () {
      if (!activeDetailItem) return;
      var cached = getCachedSeasonDownloads(activeDetailItem, currentSeason);
      if ((!cached || cached.length === 0) && activeDetailItem.url && navigator.onLine !== false) {
        showToast('Loading season episodes…');
        try {
          var det = await Api.fetchItemDetails(activeDetailItem, currentSeason);
          if (det && Array.isArray(det.downloads)) {
            activeDetailItem._seasonDownloads = activeDetailItem._seasonDownloads || {};
            activeDetailItem._seasonDownloads[currentSeason] = det.downloads;
            cached = det.downloads;
            renderDetailEpisodes(activeDetailItem, det.downloads);
          }
        } catch (_) {}
      }
      var specs = buildEpisodeSpecsForItem(activeDetailItem, cached);
      var added = OPFS.queueBatch(activeDetailItem, specs);
      if (added > 0) {
        showToast('Queued ' + added + ' episodes for offline download');
      } else if (specs.every(function (sp) { return !sp.streamUrl; })) {
        showToast('No direct downloadable video streams available for this season');
      } else {
        showToast('All Season ' + currentSeason + ' episodes already queued or saved');
      }
    });
  }

  if (detailBackBtn) {
    detailBackBtn.addEventListener('click', function () {
      if (localHistoryDepth > 0) {
        localHistoryDepth--;
        window.history.back();
      } else {
        closeDetail(false);
      }
    });
  }

  function toggleSave(targetItem) {
    if (savedSet.has(targetItem.id)) {
      savedSet.delete(targetItem.id);
      showToast('Removed from Saved');
    } else {
      savedSet.add(targetItem.id);
      Storage.cacheTitleSnapshot(targetItem);
      showToast('Saved to My List');
    }
    Storage.persistSavedSet(profileKey, savedSet);
    updateSaveUI();
    if (activePageMode === 'downloads') renderDownloadsPage();
  }

  if (heroSaveBtn) {
    heroSaveBtn.addEventListener('click', function () {
      if (homeHeroItem) toggleSave(homeHeroItem);
    });
  }
  if (detailBookmarkBtn) {
    detailBookmarkBtn.addEventListener('click', function () {
      if (activeDetailItem) toggleSave(activeDetailItem);
    });
  }
  if (detailShareBtn) {
    detailShareBtn.addEventListener('click', function () {
      if (!activeDetailItem) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(window.location.href).catch(function () {});
      }
      showToast('Share link updated for ' + activeDetailItem.cleanTitle);
    });
  }

  catCards.forEach(function (card) {
    card.addEventListener('click', function () {
      catCards.forEach(function (c) {
        c.classList.remove('is-selected');
      });
      card.classList.add('is-selected');
      selectedApiCategory = card.getAttribute('data-api-cat') || 'latest';
      if (activeCategoryLabel) {
        activeCategoryLabel.textContent = card.getAttribute('data-cat-title') || selectedApiCategory;
      }
      updateFilteredCategoryRail();
      syncUrlState(false);
    });
  });

  if (homeYearFilter) {
    homeYearFilter.addEventListener('change', function () {
      updateFilteredCategoryRail();
      syncUrlState(false);
    });
  }
  if (homeTypeFilter) {
    homeTypeFilter.addEventListener('change', function () {
      updateFilteredCategoryRail();
      syncUrlState(false);
    });
  }

  tabBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      tabBtns.forEach(function (b) {
        b.classList.remove('is-active');
      });
      btn.classList.add('is-active');
      var cat = btn.getAttribute('data-category');
      activeTab = cat === 'movies' ? 'movies' : 'tv';
      if (activeTab === 'movies') {
        if (homeTypeFilter) homeTypeFilter.value = 'movie';
        selectedApiCategory = 'movies';
        if (activeCategoryLabel) activeCategoryLabel.textContent = 'Movies';
        updateFilteredCategoryRail();
        var movieSlideIdx = heroCarouselItems.findIndex(function (i) {
          return i.mediaType === 'movie';
        });
        if (movieSlideIdx >= 0) {
          applyHomeHero(heroCarouselItems[movieSlideIdx], movieSlideIdx, true);
        }
      } else {
        if (homeTypeFilter) homeTypeFilter.value = 'all';
        selectedApiCategory = 'latest';
        if (activeCategoryLabel) activeCategoryLabel.textContent = 'Latest';
        updateFilteredCategoryRail();
        if (heroCarouselItems[0]) {
          applyHomeHero(heroCarouselItems[0], 0, true);
        }
      }
      if (homeScroll) homeScroll.scrollTo({top: 0, behavior: 'smooth'});
      syncUrlState(false);
    });
  });

  if (seasonToggleBtn) {
    seasonToggleBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var seasons = getAvailableSeasonsList(activeDetailItem);
      if (seasons.length <= 1) {
        showToast(activeDetailItem.seasonsLabel || 'Season ' + currentSeason);
        return;
      }
      if (seasonMenu) {
        var willOpen = seasonMenu.hidden;
        seasonMenu.hidden = !willOpen;
        seasonToggleBtn.classList.toggle('is-open', willOpen);
        seasonToggleBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      }
    });
  }

  document.addEventListener('click', function (e) {
    if (seasonMenu && !seasonMenu.hidden && seasonDropdownWrap && !seasonDropdownWrap.contains(e.target)) {
      seasonMenu.hidden = true;
      if (seasonToggleBtn) {
        seasonToggleBtn.classList.remove('is-open');
        seasonToggleBtn.setAttribute('aria-expanded', 'false');
      }
    }
  });

  navItems.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = btn.getAttribute('data-nav');
      if (target === 'home') {
        if (isDetailOpen) closeDetail(true);
        setTabPage(null, false, true);
      } else if (target === 'search' || target === 'downloads') {
        if (isDetailOpen) closeDetail(true);
        setTabPage(target, false, true);
      }
    });
  });

  if (searchInput) {
    searchInput.addEventListener('input', function () {
      window.clearTimeout(searchDebounce);
      syncUrlState(false);
      searchDebounce = window.setTimeout(function () {
        refreshSearchView();
      }, 300);
    });
  }

  if (searchClearBtn) {
    searchClearBtn.addEventListener('click', function () {
      if (searchInput) searchInput.value = '';
      syncUrlState(false);
      refreshSearchView();
    });
  }

  searchCategoryChips.forEach(function (chipBtn) {
    chipBtn.addEventListener('click', function () {
      searchCategoryChips.forEach(function (c) {
        c.classList.remove('is-active');
      });
      chipBtn.classList.add('is-active');
      activeSearchFilterChip = chipBtn.getAttribute('data-search-cat') || 'all';
      if (searchInput && searchInput.value) searchInput.value = '';
      refreshSearchView();
      syncUrlState(false);
    });
  });

  /* ========================================================================
     13. URL STATE RECOVERY (RELOAD + BACK/FORWARD)
     ======================================================================== */
  function buildItemFromParsedUrl(st) {
    if (!st.title && !st.url) return null;
    var cached = lookupTitle(st.title, st.url);
    if (cached) return cached;
    var opfsShow = OPFS.findShow
      ? OPFS.findShow({ id: st.title, url: st.url, cleanTitle: st.name })
      : null;
    if (opfsShow) return itemFromOpfsShow(opfsShow, st.url);
    if (!st.title) return null;
    return {
      id: st.title,
      cleanTitle: st.name || st.title,
      year: st.myear,
      mediaType: st.mtype,
      kicker: st.mtype === 'series' ? 'SERIES' : 'FILM',
      url: st.url,
      poster: st.mposter,
    };
  }

  async function restoreStateFromUrl() {
    isRestoringFromUrl = true;
    var st = UrlState.parseBrowseState();
    var needsVisualSettle = Boolean(st.sheet || st.title || st.url || st.q);
    if (needsVisualSettle && Loader && phoneShell) {
      Loader.show(phoneShell, 'browseSettleLoader');
    }
    try {
      activeTab = st.tab;
      tabBtns.forEach(function (b) {
        b.classList.toggle('is-active', b.getAttribute('data-category') === activeTab);
      });

      selectedApiCategory = st.cat || (activeTab === 'movies' ? 'movies' : 'latest');
      var matchedCatTitle = selectedApiCategory === 'movies' ? 'Movies' : 'Latest';
      catCards.forEach(function (c) {
        var isSel = c.getAttribute('data-api-cat') === selectedApiCategory;
        c.classList.toggle('is-selected', isSel);
        if (isSel) matchedCatTitle = c.getAttribute('data-cat-title') || matchedCatTitle;
      });
      if (activeCategoryLabel) activeCategoryLabel.textContent = matchedCatTitle;

      if (homeYearFilter) homeYearFilter.value = st.year;
      if (homeTypeFilter) {
        homeTypeFilter.value = st.type !== 'all' ? st.type : activeTab === 'movies' ? 'movie' : 'all';
      }

      if (st.st && st.st !== 'all') {
        activeSearchFilterChip = st.st;
        searchCategoryChips.forEach(function (c) {
          c.classList.toggle('is-active', c.getAttribute('data-search-cat') === activeSearchFilterChip);
        });
      }
      if (searchInput && st.q) searchInput.value = st.q;

      var slideNum = st.slide || 0;
      if (slideNum >= 0 && slideNum < heroCarouselItems.length) {
        activeHeroSlide = slideNum;
        if (heroCarouselItems[activeHeroSlide]) {
          applyHomeHero(heroCarouselItems[activeHeroSlide], activeHeroSlide, false);
        }
      }

      if (!st.title && !st.url) {
        closeDetail(true);
      }

      if (st.sheet === 'search' || st.sheet === 'downloads') {
        setTabPage(st.sheet, true);
      } else {
        setTabPage(null, true);
      }

      if (st.title || st.url) {
        var targetItem = buildItemFromParsedUrl(st);
        if (targetItem) {
          await openDetail(targetItem, {
            season: st.hasSeasonParam ? st.season : undefined,
            episodeIndex: st.hasEpParam ? st.ep : undefined,
            hasExplicitEp: st.hasEpParam || Boolean(st.epKey),
            epKey: st.epKey,
            restorePct: st.pct,
            skipUrlPush: true,
          });
        }
      }

      if (needsVisualSettle) {
        await new Promise(function (resolve) {
          window.setTimeout(resolve, 140);
        });
      }
    } finally {
      isRestoringFromUrl = false;
      if (needsVisualSettle && Loader && phoneShell) {
        Loader.hide(phoneShell, 'browseSettleLoader');
      }
    }
  }

  window.addEventListener('popstate', function () {
    restoreStateFromUrl();
  });

  /* ========================================================================
     14. HYDRATE DYNAMIC HERO SPOTLIGHT, 7 CAROUSELS & OPFS AUTO-RESUME
     ======================================================================== */
  async function hydrateAllCarousels() {
    var offlineMsg = '<div class="sheet-empty" style="padding:3cqw 0;">Offline — Connect to load</div>';
    var renderRailSafe = function (fn, container, list, extra) {
      if (!container) return;
      if (Array.isArray(list) && list.length > 0) {
        fn(container, list, extra);
      } else if (navigator.onLine === false) {
        container.innerHTML = offlineMsg;
      } else {
        fn(container, [], extra);
      }
    };
    var applyHeroPool = function (spotlightList, fallbackList) {
      var heroPool = (Array.isArray(spotlightList) && spotlightList.length > 0)
        ? spotlightList
        : Normalizer.deduplicateItems(fallbackList || []);
      if (heroPool.length === 0 && OPFS.getAllShows) {
        heroPool = OPFS.getAllShows().map(function (s) { return itemFromOpfsShow(s); }).filter(Boolean);
      }
      if (heroPool.length > 0) {
        heroCarouselItems = heroPool.slice(0, 9);
        if (activeHeroSlide >= heroCarouselItems.length || activeHeroSlide < 0) activeHeroSlide = 0;
        renderHeroDots();
        applyHomeHero(heroCarouselItems[activeHeroSlide], activeHeroSlide, false);
      } else if (navigator.onLine === false) {
        heroCarouselItems = [];
        renderHeroDots();
        setHeroUnavailableState("Offline — Open Downloads for saved titles");
      }
    };

    // STAGE 0: 0ms instant paint from persistent localStorage cache (zero network wait!)
    var cSpot = Api.getCachedSpotlightSync ? Api.getCachedSpotlightSync() : [];
    var cXmas = Api.getCachedChristmasSync ? Api.getCachedChristmasSync() : [];
    var cLatest = Api.getCachedFeedSync ? Api.getCachedFeedSync("latest") : [];
    var cHorror = Api.getCachedFeedSync ? Api.getCachedFeedSync("horror") : [];
    var cTv = Api.getCachedFeedSync ? Api.getCachedFeedSync("tv-series") : [];
    var cMovies = Api.getCachedFeedSync ? Api.getCachedFeedSync("movies") : [];
    var cAction = Api.getCachedFeedSync ? Api.getCachedFeedSync("action") : [];
    var cAnim = Api.getCachedFeedSync ? Api.getCachedFeedSync("animation") : [];
    var cRom = Api.getCachedFeedSync ? Api.getCachedFeedSync("romance") : [];
    var cThr = Api.getCachedFeedSync ? Api.getCachedFeedSync("thriller") : [];
    var cCom = Api.getCachedFeedSync ? Api.getCachedFeedSync("comedy") : [];

    if (cSpot.length || cTv.length || cLatest.length) applyHeroPool(cSpot, cTv.concat(cLatest));
    if (cXmas.length) renderRailSafe(renderPosterRail, railChristmas2026, cXmas, "year");
    if (cTv.length) renderRailSafe(renderTop10Rail, railTop10, cTv);
    if (cHorror.length) renderRailSafe(renderPosterRail, railHorror, cHorror, "year");
    if (cMovies.length || cLatest.length) {
      var cRel = Normalizer.applyFilters(cMovies.concat(cLatest), "2026", "all");
      renderRailSafe(renderWideRail, railNewReleases, Normalizer.deduplicateItems(cRel.length ? cRel : cMovies.concat(cLatest)));
    }
    if (cAnim.length) renderRailSafe(renderFamilyRail, railAnimation, cAnim);
    if (cAction.length) renderRailSafe(renderPosterRail, railAction, cAction, "year");
    if (cRom.length) renderRailSafe(renderPosterRail, railRomance, cRom, "year");
    if (cThr.length) renderRailSafe(renderPosterRail, railThriller, cThr, "year");
    if (cCom.length) renderRailSafe(renderPosterRail, railComedy, cCom, "year");

    // STAGE 1: High-priority rows stream in independently (each paints immediately!)
    var pLatest = Api.fetchFeed("latest").then(function (list) {
      if (list && list.length) {
        if (!heroCarouselItems.length) applyHeroPool([], list);
        updateFilteredCategoryRail();
        var rel = Normalizer.applyFilters(cMovies.concat(list), "2026", "all");
        renderRailSafe(renderWideRail, railNewReleases, Normalizer.deduplicateItems(rel.length ? rel : list));
      }
      return list || [];
    }).catch(function () { return []; });

    var pXmas = Api.fetchChristmas2026().then(function (list) {
      renderRailSafe(renderPosterRail, railChristmas2026, list, "year");
      return list || [];
    }).catch(function () {
      if (railChristmas2026 && !cXmas.length) {
        railChristmas2026.innerHTML = '<div class="sheet-empty" style="padding:3cqw 0;">Tap to retry Christmas 2026</div>';
      }
      return [];
    });

    var pSpot = Api.fetchHeroSpotlightByQueries(HERO_SPOTLIGHT_QUERIES).then(function (list) {
      if (list && list.length) applyHeroPool(list, []);
      return list || [];
    }).catch(function () { return []; });

    await Promise.allSettled([pXmas, pLatest, pSpot]);

    // STAGE 2: Core genre rails in small staggered batches (never blocks scroll!)
    var batchA = [
      Api.fetchFeed("horror").then(function (l) { cHorror = l; renderRailSafe(renderPosterRail, railHorror, l, "year"); }).catch(function () {}),
      Api.fetchFeed("tv-series").then(function (l) { renderRailSafe(renderTop10Rail, railTop10, l); if (!heroCarouselItems.length) applyHeroPool([], l); }).catch(function () {}),
      Api.fetchFeed("movies").then(function (l) { cMovies = l; var rel = Normalizer.applyFilters(l.concat(cLatest), "2026", "all"); renderRailSafe(renderWideRail, railNewReleases, Normalizer.deduplicateItems(rel.length ? rel : l)); }).catch(function () {}),
    ];
    await Promise.allSettled(batchA);
    updateFilteredCategoryRail();
    if (activePageMode === "search") refreshSearchView();

    window.setTimeout(function () {
      Promise.allSettled([
        Api.fetchFeed("animation").then(function (l) { renderRailSafe(renderFamilyRail, railAnimation, l); }).catch(function () {}),
        Api.fetchFeed("action").then(function (l) { renderRailSafe(renderPosterRail, railAction, l, "year"); }).catch(function () {}),
        Api.fetchFeed("romance").then(function (l) { renderRailSafe(renderPosterRail, railRomance, l, "year"); }).catch(function () {}),
      ]);
    }, 180);

    window.setTimeout(function () {
      Promise.allSettled([
        Api.fetchFeed("thriller").then(function (l) { renderRailSafe(renderPosterRail, railThriller, l, "year"); }).catch(function () {}),
        Api.fetchFeed("comedy").then(function (l) { renderRailSafe(renderPosterRail, railComedy, l, "year"); }).catch(function () {}),
      ]);
      hydrateExpandedCategories();
    }, 520);
  }

  // Refresh Continue Watching whenever user navigates back from play.html
  window.addEventListener('pageshow', function () {
    renderContinueWatching();
    if (isDetailOpen && activeDetailItem) {
      renderDetailEpisodes(activeDetailItem, getCachedSeasonDownloads(activeDetailItem, currentSeason));
    }
    if (activePageMode === 'downloads') {
      renderDownloadsPage();
    }
  });

  /* ========================================================================
     15. EXPANDED API CATEGORIES, APPLE MUSIC LIBRARY UI & WI-FI WATCH PARTY
     ======================================================================== */
  var EXPANDED_CATEGORIES = [
    { slug: 'sci-fi', title: 'Sci-Fi & Future', wide: false },
    { slug: 'fantasy', title: 'Fantasy Worlds', wide: false },
    { slug: 'korean', title: 'Korean Hits', wide: false },
    { slug: 'drama', title: 'Acclaimed Drama', wide: false },
    { slug: 'family', title: 'Family Favorites', wide: false },
    { slug: 'anime', title: 'Anime Series & Films', wide: false },
    { slug: 'crime', title: 'Crime & Mystery', wide: false },
    { slug: 'adventure', title: 'Epic Adventure', wide: false },
    { slug: 'documentary', title: 'Documentaries', wide: true },
    { slug: '2026', title: 'More 2026 Releases', wide: true },
  ];

  async function hydrateExpandedCategories() {
    if (!dynamicCategoriesWrap) return;
    dynamicCategoriesWrap.innerHTML = "";
    for (var i = 0; i < EXPANDED_CATEGORIES.length; i += 2) {
      var chunk = EXPANDED_CATEGORIES.slice(i, i + 2);
      var settled = await Promise.allSettled(chunk.map(function (c) { return Api.fetchFeed(c.slug); }));
      chunk.forEach(function (cat, idx) {
        var res = settled[idx];
        var list = res && res.status === "fulfilled" && Array.isArray(res.value) ? res.value : [];
        if (list.length === 0) return;
        var sec = document.createElement("section");
        sec.className = "carousel-section";
        sec.setAttribute("aria-label", cat.title);
        sec.innerHTML =
          '<div class="carousel-header">' +
          '<h2 class="section-heading">' + escapeHtml(cat.title) + '</h2>' +
          '<span class="section-sub">' + list.length + ' titles</span>' +
          '</div>' +
          '<div class="rail-scroller"></div>';
        var scroller = sec.querySelector(".rail-scroller");
        if (cat.wide) renderWideRail(scroller, list);
        else renderPosterRail(scroller, list, "year");
        dynamicCategoriesWrap.appendChild(sec);
      });
      await new Promise(function (r) { window.setTimeout(r, 120); });
    }
  }

  function renderLibraryExtras() {
    var Storage = StreamFlix.Storage;
    var viewer = Storage.getViewerProfile ? Storage.getViewerProfile() : { name: 'You', avatar: './public/assets/images/avatar-bw.png' };
    var libAvatarImg = document.getElementById('libAvatarImg');
    var libViewerNameLabel = document.getElementById('libViewerNameLabel');
    var libValViewer = document.getElementById('libValViewer');
    var libValDownloads = document.getElementById('libValDownloads');
    var libValSaved = document.getElementById('libValSaved');
    var libValIcon = document.getElementById('libValIcon');
    var libArtGrid = document.getElementById('libArtGrid');

    if (homeAvatarImg) homeAvatarImg.src = viewer.avatar;
    if (libAvatarImg) libAvatarImg.src = viewer.avatar;
    if (libViewerNameLabel) libViewerNameLabel.textContent = viewer.name;
    if (libValViewer) libValViewer.textContent = viewer.name;

    var shows = OPFS.getAllShows ? OPFS.getAllShows() : [];
    var savedItems = Array.from(savedSet).map(function (id) { return lookupTitle(id); }).filter(Boolean);
    if (libValDownloads) libValDownloads.textContent = shows.length + (shows.length === 1 ? ' title' : ' titles');
    if (libValSaved) libValSaved.textContent = String(savedItems.length);

    var libValFolder = document.getElementById('libValFolder');
    var libFolderStatusSub = document.getElementById('libFolderStatusSub');
    if (OPFS.getFolderConfig) {
      var fCfg = OPFS.getFolderConfig();
      if (libValFolder) libValFolder.textContent = fCfg.mode === 'saf' ? 'Device Folder' : 'App OPFS';
      if (libFolderStatusSub) {
        libFolderStatusSub.textContent = fCfg.mode === 'saf'
          ? 'Active: ' + (fCfg.label || 'Device Loona Folder') + ' · User-placed videos have meta tags stripped automatically.'
          : 'Active: Internal App OPFS (/Loona) · Survives restarts and streams locally over HTTP 206.';
      }
    }

    var pref = StreamFlix.MachConfig ? StreamFlix.MachConfig.getSavedIconPreference() : 'auto';
    if (libValIcon) libValIcon.textContent = pref === 'grime' ? 'Grime' : pref === 'default' ? 'Default' : 'Auto';
    document.querySelectorAll('.icon-theme-card').forEach(function (card) {
      card.classList.toggle('is-selected', card.getAttribute('data-icon-theme') === pref);
    });

    // Apple Music 3-column square artwork showcase combining Offline + Saved + Watch History
    if (libArtGrid) {
      var artPool = [];
      var seenIds = new Set();
      shows.forEach(function (s) {
        var obj = itemFromOpfsShow(s);
        if (obj && !seenIds.has(obj.id)) {
          seenIds.add(obj.id);
          artPool.push(obj);
        }
      });
      savedItems.forEach(function (it) {
        if (it && !seenIds.has(it.id)) {
          seenIds.add(it.id);
          artPool.push(it);
        }
      });
      if (artPool.length < 6) {
        heroCarouselItems.slice(0, 6).forEach(function (it) {
          if (it && !seenIds.has(it.id)) {
            seenIds.add(it.id);
            artPool.push(it);
          }
        });
      }
      libArtGrid.innerHTML = '';
      artPool.slice(0, 6).forEach(function (item) {
        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'lib-art-card';
        card.innerHTML =
          '<div class="lib-art-thumb">' +
          '<img src="' + escapeHtml(toImgSrc(item.poster)) + '" alt="' + escapeHtml(item.cleanTitle) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
          '</div>' +
          '<div class="lib-art-caption">' + escapeHtml(item.cleanTitle) + '</div>';
        card.addEventListener('click', function () {
          openDetail(item);
        });
        libArtGrid.appendChild(card);
      });
    }

    var viewerNameInput = document.getElementById('libViewerNameInput');
    if (viewerNameInput && document.activeElement !== viewerNameInput) {
      viewerNameInput.value = viewer.name;
    }
    document.querySelectorAll('.lib-av-opt').forEach(function (btn) {
      btn.classList.toggle('is-selected', btn.getAttribute('data-av') === viewer.avatar);
    });
  }

  function renderWifiPeersContainers(snap) {
    var peers = (snap && snap.peers) || [];
    var loonaPeers = (snap && snap.loonaPeers) || [];
    var detailWifiBtn = document.getElementById('detailWifiBtn');
    var detailWifiCount = document.getElementById('detailWifiCount');
    if (detailWifiBtn) {
      detailWifiBtn.classList.toggle('has-peers', peers.length > 0);
    }
    if (detailWifiCount) {
      detailWifiCount.hidden = peers.length === 0;
      detailWifiCount.textContent = String(peers.length);
    }

    var libValWifi = document.getElementById('libValWifi');
    if (libValWifi) {
      libValWifi.textContent = peers.length > 0 ? peers.length + ' nearby' : 'No peers';
    }
    var libWifiStatusText = document.getElementById('libWifiStatusText');
    if (libWifiStatusText) {
      var ipTxt = snap && snap.wifiStatus && snap.wifiStatus.ip ? 'Your IP: ' + snap.wifiStatus.ip : 'Connect to same Wi-Fi';
      libWifiStatusText.textContent = peers.length > 0
        ? peers.length + ' Loona device' + (peers.length > 1 ? 's' : '') + ' found • ' + ipTxt
        : 'Scanning local Wi-Fi for Loona peers • ' + ipTxt;
    }

    // Slim Watch Party Invite Bar directly below Hero Header
    var bar = document.getElementById('watchPartyInviteBar');
    var wibTitle = document.getElementById('wibTitle');
    var wibSub = document.getElementById('wibSub');
    var homeInviteDot = document.getElementById('homeInviteDot');
    var libInviteDot = document.getElementById('libInviteDot');
    var inv = snap && snap.activeInvite;
    if (bar) {
      if (inv) {
        bar.hidden = false;
        if (wibTitle) wibTitle.textContent = (inv.hostName || 'Friend') + ' · ' + (inv.title || 'Watch Together');
        if (wibSub) wibSub.textContent = inv.mediaId ? 'Direct Wi-Fi LAN Stream & Sync Ready' : 'Tap Join for synced playback';
      } else {
        bar.hidden = true;
      }
    }
    if (homeInviteDot) homeInviteDot.hidden = !inv;
    if (libInviteDot) libInviteDot.hidden = !inv;

    // Render peer rows inside Library & Detail Modal
    ['libWifiPeersList', 'wpModalList'].forEach(function (cid) {
      var container = document.getElementById(cid);
      if (!container) return;
      container.innerHTML = '';
      if (peers.length === 0) {
        container.innerHTML = '<div class="sheet-empty" style="padding:3cqw 0;">No Loona peers detected on Wi-Fi yet</div>';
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
          '<div class="wp-peer-meta">' + (peer.hasLoona ? 'Loona Installed' : 'On Same Wi-Fi') + ' • ' + escapeHtml(peer.ip) + '</div>' +
          '</div>' +
          '</div>' +
          '<button type="button" class="wp-invite-btn">Invite</button>';
        var btn = row.querySelector('.wp-invite-btn');
        btn.addEventListener('click', async function (e) {
          if (StreamFlix.LiquidHud && StreamFlix.LiquidHud.triggerGatherRipple) {
            var r = btn.getBoundingClientRect();
            StreamFlix.LiquidHud.triggerGatherRipple({ x: e.clientX || (r.left + r.width / 2), y: e.clientY || (r.top + r.height / 2) }, { keep: btn, span: 360 });
          }
          var targetItem = activeDetailItem || homeHeroItem || heroCarouselItems[0];
          if (!targetItem || !StreamFlix.WifiSync) {
            showToast('Open a movie first to invite');
            return;
          }
          btn.textContent = 'Sending…';
          var dlList = getCachedSeasonDownloads(targetItem, currentSeason);
          var firstDl = (dlList && dlList[0]) || {};
          var invRes = await StreamFlix.WifiSync.sendWatchInvite(peer, {
            item: targetItem,
            season: currentSeason,
            epSpec: {
              epKey: activeDetailEpKey || (targetItem.mediaType === 'series' ? 's' + currentSeason + '-e1' : 'movie'),
              episodeIndex: currentEpisodeIndex || 0,
              streamUrl: firstDl.streamUrl || '',
            },
            streamUrl: firstDl.streamUrl || '',
          });
          if (invRes && invRes.ok) {
            btn.textContent = 'Sent ✓';
            showToast('Invited ' + peer.name + ' to Watch Together');
          } else {
            btn.textContent = 'Invite';
            showToast('Could not reach ' + peer.name + ' on Wi-Fi');
          }
        });
        container.appendChild(row);
      });
    });
  }

  function initV2Interactions() {
    if (StreamFlix.MachConfig) {
      StreamFlix.MachConfig.bootstrapMachRuntime();
    }
    if (StreamFlix.WifiSync) {
      StreamFlix.WifiSync.subscribe(renderWifiPeersContainers);
      if (StreamFlix.WifiSync.onInvite) {
        var lastToastedInviteId = '';
        StreamFlix.WifiSync.onInvite(function (inv) {
          if (!inv || !inv.sessionId || inv.sessionId === lastToastedInviteId) return;
          lastToastedInviteId = inv.sessionId;
          showToast('❄ Watch invite from ' + (inv.hostName || 'Friend') + ' · ' + (inv.title || 'Movie'));
        });
      }
      StreamFlix.WifiSync.init();
      try {
        var bQs = new URLSearchParams(window.location.search || '');
        if (bQs.get('joinInvite') === '1' && StreamFlix.WifiSync.getActiveInvite && StreamFlix.WifiSync.getActiveInvite()) {
          var autoRoute = StreamFlix.WifiSync.acceptActiveInvite();
          if (autoRoute) {
            window.location.href = autoRoute;
            return;
          }
        }
      } catch (_) {}
    }

    var homeProfileBtn = document.getElementById('homeProfileBtn');
    if (homeProfileBtn) {
      homeProfileBtn.addEventListener('click', function () {
        setTabPage('downloads', false, true);
      });
    }

    // Watch Party Slim Bar buttons
    var wibJoinBtn = document.getElementById('wibJoinBtn');
    if (wibJoinBtn) {
      wibJoinBtn.addEventListener('click', function () {
        if (!StreamFlix.WifiSync) return;
        var route = StreamFlix.WifiSync.acceptActiveInvite();
        if (route) {
          window.location.href = route;
        }
      });
    }
    var wibDismissBtn = document.getElementById('wibDismissBtn');
    if (wibDismissBtn) {
      wibDismissBtn.addEventListener('click', function () {
        if (StreamFlix.WifiSync) StreamFlix.WifiSync.dismissActiveInvite();
      });
    }

    // Detail Compact Wi-Fi Button + Modal
    var detailWifiBtn = document.getElementById('detailWifiBtn');
    var watchPartyModal = document.getElementById('watchPartyModal');
    var wpModalCloseBtn = document.getElementById('wpModalCloseBtn');
    var wpBroadcastBtn = document.getElementById('wpBroadcastBtn');

    if (detailWifiBtn && watchPartyModal) {
      detailWifiBtn.addEventListener('click', function () {
        watchPartyModal.hidden = false;
        if (StreamFlix.WifiSync) StreamFlix.WifiSync.refreshPeers();
      });
    }
    if (wpModalCloseBtn && watchPartyModal) {
      wpModalCloseBtn.addEventListener('click', function () {
        watchPartyModal.hidden = true;
      });
    }
    if (watchPartyModal) {
      watchPartyModal.addEventListener('click', function (e) {
        if (e.target === watchPartyModal) watchPartyModal.hidden = true;
      });
    }
    if (wpBroadcastBtn) {
      wpBroadcastBtn.addEventListener('click', async function (e) {
        if (StreamFlix.LiquidHud && StreamFlix.LiquidHud.triggerGatherRipple) {
          var r = wpBroadcastBtn.getBoundingClientRect();
          StreamFlix.LiquidHud.triggerGatherRipple({ x: e.clientX || (r.left + r.width / 2), y: e.clientY || (r.top + r.height / 2) }, { keep: wpBroadcastBtn, span: 400 });
        }
        var targetItem = activeDetailItem || homeHeroItem;
        if (targetItem && StreamFlix.WifiSync) {
          var dlList = getCachedSeasonDownloads(targetItem, currentSeason);
          var firstDl = (dlList && dlList[0]) || {};
          var bcRes = await StreamFlix.WifiSync.sendWatchInvite(null, {
            item: targetItem,
            season: currentSeason,
            epSpec: {
              epKey: activeDetailEpKey || (targetItem.mediaType === 'series' ? 's' + currentSeason + '-e1' : 'movie'),
              episodeIndex: currentEpisodeIndex || 0,
              streamUrl: firstDl.streamUrl || '',
            },
            streamUrl: firstDl.streamUrl || '',
          });
          showToast(bcRes && bcRes.ok ? 'Broadcast Watch Invite over Wi-Fi' : 'Connect to Wi-Fi to broadcast invites');
        }
      });
    }

    // Apple Music Library collapsible panels
    var panelMap = {
      downloads: 'libPanelDownloads',
      folder: 'libPanelFolder',
      saved: 'savedListBlock',
      viewer: 'libPanelViewer',
      icons: 'libPanelIcons',
      wifi: 'libPanelWifi',
      system: 'libPanelSystem',
    };

    var btnChooseFolder = document.getElementById('btnChooseLoonaFolder');
    var btnScanFolder = document.getElementById('btnScanLoonaFolder');
    var btnUseOpfs = document.getElementById('btnUseOpfsFolder');
    if (btnChooseFolder && OPFS.chooseLoonaFolder) {
      btnChooseFolder.addEventListener('click', async function () {
        var r = await OPFS.chooseLoonaFolder();
        renderDownloadsPage();
        renderLibraryExtras();
        showToast(r && r.ok ? 'Loona folder linked & scanned' : ((r && r.error) || 'Folder selection canceled'));
      });
    }
    if (btnScanFolder && OPFS.scanLoonaFolder) {
      btnScanFolder.addEventListener('click', async function () {
        var count = await OPFS.scanLoonaFolder();
        renderDownloadsPage();
        renderLibraryExtras();
        showToast(count > 0 ? 'Added ' + count + ' video(s) from Loona folder' : 'No new videos found in Loona folder');
      });
    }
    if (btnUseOpfs && OPFS.useOpfsFolder) {
      btnUseOpfs.addEventListener('click', function () {
        OPFS.useOpfsFolder();
        renderDownloadsPage();
        renderLibraryExtras();
        showToast('Using internal App OPFS (/Loona)');
      });
    }
    document.querySelectorAll('[data-lib-panel]').forEach(function (row) {
      row.addEventListener('click', function () {
        var key = row.getAttribute('data-lib-panel');
        var targetId = panelMap[key];
        var target = targetId && document.getElementById(targetId);
        if (!target) return;
        var willShow = target.hidden;
        Object.keys(panelMap).forEach(function (k) {
          if (k === 'downloads' || k === 'saved') return;
          var p = document.getElementById(panelMap[k]);
          if (p) p.hidden = true;
        });
        target.hidden = !willShow;
        if (key === 'wifi' && StreamFlix.WifiSync) {
          StreamFlix.WifiSync.refreshPeers();
          if (StreamFlix.WifiSync.requestSharedCatalogs) StreamFlix.WifiSync.requestSharedCatalogs();
        }
        if (target && !target.hidden) {
          target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    });

    var libAvatarBtn = document.getElementById('libAvatarBtn');
    if (libAvatarBtn) {
      libAvatarBtn.addEventListener('click', function () {
        var p = document.getElementById('libPanelViewer');
        if (p) {
          p.hidden = !p.hidden;
          if (!p.hidden) p.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    }

    // Inline "Who's Watching" editor
    var libViewerForm = document.getElementById('libViewerForm');
    var selectedAv = StreamFlix.Storage.getViewerProfile().avatar;
    document.querySelectorAll('.lib-av-opt').forEach(function (opt) {
      opt.addEventListener('click', function () {
        selectedAv = opt.getAttribute('data-av') || selectedAv;
        document.querySelectorAll('.lib-av-opt').forEach(function (b) {
          b.classList.toggle('is-selected', b.getAttribute('data-av') === selectedAv);
        });
      });
    });
    if (libViewerForm) {
      libViewerForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var inp = document.getElementById('libViewerNameInput');
        var newName = (inp ? inp.value : '').trim() || 'You';
        StreamFlix.Storage.saveViewerProfile({ name: newName, avatar: selectedAv });
        renderLibraryExtras();
        if (StreamFlix.WifiSync) StreamFlix.WifiSync.init();
        showToast('Updated viewer · ' + newName);
      });
    }

    // App Icon Theme switcher (Default | Grime | Auto)
    document.querySelectorAll('.icon-theme-card').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var theme = btn.getAttribute('data-icon-theme') || 'auto';
        if (StreamFlix.MachConfig) {
          var res = await StreamFlix.MachConfig.applyAppIconTheme(theme);
          renderLibraryExtras();
          showToast('App Icon: ' + (theme === 'auto' ? 'Auto (' + res.alias + ')' : theme));
        }
      });
    });

    // Scan Wi-Fi Peers button
    // Separate Downloads Series View back button
    var dlDetailBackBtn = document.getElementById('dlDetailBackBtn');
    if (dlDetailBackBtn) {
      dlDetailBackBtn.addEventListener('click', function () {
        renderDlShowDetail(null);
        renderDownloadsPage();
      });
    }

    // Shared Downloads toggle + Shared on Wi-Fi catalog rendering
    var dlShareToggle = document.getElementById('dlShareDownloadsToggle');
    var wifiShareToggle = document.getElementById('wifiShareDownloadsToggle');
    var dlShareSub = document.getElementById('dlShareStatusSub');
    var wifiShareSub = document.getElementById('wifiShareStatusSub');

    function syncShareDownloadsToggleUI() {
      var on = Boolean(StreamFlix.WifiSync && StreamFlix.WifiSync.isShareDownloadsEnabled && StreamFlix.WifiSync.isShareDownloadsEnabled());
      if (dlShareToggle) dlShareToggle.checked = on;
      if (wifiShareToggle) wifiShareToggle.checked = on;
      if (dlShareSub) {
        dlShareSub.textContent = on ? 'Sharing ON · No data needed for Wi-Fi peers' : 'Off · Only this device can watch';
        dlShareSub.classList.toggle('is-on', on);
      }
      if (wifiShareSub) {
        wifiShareSub.textContent = on ? 'Sharing ON · Nearby peers can stream offline copies' : 'Off · Allow nearby peers to stream offline copies';
        wifiShareSub.classList.toggle('is-on', on);
      }
    }

    async function handleShareToggleChange(checked) {
      if (!StreamFlix.WifiSync || !StreamFlix.WifiSync.setShareDownloadsEnabled) return;
      await StreamFlix.WifiSync.setShareDownloadsEnabled(Boolean(checked));
      syncShareDownloadsToggleUI();
      showToast(checked ? 'Sharing your downloads over Wi-Fi' : 'Download sharing turned off');
    }
    if (dlShareToggle) dlShareToggle.addEventListener('change', function () { handleShareToggleChange(dlShareToggle.checked); });
    if (wifiShareToggle) wifiShareToggle.addEventListener('change', function () { handleShareToggleChange(wifiShareToggle.checked); });

    function renderSharedCatalogLists(catalogs) {
      var list = Array.isArray(catalogs) ? catalogs : (StreamFlix.WifiSync && StreamFlix.WifiSync.getSharedCatalogs ? StreamFlix.WifiSync.getSharedCatalogs() : []);
      var hint = document.getElementById('dlSharedWifiHint');
      if (hint) {
        hint.textContent = list.length > 0
          ? list.length + ' friend' + (list.length === 1 ? '' : 's') + ' sharing offline downloads on Wi-Fi'
          : 'Stream friends\' offline downloads with no data needed';
      }
      ['dlSharedWifiList', 'wifiSharedCatalogList'].forEach(function (cid) {
        var box = document.getElementById(cid);
        if (!box) return;
        box.innerHTML = '';
        if (!list.length) {
          box.innerHTML = '<div class="sheet-empty" style="padding:2.2cqw 0;">No shared downloads found on Wi-Fi yet</div>';
          return;
        }
        list.forEach(function (peerCat) {
          var group = document.createElement('div');
          group.className = 'shared-peer-group';
          var head = document.createElement('div');
          head.className = 'shared-peer-label';
          head.textContent = (peerCat.hostName || 'Friend') + ' • ' + (peerCat.hostIp || '');
          group.appendChild(head);

          (peerCat.items || []).forEach(function (it) {
            var row = document.createElement('div');
            row.className = 'shared-item-row';
            row.innerHTML =
              '<div class="shared-item-thumb"><img src="' + escapeHtml(toImgSrc(it.poster || './public/assets/images/loona-icon-christmas.jpg')) + '" alt="" loading="lazy" /></div>' +
              '<div class="shared-item-info">' +
              '<div class="shared-item-title">' + escapeHtml(it.title || it.epTitle || 'Video') + '</div>' +
              '<div class="shared-item-meta">' + escapeHtml((it.epLabel || 'Offline') + (it.bytes ? ' • ' + formatBytes(it.bytes) : '')) + '</div>' +
              '</div>' +
              '<button type="button" class="shared-item-play">Watch</button>';
            row.querySelector('.shared-item-play').addEventListener('click', function () {
              var UrlState = StreamFlix.UrlState;
              var itemObj = {
                id: it.showId || it.mediaId || 'shared',
                cleanTitle: it.title || it.epTitle || 'Shared Video',
                displayTitle: String(it.title || 'SHARED').toUpperCase(),
                mediaType: it.mediaType || (it.isMovie ? 'movie' : 'series'),
                poster: it.poster || '',
                bg: it.poster || '',
                url: it.url || '',
                year: it.year || null,
              };
              var base = UrlState && UrlState.buildPlayPageUrl
                ? UrlState.buildPlayPageUrl({
                    item: itemObj,
                    season: it.season || 1,
                    ep: it.episodeIndex || 0,
                    epKey: it.epKey || 'movie',
                    pct: 0,
                    streamUrl: '',
                  })
                : './play.html?title=' + encodeURIComponent(itemObj.id);
              var sep = base.indexOf('?') !== -1 ? '&' : '?';
              var route = base + sep +
                'watchParty=1&wpRole=guest' +
                '&hostIp=' + encodeURIComponent(peerCat.hostIp || '') +
                '&hostPort=47890' +
                '&hostName=' + encodeURIComponent(peerCat.hostName || 'Friend') +
                '&mediaPort=' + encodeURIComponent(String(it.mediaPort || peerCat.mediaPort || 0)) +
                '&mediaId=' + encodeURIComponent(String(it.mediaId || '')) +
                '&wpSession=' + encodeURIComponent('shared_' + (it.mediaId || Date.now())) +
                '&wpPlaying=1';
              window.location.href = route;
            });
            group.appendChild(row);
          });
          box.appendChild(group);
        });
      });
    }

    if (StreamFlix.WifiSync && StreamFlix.WifiSync.onSharedCatalog) {
      StreamFlix.WifiSync.onSharedCatalog(renderSharedCatalogLists);
    }
    syncShareDownloadsToggleUI();
    renderSharedCatalogLists();

    ['dlRefreshSharedBtn', 'wifiRefreshSharedBtn'].forEach(function (bid) {
      var b = document.getElementById(bid);
      if (b) {
        b.addEventListener('click', async function () {
          if (StreamFlix.WifiSync && StreamFlix.WifiSync.requestSharedCatalogs) {
            await StreamFlix.WifiSync.requestSharedCatalogs();
            showToast('Scanning Wi-Fi for shared downloads…');
          }
        });
      }
    });

    var libScanWifiBtn = document.getElementById('libScanWifiBtn');
    if (libScanWifiBtn) {
      libScanWifiBtn.addEventListener('click', async function () {
        if (StreamFlix.WifiSync) {
          await StreamFlix.WifiSync.refreshPeers();
          if (StreamFlix.WifiSync.requestSharedCatalogs) await StreamFlix.WifiSync.requestSharedCatalogs();
          showToast('Wi-Fi peer scan updated');
        }
      });
    }

    // Library Top "..." Refresh Cache
    var libRefreshBtn = document.getElementById('libRefreshBtn');
    if (libRefreshBtn) {
      libRefreshBtn.addEventListener('click', async function () {
        Api.clearCatalogCache();
        showToast('Refreshing live catalog...');
        await hydrateAllCarousels();
        renderLibraryExtras();
      });
    }

    // Enable / Disable Persistent Dynamic Island (Horror 3-movie catalog grid + Battery Exemption)
    var btnPreviewIsland = document.getElementById("btnPreviewIsland");
    var btnDisableIsland = document.getElementById("btnDisableIsland");
    async function syncIslandButtons() {
      if (!btnPreviewIsland) return;
      var active = StreamFlix.Island && StreamFlix.Island.syncActiveState ? await StreamFlix.Island.syncActiveState() : false;
      btnPreviewIsland.textContent = active ? "Refresh Persistent Island (Horror Picks)" : "Enable Persistent Island";
      if (btnDisableIsland) btnDisableIsland.hidden = !active;
    }
    if (StreamFlix.Island && StreamFlix.Island.onCommand) {
      StreamFlix.Island.onCommand(function (cmd) {
        if (cmd && cmd.type === "dismissed") syncIslandButtons();
      });
    }
    if (btnPreviewIsland) {
      syncIslandButtons();
      btnPreviewIsland.addEventListener("click", async function () {
        if (window.Mach) {
          try { if (Mach.overlay && Mach.overlay.requestPermission) await Mach.overlay.requestPermission(); } catch (_) {}
          try { if (Mach.notifications && Mach.notifications.requestPermission) await Mach.notifications.requestPermission(); } catch (_) {}
          try { if (Mach.background && Mach.background.ensureUnrestricted) await Mach.background.ensureUnrestricted(); } catch (_) {}
          try { if (Mach.background && Mach.background.start) await Mach.background.start({ title: "Loona Live", body: "Persistent Dynamic Island & invites active", intervalMs: 15000 }); } catch (_) {}
        }
        var horrorList = Api.getCachedFeedSync ? Api.getCachedFeedSync("horror") : [];
        if (!horrorList || horrorList.length < 3) {
          try { horrorList = await Api.fetchFeed("horror"); } catch (_) {}
        }
        if (StreamFlix.Island && StreamFlix.Island.showHorrorCatalogIsland) {
          var ok = await StreamFlix.Island.showHorrorCatalogIsland((horrorList || []).slice(0, 3), true);
          showToast(ok ? "Persistent Island enabled with 3 Horror picks" : "Grant Display Over Other Apps permission to enable Island");
          syncIslandButtons();
        }
      });
    }
    if (btnDisableIsland) {
      btnDisableIsland.addEventListener("click", async function () {
        if (StreamFlix.Island) await StreamFlix.Island.dismiss();
        if (window.Mach && Mach.background && Mach.background.stop) {
          try { await Mach.background.stop(); } catch (_) {}
        }
        syncIslandButtons();
        showToast("Persistent Island dismissed");
      });
    }
    var btnReqPerms = document.getElementById('btnReqPerms');
    if (btnReqPerms) {
      btnReqPerms.addEventListener('click', async function () {
        if (window.Mach) {
          try { if (Mach.notifications && Mach.notifications.requestPermission) await Mach.notifications.requestPermission(); } catch (_) {}
          try { if (Mach.overlay && Mach.overlay.requestPermission) await Mach.overlay.requestPermission(); } catch (_) {}
          try { if (Mach.background && Mach.background.ensureUnrestricted) await Mach.background.ensureUnrestricted(); } catch (_) {}
          try { if (Mach.wifi && Mach.wifi.requestPermissions) await Mach.wifi.requestPermissions(); } catch (_) {}
          showToast('Native permissions requested');
        } else {
          showToast('Open in Loona APK to grant Android permissions');
        }
      });
    }

    var btnClearCache = document.getElementById('btnClearCache');
    if (btnClearCache) {
      btnClearCache.addEventListener('click', function () {
        var count = Api.clearCatalogCache();
        showToast('Cleared ' + count + ' cached catalog items');
      });
    }

    renderLibraryExtras();
  }

  async function bootstrapBrowsePage() {
    UrlState.syncThemeColorMeta('#060606');
    if (Loader && phoneShell) Loader.show(phoneShell, 'browseSettleLoader');
    try {
      renderHeroDots();
      if (homeHeroSection) homeHeroSection.classList.add('is-loading');
      renderContinueWatching();

      // Ensure OPFS disk manifest is reconciled BEFORE restoring detail/downloads state
      var resumedCount = await OPFS.init(function () {
        if (isDetailOpen && activeDetailItem) {
          renderDetailEpisodes(activeDetailItem, getCachedSeasonDownloads(activeDetailItem, currentSeason));
        }
        if (activePageMode === 'downloads') {
          renderDownloadsPage();
        }
      });

      if (resumedCount > 0) {
        showToast('Continuing ' + resumedCount + ' saved OPFS download' + (resumedCount > 1 ? 's' : ''));
      }

      initV2Interactions();
      await restoreStateFromUrl();
      await hydrateAllCarousels();
      startHeroAutoSlide();
    } finally {
      if (Loader && phoneShell) Loader.hide(phoneShell, 'browseSettleLoader');
    }
  }

  bootstrapBrowsePage();
})();

/* Peak Loona 3.0 — Snappy CastSheet, Mutable Sync & History Layer Hooks */
(function () {
  document.addEventListener('DOMContentLoaded', function () {
    // Check Mutable Apps update in background when online (non-blocking)
    try {
      if (window.Mach && window.Mach.mutable && typeof window.Mach.mutable.syncNow === 'function') {
        window.Mach.mutable.setConfig({
          enabled: true,
          projectSlug: 'loona',
          hostUrl: 'https://loona.getmach.cloud',
          autoWatch: true,
          autoBuild: true
        });
        if (navigator.onLine !== false) {
          setTimeout(function () { window.Mach.mutable.syncNow().catch(function () {}); }, 2500);
        }
      }
    } catch (_) {}

    // Upgrade Watch Together buttons to open reusable borderless frosted-glass CastSheet
    ['detailWifiBtn', 'homeWifiBtn', 'libWifiBtn'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('click', function (e) {
        if (window.StreamFlix && window.StreamFlix.CastSheet) {
          e.preventDefault();
          e.stopPropagation();
          window.StreamFlix.CastSheet.open({
            theme: 'dark',
            getContext: function () {
              var heroTitleEl = document.getElementById('heroTitle');
              var detailTitleEl = document.getElementById('detailTitle');
              var title = (detailTitleEl && detailTitleEl.textContent) || (heroTitleEl && heroTitleEl.textContent) || 'Loona';
              return { title: title, item: { cleanTitle: title } };
            }
          });
        }
      }, true);
    });

    // Detail episodes stay aligned vertically; Library downloaded episodes use .dl-ep-carousel

    // History Stacking for Browse drawers/modals
    var detailModal = document.getElementById('detailView');
    if (detailModal && window.Mach && window.Mach.navigation && window.Mach.navigation.pushLayer) {
      var mo = new MutationObserver(function () {
        var open = detailModal.classList.contains('is-open') || !detailModal.hidden;
        if (open && !window.Mach.navigation.hasLayer('detail-sheet')) {
          window.Mach.navigation.pushLayer('detail-sheet', function () {
            var closeBtn = document.getElementById('detailBackBtn');
            if (closeBtn) closeBtn.click();
          });
        }
      });
      mo.observe(detailModal, { attributes: true, attributeFilter: ['class', 'hidden'] });
    }
  });
})();
