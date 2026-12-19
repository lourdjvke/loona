/**
 * Pure Vanilla JS Helper: Viewer Identity, Levity DB Sync, Per-User Watch History,
 * Saved List & Title Snapshots
 */
(function (root) {
  'use strict';
  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});

  var ACTIVE_PROFILE_KEY = 'sf_active_profile';
  var VIEWER_PROFILE_KEY = 'loona_viewer_profile_v2';
  var SAVED_MAP_PREFIX = 'sf_saved_set_';
  var WATCH_MAP_PREFIX = 'sf_watch_map_';
  var SNAPSHOT_MAP_KEY = 'sf_title_snapshots_v2';

  var DEFAULT_AVATAR = './public/assets/images/avatar-bw.png';
  var DEFAULT_PROFILES = [
    {
      id: 'viewer-main',
      name: 'You',
      avatar: DEFAULT_AVATAR,
      bg: '#141414',
      online: true,
      peeking: false,
    },
  ];

  function createDeviceViewerId() {
    return 'viewer_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function getViewerProfile() {
    try {
      var raw = root.localStorage ? root.localStorage.getItem(VIEWER_PROFILE_KEY) : null;
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.name) {
          return {
            id: parsed.id || 'viewer_default',
            profileKey: 'viewer-main',
            name: String(parsed.name).trim() || 'You',
            avatar: parsed.avatar || DEFAULT_AVATAR,
            updatedAt: parsed.updatedAt || Date.now(),
          };
        }
      }
    } catch (_) {}
    var created = {
      id: createDeviceViewerId(),
      profileKey: 'viewer-main',
      name: 'You',
      avatar: DEFAULT_AVATAR,
      updatedAt: Date.now(),
    };
    try {
      if (root.localStorage) {
        root.localStorage.setItem(VIEWER_PROFILE_KEY, JSON.stringify(created));
      }
    } catch (_) {}
    return created;
  }

  function saveViewerProfile(viewer) {
    var next = {
      id: (viewer && viewer.id) || getViewerProfile().id,
      profileKey: 'viewer-main',
      name: String((viewer && viewer.name) || 'You').trim().slice(0, 32) || 'You',
      avatar: (viewer && viewer.avatar) || DEFAULT_AVATAR,
      updatedAt: Date.now(),
    };
    try {
      if (root.localStorage) {
        root.localStorage.setItem(VIEWER_PROFILE_KEY, JSON.stringify(next));
      }
    } catch (_) {}
    syncPrefsToLevity({ viewer: next });
    return next;
  }

  var PROFILES_LIST_KEY = "sf_profiles_v2";
  function loadProfiles() {
    try {
      if (root.localStorage) {
        var raw = root.localStorage.getItem(PROFILES_LIST_KEY);
        if (raw) {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr) && arr.length > 0) return arr;
        }
      }
    } catch (_) {}
    var viewer = getViewerProfile();
    if (viewer && viewer.name && viewer.name !== "You") {
      return [{ id: viewer.profileKey || "viewer-main", name: viewer.name, avatar: viewer.avatar || DEFAULT_AVATAR, bg: "#141414", online: true, peeking: false }];
    }
    return [];
  }
  function saveProfiles(profiles) {
    var list = Array.isArray(profiles) ? profiles.filter(function (p) { return p && p.name; }) : [];
    try {
      if (root.localStorage) {
        root.localStorage.setItem(PROFILES_LIST_KEY, JSON.stringify(list));
      }
    } catch (_) {}
    if (list.length > 0) {
      var activeId = getActiveProfileId();
      var chosen = list.find(function (p) { return p.id === activeId; }) || list[0];
      saveViewerProfile({ id: chosen.id, name: chosen.name, avatar: chosen.avatar || DEFAULT_AVATAR });
    }
  }
  function getActiveProfileId() {
    try {
      if (root.localStorage) {
        return root.localStorage.getItem(ACTIVE_PROFILE_KEY) || "viewer-main";
      }
    } catch (_) {}
    return "viewer-main";
  }
  function setActiveProfileId(id) {
    var clean = String(id || "viewer-main");
    try {
      if (root.localStorage) root.localStorage.setItem(ACTIVE_PROFILE_KEY, clean);
    } catch (_) {}
    var list = loadProfiles();
    var hit = list.find(function (p) { return p.id === clean; });
    if (hit) {
      try {
        root.localStorage.setItem(VIEWER_PROFILE_KEY, JSON.stringify({
          id: hit.id,
          profileKey: hit.id,
          name: hit.name,
          avatar: hit.avatar || DEFAULT_AVATAR,
          updatedAt: Date.now()
        }));
      } catch (_) {}
    }
    return clean;
  }
  function getProfileAvatar() {
    var list = loadProfiles();
    var activeId = getActiveProfileId();
    var hit = list.find(function (p) { return p.id === activeId; });
    return (hit && hit.avatar) || getViewerProfile().avatar || DEFAULT_AVATAR;
  }

  function getLevityEndpoint(docPath) {
    var cfg = root.StreamFlix.MachConfig && root.StreamFlix.MachConfig.CONFIG.levity;
    if (!cfg) return null;
    return {
      url: cfg.projectBaseUrl + '/db/' + docPath.replace(/^\/+/, ''),
      clientKey: cfg.clientKey,
    };
  }

  var levityTimer = null;
  var pendingLevityPatch = {};
  function syncPrefsToLevity(partial) {
    if (partial && typeof partial === 'object') {
      Object.assign(pendingLevityPatch, partial);
    }
    if (levityTimer) root.clearTimeout(levityTimer);
    levityTimer = root.setTimeout(async function () {
      levityTimer = null;
      if (root.navigator && root.navigator.onLine === false) return;
      var viewer = getViewerProfile();
      var ep = getLevityEndpoint('viewers/' + encodeURIComponent(viewer.id));
      if (!ep) return;
      var payload = Object.assign(
        {
          id: viewer.id,
          name: viewer.name,
          avatar: viewer.avatar,
          updatedAt: Date.now(),
        },
        pendingLevityPatch
      );
      pendingLevityPatch = {};
      try {
        await fetch(ep.url, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-Client-Key': ep.clientKey,
          },
          body: JSON.stringify(payload),
        });
      } catch (_) {}
    }, 650);
  }

  async function pullViewerFromLevity() {
    if (root.navigator && root.navigator.onLine === false) return null;
    var viewer = getViewerProfile();
    var ep = getLevityEndpoint('viewers/' + encodeURIComponent(viewer.id));
    if (!ep) return null;
    try {
      var res = await fetch(ep.url, {
        headers: { 'X-Client-Key': ep.clientKey },
      });
      if (!res.ok) return null;
      var doc = await res.json();
      if (doc && doc.name) {
        var merged = {
          id: viewer.id,
          profileKey: 'viewer-main',
          name: doc.name,
          avatar: doc.avatar || viewer.avatar,
          updatedAt: doc.updatedAt || Date.now(),
        };
        try {
          if (root.localStorage) {
            root.localStorage.setItem(VIEWER_PROFILE_KEY, JSON.stringify(merged));
          }
        } catch (_) {}
        return merged;
      }
    } catch (_) {}
    return null;
  }

  function loadWatchMap(profileKey) {
    var key = profileKey || getActiveProfileId() || 'viewer-main';
    var map = {};
    try {
      var raw =
        (root.localStorage && root.localStorage.getItem(WATCH_MAP_PREFIX + key)) ||
        (root.localStorage && root.localStorage.getItem(WATCH_MAP_PREFIX + 'default')) ||
        (root.sessionStorage && root.sessionStorage.getItem(WATCH_MAP_PREFIX + key));
      if (raw) map = JSON.parse(raw) || {};
    } catch (_) {
      map = {};
    }
    return map;
  }

  function persistWatchMap(profileKey, watchMap) {
    var key = profileKey || getActiveProfileId() || 'viewer-main';
    try {
      var json = JSON.stringify(watchMap || {});
      if (root.localStorage) root.localStorage.setItem(WATCH_MAP_PREFIX + key, json);
      if (root.sessionStorage) root.sessionStorage.setItem(WATCH_MAP_PREFIX + key, json);
    } catch (_) {}
    syncPrefsToLevity({ watchHistoryCount: Object.keys(watchMap || {}).length });
  }

  function loadSavedSet(profileKey) {
    var key = profileKey || getActiveProfileId() || 'viewer-main';
    var arr = [];
    try {
      var raw =
        (root.localStorage && root.localStorage.getItem(SAVED_MAP_PREFIX + key)) ||
        (root.localStorage && root.localStorage.getItem(SAVED_MAP_PREFIX + 'default')) ||
        (root.sessionStorage && root.sessionStorage.getItem(SAVED_MAP_PREFIX + key));
      if (raw) arr = JSON.parse(raw) || [];
    } catch (_) {
      arr = [];
    }
    return new Set(Array.isArray(arr) ? arr : []);
  }

  function persistSavedSet(profileKey, savedSet) {
    var key = profileKey || getActiveProfileId() || 'viewer-main';
    var arr = Array.from(savedSet || []);
    try {
      var json = JSON.stringify(arr);
      if (root.localStorage) root.localStorage.setItem(SAVED_MAP_PREFIX + key, json);
      if (root.sessionStorage) root.sessionStorage.setItem(SAVED_MAP_PREFIX + key, json);
    } catch (_) {}
    syncPrefsToLevity({ savedIds: arr.slice(0, 60) });
  }

  function loadSnapshotMap() {
    var map = {};
    try {
      var raw =
        (root.localStorage && root.localStorage.getItem(SNAPSHOT_MAP_KEY)) ||
        (root.sessionStorage && root.sessionStorage.getItem(SNAPSHOT_MAP_KEY));
      if (raw) map = JSON.parse(raw) || {};
    } catch (_) {
      map = {};
    }
    return map;
  }

  function persistSnapshotMap(map) {
    try {
      var keys = Object.keys(map || {});
      if (keys.length > 90) {
        keys
          .sort(function (a, b) {
            return (map[a].updatedAt || 0) - (map[b].updatedAt || 0);
          })
          .slice(0, keys.length - 90)
          .forEach(function (k) {
            delete map[k];
          });
      }
      var json = JSON.stringify(map);
      if (root.localStorage) root.localStorage.setItem(SNAPSHOT_MAP_KEY, json);
    } catch (_) {}
  }

  function cacheTitleSnapshot(item) {
    if (!item || !item.id) return;
    var map = loadSnapshotMap();
    var prev = map[item.id] || {};
    var Normalizer = root.StreamFlix.Normalizer;
    var cleanPoster = Normalizer && Normalizer.cleanImageUrl ? Normalizer.cleanImageUrl(item.poster) : item.poster;
    var cleanBg = Normalizer && Normalizer.cleanImageUrl ? Normalizer.cleanImageUrl(item.bg) : item.bg;
    map[item.id] = Object.assign({}, prev, {
      id: item.id,
      cleanTitle: item.cleanTitle || prev.cleanTitle || '',
      displayTitle: item.displayTitle || prev.displayTitle || '',
      kicker: item.kicker || prev.kicker || 'FILM',
      mediaType: item.mediaType || prev.mediaType || 'movie',
      year: item.year || prev.year || null,
      poster: cleanPoster || prev.poster || '',
      bg: cleanBg || prev.bg || cleanPoster || '',
      synopsis: item.synopsis || prev.synopsis || '',
      genres: item.genres || prev.genres,
      seasonsLabel: item.seasonsLabel || prev.seasonsLabel || '',
      availableSeasons: item.availableSeasons || prev.availableSeasons,
      seasonUrls: item.seasonUrls || prev.seasonUrls,
      rating: item.rating || prev.rating || '',
      match: item.match || prev.match || '',
      url: item.url || prev.url || '',
      source: item.source || prev.source,
      sourceName: item.sourceName || prev.sourceName,
      _seasonDownloads: item._seasonDownloads || prev._seasonDownloads,
      updatedAt: Date.now(),
    });
    persistSnapshotMap(map);
  }

  function lookupCachedTitle(id) {
    if (!id) return null;
    var map = loadSnapshotMap();
    return map[id] || null;
  }

  function lookupCachedTitleByUrl(url) {
    if (!url) return null;
    var cleanTarget = String(url).split('?')[0].replace(/\/+$/, '').toLowerCase();
    var map = loadSnapshotMap();
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      var item = map[keys[i]];
      if (item && item.url && String(item.url).split('?')[0].replace(/\/+$/, '').toLowerCase() === cleanTarget) {
        return item;
      }
    }
    return null;
  }

  function recordWatchProgress(profileKey, item, opts) {
    if (!item || !item.id) return null;
    var watchMap = loadWatchMap(profileKey);
    var prev = watchMap[item.id] || {};
    var o = opts || {};
    var clamp = root.StreamFlix.Normalizer ? root.StreamFlix.Normalizer.clampPercent : function (x) { return Number(x) || 0; };
    var pct = clamp(o.percent !== undefined ? o.percent : prev.percent || 0);
    var epMap = Object.assign({}, prev.episodes || {});
    var seasonNum = o.season || prev.season || 1;
    var epIdx = o.episodeIndex !== undefined ? o.episodeIndex : prev.episodeIndex || 0;
    var epKey = 's' + seasonNum + '-e' + epIdx;
    epMap[epKey] = pct;

    var rec = {
      id: item.id,
      title: item.cleanTitle || prev.title || 'Untitled',
      poster: item.poster || prev.poster || '',
      bg: item.bg || item.poster || prev.bg || '',
      url: item.url || prev.url || '',
      mediaType: item.mediaType || prev.mediaType || 'movie',
      season: seasonNum,
      episodeIndex: epIdx,
      episodeLabel: o.episodeLabel || prev.episodeLabel || 'S' + seasonNum + ' • E' + (epIdx + 1),
      percent: pct,
      episodes: epMap,
      durationSec: o.durationSec || prev.durationSec || 900,
      updatedAt: Date.now(),
    };
    watchMap[item.id] = rec;
    cacheTitleSnapshot(item);
    persistWatchMap(profileKey, watchMap);
    return { watchMap: watchMap, record: rec };
  }

  StreamFlix.Storage = {
    DEFAULT_PROFILES: DEFAULT_PROFILES,
    getViewerProfile: getViewerProfile,
    saveViewerProfile: saveViewerProfile,
    pullViewerFromLevity: pullViewerFromLevity,
    syncPrefsToLevity: syncPrefsToLevity,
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
