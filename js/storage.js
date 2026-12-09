/**
 * Pure Vanilla JS Helper: Client-Side Persistent Storage & Watch Recovery
 * Stores profiles, per-profile watch percentages, per-episode resume positions,
 * saved lists, and viewed title snapshots in localStorage with safe fallbacks.
 */
(function (root) {
  'use strict';

  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});

  var STORAGE_PROFILES = 'streamflix_profiles_v1';
  var STORAGE_ACTIVE_PROFILE = 'streamflix_active_profile_v1';
  var STORAGE_TITLE_CACHE = 'streamflix_title_cache_v1';
  var WATCH_PREFIX = 'streamflix_watch_progress_v1:';
  var SAVED_PREFIX = 'streamflix_saved_v1:';

  var DEFAULT_PROFILES = [
    {
      id: 'stella',
      name: 'Stella',
      avatar: './assets/images/profile-stella.png',
      online: true,
      peeking: false,
      bg: '#141414',
    },
    {
      id: 'hendrix',
      name: 'Hendrix',
      avatar: './assets/images/profile-hendrix.png',
      online: true,
      peeking: false,
      bg: '#141414',
    },
    {
      id: 'laurie',
      name: 'Laurie',
      avatar: './assets/images/profile-laurie.png',
      online: false,
      peeking: false,
      bg: '#141414',
    },
    {
      id: 'theo',
      name: 'Theo',
      avatar: './assets/images/profile-baby.png',
      online: false,
      peeking: true,
      bg: 'linear-gradient(180deg, #1b3a46 0%, #0d1d24 100%)',
    },
    {
      id: 'milo',
      name: 'Milo',
      avatar: './assets/images/profile-hat.png',
      online: true,
      peeking: true,
      bg: 'linear-gradient(180deg, #0d68e3 0%, #063880 100%)',
    },
  ];

  var memoryStore = {};

  function readJson(key, fallback) {
    try {
      var raw = root.localStorage ? root.localStorage.getItem(key) : null;
      if (raw !== null) {
        return JSON.parse(raw);
      }
    } catch (_) {}
    if (Object.prototype.hasOwnProperty.call(memoryStore, key)) {
      return memoryStore[key];
    }
    return fallback;
  }

  function writeJson(key, value) {
    memoryStore[key] = value;
    try {
      if (root.localStorage) {
        root.localStorage.setItem(key, JSON.stringify(value));
      }
    } catch (_) {}
  }

  function loadProfiles() {
    var parsed = readJson(STORAGE_PROFILES, null);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return DEFAULT_PROFILES.slice();
  }

  function saveProfiles(profiles) {
    writeJson(STORAGE_PROFILES, profiles);
  }

  function getActiveProfileId() {
    var params = new URLSearchParams(root.location.search);
    var fromUrl = params.get('profile');
    if (fromUrl) {
      setActiveProfileId(fromUrl);
      return fromUrl;
    }
    try {
      var saved = root.localStorage ? root.localStorage.getItem(STORAGE_ACTIVE_PROFILE) : '';
      if (saved) return saved;
    } catch (_) {}
    return '';
  }

  function setActiveProfileId(profileId) {
    try {
      if (root.localStorage) {
        if (profileId) {
          root.localStorage.setItem(STORAGE_ACTIVE_PROFILE, profileId);
        } else {
          root.localStorage.removeItem(STORAGE_ACTIVE_PROFILE);
        }
      }
    } catch (_) {}
  }

  function getProfileAvatar(profileId) {
    if (!profileId) return '';
    var list = loadProfiles();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === profileId && list[i].avatar) {
        return list[i].avatar;
      }
    }
    return '';
  }

  function defaultWatchSeed() {
    return {
      witcher: {
        id: 'witcher',
        cleanTitle: 'The witcher',
        displayTitle: 'THE WITCHER',
        kicker: 'SERIES',
        thumb: './assets/images/cw-witcher.png',
        poster: './assets/images/witcher-bg.png',
        bg: './assets/images/witcher-bg.png',
        mediaType: 'series',
        year: 2021,
        season: 2,
        episodeIndex: 0,
        episodeLabel: 'Episode 1 • Season 2',
        percent: 74,
        durationSec: 1200,
        updatedAt: 3,
      },
      stocks: {
        id: 'stocks',
        cleanTitle: 'Stocks',
        displayTitle: 'STOCKS',
        kicker: 'SERIES',
        thumb: './assets/images/cw-stocks.png',
        poster: './assets/images/cw-stocks.png',
        bg: './assets/images/cw-stocks.png',
        mediaType: 'series',
        year: 2023,
        season: 1,
        episodeIndex: 0,
        episodeLabel: 'Episode 3 • Season 1',
        percent: 88,
        durationSec: 900,
        updatedAt: 2,
      },
      interior: {
        id: 'interior',
        cleanTitle: 'Interior design',
        displayTitle: 'INTERIOR DESIGN',
        kicker: 'SERIES',
        thumb: './assets/images/cw-interior.png',
        poster: './assets/images/cw-interior.png',
        bg: './assets/images/cw-interior.png',
        mediaType: 'series',
        year: 2024,
        season: 1,
        episodeIndex: 0,
        episodeLabel: 'Episode 2 • Season 1',
        percent: 42,
        durationSec: 900,
        updatedAt: 1,
      },
    };
  }

  function loadWatchMap(profileKey) {
    var key = WATCH_PREFIX + (profileKey || 'default');
    var parsed = readJson(key, null);
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
    return defaultWatchSeed();
  }

  function persistWatchMap(profileKey, watchMap) {
    var key = WATCH_PREFIX + (profileKey || 'default');
    writeJson(key, watchMap);
  }

  function loadSavedSet(profileKey) {
    var key = SAVED_PREFIX + (profileKey || 'default');
    var arr = readJson(key, null);
    return Array.isArray(arr) ? new Set(arr) : new Set();
  }

  function persistSavedSet(profileKey, savedSet) {
    var key = SAVED_PREFIX + (profileKey || 'default');
    writeJson(key, Array.from(savedSet));
  }

  function cacheTitleSnapshot(item) {
    if (!item || !item.id) return;
    var cache = readJson(STORAGE_TITLE_CACHE, {});
    if (!cache || typeof cache !== 'object') cache = {};
    cache[item.id] = {
      id: item.id,
      cleanTitle: item.cleanTitle,
      displayTitle: item.displayTitle,
      kicker: item.kicker,
      poster: item.poster,
      bg: item.bg,
      url: item.url,
      year: item.year,
      mediaType: item.mediaType,
      seasonNumber: item.seasonNumber,
      availableSeasons: item.availableSeasons,
      seasonUrls: item.seasonUrls,
      altUrls: item.altUrls,
      sourcesList: item.sourcesList,
      seasonInfo: item.seasonInfo,
      category: item.category,
      genres: item.genres,
      synopsis: item.synopsis,
      match: item.match,
      rating: item.rating,
      seasonsLabel: item.seasonsLabel,
    };
    var keys = Object.keys(cache);
    if (keys.length > 60) {
      delete cache[keys[0]];
    }
    writeJson(STORAGE_TITLE_CACHE, cache);
  }

  function lookupCachedTitle(id) {
    if (!id) return null;
    var cache = readJson(STORAGE_TITLE_CACHE, {});
    return cache && cache[id] ? cache[id] : null;
  }

  function recordWatchProgress(profileKey, item, opts) {
    if (!item || !item.id) return null;
    var clamp = StreamFlix.Normalizer
      ? StreamFlix.Normalizer.clampPercent
      : function (v) {
          return Math.max(0, Math.min(100, Number(v) || 0));
        };
    var watchMap = loadWatchMap(profileKey);
    var prev = watchMap[item.id] || {};
    var o = opts || {};
    var pct = clamp(o.percent !== undefined ? o.percent : prev.percent || 0);
    var epIdx = o.episodeIndex !== undefined ? o.episodeIndex : prev.episodeIndex || 0;
    var epSeason = o.season !== undefined ? o.season : prev.season || 1;
    var epLabel =
      o.episodeLabel ||
      prev.episodeLabel ||
      (item.mediaType === 'series'
        ? 'S' + epSeason + ' • E' + (epIdx + 1)
        : (item.year || 2026) + ' Film');

    var epProgressMap = Object.assign({}, prev.episodes || {});
    epProgressMap['s' + epSeason + '-e' + epIdx] = pct;

    var rec = {
      id: item.id,
      cleanTitle: item.cleanTitle || prev.cleanTitle || item.id,
      displayTitle: item.displayTitle || prev.displayTitle || (item.cleanTitle || '').toUpperCase(),
      kicker: item.kicker || prev.kicker || (item.mediaType === 'series' ? 'SERIES' : 'FILM'),
      thumb: prev.thumb || (item.id === 'witcher' ? './assets/images/cw-witcher.png' : item.poster),
      poster: item.poster || prev.poster,
      bg: item.bg || prev.bg,
      url: item.url || prev.url,
      year: item.year || prev.year || 2026,
      mediaType: item.mediaType || prev.mediaType || 'movie',
      seasonInfo: item.seasonInfo || prev.seasonInfo,
      category: item.category || prev.category,
      genres: item.genres || prev.genres,
      synopsis: item.synopsis || prev.synopsis,
      match: item.match || prev.match,
      rating: item.rating || prev.rating,
      seasonsLabel: item.seasonsLabel || prev.seasonsLabel,
      season: epSeason,
      episodeIndex: epIdx,
      episodeLabel: epLabel,
      percent: pct,
      episodes: epProgressMap,
      durationSec: o.durationSec || prev.durationSec || 900,
      updatedAt: Date.now(),
    };
    watchMap[item.id] = rec;
    cacheTitleSnapshot(item);
    persistWatchMap(profileKey, watchMap);
    return {watchMap: watchMap, record: rec};
  }

  StreamFlix.Storage = {
    DEFAULT_PROFILES: DEFAULT_PROFILES,
    loadProfiles: loadProfiles,
    saveProfiles: saveProfiles,
    getActiveProfileId: getActiveProfileId,
    setActiveProfileId: setActiveProfileId,
    getProfileAvatar: getProfileAvatar,
    loadWatchMap: loadWatchMap,
    persistWatchMap: persistWatchMap,
    recordWatchProgress: recordWatchProgress,
    loadSavedSet: loadSavedSet,
    persistSavedSet: persistSavedSet,
    cacheTitleSnapshot: cacheTitleSnapshot,
    lookupCachedTitle: lookupCachedTitle,
  };
})(window);
