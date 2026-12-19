/**
 * Loona Dynamic Island Controller
 * Renders a flush top-attached matte black (#000000) notch-extending overlay
 * inspired by the Apple Dynamic Island Now Playing / Playing Next reference:
 * zero 3D shadow/bevel, fluid resize, interactive Playing Next queue, and Wi-Fi Invite actions.
 */
(function (root) {
  'use strict';
  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});

  var lastOverlayState = null;
  var islandActive = false;
  var commandListeners = [];
  var messageBound = false;

  function hasOverlay() {
    return Boolean(
      root.Mach &&
      ((typeof root.Mach.isMachApk === 'function' && root.Mach.isMachApk()) || root.Mach.isNative) &&
      root.Mach.overlay &&
      typeof root.Mach.overlay.show === 'function'
    );
  }

  function bindOverlayMessages() {
    if (messageBound || !hasOverlay() || typeof root.Mach.overlay.onMessage !== 'function') return;
    messageBound = true;
    root.Mach.overlay.onMessage(function (msg) {
      var data = msg && msg.payload ? msg.payload : msg;
      if (!data) return;
      commandListeners.forEach(function (fn) {
        try { fn(data); } catch (_) {}
      });
    });
  }

  function onCommand(fn) {
    if (typeof fn === 'function' && commandListeners.indexOf(fn) === -1) {
      commandListeners.push(fn);
    }
  }

  function escapeJsStr(val) {
    return JSON.stringify(val === undefined ? null : val);
  }

  function buildIslandMarkup(state) {
    var html = [
      '<div class="li-shell" id="liShell">',
      '  <div class="li-compact-row" id="liCompactTap">',
      '    <img class="li-compact-art" id="liArtSmall" alt="" />',
      '    <div class="li-compact-meta">',
      '      <div class="li-compact-title" id="liTitleSmall"></div>',
      '      <div class="li-compact-sub" id="liSubSmall"></div>',
      '    </div>',
      '    <div class="li-wave" id="liWave"><span></span><span></span><span></span><span></span></div>',
      '  </div>',
      '  <div class="li-expanded" id="liExpanded">',
      '    <div class="li-head-row">',
      '      <img class="li-art" id="liArtBig" alt="" />',
      '      <div class="li-head-copy">',
      '        <div class="li-title" id="liTitleBig"></div>',
      '        <div class="li-artist" id="liSubBig"></div>',
      '      </div>',
      '      <div class="li-wave is-big"><span></span><span></span><span></span><span></span></div>',
      '    </div>',
      '    <div class="li-invite-box" id="liInviteBox" hidden>',
      '      <div class="li-invite-tag">❄ WATCH TOGETHER INVITE</div>',
      '      <div class="li-invite-actions">',
      '        <button type="button" class="li-btn-accept" id="liBtnAccept">Join in Sync</button>',
      '        <button type="button" class="li-btn-decline" id="liBtnDecline">Dismiss</button>',
      '      </div>',
      '    </div>',
      '    <div class="li-scrub-row" id="liScrubRow">',
      '      <span class="li-time" id="liTimeCur">0:00</span>',
      '      <div class="li-track"><div class="li-fill" id="liFill"></div></div>',
      '      <span class="li-time" id="liTimeDur">0:00</span>',
      '    </div>',
      '    <div class="li-controls" id="liControlsRow">',
      '      <button type="button" class="li-ctrl-circle" id="liBtnQueue" aria-label="Playing next">☰</button>',
      '      <button type="button" class="li-ctrl-icon" id="liBtnPrev" aria-label="Previous">⏮</button>',
      '      <button type="button" class="li-ctrl-main" id="liBtnToggle" aria-label="Play pause">❚❚</button>',
      '      <button type="button" class="li-ctrl-icon" id="liBtnNext" aria-label="Next">⏭</button>',
      '      <button type="button" class="li-ctrl-circle" id="liBtnOpen" aria-label="Open app">↗</button>',
      '    </div>',
      '    <div class="li-next-section" id="liNextSection">',
      '      <div class="li-next-head">Playing Next</div>',
      '      <div class="li-next-list" id="liNextList"></div>',
      '    </div>',
      '  </div>',
      '</div>',
    ].join('');

    var css = [
      '*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent;}',
      'html,body{width:100%;height:100%;background:transparent;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display",sans-serif;color:#fff;overflow:hidden;}',
      '.li-shell{width:100%;background:#000000;border-radius:0 0 28px 28px;padding:10px 16px 14px;display:flex;flex-direction:column;gap:0;border:none;box-shadow:none;}',
      '.li-shell.is-expanded{padding:12px 18px 18px;}',
      '.li-compact-row{display:flex;align-items:center;gap:10px;min-height:34px;cursor:pointer;}',
      '.li-shell.is-expanded .li-compact-row{display:none;}',
      '.li-compact-art{width:28px;height:28px;border-radius:7px;object-fit:cover;background:#161618;flex-shrink:0;}',
      '.li-compact-meta{flex:1;min-width:0;}',
      '.li-compact-title{font-size:13px;font-weight:600;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-compact-sub{font-size:11px;color:#8e8e93;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-expanded{display:none;flex-direction:column;gap:12px;}',
      '.li-shell.is-expanded .li-expanded{display:flex;}',
      '.li-head-row{display:flex;align-items:center;gap:12px;cursor:pointer;}',
      '.li-art{width:46px;height:46px;border-radius:10px;object-fit:cover;background:#161618;flex-shrink:0;}',
      '.li-head-copy{flex:1;min-width:0;}',
      '.li-title{font-size:16px;font-weight:700;letter-spacing:-0.015em;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-artist{font-size:13px;color:#8e8e93;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-wave{display:flex;align-items:center;gap:2.5px;height:16px;}',
      '.li-wave span{width:2.5px;border-radius:2px;background:#e50914;animation:lw 1s ease-in-out infinite;}',
      '.li-wave span:nth-child(1){height:7px;animation-delay:0s;}',
      '.li-wave span:nth-child(2){height:14px;animation-delay:.18s;}',
      '.li-wave span:nth-child(3){height:10px;animation-delay:.36s;}',
      '.li-wave span:nth-child(4){height:6px;animation-delay:.54s;}',
      '.li-wave.is-paused span{animation:none;height:4px;opacity:.45;}',
      '@keyframes lw{0%,100%{transform:scaleY(.45)}50%{transform:scaleY(1)}}',
      '.li-scrub-row{display:flex;align-items:center;gap:8px;}',
      '.li-time{font-size:11px;font-variant-numeric:tabular-nums;color:#8e8e93;min-width:34px;}',
      '.li-time:last-child{text-align:right;}',
      '.li-track{flex:1;height:4px;border-radius:999px;background:#2c2c2e;overflow:hidden;}',
      '.li-fill{height:100%;width:0%;background:#ffffff;border-radius:999px;transition:width .25s linear;}',
      '.li-controls{display:flex;align-items:center;justify-content:space-between;padding:2px 4px;}',
      '.li-ctrl-circle{width:34px;height:34px;border-radius:50%;border:0;background:#1c1c1e;color:#fff;font-size:14px;display:flex;align-items:center;justify-content:center;cursor:pointer;}',
      '.li-ctrl-icon{border:0;background:transparent;color:#ffffff;font-size:20px;padding:6px 10px;cursor:pointer;}',
      '.li-ctrl-main{border:0;background:transparent;color:#ffffff;font-size:24px;font-weight:700;padding:4px 14px;cursor:pointer;}',
      '.li-next-section{border-top:1px solid #1c1c1e;padding-top:10px;display:flex;flex-direction:column;gap:8px;}',
      '.li-next-head{font-size:12px;font-weight:600;color:#8e8e93;}',
      '.li-next-list{display:flex;flex-direction:column;gap:6px;max-height:132px;overflow-y:auto;}',
      '.li-next-row{display:flex;align-items:center;gap:10px;padding:4px 0;background:transparent;border:0;color:#fff;text-align:left;cursor:pointer;width:100%;}',
      '.li-next-thumb{width:34px;height:34px;border-radius:7px;object-fit:cover;background:#161618;flex-shrink:0;}',
      '.li-next-meta{flex:1;min-width:0;}',
      '.li-next-title{font-size:13px;font-weight:600;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-next-sub{font-size:11px;color:#8e8e93;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-invite-box{background:#111114;border:1px solid rgba(255,255,255,0.12);border-radius:14px;padding:10px 12px;display:flex;flex-direction:column;gap:8px;}',
      '.li-invite-box[hidden]{display:none;}',
      '.li-invite-tag{font-size:11px;font-weight:700;letter-spacing:.04em;color:#ffffff;}',
      '.li-invite-actions{display:flex;gap:8px;}',
      '.li-btn-accept{flex:1;height:34px;border:0;border-radius:999px;background:#e50914;color:#fff;font-size:13px;font-weight:700;cursor:pointer;}',
      '.li-btn-decline{height:34px;padding:0 14px;border:0;border-radius:999px;background:#242428;color:#fff;font-size:12px;font-weight:600;cursor:pointer;}',
    ].join('');

    var js = '(function(){' +
      'var st = ' + escapeJsStr(state) + ';' +
      'var expanded = Boolean(st.expandedInitially);' +
      'var shell = document.getElementById("liShell");' +
      'function fmt(s){ s=Math.max(0,Math.floor(s||0)); var m=Math.floor(s/60), r=s%60; return m+":"+(r<10?"0":"")+r; }' +
      'function syncSize(){' +
      '  if(!window.Mach || !window.Mach.overlay) return;' +
      '  if(!expanded){ window.Mach.overlay.resize(326, 56); return; }' +
      '  var extraQ = (!st.invite && st.queue && st.queue.length) ? Math.min(3, st.queue.length)*46 + 34 : 0;' +
      '  var invH = st.invite ? 86 : 0;' +
      '  window.Mach.overlay.resize(344, 178 + extraQ + invH);' +
      '}' +
      'function render(){' +
      '  shell.classList.toggle("is-expanded", expanded);' +
      '  var title = st.title || "Loona";' +
      '  var sub = st.subtitle || (st.invite ? ("Invite from " + (st.invite.hostName || "Friend")) : "Now Playing");' +
      '  var art = st.poster || "./public/assets/images/loona-icon-christmas.jpg";' +
      '  document.getElementById("liTitleSmall").textContent = title;' +
      '  document.getElementById("liSubSmall").textContent = sub;' +
      '  document.getElementById("liArtSmall").src = art;' +
      '  document.getElementById("liTitleBig").textContent = title;' +
      '  document.getElementById("liSubBig").textContent = sub;' +
      '  document.getElementById("liArtBig").src = art;' +
      '  document.getElementById("liWave").classList.toggle("is-paused", !st.isPlaying);' +
      '  var w2 = document.querySelector(".li-wave.is-big"); if(w2) w2.classList.toggle("is-paused", !st.isPlaying);' +
      '  document.getElementById("liTimeCur").textContent = fmt(st.elapsedSec);' +
      '  document.getElementById("liTimeDur").textContent = fmt(st.durationSec);' +
      '  document.getElementById("liFill").style.width = Math.max(0, Math.min(100, Number(st.percent)||0)) + "%";' +
      '  document.getElementById("liBtnToggle").textContent = st.isPlaying ? "❚❚" : "▶";' +
      '  var invBox = document.getElementById("liInviteBox");' +
      '  var scrub = document.getElementById("liScrubRow");' +
      '  var ctrl = document.getElementById("liControlsRow");' +
      '  var nextSec = document.getElementById("liNextSection");' +
      '  if(st.invite){' +
      '    invBox.hidden = false; scrub.style.display = "none"; ctrl.style.display = "none"; nextSec.style.display = "none";' +
      '  } else {' +
      '    invBox.hidden = true; scrub.style.display = "flex"; ctrl.style.display = "flex";' +
      '    var q = Array.isArray(st.queue) ? st.queue.slice(0,3) : [];' +
      '    nextSec.style.display = q.length ? "flex" : "none";' +
      '    var listEl = document.getElementById("liNextList"); listEl.innerHTML = "";' +
      '    q.forEach(function(item){' +
      '      var btn = document.createElement("button"); btn.type="button"; btn.className="li-next-row";' +
      '      btn.innerHTML = "<img class=\"li-next-thumb\" src=\""+(item.thumb||art)+"\" /><div class=\"li-next-meta\"><div class=\"li-next-title\">"+String(item.title||"").replace(/</g,"&lt;")+"</div><div class=\"li-next-sub\">"+String(item.sub||"").replace(/</g,"&lt;")+"</div></div>";' +
      '      btn.onclick = function(){' +
      '        if(window.Mach && window.Mach.overlay){ window.Mach.overlay.postMessage({ type:"playQueueItem", epKey:item.epKey, episodeIndex:item.episodeIndex, route:item.route }); }' +
      '      };' +
      '      listEl.appendChild(btn);' +
      '    });' +
      '  }' +
      '  syncSize();' +
      '}' +
      'document.getElementById("liCompactTap").onclick = function(){ expanded = true; render(); };' +
      'document.querySelector(".li-head-row").onclick = function(){ expanded = !expanded; render(); };' +
      'document.getElementById("liBtnToggle").onclick = function(){ st.isPlaying = !st.isPlaying; render(); if(window.Mach&&window.Mach.overlay) window.Mach.overlay.postMessage({ type:"togglePlay" }); };' +
      'document.getElementById("liBtnPrev").onclick = function(){ if(window.Mach&&window.Mach.overlay) window.Mach.overlay.postMessage({ type:"prevTrack" }); };' +
      'document.getElementById("liBtnNext").onclick = function(){ if(window.Mach&&window.Mach.overlay) window.Mach.overlay.postMessage({ type:"nextTrack" }); };' +
      'document.getElementById("liBtnQueue").onclick = function(){ var sec=document.getElementById("liNextSection"); sec.style.display = sec.style.display==="none" ? "flex":"none"; };' +
      'document.getElementById("liBtnOpen").onclick = function(){ if(window.Mach&&window.Mach.overlay){ window.Mach.overlay.openApp({ route: st.route || "play.html" }); } };' +
      'document.getElementById("liBtnAccept").onclick = function(){ if(window.Mach&&window.Mach.overlay){ window.Mach.overlay.openApp({ route: (st.invite && st.invite.joinRoute) || "browse.html" }); window.Mach.overlay.dismiss(); } };' +
      'document.getElementById("liBtnDecline").onclick = function(){ if(window.Mach&&window.Mach.overlay){ window.Mach.overlay.postMessage({ type:"declineInvite" }); window.Mach.overlay.dismiss(); } };' +
      'if(window.Mach && window.Mach.overlay && window.Mach.overlay.onMessage){' +
      '  window.Mach.overlay.onMessage(function(m){ if(m && m.type==="updateState" && m.state){ st = Object.assign(st, m.state); render(); } });' +
      '}' +
      'render();' +
    '})();';

    return { html: html, css: css, js: js };
  }

  async function showOrUpdateMediaIsland(state, expandedInitially) {
    lastOverlayState = Object.assign({}, state || {}, { expandedInitially: Boolean(expandedInitially) });
    if (!hasOverlay()) return false;
    bindOverlayMessages();
    if (islandActive && typeof root.Mach.overlay.postMessage === 'function') {
      try {
        await root.Mach.overlay.postMessage({ type: 'updateState', state: lastOverlayState });
        return true;
      } catch (_) {}
    }
    var bundle = buildIslandMarkup(lastOverlayState);
    var initH = lastOverlayState.expandedInitially ? 270 : 56;
    var initW = lastOverlayState.expandedInitially ? 344 : 326;
    try {
      await root.Mach.overlay.show({
        attachToTop: true,
        cutoutMode: 'shortEdges',
        offsetYDp: 0,
        widthDp: initW,
        heightDp: initH,
        persistAcrossReload: true,
        code: bundle.html,
        css: bundle.css,
        js: bundle.js,
      });
      islandActive = true;
      return true;
    } catch (_) {
      return false;
    }
  }

  async function showInviteIsland(invite) {
    if (!invite) return false;
    var st = {
      title: invite.title || 'Watch Together',
      subtitle: 'Invite from ' + (invite.hostName || 'Friend'),
      poster: invite.poster || './public/assets/images/loona-icon-christmas.jpg',
      route: invite.joinRoute || 'browse.html',
      invite: invite,
      isPlaying: true,
      expandedInitially: true,
    };
    islandActive = false; // Force fresh render of invite UI on top
    return showOrUpdateMediaIsland(st, true);
  }

  async function dismiss() {
    islandActive = false;
    if (!hasOverlay() || typeof root.Mach.overlay.dismiss !== 'function') return;
    try { await root.Mach.overlay.dismiss(); } catch (_) {}
  }

  StreamFlix.Island = {
    hasOverlay: hasOverlay,
    onCommand: onCommand,
    showOrUpdateMediaIsland: showOrUpdateMediaIsland,
    showInviteIsland: showInviteIsland,
    dismiss: dismiss,
  };
})(window);
