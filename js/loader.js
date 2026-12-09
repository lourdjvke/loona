/**
 * Pure Vanilla JS Helper: Glassmorphic Settling Loader & 1em Multi-Color Peeling Circle
 * Transparent blurred backdrop (non-frosted) that smoothly unblurs once views & data settle.
 */
(function (root) {
  'use strict';

  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});

  var PEEL_SVG =
    '<span class="peel-circle" aria-hidden="true">' +
    '<svg viewBox="0 0 24 24" fill="none">' +
    '<circle class="peel-track" cx="12" cy="12" r="9.5"></circle>' +
    '<circle class="peel-arc" cx="12" cy="12" r="9.5"></circle>' +
    '</svg>' +
    '</span>';

  function createLoaderEl(extraClass, label) {
    var wrap = document.createElement('div');
    wrap.className = 'glass-settle-loader' + (extraClass ? ' ' + extraClass : '');
    wrap.setAttribute('role', 'status');
    wrap.setAttribute('aria-live', 'polite');
    wrap.setAttribute('aria-label', label || 'Loading');
    wrap.innerHTML = PEEL_SVG;
    return wrap;
  }

  function ensureShellLoader(container, id) {
    if (!container) return null;
    var existing = id ? document.getElementById(id) : container.querySelector(':scope > .glass-settle-loader');
    if (existing) return existing;
    var el = createLoaderEl('', 'Settling view');
    if (id) el.id = id;
    container.appendChild(el);
    return el;
  }

  var activeLocks = new WeakMap();

  function show(targetEl, id) {
    var loader = ensureShellLoader(targetEl, id);
    if (!loader) return null;
    var count = (activeLocks.get(loader) || 0) + 1;
    activeLocks.set(loader, count);
    loader.classList.remove('is-settled');
    loader.classList.add('is-active');
    return loader;
  }

  function hide(targetEl, id, immediate) {
    var loader = id
      ? document.getElementById(id)
      : targetEl && targetEl.querySelector(':scope > .glass-settle-loader');
    if (!loader) return;
    var count = Math.max(0, (activeLocks.get(loader) || 1) - 1);
    activeLocks.set(loader, count);
    if (count > 0 && !immediate) return;
    activeLocks.set(loader, 0);
    loader.classList.remove('is-active');
    loader.classList.add('is-settled');
  }

  async function settle(targetEl, taskOrPromise, id, minMs) {
    var started = Date.now();
    var loader = show(targetEl, id);
    try {
      return typeof taskOrPromise === 'function' ? await taskOrPromise() : await taskOrPromise;
    } finally {
      var minDelay = typeof minMs === 'number' ? minMs : 140;
      var elapsed = Date.now() - started;
      if (elapsed < minDelay) {
        await new Promise(function (resolve) {
          root.setTimeout(resolve, minDelay - elapsed);
        });
      }
      if (loader) {
        var count = Math.max(0, (activeLocks.get(loader) || 1) - 1);
        activeLocks.set(loader, count);
        if (count === 0) {
          loader.classList.remove('is-active');
          loader.classList.add('is-settled');
        }
      }
    }
  }

  StreamFlix.Loader = {
    PEEL_SVG: PEEL_SVG,
    createLoaderEl: createLoaderEl,
    ensure: ensureShellLoader,
    show: show,
    hide: hide,
    settle: settle,
  };
})(window);
