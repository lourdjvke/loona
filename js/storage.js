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
      avatar: './public/assets/images/profile-stella.png',
      online: true,
      peeking: false,
      bg: '#141414',
    },
    {
      id: 'hendrix',
      name: 'Hendrix',
      avatar: './public/assets/images/profile-hendrix.png',
      online: true,
      peeking: false,
      bg: '#141414',
    },
    {
      id: 'laurie',
      name: 'Laurie',
      avatar: './public/assets/images/profile-laurie.png',
      online: false,
      peeking: false,
      bg: '#141414',
    },
    {
      id: 'theo',
      name: 'Theo',
      avatar: './public/assets/images/profile-baby.png',
      online: false,
      peeking: true,
      bg: 'linear-gradient(180deg, #1b3a46 0%, #0d1d24 100%)',
    },
    {
      id: 'milo',
      name: 'Milo',
      avatar: './public/assets/images/profile-hat.png',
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
    return {};
  }

  var LEGACY_MOCK_IDS = { witcher: true, stocks: true, interior: true };

  function sanitizeImageUrl(url) {
    if (StreamFlix.Normalizer && StreamFlix.Normalizer.cleanImageUrl) {
      return StreamFlix.Normalizer.cleanImageUrl(url);
    }
    if (!url || typeof url !== 'string') return '';
    if (/(?:^|\/)(?:witcher-bg|geralt-popout|cw-witcher|cw-stocks|cw-interior|ep-witcher-1)\.png(?:$|\?)/i.test(url)) {
      return '';
    }
    return url;
  }

  function sanitizeCachedEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    if (LEGACY_MOCK_IDS[entry.id] && (!entry.url || /the-witcher-s04/i.test(entry.url) && entry.poster && /witcher-bg/i.test(entry.poster))) {
      return null;
    }
    if (LEGACY_MOCK_IDS[entry.id] && !entry.url) return null;
    entry.poster = sanitizeImageUrl(entry.poster);
    entry.bg = sanitizeImageUrl(entry.bg);
    if (entry.thumb !== undefined) entry.thumb = sanitizeImageUrl(entry.thumb);
    return entry;
  }

  function loadWatchMap(profileKey) {
    var key = WATCH_PREFIX + (profileKey || 'default');
    var parsed = readJson(key, null);
    if (parsed && typeof parsed === 'object') {
      var changed = false;
      Object.keys(parsed).forEach(function (id) {
        var entry = parsed[id];
        if (!entry || (LEGACY_MOCK_IDS[id] && (!entry.url || !entry.poster || /witcher-bg|cw-witcher|cw-stocks|cw-interior/i.test(entry.poster + (entry.thumb || ''))))) {
          delete parsed[id];
          changed = true;
          return;
        }
        var cleanPoster = sanitizeImageUrl(entry.poster);
        var cleanBg = sanitizeImageUrl(entry.bg);
        var cleanThumb = sanitizeImageUrl(entry.thumb);
        if (cleanPoster !== entry.poster || cleanBg !== entry.bg || cleanThumb !== entry.thumb) {
          entry.poster = cleanPoster;
          entry.bg = cleanBg;
          entry.thumb = cleanThumb;
          changed = true;
        }
      });
      if (changed) writeJson(key, parsed);
      return parsed;
    }
    return {};
  }

  function persistWatchMap(profileKey, watchMap) {
    var key = WATCH_PREFIX + (profileKey || 'default');
    writeJson(key, watchMap);
  }

  function loadSavedSet(profileKey) {
    var key = SAVED_PREFIX + (profileKey || 'default');
    var arr = readJson(key, null);
    if (!Array.isArray(arr)) return new Set();
    var filtered = arr.filter(function (id) {
      return !LEGACY_MOCK_IDS[id];
    });
    if (filtered.length !== arr.length) {
      writeJson(key, filtered);
    }
    return new Set(filtered);
  }

  function persistSavedSet(profileKey, savedSet) {
    var key = SAVED_PREFIX + (profileKey || 'default');
    writeJson(key, Array.from(savedSet));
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

  function cacheTitleSnapshot(item) {
    if (!item || !item.id) return;
    var cache = readJson(STORAGE_TITLE_CACHE, {});
    if (!cache || typeof cache !== 'object') cache = {};
    var prev = cache[item.id] || {};
    var compactedSeasons = compactSeasonDownloads(item._seasonDownloads) || prev._seasonDownloads;
    cache[item.id] = {
      id: item.id,
      cleanTitle: item.cleanTitle || prev.cleanTitle,
      displayTitle: item.displayTitle || prev.displayTitle,
      kicker: item.kicker || prev.kicker,
      poster: sanitizeImageUrl(item.poster) || sanitizeImageUrl(prev.poster),
      bg: sanitizeImageUrl(item.bg) || sanitizeImageUrl(prev.bg),
      url: item.url || prev.url,
      year: item.year || prev.year || null,
      mediaType: item.mediaType || prev.mediaType,
      seasonNumber: item.seasonNumber || prev.seasonNumber,
      availableSeasons: item.availableSeasons || prev.availableSeasons,
      seasonUrls: item.seasonUrls || prev.seasonUrls,
      altUrls: item.altUrls || prev.altUrls,
      sourcesList: item.sourcesList || prev.sourcesList,
      seasonInfo: item.seasonInfo || prev.seasonInfo,
      category: item.category || prev.category,
      genres: item.genres || prev.genres,
      synopsis: item.synopsis || prev.synopsis,
      match: item.match || prev.match,
      rating: item.rating || prev.rating,
      seasonsLabel: item.seasonsLabel || prev.seasonsLabel,
      _seasonDownloads: compactedSeasons,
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
    return cache && cache[id] ? sanitizeCachedEntry(cache[id]) : null;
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

  function lookupCachedTitleByUrl(url) {
    var target = normalizeUrlPath(url);
    if (!target) return null;
    var cache = readJson(STORAGE_TITLE_CACHE, {});
    if (!cache || typeof cache !== 'object') return null;
    var list = Object.values(cache);
    for (var i = 0; i < list.length; i++) {
      var it = sanitizeCachedEntry(list[i]);
      if (!it) continue;
      if (normalizeUrlPath(it.url) === target) return it;
      if (it.seasonUrls && typeof it.seasonUrls === 'object') {
        var sKeys = Object.keys(it.seasonUrls);
        for (var j = 0; j < sKeys.length; j++) {
          var entries = it.seasonUrls[sKeys[j]] || [];
          for (var k = 0; k < entries.length; k++) {
            if (normalizeUrlPath(entries[k] && entries[k].url) === target) return it;
          }
        }
      }
    }
    return null;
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
        : (item.year ? item.year + ' Film' : 'Film'));

    var epProgressMap = Object.assign({}, prev.episodes || {});
    epProgressMap['s' + epSeason + '-e' + epIdx] = pct;

    var rec = {
      id: item.id,
      cleanTitle: item.cleanTitle || prev.cleanTitle || item.id,
      displayTitle: item.displayTitle || prev.displayTitle || (item.cleanTitle || '').toUpperCase(),
      kicker: item.kicker || prev.kicker || (item.mediaType === 'series' ? 'SERIES' : 'FILM'),
      thumb: sanitizeImageUrl(prev.thumb) || sanitizeImageUrl(item.poster),
      poster: sanitizeImageUrl(item.poster) || sanitizeImageUrl(prev.poster),
      bg: sanitizeImageUrl(item.bg) || sanitizeImageUrl(prev.bg),
      url: item.url || prev.url,
      year: item.year || prev.year || null,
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
    lookupCachedTitleByUrl: lookupCachedTitleByUrl,
  };
})(window);
