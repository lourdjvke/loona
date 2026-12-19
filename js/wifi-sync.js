/**
 * Loona Wi-Fi Peer Watch Party & In-Sync Playback Engine
 * - Discovers same-Wi-Fi devices with Loona installed (Mach.wifi)
 * - Exposes offline local videos over LAN HTTP 206 Server for peer streaming
 * - Sends TCP/Broadcast + Levity DB invites + minimal monochrome Christmas notification
 * - Syncs play/pause/seek, orientation, volume, and brightness cleanly
 */
(function (root) {
  'use strict';
  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});

  var DISCOVERY_PORT = 47890;
  var PEERS_STATE_KEY = 'loona_wifi_peers_v1';
  var ACTIVE_INVITE_KEY = 'loona_active_watch_invite_v1';
  var SYNC_ROLE_KEY = 'loona_watch_party_session_v1';

  var peers = [];
  var wifiStatus = { connected: false, ip: '', ssid: '' };
  var activeInvite = readStoredInvite();
  var activeSession = readStoredSession();
  var listeners = [];
  var stateSyncListeners = [];
  var discoveryStarted = false;
  var tcpServerStarted = false;
  var messageHooked = false;
  var exposedMediaMap = {};

  function hasMachWifi() {
    return Boolean(root.Mach && root.Mach.wifi && typeof root.Mach.wifi.startDiscovery === 'function');
  }

  function readStoredInvite() {
    try {
      var raw = root.localStorage ? root.localStorage.getItem(ACTIVE_INVITE_KEY) : null;
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.expiresAt && parsed.expiresAt < Date.now()) {
        root.localStorage.removeItem(ACTIVE_INVITE_KEY);
        return null;
      }
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function saveActiveInvite(inv) {
    activeInvite = inv || null;
    try {
      if (root.localStorage) {
        if (activeInvite) root.localStorage.setItem(ACTIVE_INVITE_KEY, JSON.stringify(activeInvite));
        else root.localStorage.removeItem(ACTIVE_INVITE_KEY);
      }
    } catch (_) {}
    notifyListeners();
  }

  function readStoredSession() {
    try {
      var raw = root.sessionStorage ? root.sessionStorage.getItem(SYNC_ROLE_KEY) : null;
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function setActiveSession(session) {
    activeSession = session || null;
    try {
      if (root.sessionStorage) {
        if (activeSession) root.sessionStorage.setItem(SYNC_ROLE_KEY, JSON.stringify(activeSession));
        else root.sessionStorage.removeItem(SYNC_ROLE_KEY);
      }
    } catch (_) {}
    notifyListeners();
  }

  function notifyListeners() {
    var snap = getSnapshot();
    listeners.forEach(function (fn) {
      try { fn(snap); } catch (_) {}
    });
  }

  function subscribe(fn) {
    if (typeof fn === 'function' && listeners.indexOf(fn) === -1) {
      listeners.push(fn);
      try { fn(getSnapshot()); } catch (_) {}
    }
  }

  function onSyncState(fn) {
    if (typeof fn === 'function' && stateSyncListeners.indexOf(fn) === -1) {
      stateSyncListeners.push(fn);
    }
  }

  function getViewer() {
    return root.StreamFlix.Storage && root.StreamFlix.Storage.getViewerProfile
      ? root.StreamFlix.Storage.getViewerProfile()
      : { id: 'viewer_default', name: 'Loona User' };
  }

  function isLoonaPeer(p) {
    if (!p) return false;
    var meta = p.meta || {};
    if (typeof meta === 'string') {
      try { meta = JSON.parse(meta); } catch (_) { meta = {}; }
    }
    var appTag = String(meta.app || p.app || p.service || '').toLowerCase();
    var nameStr = String(p.name || p.deviceName || '').toLowerCase();
    return appTag === 'loona' || nameStr.indexOf('loona') !== -1 || Boolean(meta.viewerId);
  }

  function normalizePeerList(rawList) {
    if (!Array.isArray(rawList)) return [];
    var viewer = getViewer();
    var out = [];
    var seenIp = new Set();
    rawList.forEach(function (p) {
      if (!p || !p.ip) return;
      if (wifiStatus.ip && p.ip === wifiStatus.ip) return;
      if (seenIp.has(p.ip)) return;
      var meta = p.meta || {};
      if (typeof meta === 'string') {
        try { meta = JSON.parse(meta); } catch (_) { meta = {}; }
      }
      if (meta.viewerId && meta.viewerId === viewer.id) return;
      seenIp.add(p.ip);
      out.push({
        ip: p.ip,
        port: Number(p.port) || DISCOVERY_PORT,
        name: String(meta.displayName || p.name || p.deviceName || 'Loona Friend').replace(/^loona[:|\s-]*/i, '').trim() || 'Loona Friend',
        viewerId: meta.viewerId || '',
        avatar: meta.avatar || './public/assets/images/avatar-bw.png',
        hasLoona: isLoonaPeer(p),
        lastSeen: p.lastSeen || Date.now(),
      });
    });
    return out;
  }

  function buildJoinRouteForInvite(inv) {
    var UrlState = root.StreamFlix.UrlState;
    var item = inv.item || {
      id: inv.itemId,
      cleanTitle: inv.title,
      displayTitle: String(inv.title || '').toUpperCase(),
      mediaType: inv.mediaType || 'movie',
      poster: inv.poster || '',
      bg: inv.poster || '',
      url: inv.itemUrl || '',
      year: inv.year || null,
    };
    var base = UrlState && UrlState.buildPlayPageUrl
      ? UrlState.buildPlayPageUrl({
          item: item,
          season: inv.season || 1,
          ep: inv.episodeIndex || 0,
          epKey: inv.epKey || 'movie',
          pct: 0,
          streamUrl: inv.streamUrl || '',
        })
      : './play.html?title=' + encodeURIComponent(item.id || 'watch');
    var sep = base.indexOf('?') !== -1 ? '&' : '?';
    return (
      base +
      sep +
      'watchParty=1&wpRole=guest' +
      '&hostIp=' + encodeURIComponent(inv.hostIp || '') +
      '&hostPort=' + encodeURIComponent(String(inv.hostPort || DISCOVERY_PORT)) +
      '&hostName=' + encodeURIComponent(inv.hostName || 'Friend') +
      (inv.mediaPort ? '&mediaPort=' + encodeURIComponent(String(inv.mediaPort)) : '') +
      (inv.mediaId ? '&mediaId=' + encodeURIComponent(String(inv.mediaId)) : '') +
      (inv.sessionId ? '&wpSession=' + encodeURIComponent(String(inv.sessionId)) : '')
    );
  }

  function handleIncomingPacket(rawPayload, senderIp) {
    var msg = rawPayload;
    if (msg && msg.payload) msg = msg.payload;
    if (msg && msg.data && typeof msg.data === 'string') {
      try { msg = JSON.parse(msg.data); } catch (_) {}
    } else if (typeof msg === 'string') {
      try { msg = JSON.parse(msg); } catch (_) { return; }
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'loona_watch_invite') {
      var inv = Object.assign({}, msg, {
        hostIp: msg.hostIp || senderIp || '',
        receivedAt: Date.now(),
        expiresAt: Date.now() + 20 * 60 * 1000,
      });
      inv.joinRoute = buildJoinRouteForInvite(inv);
      saveActiveInvite(inv);

      // Pop top-attached flat black Dynamic Island with invite if available
      if (root.StreamFlix.Island && root.StreamFlix.Island.showInviteIsland) {
        root.StreamFlix.Island.showInviteIsland(inv);
      }
      // Also fire clean monochrome Christmas notification when in-app on browse
      if (root.Mach && root.Mach.notifications && typeof root.Mach.notifications.show === 'function' && root.StreamFlix.MachConfig) {
        var notifPayload = root.StreamFlix.MachConfig.buildChristmasInviteNotificationPayload(inv);
        root.Mach.notifications.show(notifPayload).catch(function () {});
      }
    } else if (msg.type === 'loona_watch_sync') {
      stateSyncListeners.forEach(function (fn) {
        try { fn(msg); } catch (_) {}
      });
    } else if (msg.type === 'loona_watch_join') {
      stateSyncListeners.forEach(function (fn) {
        try { fn(msg); } catch (_) {}
      });
    }
  }

  async function init() {
    if (!hasMachWifi()) {
      notifyListeners();
      return getSnapshot();
    }
    var wifi = root.Mach.wifi;
    var viewer = getViewer();

    if (!messageHooked) {
      messageHooked = true;
      if (typeof wifi.onPeers === 'function') {
        wifi.onPeers(function (evt) {
          var list = Array.isArray(evt) ? evt : (evt && evt.peers) || [];
          peers = normalizePeerList(list);
          notifyListeners();
        });
      }
      if (typeof wifi.onStatus === 'function') {
        wifi.onStatus(function (st) {
          wifiStatus = Object.assign({}, wifiStatus, st || {});
          notifyListeners();
        });
      }
      if (typeof wifi.onMessage === 'function') {
        wifi.onMessage(function (evt) {
          handleIncomingPacket(evt, evt && (evt.fromIp || evt.ip || evt.senderIp));
        });
      }
      if (typeof wifi.onUdpMessage === 'function') {
        wifi.onUdpMessage(function (evt) {
          handleIncomingPacket(evt, evt && (evt.fromIp || evt.ip));
        });
      }
    }

    try {
      wifiStatus = (await wifi.getStatus()) || wifiStatus;
    } catch (_) {}

    if (!tcpServerStarted && typeof wifi.startTcpServer === 'function') {
      tcpServerStarted = true;
      try {
        await wifi.startTcpServer({ port: DISCOVERY_PORT });
      } catch (_) {
        tcpServerStarted = false;
      }
    }

    if (!discoveryStarted) {
      discoveryStarted = true;
      try {
        await wifi.startDiscovery({
          port: DISCOVERY_PORT,
          name: 'Loona • ' + viewer.name,
          meta: {
            app: 'loona',
            viewerId: viewer.id,
            displayName: viewer.name,
            avatar: viewer.avatar,
            version: '2.0.0',
          },
        });
      } catch (_) {
        discoveryStarted = false;
      }
    }

    await refreshPeers();
    return getSnapshot();
  }

  async function refreshPeers() {
    if (!hasMachWifi()) return peers;
    try {
      wifiStatus = (await root.Mach.wifi.getStatus()) || wifiStatus;
    } catch (_) {}
    try {
      var list = await root.Mach.wifi.getPeers();
      var raw = Array.isArray(list) ? list : (list && list.peers) || [];
      peers = normalizePeerList(raw);
      try {
        if (root.localStorage) root.localStorage.setItem(PEERS_STATE_KEY, JSON.stringify(peers));
      } catch (_) {}
      notifyListeners();
    } catch (_) {}
    return peers;
  }

  async function ensureMediaExposedForInvite(item, epSpec) {
    if (!hasMachWifi() || typeof root.Mach.wifi.exposeMedia !== 'function') return null;
    var OPFS = root.StreamFlix.OPFS;
    var share = OPFS && OPFS.getHostShareSource ? OPFS.getHostShareSource(item, epSpec && epSpec.epKey, epSpec) : null;
    if (!share || !share.uri) return null;
    var mediaId = ((item && item.id) || 'loona') + '_' + ((epSpec && epSpec.epKey) || 'movie');
    try {
      var res = await root.Mach.wifi.exposeMedia({
        uri: share.uri,
        id: mediaId,
        mimeType: share.mimeType || 'video/mp4',
        title: (item && item.cleanTitle) || 'Loona Stream',
      });
      if (res && res.mediaId) {
        exposedMediaMap[mediaId] = res;
        return res;
      }
    } catch (_) {}
    return null;
  }

  async function sendWatchInvite(targetPeer, context) {
    var viewer = getViewer();
    var c = context || {};
    var item = c.item || {};
    var epSpec = c.epSpec || {};
    var sessionId = 'wp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);

    var lanInfo = await ensureMediaExposedForInvite(item, epSpec);
    var hostPort = DISCOVERY_PORT;
    var inv = {
      type: 'loona_watch_invite',
      sessionId: sessionId,
      hostViewerId: viewer.id,
      hostName: viewer.name,
      hostIp: (wifiStatus && wifiStatus.ip) || (lanInfo && lanInfo.ip) || '',
      hostPort: hostPort,
      mediaPort: lanInfo && lanInfo.port ? lanInfo.port : 0,
      mediaId: lanInfo && lanInfo.mediaId ? lanInfo.mediaId : '',
      itemId: item.id || '',
      title: item.cleanTitle || 'Movie',
      epLabel: item.mediaType === 'series' && epSpec.shortCode ? epSpec.shortCode : '',
      mediaType: item.mediaType || 'movie',
      poster: item.poster || '',
      itemUrl: item.url || '',
      year: item.year || null,
      season: c.season || 1,
      episodeIndex: epSpec.episodeIndex || 0,
      epKey: epSpec.epKey || 'movie',
      streamUrl: c.streamUrl || epSpec.streamUrl || '',
      currentTimeSec: Number(c.currentTimeSec) || 0,
      percent: Number(c.percent) || 0,
      isPlaying: Boolean(c.isPlaying),
      orientation: c.isLandscape ? 'landscape' : 'portrait',
      volumePct: typeof c.volumePct === 'number' ? c.volumePct : null,
      brightnessPct: typeof c.brightnessPct === 'number' ? c.brightnessPct : null,
      item: {
        id: item.id,
        cleanTitle: item.cleanTitle,
        displayTitle: item.displayTitle,
        kicker: item.kicker,
        mediaType: item.mediaType,
        poster: item.poster,
        bg: item.bg || item.poster,
        year: item.year,
        url: item.url,
        synopsis: item.synopsis,
        genres: item.genres,
      },
    };
    inv.joinRoute = buildJoinRouteForInvite(inv);

    // Embed monochrome Christmas-tagged native notification payload for backgrounded APK delivery
    if (root.StreamFlix.MachConfig) {
      inv.machNotification = root.StreamFlix.MachConfig.buildChristmasInviteNotificationPayload(inv);
    }

    setActiveSession({
      sessionId: sessionId,
      role: 'host',
      peerIp: targetPeer && targetPeer.ip ? targetPeer.ip : '',
      peerName: targetPeer && targetPeer.name ? targetPeer.name : 'All Nearby Peers',
      hostIp: inv.hostIp,
      mediaId: inv.mediaId,
      mediaPort: inv.mediaPort,
    });

    var jsonStr = JSON.stringify(inv);
    var sentOverWifi = false;
    if (hasMachWifi()) {
      try {
        if (targetPeer && targetPeer.ip && typeof root.Mach.wifi.sendToPeer === 'function') {
          await root.Mach.wifi.sendToPeer({ ip: targetPeer.ip, port: targetPeer.port || DISCOVERY_PORT, data: jsonStr });
          sentOverWifi = true;
        } else if (typeof root.Mach.wifi.sendBroadcast === 'function') {
          await root.Mach.wifi.sendBroadcast({ port: DISCOVERY_PORT, data: jsonStr });
          sentOverWifi = true;
        }
      } catch (_) {}
    }

    // Cloud push backup when target peer has a registered Levity viewerId and internet is online
    if (targetPeer && targetPeer.viewerId && root.Mach && root.Mach.notify && typeof root.Mach.notify.send === 'function' && (!root.navigator || root.navigator.onLine !== false)) {
      try {
        await root.Mach.notify.send({
          userId: targetPeer.viewerId,
          title: inv.machNotification ? inv.machNotification.title : '❄ Watch Together · ' + viewer.name,
          body: inv.machNotification ? inv.machNotification.body : 'Join ' + inv.title + ' in sync',
          iconBase64: root.StreamFlix.MachConfig ? root.StreamFlix.MachConfig.CHRISTMAS_MONO_DATA_URI : undefined,
          data: { route: inv.joinRoute, watchInvite: inv },
        });
      } catch (_) {}
    }

    return { ok: sentOverWifi || Boolean(targetPeer && targetPeer.viewerId), invite: inv };
  }

  async function broadcastPlaybackState(statePayload) {
    if (!hasMachWifi()) return;
    var viewer = getViewer();
    var packet = Object.assign(
      {
        type: 'loona_watch_sync',
        fromViewerId: viewer.id,
        fromName: viewer.name,
        ts: Date.now(),
      },
      statePayload || {}
    );
    var dataStr = JSON.stringify(packet);
    try {
      if (activeSession && activeSession.peerIp && typeof root.Mach.wifi.sendToPeer === 'function') {
        await root.Mach.wifi.sendToPeer({ ip: activeSession.peerIp, port: DISCOVERY_PORT, data: dataStr });
      } else if (peers.length > 0 && typeof root.Mach.wifi.sendToPeer === 'function') {
        await Promise.allSettled(
          peers.map(function (p) {
            return root.Mach.wifi.sendToPeer({ ip: p.ip, port: p.port || DISCOVERY_PORT, data: dataStr });
          })
        );
      } else if (typeof root.Mach.wifi.sendBroadcast === 'function') {
        await root.Mach.wifi.sendBroadcast({ port: DISCOVERY_PORT, data: dataStr });
      }
    } catch (_) {}
  }

  function resolvePeerLanStreamUrl(hostIp, mediaPort, mediaId) {
    if (!hostIp || !mediaPort || !mediaId) return '';
    if (root.Mach && root.Mach.wifi && typeof root.Mach.wifi.getLanProxyUrl === 'function') {
      return root.Mach.wifi.getLanProxyUrl(hostIp, mediaPort, mediaId);
    }
    return root.location.origin + '/__mach_lan__?ip=' + encodeURIComponent(hostIp) + '&port=' + Number(mediaPort) + '&id=' + encodeURIComponent(mediaId);
  }

  function acceptActiveInvite() {
    if (!activeInvite) return '';
    var route = activeInvite.joinRoute || buildJoinRouteForInvite(activeInvite);
    setActiveSession({
      sessionId: activeInvite.sessionId,
      role: 'guest',
      peerIp: activeInvite.hostIp || '',
      peerName: activeInvite.hostName || 'Host',
      hostIp: activeInvite.hostIp || '',
      mediaId: activeInvite.mediaId || '',
      mediaPort: activeInvite.mediaPort || 0,
    });
    saveActiveInvite(null);
    return route;
  }

  function dismissActiveInvite() {
    saveActiveInvite(null);
  }

  function getSnapshot() {
    return {
      supported: hasMachWifi(),
      wifiStatus: wifiStatus,
      peers: peers.slice(),
      loonaPeers: peers.filter(function (p) { return p.hasLoona; }),
      activeInvite: activeInvite,
      activeSession: activeSession,
    };
  }

  StreamFlix.WifiSync = {
    init: init,
    refreshPeers: refreshPeers,
    subscribe: subscribe,
    onSyncState: onSyncState,
    sendWatchInvite: sendWatchInvite,
    broadcastPlaybackState: broadcastPlaybackState,
    resolvePeerLanStreamUrl: resolvePeerLanStreamUrl,
    acceptActiveInvite: acceptActiveInvite,
    dismissActiveInvite: dismissActiveInvite,
    setActiveSession: setActiveSession,
    getSnapshot: getSnapshot,
  };
})(window);
