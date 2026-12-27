// Shared viewport synchronization for WING and TANK.
// Measures the actual laid-out CSS box of #game-container so WebGL / HUD buffers
// match CSS 1:1 after iOS Chrome / WKWebView navigation transitions without per-frame polling.

export function measureViewport(container, win = (typeof window !== 'undefined' ? window : null)) {
  const rect = container?.getBoundingClientRect?.();
  const cw = Math.round(rect?.width || container?.clientWidth || 0);
  const ch = Math.round(rect?.height || container?.clientHeight || 0);
  const vv = win?.visualViewport;
  const vw = Math.round(vv?.width || win?.innerWidth || 0);
  const vh = Math.round(vv?.height || win?.innerHeight || 0);
  return {
    w: Math.max(1, cw || vw || 1),
    h: Math.max(1, ch || vh || 1),
    dpr: Math.min(win?.devicePixelRatio || 1, 2),
  };
}

export function attachViewportSync({
  container,
  onResize,
  debounceMs = 100,
  settleDelays = [150, 400],
  win = (typeof window !== 'undefined' ? window : null),
  ResizeObserverCtor = (typeof globalThis !== 'undefined' ? globalThis.ResizeObserver : undefined),
} = {}) {
  let lastW = 0;
  let lastH = 0;
  let lastDpr = 0;
  let debounceTimer = null;
  let settleTimers = [];
  let rafId = null;
  let disposed = false;

  const rAF = win?.requestAnimationFrame
    ? win.requestAnimationFrame.bind(win)
    : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
  const cAF = win?.cancelAnimationFrame
    ? win.cancelAnimationFrame.bind(win)
    : (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);

  function pinScroll() {
    if (!win) return;
    if ((win.scrollY || 0) !== 0 || (win.scrollX || 0) !== 0) {
      win.scrollTo?.(0, 0);
    }
  }

  function applyIfChanged(force = false) {
    if (disposed) return;
    pinScroll();
    const { w, h, dpr } = measureViewport(container, win);
    if (!force && w === lastW && h === lastH && dpr === lastDpr) return;
    lastW = w;
    lastH = h;
    lastDpr = dpr;
    onResize?.(w, h, dpr);
  }

  function clearSettleTimers() {
    for (const id of settleTimers) clearTimeout(id);
    settleTimers = [];
    if (rafId !== null && cAF) {
      cAF(rafId);
      rafId = null;
    }
  }

  function scheduleSettlePasses() {
    if (disposed) return;
    clearSettleTimers();
    applyIfChanged();
    if (rAF) {
      rafId = rAF(() => {
        rafId = null;
        applyIfChanged();
      });
    }
    for (const ms of settleDelays) {
      settleTimers.push(setTimeout(() => applyIfChanged(), ms));
    }
  }

  function scheduleDebounced() {
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      applyIfChanged();
    }, debounceMs);
  }

  function onResizeSignal() {
    if (disposed) return;
    const { w, h } = measureViewport(container, win);
    const flipped = lastW > 0 && lastH > 0 && ((w > h) !== (lastW > lastH));
    if (flipped) {
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      applyIfChanged();
      return;
    }
    scheduleDebounced();
  }

  function onVisualScroll() {
    if (disposed) return;
    pinScroll();
  }

  win?.addEventListener?.('resize', onResizeSignal);
  win?.addEventListener?.('orientationchange', scheduleSettlePasses);
  win?.addEventListener?.('pageshow', scheduleSettlePasses);
  win?.addEventListener?.('load', scheduleSettlePasses);
  win?.visualViewport?.addEventListener?.('resize', onResizeSignal);
  win?.visualViewport?.addEventListener?.('scroll', onVisualScroll);

  let observer = null;
  if (container && typeof ResizeObserverCtor === 'function') {
    observer = new ResizeObserverCtor(onResizeSignal);
    observer.observe(container);
  }

  scheduleSettlePasses();

  function dispose() {
    if (disposed) return;
    disposed = true;
    clearSettleTimers();
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    observer?.disconnect?.();
    observer = null;
    win?.removeEventListener?.('resize', onResizeSignal);
    win?.removeEventListener?.('orientationchange', scheduleSettlePasses);
    win?.removeEventListener?.('pageshow', scheduleSettlePasses);
    win?.removeEventListener?.('load', scheduleSettlePasses);
    win?.visualViewport?.removeEventListener?.('resize', onResizeSignal);
    win?.visualViewport?.removeEventListener?.('scroll', onVisualScroll);
  }

  return {
    sync: () => applyIfChanged(true),
    getSize: () => ({ w: lastW || 1, h: lastH || 1, dpr: lastDpr || 1 }),
    dispose,
  };
}
