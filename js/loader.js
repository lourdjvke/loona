/**
 * Pure Vanilla JS Helper: Frosted-Glass Multi-Color Chasing Dots Loader
 * Used universally across screen settles, thumbnail loading, skeletons, and player buffering.
 */
(function (root) {
  "use strict";
  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});

  var CHASE_HTML =
    "<span class=\"loona-chase-pill\" aria-hidden=\"true\">" +
      "<span class=\"loona-chase\"><i></i><i></i><i></i></span>" +
    "</span>";

  function createLoaderEl(extraClass, label) {
    var wrap = document.createElement("div");
    wrap.className = "glass-settle-loader" + (extraClass ? " " + extraClass : "");
    wrap.setAttribute("role", "status");
    wrap.setAttribute("aria-live", "polite");
    wrap.setAttribute("aria-label", label || "Loading");
    wrap.innerHTML = CHASE_HTML;
    return wrap;
  }

  function ensureShellLoader(container, id) {
    if (!container) return null;
    var existing = id
      ? document.getElementById(id)
      : container.querySelector(":scope > .glass-settle-loader");
    if (existing) return existing;
    var el = createLoaderEl("", "Settling view");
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
    loader.classList.remove("is-settled");
    loader.classList.add("is-active");
    return loader;
  }

  function hide(targetEl, id, immediate) {
    var loader = id
      ? document.getElementById(id)
      : targetEl && targetEl.querySelector(":scope > .glass-settle-loader");
    if (!loader) return;
    var count = Math.max(0, (activeLocks.get(loader) || 1) - 1);
    activeLocks.set(loader, count);
    if (count > 0 && !immediate) return;
    activeLocks.set(loader, 0);
    loader.classList.remove("is-active");
    loader.classList.add("is-settled");
  }

  async function settle(targetEl, taskOrPromise, id, minMs) {
    var started = Date.now();
    var loader = show(targetEl, id);
    try {
      return typeof taskOrPromise === "function" ? await taskOrPromise() : await taskOrPromise;
    } finally {
      var minDelay = typeof minMs === "number" ? minMs : 140;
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
          loader.classList.remove("is-active");
          loader.classList.add("is-settled");
        }
      }
    }
  }

  function attachImgLoader(hostEl, imgEl) {
    if (!hostEl || !imgEl) return;
    var existing = hostEl.querySelector(":scope > .thumb-chase-loader");
    if (!existing) {
      existing = document.createElement("div");
      existing.className = "thumb-chase-loader";
      existing.setAttribute("aria-hidden", "true");
      existing.innerHTML = CHASE_HTML;
      hostEl.appendChild(existing);
    }
    function markReady() {
      if (existing) existing.classList.add("is-done");
      hostEl.classList.add("is-thumb-ready");
    }
    if (imgEl.complete && imgEl.naturalWidth > 0) {
      markReady();
      return;
    }
    existing.classList.remove("is-done");
    hostEl.classList.remove("is-thumb-ready");
    imgEl.addEventListener("load", markReady, { once: true });
    imgEl.addEventListener("error", markReady, { once: true });
    root.setTimeout(markReady, 4200);
  }

  StreamFlix.Loader = {
    PEEL_SVG: CHASE_HTML,
    CHASE_HTML: CHASE_HTML,
    createLoaderEl: createLoaderEl,
    ensure: ensureShellLoader,
    show: show,
    hide: hide,
    settle: settle,
    attachImgLoader: attachImgLoader,
  };
})(window);
