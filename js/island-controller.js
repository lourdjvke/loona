/**
 * Loona Dynamic Island Controller (v2.4.0)
 * - Flush matte-black top-center Dynamic Island (0dp gap under notch/cutout)
 * - Real live <video> playback inside the Dynamic Island after leaving the app!
 * - 3 fluid modes for media:
 *     1. compact  (pill with mini live video + play/pause + tap to expand)
 *     2. expanded (16:9 live video + scrubber + -10s/+10s + mute + Full Mode + Open + X)
 *     3. full     (entire Dynamic Island becomes the video with tap-to-toggle glass controls!)
 * - Video state linked directly to Wi-Fi Sync (play/pause, seek, time, fit, speed)
 *   WITHOUT mirroring Dynamic Island activity/UI onto the peer device.
 * - Preserves Horror 3-movie catalog grid & Watch Together Invite modes with reliable X dismiss.
 */
(function (root) {
  'use strict';

  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});
  var ENABLED_KEY = 'loona_island_enabled_v2';
  var HANDOFF_KEY = 'loona_island_media_handoff_v1';

  var islandActive = false;
  var activeMode = '';
  var cmdListeners = [];
  var boundOverlayMsg = false;
  var lastOverlayState = null;

  function hasOverlay() {
    return Boolean(
      root.Mach &&
        root.Mach.overlay &&
        typeof root.Mach.overlay.show === 'function' &&
        (root.Mach.isNative || (typeof root.Mach.isMachApk === 'function' && root.Mach.isMachApk()))
    );
  }

  function isUserEnabled() {
    try { return localStorage.getItem(ENABLED_KEY) === '1'; } catch (_) { return false; }
  }

  function setUserEnabled(val) {
    try { localStorage.setItem(ENABLED_KEY, val ? '1' : '0'); } catch (_) {}
  }

  function saveHandoffSnapshot(snap) {
    try {
      if (!snap) localStorage.removeItem(HANDOFF_KEY);
      else localStorage.setItem(HANDOFF_KEY, JSON.stringify(Object.assign({}, snap, { updatedAt: Date.now() })));
    } catch (_) {}
  }

  function readHandoffSnapshot() {
    try {
      var raw = localStorage.getItem(HANDOFF_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function emitCommand(cmd) {
    if (cmd && cmd.type === 'dismissed') {
      islandActive = false;
      activeMode = '';
      setUserEnabled(false);
    }
    if (cmd && cmd.type === 'mediaSync') {
      saveHandoffSnapshot(cmd);
    }
    cmdListeners.forEach(function (fn) {
      try { fn(cmd); } catch (_) {}
    });
  }

  function onCommand(fn) {
    if (typeof fn !== 'function') return function () {};
    cmdListeners.push(fn);
    return function () {
      cmdListeners = cmdListeners.filter(function (f) { return f !== fn; });
    };
  }

  function bindOverlayMessages() {
    if (boundOverlayMsg || !hasOverlay() || typeof root.Mach.overlay.onMessage !== 'function') return;
    boundOverlayMsg = true;
    root.Mach.overlay.onMessage(function (msg) {
      var data = msg;
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch (_) { return; }
      }
      if (!data || typeof data !== 'object') return;
      emitCommand(data);
    });
  }

  function safeJsonEmbed(obj) {
    return JSON.stringify(obj || {})
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }

  function buildIslandBundle(state) {
    var html = [
      '<div class="li-shell" id="liShell">',
      // Compact pill (tapping expands; shows mini live video or poster)
      '  <div class="li-compact" id="liCompact">',
      '    <div class="li-compact-tap" id="liCompactTap">',
      '      <img class="li-mini-art" id="liMiniArt" src="" alt="" />',
      '      <div class="li-mini-meta">',
      '        <div class="li-mini-title" id="liMiniTitle">Loona</div>',
      '        <div class="li-mini-sub" id="liMiniSub">Tap to expand</div>',
      '      </div>',
      '    </div>',
      '    <button type="button" class="li-mini-play" id="liMiniPlayBtn" aria-label="Play or pause">❚❚</button>',
      '    <button type="button" class="li-close-x li-mini-x" id="liMiniCloseX" aria-label="Dismiss">✕</button>',
      '  </div>',

      // Header used in expanded non-video modes (horrorGrid / invite) & expanded media
      '  <div class="li-expanded" id="liExpanded">',
      '    <div class="li-head" id="liHead">',
      '      <div class="li-head-tap" id="liHeadTap">',
      '        <img class="li-art" id="liArt" src="" alt="" />',
      '        <div class="li-meta">',
      '          <div class="li-title" id="liTitle">Loona</div>',
      '          <div class="li-sub" id="liSub">Now Playing</div>',
      '        </div>',
      '      </div>',
      '      <div class="li-head-right">',
      '        <button type="button" class="li-pill-icon" id="liBtnFull" title="Full Mode" aria-label="Full video mode">⤢</button>',
      '        <button type="button" class="li-close-x" id="liBtnCloseX" aria-label="Dismiss">✕</button>',
      '      </div>',
      '    </div>',

      // Live <video> stage (shared seamlessly between compact mini-preview, expanded, and FULL MODE!)
      '    <div class="li-video-stage" id="liVideoStage">',
      '      <video id="liVideo" playsinline webkit-playsinline autoplay preload="auto"></video>',
      '      <div class="li-video-hud" id="liVideoHud">',
      '        <div class="li-side-rail" id="liSideRail">',
      '          <button type="button" class="li-rail-btn li-rail-x" id="liBtnFullCloseX" aria-label="Dismiss Island">✕</button>',
      '          <button type="button" class="li-rail-btn" id="liBtnShrink" aria-label="Switch to frosted card">⤡</button>',
      '          <button type="button" class="li-rail-btn li-rail-fit" id="liBtnFit" aria-label="Aspect ratio">Fit</button>',
      '          <button type="button" class="li-rail-btn" id="liBtnMute" aria-label="Mute audio">🔊</button>',
      '          <button type="button" class="li-rail-btn li-rail-open" id="liBtnFullOpen" aria-label="Open Loona app">↗</button>',
      '        </div>',
      '        <div class="li-vhud-center">',
      '          <button type="button" class="li-vhud-skip" id="liBtnBack10">-10s</button>',
      '          <button type="button" class="li-vhud-play" id="liBtnVideoToggle">❚❚</button>',
      '          <button type="button" class="li-vhud-skip" id="liBtnFwd10">+10s</button>',
      '        </div>',
      '        <div class="li-vhud-bot">',
      '          <div class="li-vhud-meta-row"><span class="li-vhud-title" id="liVhudTitle">Loona</span></div>',
      '          <div class="li-vhud-scrub-row">',
      '            <span class="li-time" id="liTimeCur">0:00</span>',
      '            <input type="range" class="li-scrubber" id="liScrubber" min="0" max="100" step="0.1" value="0" />',
      '            <span class="li-time" id="liTimeDur">0:00</span>',
      '          </div>',
      '        </div>',
      '      </div>',
      '    </div>',
      // Media footer row (expanded mode only; hidden in full mode)
      '    <div class="li-media-foot" id="liMediaFoot">',
      '      <button type="button" class="li-foot-btn" id="liBtnPrev">⏮</button>',
      '      <button type="button" class="li-foot-btn" id="liBtnToggle">❚❚</button>',
      '      <button type="button" class="li-foot-btn" id="liBtnNext">⏭</button>',
      '      <button type="button" class="li-foot-btn li-foot-open" id="liBtnOpen">Open App</button>',
      '    </div>',

      // Horror 3-movie catalog grid mode
      '    <div class="li-horror-wrap" id="liHorrorWrap" style="display:none">',
      '      <div class="li-horror-head">',
      '        <span>Horror Picks</span>',
      '        <span class="li-horror-tap">Tap any movie to open</span>',
      '      </div>',
      '      <div class="li-horror-grid" id="liHorrorGrid"></div>',
      '    </div>',

      // Watch Together Invite mode
      '    <div class="li-invite-box" id="liInviteBox" style="display:none">',
      '      <div class="li-invite-tag">Watch Together • Wi-Fi Sync</div>',
      '      <div class="li-invite-actions">',
      '        <button type="button" class="li-btn-accept" id="liBtnAccept">Accept &amp; Sync</button>',
      '        <button type="button" class="li-btn-decline" id="liBtnDecline">Decline</button>',
      '      </div>',
      '    </div>',
      '  </div>',
      '</div>',
    ].join('');

    var css = [
      '*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent;}',
      'html,body{width:100%;height:100%;background:transparent;overflow:hidden;font-family:"Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;color:#f6f9f7;}',
      'button{transition:transform 260ms cubic-bezier(.3,1.6,.4,1),background-color 160ms ease,opacity 160ms ease;}',
      'button:active{transform:scale(0.9)!important;}',
      '.li-shell{width:100%;height:100%;background:rgba(18,22,26,0.74);-webkit-backdrop-filter:blur(32px) saturate(1.75);backdrop-filter:blur(32px) saturate(1.75);border-radius:0 0 28px 28px;padding:8px 12px 11px;border:0.5px solid rgba(255,255,255,0.18);border-top:0;box-shadow:inset 0 1px 0 rgba(255,255,255,0.22),0 16px 40px rgba(0,0,0,0.48);display:flex;flex-direction:column;justify-content:center;overflow:hidden;}',
      '.li-shell.is-compact{border-radius:9999px;padding:6px 10px;border:0.5px solid rgba(255,255,255,0.2);}',
      '.li-shell.is-full{border-radius:0 0 22px 22px;padding:0;border:0;background:#060809;-webkit-backdrop-filter:none;backdrop-filter:none;box-shadow:none;}',
      '.li-compact{display:none;align-items:center;gap:8px;width:100%;height:100%;}',
      '.li-shell.is-compact .li-compact{display:flex;}',
      '.li-shell.is-compact .li-expanded{display:none;}',
      '.li-compact-tap{flex:1;min-width:0;display:flex;align-items:center;gap:9px;cursor:pointer;}',
      '.li-mini-art{width:34px;height:34px;border-radius:50%;object-fit:cover;background:rgba(255,255,255,0.12);flex-shrink:0;border:0.5px solid rgba(255,255,255,0.2);}',
      '.li-mini-meta{flex:1;min-width:0;}',
      '.li-mini-title{font-size:12.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:-0.015em;}',
      '.li-mini-sub{font-size:10px;color:rgba(255,255,255,0.72);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-mini-play{width:30px;height:30px;border-radius:9999px;border:0;background:rgba(255,255,255,0.18);box-shadow:inset 0 1px 0 rgba(255,255,255,0.26);color:#ff2438;font-size:11px;font-weight:800;cursor:pointer;flex-shrink:0;}',
      '.li-expanded{display:flex;flex-direction:column;gap:8px;width:100%;height:100%;}',
      '.li-shell.is-full .li-head,.li-shell.is-full .li-media-foot{display:none!important;}',
      '.li-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-shrink:0;}',
      '.li-head-tap{flex:1;min-width:0;display:flex;align-items:center;gap:9px;cursor:pointer;}',
      '.li-art{width:34px;height:34px;border-radius:10px;object-fit:cover;background:rgba(255,255,255,0.12);flex-shrink:0;}',
      '.li-meta{flex:1;min-width:0;}',
      '.li-title{font-size:12.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:-0.015em;}',
      '.li-sub{font-size:10px;color:rgba(255,255,255,0.7);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-head-right{display:flex;align-items:center;gap:6px;flex-shrink:0;}',
      '.li-pill-icon,.li-close-x{width:28px;height:28px;border-radius:9999px;border:0;background:rgba(255,255,255,0.16);box-shadow:inset 0 1px 0 rgba(255,255,255,0.25);color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:pointer;line-height:1;}',
      '.li-video-stage{position:relative;width:100%;flex:1;min-height:140px;border-radius:16px;overflow:hidden;background:#07090a;border:0.5px solid rgba(255,255,255,0.12);}',
      '.li-shell.is-full .li-video-stage{border-radius:0;min-height:100%;height:100%;border:0;}',
      '.li-video-stage video{width:100%;height:100%;object-fit:contain;background:#000;display:block;}',
      '.li-video-hud{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;padding:10px 58px 10px 12px;background:linear-gradient(180deg,rgba(0,0,0,0.22) 0%,rgba(0,0,0,0.06) 45%,rgba(0,0,0,0.72) 100%);opacity:1;transition:opacity 200ms ease;}',
      '.li-shell:not(.is-full) .li-side-rail{display:none!important;}',
      '.li-shell:not(.is-full) .li-video-hud{padding:8px 10px;}',
      '.li-video-hud.is-hidden{opacity:0;pointer-events:none;}',
      // Floating Vertical Right-Side Frosted Glass Rail (avoids top status cutout completely!)
      '.li-side-rail{position:absolute;right:10px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;z-index:4;padding:5px;border-radius:9999px;background:rgba(242,247,244,0.16);-webkit-backdrop-filter:blur(26px) saturate(1.7);backdrop-filter:blur(26px) saturate(1.7);box-shadow:inset 0 1px 0 rgba(255,255,255,0.28),0 10px 26px rgba(0,0,0,0.42);}',
      '.li-rail-btn{min-width:30px;height:30px;padding:0 6px;border-radius:9999px;border:0;background:rgba(255,255,255,0.16);color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:pointer;}',
      '.li-rail-x{background:rgba(255,46,76,0.24);color:#fff;}',
      '.li-rail-fit{font-size:9.5px;letter-spacing:-0.01em;}',
      '.li-rail-open{background:rgba(255,255,255,0.22);color:#ff2438;}',
      '.li-vhud-center{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;align-items:center;justify-content:center;gap:14px;}',
      '.li-shell.is-full .li-vhud-center{left:calc(50% - 22px);}',
      '.li-vhud-skip{border:0;background:rgba(242,247,244,0.2);-webkit-backdrop-filter:blur(24px) saturate(1.6);backdrop-filter:blur(24px) saturate(1.6);box-shadow:inset 0 1px 0 rgba(255,255,255,0.24);color:#fff;border-radius:9999px;padding:6px 12px;font-size:11px;font-weight:700;cursor:pointer;}',
      '.li-vhud-play{width:44px;height:44px;border-radius:9999px;border:0;background:rgba(242,247,244,0.24);-webkit-backdrop-filter:blur(26px) saturate(1.7);backdrop-filter:blur(26px) saturate(1.7);box-shadow:inset 0 1px 0 rgba(255,255,255,0.3);color:#fff;font-size:16px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;}',
      '.li-vhud-bot{display:flex;flex-direction:column;gap:4px;}',
      '.li-vhud-meta-row{display:flex;align-items:center;}',
      '.li-vhud-title{font-size:11px;font-weight:700;color:rgba(255,255,255,0.92);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 6px rgba(0,0,0,0.7);}',
      '.li-vhud-scrub-row{display:flex;align-items:center;gap:7px;}',
      '.li-time{font-size:10px;font-variant-numeric:tabular-nums;color:rgba(255,255,255,0.86);min-width:30px;}',
      '.li-time:last-child{text-align:right;}',
      '.li-scrubber{flex:1;height:4px;accent-color:#ff2438;cursor:pointer;}',
      '.li-media-foot{display:flex;align-items:center;gap:6px;flex-shrink:0;}',
      '.li-foot-btn{flex:1;height:30px;border-radius:9999px;border:0;background:rgba(255,255,255,0.14);box-shadow:inset 0 1px 0 rgba(255,255,255,0.2);color:#fff;font-size:11.5px;font-weight:600;cursor:pointer;}',
      '.li-foot-open{flex:1.8;background:rgba(255,255,255,0.2);color:#ff2438;font-weight:800;}',
      '.li-horror-wrap{display:flex;flex-direction:column;gap:8px;}',
      '.li-horror-head{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:600;color:#d4d4d8;}',
      '.li-horror-tap{color:#ff2438;font-weight:700;font-size:10.5px;}',
      '.li-horror-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;}',
      '.li-horror-card{border:0;background:rgba(255,255,255,0.08);border-radius:12px;overflow:hidden;padding:0;text-align:left;cursor:pointer;display:flex;flex-direction:column;}',
      '.li-horror-img{width:100%;aspect-ratio:2/3;object-fit:cover;background:#1c1c1f;display:block;}',
      '.li-horror-name{font-size:10.5px;font-weight:600;color:#f4f4f5;padding:5px 6px 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-horror-yr{font-size:9.5px;color:rgba(255,255,255,0.62);padding:0 6px 6px;}',
      '.li-invite-box{background:rgba(255,255,255,0.08);border:0.5px solid rgba(255,255,255,0.16);border-radius:14px;padding:9px 10px;display:flex;flex-direction:column;gap:7px;}',
      '.li-invite-tag{font-size:10.5px;font-weight:700;letter-spacing:.03em;color:#fff;}',
      '.li-invite-actions{display:flex;gap:8px;}',
      '.li-btn-accept{flex:1;height:32px;border:0;border-radius:9999px;background:rgba(255,255,255,0.2);color:#ff2438;font-size:12px;font-weight:800;cursor:pointer;}',
      '.li-btn-decline{height:32px;padding:0 12px;border:0;border-radius:9999px;background:rgba(255,255,255,0.12);color:#fff;font-size:11.5px;font-weight:600;cursor:pointer;}',
    ].join('');
    var js = [
      '(function(){',
      'var st=' + safeJsonEmbed(state) + ';',
      'var FIT=["contain","cover","fill"];',
      'var viewMode=st.viewMode||(st.mode==="media"?"full":(st.expandedInitially?"expanded":"compact"));',
      'var fitIdx=Number(st.fitIndex||0)%FIT.length;',
      'var hudTimer=null;',
      'var syncSeq=Date.now()%100000;',
      'var lastWifiSyncAt=0;',
      'var disp={widthDp:390,heightDp:844};',
      'var isSeeking=false;',
      'var shell=document.getElementById("liShell");',
      'var vid=document.getElementById("liVideo");',
      'var hud=document.getElementById("liVideoHud");',
      'function byId(id){return document.getElementById(id);}',
      'function fmt(s){s=Math.max(0,Math.floor(s||0));var m=Math.floor(s/60),r=s%60;return m+":"+(r<10?"0":"")+r;}',
      'function cleanRoute(r){r=String(r||"browse.html").trim();while(r.indexOf("./")===0)r=r.slice(2);if(r.charAt(0)==="/")r=r.slice(1);return r||"browse.html";}',
      'function openRoute(route){try{if(window.Mach&&window.Mach.overlay&&window.Mach.overlay.openApp){window.Mach.overlay.openApp(cleanRoute(route));}}catch(e){}}',
      'function post(obj){try{if(window.Mach&&window.Mach.overlay&&window.Mach.overlay.postMessage)window.Mach.overlay.postMessage(obj);}catch(e){}}',
      'function emitVideoSyncToWifi(evName,force){',
      '  var ws=st.wifiSync;',
      '  if(!ws||!ws.active||!window.Mach||!window.Mach.wifi)return;',
      '  var now=Date.now();',
      '  if(!force&&now-lastWifiSyncAt<1800)return;',
      '  lastWifiSyncAt=now;',
      '  syncSeq+=1;',
      '  var cur=(vid&&isFinite(vid.currentTime))?vid.currentTime:(Number(st.elapsedSec)||0);',
      '  var dur=(vid&&isFinite(vid.duration)&&vid.duration>0)?vid.duration:(Number(st.durationSec)||0);',
      '  var pkt=JSON.stringify({',
      '    type:"loona_watch_state",',
      '    sessionId:ws.sessionId||"",',
      '    itemId:ws.itemId||"",',
      '    epKey:ws.epKey||"",',
      '    seq:syncSeq,',
      '    sentAt:now,',
      '    event:evName||"island_sync",',
      '    isPlaying:vid?!vid.paused:!!st.isPlaying,',
      '    currentTimeSec:cur,',
      '    percent:dur>0?(cur/dur)*100:(Number(st.percent)||0),',
      '    fitIndex:fitIdx,',
      '    speed:(vid&&vid.playbackRate)||Number(st.speed||1)',
      '  });',
      '  var port=Number(ws.hostPort||47890);',
      '  if(ws.peerIp&&window.Mach.wifi.sendToPeer)window.Mach.wifi.sendToPeer(ws.peerIp,port,pkt);',
      '  else if(window.Mach.wifi.sendBroadcast)window.Mach.wifi.sendBroadcast(port,pkt);',
      '}',
      'function emitStateToApp(forceWifi,evName){',
      '  var cur=(vid&&isFinite(vid.currentTime))?vid.currentTime:(Number(st.elapsedSec)||0);',
      '  var dur=(vid&&isFinite(vid.duration)&&vid.duration>0)?vid.duration:(Number(st.durationSec)||0);',
      '  var playing=vid?!vid.paused:!!st.isPlaying;',
      '  post({type:"mediaSync",currentTimeSec:cur,durationSec:dur,percent:dur>0?(cur/dur)*100:(Number(st.percent)||0),isPlaying:playing,muted:vid?!!vid.muted:false,fitIndex:fitIdx,speed:(vid&&vid.playbackRate)||1,viewMode:viewMode});',
      '  if(forceWifi)emitVideoSyncToWifi(evName||"island_ctrl",true);',
      '}',
      'function dismissIsland(ev){',
      '  if(ev&&ev.stopPropagation)ev.stopPropagation();',
      '  emitStateToApp(false,"dismiss");',
      '  try{if(vid){vid.pause();vid.removeAttribute("src");vid.load();}}catch(e){}',
      '  try{if(window.Mach&&window.Mach.overlay){post({type:"dismissed"});if(window.Mach.overlay.dismiss)window.Mach.overlay.dismiss();}}catch(e){}',
      '}',
      'function scheduleHudHide(){',
      '  if(hudTimer)clearTimeout(hudTimer);',
      '  hud.classList.remove("is-hidden");',
      '  if(vid&&!vid.paused){hudTimer=setTimeout(function(){hud.classList.add("is-hidden");},2600);}',
      '}',
      'function resizeNow(){',
      '  if(!window.Mach||!window.Mach.overlay||!window.Mach.overlay.resize)return;',
      '  if(viewMode==="compact"){window.Mach.overlay.resize(308,54,{immediate:true});return;}',
      '  if(st.mode==="horrorGrid"){window.Mach.overlay.resize(344,274,{immediate:true});return;}',
      '  if(st.mode==="invite"){window.Mach.overlay.resize(340,152,{immediate:true});return;}',
      '  if(viewMode==="full"){',
      '    var fw=Math.max(348,Math.min(740,(disp.widthDp||390)-8));',
      '    var fh=Math.max(210,Math.min(480,Math.round(fw*9/16)+22));',
      '    window.Mach.overlay.resize(fw,fh,{immediate:true});',
      '    return;',
      '  }',
      '  window.Mach.overlay.resize(352,276,{immediate:true});',
      '}',
      'function loadMediaSource(){',
      '  if(st.mode!=="media"||!vid)return;',
      '  var src=String(st.streamUrl||"");',
      '  if(!src)return;',
      '  if(vid.getAttribute("data-src")===src)return;',
      '  vid.setAttribute("data-src",src);',
      '  vid.src=src;',
      '  vid.playbackRate=Number(st.speed||1);',
      '  vid.muted=!!st.muted;',
      '  vid.style.objectFit=FIT[fitIdx];',
      '  vid.onloadedmetadata=function(){',
      '    if(isFinite(vid.duration)&&vid.duration>1){',
      '      var t=Number(st.elapsedSec||0);',
      '      if(t>0&&t<vid.duration-1)try{vid.currentTime=t;}catch(e){}',
      '      byId("liTimeDur").textContent=fmt(vid.duration);',
      '    }',
      '    if(st.isPlaying!==false){vid.play().catch(function(){});}',
      '  };',
      '  vid.onerror=function(){',
      '    if(st.fallbackStreamUrl&&vid.getAttribute("data-tried-fb")!=="1"){',
      '      vid.setAttribute("data-tried-fb","1");',
      '      vid.src=st.fallbackStreamUrl;',
      '      vid.load();',
      '      vid.play().catch(function(){});',
      '    }',
      '  };',
      '  vid.load();',
      '}',
      'function syncButtons(){',
      '  var playing=vid?!vid.paused:!!st.isPlaying;',
      '  var icon=playing?"❚❚":"▶";',
      '  byId("liMiniPlayBtn").textContent=icon;',
      '  byId("liBtnToggle").textContent=icon;',
      '  byId("liBtnVideoToggle").textContent=icon;',
      '  byId("liBtnMute").textContent=(vid&&vid.muted)?"🔇":"🔊";',
      '  byId("liBtnFit").textContent=FIT[fitIdx]==="cover"?"Zoom":FIT[fitIdx]==="fill"?"Fill":"Fit";',
      '}',
      'function renderHorrorGrid(){',
      '  var grid=byId("liHorrorGrid");if(!grid)return;grid.innerHTML="";',
      '  var list=Array.isArray(st.horrorItems)?st.horrorItems.slice(0,3):[];',
      '  for(var i=0;i<list.length;i++){',
      '    (function(item){',
      '      var card=document.createElement("button");card.type="button";card.className="li-horror-card";',
      '      var img=document.createElement("img");img.className="li-horror-img";img.src=item.poster||"./public/assets/images/loona-icon-christmas.jpg";',
      '      var nm=document.createElement("div");nm.className="li-horror-name";nm.textContent=item.title||"Horror";',
      '      var yr=document.createElement("div");yr.className="li-horror-yr";yr.textContent=item.year||"Horror";',
      '      card.appendChild(img);card.appendChild(nm);card.appendChild(yr);',
      '      card.onclick=function(e){e.stopPropagation();openRoute(item.route||"browse.html");};',
      '      grid.appendChild(card);',
      '    })(list[i]);',
      '  }',
      '}',
      'function render(){',
      '  shell.classList.toggle("is-compact",viewMode==="compact");',
      '  shell.classList.toggle("is-full",viewMode==="full"&&st.mode==="media");',
      '  var art=st.poster||"./public/assets/images/loona-icon-christmas.jpg";',
      '  byId("liMiniArt").src=art;byId("liArt").src=art;',
      '  byId("liMiniTitle").textContent=st.title||"Loona";',
      '  byId("liMiniSub").textContent=st.subtitle||"Tap to watch";',
      '  byId("liTitle").textContent=st.title||"Loona";',
      '  byId("liSub").textContent=st.subtitle||"";',
      '  byId("liVhudTitle").textContent=st.title||"Loona";',
      '  byId("liVideoStage").style.display=(st.mode==="media")?"block":"none";',
      '  byId("liMediaFoot").style.display=(st.mode==="media")?"flex":"none";',
      '  byId("liBtnFull").style.display=(st.mode==="media")?"flex":"none";',
      '  byId("liBtnShrink").style.display=(viewMode==="full")?"inline-flex":"none";',
      '  byId("liBtnFullOpen").style.display=(viewMode==="full")?"inline-flex":"none";',
      '  byId("liBtnFullCloseX").style.display=(viewMode==="full")?"flex":"none";',
      '  byId("liHorrorWrap").style.display=(st.mode==="horrorGrid")?"flex":"none";',
      '  byId("liInviteBox").style.display=(st.mode==="invite")?"flex":"none";',
      '  if(st.mode==="horrorGrid")renderHorrorGrid();',
      '  if(st.mode==="media"){loadMediaSource();syncButtons();scheduleHudHide();}',
      '  resizeNow();',
      '}',
      'if(vid){',
      '  vid.addEventListener("timeupdate",function(){',
      '    if(!isFinite(vid.duration)||vid.duration<=0)return;',
      '    if(!isSeeking){byId("liScrubber").value=String((vid.currentTime/vid.duration)*100);}',
      '    byId("liTimeCur").textContent=fmt(vid.currentTime);',
      '    byId("liTimeDur").textContent=fmt(vid.duration);',
      '    emitVideoSyncToWifi("time_tick",false);',
      '    if(Math.floor(vid.currentTime)%2===0)emitStateToApp(false,"tick");',
      '  });',
      '  vid.addEventListener("play",function(){st.isPlaying=true;syncButtons();scheduleHudHide();emitStateToApp(true,"play");});',
      '  vid.addEventListener("pause",function(){st.isPlaying=false;syncButtons();scheduleHudHide();emitStateToApp(true,"pause");});',
      '  vid.addEventListener("ended",function(){emitStateToApp(true,"ended");post({type:"nextTrack"});});',
      '}',
      'function togglePlay(e){if(e&&e.stopPropagation)e.stopPropagation();if(vid&&vid.getAttribute("src")){if(vid.paused)vid.play().catch(function(){});else vid.pause();}else{post({type:"togglePlay"});}syncButtons();}',
      'function seekBy(sec,e){if(e&&e.stopPropagation)e.stopPropagation();if(!vid||!isFinite(vid.duration))return;vid.currentTime=Math.max(0,Math.min(vid.duration-0.5,vid.currentTime+sec));emitStateToApp(true,sec<0?"dt_back":"dt_fwd");scheduleHudHide();}',
      'function openAppFromMedia(e){if(e&&e.stopPropagation)e.stopPropagation();emitStateToApp(false,"openApp");try{if(vid){vid.pause();}}catch(err){}openRoute(st.route||"play.html");}',
      'byId("liCompactTap").onclick=function(){viewMode="expanded";render();};',
      'byId("liHeadTap").onclick=function(){viewMode=(viewMode==="compact")?"expanded":"compact";render();};',
      'byId("liBtnFull").onclick=function(e){e.stopPropagation();viewMode="full";render();};',
      'byId("liBtnShrink").onclick=function(e){e.stopPropagation();viewMode="expanded";render();};',
      'byId("liVideoStage").onclick=function(){if(hud.classList.contains("is-hidden"))scheduleHudHide();else hud.classList.add("is-hidden");};',
      'byId("liMiniPlayBtn").onclick=togglePlay;',
      'byId("liBtnToggle").onclick=togglePlay;',
      'byId("liBtnVideoToggle").onclick=togglePlay;',
      'byId("liBtnBack10").onclick=function(e){seekBy(-10,e);};',
      'byId("liBtnFwd10").onclick=function(e){seekBy(10,e);};',
      'byId("liBtnMute").onclick=function(e){e.stopPropagation();if(vid){vid.muted=!vid.muted;}syncButtons();scheduleHudHide();};',
      'byId("liBtnFit").onclick=function(e){e.stopPropagation();fitIdx=(fitIdx+1)%FIT.length;if(vid)vid.style.objectFit=FIT[fitIdx];syncButtons();emitStateToApp(true,"fit");scheduleHudHide();};',
      'byId("liScrubber").oninput=function(e){e.stopPropagation();isSeeking=true;if(vid&&isFinite(vid.duration)){vid.currentTime=(Number(e.target.value)/100)*vid.duration;}};',
      'byId("liScrubber").onchange=function(e){e.stopPropagation();isSeeking=false;emitStateToApp(true,"seek");scheduleHudHide();};',
      'byId("liBtnPrev").onclick=function(e){e.stopPropagation();post({type:"prevTrack"});};',
      'byId("liBtnNext").onclick=function(e){e.stopPropagation();post({type:"nextTrack"});};',
      'byId("liBtnOpen").onclick=openAppFromMedia;',
      'byId("liBtnFullOpen").onclick=openAppFromMedia;',
      'byId("liMiniCloseX").onclick=dismissIsland;',
      'byId("liBtnCloseX").onclick=dismissIsland;',
      'byId("liBtnFullCloseX").onclick=dismissIsland;',
      'byId("liBtnAccept").onclick=function(e){if(e&&e.stopPropagation)e.stopPropagation();var r=(st.invite&&st.invite.joinRoute)||st.route||"browse.html?joinInvite=1";post({type:"acceptInvite",invite:st.invite||null,route:cleanRoute(r)});openRoute(r);setTimeout(function(){dismissIsland();},320);};',
      'byId("liBtnDecline").onclick=function(e){e.stopPropagation();post({type:"declineInvite"});dismissIsland();};',
      'if(window.Mach&&window.Mach.overlay&&window.Mach.overlay.getDisplaySize){',
      '  window.Mach.overlay.getDisplaySize().then(function(d){if(d&&d.widthDp){disp=d;if(viewMode==="full")resizeNow();}}).catch(function(){});',
      '}',
      'if(window.Mach&&window.Mach.overlay&&window.Mach.overlay.onMessage){',
      '  window.Mach.overlay.onMessage(function(m){',
      '    if(m&&m.type==="updateState"&&m.state){',
      '      st=Object.assign({},st,m.state);if(typeof m.state.fitIndex==="number"){fitIdx=m.state.fitIndex%FIT.length;if(vid)vid.style.objectFit=FIT[fitIdx];}',
      '      if(m.forceExpand&&m.state.viewMode)viewMode=m.state.viewMode;',
      '      else if(m.forceExpand&&typeof m.state.expandedInitially==="boolean")viewMode=m.state.expandedInitially?"expanded":"compact";',
      '      render();',
      '    }',
      '  });',
      '}',
      'render();',
      '})();',
    ].join('');

    return { html: html, css: css, js: js };
  }

  async function renderIsland(state, expandedInitially, forceRecreate) {
    var mode = state.mode || (state.invite ? 'invite' : (state.horrorItems ? 'horrorGrid' : 'media'));
    var viewMode = state.viewMode || (mode === 'media' ? 'full' : (expandedInitially ? 'expanded' : 'compact'));
    lastOverlayState = Object.assign({}, state, {
      mode: mode,
      viewMode: viewMode,
      expandedInitially: viewMode !== 'compact',
    });
    if (!hasOverlay()) return false;
    bindOverlayMessages();

    if (!forceRecreate && islandActive && activeMode === mode && typeof root.Mach.overlay.postMessage === 'function') {
      try {
        await root.Mach.overlay.postMessage({
          type: 'updateState',
          state: lastOverlayState,
          forceExpand: Boolean(state.forceExpand),
        });
        return true;
      } catch (_) {}
    }

    var bundle = buildIslandBundle(lastOverlayState);
    var initW = viewMode === 'full' ? 382 : (expandedInitially ? (mode === 'horrorGrid' ? 344 : 352) : 308);
    var initH = viewMode === 'full' ? 240 : (expandedInitially ? (mode === 'horrorGrid' ? 274 : (mode === 'invite' ? 152 : 276)) : 54);

    try {
      var res = await root.Mach.overlay.show({
        attachToTop: true,
        cutoutMode: 'shortEdges',
        offsetYDp: 0,
        gravity: 'top',
        interactive: true,
        widthDp: initW,
        heightDp: initH,
        persistAcrossReload: true,
        autoDismiss: false,
        code: bundle.html,
        css: bundle.css,
        js: bundle.js,
      });
      if (res && res.ok === false && res.needsPermissionPrompt) {
        return false;
      }
      islandActive = true;
      activeMode = mode;
      setUserEnabled(true);
      return true;
    } catch (_) {
      return false;
    }
  }

  async function showOrUpdateMediaIsland(state, expandedInitially, forceRecreate) {
    return renderIsland(
      Object.assign({}, state, { mode: 'media' }),
      Boolean(expandedInitially),
      Boolean(forceRecreate)
    );
  }

  async function showHorrorCatalogIsland(horrorItems, expandedInitially) {
    var list = (Array.isArray(horrorItems) ? horrorItems : []).slice(0, 3).map(function (it) {
      return {
        id: it.id,
        title: it.cleanTitle || it.title || 'Horror Movie',
        year: it.year || 'Horror',
        poster: it.poster || './public/assets/images/loona-icon-christmas.jpg',
        route: it.id ? 'browse.html?title=' + encodeURIComponent(it.id) : 'browse.html',
      };
    });
    if (list.length === 0) {
      list = [
        { title: 'Browse Horror', year: 'Catalog', poster: './public/assets/images/loona-icon-default.jpg', route: 'browse.html' },
        { title: 'Night Watch', year: 'Thriller', poster: './public/assets/images/loona-icon-grime.jpg', route: 'browse.html' },
        { title: 'Midnight Picks', year: 'Horror', poster: './public/assets/images/loona-icon-christmas.jpg', route: 'browse.html' },
      ];
    }
    return renderIsland({
      mode: 'horrorGrid',
      title: 'Horror Picks',
      subtitle: 'Tap to expand or dismiss',
      poster: list[0].poster,
      horrorItems: list,
      isPlaying: false,
    }, expandedInitially !== false, true);
  }

  async function showInviteIsland(invite) {
    if (!invite) return false;
    return renderIsland({
      mode: 'invite',
      title: invite.title || 'Watch Together',
      subtitle: 'Invite from ' + (invite.hostName || 'Friend'),
      poster: invite.poster || './public/assets/images/loona-icon-christmas.jpg',
      route: (invite.joinRoute || 'browse.html?joinInvite=1').replace(/^\.\//, ''),
      invite: Object.assign({}, invite, { joinRoute: String(invite.joinRoute || 'browse.html?joinInvite=1').replace(/^\.\//, '') }),
      isPlaying: true,
    }, true, true);
  }

  async function syncActiveState() {
    if (!hasOverlay() || typeof root.Mach.overlay.getState !== 'function') return isUserEnabled();
    try {
      var st = await root.Mach.overlay.getState();
      var on = Boolean(st && (st.showing || st.persistedActive));
      islandActive = on;
      if (!on) setUserEnabled(false);
      return on;
    } catch (_) {
      return islandActive || isUserEnabled();
    }
  }

  async function dismiss() {
    islandActive = false;
    activeMode = '';
    setUserEnabled(false);
    if (!hasOverlay() || typeof root.Mach.overlay.dismiss !== 'function') return;
    try { await root.Mach.overlay.dismiss(); } catch (_) {}
  }

  StreamFlix.Island = {
    hasOverlay: hasOverlay,
    isUserEnabled: isUserEnabled,
    syncActiveState: syncActiveState,
    onCommand: onCommand,
    showOrUpdateMediaIsland: showOrUpdateMediaIsland,
    showHorrorCatalogIsland: showHorrorCatalogIsland,
    showInviteIsland: showInviteIsland,
    readHandoffSnapshot: readHandoffSnapshot,
    saveHandoffSnapshot: saveHandoffSnapshot,
    dismiss: dismiss,
  };
})(window);
