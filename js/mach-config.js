/**
 * Loona Mach Engine Configuration, Levity DB Helper, Icon Theme Switcher,
 * and Minimal Monochrome Christmas Tag Notifications
 */
(function (root) {
  'use strict';
  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});

  var CONFIG = {
    appName: 'Loona',
    packageName: 'com.lourdjvke.loona',
    levity: {
      baseUrl: 'https://storage.getmach.cloud',
      accountId: '75a80e655f62ceb9c9b94eba9dc3ae89',
      dbName: 'loona_db',
      clientKey: 'lev_pk_8541d0a7eaa4d36767cc96084ded41a4',
      projectBaseUrl: 'https://storage.getmach.cloud/app/75a80e655f62ceb9c9b94eba9dc3ae89/loona_db',
    },
    notify: {
      accountId: '75a80e655f62ceb9c9b94eba9dc3ae89',
      projectSlug: 'loona',
      browserKey: '5904754bb75851b2657cf8b83f89f1d82f6e084a61d031791d515c25e5ec7f49',
      serverUrl: 'https://notify.getmach.cloud',
      pollIntervalMs: 12000,
    },
    iconPrefKey: 'loona_icon_theme_v1',
  };

  // Minimal clean monochrome Christmas snowflake + pine emblem SVG (for notification large icon/accent)
  var CHRISTMAS_MONO_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">' +
    '<rect width="64" height="64" rx="16" fill="#0A0A0B"/>' +
    '<path d="M32 10v44M13 21l38 22M51 21L13 43" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round"/>' +
    '<path d="M26 16l6 6 6-6M26 48l6-6 6 6M19 18l1 8-7 3M45 18l-1 8 7 3M19 46l1-8-7-3M45 46l-1-8 7-3" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle cx="32" cy="32" r="4" fill="#FFFFFF"/>' +
    '</svg>';

  var CHRISTMAS_MONO_DATA_URI =
    'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(CHRISTMAS_MONO_SVG);

  function isMachApk() {
    try {
      return Boolean(root.Mach && ((typeof root.Mach.isMachApk === 'function' && root.Mach.isMachApk()) || root.Mach.isNative));
    } catch (_) {
      return false;
    }
  }

  function isChristmasSeason(dateObj) {
    var d = dateObj || new Date();
    var m = d.getMonth(); // 0=Jan .. 11=Dec
    var day = d.getDate();
    if (m === 11) return true; // Entire December
    if (m === 0 && day <= 6) return true; // Jan 1-6 Epiphany window
    return false;
  }

  function getSavedIconPreference() {
    try {
      return (root.localStorage && root.localStorage.getItem(CONFIG.iconPrefKey)) || 'auto';
    } catch (_) {
      return 'auto';
    }
  }

  function resolveEffectiveIconAlias(pref) {
    var mode = pref || getSavedIconPreference();
    if (mode === 'grime') return 'grime';
    if (mode === 'default' || mode === 'normal') return 'normal';
    // Auto picks festive snow-rooted red play icon during Christmas, reverts to clean Default otherwise
    return isChristmasSeason() ? 'default' : 'normal';
  }

  async function applyAppIconTheme(pref, skipToast) {
    var mode = pref === 'grime' || pref === 'default' || pref === 'auto' ? pref : getSavedIconPreference();
    try {
      if (root.localStorage) root.localStorage.setItem(CONFIG.iconPrefKey, mode);
    } catch (_) {}
    var alias = resolveEffectiveIconAlias(mode);
    if (isMachApk() && root.Mach && root.Mach.system && typeof root.Mach.system.setAppIcon === 'function') {
      try {
        await root.Mach.system.setAppIcon(alias);
      } catch (_) {}
    }
    if (root.StreamFlix && root.StreamFlix.Storage && root.StreamFlix.Storage.syncPrefsToLevity) {
      root.StreamFlix.Storage.syncPrefsToLevity({ iconTheme: mode, resolvedIconAlias: alias });
    }
    return { mode: mode, alias: alias, christmasWindow: isChristmasSeason() };
  }

  function normalizeAppRoute(rawRoute) {
    var r = String(rawRoute || '').trim();
    if (!r) return 'browse.html?joinInvite=1';
    while (r.indexOf('./') === 0) r = r.slice(2);
    if (r.charAt(0) === '/') r = r.slice(1);
    return r || 'browse.html?joinInvite=1';
  }

  function buildChristmasInviteNotificationPayload(invite, options) {
    var opts = options || {};
    var hostName = (invite && invite.hostName) || 'Friend';
    var titleText = (invite && invite.title) || 'a movie';
    var subtitleLine = (invite && invite.epLabel) ? titleText + ' • ' + invite.epLabel : titleText;
    var route = normalizeAppRoute(invite && invite.joinRoute ? invite.joinRoute : 'browse.html?joinInvite=1');
    var payload = {
      id: 77401,
      title: '❄ Watch Together · ' + hostName,
      body: 'Join ' + subtitleLine + ' in sync over Wi-Fi',
      tag: 'loona_watch_invite',
      channelId: 'loona_watch_sync',
      channelName: 'Watch Party Invites',
      smallIconMonochrome: true,
      accentColor: '#FFFFFF',
      ongoing: false,
      autoCancel: true,
      priority: 'high',
      route: route,
    };
    if (!opts.compact) {
      payload.iconBase64 = CHRISTMAS_MONO_DATA_URI;
    }
    return payload;
  }

  function updateForegroundMonitoringCopy(statusTitle, statusBody) {
    if (!isMachApk() || !root.Mach) return;
    if (root.Mach.background && typeof root.Mach.background.updateNotification === 'function') {
      try {
        root.Mach.background.updateNotification({
          title: statusTitle || 'Loona · Watch Sync',
          body: statusBody || (isChristmasSeason() ? '❄ Christmas Edition · Wi-Fi Sync Active' : 'Wi-Fi Sync & Offline Downloads Ready'),
          iconBase64: CHRISTMAS_MONO_DATA_URI,
          smallIconMonochrome: true,
        });
      } catch (_) {}
    }
  }

  var bootstrapped = false;
  async function bootstrapMachRuntime() {
    if (bootstrapped) return;
    bootstrapped = true;
    try {
      if (isMachApk() && root.Mach) {
        if (root.Mach.display && typeof root.Mach.display.setDrawUnderStatusBar === 'function') {
          root.Mach.display.setDrawUnderStatusBar(true).catch(function () {});
        }
        if (root.Mach.levity && typeof root.Mach.levity.configure === 'function') {
          root.Mach.levity.configure({
            baseUrl: CONFIG.levity.baseUrl,
            accountId: CONFIG.levity.accountId,
            dbName: CONFIG.levity.dbName,
            clientKey: CONFIG.levity.clientKey,
          });
        }
        if (root.Mach.notify && typeof root.Mach.notify.configure === 'function') {
          var viewer = root.StreamFlix.Storage && root.StreamFlix.Storage.getViewerProfile
            ? root.StreamFlix.Storage.getViewerProfile()
            : { id: 'viewer_default', name: 'Loona Viewer' };
          root.Mach.notify.configure({
            accountId: CONFIG.notify.accountId,
            projectSlug: CONFIG.notify.projectSlug,
            browserKey: CONFIG.notify.browserKey,
            serverUrl: CONFIG.notify.serverUrl,
            userId: viewer.id,
            pollIntervalMs: CONFIG.notify.pollIntervalMs,
            foregroundTitle: 'Loona · Watch Sync',
            foregroundBody: isChristmasSeason() ? '❄ Christmas Edition · Peer Sync Active' : 'Wi-Fi Watch Sync Active',
          });
          if (typeof root.Mach.notify.registerInBackground === 'function') {
            root.Mach.notify.registerInBackground({
              userId: viewer.id,
              tags: ['loona', 'christmas-2026'],
            }).catch(function () {});
          }
        }
        // Apply icon theme automatically (only switches away from launcher default if user set grime/default or outside Christmas window)
        var pref = getSavedIconPreference();
        if (pref !== 'auto' || !isChristmasSeason()) {
          applyAppIconTheme(pref, true).catch(function () {});
        }
      }
    } catch (_) {}
  }

  StreamFlix.MachConfig = {
    CONFIG: CONFIG,
    CHRISTMAS_MONO_DATA_URI: CHRISTMAS_MONO_DATA_URI,
    isMachApk: isMachApk,
    isChristmasSeason: isChristmasSeason,
    getSavedIconPreference: getSavedIconPreference,
    resolveEffectiveIconAlias: resolveEffectiveIconAlias,
    applyAppIconTheme: applyAppIconTheme,
    normalizeAppRoute: normalizeAppRoute,
    buildChristmasInviteNotificationPayload: buildChristmasInviteNotificationPayload,
    updateForegroundMonitoringCopy: updateForegroundMonitoringCopy,
    bootstrapMachRuntime: bootstrapMachRuntime,
  };

  /* === LOONA_MUTABLE_AUTO_UPDATER (runs automatically so Mutable APKs never need manual reload) === */
  (function installLoonaMutableAutoUpdater() {
    if (root.__loonaMutableAutoInstalled) return;
    root.__loonaMutableAutoInstalled = true;
    var VER_KEY = "loona_mutable_active_ver_code_v1";
    var LOCK_KEY = "loona_mutable_reload_lock_v1";
    var MANIFEST_URL = "https://loona.getmach.cloud/mach-update-manifest.json";
    var busy = false;
    function isVideoPlaying() {
      try {
        var vids = document.querySelectorAll("video");
        for (var i = 0; i < vids.length; i++) {
          if (!vids[i].paused && !vids[i].ended && vids[i].readyState >= 2) return vids[i];
        }
      } catch (_) {}
      return null;
    }
    async function checkAndApply() {
      if (busy || (root.navigator && root.navigator.onLine === false)) return;
      if (root.location && root.location.protocol !== "https:" && root.location.protocol !== "http:") return;
      busy = true;
      try {
        var r = await fetch(MANIFEST_URL + "?_t=" + Date.now(), { cache: "no-store" });
        if (!r.ok) return;
        var man = await r.json();
        var remoteCode = Number((man && man.versionCode) || 0) || 0;
        var remoteVer = String((man && man.version) || "");
        if (!remoteCode && !remoteVer) return;
        var savedCode = Number((root.localStorage && root.localStorage.getItem(VER_KEY)) || 0) || 0;
        if (!savedCode) {
          // First time tracking: record current live manifest versionCode (avoid spurious reload on first paint)
          if (root.localStorage) root.localStorage.setItem(VER_KEY, String(remoteCode));
          return;
        }
        if (remoteCode > savedCode) {
          var lockVal = remoteVer + ":" + remoteCode;
          if (root.sessionStorage && root.sessionStorage.getItem(LOCK_KEY) === lockVal) return;
          if (root.caches && root.caches.keys) {
            var keys = await root.caches.keys();
            await Promise.all(keys.map(function (k) { return root.caches.delete(k).catch(function () {}); }));
          }
          if (root.navigator && root.navigator.serviceWorker && root.navigator.serviceWorker.getRegistrations) {
            var regs = await root.navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map(function (reg) { return reg.update().catch(function () {}); }));
          }
          var files = Array.isArray(man.files) ? man.files : [];
          await Promise.all(files.map(function (f) {
            return fetch("./" + String(f).replace(/^\.?\//, "") + "?_u=" + remoteCode, { cache: "reload" }).catch(function () {});
          }));
          if (root.localStorage) root.localStorage.setItem(VER_KEY, String(remoteCode));
          var doReload = function () {
            try { if (root.sessionStorage) root.sessionStorage.setItem(LOCK_KEY, lockVal); } catch (_) {}
            try { root.location.reload(); } catch (_) {}
          };
          var playingVid = isVideoPlaying();
          if (playingVid) {
            playingVid.addEventListener("ended", doReload, { once: true });
          } else {
            doReload();
          }
        }
      } catch (_) {} finally {
        busy = false;
      }
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { setTimeout(checkAndApply, 800); }, { once: true });
    } else {
      setTimeout(checkAndApply, 800);
    }
    root.addEventListener("online", checkAndApply);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") checkAndApply();
    });
    setInterval(function () {
      if (document.visibilityState === "visible") checkAndApply();
    }, 60000);
  })();
})(window);
