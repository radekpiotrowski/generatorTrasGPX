(function () {
  const { worldToLonLat, formatClockHHMM, formatMsOfDayHHMM } = window.GPXParser;

  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');
  const mlMapWrap = document.getElementById('mlMapWrap');
  const mlContainer = document.getElementById('mlMap');

  let overviewCam = { wx: 0.5, wy: 0.5, z: 6 };
  let lastCam = { wx: 0.5, wy: 0.5, z: 6 };
  const tileCache = new Map();
  let loadedTilesVersion = 0;
  const MAX_CONCURRENT_TILES = 6;
  let activeTileFetches = 0;
  const tileFetchQueue = [];
  const activeControllers = new Map(); // AbortController -> styleKey
  let currentRequestedStyle = null;
  let mlMap = null;
  let mlReady = false;
  let activeVectorKey = null;

  let cachedWmCanvas = null;
  let cachedWmH = 0;

  const mapCacheCanvas = document.createElement('canvas');
  const mapCacheCtx = mapCacheCanvas.getContext('2d');
  let mapCacheKey = '';

  const dotLayer = document.createElement('canvas');
  dotLayer.width = 96;
  dotLayer.height = 96;
  const dotCtx = dotLayer.getContext('2d');

  const tileCheckCanvas = document.createElement('canvas');
  tileCheckCanvas.width = 256;
  tileCheckCanvas.height = 256;
  const tileCheckCtx = tileCheckCanvas.getContext('2d', { willReadFrequently: true });

  function invalidateMapCache() {
    mapCacheKey = '';
  }

  function setActiveRequestedStyle(styleKey) {
    if (currentRequestedStyle === styleKey) return;
    currentRequestedStyle = styleKey;
    for (const [ctrl, ctrlStyle] of activeControllers.entries()) {
      if (ctrlStyle !== styleKey) {
        try { ctrl.abort(); } catch {}
      }
    }
  }

  function rectsOverlap(a, b, gap = 3) {
    return a.x0 < b.x1 + gap && a.x1 + gap > b.x0 && a.y0 < b.y1 + gap && a.y1 + gap > b.y0;
  }

  function easeInOutCubic(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function easeOutCubic(x) {
    return 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function isOsmBlockedTile(img) {
    try {
      tileCheckCtx.clearRect(0, 0, 256, 256);
      tileCheckCtx.drawImage(img, 0, 0);
      const d = tileCheckCtx.getImageData(8, 20, 1, 210).data;
      let yellow = 0, black = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        if (r > 240 && g > 240 && b < 20) yellow++;
        else if (r < 20 && g < 20 && b < 20) black++;
      }
      return yellow >= 35 && black >= 35;
    } catch {
      return false;
    }
  }

  function getFloatingHudDimensions(W, unitSize, count) {
    const compact = count > 5;
    const pad = W * 0.016;
    const boxW = Math.min(W * 0.45, unitSize * 0.27);
    const headerH = unitSize * (compact ? 0.020 : 0.024);
    const rowH = unitSize * (compact ? 0.0195 : 0.025);
    const boxH = headerH + count * rowH + 10;
    return { pad, boxW, boxH, headerH, rowH, compact };
  }

  function getMapViewport(state) {
    const W = canvas.width;
    const H = canvas.height;
    const unitSize = Math.max(W, H);
    const activeCount = Math.max(1, state.getActiveSlots().length);
    const showElev = state.ui.showElev && state.globalHasElevation;
    const showLegend = state.ui.showLegend;
    const isPortrait = H > W;

    let topHudH = 0;
    if (showLegend && isPortrait) {
      const cols = activeCount >= 4 ? 2 : 1;
      const rows = Math.ceil(activeCount / cols);
      const headerH = Math.round(unitSize * 0.022);
      const rowH = Math.round(unitSize * 0.021);
      topHudH = headerH + rows * rowH + 18;
    }

    const elevH = showElev ? Math.round(H * 0.21) : 0;
    const mapY = topHudH;
    const mapW = W;
    const mapH = Math.max(100, H - topHudH - elevH);

    return { W, H, unitSize, isPortrait, mapX: 0, mapY, mapW, mapH, topHudH, elevH, showElev, showLegend };
  }

  function syncVectorMapVisibility(state) {
    setActiveRequestedStyle(state.currentMapStyle);
    const provider = state.providers[state.currentMapStyle];
    const isVec = !!provider?.isVector;
    mlMapWrap.style.display = isVec ? 'block' : 'none';
    if (isVec) {
      const { mapW, mapH } = getMapViewport(state);
      mlContainer.style.width = `${mapW}px`;
      mlContainer.style.height = `${mapH}px`;
      if (mlMap) mlMap.resize();
    }
  }

  function ensureVectorMap(state) {
    const styleKey = state.currentMapStyle;
    const provider = state.providers[styleKey];
    if (!provider?.isVector || typeof maplibregl === 'undefined') return null;
    syncVectorMapVisibility(state);
    if (!mlMap) {
      const [lon, lat] = worldToLonLat(overviewCam.wx, overviewCam.wy);
      activeVectorKey = styleKey;
      mlReady = false;
      mlMap = new maplibregl.Map({
        container: mlContainer,
        style: provider.style,
        center: [lon, lat],
        zoom: Math.max(1, overviewCam.z - 1),
        interactive: false,
        attributionControl: false,
        preserveDrawingBuffer: true,
        pixelRatio: 1,
        fadeDuration: 0
      });
      mlMap.on('load', () => { mlReady = true; });
      mlMap.on('idle', () => { mlReady = true; });
    } else if (activeVectorKey !== styleKey) {
      activeVectorKey = styleKey;
      mlReady = false;
      mlMap.setStyle(provider.style);
    }
    return mlMap;
  }

  function computeOverviewCamera(state) {
    const active = state.getActiveSlots();
    if (!active.length) return;

    let minWx = Infinity, maxWx = -Infinity, minWy = Infinity, maxWy = -Infinity;
    for (const s of active) {
      for (const p of s.track.pts) {
        if (p.wx < minWx) minWx = p.wx;
        if (p.wx > maxWx) maxWx = p.wx;
        if (p.wy < minWy) minWy = p.wy;
        if (p.wy > maxWy) maxWy = p.wy;
      }
    }

    const { mapY, mapW, mapH, unitSize, isPortrait, showLegend } = getMapViewport(state);
    const spanX = Math.max(1e-5, maxWx - minWx);
    const spanY = Math.max(1e-5, maxWy - minWy);
    const midWx = (minWx + maxWx) / 2;
    const midWy = (minWy + maxWy) / 2;
    const maxZ = state.providers[state.currentMapStyle]?.maxZ ?? 18;

    if (!showLegend) {
      const zx = Math.log2((mapW * 0.90) / (spanX * 256));
      const zy = Math.log2((mapH * 0.88) / (spanY * 256));
      const z = Math.max(2, Math.min(maxZ - 0.5, Math.min(zx, zy)));
      overviewCam = { wx: midWx, wy: midWy, z };
      return;
    }

    if (isPortrait) {
      const zx = Math.log2((mapW * 0.86) / (spanX * 256));
      const zy = Math.log2((mapH * 0.84) / (spanY * 256));
      const z = Math.max(2, Math.min(maxZ - 0.5, Math.min(zx, zy)));
      overviewCam = { wx: midWx, wy: midWy, z };
      return;
    }

    const hud = getFloatingHudDimensions(mapW, unitSize, active.length);
    const mPad = Math.max(24, mapW * 0.03);

    const areaA = {
      x0: mPad, x1: mapW - mPad,
      y0: mapY + hud.pad + hud.boxH + 18, y1: mapY + mapH - mPad
    };
    const areaB = {
      x0: mPad, x1: mapW - hud.pad - hud.boxW - 18,
      y0: mapY + mPad, y1: mapY + mapH - mPad
    };

    const fitInArea = (area) => {
      const aw = Math.max(120, area.x1 - area.x0);
      const ah = Math.max(120, area.y1 - area.y0);
      const zx = Math.log2((aw * 0.90) / (spanX * 256));
      const zy = Math.log2((ah * 0.88) / (spanY * 256));
      const z = Math.max(2, Math.min(maxZ - 0.5, Math.min(zx, zy)));
      const pxScale = Math.pow(2, z) * 256;
      const safeCx = (area.x0 + area.x1) / 2;
      const safeCy = (area.y0 + area.y1) / 2;
      const wx = midWx - (safeCx - mapW / 2) / pxScale;
      const wy = midWy - (safeCy - (mapY + mapH / 2)) / pxScale;
      return { wx, wy, z };
    };

    const camA = fitInArea(areaA);
    const camB = fitInArea(areaB);
    overviewCam = camA.z >= camB.z ? camA : camB;
  }

  function scheduleTileQueue() {
    while (activeTileFetches < MAX_CONCURRENT_TILES && tileFetchQueue.length > 0) {
      const item = tileFetchQueue.shift();
      if (currentRequestedStyle && item.styleKey !== currentRequestedStyle) {
        item.cancel();
        continue;
      }
      activeTileFetches++;
      item.run().finally(() => {
        activeTileFetches = Math.max(0, activeTileFetches - 1);
        scheduleTileQueue();
      });
    }
  }

  function enqueueTileJob(item) {
    tileFetchQueue.push(item);
    scheduleTileQueue();
  }

  function buildRetryUrl(baseUrl, attempt) {
    if (attempt <= 0) return baseUrl;
    const match = baseUrl.match(/^https:\/\/([abc])\.(tile\.[^/]+.*)$/);
    if (!match) return baseUrl;
    const subs = ['a', 'b', 'c'];
    const idx = subs.indexOf(match[1]);
    const nextSub = subs[(idx + attempt) % subs.length];
    return `https://${nextSub}.${match[2]}`;
  }

  async function fetchBlobWithTimeout(url, styleKey, timeoutMs = 4500) {
    const hasAbort = typeof AbortController !== 'undefined';
    const ctrl = hasAbort ? new AbortController() : null;
    if (ctrl) activeControllers.set(ctrl, styleKey);
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch {} }, timeoutMs) : null;

    try {
      const res = await fetch(url, {
        mode: 'cors',
        credentials: 'omit',
        referrerPolicy: 'strict-origin-when-cross-origin',
        signal: ctrl ? ctrl.signal : undefined
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404) {
        return { status: 404, ok: false, ct, blob: null };
      }
      if (!res.ok && !(styleKey === 'osm' && ct.includes('image/'))) {
        return { status: res.status, ok: false, ct, blob: null };
      }
      const blob = await res.blob();
      return { status: res.status, ok: res.ok, ct, blob };
    } finally {
      if (timer) clearTimeout(timer);
      if (ctrl) activeControllers.delete(ctrl);
    }
  }

  async function blobToDrawableImage(blob) {
    if (typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(blob);
      } catch {}
    }
    const objUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        URL.revokeObjectURL(objUrl);
        reject(new Error('Image load timeout'));
      }, 4000);
      img.onload = () => { clearTimeout(timer); resolve(); };
      img.onerror = () => {
        clearTimeout(timer);
        URL.revokeObjectURL(objUrl);
        reject(new Error('Image decode error'));
      };
      img.src = objUrl;
    });
    if (img.decode) {
      try { await img.decode(); } catch {}
    }
    return img;
  }

  function loadImageViaTag(url, timeoutMs = 4500) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'strict-origin-when-cross-origin';
      const timer = setTimeout(() => {
        img.onload = null;
        img.onerror = null;
        reject(new Error('Image tag timeout'));
      }, timeoutMs);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Image tag error'));
      };
      img.src = url;
    });
  }

  function clearTransientErrorsForStyle(styleKey) {
    const prefixBase = `${styleKey}/`;
    const prefixOv = `${styleKey}_ov/`;
    for (const [k, entry] of tileCache.entries()) {
      if ((k.startsWith(prefixBase) || k.startsWith(prefixOv)) && entry.status === 'error' && !entry.isNotFound) {
        tileCache.delete(k);
      }
    }
  }

  function requestTile(state, styleKey, z, tx, ty, isOverlay = false) {
    const maxTile = 1 << z;
    if (ty < 0 || ty >= maxTile) return null;
    const wx = ((tx % maxTile) + maxTile) % maxTile;
    const key = `${styleKey}${isOverlay ? '_ov' : ''}/${z}/${wx}/${ty}`;

    const existing = tileCache.get(key);
    if (existing) return existing;

    const provider = state.providers[styleKey];
    const urlFn = isOverlay ? provider.overlayUrl : provider.url;
    if (!urlFn) return null;

    const url = urlFn(z, wx, ty);
    const entry = { img: null, status: 'loading', isNotFound: false, promise: null };
    const retryDelays = [350, 900];

    entry.promise = new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve(entry);
        }
      };

      const cancelPending = () => {
        if (tileCache.get(key) === entry && entry.status === 'loading') {
          tileCache.delete(key);
        }
        finish();
      };

      const finishError = (isNotFound = false) => {
        entry.status = 'error';
        if (isNotFound) entry.isNotFound = true;
        loadedTilesVersion++;
        finish();
      };

      const tryTagFallbackAndFinish = async () => {
        if (styleKey === 'osm' && !isOverlay) {
          finishError(false);
          return;
        }
        try {
          const img = await loadImageViaTag(buildRetryUrl(url, 1), 4500);
          entry.img = img;
          entry.status = 'ok';
          loadedTilesVersion++;
          finish();
        } catch {
          finishError(false);
        }
      };

      const scheduleRetry = (attempt) => {
        if (currentRequestedStyle && currentRequestedStyle !== styleKey) {
          cancelPending();
          return;
        }
        if (attempt >= retryDelays.length) {
          tryTagFallbackAndFinish();
          return;
        }
        setTimeout(() => {
          if (currentRequestedStyle && currentRequestedStyle !== styleKey) {
            cancelPending();
            return;
          }
          enqueueAttempt(attempt + 1);
        }, retryDelays[attempt]);
      };

      const enqueueAttempt = (attempt) => {
        enqueueTileJob({
          styleKey,
          cancel: cancelPending,
          run: async () => {
            const attemptUrl = buildRetryUrl(url, attempt);
            try {
              const res = await fetchBlobWithTimeout(attemptUrl, styleKey, 4500);

              if (res.status === 404) {
                finishError(true);
                return;
              }

              if (!res.ok && !(styleKey === 'osm' && !isOverlay && res.ct.includes('image/'))) {
                if (res.status === 429 || res.status >= 500 || attempt < retryDelays.length) {
                  scheduleRetry(attempt);
                } else {
                  await tryTagFallbackAndFinish();
                }
                return;
              }

              if (!res.blob || res.blob.size === 0) {
                scheduleRetry(attempt);
                return;
              }

              const img = await blobToDrawableImage(res.blob);
              if (!isOverlay && styleKey === 'osm' && isOsmBlockedTile(img)) {
                state.notifyOsmBlocked();
              }
              entry.img = img;
              entry.status = 'ok';
              loadedTilesVersion++;
              finish();
            } catch {
              if (currentRequestedStyle && currentRequestedStyle !== styleKey) {
                cancelPending();
              } else {
                scheduleRetry(attempt);
              }
            }
          }
        });
      };

      enqueueAttempt(0);
    });

    tileCache.set(key, entry);
    return entry;
  }

  function findLoadedParentTile(styleKey, tileZ, tx, ty, isOverlay = false) {
    const maxZTiles = 1 << tileZ;
    const wrappedTx = ((tx % maxZTiles) + maxZTiles) % maxZTiles;
    for (let pz = tileZ - 1; pz >= 2; pz--) {
      const scale = 1 << (tileZ - pz);
      const ptx = Math.floor(wrappedTx / scale);
      const pty = Math.floor(ty / scale);
      const maxPTiles = 1 << pz;
      const wrappedPtx = ((ptx % maxPTiles) + maxPTiles) % maxPTiles;
      if (pty < 0 || pty >= maxPTiles) continue;

      const pKey = `${styleKey}${isOverlay ? '_ov' : ''}/${pz}/${wrappedPtx}/${pty}`;
      const pEntry = tileCache.get(pKey);
      if (pEntry && pEntry.status === 'ok' && pEntry.img) {
        const imgW = pEntry.img.naturalWidth || pEntry.img.width || 256;
        const imgH = pEntry.img.naturalHeight || pEntry.img.height || 256;
        const subSizeW = imgW / scale;
        const subSizeH = imgH / scale;
        const srcX = (wrappedTx % scale) * subSizeW;
        const srcY = (ty % scale) * subSizeH;
        return { entry: pEntry, srcX, srcY, subSizeW, subSizeH, pz };
      }
    }
    return null;
  }

  function triggerParentTileFetch(state, styleKey, tileZ, tx, ty, isOverlay = false) {
    const maxZTiles = 1 << tileZ;
    const wrappedTx = ((tx % maxZTiles) + maxZTiles) % maxZTiles;
    for (let pz = tileZ - 1; pz >= 2; pz--) {
      const scale = 1 << (tileZ - pz);
      const ptx = Math.floor(wrappedTx / scale);
      const pty = Math.floor(ty / scale);
      const maxPTiles = 1 << pz;
      const wrappedPtx = ((ptx % maxPTiles) + maxPTiles) % maxPTiles;
      if (pty < 0 || pty >= maxPTiles) continue;

      const pKey = `${styleKey}${isOverlay ? '_ov' : ''}/${pz}/${wrappedPtx}/${pty}`;
      const existing = tileCache.get(pKey);
      if (!existing) {
        requestTile(state, styleKey, pz, wrappedPtx, pty, isOverlay);
        return;
      }
      if (existing.status === 'ok' || existing.status === 'loading') {
        return;
      }
    }
  }

  async function ensureTileWithFallback(state, styleKey, tileZ, tx, ty, isOverlay = false) {
    const maxZTiles = 1 << tileZ;
    const wrappedTx = ((tx % maxZTiles) + maxZTiles) % maxZTiles;
    if (ty < 0 || ty >= maxZTiles) return null;

    const entry = requestTile(state, styleKey, tileZ, wrappedTx, ty, isOverlay);
    if (!entry) return null;
    if (entry.status === 'loading' && entry.promise) {
      await entry.promise;
    }
    if (entry.status === 'ok') return entry;

    for (let pz = tileZ - 1; pz >= 2; pz--) {
      if (currentRequestedStyle && currentRequestedStyle !== styleKey) return null;
      const scale = 1 << (tileZ - pz);
      const ptx = Math.floor(wrappedTx / scale);
      const pty = Math.floor(ty / scale);
      const maxPTiles = 1 << pz;
      const wrappedPtx = ((ptx % maxPTiles) + maxPTiles) % maxPTiles;
      if (pty < 0 || pty >= maxPTiles) continue;

      const pEntry = requestTile(state, styleKey, pz, wrappedPtx, pty, isOverlay);
      if (!pEntry) continue;
      if (pEntry.status === 'loading' && pEntry.promise) {
        await pEntry.promise;
      }
      if (pEntry.status === 'ok') return pEntry;
    }
    return null;
  }

  function getVisibleTilesForCamera(state, cam, mapW, mapH, forcedTileZ = null) {
    const styleKey = state.currentMapStyle;
    const maxZ = state.providers[styleKey].maxZ;
    const tileZ = forcedTileZ !== null ? forcedTileZ : Math.max(2, Math.min(maxZ, Math.round(cam.z)));
    const nTiles = 1 << tileZ;
    const pxScale = Math.pow(2, cam.z) * 256;

    const halfWx = (mapW / 2) / pxScale;
    const halfWy = (mapH / 2) / pxScale;
    const tx0 = Math.floor((cam.wx - halfWx) * nTiles) - 1;
    const tx1 = Math.floor((cam.wx + halfWx) * nTiles) + 1;
    const ty0 = Math.max(0, Math.floor((cam.wy - halfWy) * nTiles) - 1);
    const ty1 = Math.min(nTiles - 1, Math.floor((cam.wy + halfWy) * nTiles) + 1);

    const list = [];
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const cx = (tx + 0.5) / nTiles - cam.wx;
        const cy = (ty + 0.5) / nTiles - cam.wy;
        list.push({ styleKey, tileZ, tx, ty, dist2: cx * cx + cy * cy });
      }
    }
    list.sort((a, b) => a.dist2 - b.dist2);
    return list;
  }

  function getCameraAtTime(ridePhaseT, camOffset = null, camAdjustT = 0) {
    const intro = Math.min(1, ridePhaseT / 0.15);
    const outro = Math.max(0, (ridePhaseT - 0.88) / 0.12);
    let zBoost = easeInOutCubic(intro) * 0.06 - easeInOutCubic(outro) * 0.06;
    let wx = overviewCam.wx;
    let wy = overviewCam.wy;

    if (camOffset && camAdjustT > 0) {
      const e = easeInOutCubic(camAdjustT);
      wx += camOffset.dWx * e;
      wy += camOffset.dWy * e;
      zBoost += camOffset.dz * e;
    }

    return { wx, wy, z: Math.max(2, overviewCam.z + zBoost) };
  }

  async function preloadTiles(state) {
    syncVectorMapVisibility(state);
    const active = state.getActiveSlots();
    if (!active.length) return [];
    const styleKey = state.currentMapStyle;
    setActiveRequestedStyle(styleKey);
    const provider = state.providers[styleKey];

    if (provider.isVector) {
      const m = ensureVectorMap(state);
      if (!m) return [];
      const [lon, lat] = worldToLonLat(overviewCam.wx, overviewCam.wy);
      m.jumpTo({ center: [lon, lat], zoom: Math.max(1, overviewCam.z - 1), animate: false });
      return new Promise((resolve) => {
        if (mlReady && m.isStyleLoaded() && m.areTilesLoaded()) { resolve(); return; }
        const done = () => { mlReady = true; resolve(); };
        m.once('idle', done);
        setTimeout(resolve, 4000);
      });
    }

    clearTransientErrorsForStyle(styleKey);
    invalidateMapCache();

    const { mapW, mapH } = getMapViewport(state);
    const promises = [];
    const seen = new Set();

    // Najpierw lekka warstwa bazowa (tileZ - 2), żeby tło było widoczne natychmiast nawet przy wolnych serwerach
    const mainZ = Math.max(2, Math.min(provider.maxZ, Math.round(overviewCam.z)));
    if (mainZ >= 5) {
      const baseZ = Math.max(2, Math.min(13, mainZ - 2));
      for (const t of getVisibleTilesForCamera(state, overviewCam, mapW, mapH, baseZ)) {
        const maxZTiles = 1 << t.tileZ;
        const wrappedTx = ((t.tx % maxZTiles) + maxZTiles) % maxZTiles;
        const id = `${t.styleKey}/${t.tileZ}/${wrappedTx}/${t.ty}`;
        if (seen.has(id)) continue;
        seen.add(id);
        promises.push(ensureTileWithFallback(state, t.styleKey, t.tileZ, wrappedTx, t.ty, false));
      }
    }

    const cams = [
      overviewCam,
      getCameraAtTime(0.5),
      { wx: overviewCam.wx, wy: overviewCam.wy, z: Math.max(2, overviewCam.z - 0.28) }
    ];
    for (const cam of cams) {
      for (const t of getVisibleTilesForCamera(state, cam, mapW, mapH)) {
        const maxZTiles = 1 << t.tileZ;
        const wrappedTx = ((t.tx % maxZTiles) + maxZTiles) % maxZTiles;
        const id = `${t.styleKey}/${t.tileZ}/${wrappedTx}/${t.ty}`;
        if (seen.has(id)) continue;
        seen.add(id);
        promises.push(ensureTileWithFallback(state, t.styleKey, t.tileZ, wrappedTx, t.ty, false));
        if (provider.overlayUrl) {
          promises.push(ensureTileWithFallback(state, t.styleKey, t.tileZ, wrappedTx, t.ty, true));
        }
      }
    }
    return Promise.all(promises);
  }

  function getTrackStateAtSimTime(trk, currentSimMs, useGpxPace) {
    const pts = trk.pts;
    if (currentSimMs <= trk.simStartMs) {
      return {
        status: 'waiting',
        progress: 0,
        wx: pts[0].wx,
        wy: pts[0].wy,
        ele: pts[0].smoothEle ?? 0,
        km: 0,
        idx: 0
      };
    }
    if (currentSimMs >= trk.simEndMs) {
      const last = pts[pts.length - 1];
      return {
        status: 'finished',
        progress: 1,
        wx: last.wx,
        wy: last.wy,
        ele: last.smoothEle ?? 0,
        km: trk.totalKm,
        idx: pts.length - 1
      };
    }

    const relTarget = currentSimMs - trk.simStartMs;
    const progress = relTarget / trk.durationMs;

    if (useGpxPace) {
      let lo = 0, hi = pts.length - 1;
      while (lo < hi - 1) {
        const mid = (lo + hi) >> 1;
        if (pts[mid].relMs <= relTarget) lo = mid;
        else hi = mid;
      }
      const a = pts[lo], b = pts[hi];
      const span = (b.relMs - a.relMs) || 1;
      const f = (relTarget - a.relMs) / span;
      return {
        status: 'riding',
        progress,
        wx: a.wx + (b.wx - a.wx) * f,
        wy: a.wy + (b.wy - a.wy) * f,
        ele: (a.smoothEle ?? 0) + ((b.smoothEle ?? 0) - (a.smoothEle ?? 0)) * f,
        km: a.km + (b.km - a.km) * f,
        idx: hi
      };
    }

    const targetKm = progress * trk.totalKm;
    let lo = 0, hi = pts.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].km <= targetKm) lo = mid;
      else hi = mid;
    }
    const a = pts[lo], b = pts[hi];
    const span = (b.km - a.km) || 1;
    const f = (targetKm - a.km) / span;
    return {
      status: 'riding',
      progress,
      wx: a.wx + (b.wx - a.wx) * f,
      wy: a.wy + (b.wy - a.wy) * f,
      ele: (a.smoothEle ?? 0) + ((b.smoothEle ?? 0) - (a.smoothEle ?? 0)) * f,
      km: targetKm,
      idx: hi
    };
  }

  function getDotAlpha(trackProgress, status) {
    if (status === 'waiting' || status === 'finished') return 0.50;
    if (trackProgress <= 0.08) return 0.50;
    if (trackProgress < 0.18) return lerp(0.50, 1.00, easeInOutCubic((trackProgress - 0.08) / 0.10));
    if (trackProgress <= 0.82) return 1.00;
    if (trackProgress < 0.92) return lerp(1.00, 0.50, easeInOutCubic((trackProgress - 0.82) / 0.10));
    return 0.50;
  }

  function drawMovingDot(bx, by, unitSize, colorObj, alpha, pulsePhase) {
    const r = unitSize * 0.0088;
    const half = dotLayer.width / 2;

    dotCtx.clearRect(0, 0, dotLayer.width, dotLayer.height);
    dotCtx.save();

    const ringR = r * (1.35 + 0.5 * pulsePhase);
    dotCtx.beginPath();
    dotCtx.arc(half, half, ringR, 0, Math.PI * 2);
    dotCtx.strokeStyle = colorObj.hex;
    dotCtx.lineWidth = 2;
    dotCtx.globalAlpha = 0.55 * (1 - pulsePhase);
    dotCtx.stroke();
    dotCtx.globalAlpha = 1;

    dotCtx.shadowColor = colorObj.hex;
    dotCtx.shadowBlur = 12;
    dotCtx.fillStyle = colorObj.hex;
    dotCtx.beginPath();
    dotCtx.arc(half, half, r, 0, Math.PI * 2);
    dotCtx.fill();

    dotCtx.shadowBlur = 0;
    dotCtx.lineWidth = 2.4;
    dotCtx.strokeStyle = '#ffffff';
    dotCtx.stroke();
    dotCtx.restore();

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(dotLayer, bx - half, by - half);
    ctx.restore();
  }

  function drawFloatingPill(x, y, offsetY, unitSize, mapY, mapW, mapH, borderColor, text, isSubtle = false) {
    const clean = (text || '').trim();
    if (!clean) return;
    const fontSize = Math.max(11, Math.round(unitSize * (isSubtle ? 0.0076 : 0.0082)));

    ctx.save();
    ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;

    let shown = clean;
    const maxW = unitSize * 0.14;
    while (ctx.measureText(shown).width > maxW && shown.length > 3) {
      shown = shown.slice(0, -2) + '…';
    }

    const padX = 7;
    const pillH = fontSize + 7;
    const pillW = ctx.measureText(shown).width + padX * 2;

    let lx = x - pillW / 2;
    lx = Math.max(6, Math.min(mapW - pillW - 6, lx));

    let ly = y - offsetY - pillH;
    if (ly < mapY + 6) ly = Math.min(mapY + mapH - pillH - 6, y + offsetY);

    ctx.fillStyle = isSubtle ? 'rgba(11, 19, 17, 0.78)' : 'rgba(11, 19, 17, 0.88)';
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(lx, ly, pillW, pillH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shown, lx + pillW / 2, ly + pillH / 2 + 0.5);
    ctx.restore();
  }

  function drawPoiMarker(x, y, unitSize, poi, poiScale = 1) {
    const r = unitSize * 0.0082 * poiScale;
    const hex = poi.color.hex;
    const outline = poi.color.key === 'white' ? '#111827' : '#ffffff';

    ctx.save();
    ctx.fillStyle = hex;
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(1.5, 2 * Math.sqrt(poiScale));

    if (poi.icon === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(x, y - r * 1.15);
      ctx.lineTo(x + r * 1.15, y);
      ctx.lineTo(x, y + r * 1.15);
      ctx.lineTo(x - r * 1.15, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (poi.icon === 'pin') {
      const pr = r * 1.05;
      ctx.beginPath();
      ctx.arc(x, y - pr * 1.2, pr, Math.PI * 0.8, Math.PI * 0.2, false);
      ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = outline;
      ctx.beginPath();
      ctx.arc(x, y - pr * 1.2, pr * 0.34, 0, Math.PI * 2);
      ctx.fill();
    } else if (poi.icon === 'flag') {
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.6, 2.4 * Math.sqrt(poiScale));
      ctx.beginPath();
      ctx.moveTo(x, y + r * 0.4);
      ctx.lineTo(x, y - r * 2.1);
      ctx.stroke();

      ctx.fillStyle = hex;
      ctx.beginPath();
      ctx.moveTo(x, y - r * 2.1);
      ctx.lineTo(x + r * 1.8, y - r * 1.5);
      ctx.lineTo(x, y - r * 0.9);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, 1.4 * Math.sqrt(poiScale));
      ctx.stroke();
    } else if (poi.icon === 'target') {
      ctx.beginPath();
      ctx.arc(x, y, r * 1.05, 0, Math.PI * 2);
      ctx.strokeStyle = hex;
      ctx.lineWidth = Math.max(1.6, 2.4 * Math.sqrt(poiScale));
      ctx.stroke();
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.2, 1.4 * Math.sqrt(poiScale));
      ctx.beginPath();
      ctx.moveTo(x - r * 1.4, y); ctx.lineTo(x - r * 0.5, y);
      ctx.moveTo(x + r * 0.5, y); ctx.lineTo(x + r * 1.4, y);
      ctx.moveTo(x, y - r * 1.4); ctx.lineTo(x, y - r * 0.5);
      ctx.moveTo(x, y + r * 0.5); ctx.lineTo(x, y + r * 1.4);
      ctx.
