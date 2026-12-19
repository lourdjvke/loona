/**
 * Loona Wi-Fi Peer Watch Party & In-Sync Playback Engine
 * - Discovers same-Wi-Fi devices with Loona installed (Mach.wifi)
 * - Exposes offline local videos over LAN HTTP 206 Server for peer streaming
 * - Sends invites over TCP (positional Mach.wifi API) + compact UDP fallback + cloud push
 * - Receives invites via Wi-Fi TCP, UDP broadcast, AND Mach.notify push events
 * - Shows invites in-app, via native notification (deduped ID 77401), AND Dynamic Island
 * - Supports live loona_watch_join handshake so accepting auto-patches stream & syncs state
 */
(function (root) {
  'use strict';
  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});

  var DISCOVERY_PORT = 47890;
  var PEERS_STATE_KEY = 'loona_wifi_peers_v1';
  var ACTIVE_INVITE_KEY = 'loona_active_watch_invite_v1';
  var SYNC_ROLE_KEY = 'loona_watch_party_session_v1';
  var INVITE_TTL_MS = 20 * 60 * 1000;
  var SEEN_INVITE_TTL_MS = 10 * 60 * 1000;

  var peers = [];
  var peerMap = {};
  var wifiStatus = { connected: false, ip: '', ipAddress: '', ssid: '' };
  var activeInvite = readStoredInvite();
  var activeSession = readStoredSession();
  var listeners = [];
  var inviteListeners = [];
  var stateSyncListeners = [];
  var discoveryStarted = false;
  var tcpServerStarted = false;
  var messageHooked = false;
  var notifyHooked = false;
  var islandHooked = false;
  var exposedMediaMap = {};
  var seenInviteIds = {};
  var refreshTimer = null;

  function hasMachWifi() {
    return Boolean(root.Mach && root.Mach.wifi && typeof root.Mach.wifi.startDiscovery === 'function');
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

  function getViewer() {
    return root.StreamFlix.Storage && root.StreamFlix.Storage.getViewerProfile
      ? root.StreamFlix.Storage.getViewerProfile()
      : { id: 'viewer_default', name: 'Loona User' };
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
    peerMap[p.ip] = p;
    rebuildPeersFromMap();
  }

  function mergePeerList(rawList) {
    var arr = Array.isArray(rawList) ? rawList : [];
    arr.forEach(function (raw) {
      var p = normalizePeerEntry(safeParseJsonDeep(raw));
      if (p) peerMap[p.ip] = p;
    });
    rebuildPeersFromMap();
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
      (typeof inv.volumePct === 'number' ? '&wpVol=' + encodeURIComponent(String(Math.round(inv.volumePct))) : '') +
      (typeof inv.brightnessPct === 'number' ? '&wpBright=' + encodeURIComponent(String(Math.round(inv.brightnessPct))) : '');
    return cleanRoute(base + sep + qs);
  }

  function unwrapIncomingMessage(rawPayload) {
    var msg = safeParseJsonDeep(rawPayload);
    if (msg && msg.detail !== undefined) {
      msg = safeParseJsonDeep(msg.detail);
    }
    var senderIp = '';
    if (msg && typeof msg === 'object') {
      senderIp = msg.fromIp || msg.senderIp || msg.ip || '';
      if (msg.payload !== undefined) {
        var inner = safeParseJsonDeep(msg.payload);
        if (inner && typeof inner === 'object') {
          msg = inner;
        }
      }
      if (msg && msg.data !== undefined) {
        var dataObj = safeParseJsonDeep(msg.data);
        if (dataObj && typeof dataObj === 'object') {
          if (dataObj.watchInvite && typeof dataObj.watchInvite === 'object') {
            msg = dataObj.watchInvite;
          } else if (dataObj.type && String(dataObj.type).indexOf('loona_watch_') === 0) {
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

    if (msg.type === 'loona_watch_invite') {
      // Ignore self-sent echoes
      if (msg.hostViewerId && viewer.id && msg.hostViewerId === viewer.id) return;
      if (sourceKind !== 'notify' && myIp && senderIp && senderIp === myIp) return;

      // Ignore targeted invites meant for another device
      if (msg.targetViewerId && viewer.id && msg.targetViewerId !== viewer.id) return;
      if (msg.targetIp && myIp && msg.targetIp !== myIp) return;

      // Deduplicate redundant TCP + UDP + Cloud Push deliveries by sessionId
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

      // Persist invite in-app (browse slim bar + player floating banner)
      saveActiveInvite(inv);

      // Pop top-attached flat matte black Dynamic Island invite card
      if (root.StreamFlix.Island && typeof root.StreamFlix.Island.showInviteIsland === 'function') {
        root.StreamFlix.Island.showInviteIsland(inv).catch(function () {});
      }

      // Ensure native notification is shown/updated with deterministic ID 77401 (no duplicate stack!)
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

    if (msg.type === 'loona_watch_sync' || msg.type === 'loona_watch_join') {
      if (msg.fromViewerId && viewer.id && msg.fromViewerId === viewer.id) return;
      if (msg.guestViewerId && viewer.id && msg.guestViewerId === viewer.id) return;
      if (myIp && senderIp && senderIp === myIp) return;

      var enriched = Object.assign({}, msg, {
        fromIp: msg.fromIp || senderIp || msg.guestIp || msg.hostIp || '',
      });

      // Track latest guest IP automatically on the host so sync packets flow directly over TCP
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

    // Real Mach.wifi API: startServer(port) with positional number arg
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
            version: '2.2.0',
          },
        });
        if (discRes && discRes.ok === false) discoveryStarted = false;
        if (discRes && discRes.ipAddress) wifiStatus = normalizeWifiStatus(discRes);
      } catch (_) {
        discoveryStarted = false;
      }
    }

    await refreshPeers();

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
    if (!share || !share.uri) return null;
    var mediaId = (((item && item.id) || 'loona') + '_' + ((epSpec && epSpec.epKey) || 'movie'))
      .replace(/[^a-zA-Z0-9._-]/g, '_');
    try {
      var res = await root.Mach.wifi.exposeMedia({
        uri: share.uri,
        id: mediaId,
        mimeType: share.mimeType || 'video/mp4',
        title: (item && item.cleanTitle) || 'Loona Stream',
      });
      var resolvedId = res && (res.id || res.mediaId);
      if (res && res.ok !== false && resolvedId) {
        var info = {
          id: resolvedId,
          mediaId: resolvedId,
          ip: res.ipAddress || res.ip || wifiStatus.ip || '',
          ipAddress: res.ipAddress || res.ip || wifiStatus.ip || '',
          port: Number(res.port) || 47892,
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
      volumePct: inv.volumePct,
      brightnessPct: inv.brightnessPct,
      joinRoute: inv.joinRoute,
    };
    if (root.StreamFlix.MachConfig) {
      compact.machNotification = root.StreamFlix.MachConfig.buildChristmasInviteNotificationPayload(inv, { compact: true });
    }
    return compact;
  }

  async function sendPacketReliable(targetIp, targetPort, fullJson, compactJson) {
    if (!hasMachWifi()) return false;
    var wifi = root.Mach.wifi;
    var port = Number(targetPort) || DISCOVERY_PORT;
    var sent = false;

    if (targetIp && typeof wifi.sendToPeer === 'function') {
      try {
        // Real Mach.wifi API: sendToPeer(ip, port, payloadStr)
        var tcpRes = await wifi.sendToPeer(String(targetIp), port, fullJson);
        if (tcpRes && tcpRes.ok) {
          sent = true;
        }
      } catch (_) {}
      // If direct TCP failed, immediately fall back to compact UDP broadcast
      if (!sent && typeof wifi.sendBroadcast === 'function') {
        try {
          var bRes = await wifi.sendBroadcast(DISCOVERY_PORT, compactJson || fullJson);
          if (bRes && bRes.ok !== false) sent = true;
        } catch (_) {}
      }
      return sent;
    }

    // Broadcast to all nearby peers: send compact UDP broadcast AND direct TCP to every discovered peer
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

    // Cloud push backup when target peer has a registered viewerId and internet is online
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
    var packet = Object.assign(
      {
        type: 'loona_watch_sync',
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
    await sendPacketReliable(targetIp, DISCOVERY_PORT, dataStr, dataStr);
  }

  function resolvePeerLanStreamUrl(hostIp, mediaPort, mediaId) {
    if (!hostIp || !mediaPort || !mediaId) return '';
    var rawUrl = 'http://' + hostIp + ':' + Number(mediaPort) + '/media/' + encodeURIComponent(String(mediaId));
    if (root.Mach && root.Mach.wifi && typeof root.Mach.wifi.getLanProxyUrl === 'function') {
      // Real Mach.wifi API: getLanProxyUrl(rawUrl) takes 1 full URL arg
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
    };
  }

  // Hook notify/island immediately on script load so early push messages aren't missed
  hookNotifyAndIsland();

  StreamFlix.WifiSync = {
    init: init,
    refreshPeers: refreshPeers,
    subscribe: subscribe,
    onInvite: onInvite,
    onSyncState: onSyncState,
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
