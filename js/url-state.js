/**
 * Pure Vanilla JS Helper: Static URL Parameter Router & Reload Recovery
 * Syncs browse tabs, category/year/type filters, search view state, downloads view,
 * active detail title, season/episode selection, playback params, and watch %.
 */
(function (root) {
  'use strict';

  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});

  function getSearchParams() {
    return new URLSearchParams(root.location.search || '');
  }

  function syncThemeColorMeta(hexColor) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', hexColor);
  }

  function buildBrowseQueryString(state) {
    var params = new URLSearchParams();
    if (state.profileId) params.set('profile', state.profileId);
    if (state.tab && state.tab !== 'tv') params.set('tab', state.tab);
    if (state.category && state.category !== 'latest') params.set('cat', state.category);
    if (state.year && state.year !== 'all') params.set('year', state.year);
    if (state.type && state.type !== 'all') params.set('type', state.type);
    if (state.slide && state.slide > 0) params.set('slide', String(state.slide));

    if (state.sheet) {
      params.set('sheet', state.sheet);
      if (state.sheet === 'search') {
        if (state.query) params.set('q', state.query);
        if (state.searchYear && state.searchYear !== 'all') params.set('sy', state.searchYear);
        if (state.searchType && state.searchType !== 'all') params.set('st', state.searchType);
      }
    }

    if (state.detailOpen && state.item) {
      var it = state.item;
      params.set('title', it.id);
      if (!state.isStaticFeatured) {
        if (it.url) params.set('url', it.url);
        if (it.cleanTitle) params.set('name', it.cleanTitle);
        if (it.year) params.set('myear', String(it.year));
        if (it.mediaType) params.set('mtype', it.mediaType);
        if (it.poster) params.set('mposter', it.poster);
      }
      if (state.season && state.season > 1) params.set('season', String(state.season));
      if (state.ep && state.ep > 0) params.set('ep', String(state.ep));
      if (state.epKey) params.set('epKey', String(state.epKey));
      if (state.pct && state.pct > 0) params.set('pct', String(state.pct));
    }

    return params.toString();
  }

  function buildPlayPageUrl(state) {
    var params = new URLSearchParams();
    if (state.profileId) params.set('profile', state.profileId);
    if (state.item) {
      var it = state.item;
      params.set('title', it.id);
      if (it.url) params.set('url', it.url);
      if (it.cleanTitle) params.set('name', it.cleanTitle);
      if (it.year) params.set('myear', String(it.year));
      if (it.mediaType) params.set('mtype', it.mediaType);
      if (it.poster) params.set('mposter', it.poster);
      if (it.bg && it.bg !== it.poster) params.set('mbg', it.bg);
    }
    if (state.sheet) params.set('sheet', state.sheet);
    if (state.season) params.set('season', String(state.season));
    if (state.ep !== undefined) params.set('ep', String(state.ep));
    if (state.epKey) params.set('epKey', String(state.epKey));
    if (state.episodeNumber) params.set('epNum', String(state.episodeNumber));
    if (state.pct !== undefined && state.pct !== null) params.set('pct', String(state.pct));
    if (state.streamUrl) params.set('stream', state.streamUrl);
    return './play.html?' + params.toString();
  }

  function buildBackToBrowseUrl(state) {
    var params = new URLSearchParams();
    if (state.profileId) params.set('profile', state.profileId);
    if (state.sheet) params.set('sheet', state.sheet);
    if (state.title) params.set('title', state.title);
    if (state.url) params.set('url', state.url);
    if (state.name) params.set('name', state.name);
    if (state.myear) params.set('myear', String(state.myear));
    if (state.mtype) params.set('mtype', state.mtype);
    if (state.mposter) params.set('mposter', state.mposter);
    if (state.season && state.season > 1) params.set('season', String(state.season));
    if (state.ep && state.ep > 0) params.set('ep', String(state.ep));
    if (state.epKey) params.set('epKey', String(state.epKey));
    if (state.pct && state.pct > 0) params.set('pct', String(state.pct));
    var qs = params.toString();
    return qs ? './browse.html?' + qs : './browse.html';
  }

  function applyQueryString(qs, usePush) {
    var nextUrl = qs ? root.location.pathname + '?' + qs : root.location.pathname;
    if (nextUrl === root.location.pathname + root.location.search) return;
    try {
      if (usePush) {
        root.history.pushState(null, '', nextUrl);
      } else {
        root.history.replaceState(null, '', nextUrl);
      }
    } catch (_) {}
  }

  function updateSingleParam(key, value, usePush) {
    var url = new URL(root.location.href);
    if (value === null || value === undefined || value === '' || value === false) {
      url.searchParams.delete(key);
    } else {
      url.searchParams.set(key, String(value));
    }
    applyQueryString(url.searchParams.toString(), usePush);
  }

  function parseBrowseState() {
    var p = getSearchParams();
    var clamp = StreamFlix.Normalizer
      ? StreamFlix.Normalizer.clampPercent
      : function (v) {
          return Number(v) || 0;
        };

    var pctRaw = p.get('pct');
    var rawPoster = p.get('mposter') || '';
    var mposter =
      StreamFlix.Normalizer && StreamFlix.Normalizer.cleanImageUrl
        ? StreamFlix.Normalizer.cleanImageUrl(rawPoster)
        : rawPoster;
    var rawYear = p.get('myear');
    var parsedYear = rawYear ? Number(rawYear) : null;
    var seasonRaw = p.get('season');
    var epRaw = p.get('ep');
    var epNumRaw = p.get('epNum');
    return {
      profile: p.get('profile') || '',
      tab: p.get('tab') === 'movies' ? 'movies' : 'tv',
      cat: p.get('cat') || '',
      year: p.get('year') || 'all',
      type: p.get('type') || 'all',
      slide: Number(p.get('slide') || '0') || 0,
      sheet: p.get('sheet') || '',
      q: p.get('q') || '',
      sy: p.get('sy') || 'all',
      st: p.get('st') || 'all',
      title: p.get('title') || '',
      url: p.get('url') || '',
      name: p.get('name') || '',
      myear: parsedYear && isFinite(parsedYear) ? parsedYear : null,
      mtype: p.get('mtype') === 'series' ? 'series' : 'movie',
      mposter: mposter,
      mbg:
        StreamFlix.Normalizer && StreamFlix.Normalizer.cleanImageUrl
          ? StreamFlix.Normalizer.cleanImageUrl(p.get('mbg') || '')
          : p.get('mbg') || '',
      season: Number(seasonRaw || '1') || 1,
      hasSeasonParam: seasonRaw !== null,
      ep: Number(epRaw || '0') || 0,
      hasEpParam: epRaw !== null,
      epKey: p.get('epKey') || '',
      epNum: Number(epNumRaw || '0') || 0,
      stream: p.get('stream') || '',
      pct: pctRaw !== null ? clamp(pctRaw) : null,
    };
  }

  StreamFlix.UrlState = {
    getSearchParams: getSearchParams,
    syncThemeColorMeta: syncThemeColorMeta,
    buildBrowseQueryString: buildBrowseQueryString,
    buildPlayPageUrl: buildPlayPageUrl,
    buildBackToBrowseUrl: buildBackToBrowseUrl,
    applyQueryString: applyQueryString,
    updateSingleParam: updateSingleParam,
    parseBrowseState: parseBrowseState,
  };
})(window);
