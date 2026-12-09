/**
 * Pure Vanilla JS Helper: Media Title Normalizer, Season/Episode Parser,
 * Multi-Season / Multi-Source Aggregator & Upfront Size Formatter
 * Zero dependencies, zero server requirements.
 */
(function (root) {
  'use strict';

  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});
  var entityDecoder = document.createElement('textarea');

  function decodeEntities(str) {
    if (!str) return '';
    entityDecoder.innerHTML = String(str);
    return entityDecoder.value.replace(/\s+/g, ' ').trim();
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isGarbageSynopsis(text) {
    if (!text) return true;
    var clean = decodeEntities(text);
    if (clean.length < 24) return true;
    if (/Page not found|not available|try a new search/i.test(clean)) return true;
    if (/[\u{1F300}-\u{1FAFF}]/u.test(clean) && /Action.*Adventure.*Animation/i.test(clean)) {
      return true;
    }
    return false;
  }

  function clampPercent(val) {
    var num = Number(val);
    if (!isFinite(num)) return 0;
    return Math.max(0, Math.min(100, Math.round(num * 10) / 10));
  }

  function formatTime(sec) {
    var s = Math.max(0, Math.floor(sec));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var rem = s % 60;
    if (h > 0) {
      return String(h) + ':' + String(m).padStart(2, '0') + ':' + String(rem).padStart(2, '0');
    }
    return String(m).padStart(2, '0') + ':' + String(rem).padStart(2, '0');
  }

  function formatBytes(bytes) {
    var b = Number(bytes) || 0;
    if (b <= 0) return '0 MB';
    if (b < 1024 * 1024) return Math.max(1, Math.round(b / 1024)) + ' KB';
    if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + ' MB';
    return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  }

  /**
   * Parses explicit byte size from API fields (size_bytes, size, size_human),
   * returning exact byte count when numeric units exist, else 0.
   */
  function parseSizeStringToBytes(rawSize) {
    if (!rawSize) return 0;
    if (typeof rawSize === 'number' && isFinite(rawSize) && rawSize > 0) {
      return Math.round(rawSize);
    }
    var m = String(rawSize).match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB|B)\b/i);
    if (!m) return 0;
    var val = parseFloat(m[1]);
    var unit = m[2].toUpperCase();
    var mult =
      unit === 'TB'
        ? 1024 * 1024 * 1024 * 1024
        : unit === 'GB'
          ? 1024 * 1024 * 1024
          : unit === 'MB'
            ? 1024 * 1024
            : unit === 'KB'
              ? 1024
              : 1;
    return Math.round(val * mult);
  }

  /**
   * Estimates realistic file size in bytes when external hosts omit CORS Content-Length
   * and API size_human literally states "HD Direct Link".
   */
  function estimateEpisodeBytes(dl, item) {
    var quality = String((dl && dl.quality) || '').toLowerCase();
    var format = String((dl && dl.format) || '').toLowerCase();
    var titleHint = String((item && (item.rawTitle || item.cleanTitle || item.slug)) || '').toLowerCase();
    var isSeries = (item && item.mediaType === 'series') || (dl && dl.isMovie === false);
    var isShortAnim =
      /animation|anime|cartoon|superman|batman|miraculous|spongebob|avatar/i.test(titleHint);

    var mb;
    if (!isSeries) {
      mb = quality.indexOf('720') !== -1 ? 320 : format === 'mp4' ? 680 : 420;
    } else if (isShortAnim) {
      mb = format === 'mp4' ? 110 : 52;
    } else {
      mb = quality.indexOf('720') !== -1 ? 125 : format === 'mp4' ? 240 : 165;
    }
    return mb * 1024 * 1024;
  }

  /**
   * Resolves a human-readable download size string (exact when known, else ~est).
   * Always returns a concrete size label so the user is never surprised.
   */
  function resolveDownloadSizeInfo(dl, item, opfsRec, probedBytes) {
    if (opfsRec && opfsRec.totalBytes > 4096 && (opfsRec.mode === 'opfs-video' || opfsRec.mode === 'idb-video')) {
      return {
        bytes: opfsRec.totalBytes,
        label: formatBytes(opfsRec.totalBytes),
        isExact: true,
      };
    }
    if (probedBytes && probedBytes > 0) {
      return {
        bytes: probedBytes,
        label: formatBytes(probedBytes),
        isExact: true,
      };
    }
    var explicitBytes =
      (dl && (parseSizeStringToBytes(dl.size_bytes) || parseSizeStringToBytes(dl.size) || parseSizeStringToBytes(dl.size_human))) ||
      0;
    if (explicitBytes > 0) {
      return {
        bytes: explicitBytes,
        label: formatBytes(explicitBytes),
        isExact: true,
      };
    }
    var estBytes = estimateEpisodeBytes(dl, item);
    return {
      bytes: estBytes,
      label: '~' + formatBytes(estBytes),
      isExact: false,
    };
  }

  /**
   * Robustly parses seasonal/episode markers from titles, episode labels, and slugs:
   * Supports "S1", "S02", "season 1", "Season 03", "S01E04", "Season 2 Episode 5",
   * "-s03-complete-tv-series", "Ep 7", "Episode 12", "Part 2", etc.
   */
  function parseSeasonEpisode(text, slug) {
    var titleText = decodeEntities(text || '');
    var slugText = String(slug || '').replace(/-/g, ' ');
    // Prioritize explicit title markers first so mismatched slugs like "S03" vs "s05" follow the display title
    var candidates = [titleText, titleText + ' ' + slugText];
    var seasonNumber = null;
    var episodeNumber = null;

    for (var i = 0; i < candidates.length; i++) {
      var src = candidates[i];
      if (!src) continue;

      if (seasonNumber === null || episodeNumber === null) {
        var combined = src.match(/\bS0*(\d{1,2})\s*[-•.\s]*E(?:p|pisode)?\s*0*(\d{1,3})\b/i);
        if (combined) {
          if (seasonNumber === null) seasonNumber = Number(combined[1]);
          if (episodeNumber === null) episodeNumber = Number(combined[2]);
        }
      }

      if (seasonNumber === null || episodeNumber === null) {
        var seasonEpMatch = src.match(/\bSeason\s*0*(\d{1,2})\s*[-•.\s]*Episode\s*0*(\d{1,3})\b/i);
        if (seasonEpMatch) {
          if (seasonNumber === null) seasonNumber = Number(seasonEpMatch[1]);
          if (episodeNumber === null) episodeNumber = Number(seasonEpMatch[2]);
        }
      }

      if (seasonNumber === null) {
        var seasonOnly = src.match(/\b(?:Season|Series|Part)\s*0*(\d{1,2})\b|\bS0*(\d{1,2})\b/i);
        if (seasonOnly) {
          seasonNumber = Number(seasonOnly[1] || seasonOnly[2]);
        }
      }

      if (episodeNumber === null) {
        var epOnly = src.match(/\b(?:Episode|Ep|Chapter)\s*0*(\d{1,3})\b|\bE0*(\d{1,3})\b/i);
        if (epOnly) {
          episodeNumber = Number(epOnly[1] || epOnly[2]);
        }
      }
    }

    var shortSeason = seasonNumber !== null ? 'S' + seasonNumber : null;
    var seasonTag = seasonNumber !== null ? 'Season ' + seasonNumber : null;
    var shortEp = episodeNumber !== null ? 'E' + episodeNumber : null;
    var combinedTag =
      shortSeason && shortEp
        ? shortSeason + ' • ' + shortEp
        : shortSeason || shortEp || null;

    return {
      seasonNumber: seasonNumber,
      episodeNumber: episodeNumber,
      shortSeason: shortSeason,
      seasonTag: seasonTag,
      shortEp: shortEp,
      shortTag: combinedTag,
    };
  }

  function normalizeEpisodeLabel(rawLabel, fallbackIndex, fallbackSeason) {
    var se = parseSeasonEpisode(rawLabel, '');
    var sNum = se.seasonNumber !== null ? se.seasonNumber : fallbackSeason || 1;
    var eNum = se.episodeNumber !== null ? se.episodeNumber : fallbackIndex + 1;

    var cleaned = decodeEntities(rawLabel || '')
      .replace(/\.(mkv|mp4|avi|webm)$/i, '')
      .replace(/\[(NKIRI|THENKIRI|HD|1080p|720p)[^\]]*\]/gi, '')
      .replace(/\((NKIRI\.COM|THENKIRI\.COM|HD)\)/gi, '')
      .replace(/\./g, ' ')
      .replace(/\bS0*\d+\s*E0*\d+\b/gi, '')
      .replace(/\bSeason\s*0*\d+\s*(?:Episode|Ep)?\s*0*\d*\b/gi, '')
      .replace(/^\s*Episode\s*0*\d+\s*[-–:|•]?\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (/^(?:Part\s*\d+|Download.*)?$/i.test(cleaned) || cleaned.length < 2) {
      cleaned = 'Episode ' + eNum;
    }

    return {
      seasonNumber: sNum,
      episodeNumber: eNum,
      shortCode: 'S' + sNum + ' • E' + eNum,
      title: cleaned,
    };
  }

  function normalizeMediaItem(raw, categoryHint) {
    var rawDecoded = decodeEntities((raw && (raw.title || raw.name)) || '');
    var slug = String((raw && raw.slug) || '').toLowerCase();
    var source = String((raw && raw.source) || '1');

    // Extract Year before stripping
    var year = raw && raw.year ? Number(raw.year) : null;
    var parenYearMatch = rawDecoded.match(/\((\d{4})\)/);
    if (!year && parenYearMatch) {
      year = Number(parenYearMatch[1]);
    }
    var trailingYearMatch = rawDecoded.match(/\s((?:19|20)\d{2})(?:\s|$)/);
    if (!year && trailingYearMatch) {
      year = Number(trailingYearMatch[1]);
    }

    // Parse full Season / Episode signals across ALL variants ("S1", "season 1", etc.)
    var parsedSE = parseSeasonEpisode(rawDecoded, slug);
    var seasonInfo = parsedSE.shortSeason || null;
    var seasonNumber = parsedSE.seasonNumber || null;

    var episodeStatus = null;
    var epMatch = rawDecoded.match(/\(([^)]*(?:Episode|Complete)[^)]*)\)/i);
    if (epMatch) {
      episodeStatus = epMatch[1].trim();
    } else if (/\bComplete\b/i.test(rawDecoded)) {
      episodeStatus = 'Complete';
    }

    // Infer reliable mediaType ('series' vs 'movie')
    var isSeries =
      source === '4' ||
      seasonNumber !== null ||
      /\b(S\d{1,2}|Season\s*\d+|Episode\s*\d+|Ep\s*\d+|Complete\s*(?:Series|Episode)|TV\s*Series)\b/i.test(
        rawDecoded
      ) ||
      /(?:tv-series|korean-drama|anime-series|season-\d|complete-tv|complete-foreign-tv)/i.test(
        slug
      ) ||
      categoryHint === 'series';

    // Strip noisy release tokens to leave ONLY clean display name
    var clean = rawDecoded;
    clean = clean.replace(/^(?:DOWNLOAD|WATCH|STREAM)\s+/i, '');
    clean = clean.replace(
      /\s*(?:Free\s+With\s+English\s+Subtitles.*|Mkv\s+Mp4.*|-\s*TV\s*$|Download\s+\w+\s+Movie)$/i,
      ''
    );
    clean = clean.replace(
      /\s*[\[(][^)\]]*(?:\b(?:19|20)\d{2}\b|Complete|Episode|Added|Season|Series|Korean|Hollywood|Anime|KORSUB|HDCAM|WEBRip|WEB-DL|HDRip|HD|1080p|720p)[^)\]]*[\])]/gi,
      ''
    );
    clean = clean.replace(
      /\s*(?:[-–:]\s*)?\b(?:S0*\d{1,2}|Season\s*0*\d{1,2})(?:\s*(?:Episode|Ep|E)\s*[\d\s\-&]+)?(?:\s*(?:Complete|Added))?\s*$/i,
      ''
    );
    clean = clean.replace(
      /(?:\s+\b(?:Complete(?:\s+(?:Episodes?|Series))?|Episodes?\s*\d*\s*Added|Added|Updated|KORSUB|HDCAM|HDRip|WEBRip|WEB-DL|BluRay|1080p|720p|480p)\b)+\s*$/gi,
      ''
    );
    clean = clean.replace(/^(.{2,}?)\s+(?:19|20)\d{2}$/, '$1');
    clean = clean.replace(/\s*[-–:]\s*$/, '').replace(/\s+/g, ' ').trim();

    if (!clean && slug) {
      var slugStem = slug
        .replace(/-(?:19|20)\d{2}-.*$/i, '')
        .replace(/-download-.*$/i, '')
        .replace(/-/g, ' ')
        .trim();
      if (slugStem) {
        clean = slugStem.replace(/\b[a-z]/g, function (ch) {
          return ch.toUpperCase();
        });
      }
    }

    if (!clean) clean = rawDecoded;

    var dedupeKey = clean
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .trim();

    var poster = (raw && raw.poster) || './public/assets/images/witcher-bg.png';
    if (poster.indexOf('./assets/') === 0) {
      poster = './public/assets/' + poster.slice('./assets/'.length);
    }
    var isTmdb = poster.indexOf('image.tmdb.org') !== -1;
    var itemUrl = (raw && raw.url) || (slug ? '/api/URL/' + slug + '?source=' + source : '');
    var resolvedSeason = seasonNumber || (isSeries ? 1 : null);

    var seasonUrls = {};
    if (isSeries && itemUrl) {
      seasonUrls[resolvedSeason || 1] = [
        {
          seasonNumber: resolvedSeason || 1,
          url: itemUrl,
          source: source,
          sourceName: (raw && raw.source_name) || '',
          year: year || 2026,
          poster: poster,
          rawTitle: rawDecoded,
        },
      ];
    }

    return {
      id: (raw && raw.id) || source + '-' + (slug || dedupeKey),
      dedupeKey: dedupeKey,
      cleanTitle: clean,
      rawTitle: rawDecoded,
      year: year || 2026,
      mediaType: isSeries ? 'series' : 'movie',
      kicker: isSeries ? 'SERIES' : 'FILM',
      seasonNumber: resolvedSeason,
      availableSeasons: resolvedSeason ? [resolvedSeason] : [],
      seasonUrls: seasonUrls,
      seasonInfo: seasonInfo,
      seasonsLabel: resolvedSeason ? 'Season ' + resolvedSeason : isSeries ? 'Season 1' : 'Feature',
      episodeStatus: episodeStatus,
      source: source,
      sourceName: (raw && raw.source_name) || '',
      sourcesList: (raw && raw.source_name) ? [raw.source_name] : [],
      slug: slug,
      url: itemUrl,
      poster: poster,
      isTmdb: isTmdb,
      category: categoryHint || 'latest',
      altUrls: itemUrl
        ? [
            {
              url: itemUrl,
              source: source,
              sourceName: (raw && raw.source_name) || '',
              seasonNumber: resolvedSeason,
              year: year || 2026,
            },
          ]
        : [],
    };
  }

  function mergeSeasonEntry(target, sourceItem) {
    if (!sourceItem) return;
    if (sourceItem.sourceName && target.sourcesList.indexOf(sourceItem.sourceName) === -1) {
      target.sourcesList.push(sourceItem.sourceName);
    }

    if (sourceItem.url) {
      var dupAlt = target.altUrls.some(function (a) {
        return a.url === sourceItem.url;
      });
      if (!dupAlt) {
        target.altUrls.push({
          url: sourceItem.url,
          source: sourceItem.source,
          sourceName: sourceItem.sourceName || '',
          seasonNumber: sourceItem.seasonNumber,
          year: sourceItem.year,
        });
      }
    }

    // Upgrade to series if ANY matched entry across sources is a series
    if (sourceItem.mediaType === 'series' && target.mediaType !== 'series') {
      target.mediaType = 'series';
      target.kicker = 'SERIES';
    }

    // Merge season URL buckets
    var sMap = Object.assign({}, target.seasonUrls || {});
    var srcSeasonUrls = sourceItem.seasonUrls || {};
    var srcKeys = Object.keys(srcSeasonUrls);
    if (srcKeys.length === 0 && sourceItem.mediaType === 'series' && sourceItem.url) {
      var sKey = sourceItem.seasonNumber || 1;
      srcSeasonUrls[sKey] = [
        {
          seasonNumber: sKey,
          url: sourceItem.url,
          source: sourceItem.source,
          sourceName: sourceItem.sourceName || '',
          year: sourceItem.year,
          poster: sourceItem.poster,
          rawTitle: sourceItem.rawTitle,
        },
      ];
      srcKeys = [String(sKey)];
    }

    srcKeys.forEach(function (k) {
      var list = srcSeasonUrls[k] || [];
      if (!sMap[k]) sMap[k] = [];
      list.forEach(function (entry) {
        var exists = sMap[k].some(function (e) {
          return e.url === entry.url;
        });
        if (!exists) sMap[k].push(entry);
      });
    });

    target.seasonUrls = sMap;
    var sortedSeasons = Object.keys(sMap)
      .map(Number)
      .filter(function (n) {
        return isFinite(n) && n > 0;
      })
      .sort(function (a, b) {
        return a - b;
      });

    if (sortedSeasons.length > 0) {
      target.availableSeasons = sortedSeasons;
      // Default to Season 1 (earliest season) so Season 1..N are all accessible chronologically
      var lowest = sortedSeasons[0];
      target.seasonNumber = lowest;
      target.seasonInfo = 'S' + lowest;
      target.seasonsLabel =
        sortedSeasons.length > 1
          ? sortedSeasons.length + ' Seasons'
          : 'Season ' + lowest;

      var lowestEntries = sMap[lowest];
      if (lowestEntries && lowestEntries[0] && lowestEntries[0].url) {
        target.url = lowestEntries[0].url;
        target.source = lowestEntries[0].source || target.source;
      }
    }

    // Upgrade artwork if a TMDB HD poster is found without overwriting working stream URLs
    if (!target.isTmdb && sourceItem.isTmdb && sourceItem.poster) {
      target.poster = sourceItem.poster;
      target.isTmdb = true;
    }

    // Keep latest release year visible while preserving span if multi-season
    if (sourceItem.year && (!target.year || sourceItem.year > target.year)) {
      target.year = sourceItem.year;
    }
  }

  function deduplicateItems(items) {
    var map = new Map();
    items.forEach(function (item) {
      if (!item || !item.dedupeKey) return;
      var existing = map.get(item.dedupeKey);
      if (!existing) {
        var cloned = Object.assign({}, item, {
          altUrls: (item.altUrls || []).slice(),
          availableSeasons: (item.availableSeasons || []).slice(),
          sourcesList: (item.sourcesList || []).slice(),
          seasonUrls: Object.assign({}, item.seasonUrls || {}),
        });
        map.set(item.dedupeKey, cloned);
        return;
      }
      mergeSeasonEntry(existing, item);
    });
    return Array.from(map.values());
  }

  function applyFilters(items, yearVal, typeVal) {
    return items.filter(function (item) {
      if (typeVal && typeVal !== 'all' && item.mediaType !== typeVal) return false;
      if (yearVal === '2026' && item.year !== 2026) return false;
      if (yearVal === '2025' && item.year !== 2025) return false;
      if (yearVal === '2024' && item.year > 2024) return false;
      return true;
    });
  }

  StreamFlix.Normalizer = {
    decodeEntities: decodeEntities,
    escapeHtml: escapeHtml,
    isGarbageSynopsis: isGarbageSynopsis,
    clampPercent: clampPercent,
    formatTime: formatTime,
    formatBytes: formatBytes,
    parseSizeStringToBytes: parseSizeStringToBytes,
    estimateEpisodeBytes: estimateEpisodeBytes,
    resolveDownloadSizeInfo: resolveDownloadSizeInfo,
    parseSeasonEpisode: parseSeasonEpisode,
    normalizeEpisodeLabel: normalizeEpisodeLabel,
    normalizeMediaItem: normalizeMediaItem,
    mergeSeasonEntry: mergeSeasonEntry,
    deduplicateItems: deduplicateItems,
    applyFilters: applyFilters,
  };
})(window);
