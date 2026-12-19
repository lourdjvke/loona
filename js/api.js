/**
 * Pure Vanilla JS Helper: Direct Client-Side Static API Resolver with Persistent TTL Caching,
 * Christmas 2026 Movie & Animation Aggregator, Multi-Season Discovery & Probe
 */
(function (root) {
  'use strict';
  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});
  var API_BASE = 'https://movies-worker.codalchemy.workers.dev';
  var PERSISTENT_CACHE_PREFIX = 'loona_api_cache_v3_';
  var CACHE_INDEX_KEY = 'loona_api_cache_index_v3';

  var TTL_FEED_MS = 30 * 60 * 1000;        // 30 minutes
  var TTL_HOLIDAY_MS = 45 * 60 * 1000;     // 45 minutes
  var TTL_SPOTLIGHT_MS = 45 * 60 * 1000;   // 45 minutes
  var TTL_SEARCH_MS = 20 * 60 * 1000;      // 20 minutes
  var TTL_DETAIL_MS = 60 * 60 * 1000;      // 60 minutes

  var feedCache = new Map();
  var searchCache = new Map();
  var detailCache = new Map();
  var probedSizes = new Map();
  var itemRegistry = new Map();

  function readPersistentCache(key) {
    try {
      if (!root.localStorage) return null;
      var raw = root.localStorage.getItem(PERSISTENT_CACHE_PREFIX + key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.data) return null;
      var now = Date.now();
      var expiresAt = parsed.expiresAt || (parsed.ts ? parsed.ts + TTL_FEED_MS : 0);
      return {
        data: parsed.data,
        ts: parsed.ts || 0,
        expiresAt: expiresAt,
        isFresh: expiresAt > now,
      };
    } catch (_) {}
    return null;
  }

  function writePersistentCache(key, data, ttlMs) {
    try {
      if (!root.localStorage) return;
      var now = Date.now();
      var fullKey = PERSISTENT_CACHE_PREFIX + key;
      root.localStorage.setItem(
        fullKey,
        JSON.stringify({ ts: now, expiresAt: now + (ttlMs || TTL_FEED_MS), data: data })
      );
      var idx = [];
      try {
        idx = JSON.parse(root.localStorage.getItem(CACHE_INDEX_KEY) || '[]') || [];
      } catch (_) {
        idx = [];
      }
      idx = idx.filter(function (k) { return k !== key; });
      idx.unshift(key);
      if (idx.length > 48) {
        idx.slice(48).forEach(function (evictKey) {
          try { root.localStorage.removeItem(PERSISTENT_CACHE_PREFIX + evictKey); } catch (_) {}
        });
        idx = idx.slice(0, 48);
      }
      root.localStorage.setItem(CACHE_INDEX_KEY, JSON.stringify(idx));
    } catch (_) {}
  }

  function clearCatalogCache() {
    try {
      feedCache.clear();
      searchCache.clear();
      detailCache.clear();
      if (!root.localStorage) return 0;
      var removed = 0;
      Object.keys(root.localStorage).forEach(function (k) {
        if (k.indexOf(PERSISTENT_CACHE_PREFIX) === 0 || k === CACHE_INDEX_KEY) {
          root.localStorage.removeItem(k);
          removed++;
        }
      });
      return removed;
    } catch (_) {
      return 0;
    }
  }

  function getCacheStats() {
    try {
      var idx = JSON.parse((root.localStorage && root.localStorage.getItem(CACHE_INDEX_KEY)) || '[]') || [];
      var freshCount = 0;
      idx.forEach(function (k) {
        var hit = readPersistentCache(k);
        if (hit && hit.isFresh) freshCount++;
      });
      return { totalEntries: idx.length, freshEntries: freshCount };
    } catch (_) {
      return { totalEntries: 0, freshEntries: 0 };
    }
  }

  function toProxiedStreamUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    if (rawUrl.indexOf('/api/stream?url=') !== -1) return rawUrl;
    if (rawUrl.indexOf('/__mach_') !== -1 || rawUrl.indexOf('blob:') === 0) return rawUrl;
    if (rawUrl.startsWith('./') || (rawUrl.startsWith('/') && !rawUrl.startsWith('/api'))) {
      return rawUrl;
    }
    var targetUrl = rawUrl;
    if (rawUrl.startsWith('/')) {
      targetUrl = API_BASE + rawUrl;
    }
    return API_BASE + '/api/stream?url=' + encodeURIComponent(targetUrl);
  }

  function sortDownloadsQuality(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter(function (dl) {
        return dl && (dl.url || dl.watch_url || dl.stream_url);
      })
      .map(function (dl) {
        var rawStream = dl.stream_url || dl.watch_url || dl.url;
        var proxiedStream = toProxiedStreamUrl(rawStream);
        return Object.assign({}, dl, {
          rawStreamUrl: rawStream,
          streamUrl: proxiedStream,
          downloadUrl: dl.url || dl.watch_url,
        });
      });
  }

  function scoreSearchRelevance(item, query) {
    var qNorm = String(query || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    var qCompact = qNorm.replace(/\s+/g, '');
    var titleLow = String(item.cleanTitle || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    var titleCompact = titleLow.replace(/\s+/g, '');
    if (titleCompact === qCompact) return 100;
    if (titleCompact.indexOf(qCompact) === 0) return 90;
    if (titleCompact.indexOf(qCompact) !== -1) return 80;
    var tokens = qNorm.split(' ').filter(function (t) { return t.length >= 2; });
    if (tokens.length > 0) {
      var hits = tokens.filter(function (tok) { return titleLow.indexOf(tok) !== -1; }).length;
      if (hits === tokens.length) return 70;
      if (hits > 0) return 30 + hits * 10;
    }
    return 0;
  }

  function hydrateItems(list) {
    var Storage = StreamFlix.Storage;
    (list || []).forEach(function (it) {
      if (it && it.id) {
        itemRegistry.set(it.id, it);
        if (Storage) Storage.cacheTitleSnapshot(it);
      }
    });
  }

  async function fetchFeedFresh(categorySlug) {
    var Normalizer = StreamFlix.Normalizer;
    var endpoint =
      categorySlug === 'latest'
        ? API_BASE + '/api/feed/latest?source=all'
        : API_BASE + '/api/feed/category/' + encodeURIComponent(categorySlug) + '?source=all';
    var res = await fetch(endpoint);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var data = await res.json();
    var rawList = Array.isArray(data.results) ? data.results : [];
    var normalized = Normalizer.deduplicateItems(
      rawList.map(function (r) {
        return Normalizer.normalizeMediaItem(r, categorySlug);
      })
    );
    hydrateItems(normalized);
    feedCache.set(categorySlug, normalized);
    writePersistentCache('feed_' + categorySlug, normalized, TTL_FEED_MS);
    return normalized;
  }

  async function fetchFeed(categorySlug, opts) {
    var force = opts && opts.force;
    if (!force && feedCache.has(categorySlug)) {
      return feedCache.get(categorySlug);
    }
    var hit = !force ? readPersistentCache('feed_' + categorySlug) : null;
    if (hit && Array.isArray(hit.data) && hit.data.length > 0) {
      hydrateItems(hit.data);
      feedCache.set(categorySlug, hit.data);
      if (hit.isFresh || (root.navigator && root.navigator.onLine === false)) {
        return hit.data;
      }
      // Stale-while-revalidate: refresh quietly in background
      fetchFeedFresh(categorySlug).catch(function () {});
      return hit.data;
    }
    return fetchFeedFresh(categorySlug);
  }

  async function searchCatalog(query) {
    var q = String(query || '').trim();
    if (!q) return [];
    var cacheKey = q.toLowerCase();
    if (searchCache.has(cacheKey)) {
      return searchCache.get(cacheKey);
    }
    var diskHit = readPersistentCache('search_' + cacheKey.replace(/[^a-z0-9]+/g, '_'));
    if (diskHit && Array.isArray(diskHit.data) && (diskHit.isFresh || (root.navigator && root.navigator.onLine === false))) {
      hydrateItems(diskHit.data);
      searchCache.set(cacheKey, diskHit.data);
      return diskHit.data;
    }

    var Normalizer = StreamFlix.Normalizer;
    var res = await fetch(
      API_BASE + '/api/search?query=' + encodeURIComponent(q) + '&source=all'
    );
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var data = await res.json();
    var rawList = Array.isArray(data.results) ? data.results : [];
    var normalizedList = rawList.map(function (r) {
      return Normalizer.normalizeMediaItem(r, 'search');
    });

    var seriesGroups = new Map();
    normalizedList.forEach(function (it) {
      var baseKey = it.cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (!seriesGroups.has(baseKey)) seriesGroups.set(baseKey, []);
      seriesGroups.get(baseKey).push(it);
    });
    seriesGroups.forEach(function (group) {
      if (group.length > 1) {
        var allSeasons = new Set();
        var allSeasonUrls = {};
        group.forEach(function (member) {
          var sNum = member.seasonNumber || 1;
          allSeasons.add(sNum);
          if (member.url) {
            allSeasonUrls[sNum] = allSeasonUrls[sNum] || [];
            allSeasonUrls[sNum].push({
              seasonNumber: sNum,
              url: member.url,
              source: member.source,
              sourceName: member.sourceName,
              year: member.year,
            });
          }
        });
        var sortedS = Array.from(allSeasons).sort(function (a, b) { return a - b; });
        group.forEach(function (member) {
          member.availableSeasons = sortedS;
          member.seasonUrls = Object.assign({}, member.seasonUrls, allSeasonUrls);
          if (sortedS.length > 1) member.seasonsLabel = sortedS.length + ' Seasons';
        });
      }
    });

    var seen = new Set();
    var results = [];
    normalizedList.forEach(function (it) {
      var uniq = it.cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '') + '-s' + (it.seasonNumber || 1) + '-src' + it.source;
      if (!seen.has(uniq)) {
        seen.add(uniq);
        results.push(it);
      }
    });
    results.sort(function (a, b) {
      return scoreSearchRelevance(b, q) - scoreSearchRelevance(a, q);
    });
    hydrateItems(results);
    searchCache.set(cacheKey, results);
    writePersistentCache('search_' + cacheKey.replace(/[^a-z0-9]+/g, '_'), results, TTL_SEARCH_MS);
    return results;
  }

  /**
   * Curated Christmas 2026 Slider Aggregator:
   * Pulls live API feeds ('christmas', 'christmas-movies') + targeted 2026 Christmas & Animation queries,
   * prioritizing 2026 releases and animated holiday classics.
   */
  async function fetchChristmas2026(opts) {
    var force = opts && opts.force;
    var cacheKey = 'christmas_2026_curated';
    var hit = !force ? readPersistentCache(cacheKey) : null;
    if (hit && Array.isArray(hit.data) && hit.data.length > 0 && (hit.isFresh || (root.navigator && root.navigator.onLine === false))) {
      hydrateItems(hit.data);
      return hit.data;
    }

    var Normalizer = StreamFlix.Normalizer;
    var queries = [
      'christmas 2026',
      'christmas',
      'grinch',
      'klaus',
      'santa',
    ];
    var settled = await Promise.allSettled([
      fetchFeed('christmas').catch(function () { return []; }),
      fetchFeed('christmas-movies').catch(function () { return []; }),
      fetchFeed('animation').catch(function () { return []; }),
      searchCatalog(queries[0]).catch(function () { return []; }),
      searchCatalog(queries[1]).catch(function () { return []; }),
      searchCatalog(queries[2]).catch(function () { return []; }),
      searchCatalog(queries[3]).catch(function () { return []; }),
    ]);

    var pool = [];
    for (var i = 0; i < settled.length; i++) {
      if (settled[i].status !== 'fulfilled' || !Array.isArray(settled[i].value)) continue;
      if (i === 2) {
        // Only holiday/winter items from general animation feed
        settled[i].value.forEach(function (it) {
          var t = String(it.cleanTitle || '').toLowerCase();
          if (/christmas|santa|grinch|klaus|snow|holiday|winter|elf|reindeer|scrooge/i.test(t)) {
            pool.push(it);
          }
        });
      } else {
        settled[i].value.forEach(function (it) {
          var t = String(it.cleanTitle || '').toLowerCase();
          // Exclude unrelated results that leaked from loose search matches
          if (i >= 5 && !/christmas|santa|grinch|klaus|holiday|winter|scrooge|snow|nutcracker/i.test(t)) return;
          pool.push(it);
        });
      }
    }

    var deduped = Normalizer.deduplicateItems(pool);
    deduped.sort(function (a, b) {
      var aTitle = String(a.cleanTitle || '').toLowerCase();
      var bTitle = String(b.cleanTitle || '').toLowerCase();
      var aScore = (Number(a.year) === 2026 ? 200 : Number(a.year) === 2025 ? 100 : 0) +
        (/christmas|santa|grinch|klaus|wimpy kid/i.test(aTitle) ? 50 : 0) +
        (/animation|animated|wimpy|grinch|klaus|polar/i.test(aTitle + ' ' + (a.genres || []).join(' ')) ? 25 : 0);
      var bScore = (Number(b.year) === 2026 ? 200 : Number(b.year) === 2025 ? 100 : 0) +
        (/christmas|santa|grinch|klaus|wimpy kid/i.test(bTitle) ? 50 : 0) +
        (/animation|animated|wimpy|grinch|klaus|polar/i.test(bTitle + ' ' + (b.genres || []).join(' ')) ? 25 : 0);
      return bScore - aScore || (Number(b.year) || 0) - (Number(a.year) || 0);
    });

    if (deduped.length > 0) {
      hydrateItems(deduped);
      writePersistentCache(cacheKey, deduped, TTL_HOLIDAY_MS);
    } else if (hit && Array.isArray(hit.data)) {
      return hit.data;
    }
    return deduped;
  }

  async function fetchHeroSpotlightByQueries(titles) {
    var cacheKey = 'hero_spotlight_v4';
    var cached = readPersistentCache(cacheKey);
    if (cached && Array.isArray(cached.data) && cached.data.length >= 4 && (cached.isFresh || (root.navigator && root.navigator.onLine === false))) {
      hydrateItems(cached.data);
      return cached.data;
    }
    var Normalizer = StreamFlix.Normalizer;
    var resolved = await Promise.all(
      titles.map(async function (q) {
        try {
          var res = await fetch(
            API_BASE + '/api/search?query=' + encodeURIComponent(q) + '&source=all'
          );
          if (!res.ok) return null;
          var data = await res.json();
          var rows = Array.isArray(data.results) ? data.results : [];
          if (rows.length === 0) return null;
          var normalized = Normalizer.deduplicateItems(
            rows.map(function (r) {
              return Normalizer.normalizeMediaItem(r, 'spotlight');
            })
          );
          normalized.sort(function (a, b) {
            return scoreSearchRelevance(b, q) - scoreSearchRelevance(a, q);
          });
          var best = normalized[0];
          if (!best) return null;
          hydrateItems([best]);
          return best;
        } catch (_) {
          return null;
        }
      })
    );
    var cleanList = resolved.filter(Boolean);
    if (cleanList.length > 0) {
      writePersistentCache(cacheKey, cleanList, TTL_SPOTLIGHT_MS);
    } else if (cached && Array.isArray(cached.data)) {
      return cached.data;
    }
    return cleanList;
  }

  async function discoverSeriesSeasons(item) {
    if (!item || !item.cleanTitle || item.seasons) return item;
    if (item._seasonsDiscovered) return item;
    item._seasonsDiscovered = true;
    try {
      var Normalizer = StreamFlix.Normalizer;
      var matches = await searchCatalog(item.cleanTitle);
      var key =
        item.dedupeKey ||
        String(item.cleanTitle || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
      matches.forEach(function (candidate) {
        if (candidate.dedupeKey === key) {
          Normalizer.mergeSeasonEntry(item, candidate);
        }
      });
    } catch (_) {}
    return item;
  }

  async function fetchSeasonDownloads(item, seasonNumber) {
    if (!item) return null;
    var Normalizer = StreamFlix.Normalizer;
    var sNum = seasonNumber || item.seasonNumber || 1;
    var cacheKey = item.id + '::s' + sNum;
    if (detailCache.has(cacheKey)) {
      return detailCache.get(cacheKey);
    }
    var diskDet = readPersistentCache('det_' + cacheKey.replace(/[^a-z0-9]+/gi, '_'));
    if (diskDet && diskDet.data && (diskDet.isFresh || (root.navigator && root.navigator.onLine === false))) {
      detailCache.set(cacheKey, diskDet.data);
      return diskDet.data;
    }

    var seasonEntries =
      item.seasonUrls && Array.isArray(item.seasonUrls[sNum]) ? item.seasonUrls[sNum] : [];
    var urlsToTry = seasonEntries
      .map(function (e) { return { url: e.url, source: e.source }; })
      .concat(
        item.url && (!seasonEntries.length || seasonEntries[0].url !== item.url)
          ? [{ url: item.url, source: item.source }]
          : []
      )
      .concat(
        (item.altUrls || []).filter(function (a) {
          return a.url && (!a.seasonNumber || a.seasonNumber === sNum);
        })
      );

    var seenUrl = new Set();
    urlsToTry = urlsToTry.filter(function (c) {
      if (!c || !c.url || seenUrl.has(c.url)) return false;
      seenUrl.add(c.url);
      return true;
    });

    var bestDetail = null;
    for (var i = 0; i < Math.min(4, urlsToTry.length); i++) {
      var candidate = urlsToTry[i];
      try {
        var res = await fetch(API_BASE + candidate.url);
        if (!res.ok) continue;
        var det = await res.json();
        if (!det || /Page not found/i.test(det.title || '')) continue;
        var cleanSyn = !Normalizer.isGarbageSynopsis(det.synopsis)
          ? Normalizer.decodeEntities(det.synopsis)
          : null;
        var validDls = sortDownloadsQuality(det.downloads || []);
        var rawDls = validDls.length > 0 ? validDls : Array.isArray(det.downloads) ? det.downloads : [];
        if (!bestDetail) {
          bestDetail = {
            synopsis: cleanSyn,
            downloads: rawDls,
            poster: det.poster || item.poster,
            year: det.year || item.year,
            seasonNumber: sNum,
          };
        } else {
          if (!bestDetail.synopsis && cleanSyn) bestDetail.synopsis = cleanSyn;
          if (bestDetail.downloads.length === 0 && rawDls.length > 0) bestDetail.downloads = rawDls;
        }
        if (bestDetail.synopsis && bestDetail.downloads.length > 0) break;
      } catch (_) {}
    }

    if (bestDetail) {
      detailCache.set(cacheKey, bestDetail);
      writePersistentCache('det_' + cacheKey.replace(/[^a-z0-9]+/gi, '_'), bestDetail, TTL_DETAIL_MS);
    }
    return bestDetail;
  }

  async function fetchItemDetails(item, preferredSeason) {
    if (!item || !item.url) return null;
    if (item.mediaType === 'series' && !item.seasons) {
      await discoverSeriesSeasons(item);
    }
    var targetSeason = preferredSeason || item.seasonNumber || 1;
    return fetchSeasonDownloads(item, targetSeason);
  }

  async function probeDownloadSize(url) {
    if (!url || !/^https?:\/\//i.test(url)) return 0;
    if (probedSizes.has(url)) return probedSizes.get(url);
    var ctrl = new AbortController();
    var timer = root.setTimeout(function () { ctrl.abort(); }, 3500);
    try {
      var res = await fetch(url, { method: 'HEAD', signal: ctrl.signal });
      root.clearTimeout(timer);
      if (res.ok) {
        var cl = Number(res.headers.get('content-length') || '0');
        if (isFinite(cl) && cl > 1024) {
          probedSizes.set(url, cl);
          return cl;
        }
      }
    } catch (_) {
      root.clearTimeout(timer);
    }
    probedSizes.set(url, 0);
    return 0;
  }

  function getProbedSize(url) {
    return url && probedSizes.has(url) ? probedSizes.get(url) : 0;
  }

  StreamFlix.Api = {
    API_BASE: API_BASE,
    feedCache: feedCache,
    itemRegistry: itemRegistry,
    fetchFeed: fetchFeed,
    fetchChristmas2026: fetchChristmas2026,
    searchCatalog: searchCatalog,
    fetchHeroSpotlightByQueries: fetchHeroSpotlightByQueries,
    discoverSeriesSeasons: discoverSeriesSeasons,
    fetchSeasonDownloads: fetchSeasonDownloads,
    fetchItemDetails: fetchItemDetails,
    toProxiedStreamUrl: toProxiedStreamUrl,
    probeDownloadSize: probeDownloadSize,
    getProbedSize: getProbedSize,
    getCacheStats: getCacheStats,
    clearCatalogCache: clearCatalogCache,
  };
})(window);
