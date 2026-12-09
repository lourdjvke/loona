/**
 * Pure Vanilla JS Helper: Direct Client-Side Static API Resolver
 * Strictly follows https://movies-worker.codalchemy.workers.dev/ documentation:
 * queries source=all across ThenKiri (1), TheNetNaija (2), SeriezLoaded (3), MiraculousTO (4),
 * discovers all seasons of a series, and probes file byte sizes when CORS permits.
 */
(function (root) {
  'use strict';

  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});
  var API_BASE = 'https://movies-worker.codalchemy.workers.dev';

  var feedCache = new Map();
  var searchCache = new Map();
  var detailCache = new Map();
  var probedSizes = new Map(); // url -> number (bytes) or 0
  var itemRegistry = new Map();

  function readSessionCache(key) {
    try {
      if (!root.sessionStorage) return null;
      var raw = root.sessionStorage.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.ts && Date.now() - parsed.ts < 15 * 60 * 1000) {
        return parsed.data;
      }
    } catch (_) {}
    return null;
  }

  function writeSessionCache(key, data) {
    try {
      if (root.sessionStorage) {
        root.sessionStorage.setItem(key, JSON.stringify({ts: Date.now(), data: data}));
      }
    } catch (_) {}
  }

  function toProxiedStreamUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    if (rawUrl.indexOf('/api/stream?url=') !== -1) return rawUrl;
    if (rawUrl.startsWith('./') || (rawUrl.startsWith('/') && !rawUrl.startsWith('/api'))) {
      return rawUrl;
    }
    var targetUrl = rawUrl;
    if (rawUrl.startsWith('/')) {
      targetUrl = API_BASE + rawUrl;
    }
    return API_BASE + '/api/stream?url=' + encodeURIComponent(targetUrl);
  }

  function isUsableStreamUrl(url) {
    if (!url || typeof url !== 'string') return false;
    if (/\/feed\/?$/i.test(url)) return false;
    return /\.(mp4|mkv|webm|m3u8)(\?|$)/i.test(url) || url.indexOf('/d/') !== -1 || url.indexOf('filestash.store') !== -1 || url.indexOf('/api/stream') !== -1;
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

    var tokens = qNorm.split(' ').filter(function (t) {
      return t.length >= 2;
    });
    if (tokens.length > 0) {
      var hits = tokens.filter(function (tok) {
        return titleLow.indexOf(tok) !== -1;
      }).length;
      if (hits === tokens.length) return 70;
      if (hits > 0) return 30 + hits * 10;
    }
    return 0;
  }

  async function fetchFeed(categorySlug) {
    if (feedCache.has(categorySlug)) {
      return feedCache.get(categorySlug);
    }

    var Normalizer = StreamFlix.Normalizer;
    var Storage = StreamFlix.Storage;
    var sessionKey = 'sf_feed_v2_' + categorySlug;
    var sessionHit = readSessionCache(sessionKey);
    if (Array.isArray(sessionHit) && sessionHit.length > 0) {
      sessionHit.forEach(function (it) {
        itemRegistry.set(it.id, it);
        if (Storage) Storage.cacheTitleSnapshot(it);
      });
      feedCache.set(categorySlug, sessionHit);
      return sessionHit;
    }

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
    normalized.forEach(function (it) {
      itemRegistry.set(it.id, it);
    });
    feedCache.set(categorySlug, normalized);
    writeSessionCache(sessionKey, normalized);
    return normalized;
  }

  async function searchCatalog(query) {
    var q = String(query || '').trim();
    if (!q) return [];
    var cacheKey = q.toLowerCase();
    if (searchCache.has(cacheKey)) {
      return searchCache.get(cacheKey);
    }

    var Normalizer = StreamFlix.Normalizer;
    var Storage = StreamFlix.Storage;
    var res = await fetch(
      API_BASE + '/api/search?query=' + encodeURIComponent(q) + '&source=all'
    );
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var data = await res.json();
    var rawList = Array.isArray(data.results) ? data.results : [];

    // Normalize each item. In search, keep distinct seasons so S01, S02, S03 all appear!
    var normalizedList = rawList.map(function (r) {
      return Normalizer.normalizeMediaItem(r, 'search');
    });

    // Cross-link available seasons across matches with the same base cleanTitle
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
        var sortedS = Array.from(allSeasons).sort(function (a, b) {
          return a - b;
        });
        group.forEach(function (member) {
          member.availableSeasons = sortedS;
          member.seasonUrls = Object.assign({}, member.seasonUrls, allSeasonUrls);
          if (sortedS.length > 1) {
            member.seasonsLabel = sortedS.length + ' Seasons';
          }
        });
      }
    });

    // Deduplicate only exact identical items (same title, same season, same source)
    var seen = new Set();
    var results = [];
    normalizedList.forEach(function (it) {
      var uniq = it.cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '') + '-s' + (it.seasonNumber || 1) + '-src' + it.source;
      if (!seen.has(uniq)) {
        seen.add(uniq);
        results.push(it);
      }
    });

    // Rank direct matches across all sources at top while keeping all API results
    results.sort(function (a, b) {
      return scoreSearchRelevance(b, q) - scoreSearchRelevance(a, q);
    });

    results.forEach(function (it) {
      itemRegistry.set(it.id, it);
      if (Storage) Storage.cacheTitleSnapshot(it);
    });
    searchCache.set(cacheKey, results);
    return results;
  }

  async function fetchHeroSpotlightByQueries(titles) {
    var sessionKey = 'sf_hero_spotlight_v3';
    var cached = readSessionCache(sessionKey);
    if (Array.isArray(cached) && cached.length >= 4) {
      cached.forEach(function (it) {
        itemRegistry.set(it.id, it);
        if (StreamFlix.Storage) StreamFlix.Storage.cacheTitleSnapshot(it);
      });
      return cached;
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
          itemRegistry.set(best.id, best);
          if (StreamFlix.Storage) StreamFlix.Storage.cacheTitleSnapshot(best);
          return best;
        } catch (_) {
          return null;
        }
      })
    );

    var cleanList = resolved.filter(Boolean);
    if (cleanList.length > 0) {
      writeSessionCache(sessionKey, cleanList);
    }
    return cleanList;
  }

  /**
   * Ensures any series (even one opened from Latest carousel or direct URL) discovers
   * ALL its available seasons across all API sources (S1, S2, S3, etc.).
   */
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

    var seasonEntries =
      item.seasonUrls && Array.isArray(item.seasonUrls[sNum]) ? item.seasonUrls[sNum] : [];
    var urlsToTry = seasonEntries
      .map(function (e) {
        return {url: e.url, source: e.source};
      })
      .concat(
        item.url && (!seasonEntries.length || seasonEntries[0].url !== item.url)
          ? [{url: item.url, source: item.source}]
          : []
      )
      .concat(
        (item.altUrls || []).filter(function (a) {
          return a.url && (!a.seasonNumber || a.seasonNumber === sNum);
        })
      );

    // Deduplicate candidate URLs preserving order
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
        var rawDls =
          validDls.length > 0 ? validDls : Array.isArray(det.downloads) ? det.downloads : [];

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
          if (bestDetail.downloads.length === 0 && rawDls.length > 0) {
            bestDetail.downloads = rawDls;
          }
        }
        if (bestDetail.synopsis && bestDetail.downloads.length > 0) break;
      } catch (_) {}
    }

    if (bestDetail) {
      detailCache.set(cacheKey, bestDetail);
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
    var timer = root.setTimeout(function () {
      ctrl.abort();
    }, 3500);

    try {
      var res = await fetch(url, {method: 'HEAD', signal: ctrl.signal});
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
    searchCatalog: searchCatalog,
    fetchHeroSpotlightByQueries: fetchHeroSpotlightByQueries,
    discoverSeriesSeasons: discoverSeriesSeasons,
    fetchSeasonDownloads: fetchSeasonDownloads,
    fetchItemDetails: fetchItemDetails,
    toProxiedStreamUrl: toProxiedStreamUrl,
    probeDownloadSize: probeDownloadSize,
    getProbedSize: getProbedSize,
  };
})(window);
