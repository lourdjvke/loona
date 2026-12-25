/**
 * Loona Reusable Frosted-Glass Cast / Watch Together Sheet
 * - Tap a peer to send a Wi-Fi Watch Together invite immediately (real WifiSync protocol)
 * - Long-press (450ms) a peer to enter multi-select mode for group requests
 * - Snappy spring animation + borderless frosted glass + Android Back history layer
 */
(function (root) {
  'use strict';
  var SF = (root.StreamFlix = root.StreamFlix || {});
  var backdropEl = null;
  var sheetEl = null;
  var listEl = null;
  var subEl = null;
  var footEl = null;
  var hintEl = null;
  var isOpen = false;
  var multiMode = false;
  var selectedIps = new Set();
  var sentIps = new Set();
  var sendingIps = new Set();
  var currentContextFn = null;
  var currentTheme = 'dark';
  var currentToast = null;
  var unsubscribePeers = null;

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function getPeers() {
    try {
      if (SF.WifiSync && typeof SF.WifiSync.getPeers === 'function') {
        return SF.WifiSync.getPeers() || [];
      }
      if (SF.WifiSync && typeof SF.WifiSync.getState === 'function') {
        var st = SF.WifiSync.getState();
        return (st && Array.isArray(st.peers)) ? st.peers : [];
      }
    } catch (_) {}
    return [];
  }

  function toast(msg) {
    if (typeof currentToast === 'function') {
      currentToast(msg);
      return;
    }
    var pill = document.getElementById('playToastPill') || document.getElementById('toastPill');
    if (pill) {
      pill.textContent = msg;
      pill.classList.add('is-visible');
      clearTimeout(pill._lcsTimer);
      pill._lcsTimer = setTimeout(function () { pill.classList.remove('is-visible'); }, 2400);
    }
  }

  function ensureDom() {
    if (backdropEl) return;
    backdropEl = document.createElement('div');
    backdropEl.className = 'lcs-backdrop';
    backdropEl.id = 'loonaCastSheetBackdrop';
    backdropEl.setAttribute('role', 'dialog');
    backdropEl.setAttribute('aria-modal', 'true');
    backdropEl.setAttribute('aria-label', 'Watch Together & Cast');
    backdropEl.innerHTML =
      '<div class="lcs-sheet" id="loonaCastSheet">' +
        '<div class="lcs-handle" aria-hidden="true"></div>' +
        '<div class="lcs-head">' +
          '<div>' +
            '<div class="lcs-title">Watch Together</div>' +
            '<div class="lcs-sub" id="lcsSub">Tap a device to share over Wi-Fi</div>' +
          '</div>' +
          '<button type="button" class="lcs-close" id="lcsCloseBtn" aria-label="Close">×</button>' +
        '</div>' +
        '<div class="lcs-list" id="lcsList"></div>' +
        '<div class="lcs-hint" id="lcsHint">Tip: Hold any device to multi-select for a group request</div>' +
        '<div class="lcs-foot" id="lcsFoot"></div>' +
      '</div>';
    document.body.appendChild(backdropEl);
    sheetEl = backdropEl.querySelector('#loonaCastSheet');
    listEl = backdropEl.querySelector('#lcsList');
    subEl = backdropEl.querySelector('#lcsSub');
    footEl = backdropEl.querySelector('#lcsFoot');
    hintEl = backdropEl.querySelector('#lcsHint');

    backdropEl.addEventListener('click', function (e) {
      if (e.target === backdropEl) close();
    });
    backdropEl.querySelector('#lcsCloseBtn').addEventListener('click', close);

    // Snappy swipe-to-dismiss
    var dragStartY = 0;
    var dragging = false;
    sheetEl.addEventListener('pointerdown', function (e) {
      if (listEl.scrollTop > 0 && e.target.closest('.lcs-list')) return;
      dragStartY = e.clientY;
      dragging = true;
    });
    sheetEl.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var dy = Math.max(0, e.clientY - dragStartY);
      if (dy > 6) {
        sheetEl.style.transition = 'none';
        sheetEl.style.transform = 'translate3d(0,' + (dy * 0.72) + 'px,0) scale(' + Math.max(0.92, 1 - dy / 2200) + ')';
      }
    });
    function endDrag(e) {
      if (!dragging) return;
      dragging = false;
      var dy = Math.max(0, e.clientY - dragStartY);
      sheetEl.style.transition = '';
      sheetEl.style.transform = '';
      if (dy > 85) close();
    }
    sheetEl.addEventListener('pointerup', endDrag);
    sheetEl.addEventListener('pointercancel', endDrag);
  }

  function peerKey(p) {
    return String((p && (p.ip || p.id || p.name)) || '');
  }

  async function sendToPeer(peer) {
    if (!SF.WifiSync || typeof SF.WifiSync.sendWatchInvite !== 'function') {
      toast('Wi-Fi sync unavailable');
      return { ok: false };
    }
    var k = peerKey(peer);
    sendingIps.add(k);
    render();
    try {
      var ctx = typeof currentContextFn === 'function' ? (currentContextFn() || {}) : {};
      var res = await SF.WifiSync.sendWatchInvite(peer, ctx);
      sendingIps.delete(k);
      if (res && res.ok) {
        sentIps.add(k);
        toast('Sent invite to ' + (peer ? peer.name : 'all nearby'));
      } else {
        toast('Could not reach ' + (peer ? peer.name : 'nearby peers'));
      }
      render();
      return res;
    } catch (err) {
      sendingIps.delete(k);
      render();
      toast('Share request failed');
      return { ok: false };
    }
  }

  async function sendSelectedGroup() {
    var peers = getPeers().filter(function (p) { return selectedIps.has(peerKey(p)); });
    if (!peers.length) return;
    var okCount = 0;
    for (var i = 0; i < peers.length; i++) {
      var r = await sendToPeer(peers[i]);
      if (r && r.ok) okCount++;
    }
    selectedIps.clear();
    multiMode = false;
    render();
    toast(okCount > 0 ? ('Group invite sent to ' + okCount + ' device' + (okCount === 1 ? '' : 's')) : 'Could not reach selected devices');
  }

  function render() {
    if (!listEl) return;
    var peers = getPeers();
    sheetEl.classList.toggle('is-light', currentTheme === 'light');
    if (multiMode) {
      subEl.textContent = selectedIps.size + ' selected · Group Watch Together';
      hintEl.textContent = 'Tap more devices to add/remove, then tap Send';
    } else {
      subEl.textContent = peers.length ? 'Tap a device to send Watch Together request' : 'Scanning your local Wi-Fi network';
      hintEl.textContent = peers.length ? 'Hold any device to multi-select for a group request' : 'Open Loona on another device connected to the same Wi-Fi';
    }

    if (!peers.length) {
      listEl.innerHTML =
        '<div class="lcs-empty">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M3 8V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-6"/>' +
            '<path d="M3 12a7 7 0 0 1 7 7M3 16a3 3 0 0 1 3 3M3 19h.01"/>' +
          '</svg>' +
          '<b>No Loona devices nearby yet</b>' +
          '<span>Make sure both phones share the same Wi-Fi or hotspot.</span>' +
        '</div>';
    } else {
      listEl.innerHTML = '';
      peers.forEach(function (peer) {
        var k = peerKey(peer);
        var isSel = selectedIps.has(k);
        var isSent = sentIps.has(k);
        var isSending = sendingIps.has(k);
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'lcs-peer' + (isSel ? ' is-selected' : '') + (isSent && !isSel ? ' is-sent' : '');
        var statusHtml = isSending
          ? '<span class="lcs-chase"><i></i><i></i><i></i></span>'
          : isSel
            ? '✓ Selected'
            : isSent
              ? 'Sent ✓'
              : 'Share';
        btn.innerHTML =
          '<img class="lcs-avatar" src="' + esc(peer.avatar || './public/assets/images/avatar-bw.png') + '" alt="" />' +
          '<div class="lcs-peer-meta">' +
            '<div class="lcs-peer-name">' + esc(peer.name || 'Nearby Device') + '</div>' +
            '<div class="lcs-peer-sub">' + (peer.hasLoona ? 'Loona Installed' : 'Same Wi-Fi') + (peer.ip ? ' · ' + esc(peer.ip) : '') + '</div>' +
          '</div>' +
          '<span class="lcs-status">' + statusHtml + '</span>';

        var lpTimer = null;
        var lpTriggered = false;
        btn.addEventListener('pointerdown', function () {
          lpTriggered = false;
          lpTimer = setTimeout(function () {
            lpTriggered = true;
            multiMode = true;
            if (selectedIps.has(k)) selectedIps.delete(k);
            else selectedIps.add(k);
            try { if (root.Mach && root.Mach.haptics && root.Mach.haptics.light) root.Mach.haptics.light(); } catch (_) {}
            render();
          }, 420);
        });
        function clearLp() {
          if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
        }
        btn.addEventListener('pointerup', clearLp);
        btn.addEventListener('pointercancel', clearLp);
        btn.addEventListener('pointerleave', clearLp);
        btn.addEventListener('click', function () {
          if (lpTriggered) return;
          if (multiMode) {
            if (selectedIps.has(k)) selectedIps.delete(k);
            else selectedIps.add(k);
            if (selectedIps.size === 0) multiMode = false;
            render();
            return;
          }
          sendToPeer(peer);
        });
        listEl.appendChild(btn);
      });
    }

    if (multiMode && selectedIps.size > 0) {
      footEl.innerHTML =
        '<button type="button" class="lcs-btn is-secondary" id="lcsCancelMulti">Cancel</button>' +
        '<button type="button" class="lcs-btn" id="lcsSendMulti">Send to ' + selectedIps.size + ' device' + (selectedIps.size === 1 ? '' : 's') + '</button>';
      footEl.querySelector('#lcsCancelMulti').addEventListener('click', function () {
        multiMode = false;
        selectedIps.clear();
        render();
      });
      footEl.querySelector('#lcsSendMulti').addEventListener('click', sendSelectedGroup);
    } else {
      footEl.innerHTML = '<button type="button" class="lcs-btn" id="lcsInviteAllBtn">Invite All Nearby</button>';
      footEl.querySelector('#lcsInviteAllBtn').addEventListener('click', function () {
        sendToPeer(null);
      });
    }
  }

  function open(opts) {
    ensureDom();
    var o = opts || {};
    currentContextFn = typeof o.getContext === 'function' ? o.getContext : function () { return o.context || {}; };
    currentTheme = o.theme || 'dark';
    currentToast = o.onToast || null;
    multiMode = false;
    selectedIps.clear();
    if (SF.WifiSync && typeof SF.WifiSync.init === 'function') {
      try { SF.WifiSync.init(); } catch (_) {}
    }
    if (!unsubscribePeers && SF.WifiSync && typeof SF.WifiSync.subscribe === 'function') {
      unsubscribePeers = SF.WifiSync.subscribe(function () { if (isOpen) render(); });
    }
    isOpen = true;
    render();
    requestAnimationFrame(function () {
      backdropEl.classList.add('is-open');
    });
    try {
      if (root.Mach && root.Mach.navigation && typeof root.Mach.navigation.pushLayer === 'function') {
        root.Mach.navigation.pushLayer('cast-sheet', function () { close(true); });
      }
    } catch (_) {}
  }

  function close(fromBack) {
    if (!isOpen) return;
    isOpen = false;
    if (backdropEl) backdropEl.classList.remove('is-open');
    multiMode = false;
    selectedIps.clear();
    if (!fromBack) {
      try {
        if (root.Mach && root.Mach.navigation && typeof root.Mach.navigation.popLayer === 'function') {
          root.Mach.navigation.popLayer('cast-sheet');
        }
      } catch (_) {}
    }
  }

  SF.CastSheet = {
    open: open,
    close: close,
    isOpen: function () { return isOpen; },
    refresh: render
  };
})(window);
