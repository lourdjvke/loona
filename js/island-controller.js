/**
 * Loona Dynamic Island Controller (v2.1)
 * - Flush top-bezel matte black (#000000) custom HTML/CSS/JS Dynamic Island via Mach.overlay
 * - Zero syntax errors: pure DOM creation inside overlay script
 * - Tap compact pill to expand, tap header to shrink, tap tiny X to dismiss cleanly
 * - Supports 3 modes:
 *   1. 'horrorGrid': 3-movie Horror Catalog showcase grid (used by "Enable Persistent Island")
 *   2. 'media': Live Movie / Episode Now Playing + Queue handoff when leaving app
 *   3. 'invite': Wi-Fi Watch Together Invite card with Join in Sync / Dismiss
 */
(function (root) {
  'use strict';

  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});
  var commandListeners = [];
  var islandActive = false;
  var activeMode = '';
  var lastOverlayState = null;
  var overlayListenerBound = false;
  var ISLAND_PREF_KEY = 'loona_persistent_island_enabled_v2';

  function hasOverlay() {
    return Boolean(root.Mach && root.Mach.overlay && typeof root.Mach.overlay.show === 'function');
  }

  function isUserEnabled() {
    try {
      return root.localStorage && root.localStorage.getItem(ISLAND_PREF_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function setUserEnabled(flag) {
    try {
      if (root.localStorage) {
        if (flag) root.localStorage.setItem(ISLAND_PREF_KEY, '1');
        else root.localStorage.removeItem(ISLAND_PREF_KEY);
      }
    } catch (_) {}
  }

  function bindOverlayMessages() {
    if (overlayListenerBound || !hasOverlay()) return;
    overlayListenerBound = true;
    if (typeof root.Mach.overlay.onMessage === 'function') {
      root.Mach.overlay.onMessage(function (msg) {
        if (!msg) return;
        if (msg.type === 'dismissed') {
          islandActive = false;
          activeMode = '';
          setUserEnabled(false);
        }
        commandListeners.forEach(function (fn) {
          try { fn(msg); } catch (_) {}
        });
      });
    }
    if (typeof root.Mach.overlay.onAction === 'function') {
      root.Mach.overlay.onAction(function (ev) {
        if (!ev) return;
        if (ev.action === 'dismiss') {
          islandActive = false;
          activeMode = '';
          setUserEnabled(false);
          commandListeners.forEach(function (fn) {
            try { fn({ type: 'dismissed' }); } catch (_) {}
          });
        }
      });
    }
  }

  function onCommand(fn) {
    if (typeof fn === 'function' && commandListeners.indexOf(fn) === -1) {
      commandListeners.push(fn);
    }
  }

  function safeJsonEmbed(val) {
    return JSON.stringify(val === undefined ? null : val)
      .replace(/<\//g, '<\\/')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }

  function buildIslandBundle(state) {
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
      '    <div class="li-head-row" id="liHeadTap">',
      '      <img class="li-art" id="liArtBig" alt="" />',
      '      <div class="li-head-copy">',
      '        <div class="li-title" id="liTitleBig"></div>',
      '        <div class="li-artist" id="liSubBig"></div>',
      '      </div>',
      '      <div class="li-head-right">',
      '        <div class="li-wave is-big" id="liWaveBig"><span></span><span></span><span></span><span></span></div>',
      '        <button type="button" class="li-close-x" id="liBtnCloseX" aria-label="Dismiss island">✕</button>',
      '      </div>',
      '    </div>',
      '    <div class="li-horror-wrap" id="liHorrorWrap" style="display:none;">',
      '      <div class="li-horror-head"><span>Horror Tonight</span><span class="li-horror-tap">Tap to watch</span></div>',
      '      <div class="li-horror-grid" id="liHorrorGrid"></div>',
      '    </div>',
      '    <div class="li-invite-box" id="liInviteBox" style="display:none;">',
      '      <div class="li-invite-tag">WATCH TOGETHER INVITE</div>',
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
      '    <div class="li-next-section" id="liNextSection" style="display:none;">',
      '      <div class="li-next-head">Playing Next</div>',
      '      <div class="li-next-list" id="liNextList"></div>',
      '    </div>',
      '  </div>',
      '</div>',
    ].join('');

    var css = [
      '*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent;}',
      'html,body{width:100%;height:100%;margin:0;padding:0;background:transparent;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display",sans-serif;color:#fff;overflow:hidden;display:flex;justify-content:center;align-items:flex-start;}',
      '.li-shell{width:100%;background:#000000;border-radius:0 0 26px 26px;padding:6px 14px 10px;display:flex;flex-direction:column;gap:0;border:none;box-shadow:none;}',
      '.li-shell.is-expanded{padding:10px 14px 14px;border-radius:0 0 28px 28px;}',
      '.li-compact-row{display:flex;align-items:center;gap:10px;height:36px;cursor:pointer;}',
      '.li-shell.is-expanded .li-compact-row{display:none;}',
      '.li-compact-art{width:26px;height:26px;border-radius:7px;object-fit:cover;background:#18181b;flex-shrink:0;}',
      '.li-compact-meta{flex:1;min-width:0;}',
      '.li-compact-title{font-size:12.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.15;}',
      '.li-compact-sub{font-size:10.5px;color:#8e8e93;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.15;}',
      '.li-expanded{display:none;flex-direction:column;gap:10px;}',
      '.li-shell.is-expanded .li-expanded{display:flex;}',
      '.li-head-row{display:flex;align-items:center;gap:10px;cursor:pointer;}',
      '.li-art{width:40px;height:40px;border-radius:9px;object-fit:cover;background:#18181b;flex-shrink:0;}',
      '.li-head-copy{flex:1;min-width:0;}',
      '.li-title{font-size:14.5px;font-weight:700;letter-spacing:-0.015em;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-artist{font-size:11.5px;color:#8e8e93;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-head-right{display:flex;align-items:center;gap:8px;flex-shrink:0;}',
      '.li-close-x{width:24px;height:24px;border-radius:50%;border:0;background:rgba(255,255,255,0.14);color:#e4e4e7;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:pointer;line-height:1;}',
      '.li-wave{display:flex;align-items:center;gap:2.5px;height:14px;flex-shrink:0;}',
      '.li-wave span{width:2.5px;border-radius:2px;background:#e50914;animation:lw 1s ease-in-out infinite;}',
      '.li-wave span:nth-child(1){height:6px;animation-delay:0s;}',
      '.li-wave span:nth-child(2){height:13px;animation-delay:.18s;}',
      '.li-wave span:nth-child(3){height:9px;animation-delay:.36s;}',
      '.li-wave span:nth-child(4){height:5px;animation-delay:.54s;}',
      '.li-wave.is-paused span{animation:none;height:4px;opacity:.45;}',
      '@keyframes lw{0%,100%{transform:scaleY(.45)}50%{transform:scaleY(1)}}',
      '.li-horror-wrap{display:flex;flex-direction:column;gap:8px;}',
      '.li-horror-head{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:600;color:#d4d4d8;}',
      '.li-horror-tap{color:#e50914;font-weight:600;font-size:10.5px;}',
      '.li-horror-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;}',
      '.li-horror-card{border:0;background:#111114;border-radius:11px;overflow:hidden;padding:0;text-align:left;cursor:pointer;display:flex;flex-direction:column;}',
      '.li-horror-img{width:100%;aspect-ratio:2/3;object-fit:cover;background:#1c1c1f;display:block;}',
      '.li-horror-name{font-size:10.5px;font-weight:600;color:#f4f4f5;padding:5px 6px 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-horror-yr{font-size:9.5px;color:#8e8e93;padding:0 6px 6px;}',
      '.li-scrub-row{display:flex;align-items:center;gap:8px;}',
      '.li-time{font-size:10.5px;font-variant-numeric:tabular-nums;color:#8e8e93;min-width:32px;}',
      '.li-time:last-child{text-align:right;}',
      '.li-track{flex:1;height:3.5px;border-radius:999px;background:#2c2c2e;overflow:hidden;}',
      '.li-fill{height:100%;width:0%;background:#fff;border-radius:999px;transition:width .25s linear;}',
      '.li-controls{display:flex;align-items:center;justify-content:space-between;padding:0 4px;}',
      '.li-ctrl-circle{width:32px;height:32px;border-radius:50%;border:0;background:#1c1c1e;color:#fff;font-size:13px;display:flex;align-items:center;justify-content:center;cursor:pointer;}',
      '.li-ctrl-icon{border:0;background:transparent;color:#fff;font-size:18px;padding:4px 8px;cursor:pointer;}',
      '.li-ctrl-main{border:0;background:transparent;color:#fff;font-size:22px;font-weight:700;padding:2px 12px;cursor:pointer;}',
      '.li-next-section{border-top:1px solid #1c1c1e;padding-top:8px;display:flex;flex-direction:column;gap:6px;}',
      '.li-next-head{font-size:11px;font-weight:600;color:#8e8e93;}',
      '.li-next-list{display:flex;flex-direction:column;gap:5px;max-height:118px;overflow-y:auto;}',
      '.li-next-row{display:flex;align-items:center;gap:8px;padding:3px 0;background:transparent;border:0;color:#fff;text-align:left;cursor:pointer;width:100%;}',
      '.li-next-thumb{width:30px;height:30px;border-radius:6px;object-fit:cover;background:#18181b;flex-shrink:0;}',
      '.li-next-meta{flex:1;min-width:0;}',
      '.li-next-title{font-size:12px;font-weight:600;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-next-sub{font-size:10px;color:#8e8e93;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.li-invite-box{background:#111114;border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:9px 10px;display:flex;flex-direction:column;gap:7px;}',
      '.li-invite-tag{font-size:10.5px;font-weight:700;letter-spacing:.04em;color:#fff;}',
      '.li-invite-actions{display:flex;gap:8px;}',
      '.li-btn-accept{flex:1;height:32px;border:0;border-radius:999px;background:#e50914;color:#fff;font-size:12px;font-weight:700;cursor:pointer;}',
      '.li-btn-decline{height:32px;padding:0 12px;border:0;border-radius:999px;background:#242428;color:#fff;font-size:11.5px;font-weight:600;cursor:pointer;}',
    ].join('');

    var scriptParts = [
      '(function(){',
      'var st=' + safeJsonEmbed(state) + ';',
      'var expanded=!!st.expandedInitially;',
      'var queueOpen=false;',
      'var shell=document.getElementById("liShell");',
      'function fmt(s){s=Math.max(0,Math.floor(s||0));var m=Math.floor(s/60),r=s%60;return m+":"+(r<10?"0":"")+r;}',
      'function byId(id){return document.getElementById(id);}',
      'function resizeNow(){',
      '  if(!window.Mach||!window.Mach.overlay||!window.Mach.overlay.resize)return;',
      '  if(!expanded){window.Mach.overlay.resize(304,52,{immediate:true});return;}',
      '  if(st.mode==="horrorGrid"){window.Mach.overlay.resize(344,274,{immediate:true});return;}',
      '  if(st.mode==="invite"){window.Mach.overlay.resize(340,152,{immediate:true});return;}',
      '  var qLen=(queueOpen&&st.queue&&st.queue.length)?Math.min(3,st.queue.length):0;',
      '  var extraQ=qLen?(qLen*38+28):0;',
      '  window.Mach.overlay.resize(340,162+extraQ,{immediate:true});',
      '}',
      'function dismissIsland(ev){',
      '  if(ev&&ev.stopPropagation)ev.stopPropagation();',
      '  try{if(window.Mach&&window.Mach.overlay){if(window.Mach.overlay.postMessage)window.Mach.overlay.postMessage({type:"dismissed"});if(window.Mach.overlay.dismiss)window.Mach.overlay.dismiss();}}catch(e){}',
      '}',
      'function cleanRoute(r){r=String(r||"browse.html").trim();while(r.indexOf("./")===0)r=r.slice(2);if(r.charAt(0)==="/")r=r.slice(1);return r||"browse.html";}',
      'function openRoute(route){',
      '  try{if(window.Mach&&window.Mach.overlay&&window.Mach.overlay.openApp){window.Mach.overlay.openApp(cleanRoute(route));}}catch(e){}',
      '}',
      'function renderHorrorGrid(){',
      '  var grid=byId("liHorrorGrid");',
      '  if(!grid)return;',
      '  grid.innerHTML="";',
      '  var list=Array.isArray(st.horrorItems)?st.horrorItems.slice(0,3):[];',
      '  for(var i=0;i<list.length;i++){',
      '    (function(item){',
      '      var card=document.createElement("button");',
      '      card.type="button";',
      '      card.className="li-horror-card";',
      '      var img=document.createElement("img");',
      '      img.className="li-horror-img";',
      '      img.src=item.poster||"./public/assets/images/loona-icon-christmas.jpg";',
      '      img.alt=item.title||"";',
      '      var nm=document.createElement("div");',
      '      nm.className="li-horror-name";',
      '      nm.textContent=item.title||"Horror Movie";',
      '      var yr=document.createElement("div");',
      '      yr.className="li-horror-yr";',
      '      yr.textContent=item.year||"Horror";',
      '      card.appendChild(img);card.appendChild(nm);card.appendChild(yr);',
      '      card.onclick=function(e){if(e&&e.stopPropagation)e.stopPropagation();openRoute(item.route||"browse.html");};',
      '      grid.appendChild(card);',
      '    })(list[i]);',
      '  }',
      '}',
      'function renderQueue(){',
      '  var listEl=byId("liNextList");',
      '  if(!listEl)return;',
      '  listEl.innerHTML="";',
      '  var q=Array.isArray(st.queue)?st.queue.slice(0,3):[];',
      '  for(var i=0;i<q.length;i++){',
      '    (function(item){',
      '      var btn=document.createElement("button");',
      '      btn.type="button";',
      '      btn.className="li-next-row";',
      '      var im=document.createElement("img");',
      '      im.className="li-next-thumb";',
      '      im.src=item.thumb||st.poster||"./public/assets/images/loona-icon-christmas.jpg";',
      '      var meta=document.createElement("div");',
      '      meta.className="li-next-meta";',
      '      var tt=document.createElement("div");',
      '      tt.className="li-next-title";',
      '      tt.textContent=item.title||"";',
      '      var sb=document.createElement("div");',
      '      sb.className="li-next-sub";',
      '      sb.textContent=item.sub||"";',
      '      meta.appendChild(tt);meta.appendChild(sb);',
      '      btn.appendChild(im);btn.appendChild(meta);',
      '      btn.onclick=function(e){',
      '        if(e&&e.stopPropagation)e.stopPropagation();',
      '        try{if(window.Mach&&window.Mach.overlay&&window.Mach.overlay.postMessage){window.Mach.overlay.postMessage({type:"playQueueItem",epKey:item.epKey,episodeIndex:item.episodeIndex,route:item.route});}}catch(err){}',
      '      };',
      '      listEl.appendChild(btn);',
      '    })(q[i]);',
      '  }',
      '}',
      'function render(){',
      '  shell.className=expanded?"li-shell is-expanded":"li-shell";',
      '  var title=st.title||(st.mode==="horrorGrid"?"Horror Catalog":"Loona");',
      '  var sub=st.subtitle||(st.mode==="horrorGrid"?"3 Horror Picks · Tap to expand":"Now Playing");',
      '  var art=st.poster||"./public/assets/images/loona-icon-christmas.jpg";',
      '  byId("liTitleSmall").textContent=title;',
      '  byId("liSubSmall").textContent=sub;',
      '  byId("liArtSmall").src=art;',
      '  byId("liTitleBig").textContent=title;',
      '  byId("liSubBig").textContent=sub;',
      '  byId("liArtBig").src=art;',
      '  var wavePaused=(!st.isPlaying||st.mode==="horrorGrid");',
      '  byId("liWave").className=wavePaused?"li-wave is-paused":"li-wave";',
      '  byId("liWaveBig").className=wavePaused?"li-wave is-big is-paused":"li-wave is-big";',
      '  byId("liHorrorWrap").style.display=(st.mode==="horrorGrid")?"flex":"none";',
      '  byId("liInviteBox").style.display=(st.mode==="invite")?"flex":"none";',
      '  byId("liScrubRow").style.display=(st.mode==="media")?"flex":"none";',
      '  byId("liControlsRow").style.display=(st.mode==="media")?"flex":"none";',
      '  byId("liNextSection").style.display=(st.mode==="media"&&queueOpen&&st.queue&&st.queue.length)?"flex":"none";',
      '  if(st.mode==="horrorGrid"){renderHorrorGrid();}',
      '  else if(st.mode==="media"){',
      '    byId("liTimeCur").textContent=fmt(st.elapsedSec);',
      '    byId("liTimeDur").textContent=fmt(st.durationSec);',
      '    byId("liFill").style.width=Math.max(0,Math.min(100,Number(st.percent)||0))+"%";',
      '    byId("liBtnToggle").textContent=st.isPlaying?"❚❚":"▶";',
      '    if(queueOpen)renderQueue();',
      '  }',
      '  resizeNow();',
      '}',
      'byId("liCompactTap").onclick=function(){expanded=true;render();};',
      'byId("liHeadTap").onclick=function(){expanded=!expanded;render();};',
      'byId("liBtnCloseX").onclick=dismissIsland;',
      'byId("liBtnToggle").onclick=function(e){e.stopPropagation();st.isPlaying=!st.isPlaying;render();try{if(window.Mach&&window.Mach.overlay)window.Mach.overlay.postMessage({type:"togglePlay"});}catch(err){}};',
      'byId("liBtnPrev").onclick=function(e){e.stopPropagation();try{if(window.Mach&&window.Mach.overlay)window.Mach.overlay.postMessage({type:"prevTrack"});}catch(err){}};',
      'byId("liBtnNext").onclick=function(e){e.stopPropagation();try{if(window.Mach&&window.Mach.overlay)window.Mach.overlay.postMessage({type:"nextTrack"});}catch(err){}};',
      'byId("liBtnQueue").onclick=function(e){e.stopPropagation();queueOpen=!queueOpen;render();};',
      'byId("liBtnOpen").onclick=function(e){e.stopPropagation();openRoute(st.route||"play.html");};',
      'byId("liBtnAccept").onclick=function(e){if(e&&e.stopPropagation)e.stopPropagation();var r=(st.invite&&st.invite.joinRoute)||st.route||"browse.html?joinInvite=1";try{if(window.Mach&&window.Mach.overlay&&window.Mach.overlay.postMessage){window.Mach.overlay.postMessage({type:"acceptInvite",invite:st.invite||null,route:cleanRoute(r)});}}catch(err){}openRoute(r);setTimeout(function(){dismissIsland();},320);};',
      'byId("liBtnDecline").onclick=function(e){e.stopPropagation();try{if(window.Mach&&window.Mach.overlay)window.Mach.overlay.postMessage({type:"declineInvite"});}catch(err){}dismissIsland();};',
      'if(window.Mach&&window.Mach.overlay&&window.Mach.overlay.onMessage){',
      '  window.Mach.overlay.onMessage(function(m){',
      '    if(m&&m.type==="updateState"&&m.state){',
      '      st=Object.assign({},st,m.state);',
      '      if(typeof m.state.expandedInitially==="boolean"&&m.forceExpand)expanded=m.state.expandedInitially;',
      '      render();',
      '    }',
      '  });',
      '}',
      'render();',
      '})();',
    ].join('');

    return { html: html, css: css, js: scriptParts };
  }

  async function renderIsland(state, expandedInitially, forceRecreate) {
    var mode = state.mode || (state.invite ? 'invite' : (state.horrorItems ? 'horrorGrid' : 'media'));
    lastOverlayState = Object.assign({}, state, {
      mode: mode,
      expandedInitially: Boolean(expandedInitially),
    });
    if (!hasOverlay()) return false;
    bindOverlayMessages();

    // Update in place whenever active and same mode (zero blinking!)
    if (!forceRecreate && islandActive && activeMode === mode && typeof root.Mach.overlay.postMessage === 'function') {
      try {
        await root.Mach.overlay.postMessage({
          type: 'updateState',
          state: lastOverlayState,
          forceExpand: false,
        });
        return true;
      } catch (_) {}
    }

    var bundle = buildIslandBundle(lastOverlayState);
    var initW = expandedInitially ? (mode === 'horrorGrid' ? 344 : 340) : 304;
    var initH = expandedInitially ? (mode === 'horrorGrid' ? 274 : (mode === 'invite' ? 152 : 162)) : 52;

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
      if (res && res.ok === false && res.needsPermissionPrompt && typeof root.Mach.overlay.requestPermission === 'function') {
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

  async function showOrUpdateMediaIsland(state, expandedInitially) {
    return renderIsland(Object.assign({}, state, { mode: 'media' }), Boolean(expandedInitially), false);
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
    dismiss: dismiss,
  };
})(window);
