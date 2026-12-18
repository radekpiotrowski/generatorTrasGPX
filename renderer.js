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
  let summaryPlaceCache = { key: '', value: null };
  let lastSummaryHitRect = null;

  const photoBlurCanvas = document.createElement('canvas');
  const photoBlurCtx = photoBlurCanvas.getContext('2d');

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
    summaryPlaceCache = { key: '', value: null };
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

  /* =========================================================
     FORMATOWANIE DMS I BEZKOLIZYJNE WSPÓŁRZĘDNE (S / M)
     ========================================================= */
  function formatDMSComponent(deg, posChar, negChar) {
    const hemi = deg >= 0 ? posChar : negChar;
    const abs = Math.abs(deg);
    let d = Math.floor(abs);
    const remMin = (abs - d) * 60;
    let m = Math.floor(remMin);
    let s = Math.round((remMin - m) * 60);

    if (s >= 60) {
      s = 0;
      m += 1;
    }
    if (m >= 60) {
      m = 0;
      d += 1;
    }
    return `${d}°${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}" ${hemi}`;
  }

  function formatDMSLines(lat, lon) {
    return [
      formatDMSComponent(lat, 'N', 'S'),
      formatDMSComponent(lon, 'E', 'W')
    ];
  }

  function countTrackHitsInRect(rect, screenTracks, margin = 6) {
    const x0 = rect.x0 - margin;
    const x1 = rect.x1 + margin;
    const y0 = rect.y0 - margin;
    const y1 = rect.y1 + margin;

    let hits = 0;
    for (const pts of screenTracks) {
      if (!pts.length) continue;
      if (pts[0].x >= x0 && pts[0].x <= x1 && pts[0].y >= y0 && pts[0].y <= y1) {
        hits++;
      }
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        if (
          Math.max(a.x, b.x) < x0 ||
          Math.min(a.x, b.x) > x1 ||
          Math.max(a.y, b.y) < y0 ||
          Math.min(a.y, b.y) > y1
        ) {
          continue;
        }
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const segLen = Math.hypot(dx, dy);
        const steps = Math.max(1, Math.min(24, Math.ceil(segLen / 8)));
        for (let k = 1; k <= steps; k++) {
          const sx = a.x + (dx * k) / steps;
          const sy = a.y + (dy * k) / steps;
          if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) {
            hits++;
          }
        }
      }
    }
    return hits;
  }

  function drawTwoLineCoordPill(cp, unitSize, vp, screenTracks, pinObstacles, uiObstacles, placedRects) {
    const fadeAlpha = cp.fadeAlpha !== undefined ? cp.fadeAlpha : 1;
    if (fadeAlpha <= 0.01) return;

    const { mapY, mapW, mapH } = vp;
    const [line1, line2] = cp.lines;
    const fontSize = Math.max(10, Math.round(unitSize * 0.0074));
    const lineH = Math.round(fontSize * 1.32);
    const padX = 8;
    const padY = 5;

    ctx.save();
    ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
    const textW = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width);
    const pillW = Math.round(textW + padX * 2);
    const pillH = Math.round(lineH * 2 + padY * 2);

    const x = cp.x;
    const y = cp.y;
    const minX = 6;
    const maxX = Math.max(minX, mapW - pillW - 6);
    const minY = mapY + 6;
    const maxY = Math.max(minY, mapY + mapH - pillH - 6);

    const d1 = Math.max(14, Math.round(unitSize * 0.014));
    const d2 = Math.max(26, Math.round(unitSize * 0.026));
    const distances = [d1, d2];

    const dirsStart = [
      (d) => ({ lx: x - pillW / 2, ly: y + d }),
      (d) => ({ lx: x + d, ly: y - pillH / 2 }),
      (d) => ({ lx: x - d - pillW, ly: y - pillH / 2 }),
      (d) => ({ lx: x + d * 0.72, ly: y + d * 0.72 }),
      (d) => ({ lx: x - d * 0.72 - pillW, ly: y + d * 0.72 }),
      (d) => ({ lx: x + d * 0.72, ly: y - d * 0.72 - pillH }),
      (d) => ({ lx: x - d * 0.72 - pillW, ly: y - d * 0.72 - pillH }),
      (d) => ({ lx: x - pillW / 2, ly: y - d - pillH })
    ];

    const dirsEnd = [
      (d) => ({ lx: x - pillW / 2, ly: y - d - pillH }),
      (d) => ({ lx: x + d, ly: y - pillH / 2 }),
      (d) => ({ lx: x - d - pillW, ly: y - pillH / 2 }),
      (d) => ({ lx: x + d * 0.72, ly: y - d * 0.72 - pillH }),
      (d) => ({ lx: x - d * 0.72 - pillW, ly: y - d * 0.72 - pillH }),
      (d) => ({ lx: x + d * 0.72, ly: y + d * 0.72 }),
      (d) => ({ lx: x - d * 0.72 - pillW, ly: y + d * 0.72 }),
      (d) => ({ lx: x - pillW / 2, ly: y + d })
    ];

    const dirs = cp.isStart ? dirsStart : dirsEnd;
    let best = null;

    for (let distIdx = 0; distIdx < distances.length; distIdx++) {
      const d = distances[distIdx];
      for (let dirIdx = 0; dirIdx < dirs.length; dirIdx++) {
        const raw = dirs[dirIdx](d);
        const lx = Math.max(minX, Math.min(maxX, raw.lx));
        const ly = Math.max(minY, Math.min(maxY, raw.ly));
        const rect = { x0: lx, x1: lx + pillW, y0: ly, y1: ly + pillH };

        let penalty = distIdx * 20 + dirIdx * 0.5;

        for (const pObs of pinObstacles) {
          if (rectsOverlap(rect, pObs, 4)) penalty += 25000;
        }
        for (const uObs of uiObstacles) {
          if (rectsOverlap(rect, uObs, 5)) penalty += 40000;
        }
        for (const prevRect of placedRects) {
          if (rectsOverlap(rect, prevRect, 5)) penalty += 30000;
        }

        const trackHits = countTrackHitsInRect(rect, screenTracks, 6);
        penalty += trackHits * 250;

        if (!best || penalty < best.penalty) {
          best = { lx, ly, rect, penalty, distIdx, trackHits };
        }
        if (trackHits === 0 && penalty < 25) break;
      }
      if (best && best.trackHits === 0 && best.penalty < 25) break;
    }

    const fx = best ? best.lx : Math.max(minX, Math.min(maxX, x - pillW / 2));
    const fy = best ? best.ly : Math.max(minY, Math.min(maxY, y + d1));
    placedRects.push(best ? best.rect : { x0: fx, x1: fx + pillW, y0: fy, y1: fy + pillH });

    const slideY = (1 - fadeAlpha) * 6;
    const drawY = fy + slideY;
    const baseOpacity = 0.65;
    ctx.globalAlpha = baseOpacity * fadeAlpha;

    // Delikatna linia łącząca, jeśli etykieta musiała odsunąć się dalej od kropki
    if (best && best.distIdx > 0) {
      const nearestX = Math.max(fx, Math.min(fx + pillW, x));
      const nearestY = Math.max(drawY, Math.min(drawY + pillH, y));
      ctx.save();
      ctx.globalAlpha = baseOpacity * fadeAlpha * 0.72;
      ctx.strokeStyle = cp.colorHex;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(nearestX, nearestY);
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = 'rgba(11, 19, 17, 0.92)';
    ctx.strokeStyle = cp.colorHex;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(fx, drawY, pillW, pillH, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cx = fx + pillW / 2;
    ctx.fillText(line1, cx, drawY + padY + lineH * 0.5);
    ctx.fillText(line2, cx, drawY + padY + lineH * 1.5);
    ctx.restore();
  }

  /* =========================================================
     OBSŁUGA WŁASNEGO ZDJĘCIA I POZYCJI TRASY
     ========================================================= */
  function getRotatedImageSize(img, rotation) {
    const rot = (((rotation || 0) % 360) + 360) % 360;
    const rawW = img.naturalWidth || img.width || 1;
    const rawH = img.naturalHeight || img.height || 1;
    const swap = rot === 90 || rot === 270;
    return {
      rot,
      rawW,
      rawH,
      rotW: swap ? rawH : rawW,
      rotH: swap ? rawW : rawH
    };
  }

  function drawRotatedPhoto(c, img, cx, cy, drawW, drawH, rotation) {
    const rot = (((rotation || 0) % 360) + 360) % 360;
    c.save();
    c.translate(cx, cy);
    if (rot !== 0) c.rotate((rot * Math.PI) / 180);
    const w = (rot === 90 || rot === 270) ? drawH : drawW;
    const h = (rot === 90 || rot === 270) ? drawW : drawH;
    c.drawImage(img, -w / 2, -h / 2, w, h);
    c.restore();
  }

  function clampCustomPhotoPan(photo, dstW, dstH) {
    if (!photo || !photo.img) return;
    const { rotW, rotH } = getRotatedImageSize(photo.img, photo.rotation);
    const zoom = Math.max(1, photo.zoom || 1);
    const baseScale = photo.fitMode === 'blur'
      ? Math.min(dstW / rotW, dstH / rotH)
      : Math.max(dstW / rotW, dstH / rotH);
    const drawW = rotW * baseScale * zoom;
    const drawH = rotH * baseScale * zoom;

    const maxPanX = Math.abs(drawW - dstW) / (2 * Math.max(1, dstW));
    const maxPanY = Math.abs(drawH - dstH) / (2 * Math.max(1, dstH));

    photo.panX = Math.max(-maxPanX, Math.min(maxPanX, photo.panX || 0));
    photo.panY = Math.max(-maxPanY, Math.min(maxPanY, photo.panY || 0));
  }

  function drawCustomPhotoBackground(targetCtx, photo, dstX, dstY, dstW, dstH, opts = {}) {
    if (!photo || !photo.img) return;
    const { skipBlur = false, skipDim = false } = opts;
    const { rotW, rotH } = getRotatedImageSize(photo.img, photo.rotation);
    const zoom = Math.max(1, photo.zoom || 1);
    const fitMode = photo.fitMode === 'blur' ? 'blur' : 'cover';

    const localPhoto = {
      ...photo,
      panX: photo.panX || 0,
      panY: photo.panY || 0
    };
    clampCustomPhotoPan(localPhoto, dstW, dstH);

    if (fitMode === 'blur' && !skipBlur) {
      const smallW = 128;
      const smallH = Math.max(64, Math.round((smallW * dstH) / Math.max(1, dstW)));
      if (photoBlurCanvas.width !== smallW || photoBlurCanvas.height !== smallH) {
        photoBlurCanvas.width = smallW;
        photoBlurCanvas.height = smallH;
      }
      const bgScale = Math.max(smallW / rotW, smallH / rotH) * 1.15;
      photoBlurCtx.clearRect(0, 0, smallW, smallH);
      photoBlurCtx.save();
      photoBlurCtx.imageSmoothingEnabled = true;
      photoBlurCtx.imageSmoothingQuality = 'high';
      if ('filter' in photoBlurCtx) {
        photoBlurCtx.filter = 'blur(8px)';
      }
      drawRotatedPhoto(photoBlurCtx, photo.img, smallW / 2, smallH / 2, rotW * bgScale, rotH * bgScale, photo.rotation);
      photoBlurCtx.restore();

      targetCtx.save();
      targetCtx.imageSmoothingEnabled = true;
      targetCtx.imageSmoothingQuality = 'high';
      targetCtx.drawImage(photoBlurCanvas, dstX, dstY, dstW, dstH);
      targetCtx.fillStyle = 'rgba(0, 0, 0, 0.30)';
      targetCtx.fillRect(dstX, dstY, dstW, dstH);
      targetCtx.restore();
    }

    const baseScale = fitMode === 'blur'
      ? Math.min(dstW / rotW, dstH / rotH)
      : Math.max(dstW / rotW, dstH / rotH);
    const drawW = rotW * baseScale * zoom;
    const drawH = rotH * baseScale * zoom;
    const cx = dstX + dstW / 2 + localPhoto.panX * dstW;
    const cy = dstY + dstH / 2 + localPhoto.panY * dstH;

    targetCtx.save();
    targetCtx.imageSmoothingEnabled = true;
    targetCtx.imageSmoothingQuality = 'high';
    if (fitMode === 'blur') {
      targetCtx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      targetCtx.shadowBlur = 22;
    }
    drawRotatedPhoto(targetCtx, photo.img, cx, cy, drawW, drawH, photo.rotation);
    targetCtx.restore();

    if (!skipDim && photo.dim > 0) {
      targetCtx.save();
      targetCtx.fillStyle = `rgba(0, 0, 0, ${Math.max(0, Math.min(0.85, photo.dim))})`;
      targetCtx.fillRect(dstX, dstY, dstW, dstH);
      targetCtx.restore();
    }
  }

  function getEffectivePhotoCamera(photo, vp) {
    if (!photo) return { wx: overviewCam.wx, wy: overviewCam.wy, z: overviewCam.z };
    const scale = Math.max(0.35, Math.min(1.5, photo.trackScale || 1));
    const effZ = Math.max(2, overviewCam.z + Math.log2(scale));
    const effPxScale = Math.pow(2, effZ) * 256;
    const offX = photo.trackOffsetX || 0;
    const offY = photo.trackOffsetY || 0;
    return {
      wx: overviewCam.wx - (offX * vp.mapW) / effPxScale,
      wy: overviewCam.wy - (offY * vp.mapH) / effPxScale,
      z: effZ
    };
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
    const isPhoto = state.currentMapStyle === 'custom_photo';
    const provider = !isPhoto ? state.providers[state.currentMapStyle] : null;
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
    if (styleKey === 'custom_photo') return null;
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
    const maxZ = state.currentMapStyle === 'custom_photo'
      ? 18
      : (state.providers[state.currentMapStyle]?.maxZ ?? 18);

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

  function getCameraAtTime(ridePhaseT, camOffset = null, camAdjustT = 0, isStaticPhoto = false, state = null, vp = null) {
    if (isStaticPhoto && state && vp) {
      return getEffectivePhotoCamera(state.customPhoto, vp);
    }
    if (isStaticPhoto) {
      return { wx: overviewCam.wx, wy: overviewCam.wy, z: overviewCam.z };
    }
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

    if (styleKey === 'custom_photo') {
      invalidateMapCache();
      return [];
    }

    const provider = state.providers[styleKey];
    if (!provider) return [];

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
      { wx: overviewCam.wx, wy: overviewCam.wy, z: Math.max(2, overviewCam.z - 0.25) }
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
    if (alpha <= 0.01) return;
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

  function drawFloatingPill(x, y, offsetY, unitSize, mapY, mapW, mapH, borderColor, text, isSubtle = false, preferBelow = false, alpha = 1) {
    const clean = (text || '').trim();
    if (!clean || alpha <= 0.01) return;
    const fontSize = Math.max(11, Math.round(unitSize * (isSubtle ? 0.0076 : 0.0082)));

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;

    let shown = clean;
    const maxW = unitSize * 0.16;
    while (ctx.measureText(shown).width > maxW && shown.length > 3) {
      shown = shown.slice(0, -2) + '…';
    }

    const padX = 7;
    const pillH = fontSize + 7;
    const pillW = ctx.measureText(shown).width + padX * 2;

    let lx = x - pillW / 2;
    lx = Math.max(6, Math.min(mapW - pillW - 6, lx));

    let ly;
    if (preferBelow) {
      ly = y + offsetY;
      if (ly + pillH > mapY + mapH - 6) ly = Math.max(mapY + 6, y - offsetY - pillH);
    } else {
      ly = y - offsetY - pillH;
      if (ly < mapY + 6) ly = Math.min(mapY + mapH - pillH - 6, y + offsetY);
    }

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

  function drawPoiMarker(x, y, unitSize, poi, poiScale = 1, isEditing = false, editPhase = 0) {
    const pulse = isEditing ? (0.5 - 0.5 * Math.cos(editPhase * Math.PI * 2)) : 0;
    const effScale = isEditing ? poiScale * (1.42 + 0.24 * pulse) : poiScale;
    const r = unitSize * 0.0082 * effScale;
    const hex = poi.color.hex;
    const outline = poi.color.key === 'white' ? '#111827' : '#ffffff';

    if (isEditing) {
      const ringY = poi.icon === 'pin' ? (y - r * 1.2) : (poi.icon === 'flag' ? (y - r * 1.35) : y);
      const ringR = r * (1.75 + 0.55 * pulse);
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, ringY, ringR, 0, Math.PI * 2);
      ctx.fillStyle = `${hex}2e`;
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.6;
      ctx.globalAlpha = 0.92 - 0.38 * pulse;
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = hex;
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(1.5, 2 * Math.sqrt(effScale));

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
      ctx.lineWidth = Math.max(1.6, 2.4 * Math.sqrt(effScale));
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
      ctx.lineWidth = Math.max(1.2, 1.4 * Math.sqrt(effScale));
      ctx.stroke();
    } else if (poi.icon === 'target') {
      ctx.beginPath();
      ctx.arc(x, y, r * 1.05, 0, Math.PI * 2);
      ctx.strokeStyle = hex;
      ctx.lineWidth = Math.max(1.6, 2.4 * Math.sqrt(effScale));
      ctx.stroke();
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.2, 1.4 * Math.sqrt(effScale));
      ctx.beginPath();
      ctx.moveTo(x - r * 1.4, y); ctx.lineTo(x - r * 0.5, y);
      ctx.moveTo(x + r * 0.5, y); ctx.lineTo(x + r * 1.4, y);
      ctx.moveTo(x, y - r * 1.4); ctx.lineTo(x, y - r * 0.5);
      ctx.moveTo(x, y + r * 0.5); ctx.lineTo(x, y + r * 1.4);
      ctx.stroke();
      ctx.fillStyle = hex;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.35, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    return effScale;
  }

  function getHMaxMetrics(fx, fy, rawEle, unitSize, py0, W, padR, isPortrait, H) {
    const fontSize = isPortrait
      ? Math.max(20, Math.round(W * 0.0195))
      : Math.max(13, Math.round(H * 0.015));
    const poleH = Math.max(14, Math.round(fontSize * 1.25));
    const flagW = Math.max(10, Math.round(fontSize * 0.88));
    const flagH = Math.max(7, Math.round(fontSize * 0.62));
    const label = `${Math.round(rawEle)} m`;
    const topY = Math.max(py0 + 4, fy - poleH);

    ctx.save();
    ctx.font = `800 ${fontSize}px Inter, system-ui, sans-serif`;
    const textW = ctx.measureText(label).width;
    ctx.restore();

    const textX = Math.min(W - padR - textW - 2, fx + flagW + 6);
    const textY = topY + flagH * 0.5;
    const box = {
      x0: fx - 3,
      x1: textX + textW + 3,
      y0: topY - 3,
      y1: fy + 2
    };
    return { fx, fy, poleH, flagW, flagH, fontSize, label, topY, textX, textY, box };
  }

  function drawHMaxFlagFromMetrics(m) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(m.fx, m.fy, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(m.fx, m.fy);
    ctx.lineTo(m.fx, m.topY);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(11, 19, 17, 0.8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(m.fx, m.topY);
    ctx.lineTo(m.fx + m.flagW, m.topY + m.flagH * 0.35);
    ctx.lineTo(m.fx, m.topY + m.flagH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.font = `800 ${m.fontSize}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.6;
    ctx.strokeStyle = 'rgba(11, 19, 17, 0.94)';
    ctx.strokeText(m.label, m.textX, m.textY);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(m.label, m.textX, m.textY);
    ctx.restore();
  }

  function drawPin(x, y, unitSize, colorHex, label, alpha = 1) {
    if (alpha <= 0.01) return;
    const r = label ? unitSize * 0.0085 : unitSize * 0.0065;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.beginPath();
    ctx.arc(x, y, r + 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = colorHex;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    if (label) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(r * 1.15)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, y + 0.5);
    }
    ctx.restore();
  }

  function drawGpxAliveIcon(targetCtx, ix, iy, iconSize) {
    const grad = targetCtx.createLinearGradient(ix, iy, ix + iconSize, iy + iconSize);
    grad.addColorStop(0, '#fb923c');
    grad.addColorStop(1, '#ea580c');

    targetCtx.fillStyle = grad;
    targetCtx.beginPath();
    targetCtx.roundRect(ix, iy, iconSize, iconSize, iconSize * 0.25);
    targetCtx.fill();

    targetCtx.strokeStyle = '#ffffff';
    targetCtx.lineWidth = Math.max(1.4, iconSize * 0.09);
    targetCtx.lineCap = 'round';
    targetCtx.beginPath();
    targetCtx.moveTo(ix + iconSize * 0.25, iy + iconSize * 0.72);
    targetCtx.bezierCurveTo(
      ix + iconSize * 0.25, iy + iconSize * 0.47,
      ix + iconSize * 0.72, iy + iconSize * 0.59,
      ix + iconSize * 0.73, iy + iconSize * 0.30
    );
    targetCtx.stroke();

    targetCtx.fillStyle = '#ffffff';
    targetCtx.beginPath();
    targetCtx.arc(ix + iconSize * 0.25, iy + iconSize * 0.72, iconSize * 0.072, 0, Math.PI * 2);
    targetCtx.fill();

    targetCtx.fillStyle = '#0f1b18';
    targetCtx.strokeStyle = '#ffffff';
    targetCtx.lineWidth = Math.max(1.0, iconSize * 0.062);
    targetCtx.beginPath();
    targetCtx.arc(ix + iconSize * 0.73, iy + iconSize * 0.30, iconSize * 0.105, 0, Math.PI * 2);
    targetCtx.fill();
    targetCtx.stroke();
  }

  function buildWatermarkCanvas(badgeH) {
    if (cachedWmCanvas && cachedWmH === badgeH) return cachedWmCanvas;
    const tmp = document.createElement('canvas');
    const tCtx = tmp.getContext('2d');

    const padX = Math.round(badgeH * 0.24);
    const iconSize = Math.round(badgeH * 0.66);
    const gap = Math.round(badgeH * 0.24);
    const fontSize = Math.round(badgeH * 0.44);

    tCtx.font = `800 ${fontSize}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    const textW = tCtx.measureText('GPX Alive').width;
    const badgeW = Math.round(padX + iconSize + gap + textW + padX * 1.25);
    const radius = Math.round(badgeH * 0.26);

    tmp.width = badgeW + 4;
    tmp.height = badgeH + 4;
    const ox = 2, oy = 2;

    tCtx.fillStyle = 'rgba(11, 19, 17, 0.88)';
    tCtx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    tCtx.lineWidth = 1.4;
    tCtx.beginPath();
    tCtx.roundRect(ox, oy, badgeW, badgeH, radius);
    tCtx.fill();
    tCtx.stroke();

    const ix = ox + padX;
    const iy = oy + (badgeH - iconSize) / 2;
    drawGpxAliveIcon(tCtx, ix, iy, iconSize);

    tCtx.font = `800 ${fontSize}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    tCtx.fillStyle = '#ffffff';
    tCtx.textAlign = 'left';
    tCtx.textBaseline = 'middle';
    tCtx.fillText('GPX Alive', ix + iconSize + gap, oy + badgeH / 2 + 0.5);

    cachedWmCanvas = tmp;
    cachedWmH = badgeH;
    return tmp;
  }

  function getWatermarkRect(W, H, unitSize, isPortrait, mapY, mapH) {
    const badgeH = Math.max(28, Math.round(unitSize * 0.023));
    const wm = buildWatermarkCanvas(badgeH);
    const pad = Math.max(12, Math.round(unitSize * 0.012));

    const wmX = pad;
    const bottomLimit = isPortrait
      ? Math.min(mapY + mapH - pad, H - Math.round(H * 0.22))
      : (mapY + mapH - pad);
    const wmY = Math.max(mapY + pad, bottomLimit - wm.height);

    return {
      wm,
      wmX,
      wmY,
      rect: { x0: wmX, x1: wmX + wm.width, y0: wmY, y1: wmY + wm.height }
    };
  }

  function drawWatermark(W, H, unitSize, isPortrait, mapY, mapH, targetCtx = ctx) {
    const { wm, wmX, wmY } = getWatermarkRect(W, H, unitSize, isPortrait, mapY, mapH);
    targetCtx.save();
    targetCtx.globalAlpha = 0.65;
    targetCtx.drawImage(wm, wmX, wmY);
    targetCtx.restore();
  }

  /* =========================================================
     PLAKIETKA KOŃCOWA (PODSUMOWANIE) + POZYCJA RĘCZNA
     ========================================================= */
  function getSummaryStats(state) {
    const active = state.getActiveSlots();
    if (!active.length || !state.ui.showSummary) return null;

    const t = state.tr();

    let totalKm = 0;
    let totalGain = 0;
    let totalDurMs = 0;
    let hasEle = false;
    let hasRealTime = true;

    for (const s of active) {
      const trk = s.track;
      totalKm += trk.totalKm;
      if (trk.hasEle) {
        totalGain += trk.gain;
        hasEle = true;
      }
      totalDurMs += trk.durationMs;
      if (!trk.hasRealTime) hasRealTime = false;
    }

    const items = [];
    if (state.ui.summaryDist) {
      items.push({
        label: t.sumDist || 'DISTANCE',
        value: totalKm.toFixed(1),
        unit: 'km'
      });
    }
    if (state.ui.summaryGain) {
      items.push({
        label: t.sumGain || 'ELEV. GAIN',
        value: hasEle ? `↑ ${Math.round(totalGain)}` : '—',
        unit: hasEle ? 'm' : ''
      });
    }
    if (state.ui.summaryAvgSpeed) {
      const hours = Math.max(1 / 3600, totalDurMs / 3600000);
      const avgKmh = totalKm / hours;
      items.push({
        label: t.sumSpeed || 'AVG SPEED',
        value: `${hasRealTime ? '' : '~'}${avgKmh.toFixed(1)}`,
        unit: 'km/h'
      });
    }
    if (state.ui.summaryTime) {
      const totalMin = Math.round(totalDurMs / 60000);
      const hh = Math.floor(totalMin / 60);
      const mm = totalMin % 60;
      items.push({
        label: t.sumTime || 'TIME',
        value: `${hasRealTime ? '' : '~'}${hh}h ${String(mm).padStart(2, '0')}min`,
        unit: ''
      });
    }

    const title = (state.ui.summaryName || '').trim();
    if (!title && items.length === 0) return null;
    return { title, items };
  }

  function getSummaryCardLayout(vp, summaryData) {
    const { mapW, mapH, isPortrait } = vp;
    const count = summaryData.items.length;
    const cols = count === 0 ? 0 : (isPortrait && count === 4 ? 2 : count);
    const rows = cols > 0 ? Math.ceil(count / cols) : 0;

    // Skala bazująca na szerokości (9:16 ma 1080px, dzięki czemu karta i czcionki są wyraźnie większe na telefonie)
    const s = isPortrait
      ? mapW
      : Math.round(Math.min(mapW * 0.78, Math.max(660, mapH * 1.05)));

    const padX = Math.max(18, Math.round(s * 0.026));
    const padY = Math.max(15, Math.round(s * 0.022));
    const gap = Math.max(10, Math.round(s * 0.014));

    const logoSize = Math.max(24, Math.round(s * 0.034));
    const brandFontSize = Math.max(14, Math.round(s * 0.020));
    const titleFontSize = Math.max(18, Math.round(s * 0.030));
    const labelFontSize = Math.max(12, Math.round(s * 0.017));
    const valueFontSize = Math.max(22, Math.round(s * 0.038));
    const unitFontSize = Math.max(14, Math.round(s * 0.022));

    const tileH = cols > 0 ? Math.max(64, Math.round(s * 0.112)) : 0;
    const prefTileFactor = cols >= 4 ? 0.19 : (cols === 3 ? 0.22 : 0.265);
    const prefTileW = cols > 0 ? Math.max(118, Math.round(s * prefTileFactor)) : 0;
    const minCardW = Math.max(280, Math.round(s * 0.42));
    const rawCardW = cols > 0
      ? Math.max(minCardW, padX * 2 + cols * prefTileW + (cols - 1) * gap)
      : Math.max(300, Math.round(s * 0.48));
    const cardW = Math.min(mapW - 24, rawCardW);
    const tileW = cols > 0 ? Math.floor((cardW - padX * 2 - (cols - 1) * gap) / cols) : 0;

    let contentH = padY + logoSize;
    let titleOffsetY = 0;
    if (summaryData.title) {
      titleOffsetY = contentH + Math.round(s * 0.011);
      contentH = titleOffsetY + titleFontSize + Math.round(s * 0.004);
    }

    let sepY = 0;
    let gridTopY = 0;
    if (rows > 0) {
      sepY = contentH + Math.round(s * 0.013);
      gridTopY = sepY + Math.round(s * 0.013);
      contentH = gridTopY + rows * tileH + (rows - 1) * gap;
    }

    const cardH = contentH + padY;

    return {
      cardW,
      cardH,
      padX,
      padY,
      gap,
      cols,
      rows,
      tileW,
      tileH,
      logoSize,
      brandFontSize,
      titleFontSize,
      labelFontSize,
      valueFontSize,
      unitFontSize,
      titleOffsetY,
      sepY,
      gridTopY
    };
  }

  function resolveManualSummaryPos(vp, layout, normPos) {
    const { W, H, unitSize, isPortrait, mapY, mapW, mapH } = vp;
    const { cardW, cardH } = layout;
    const edgePad = Math.max(12, Math.round(unitSize * 0.012));
    const minX = edgePad;
    const maxX = Math.max(minX, mapW - cardW - edgePad);
    const minY = mapY + edgePad;
    const maxY = Math.max(minY, mapY + mapH - cardH - edgePad);

    let x = Math.round(minX + Math.max(0, Math.min(1, normPos.x)) * (maxX - minX));
    let y = Math.round(minY + Math.max(0, Math.min(1, normPos.y)) * (maxY - minY));

    const wmInfo = getWatermarkRect(W, H, unitSize, isPortrait, mapY, mapH);
    const wmGap = 10;
    if (x < wmInfo.rect.x1 + wmGap && y + cardH > wmInfo.rect.y0 - wmGap) {
      y = Math.max(minY, wmInfo.rect.y0 - cardH - wmGap);
    }

    return { x, y };
  }

  function clampSummaryPixelPos(state, targetX, targetY) {
    const summaryData = getSummaryStats(state);
    if (!summaryData) return null;
    const vp = getMapViewport(state);
    const layout = getSummaryCardLayout(vp, summaryData);
    const { W, H, unitSize, isPortrait, mapY, mapW, mapH } = vp;
    const { cardW, cardH } = layout;

    const edgePad = Math.max(12, Math.round(unitSize * 0.012));
    const minX = edgePad;
    const maxX = Math.max(minX, mapW - cardW - edgePad);
    const minY = mapY + edgePad;
    const maxY = Math.max(minY, mapY + mapH - cardH - edgePad);

    const x = Math.max(minX, Math.min(maxX, targetX));
    let y = Math.max(minY, Math.min(maxY, targetY));

    const wmInfo = getWatermarkRect(W, H, unitSize, isPortrait, mapY, mapH);
    const wmGap = 10;
    if (x < wmInfo.rect.x1 + wmGap && y + cardH > wmInfo.rect.y0 - wmGap) {
      y = Math.max(minY, wmInfo.rect.y0 - cardH - wmGap);
    }

    const normX = maxX > minX ? (x - minX) / (maxX - minX) : 0;
    const normY = maxY > minY ? (y - minY) / (maxY - minY) : 0;
    return { normX, normY, x, y, cardW, cardH };
  }

  function evaluateSummaryCandidate(cand, cam, state, vp, uiObstacles) {
    const { mapY, mapW, mapH } = vp;
    const pxScale = Math.pow(2, cam.z) * 256;
    const toScreen = (wx, wy) => ({
      x: mapW / 2 + (wx - cam.wx) * pxScale,
      y: mapY + mapH / 2 + (wy - cam.wy) * pxScale
    });

    let uiPenalty = 0;
    for (const obs of uiObstacles) {
      if (rectsOverlap(cand, obs, 8)) uiPenalty += 50000;
    }

    const box = {
      x0: cand.x0 - 14,
      x1: cand.x1 + 14,
      y0: cand.y0 - 14,
      y1: cand.y1 + 14
    };

    const safeMinX = 22;
    const safeMaxX = mapW - 22;
    const safeMinY = mapY + 22;
    const safeMaxY = mapY + mapH - 28;

    let outOfBoundsPenalty = 0;
    let trackHits = 0;
    const active = state.getActiveSlots();

    for (const s of active) {
      const pts = s.track.pts;
      let prev = toScreen(pts[0].wx, pts[0].wy);

      const checkBounds = (pt) => {
        if (pt.x < safeMinX) outOfBoundsPenalty += 12000 + (safeMinX - pt.x) * 450;
        else if (pt.x > safeMaxX) outOfBoundsPenalty += 12000 + (pt.x - safeMaxX) * 450;
        if (pt.y < safeMinY) outOfBoundsPenalty += 12000 + (safeMinY - pt.y) * 450;
        else if (pt.y > safeMaxY) outOfBoundsPenalty += 12000 + (pt.y - safeMaxY) * 450;
      };

      checkBounds(prev);
      if (prev.x >= box.x0 && prev.x <= box.x1 && prev.y >= box.y0 && prev.y <= box.y1) {
        trackHits++;
      }

      for (let i = 1; i < pts.length; i++) {
        const cur = toScreen(pts[i].wx, pts[i].wy);
        checkBounds(cur);
        if (
          Math.max(prev.x, cur.x) >= box.x0 &&
          Math.min(prev.x, cur.x) <= box.x1 &&
          Math.max(prev.y, cur.y) >= box.y0 &&
          Math.min(prev.y, cur.y) <= box.y1
        ) {
          const dx = cur.x - prev.x;
          const dy = cur.y - prev.y;
          const segLen = Math.hypot(dx, dy);
          const steps = Math.max(1, Math.min(20, Math.ceil(segLen / 12)));
          for (let k = 1; k <= steps; k++) {
            const sx = prev.x + (dx * k) / steps;
            const sy = prev.y + (dy * k) / steps;
            if (sx >= box.x0 && sx <= box.x1 && sy >= box.y0 && sy <= box.y1) {
              trackHits++;
            }
          }
        }
        prev = cur;
      }
    }

    if (state.ui.showPoi && state.pois.length > 0) {
      for (const poi of state.pois) {
        const p = toScreen(poi.wx, poi.wy);
        if (p.x >= box.x0 - 8 && p.x <= box.x1 + 8 && p.y >= box.y0 - 14 && p.y <= box.y1 + 8) {
          trackHits += 25;
        }
      }
    }

    return {
      uiPenalty,
      outOfBoundsPenalty,
      trackHits,
      score: uiPenalty + outOfBoundsPenalty + trackHits * 100
    };
  }

  function computeSummaryPlacement(state, vp, layout, isStaticPhoto, summaryData) {
    const { W, H, unitSize, isPortrait, mapY, mapW, mapH, showElev, showLegend } = vp;
    const { cardW, cardH } = layout;
    const active = state.getActiveSlots();

    const sPos = isStaticPhoto && state.customPhoto?.summaryPos
      ? `${state.customPhoto.summaryPos.x.toFixed(4)},${state.customPhoto.summaryPos.y.toFixed(4)}`
      : 'auto';

    const trackSig = active
      .map((s) => `${s.track.totalKm.toFixed(3)}|${s.track.pts.length}|${s.track.pts[0].wx.toFixed(5)}`)
      .join(';');
    const poiSig = state.ui.showPoi
      ? state.pois.map((p) => `${p.wx.toFixed(5)},${p.wy.toFixed(5)}`).join(';')
      : '';
    const placeKey = `${W}x${H}|${isStaticPhoto}|${sPos}|${state.currentMapStyle}|${showElev}|${showLegend}|${summaryData.title}|${summaryData.items.length}|${overviewCam.wx.toFixed(6)},${overviewCam.wy.toFixed(6)},${overviewCam.z.toFixed(4)}|${trackSig}|${poiSig}`;

    if (summaryPlaceCache.key === placeKey && summaryPlaceCache.value) {
      return summaryPlaceCache.value;
    }

    if (isStaticPhoto && state.customPhoto?.summaryPos) {
      const resolved = resolveManualSummaryPos(vp, layout, state.customPhoto.summaryPos);
      const manualResult = { x: resolved.x, y: resolved.y, camOffset: null };
      summaryPlaceCache = { key: placeKey, value: manualResult };
      return manualResult;
    }

    const edgePad = Math.max(12, Math.round(unitSize * 0.012));
    const bottomSafe = isStaticPhoto ? 8 : 24;

    const uiObstacles = [];
    const wmInfo = getWatermarkRect(W, H, unitSize, isPortrait, mapY, mapH);
    uiObstacles.push(wmInfo.rect);

    if (!isStaticPhoto) {
      const attrW = Math.min(mapW * 0.45, 280);
      uiObstacles.push({
        x0: mapW - attrW,
        x1: mapW,
        y0: mapY + mapH - 24,
        y1: mapY + mapH
      });
    }

    if (showLegend && !isPortrait) {
      const hud = getFloatingHudDimensions(W, unitSize, active.length);
      uiObstacles.push({
        x0: W - hud.boxW - hud.pad,
        x1: W - hud.pad,
        y0: hud.pad,
        y1: hud.pad + hud.boxH
      });
    }

    const minX = edgePad;
    const maxX = Math.max(minX, mapW - cardW - edgePad);
    const minY = mapY + edgePad;
    const maxY = Math.max(minY, mapY + mapH - cardH - edgePad - bottomSafe);
    const midX = Math.round((minX + maxX) / 2);

    let rightTopY = minY;
    if (showLegend && !isPortrait) {
      const hud = getFloatingHudDimensions(W, unitSize, active.length);
      rightTopY = Math.min(maxY, hud.pad + hud.boxH + 12);
    }

    const candidates = [
      { id: 'tl', x: minX, y: minY, dirX: -1, dirY: -1 },
      { id: 'tr', x: maxX, y: rightTopY, dirX: 1, dirY: -1 },
      { id: 'tc', x: midX, y: minY, dirX: 0, dirY: -1 },
      { id: 'bc', x: midX, y: maxY, dirX: 0, dirY: 1 },
      { id: 'br', x: maxX, y: maxY, dirX: 1, dirY: 1 },
      { id: 'bl', x: minX, y: Math.max(minY, wmInfo.rect.y0 - cardH - 10), dirX: -1, dirY: 1 }
    ];

    const baseCam = getCameraAtTime(1, null, 0, isStaticPhoto, state, vp);
    let best = null;

    for (const c of candidates) {
      const rect = { x0: c.x, x1: c.x + cardW, y0: c.y, y1: c.y + cardH };
      const res = evaluateSummaryCandidate(rect, baseCam, state, vp, uiObstacles);
      const item = { ...c, rect, ...res };
      if (!best || item.score < best.score) {
        best = item;
      }
    }

    let result;
    if (isStaticPhoto || (best.trackHits === 0 && best.uiPenalty === 0 && best.outOfBoundsPenalty === 0)) {
      result = { x: best.x, y: best.y, camOffset: null };
    } else {
      let minWx = Infinity, maxWx = -Infinity, minWy = Infinity, maxWy = -Infinity;
      for (const s of active) {
        for (const p of s.track.pts) {
          if (p.wx < minWx) minWx = p.wx;
          if (p.wx > maxWx) maxWx = p.wx;
          if (p.wy < minWy) minWy = p.wy;
          if (p.wy > maxWy) maxWy = p.wy;
        }
      }
      const spanX = Math.max(1e-5, maxWx - minWx);
      const spanY = Math.max(1e-5, maxWy - minWy);
      const midWx = (minWx + maxWx) / 2;
      const midWy = (minWy + maxWy) / 2;

      const fitAreaCam = (area) => {
        const aw = area.x1 - area.x0;
        const ah = area.y1 - area.y0;
        if (aw < 140 || ah < 140) return null;
        const zx = Math.log2((aw * 0.90) / (spanX * 256));
        const zy = Math.log2((ah * 0.88) / (spanY * 256));
        const z = Math.min(overviewCam.z, Math.max(2, Math.min(zx, zy)));
        const pxScale = Math.pow(2, z) * 256;
        const safeCx = (area.x0 + area.x1) / 2;
        const safeCy = (area.y0 + area.y1) / 2;
        const wx = midWx - (safeCx - mapW / 2) / pxScale;
        const wy = midWy - (safeCy - (mapY + mapH / 2)) / pxScale;
        return {
          dWx: wx - overviewCam.wx,
          dWy: wy - overviewCam.wy,
          dz: z - overviewCam.z
        };
      };

      const safeTop = mapY + 26;
      const safeBottom = mapY + mapH - 32;
      const safeLeft = 26;
      const safeRight = mapW - 26;
      const cardGap = 24;
      const baseScale = Math.pow(2, baseCam.z) * 256;

      let bestAdjusted = null;

      const testCamOffset = (c, camOffset) => {
        if (!camOffset) return;
        const adjCam = getCameraAtTime(1, camOffset, 1, false);
        const rect = { x0: c.x, x1: c.x + cardW, y0: c.y, y1: c.y + cardH };
        const res = evaluateSummaryCandidate(rect, adjCam, state, vp, uiObstacles);
        const zoomLossPenalty = Math.max(0, overviewCam.z - adjCam.z) * 40;
        const totalScore = res.score + zoomLossPenalty;
        if (!bestAdjusted || totalScore < bestAdjusted.totalScore) {
          bestAdjusted = { x: c.x, y: c.y, camOffset, score: res.score, totalScore };
        }
      };

      for (const c of candidates) {
        // 1. Przesunięcie poziome: wolna przestrzeń obok plakietki (bez ucinania trasy w pionie)
        if (c.dirX === -1) {
          testCamOffset(c, fitAreaCam({
            x0: c.x + cardW + cardGap,
            x1: safeRight,
            y0: safeTop,
            y1: safeBottom
          }));
        } else if (c.dirX === 1) {
          testCamOffset(c, fitAreaCam({
            x0: safeLeft,
            x1: c.x - cardGap,
            y0: safeTop,
            y1: safeBottom
          }));
        }

        // 2. Przesunięcie pionowe: wolna przestrzeń pod lub nad plakietką
        if (c.dirY === -1) {
          testCamOffset(c, fitAreaCam({
            x0: safeLeft,
            x1: safeRight,
            y0: c.y + cardH + cardGap,
            y1: safeBottom
          }));
        } else if (c.dirY === 1) {
          testCamOffset(c, fitAreaCam({
            x0: safeLeft,
            x1: safeRight,
            y0: safeTop,
            y1: c.y - cardGap
          }));
        }

        // 3. Rezerwowo lekkie oddalenie kamery, gdyby trasa zajmowała naraz całą szerokość i wysokość
        for (const dz of [-0.35, -0.60]) {
          testCamOffset(c, {
            dWx: (c.dirX * Math.min(mapW * 0.14, cardW * 0.35)) / baseScale,
            dWy: (c.dirY * Math.min(mapH * 0.10, cardH * 0.35)) / baseScale,
            dz
          });
        }
      }

      if (bestAdjusted && bestAdjusted.score < best.score) {
        result = { x: bestAdjusted.x, y: bestAdjusted.y, camOffset: bestAdjusted.camOffset };
      } else {
        result = { x: best.x, y: best.y, camOffset: null };
      }
    }

    summaryPlaceCache = { key: placeKey, value: result };
    return result;
  }

  function getSummaryPlacementForPhoto(state, photo) {
    const summaryData = getSummaryStats(state);
    if (!summaryData) return null;
    const vp = getMapViewport(state);
    const layout = getSummaryCardLayout(vp, summaryData);
    let pos;
    if (photo && photo.summaryPos) {
      pos = resolveManualSummaryPos(vp, layout, photo.summaryPos);
    } else {
      pos = computeSummaryPlacement(state, vp, layout, true, summaryData);
    }
    return {
      vp,
      summaryData,
      layout,
      x: pos.x,
      y: pos.y,
      w: layout.cardW,
      h: layout.cardH
    };
  }

  function drawSummaryCard(state, vp, summaryData, layout, x, y, alpha, isStaticPhoto, targetCtx = ctx) {
    if (alpha <= 0.01) return;
    const provider = !isStaticPhoto ? state.providers[state.currentMapStyle] : null;
    const isDarkMap = isStaticPhoto || !!provider?.darkAttr;
    const slideY = (1 - alpha) * 10;
    const drawY = y + slideY;

    const {
      cardW, cardH, padX, padY, gap, cols, tileW, tileH,
      logoSize, brandFontSize, titleFontSize, labelFontSize,
      valueFontSize, unitFontSize, titleOffsetY, sepY, gridTopY
    } = layout;

    targetCtx.save();
    targetCtx.globalAlpha = alpha;

    targetCtx.shadowColor = 'rgba(0, 0, 0, 0.36)';
    targetCtx.shadowBlur = 22;
    targetCtx.shadowOffsetY = 10;

    targetCtx.fillStyle = isDarkMap ? 'rgba(11, 19, 17, 0.87)' : 'rgba(11, 19, 17, 0.82)';
    targetCtx.beginPath();
    targetCtx.roundRect(x, drawY, cardW, cardH, 18);
    targetCtx.fill();

    targetCtx.shadowBlur = 0;
    targetCtx.shadowOffsetY = 0;
    targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    targetCtx.lineWidth = 1.4;
    targetCtx.stroke();

    const barGrad = targetCtx.createLinearGradient(x + 18, 0, x + cardW - 18, 0);
    barGrad.addColorStop(0, '#fb923c');
    barGrad.addColorStop(1, '#ea580c');
    targetCtx.strokeStyle = barGrad;
    targetCtx.lineWidth = 3.5;
    targetCtx.lineCap = 'round';
    targetCtx.beginPath();
    targetCtx.moveTo(x + 18, drawY + 1.8);
    targetCtx.lineTo(x + cardW - 18, drawY + 1.8);
    targetCtx.stroke();

    const ix = x + padX;
    const iy = drawY + padY;
    drawGpxAliveIcon(targetCtx, ix, iy, logoSize);

    targetCtx.font = `800 ${brandFontSize}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    targetCtx.fillStyle = '#cbd5e1';
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'middle';
    targetCtx.fillText('GPX Alive', ix + logoSize + Math.round(logoSize * 0.36), iy + logoSize / 2 + 0.5);

    if (summaryData.title) {
      targetCtx.font = `800 ${titleFontSize}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
      let shownTitle = summaryData.title;
      const maxTitleW = cardW - padX * 2;
      while (targetCtx.measureText(shownTitle).width > maxTitleW && shownTitle.length > 3) {
        shownTitle = shownTitle.slice(0, -2) + '…';
      }
      targetCtx.fillStyle = '#ffffff';
      targetCtx.textAlign = 'left';
      targetCtx.textBaseline = 'top';
      targetCtx.fillText(shownTitle, x + padX, drawY + titleOffsetY);
    }

    if (summaryData.items.length > 0) {
      targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      targetCtx.lineWidth = 1;
      targetCtx.beginPath();
      targetCtx.moveTo(x + padX, drawY + sepY);
      targetCtx.lineTo(x + cardW - padX, drawY + sepY);
      targetCtx.stroke();

      summaryData.items.forEach((item, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const tx = x + padX + col * (tileW + gap);
        const ty = drawY + gridTopY + row * (tileH + gap);

        targetCtx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        targetCtx.lineWidth = 1;
        targetCtx.beginPath();
        targetCtx.roundRect(tx, ty, tileW, tileH, 12);
        targetCtx.fill();
        targetCtx.stroke();

        targetCtx.font = `700 ${labelFontSize}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
        targetCtx.fillStyle = '#cbd5e1';
        targetCtx.textAlign = 'center';
        targetCtx.textBaseline = 'top';
        targetCtx.fillText(item.label, tx + tileW / 2, ty + Math.max(8, Math.round(tileH * 0.14)));

        let valFS = valueFontSize;
        let unitFS = unitFontSize;
        targetCtx.font = `800 ${valFS}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
        let valW = targetCtx.measureText(item.value).width;
        let unitW = 0;
        const unitGap = item.unit ? 5 : 0;
        if (item.unit) {
          targetCtx.font = `700 ${unitFS}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
          unitW = targetCtx.measureText(item.unit).width;
        }

        let totalW = valW + unitGap + unitW;
        const maxInnerW = Math.max(40, tileW - 14);
        if (totalW > maxInnerW) {
          const ratio = maxInnerW / totalW;
          valFS = Math.max(12, Math.floor(valFS * ratio));
          unitFS = Math.max(9, Math.floor(unitFS * ratio));
          targetCtx.font = `800 ${valFS}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
          valW = targetCtx.measureText(item.value).width;
          if (item.unit) {
            targetCtx.font = `700 ${unitFS}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
            unitW = targetCtx.measureText(item.unit).width;
          }
          totalW = valW + unitGap + unitW;
        }

        const startX = tx + (tileW - totalW) / 2;
        const valY = ty + Math.round(tileH * 0.68);

        targetCtx.font = `800 ${valFS}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
        targetCtx.fillStyle = '#ffffff';
        targetCtx.textAlign = 'left';
        targetCtx.textBaseline = 'middle';
        targetCtx.fillText(item.value, startX, valY);

        if (item.unit) {
          targetCtx.font = `700 ${unitFS}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
          targetCtx.fillStyle = '#fb923c';
          targetCtx.fillText(item.unit, startX + valW + unitGap, valY + 1);
        }
      });
    }

    targetCtx.restore();
  }

  function drawPhotoEditorSummaryPreview(edCtx, state, draftPhoto, maskX, maskY, maskW, maskH, isSummaryTab) {
    const vp = getMapViewport(state);
    const scale = maskW / Math.max(1, vp.mapW);

    edCtx.save();
    edCtx.translate(maskX, maskY - vp.mapY * scale);
    edCtx.scale(scale, scale);

    drawWatermark(vp.W, vp.H, vp.unitSize, vp.isPortrait, vp.mapY, vp.mapH, edCtx);

    if (isSummaryTab) {
      const wmInfo = getWatermarkRect(vp.W, vp.H, vp.unitSize, vp.isPortrait, vp.mapY, vp.mapH);
      edCtx.save();
      edCtx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
      edCtx.lineWidth = 2 / Math.max(0.1, scale);
      edCtx.setLineDash([8 / scale, 6 / scale]);
      edCtx.strokeRect(
        wmInfo.rect.x0 - 6,
        wmInfo.rect.y0 - 6,
        (wmInfo.rect.x1 - wmInfo.rect.x0) + 12,
        (wmInfo.rect.y1 - wmInfo.rect.y0) + 12
      );
      edCtx.restore();
    }

    const info = getSummaryPlacementForPhoto(state, draftPhoto);
    if (info) {
      drawSummaryCard(state, vp, info.summaryData, info.layout, info.x, info.y, isSummaryTab ? 1 : 0.72, true, edCtx);
      if (isSummaryTab) {
        edCtx.save();
        edCtx.strokeStyle = '#fb923c';
        edCtx.lineWidth = 2.6 / Math.max(0.1, scale);
        edCtx.setLineDash([8 / scale, 6 / scale]);
        edCtx.beginPath();
        edCtx.roundRect(info.x - 3, info.y - 3, info.w + 6, info.h + 6, 20);
        edCtx.stroke();
        edCtx.restore();
      }
    }

    edCtx.restore();
  }

  function getHudClockText(state, currentSimMs, states) {
    const t = state.tr();
    if (state.useClockLabels === 'multiDayClock') {
      const sumDone = states.reduce((acc, s) => acc + s.st.km, 0);
      let activeItem = states.find((s) => s.st.status === 'riding');
      if (!activeItem) {
        const allFinished = states.length > 0 && states[states.length - 1].st.status === 'finished';
        activeItem = allFinished ? states[states.length - 1] : states[0];
      }
      const trk = activeItem?.slot?.track;
      let timeTxt = formatClockHHMM(currentSimMs, true);
      if (trk && trk.hasRealTime) {
        const clampedSim = Math.max(trk.simStartMs, Math.min(trk.simEndMs, currentSimMs));
        const realMs = trk.rawStartMs + (clampedSim - trk.simStartMs);
        timeTxt = `${t.hudHour}: ${formatClockHHMM(realMs)}`;
      }
      return `${t.hudTotal}: ${sumDone.toFixed(1)} / ${state.globalMaxKm.toFixed(1)} km • ${timeTxt}`;
    }
    if (state.useClockLabels === 'multiDay') {
      const sumDone = states.reduce((acc, s) => acc + s.st.km, 0);
      return `${t.hudTotal}: ${sumDone.toFixed(1)} / ${state.globalMaxKm.toFixed(1)} km • ${formatClockHHMM(currentSimMs, true)}`;
    }
    if (state.useClockLabels === 'epoch') return `${t.hudHour}: ${formatClockHHMM(currentSimMs)}`;
    if (state.useClockLabels === 'timeOfDay') return `${t.hudHour}: ${formatMsOfDayHHMM(currentSimMs)}`;
    return `${t.hudElapsed}: ${formatClockHHMM(currentSimMs - state.globalStartMs, true)}`;
  }

  function drawPortraitTopLegend(state, W, topHudH, unitSize, currentSimMs, states) {
    const cols = states.length >= 4 ? 2 : 1;
    const headerH = Math.round(unitSize * 0.022);
    const rowH = Math.round(unitSize * 0.021);
    const colW = (W - 36) / cols;

    ctx.save();
    ctx.fillStyle = '#0d1714';
    ctx.fillRect(0, 0, W, topHudH);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, topHudH);
    ctx.lineTo(W, topHudH);
    ctx.stroke();

    ctx.fillStyle = '#94a8a0';
    ctx.font = `700 ${Math.round(unitSize * 0.0085)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(getHudClockText(state, currentSimMs, states), 18, headerH * 0.65);

    const fontSize = Math.round(unitSize * 0.0082);
    states.forEach(({ slot, st }, idx) => {
      const colIdx = idx % cols;
      const rowIdx = Math.floor(idx / cols);
      const rx = 18 + colIdx * colW;
      const ry = headerH + rowIdx * rowH + rowH * 0.55;
      const trk = slot.track;

      ctx.fillStyle = slot.color.hex;
      ctx.beginPath();
      ctx.arc(rx + 6, ry, 5, 0, Math.PI * 2);
      ctx.fill();

      const eleTxt = trk.hasEle && st.progress > 0 ? ` • ${Math.round(st.ele)}m` : '';
      const statusTag = st.status === 'finished' ? ' ✓' : '';
      const rightStr = `${st.km.toFixed(1)}/${trk.totalKm.toFixed(1)} km${eleTxt}${statusTag}`;

      ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
      const rightW = ctx.measureText(rightStr).width;
      const maxNameW = colW - rightW - 34;

      let nm = (trk.name || `Track #${idx + 1}`).trim();
      while (ctx.measureText(nm).width > maxNameW && nm.length > 3) {
        nm = nm.slice(0, -2) + '…';
      }

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.fillText(nm, rx + 18, ry);

      ctx.fillStyle = st.status === 'finished' ? '#4ade80' : '#cbd5e1';
      ctx.textAlign = 'right';
      ctx.fillText(rightStr, rx + colW - 10, ry);
    });

    ctx.restore();
  }

  function drawMultiHUD(state, W, unitSize, globalT, currentSimMs, states) {
    const t = state.tr();
    const { pad, boxW, boxH, headerH, rowH, compact } = getFloatingHudDimensions(W, unitSize, states.length);
    const bx = W - boxW - pad;
    const by = pad;

    const alpha = Math.min(1, globalT / 0.08);
    ctx.save();
    ctx.globalAlpha = alpha;

    ctx.fillStyle = 'rgba(13, 25, 21, 0.88)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 13);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#94a8a0';
    ctx.font = `700 ${Math.round(unitSize * (compact ? 0.0078 : 0.0085))}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(getHudClockText(state, currentSimMs, states), bx + 13, by + headerH * 0.62);

    const fontSize = Math.round(unitSize * (compact ? 0.0078 : 0.009));
    states.forEach(({ slot, st }, idx) => {
      const ry = by + headerH + idx * rowH + rowH * 0.5;
      const trk = slot.track;

      ctx.fillStyle = slot.color.hex;
      ctx.beginPath();
      ctx.arc(bx + 17, ry, compact ? 4 : 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
      const maxNameW = boxW * 0.43;
      let nm = (trk.name || `Track #${idx + 1}`).trim();
      while (ctx.measureText(nm).width > maxNameW && nm.length > 3) {
        nm = nm.slice(0, -2) + '…';
      }
      ctx.textAlign = 'left';
      ctx.fillText(nm, bx + 28, ry);

      ctx.textAlign = 'right';
      ctx.fillStyle = st.status === 'finished' ? '#4ade80' : '#e2e8f0';
      ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
      const eleTxt = trk.hasEle && st.progress > 0 ? ` • ${Math.round(st.ele)}m` : '';
      const statusTag = st.status === 'waiting' ? t.hudWait : (st.status === 'finished' ? ' ✓' : '');
      ctx.fillText(`${st.km.toFixed(1)}/${trk.totalKm.toFixed(1)} km${eleTxt}${statusTag}`, bx + boxW - 13, ry);
    });

    ctx.restore();
  }

  function renderFrame(elapsedMs, state) {
    lastSummaryHitRect = null;
    const vp = getMapViewport(state);
    const { W, H, unitSize, isPortrait, mapY, mapW, mapH, topHudH, elevH, showElev, showLegend } = vp;
    const active = state.getActiveSlots();
    const multiDay = state.isMultiDayActive();
    const dur = state.getDurationMs();

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#182028';
    ctx.fillRect(0, 0, W, H);

    if (!active.length) return;

    const styleKey = state.currentMapStyle;
    const isCustomPhoto = styleKey === 'custom_photo' && !!state.customPhoto?.img;

    const summaryData = getSummaryStats(state);
    const hasSummary = !!summaryData;

    let ridePhaseT;
    let rideT;
    let rideStartMs;
    let rideWindowMs;
    let summaryAlpha = 0;
    let camAdjustT = 0;
    let summaryLayout = null;
    let summaryPlace = null;

    if (hasSummary) {
      const summaryWindowMs = Math.min(3000, Math.max(800, dur * 0.45));
      const summaryStartMs = Math.max(500, dur - summaryWindowMs);
      rideStartMs = summaryStartMs * 0.06;
      rideWindowMs = summaryStartMs * 0.90;
      ridePhaseT = Math.min(1, elapsedMs / summaryStartMs);
      rideT = Math.max(0, Math.min(1, (ridePhaseT - 0.06) / 0.90));
      if (elapsedMs >= summaryStartMs) {
        summaryAlpha = easeOutCubic((elapsedMs - summaryStartMs) / 350);
      }
      camAdjustT = Math.max(0, Math.min(1, (ridePhaseT - 0.78) / 0.22));
      summaryLayout = getSummaryCardLayout(vp, summaryData);
      summaryPlace = computeSummaryPlacement(state, vp, summaryLayout, isCustomPhoto, summaryData);
    } else {
      const globalT = Math.min(1, elapsedMs / dur);
      rideStartMs = dur * 0.08;
      rideWindowMs = dur * 0.84;
      ridePhaseT = globalT;
      rideT = Math.max(0, Math.min(1, (globalT - 0.08) / 0.84));
    }

    const currentSimMs = state.globalStartMs + rideT * state.globalSpanMs;
    const pulsePhase = state.isPaused ? 0 : (elapsedMs % 1400) / 1400;

    const cam = getCameraAtTime(ridePhaseT, summaryPlace?.camOffset || null, camAdjustT, isCustomPhoto, state, vp);
    lastCam = cam;
    setActiveRequestedStyle(styleKey);
    const provider = !isCustomPhoto ? state.providers[styleKey] : null;
    const pxScale = Math.pow(2, cam.z) * 256;

    const worldToScreen = (wx, wy) => ({
      x: mapW / 2 + (wx - cam.wx) * pxScale,
      y: mapY + mapH / 2 + (wy - cam.wy) * pxScale
    });

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, mapY, mapW, mapH);
    ctx.clip();

    if (isCustomPhoto) {
      const p = state.customPhoto;
      const pKey = `photo|${p.id}|${mapW}|${mapH}|${p.fitMode}|${p.zoom.toFixed(3)}|${p.panX.toFixed(4)}|${p.panY.toFixed(4)}|${p.rotation}|${p.dim.toFixed(2)}`;
      if (mapCacheKey !== pKey) {
        if (mapCacheCanvas.width !== mapW || mapCacheCanvas.height !== mapH) {
          mapCacheCanvas.width = mapW;
          mapCacheCanvas.height = mapH;
        }
        mapCacheCtx.clearRect(0, 0, mapW, mapH);
        drawCustomPhotoBackground(mapCacheCtx, p, 0, 0, mapW, mapH);
        mapCacheKey = pKey;
      }
      ctx.drawImage(mapCacheCanvas, 0, mapY);
    } else if (provider?.isVector) {
      const m = ensureVectorMap(state);
      if (m) {
        const [lon, lat] = worldToLonLat(cam.wx, cam.wy);
        m.jumpTo({ center: [lon, lat], zoom: Math.max(1, cam.z - 1), animate: false });
        try {
          ctx.drawImage(m.getCanvas(), 0, mapY, mapW, mapH);
        } catch {}
      }
    } else if (provider) {
      const key = `${styleKey}|${mapW}|${mapH}|${cam.wx.toFixed(7)}|${cam.wy.toFixed(7)}|${cam.z.toFixed(5)}|${loadedTilesVersion}`;
      if (mapCacheKey !== key) {
        if (mapCacheCanvas.width !== mapW || mapCacheCanvas.height !== mapH) {
          mapCacheCanvas.width = mapW;
          mapCacheCanvas.height = mapH;
        }
        const tileZ = Math.max(2, Math.min(provider.maxZ, Math.round(cam.z)));
        const nTiles = 1 << tileZ;
        const tileScreenSize = Math.pow(2, cam.z - tileZ) * 256;
        const tiles = getVisibleTilesForCamera(state, cam, mapW, mapH);

        mapCacheCtx.clearRect(0, 0, mapW, mapH);
        for (const t of tiles) {
          const entry = requestTile(state, t.styleKey, t.tileZ, t.tx, t.ty, false);
          const sx = mapW / 2 + (t.tx / nTiles - cam.wx) * pxScale;
          const sy = mapH / 2 + (t.ty / nTiles - cam.wy) * pxScale;

          const drawOverlayForTile = () => {
            if (!provider.overlayUrl) return;
            const ov = requestTile(state, t.styleKey, t.tileZ, t.tx, t.ty, true);
            if (ov && ov.status === 'ok' && ov.img) {
              mapCacheCtx.save();
              mapCacheCtx.globalCompositeOperation = 'multiply';
              mapCacheCtx.globalAlpha = 0.72;
              mapCacheCtx.drawImage(ov.img, sx, sy, tileScreenSize + 0.7, tileScreenSize + 0.7);
              mapCacheCtx.restore();
              return;
            }
            if (ov && ov.status === 'error') {
              triggerParentTileFetch(state, t.styleKey, t.tileZ, t.tx, t.ty, true);
            }
            const ovParent = findLoadedParentTile(t.styleKey, t.tileZ, t.tx, t.ty, true);
            if (ovParent) {
              mapCacheCtx.save();
              mapCacheCtx.globalCompositeOperation = 'multiply';
              mapCacheCtx.globalAlpha = 0.72;
              mapCacheCtx.drawImage(
                ovParent.entry.img,
                ovParent.srcX, ovParent.srcY, ovParent.subSizeW, ovParent.subSizeH,
                sx, sy, tileScreenSize + 0.7, tileScreenSize + 0.7
              );
              mapCacheCtx.restore();
            }
          };

          if (entry && entry.status === 'ok' && entry.img) {
            mapCacheCtx.drawImage(entry.img, sx, sy, tileScreenSize + 0.7, tileScreenSize + 0.7);
            drawOverlayForTile();
          } else {
            if (entry && entry.status === 'error') {
              triggerParentTileFetch(state, t.styleKey, t.tileZ, t.tx, t.ty, false);
            }
            const parent = findLoadedParentTile(t.styleKey, t.tileZ, t.tx, t.ty, false);
            if (parent) {
              mapCacheCtx.drawImage(
                parent.entry.img,
                parent.srcX, parent.srcY, parent.subSizeW, parent.subSizeH,
                sx, sy, tileScreenSize + 0.7, tileScreenSize + 0.7
              );
              drawOverlayForTile();
            } else {
              mapCacheCtx.fillStyle = '#182622';
              mapCacheCtx.fillRect(sx, sy, tileScreenSize + 0.5, tileScreenSize + 0.5);
              mapCacheCtx.strokeStyle = 'rgba(255,255,255,0.04)';
              mapCacheCtx.strokeRect(sx, sy, tileScreenSize, tileScreenSize);
            }
          }
        }
        mapCacheKey = key;
      }
      ctx.drawImage(mapCacheCanvas, 0, mapY);
    }

    const states = active.map((slot) => ({
      slot,
      st: getTrackStateAtSimTime(slot.track, currentSimMs, state.ui.useGpxPace)
    }));

    let activeDayIdx = states.findIndex((s) => s.st.status === 'riding');
    if (multiDay && activeDayIdx === -1) {
      activeDayIdx = states[states.length - 1].st.status === 'finished' ? states.length - 1 : 0;
    }

    const hideWaitingTracks = !multiDay && active.length >= 2 &&
      (state.useClockLabels === 'epoch' || state.useClockLabels === 'timeOfDay');
    const startAlphaByIdx = new Array(states.length).fill(1);

    const photoCoordPills = [];
    const pinObstacles = [];
    const pinRad = unitSize * 0.0085 + 2;
    const coordFadeMs = 420;
    const startFadeDur = Math.min(450, Math.max(150, dur * 0.12));

    states.forEach(({ slot, st }, idx) => {
      const trk = slot.track;
      const col = slot.color;

      if (st.progress > 0) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        const p0 = worldToScreen(trk.pts[0].wx, trk.pts[0].wy);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < st.idx; i++) {
          const sp = worldToScreen(trk.pts[i].wx, trk.pts[i].wy);
          ctx.lineTo(sp.x, sp.y);
        }
        const curSp = worldToScreen(st.wx, st.wy);
        ctx.lineTo(curSp.x, curSp.y);

        ctx.globalAlpha = 0.28;
        ctx.strokeStyle = col.hex;
        ctx.lineWidth = unitSize * 0.0072;
        ctx.stroke();

        ctx.globalAlpha = 1;
        ctx.lineWidth = unitSize * 0.0036;
        ctx.stroke();

        ctx.strokeStyle = col.core;
        ctx.lineWidth = unitSize * 0.0012;
        ctx.stroke();
        ctx.restore();
      }

      if (st.progress > 0) {
        const startFrac = state.globalSpanMs > 0
          ? Math.max(0, Math.min(1, (trk.simStartMs - state.globalStartMs) / state.globalSpanMs))
          : 0;
        const trackStartElapsedMs = rideStartMs + startFrac * rideWindowMs;
        const msSinceStart = Math.max(0, elapsedMs - trackStartElapsedMs);
        const startAlpha = st.status === 'finished' ? 1 : easeOutCubic(msSinceStart / startFadeDur);
        startAlphaByIdx[idx] = startAlpha;

        const startSp = worldToScreen(trk.pts[0].wx, trk.pts[0].wy);
        const startLabel = (!multiDay || idx === 0) ? 'S' : null;
        drawPin(startSp.x, startSp.y, unitSize, col.hex, startLabel, startAlpha);
        pinObstacles.push({
          x0: startSp.x - pinRad,
          x1: startSp.x + pinRad,
          y0: startSp.y - pinRad,
          y1: startSp.y + pinRad
        });
        if (isCustomPhoto && startLabel === 'S') {
          const p0 = trk.pts[0];
          photoCoordPills.push({
            x: startSp.x,
            y: startSp.y,
            colorHex: col.hex,
            lines: formatDMSLines(p0.lat, p0.lon),
            isStart: true,
            fadeAlpha: startAlpha
          });
        }
      } else if (hideWaitingTracks) {
        startAlphaByIdx[idx] = 0;
      }

      if (!trk.isLoop && st.status === 'finished') {
        const lastPt = trk.pts[trk.pts.length - 1];
        const endSp = worldToScreen(lastPt.wx, lastPt.wy);
        const endLabel = (!multiDay || idx === states.length - 1) ? 'M' : null;
        drawPin(endSp.x, endSp.y, unitSize, col.hex, endLabel, 1);
        pinObstacles.push({
          x0: endSp.x - pinRad,
          x1: endSp.x + pinRad,
          y0: endSp.y - pinRad,
          y1: endSp.y + pinRad
        });
        if (isCustomPhoto && endLabel === 'M') {
          const finishFrac = state.globalSpanMs > 0
            ? Math.max(0, Math.min(1, (trk.simEndMs - state.globalStartMs) / state.globalSpanMs))
            : 1;
          const finishElapsedMs = rideStartMs + finishFrac * rideWindowMs;
          const msSinceFinish = Math.max(0, elapsedMs - finishElapsedMs);
          photoCoordPills.push({
            x: endSp.x,
            y: endSp.y,
            colorHex: col.hex,
            lines: formatDMSLines(lastPt.lat, lastPt.lon),
            isStart: false,
            fadeAlpha: easeOutCubic(msSinceFinish / coordFadeMs)
          });
        }
      }
    });

    const showPois = state.ui.showPoi;
    const showPoiLabels = state.ui.showPoiLabels;
    const poiScale = state.ui.poiScale;
    const editingPoiId = state.editingPoiId ?? null;
    if (showPois && state.pois.length > 0) {
      const editPhase = editingPoiId !== null ? (performance.now() % 1000) / 1000 : 0;
      const orderedPois = editingPoiId !== null
        ? [...state.pois.filter((p) => p.id !== editingPoiId), ...state.pois.filter((p) => p.id === editingPoiId)]
        : state.pois;

      for (const poi of orderedPois) {
        const isEditing = poi.id === editingPoiId;
        const psp = worldToScreen(poi.wx, poi.wy);
        const usedScale = drawPoiMarker(psp.x, psp.y, unitSize, poi, poiScale, isEditing, editPhase);
        if (showPoiLabels) {
          const baseOff = (poi.icon === 'pin' || poi.icon === 'flag') ? unitSize * 0.022 : unitSize * 0.013;
          drawFloatingPill(psp.x, psp.y, baseOff * usedScale, unitSize, mapY, mapW, mapH, poi.color.hex, poi.name, true);
        }
      }
    }

    if (photoCoordPills.length > 0) {
      const screenTracks = active.map((s) => s.track.pts.map((pt) => worldToScreen(pt.wx, pt.wy)));
      const uiObs = [];
      const wmInfo = getWatermarkRect(W, H, unitSize, isPortrait, mapY, mapH);
      uiObs.push(wmInfo.rect);

      if (showLegend && !isPortrait) {
        const hud = getFloatingHudDimensions(W, unitSize, active.length);
        uiObs.push({
          x0: W - hud.boxW - hud.pad,
          x1: W - hud.pad,
          y0: hud.pad,
          y1: hud.pad + hud.boxH
        });
      }
      if (hasSummary && summaryAlpha > 0 && summaryPlace && summaryLayout) {
        uiObs.push({
          x0: summaryPlace.x,
          x1: summaryPlace.x + summaryLayout.cardW,
          y0: summaryPlace.y,
          y1: summaryPlace.y + summaryLayout.cardH
        });
      }
      if (showPois && state.pois.length > 0) {
        for (const poi of state.pois) {
          const psp = worldToScreen(poi.wx, poi.wy);
          uiObs.push({ x0: psp.x - 10, x1: psp.x + 10, y0: psp.y - 16, y1: psp.y + 10 });
        }
      }

      const placedCoordRects = [];
      for (const cp of photoCoordPills) {
        drawTwoLineCoordPill(cp, unitSize, vp, screenTracks, pinObstacles, uiObs, placedCoordRects);
      }
    }

    states.forEach(({ slot, st }, idx) => {
      if (multiDay && idx !== activeDayIdx) return;
      if (hideWaitingTracks && st.status === 'waiting') return;
      if (st.status === 'finished' && !slot.track.isLoop) return;
      const dotSp = worldToScreen(st.wx, st.wy);
      const fadeAlpha = hideWaitingTracks ? startAlphaByIdx[idx] : 1;
      const alpha = getDotAlpha(st.progress, st.status) * fadeAlpha;
      drawMovingDot(dotSp.x, dotSp.y, unitSize, slot.color, alpha, pulsePhase);
    });
    states.forEach(({ slot, st }, idx) => {
      if (multiDay && idx !== activeDayIdx) return;
      if (hideWaitingTracks && st.status === 'waiting') return;
      if (st.status === 'finished') return;
      const dotSp = worldToScreen(st.wx, st.wy);
      const fadeAlpha = hideWaitingTracks ? startAlphaByIdx[idx] : 1;
      drawFloatingPill(dotSp.x, dotSp.y, unitSize * 0.014, unitSize, mapY, mapW, mapH, slot.color.hex, slot.track.name, false, false, fadeAlpha);
    });

    if (!isCustomPhoto && provider) {
      ctx.save();
      ctx.font = `600 ${Math.round(unitSize * 0.0075)}px Inter, system-ui, sans-serif`;
      const attrW = ctx.measureText(provider.attr).width + 14;
      ctx.fillStyle = provider.darkAttr ? 'rgba(15,23,34,0.78)' : 'rgba(255,255,255,0.78)';
      ctx.fillRect(mapW - attrW, mapY + mapH - 20, attrW, 20);
      ctx.fillStyle = provider.darkAttr ? '#cbd5e1' : '#111827';
      ctx.fillText(provider.attr, mapW - attrW + 7, mapY + mapH - 6);
      ctx.restore();
    }

    ctx.restore();

    if (showElev && elevH > 0) {
      const py0 = mapY + mapH;
      ctx.save();
      ctx.fillStyle = '#0d1714';
      ctx.fillRect(0, py0, W, elevH);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, py0);
      ctx.lineTo(W, py0);
      ctx.stroke();

      const axisFontSize = isPortrait
        ? Math.max(22, Math.round(W * 0.022))
        : Math.max(15, Math.round(H * 0.0175));

      const step = Math.max(10, Math.ceil((state.globalMaxEle - state.globalMinEle) / 4 / 25) * 25);
      const yMinTick = Math.max(0, Math.floor(state.globalMinEle / step) * step);
      const yMaxTick = Math.max(yMinTick + step, Math.ceil(state.globalMaxEle / step) * step);

      ctx.font = `700 ${axisFontSize}px Inter, system-ui, sans-serif`;
      let maxTickW = 0;
      for (let v = yMinTick; v <= yMaxTick; v += step) {
        const w = ctx.measureText(`${v}m`).width;
        if (w > maxTickW) maxTickW = w;
      }

      const padL = Math.max(W * 0.055, Math.ceil(maxTickW + 18));
      const padR = Math.max(W * 0.03, 34);
      const padT = Math.max(isPortrait ? 86 : 52, Math.round(elevH * 0.26));
      const padB = Math.max(elevH * 0.16, axisFontSize + 16);
      const plotW = W - padL - padR;
      const plotH = Math.max(40, elevH - padT - padB);
      const plotY0 = py0 + padT;
      const plotY1 = py0 + padT + plotH;

      const eleToY = (e) => plotY1 - ((e - yMinTick) / (yMaxTick - yMinTick)) * plotH;
      const kmToX = (km) => padL + (km / state.globalMaxKm) * plotW;

      ctx.font = `700 ${axisFontSize}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let v = yMinTick; v <= yMaxTick; v += step) {
        const gy = eleToY(v);
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.beginPath();
        ctx.moveTo(padL, gy);
        ctx.lineTo(W - padR, gy);
        ctx.stroke();
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(`${v}m`, padL - 10, gy);
      }

      const hMaxList = [];
      if (state.ui.showHMax) {
        if (multiDay) {
          let bestState = null;
          for (const item of states) {
            const trk = item.slot.track;
            if (!trk.hasEle || !trk.hMax) continue;
            if (!bestState || trk.hMax.rawEle > bestState.slot.track.hMax.rawEle) {
              bestState = item;
            }
          }
          if (bestState && bestState.st.progress > 0 && bestState.st.km >= bestState.slot.track.hMax.km) {
            const trk = bestState.slot.track;
            hMaxList.push(getHMaxMetrics(kmToX(trk.cumStartKm + trk.hMax.km), eleToY(trk.hMax.smoothEle), trk.hMax.rawEle, unitSize, py0, W, padR, isPortrait, H));
          }
        } else {
          for (const { slot, st } of states) {
            const trk = slot.track;
            if (!trk.hasEle || !trk.hMax || st.progress <= 0) continue;
            if (st.km >= trk.hMax.km) {
              hMaxList.push(getHMaxMetrics(kmToX(trk.hMax.km), eleToY(trk.hMax.smoothEle), trk.hMax.rawEle, unitSize, py0, W, padR, isPortrait, H));
            }
          }
        }
      }

      if (multiDay) {
        const finishedBadges = [];
        const pillGap = 4;
        const kmFontSize = isPortrait
          ? Math.max(20, Math.round(W * 0.0195))
          : Math.max(13, Math.round(H * 0.0145));
        const padX = Math.max(7, Math.round(kmFontSize * 0.42));
        const pillH = Math.round(kmFontSize * 1.55);
        const laneStepY = pillH + 5;

        states.forEach(({ slot, st }, idx) => {
          const trk = slot.track;
          if (!trk.hasEle || st.progress <= 0) return;
          const offsetKm = trk.cumStartKm;
          const col = slot.color;
          const curX = kmToX(offsetKm + st.km);
          const curY = eleToY(st.ele);

          const grad = ctx.createLinearGradient(0, plotY0, 0, plotY1);
          grad.addColorStop(0, `${col.hex}42`);
          grad.addColorStop(1, `${col.hex}08`);

          ctx.beginPath();
          ctx.moveTo(kmToX(offsetKm), plotY1);
          for (let i = 0; i < st.idx; i++) {
            ctx.lineTo(kmToX(offsetKm + trk.pts[i].km), eleToY(trk.pts[i].smoothEle));
          }
          ctx.lineTo(curX, curY);
          ctx.lineTo(curX, plotY1);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();

          ctx.beginPath();
          ctx.moveTo(kmToX(offsetKm), eleToY(trk.pts[0].smoothEle));
          for (let i = 1; i < st.idx; i++) {
            ctx.lineTo(kmToX(offsetKm + trk.pts[i].km), eleToY(trk.pts[i].smoothEle));
          }
          ctx.lineTo(curX, curY);
          ctx.strokeStyle = col.hex;
          ctx.lineWidth = 2.8;
          ctx.stroke();

          if (st.status === 'finished') {
            const endKm = offsetKm + trk.totalKm;
            const sepX = kmToX(endKm);
            const kmLabel = `${endKm >= 100 ? Math.round(endKm) : endKm.toFixed(1)} km`;

            ctx.font = `700 ${kmFontSize}px Inter, system-ui, sans-serif`;
            const pillW = ctx.measureText(kmLabel).width + padX * 2;
            const lx = Math.max(padL, Math.min(W - padR - pillW, sepX - pillW / 2));

            let chosenLy = py0 + 4;
            for (let lane = 0; lane < 5; lane++) {
              const candLy = py0 + 4 + lane * laneStepY;
              const candRect = { x0: lx, x1: lx + pillW, y0: candLy, y1: candLy + pillH };
              const hitsBadge = finishedBadges.some((b) => rectsOverlap(candRect, b.rect, pillGap));
              const hitsHMax = hMaxList.some((hm) => rectsOverlap(candRect, hm.box, 3));
              if (!hitsBadge && !hitsHMax) {
                chosenLy = candLy;
                break;
              }
              if (lane === 4) {
                chosenLy = py0 + 4;
              }
            }

            finishedBadges.push({
              sepX,
              lx,
              ly: chosenLy,
              pillW,
              pillH,
              kmLabel,
              colorHex: col.hex,
              rect: { x0: lx, x1: lx + pillW, y0: chosenLy, y1: chosenLy + pillH }
            });
          }

          if (idx === activeDayIdx) {
            ctx.fillStyle = col.hex;
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(curX, curY, 5.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        });

        for (const b of finishedBadges) {
          ctx.save();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(b.sepX, b.ly + b.pillH);
          ctx.lineTo(b.sepX, plotY1);
          ctx.stroke();
          ctx.restore();
        }

        for (const b of finishedBadges) {
          ctx.save();
          ctx.font = `700 ${kmFontSize}px Inter, system-ui, sans-serif`;
          ctx.globalAlpha = 0.85;
          ctx.fillStyle = '#0b1311';
          ctx.beginPath();
          ctx.roundRect(b.lx, b.ly, b.pillW, b.pillH, 7);
          ctx.fill();

          ctx.globalAlpha = 1.0;
          ctx.strokeStyle = b.colorHex;
          ctx.lineWidth = 2.0;
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(b.kmLabel, b.lx + b.pillW / 2, b.ly + b.pillH / 2 + 0.5);
          ctx.restore();
        }
      } else {
        for (const { slot, st } of states) {
          const trk = slot.track;
          if (!trk.hasEle || st.progress <= 0) continue;
          const col = slot.color;
          const curX = kmToX(st.km);
          const curY = eleToY(st.ele);

          const grad = ctx.createLinearGradient(0, plotY0, 0, plotY1);
          grad.addColorStop(0, `${col.hex}42`);
          grad.addColorStop(1, `${col.hex}08`);

          ctx.beginPath();
          ctx.moveTo(kmToX(0), plotY1);
          for (let i = 0; i < st.idx; i++) {
            ctx.lineTo(kmToX(trk.pts[i].km), eleToY(trk.pts[i].smoothEle));
          }
          ctx.lineTo(curX, curY);
          ctx.lineTo(curX, plotY1);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();

          ctx.beginPath();
          ctx.moveTo(kmToX(0), eleToY(trk.pts[0].smoothEle));
          for (let i = 1; i < st.idx; i++) {
            ctx.lineTo(kmToX(trk.pts[i].km), eleToY(trk.pts[i].smoothEle));
          }
          ctx.lineTo(curX, curY);
          ctx.strokeStyle = col.hex;
          ctx.lineWidth = 2.6;
          ctx.stroke();

          ctx.fillStyle = col.hex;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(curX, curY, 4.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      for (const m of hMaxList) {
        drawHMaxFlagFromMetrics(m);
      }

      if (showPois && state.ui.showPoiOnElev && state.pois.length > 0) {
        const elevDotR = 4.5 * Math.min(1.6, Math.max(0.7, poiScale));
        const poiChartFontSize = isPortrait
          ? Math.max(18, Math.round(W * 0.017))
          : Math.max(12, Math.round(H * 0.0135));
        for (const poi of state.pois) {
          for (const m of poi.trackMatches) {
            const found = states.find((s) => s.slot === m.slot);
            if (!found || found.st.km < m.km) continue;
            const offsetKm = multiDay ? m.slot.track.cumStartKm : 0;
            const px = kmToX(offsetKm + m.km);
            const py = eleToY(m.ele);

            ctx.save();
            if (showPoiLabels) {
              ctx.strokeStyle = `${poi.color.hex}88`;
              ctx.lineWidth = 1.4;
              ctx.setLineDash([3, 3]);
              ctx.beginPath();
              ctx.moveTo(px, plotY0);
              ctx.lineTo(px, py);
              ctx.stroke();
              ctx.setLineDash([]);
            }

            ctx.fillStyle = poi.color.hex;
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(px, py, elevDotR, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            if (showPoiLabels) {
              const lbl = (poi.name || '').trim().slice(0, 14);
              if (lbl) {
                ctx.font = `700 ${poiChartFontSize}px Inter, system-ui, sans-serif`;
                ctx.fillStyle = '#e2e8f0';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'bottom';
                ctx.fillText(lbl, px, plotY0 - 3);
              }
            }
            ctx.restore();
          }
        }
      }

      ctx.font = `700 ${axisFontSize}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = '#cbd5e1';
      ctx.textBaseline = 'top';
      for (let k = 0; k <= 4; k++) {
        const frac = k / 4;
        const kmVal = frac * state.globalMaxKm;
        const tickX = kmToX(kmVal);
        ctx.textAlign = k === 0 ? 'left' : (k === 4 ? 'right' : 'center');
        ctx.fillText(`${kmVal.toFixed(state.globalMaxKm >= 20 ? 0 : 1)} km`, tickX, plotY1 + 8);
      }

      ctx.restore();
    }

    drawWatermark(W, H, unitSize, isPortrait, mapY, mapH);

    if (showLegend) {
      if (isPortrait) {
        drawPortraitTopLegend(state, W, topHudH, unitSize, currentSimMs, states);
      } else {
        drawMultiHUD(state, W, unitSize, ridePhaseT, currentSimMs, states);
      }
    }

    if (hasSummary && summaryAlpha > 0 && summaryPlace) {
      drawSummaryCard(state, vp, summaryData, summaryLayout, summaryPlace.x, summaryPlace.y, summaryAlpha, isCustomPhoto);
      if (isCustomPhoto) {
        lastSummaryHitRect = {
          x: summaryPlace.x,
          y: summaryPlace.y,
          w: summaryLayout.cardW,
          h: summaryLayout.cardH
        };
      }
    }
  }

  window.GPXRenderer = {
    canvas,
    ctx,
    getLastCam: () => lastCam,
    getOverviewCam: () => overviewCam,
    getEffectivePhotoCamera,
    invalidateMapCache,
    getMapViewport,
    syncVectorMapVisibility,
    computeOverviewCamera,
    preloadTiles,
    renderFrame,
    clampCustomPhotoPan,
    drawCustomPhotoBackground,
    hasSummaryContent: (state) => !!getSummaryStats(state),
    getSummaryPlacementForPhoto,
    clampSummaryPixelPos,
    getSummaryHitRect: () => lastSummaryHitRect,
    drawPhotoEditorSummaryPreview
  };
})();
