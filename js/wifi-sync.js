/**
 * Loona Wi-Fi Peer Watch Party, Zero-Data Shared Downloads & Low-Latency Sync Engine
 * - Discovers same-Wi-Fi devices with Loona installed (Mach.wifi)
 * - Exposes offline local videos over built-in HTTP/1.1 206 Byte-Range LAN Server
 * - "Shared Downloads" toggle lets nearby peers browse & stream offline videos with NO internet/data
 * - Tight monotonic-seq anti-echo sync (play/pause, seek, double-tap, 2x hold, speed, fit/stretch, vol, bright, landscape, episodes)
 * - Dual-path TCP + compact UDP invites, Mach.notify push hook, Dynamic Island acceptance, & loona_watch_join handshake
 */
(function (root) {
  'use strict';
  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});

  var DISCOVERY_PORT = 47890;
  var MEDIA_SERVER_PORT = 47892;
  var PEERS_STATE_KEY = 'loona_wifi_peers_v1';
  var ACTIVE_INVITE_KEY = 'loona_active_watch_invite_v1';
  var SYNC_ROLE_KEY = 'loona_watch_party_session_v1';
  var SHARE_DL_KEY = 'loona_share_downloads_v1';
  var SHARED_CAT_KEY = 'loona_shared_catalogs_v1';
  var INVITE_TTL_MS = 20 * 60 * 1000;
  var SEEN_INVITE_TTL_MS = 10 * 60 * 1000;

  var peers = [];
  var peerMap = {};
  var wifiStatus = { connected: false, ip: '', ipAddress: '', ssid: '' };
  var activeInvite = readStoredInvite();
  var activeSession = readStoredSession();
  var shareDownloadsEnabled = readShareDownloadsPref();
  var sharedCatalogsByPeer = readStoredSharedCatalogs();
  var listeners = [];
  var inviteListeners = [];
  var stateSyncListeners = [];
  var sharedCatalogListeners = [];
  var discoveryStarted = false;
  var tcpServerStarted = false;
  var messageHooked = false;
  var notifyHooked = false;
  var islandHooked = false;
  var bgStartedForWifi = false;
  var exposedMediaMap = {};
  var seenInviteIds = {};
  var localSyncSeq = 0;
  var lastAppliedSeqByPeer = {};
  var refreshTimer = null;

  function hasMachWifi() {
    return Boolean(root.Mach && root.Mach.wifi && typeof root.Mach.wifi.startDiscovery === 'function');
  }

  function readShareDownloadsPref() {
    try {
      return Boolean(root.localStorage && root.localStorage.getItem(SHARE_DL_KEY) === '1');
    } catch (_) {
      return false;
    }
  }

  function readStoredSharedCatalogs() {
    try {
      var raw = root.localStorage ? root.localStorage.getItem(SHARED_CAT_KEY) : null;
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function persistSharedCatalogs() {
    try {
      if (root.localStorage) {
        root.localStorage.setItem(SHARED_CAT_KEY, JSON.stringify(sharedCatalogsByPeer));
      }
    } catch (_) {}
  }

  function cleanRoute(rawRoute) {
    var r = String(rawRoute || '').trim();
    if (!r) return 'browse.html?joinInvite=1';
    while (r.indexOf('./') === 0) r = r.slice(2);
    if (r.charAt(0) === '/') r = r.slice(1);
    return r || 'browse.html?joinInvite=1';
  }

  function normalizeWifiStatus(st) {
    var s = Object.assign({}, wifiStatus, st || {});
    var ip = s.ip || s.ipAddress || '';
    s.ip = ip;
    s.ipAddress = ip;
    return s;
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
    inviteListeners.forEach(function (fn) {
      try { fn(activeInvite); } catch (_) {}
    });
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
    if (activeSession) {
      ensureBackgroundAlive('Loona · Watch Sync', 'Synced Wi-Fi session active');
    }
    notifyListeners();
  }

  function notifyListeners() {
    var snap = getSnapshot();
    listeners.forEach(function (fn) {
      try { fn(snap); } catch (_) {}
    });
  }

  function notifySharedCatalogListeners() {
    var list = getSharedCatalogs();
    sharedCatalogListeners.forEach(function (fn) {
      try { fn(list); } catch (_) {}
    });
    notifyListeners();
  }

  function subscribe(fn) {
    if (typeof fn === 'function' && listeners.indexOf(fn) === -1) {
      listeners.push(fn);
      try { fn(getSnapshot()); } catch (_) {}
    }
  }

  function onInvite(fn) {
    if (typeof fn === 'function' && inviteListeners.indexOf(fn) === -1) {
      inviteListeners.push(fn);
      if (activeInvite) {
        try { fn(activeInvite); } catch (_) {}
      }
    }
  }

  function onSyncState(fn) {
    if (typeof fn === 'function' && stateSyncListeners.indexOf(fn) === -1) {
      stateSyncListeners.push(fn);
    }
  }

  function onSharedCatalog(fn) {
    if (typeof fn === 'function' && sharedCatalogListeners.indexOf(fn) === -1) {
      sharedCatalogListeners.push(fn);
      try { fn(getSharedCatalogs()); } catch (_) {}
    }
  }

  function getViewer() {
    return root.StreamFlix.Storage && root.StreamFlix.Storage.getViewerProfile
      ? root.StreamFlix.Storage.getViewerProfile()
      : { id: 'viewer_default', name: 'Loona User' };
  }

  function ensureBackgroundAlive(title, body) {
    if (!root.Mach || !root.Mach.background) return;
    if (!bgStartedForWifi && typeof root.Mach.background.start === 'function') {
      bgStartedForWifi = true;
      try {
        root.Mach.background.start({
          title: title || 'Loona · Wi-Fi Sync',
          body: body || 'Ready for Watch Party & Shared Downloads',
          intervalMs: 15000,
        });
      } catch (_) {
        bgStartedForWifi = false;
      }
    }
    if (root.StreamFlix.MachConfig && root.StreamFlix.MachConfig.updateForegroundMonitoringCopy) {
      root.StreamFlix.MachConfig.updateForegroundMonitoringCopy(title, body);
    }
  }

  function safeParseJsonDeep(val) {
    var cur = val;
    var depth = 0;
    while (typeof cur === 'string' && depth < 4) {
      var trimmed = cur.trim();
      if (!trimmed || (trimmed.charAt(0) !== '{' && trimmed.charAt(0) !== '[')) break;
      try {
        cur = JSON.parse(trimmed);
        depth++;
      } catch (_) {
        break;
      }
    }
    return cur;
  }

  function isLoonaPeer(p) {
    if (!p) return false;
    var meta = safeParseJsonDeep(p.meta) || {};
    var appTag = String(meta.app || p.app || p.service || '').toLowerCase();
    var nameStr = String(p.name || p.deviceName || '').toLowerCase();
    return appTag === 'loona' || nameStr.indexOf('loona') !== -1 || Boolean(meta.viewerId);
  }

  function normalizePeerEntry(p) {
    if (!p || !p.ip) return null;
    var viewer = getViewer();
    if (wifiStatus.ip && p.ip === wifiStatus.ip) return null;
    var meta = safeParseJsonDeep(p.meta) || {};
    if (meta.viewerId && meta.viewerId === viewer.id) return null;
    return {
      ip: String(p.ip),
      nodeId: p.nodeId || '',
      port: Number(p.port) || DISCOVERY_PORT,
      name: String(meta.displayName || p.name || p.deviceName || 'Loona Friend')
        .replace(/^loona[:|\s•-]*/i, '')
        .trim() || 'Loona Friend',
      viewerId: meta.viewerId || '',
      avatar: meta.avatar || './public/assets/images/avatar-bw.png',
      hasLoona: isLoonaPeer(p),
      sharesDownloads: Boolean(meta.sharesDownloads),
      lastSeen: Number(p.lastSeen) || Date.now(),
    };
  }

  function rebuildPeersFromMap() {
    var now = Date.now();
    var list = [];
    Object.keys(peerMap).forEach(function (ip) {
      var entry = peerMap[ip];
      if (!entry || now - (entry.lastSeen || 0) > 45000) {
        delete peerMap[ip];
        return;
      }
      if (wifiStatus.ip && entry.ip === wifiStatus.ip) {
        delete peerMap[ip];
        return;
      }
      list.push(entry);
    });
    list.sort(function (a, b) {
      return (b.hasLoona ? 1 : 0) - (a.hasLoona ? 1 : 0) || (b.lastSeen - a.lastSeen);
    });
    peers = list;
    try {
      if (root.localStorage) root.localStorage.setItem(PEERS_STATE_KEY, JSON.stringify(peers));
    } catch (_) {}
    notifyListeners();
  }

  function upsertPeer(rawPeer) {
    var p = normalizePeerEntry(safeParseJsonDeep(rawPeer));
    if (!p) return;
    var isNew = !peerMap[p.ip] || peerMap[p.ip].sharesDownloads !== p.sharesDownloads;
    peerMap[p.ip] = p;
    rebuildPeersFromMap();
    if (isNew && p.hasLoona && p.sharesDownloads) {
      requestSharedCatalogFromPeer(p);
    }
  }

  function mergePeerList(rawList) {
    var arr = Array.isArray(rawList) ? rawList : [];
    var newlySharing = [];
    arr.forEach(function (raw) {
      var p = normalizePeerEntry(safeParseJsonDeep(raw));
      if (!p) return;
      var prev = peerMap[p.ip];
      if ((!prev || !prev.sharesDownloads) && p.hasLoona && p.sharesDownloads) {
        newlySharing.push(p);
      }
      peerMap[p.ip] = p;
    });
    rebuildPeersFromMap();
    newlySharing.forEach(requestSharedCatalogFromPeer);
  }

  function pruneSeenInvites() {
    var now = Date.now();
    Object.keys(seenInviteIds).forEach(function (k) {
      if (now - seenInviteIds[k] > SEEN_INVITE_TTL_MS) delete seenInviteIds[k];
    });
  }

  function buildJoinRouteForInvite(inv) {
    var UrlState = root.StreamFlix.UrlState;
    var item = inv.item || {
      id: inv.itemId || 'watch',
      cleanTitle: inv.title || 'Movie',
      displayTitle: String(inv.title || 'MOVIE').toUpperCase(),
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
          pct: Number(inv.percent) || 0,
          streamUrl: inv.streamUrl || '',
        })
      : 'play.html?title=' + encodeURIComponent(item.id || 'watch');
    base = cleanRoute(base);
    var sep = base.indexOf('?') !== -1 ? '&' : '?';
    var qs =
      'watchParty=1&wpRole=guest' +
      '&hostIp=' + encodeURIComponent(inv.hostIp || '') +
      '&hostPort=' + encodeURIComponent(String(inv.hostPort || DISCOVERY_PORT)) +
      '&hostName=' + encodeURIComponent(inv.hostName || 'Friend') +
      (inv.mediaPort ? '&mediaPort=' + encodeURIComponent(String(inv.mediaPort)) : '') +
      (inv.mediaId ? '&mediaId=' + encodeURIComponent(String(inv.mediaId)) : '') +
      (inv.sessionId ? '&wpSession=' + encodeURIComponent(String(inv.sessionId)) : '') +
      (typeof inv.currentTimeSec === 'number' && inv.currentTimeSec > 0
        ? '&wpTime=' + encodeURIComponent(String(Math.round(inv.currentTimeSec * 10) / 10))
        : '') +
      (typeof inv.isPlaying === 'boolean' ? '&wpPlaying=' + (inv.isPlaying ? '1' : '0') : '') +
      (inv.orientation === 'landscape' ? '&wpLand=1' : '') +
      (typeof inv.fitIndex === 'number' ? '&wpFit=' + encodeURIComponent(String(inv.fitIndex)) : '') +
      (typeof inv.speed === 'number' ? '&wpSpeed=' + encodeURIComponent(String(inv.speed)) : '') +
      (typeof inv.volumePct === 'number' ? '&wpVol=' + encodeURIComponent(String(Math.round(inv.volumePct))) : '') +
      (typeof inv.brightnessPct === 'number' ? '&wpBright=' + encodeURIComponent(String(Math.round(inv.brightnessPct))) : '');
    return cleanRoute(base + sep + qs);
  }

  function unwrapIncomingMessage(rawPayload) {
    var msg = safeParseJsonDeep(rawPayload);
    if (msg && msg.detail !== undefined) msg = safeParseJsonDeep(msg.detail);
    var senderIp = '';
    if (msg && typeof msg === 'object') {
      senderIp = msg.fromIp || msg.senderIp || msg.ip || '';
      if (msg.payload !== undefined) {
        var inner = safeParseJsonDeep(msg.payload);
        if (inner && typeof inner === 'object') msg = inner;
      }
      if (msg && msg.data !== undefined) {
        var dataObj = safeParseJsonDeep(msg.data);
        if (dataObj && typeof dataObj === 'object') {
          if (dataObj.watchInvite && typeof dataObj.watchInvite === 'object') {
            msg = dataObj.watchInvite;
          } else if (dataObj.type && String(dataObj.type).indexOf('loona_') === 0) {
            msg = dataObj;
          }
        }
      }
      if (msg && msg.watchInvite && typeof msg.watchInvite === 'object') {
        msg = msg.watchInvite;
      }
    }
    return { msg: msg, senderIp: senderIp };
  }

  function handleIncomingPacket(rawPayload, explicitSenderIp, sourceKind) {
    var unwrapped = unwrapIncomingMessage(rawPayload);
    var msg = unwrapped.msg;
    var senderIp = explicitSenderIp || unwrapped.senderIp || '';
    if (!msg || typeof msg !== 'object') return;

    var viewer = getViewer();
    var myIp = wifiStatus.ip || '';

    // 1. Shared Downloads catalog request (offline Wi-Fi library sharing!)
    if (msg.type === 'loona_shared_catalog_req') {
      if (msg.requesterViewerId && msg.requesterViewerId === viewer.id) return;
      if (myIp && senderIp && senderIp === myIp) return;
      var replyIp = msg.requesterIp || senderIp;
      var replyPort = Number(msg.requesterPort) || DISCOVERY_PORT;
      if (shareDownloadsEnabled && replyIp) {
        sendSharedCatalogToPeer(replyIp, replyPort);
      } else if (replyIp) {
        // Tell requester we turned sharing off so stale items clear immediately
        sendPacketDirect(replyIp, replyPort, JSON.stringify({
          type: 'loona_shared_catalog_res',
          hostViewerId: viewer.id,
          hostName: viewer.name,
          hostIp: myIp,
          sharing: false,
          items: [],
          ts: Date.now(),
        }));
      }
      return;
    }

    // 2. Shared Downloads catalog response
    if (msg.type === 'loona_shared_catalog_res') {
      if (msg.hostViewerId && msg.hostViewerId === viewer.id) return;
      if (myIp && senderIp && senderIp === myIp) return;
      var hIp = msg.hostIp || senderIp || '';
      if (!hIp) return;
      if (msg.sharing === false || !Array.isArray(msg.items) || msg.items.length === 0) {
        delete sharedCatalogsByPeer[hIp];
      } else {
        sharedCatalogsByPeer[hIp] = {
          hostIp: hIp,
          hostName: msg.hostName || 'Wi-Fi Peer',
          hostViewerId: msg.hostViewerId || '',
          mediaPort: Number(msg.mediaPort) || MEDIA_SERVER_PORT,
          updatedAt: Date.now(),
          items: msg.items.slice(0, 60),
        };
      }
      persistSharedCatalogs();
      notifySharedCatalogListeners();
      return;
    }

    // 3. Watch Party invite
    if (msg.type === 'loona_watch_invite') {
      if (msg.hostViewerId && viewer.id && msg.hostViewerId === viewer.id) return;
      if (sourceKind !== 'notify' && myIp && senderIp && senderIp === myIp) return;
      if (msg.targetViewerId && viewer.id && msg.targetViewerId !== viewer.id) return;
      if (msg.targetIp && myIp && msg.targetIp !== myIp) return;

      pruneSeenInvites();
      var sid = msg.sessionId ? String(msg.sessionId) : '';
      if (sid && seenInviteIds[sid]) return;
      if (sid) seenInviteIds[sid] = Date.now();

      var inv = Object.assign({}, msg, {
        hostIp: msg.hostIp || senderIp || '',
        hostPort: Number(msg.hostPort) || DISCOVERY_PORT,
        receivedAt: Date.now(),
        expiresAt: Date.now() + INVITE_TTL_MS,
      });
      inv.joinRoute = buildJoinRouteForInvite(inv);

      saveActiveInvite(inv);

      if (root.StreamFlix.Island && typeof root.StreamFlix.Island.showInviteIsland === 'function') {
        root.StreamFlix.Island.showInviteIsland(inv).catch(function () {});
      }

      if (
        sourceKind !== 'notify' &&
        root.Mach &&
        root.Mach.notifications &&
        typeof root.Mach.notifications.show === 'function' &&
        root.StreamFlix.MachConfig
      ) {
        var notifPayload = root.StreamFlix.MachConfig.buildChristmasInviteNotificationPayload(inv);
        root.Mach.notifications.show(notifPayload).catch(function () {});
      }
      return;
    }

    // 4. Low-latency Watch Party sync / join handshake
    if (msg.type === 'loona_watch_sync' || msg.type === 'loona_watch_join') {
      if (msg.fromViewerId && viewer.id && msg.fromViewerId === viewer.id) return;
      if (msg.guestViewerId && viewer.id && msg.guestViewerId === viewer.id) return;
      if (myIp && senderIp && senderIp === myIp) return;

      // Monotonic sequence guard eliminates stale / duplicated / out-of-order echo snaps
      if (msg.type === 'loona_watch_sync' && typeof msg.seq === 'number') {
        var peerKey = msg.fromViewerId || senderIp || 'peer';
        var lastSeq = lastAppliedSeqByPeer[peerKey];
        if (typeof lastSeq === 'number' && msg.seq <= lastSeq) {
          return;
        }
        lastAppliedSeqByPeer[peerKey] = msg.seq;
      }

      var enriched = Object.assign({}, msg, {
        fromIp: msg.fromIp || senderIp || msg.guestIp || msg.hostIp || '',
        transitMs: typeof msg.ts === 'number' ? Math.max(0, Math.min(2500, Date.now() - msg.ts)) : 0,
      });

      if (msg.type === 'loona_watch_join' && enriched.fromIp) {
        if (!activeSession || activeSession.role === 'host') {
          setActiveSession(
            Object.assign({}, activeSession || {}, {
              role: 'host',
              sessionId: enriched.sessionId || (activeSession && activeSession.sessionId) || '',
              peerIp: enriched.fromIp,
              peerName: enriched.guestName || (activeSession && activeSession.peerName) || 'Guest',
            })
          );
        }
      }

      stateSyncListeners.forEach(function (fn) {
        try { fn(enriched); } catch (_) {}
      });
    }
  }

  function hookNotifyAndIsland() {
    if (!notifyHooked && root.Mach && root.Mach.notify && typeof root.Mach.notify.onMessage === 'function') {
      notifyHooked = true;
      root.Mach.notify.onMessage(function (evt) {
        handleIncomingPacket(evt, '', 'notify');
      });
    }
    if (!notifyHooked && typeof root.addEventListener === 'function') {
      notifyHooked = true;
      root.addEventListener('mach-notify-message', function (evt) {
        handleIncomingPacket(evt, '', 'notify');
      });
    }
    if (!islandHooked && root.StreamFlix.Island && typeof root.StreamFlix.Island.onCommand === 'function') {
      islandHooked = true;
      root.StreamFlix.Island.onCommand(function (cmd) {
        if (!cmd || !cmd.type) return;
        if (cmd.type === 'acceptInvite') {
          var route = cmd.route || (cmd.invite && cmd.invite.joinRoute) || acceptActiveInvite();
          if (route) {
            if (cmd.invite && cmd.invite.sessionId) {
              setActiveSession({
                sessionId: cmd.invite.sessionId,
                role: 'guest',
                peerIp: cmd.invite.hostIp || '',
                peerName: cmd.invite.hostName || 'Host',
                hostIp: cmd.invite.hostIp || '',
                hostPort: Number(cmd.invite.hostPort) || DISCOVERY_PORT,
                mediaId: cmd.invite.mediaId || '',
                mediaPort: Number(cmd.invite.mediaPort) || 0,
              });
            }
            saveActiveInvite(null);
            root.location.href = './' + cleanRoute(route);
          }
        } else if (cmd.type === 'declineInvite') {
          dismissActiveInvite();
        }
      });
    }
  }

  async function exposeAllSharedDownloads() {
    if (!hasMachWifi() || typeof root.Mach.wifi.exposeMedia !== 'function') return [];
    var OPFS = root.StreamFlix.OPFS;
    if (!OPFS || typeof OPFS.getCompletedLocalCatalog !== 'function') return [];
    if (OPFS.reconcileNativeDownloadsQueue) {
      try { await OPFS.reconcileNativeDownloadsQueue(); } catch (_) {}
    }
    if (typeof root.Mach.wifi.startMediaServer === 'function') {
      try { await root.Mach.wifi.startMediaServer(MEDIA_SERVER_PORT); } catch (_) {}
    }
    var localList = OPFS.getCompletedLocalCatalog();
    var exposedItems = [];
    for (var i = 0; i < localList.length; i++) {
      var entry = localList[i];
      var mediaId = (entry.showId + '_' + entry.epKey).replace(/[^a-zA-Z0-9._-]/g, '_');
      try {
        var res = await root.Mach.wifi.exposeMedia({
          uriOrPath: entry.uri,
          id: mediaId,
          mimeType: 'video/mp4',
          title: entry.title + (entry.epLabel ? ' · ' + entry.epLabel : ''),
        });
        if (res && res.ok !== false && (res.id || res.mediaId)) {
          var info = {
            id: String(res.id || res.mediaId),
            port: Number(res.port) || MEDIA_SERVER_PORT,
            ipAddress: res.ipAddress || res.ip || wifiStatus.ip || '',
          };
          exposedMediaMap[mediaId] = info;
          exposedItems.push({
            showId: entry.showId,
            title: entry.title,
            epKey: entry.epKey,
            epLabel: entry.epLabel,
            epTitle: entry.epTitle,
            isMovie: entry.isMovie,
            mediaType: entry.mediaType,
            season: entry.season,
            episodeNumber: entry.episodeNumber,
            episodeIndex: entry.episodeIndex,
            year: entry.year,
            poster: entry.poster,
            url: entry.url,
            bytes: entry.bytes,
            mediaId: info.id,
            mediaPort: info.port,
          });
        }
      } catch (_) {}
    }
    if (shareDownloadsEnabled) {
      ensureBackgroundAlive(
        'Loona · Sharing Downloads',
        exposedItems.length > 0
          ? '❄ Sharing ' + exposedItems.length + ' offline video' + (exposedItems.length === 1 ? '' : 's') + ' over Wi-Fi'
          : 'Wi-Fi Download Sharing ready'
      );
    }
    return exposedItems;
  }

  async function sendSharedCatalogToPeer(targetIp, targetPort) {
    if (!hasMachWifi() || !shareDownloadsEnabled) return false;
    var viewer = getViewer();
    var items = await exposeAllSharedDownloads();
    var payload = JSON.stringify({
      type: 'loona_shared_catalog_res',
      hostViewerId: viewer.id,
      hostName: viewer.name,
      hostIp: wifiStatus.ip || '',
      mediaPort: MEDIA_SERVER_PORT,
      sharing: true,
      items: items,
      ts: Date.now(),
    });
    return sendPacketDirect(targetIp, targetPort || DISCOVERY_PORT, payload);
  }

  async function announceSharedDownloadsState() {
    if (!hasMachWifi()) return;
    var viewer = getViewer();
    if (!shareDownloadsEnabled) {
      var offJson = JSON.stringify({
        type: 'loona_shared_catalog_res',
        hostViewerId: viewer.id,
        hostName: viewer.name,
        hostIp: wifiStatus.ip || '',
        sharing: false,
        items: [],
        ts: Date.now(),
      });
      if (typeof root.Mach.wifi.sendBroadcast === 'function') {
        try { await root.Mach.wifi.sendBroadcast(DISCOVERY_PORT, offJson); } catch (_) {}
      }
      return;
    }
    var items = await exposeAllSharedDownloads();
    var resJson = JSON.stringify({
      type: 'loona_shared_catalog_res',
      hostViewerId: viewer.id,
      hostName: viewer.name,
      hostIp: wifiStatus.ip || '',
      mediaPort: MEDIA_SERVER_PORT,
      sharing: true,
      items: items,
      ts: Date.now(),
    });
    if (peers.length > 0) {
      await Promise.allSettled(
        peers.map(function (p) {
          return sendPacketDirect(p.ip, p.port || DISCOVERY_PORT, resJson);
        })
      );
    }
    // Restart discovery beacon with sharesDownloads: true so new peers discover immediately
    restartDiscoveryBeacon();
  }

  async function setShareDownloadsEnabled(enabled) {
    shareDownloadsEnabled = Boolean(enabled);
    try {
      if (root.localStorage) {
        if (shareDownloadsEnabled) root.localStorage.setItem(SHARE_DL_KEY, '1');
        else root.localStorage.removeItem(SHARE_DL_KEY);
      }
    } catch (_) {}
    notifyListeners();
    if (shareDownloadsEnabled) {
      await init();
      await announceSharedDownloadsState();
    } else {
      await announceSharedDownloadsState();
      restartDiscoveryBeacon();
    }
    return shareDownloadsEnabled;
  }

  function isShareDownloadsEnabled() {
    return shareDownloadsEnabled;
  }

  async function requestSharedCatalogFromPeer(peer) {
    if (!hasMachWifi() || !peer || !peer.ip) return;
    var viewer = getViewer();
    var reqJson = JSON.stringify({
      type: 'loona_shared_catalog_req',
      requesterViewerId: viewer.id,
      requesterName: viewer.name,
      requesterIp: wifiStatus.ip || '',
      requesterPort: DISCOVERY_PORT,
      ts: Date.now(),
    });
    await sendPacketDirect(peer.ip, peer.port || DISCOVERY_PORT, reqJson);
  }

  async function requestSharedCatalogs() {
    if (!hasMachWifi()) return getSharedCatalogs();
    var viewer = getViewer();
    var reqJson = JSON.stringify({
      type: 'loona_shared_catalog_req',
      requesterViewerId: viewer.id,
      requesterName: viewer.name,
      requesterIp: wifiStatus.ip || '',
      requesterPort: DISCOVERY_PORT,
      ts: Date.now(),
    });
    if (typeof root.Mach.wifi.sendBroadcast === 'function') {
      try { await root.Mach.wifi.sendBroadcast(DISCOVERY_PORT, reqJson); } catch (_) {}
    }
    if (peers.length > 0) {
      await Promise.allSettled(
        peers.map(function (p) {
          return sendPacketDirect(p.ip, p.port || DISCOVERY_PORT, reqJson);
        })
      );
    }
    return getSharedCatalogs();
  }

  function getSharedCatalogs() {
    var out = [];
    Object.keys(sharedCatalogsByPeer).forEach(function (ip) {
      var rec = sharedCatalogsByPeer[ip];
      if (!rec || !Array.isArray(rec.items) || rec.items.length === 0) return;
      if (wifiStatus.ip && ip === wifiStatus.ip) return;
      out.push(rec);
    });
    return out;
  }

  async function restartDiscoveryBeacon() {
    if (!hasMachWifi()) return;
    var viewer = getViewer();
    try {
      await root.Mach.wifi.startDiscovery({
        port: DISCOVERY_PORT,
        name: 'Loona • ' + viewer.name,
        meta: {
          app: 'loona',
          viewerId: viewer.id,
          displayName: viewer.name,
          avatar: viewer.avatar,
          sharesDownloads: shareDownloadsEnabled,
          version: '2.3.0',
        },
      });
    } catch (_) {}
  }

  async function init() {
    hookNotifyAndIsland();

    if (!hasMachWifi()) {
      notifyListeners();
      return getSnapshot();
    }
    var wifi = root.Mach.wifi;
    var viewer = getViewer();

    if (!messageHooked) {
      messageHooked = true;
      if (typeof wifi.onPeer === 'function') {
        wifi.onPeer(function (evt) {
          var d = evt && evt.detail !== undefined ? evt.detail : evt;
          if (Array.isArray(d)) mergePeerList(d);
          else if (d && Array.isArray(d.peers)) mergePeerList(d.peers);
          else upsertPeer(d);
        });
      }
      if (typeof wifi.onMessage === 'function') {
        wifi.onMessage(function (evt) {
          var d = safeParseJsonDeep(evt && evt.detail !== undefined ? evt.detail : evt);
          var sender = d && (d.fromIp || d.ip || d.senderIp);
          handleIncomingPacket(d, sender, 'wifi');
        });
      }
    }

    try {
      wifiStatus = normalizeWifiStatus(await wifi.getStatus());
    } catch (_) {}

    if (!tcpServerStarted && typeof wifi.startServer === 'function') {
      tcpServerStarted = true;
      try {
        var srvRes = await wifi.startServer(DISCOVERY_PORT);
        if (srvRes && srvRes.ok === false) tcpServerStarted = false;
        if (srvRes && srvRes.ipAddress) wifiStatus = normalizeWifiStatus(srvRes);
      } catch (_) {
        tcpServerStarted = false;
      }
    }

    if (!discoveryStarted) {
      discoveryStarted = true;
      try {
        var discRes = await wifi.startDiscovery({
          port: DISCOVERY_PORT,
          name: 'Loona • ' + viewer.name,
          meta: {
            app: 'loona',
            viewerId: viewer.id,
            displayName: viewer.name,
            avatar: viewer.avatar,
            sharesDownloads: shareDownloadsEnabled,
            version: '2.3.0',
          },
        });
        if (discRes && discRes.ok === false) discoveryStarted = false;
        if (discRes && discRes.ipAddress) wifiStatus = normalizeWifiStatus(discRes);
      } catch (_) {
        discoveryStarted = false;
      }
    }

    await refreshPeers();

    if (shareDownloadsEnabled) {
      exposeAllSharedDownloads().catch(function () {});
    }

    if (!refreshTimer && typeof root.setInterval === 'function') {
      refreshTimer = root.setInterval(function () {
        if (!root.document || !root.document.hidden) {
          refreshPeers();
        }
      }, 6000);
    }

    return getSnapshot();
  }

  async function refreshPeers() {
    if (!hasMachWifi()) return peers;
    try {
      wifiStatus = normalizeWifiStatus(await root.Mach.wifi.getStatus());
    } catch (_) {}
    try {
      var list = await root.Mach.wifi.getPeers();
      var raw = Array.isArray(list) ? list : (list && list.peers) || [];
      mergePeerList(raw);
    } catch (_) {}
    return peers;
  }

  async function ensureMediaExposedForInvite(item, epSpec) {
    if (!hasMachWifi() || typeof root.Mach.wifi.exposeMedia !== 'function') return null;
    var OPFS = root.StreamFlix.OPFS;
    var share = OPFS && OPFS.getHostShareSource ? OPFS.getHostShareSource(item, epSpec && epSpec.epKey, epSpec) : null;
    if (!share || !share.uri) {
      if (OPFS && OPFS.reconcileNativeDownloadsQueue) {
        try { await OPFS.reconcileNativeDownloadsQueue(); } catch (_) {}
        share = OPFS.getHostShareSource ? OPFS.getHostShareSource(item, epSpec && epSpec.epKey, epSpec) : null;
      }
    }
    if (!share || !share.uri) return null;
    var mediaId = (((item && item.id) || 'loona') + '_' + ((epSpec && epSpec.epKey) || 'movie'))
      .replace(/[^a-zA-Z0-9._-]/g, '_');
    try {
      var res = await root.Mach.wifi.exposeMedia({
        uriOrPath: share.uri,
        id: mediaId,
        mimeType: 'video/mp4',
        title: (item && item.cleanTitle) || 'Loona Stream',
      });
      var resolvedId = res && (res.id || res.mediaId);
      if (res && res.ok !== false && resolvedId) {
        var info = {
          id: resolvedId,
          mediaId: resolvedId,
          ip: res.ipAddress || res.ip || wifiStatus.ip || '',
          ipAddress: res.ipAddress || res.ip || wifiStatus.ip || '',
          port: Number(res.port) || MEDIA_SERVER_PORT,
          url: res.url || '',
        };
        exposedMediaMap[mediaId] = info;
        return info;
      }
    } catch (_) {}
    return null;
  }

  function makeCompactInviteForUdp(inv) {
    var compact = {
      type: inv.type,
      sessionId: inv.sessionId,
      hostViewerId: inv.hostViewerId,
      hostName: inv.hostName,
      hostIp: inv.hostIp,
      hostPort: inv.hostPort,
      targetIp: inv.targetIp || '',
      targetViewerId: inv.targetViewerId || '',
      mediaPort: inv.mediaPort || 0,
      mediaId: inv.mediaId || '',
      itemId: inv.itemId || '',
      title: inv.title || 'Movie',
      epLabel: inv.epLabel || '',
      mediaType: inv.mediaType || 'movie',
      poster: inv.poster || '',
      itemUrl: inv.itemUrl || '',
      year: inv.year || null,
      season: inv.season || 1,
      episodeIndex: inv.episodeIndex || 0,
      epKey: inv.epKey || 'movie',
      streamUrl: inv.streamUrl || '',
      currentTimeSec: inv.currentTimeSec || 0,
      percent: inv.percent || 0,
      isPlaying: Boolean(inv.isPlaying),
      orientation: inv.orientation || 'portrait',
      fitIndex: typeof inv.fitIndex === 'number' ? inv.fitIndex : 0,
      speed: typeof inv.speed === 'number' ? inv.speed : 1,
      volumePct: inv.volumePct,
      brightnessPct: inv.brightnessPct,
      joinRoute: inv.joinRoute,
    };
    if (root.StreamFlix.MachConfig) {
      compact.machNotification = root.StreamFlix.MachConfig.buildChristmasInviteNotificationPayload(inv, { compact: true });
    }
    return compact;
  }

  async function sendPacketDirect(targetIp, targetPort, jsonStr) {
    if (!hasMachWifi() || !targetIp || typeof root.Mach.wifi.sendToPeer !== 'function') return false;
    try {
      var res = await root.Mach.wifi.sendToPeer(String(targetIp), Number(targetPort) || DISCOVERY_PORT, jsonStr);
      return Boolean(res && res.ok);
    } catch (_) {
      return false;
    }
  }

  async function sendPacketReliable(targetIp, targetPort, fullJson, compactJson) {
    if (!hasMachWifi()) return false;
    var wifi = root.Mach.wifi;
    var port = Number(targetPort) || DISCOVERY_PORT;
    var sent = false;

    if (targetIp && typeof wifi.sendToPeer === 'function') {
      sent = await sendPacketDirect(targetIp, port, fullJson);
      if (!sent && typeof wifi.sendBroadcast === 'function') {
        try {
          var bRes = await wifi.sendBroadcast(DISCOVERY_PORT, compactJson || fullJson);
          if (bRes && bRes.ok !== false) sent = true;
        } catch (_) {}
      }
      return sent;
    }

    if (typeof wifi.sendBroadcast === 'function') {
      try {
        var udpRes = await wifi.sendBroadcast(DISCOVERY_PORT, compactJson || fullJson);
        if (udpRes && udpRes.ok !== false) sent = true;
      } catch (_) {}
    }
    if (peers.length > 0 && typeof wifi.sendToPeer === 'function') {
      var results = await Promise.allSettled(
        peers.map(function (p) {
          return wifi.sendToPeer(String(p.ip), Number(p.port) || DISCOVERY_PORT, fullJson);
        })
      );
      results.forEach(function (r) {
        if (r.status === 'fulfilled' && r.value && r.value.ok) sent = true;
      });
    }
    return sent;
  }

  async function sendWatchInvite(targetPeer, context) {
    await init();
    var viewer = getViewer();
    var c = context || {};
    var item = c.item || {};
    var epSpec = c.epSpec || {};
    var sessionId = 'wp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);

    var lanInfo = await ensureMediaExposedForInvite(item, epSpec);
    var hostPort = DISCOVERY_PORT;
    var hostIp = (wifiStatus && wifiStatus.ip) || (lanInfo && lanInfo.ipAddress) || '';
    var resolvedStream = c.streamUrl || epSpec.streamUrl || '';

    var inv = {
      type: 'loona_watch_invite',
      sessionId: sessionId,
      hostViewerId: viewer.id,
      hostName: viewer.name,
      hostIp: hostIp,
      hostPort: hostPort,
      targetIp: targetPeer && targetPeer.ip ? String(targetPeer.ip) : '',
      targetViewerId: targetPeer && targetPeer.viewerId ? String(targetPeer.viewerId) : '',
      mediaPort: lanInfo && lanInfo.port ? Number(lanInfo.port) : 0,
      mediaId: lanInfo && lanInfo.id ? String(lanInfo.id) : '',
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
      streamUrl: resolvedStream,
      currentTimeSec: Number(c.currentTimeSec) || 0,
      percent: Number(c.percent) || 0,
      isPlaying: Boolean(c.isPlaying),
      orientation: c.isLandscape ? 'landscape' : 'portrait',
      fitIndex: typeof c.fitIndex === 'number' ? c.fitIndex : 0,
      speed: typeof c.speed === 'number' ? c.speed : 1,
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

    if (root.StreamFlix.MachConfig) {
      inv.machNotification = root.StreamFlix.MachConfig.buildChristmasInviteNotificationPayload(inv);
    }

    setActiveSession({
      sessionId: sessionId,
      role: 'host',
      peerIp: targetPeer && targetPeer.ip ? targetPeer.ip : '',
      peerName: targetPeer && targetPeer.name ? targetPeer.name : 'All Nearby Peers',
      hostIp: hostIp,
      hostPort: hostPort,
      mediaId: inv.mediaId,
      mediaPort: inv.mediaPort,
      streamUrl: resolvedStream,
    });

    var fullJson = JSON.stringify(inv);
    var compactJson = JSON.stringify(makeCompactInviteForUdp(inv));
    var sentOverWifi = await sendPacketReliable(
      targetPeer && targetPeer.ip ? targetPeer.ip : '',
      targetPeer && targetPeer.port ? targetPeer.port : DISCOVERY_PORT,
      fullJson,
      compactJson
    );

    var sentOverCloud = false;
    if (
      targetPeer &&
      targetPeer.viewerId &&
      root.Mach &&
      root.Mach.notify &&
      typeof root.Mach.notify.send === 'function' &&
      (!root.navigator || root.navigator.onLine !== false)
    ) {
      try {
        var notif = inv.machNotification || {};
        var nRes = await root.Mach.notify.send({
          id: 77401,
          userId: targetPeer.viewerId,
          title: notif.title || '❄ Watch Together · ' + viewer.name,
          body: notif.body || 'Join ' + inv.title + ' in sync over Wi-Fi',
          route: inv.joinRoute,
          iconBase64: root.StreamFlix.MachConfig ? root.StreamFlix.MachConfig.CHRISTMAS_MONO_DATA_URI : undefined,
          smallIconMonochrome: true,
          accentColor: '#FFFFFF',
          tag: 'loona_watch_invite',
          data: {
            route: inv.joinRoute,
            watchInvite: makeCompactInviteForUdp(inv),
          },
        });
        if (nRes && nRes.ok !== false) sentOverCloud = true;
      } catch (_) {}
    }

    return { ok: sentOverWifi || sentOverCloud, sentOverWifi: sentOverWifi, sentOverCloud: sentOverCloud, invite: inv };
  }

  async function sendJoinAck(hostIp, hostPort, sessionId) {
    if (!hasMachWifi()) return false;
    var viewer = getViewer();
    var packet = {
      type: 'loona_watch_join',
      sessionId: sessionId || (activeSession && activeSession.sessionId) || '',
      guestViewerId: viewer.id,
      guestName: viewer.name,
      guestIp: wifiStatus.ip || '',
      ts: Date.now(),
    };
    var jsonStr = JSON.stringify(packet);
    return sendPacketReliable(hostIp || (activeSession && activeSession.hostIp) || '', hostPort || DISCOVERY_PORT, jsonStr, jsonStr);
  }

  async function broadcastPlaybackState(statePayload) {
    if (!hasMachWifi()) return;
    var viewer = getViewer();
    localSyncSeq += 1;
    var packet = Object.assign(
      {
        type: 'loona_watch_sync',
        seq: localSyncSeq,
        sessionId: (activeSession && activeSession.sessionId) || '',
        fromViewerId: viewer.id,
        fromName: viewer.name,
        hostIp: wifiStatus.ip || (activeSession && activeSession.hostIp) || '',
        ts: Date.now(),
      },
      statePayload || {}
    );
    var dataStr = JSON.stringify(packet);
    var targetIp = activeSession && activeSession.peerIp ? activeSession.peerIp : '';
    // Fast direct TCP when peer IP is known to avoid UDP echo storms
    if (targetIp) {
      var ok = await sendPacketDirect(targetIp, DISCOVERY_PORT, dataStr);
      if (!ok) {
        await sendPacketReliable('', DISCOVERY_PORT, dataStr, dataStr);
      }
      return;
    }
    await sendPacketReliable('', DISCOVERY_PORT, dataStr, dataStr);
  }

  function resolvePeerLanStreamUrl(hostIp, mediaPort, mediaId) {
    if (!hostIp || !mediaPort || !mediaId) return '';
    var rawUrl = 'http://' + hostIp + ':' + Number(mediaPort) + '/media/' + encodeURIComponent(String(mediaId));
    if (root.Mach && root.Mach.wifi && typeof root.Mach.wifi.getLanProxyUrl === 'function') {
      return root.Mach.wifi.getLanProxyUrl(rawUrl);
    }
    return rawUrl;
  }

  function acceptActiveInvite() {
    if (!activeInvite) return '';
    var route = cleanRoute(activeInvite.joinRoute || buildJoinRouteForInvite(activeInvite));
    setActiveSession({
      sessionId: activeInvite.sessionId,
      role: 'guest',
      peerIp: activeInvite.hostIp || '',
      peerName: activeInvite.hostName || 'Host',
      hostIp: activeInvite.hostIp || '',
      hostPort: Number(activeInvite.hostPort) || DISCOVERY_PORT,
      mediaId: activeInvite.mediaId || '',
      mediaPort: Number(activeInvite.mediaPort) || 0,
      streamUrl: activeInvite.streamUrl || '',
    });
    saveActiveInvite(null);
    return './' + route;
  }

  function dismissActiveInvite() {
    saveActiveInvite(null);
  }

  function getActiveInvite() {
    return activeInvite;
  }

  function getSnapshot() {
    return {
      supported: hasMachWifi(),
      wifiStatus: wifiStatus,
      peers: peers.slice(),
      loonaPeers: peers.filter(function (p) { return p.hasLoona; }),
      activeInvite: activeInvite,
      activeSession: activeSession,
      shareDownloadsEnabled: shareDownloadsEnabled,
      sharedCatalogs: getSharedCatalogs(),
    };
  }

  hookNotifyAndIsland();

  StreamFlix.WifiSync = {
    init: init,
    refreshPeers: refreshPeers,
    subscribe: subscribe,
    onInvite: onInvite,
    onSyncState: onSyncState,
    onSharedCatalog: onSharedCatalog,
    isShareDownloadsEnabled: isShareDownloadsEnabled,
    setShareDownloadsEnabled: setShareDownloadsEnabled,
    requestSharedCatalogs: requestSharedCatalogs,
    getSharedCatalogs: getSharedCatalogs,
    exposeAllSharedDownloads: exposeAllSharedDownloads,
    ensureMediaExposedForInvite: ensureMediaExposedForInvite,
    sendWatchInvite: sendWatchInvite,
    sendJoinAck: sendJoinAck,
    broadcastPlaybackState: broadcastPlaybackState,
    resolvePeerLanStreamUrl: resolvePeerLanStreamUrl,
    acceptActiveInvite: acceptActiveInvite,
    dismissActiveInvite: dismissActiveInvite,
    getActiveInvite: getActiveInvite,
    setActiveSession: setActiveSession,
    getSnapshot: getSnapshot,
    cleanRoute: cleanRoute,
  };
})(window);
