```js
(function () {
  function lonToWorldX(lon) {
    return (lon + 180) / 360;
  }

  function latToWorldY(lat) {
    const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
    const rad = clamped * Math.PI / 180;
    return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
  }

  function worldToLonLat(wx, wy) {
    const lon = wx * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * wy))) * 180) / Math.PI;
    return [lon, lat];
  }

  function parseCoordsText(str) {
    const nums = (str || '').trim().match(/-?\d+(?:[.,]\d+)?/g);
    if (!nums || nums.length < 2) return null;
    const lat = parseFloat(nums[0].replace(',', '.'));
    const lon = parseFloat(nums[1].replace(',', '.'));
    if (isNaN(lat) || isNaN(lon) || lat < -85 || lat > 85 || lon < -180 || lon > 180) return null;
    return { lat, lon };
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function formatClockHHMM(ms, isDuration = false) {
    if (isDuration) {
      const totalMin = Math.round(ms / 60000);
      const h = Math.floor(totalMin / 60);
      const m = totalMin % 60;
      return `${h}:${String(m).padStart(2, '0')}`;
    }
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatMsOfDayHHMM(msOfDay) {
    const totalMin = Math.floor((msOfDay % 86400000) / 60000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function computeTrackHMax(pts, hasEle) {
    if (!hasEle || !pts.length) return null;
    let bestPt = pts[0];
    let bestRaw = pts[0].ele ?? -Infinity;
    for (const p of pts) {
      const val = p.ele ?? -Infinity;
      if (val > bestRaw) {
        bestRaw = val;
        bestPt = p;
      }
    }
    return {
      km: bestPt.km,
      rawEle: bestRaw,
      smoothEle: bestPt.smoothEle ?? bestRaw
    };
  }

  function parseSingleGPX(xmlText, fileName) {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error(`Invalid GPX: ${fileName}`);

    const metaName = doc.querySelector('metadata > name')?.textContent?.trim();
    const firstTrkName = doc.querySelector('trk > name, rte > name')?.textContent?.trim();
    const trackName = metaName || firstTrkName || fileName.replace(/\.gpx$/i, '');

    let rawPts = [];
    let ptNodes = [...doc.querySelectorAll('trkpt')];
    if (ptNodes.length < 2) ptNodes = [...doc.querySelectorAll('rtept')];

    for (const pt of ptNodes) {
      const lat = parseFloat(pt.getAttribute('lat'));
      const lon = parseFloat(pt.getAttribute('lon'));
      if (isNaN(lat) || isNaN(lon)) continue;
      const eleText = pt.querySelector('ele')?.textContent;
      const ele = eleText !== undefined ? parseFloat(eleText) : null;
      const timeText = pt.querySelector('time')?.textContent?.trim();
      const tMs = timeText ? Date.parse(timeText) : NaN;
      rawPts.push({
        lat,
        lon,
        ele: (ele !== null && !isNaN(ele)) ? ele : null,
        tMs: !isNaN(tMs) ? tMs : null
      });
    }

    if (rawPts.length < 2) throw new Error(`No track points in file: ${fileName}`);

    const importedWpts = [];
    doc.querySelectorAll('wpt').forEach((wpt) => {
      const lat = parseFloat(wpt.getAttribute('lat'));
      const lon = parseFloat(wpt.getAttribute('lon'));
      const wName = wpt.querySelector('name')?.textContent?.trim() || 'POI';
      if (!isNaN(lat) && !isNaN(lon)) importedWpts.push({ name: wName, lat, lon });
    });

    let rawMaxIdx = -1;
    let rawMaxVal = -Infinity;
    for (let i = 0; i < rawPts.length; i++) {
      if (rawPts[i].ele !== null && rawPts[i].ele > rawMaxVal) {
        rawMaxVal = rawPts[i].ele;
        rawMaxIdx = i;
      }
    }

    if (rawPts.length > 2500) {
      const step = Math.ceil(rawPts.length / 2500);
      const sampled = [];
      for (let i = 0; i < rawPts.length - 1; i += step) {
        sampled.push(rawPts[i]);
        if (rawMaxIdx > i && rawMaxIdx < i + step && rawMaxIdx < rawPts.length - 1) {
          sampled.push(rawPts[rawMaxIdx]);
        }
      }
      sampled.push(rawPts[rawPts.length - 1]);
      rawPts = sampled;
    }

    const hasEle = rawPts.some((p) => p.ele !== null);
    let cumKm = 0;
    const pts = rawPts.map((p, i) => {
      if (i > 0) cumKm += haversineKm(rawPts[i - 1].lat, rawPts[i - 1].lon, p.lat, p.lon);
      return {
        lat: p.lat,
        lon: p.lon,
        wx: lonToWorldX(p.lon),
        wy: latToWorldY(p.lat),
        ele: p.ele,
        smoothEle: p.ele,
        tMs: p.tMs,
        relMs: 0,
        km: cumKm
      };
    });

    const totalKm = Math.max(0.01, cumKm);

    let gain = 0, minE = 0, maxE = 100;
    if (hasEle) {
      let lastE = pts.find((p) => p.ele !== null)?.ele ?? 0;
      for (const p of pts) {
        if (p.ele === null) p.ele = lastE;
        else lastE = p.ele;
      }
      for (let i = 0; i < pts.length; i++) {
        let sum = 0, cnt = 0;
        for (let k = -2; k <= 2; k++) {
          const idx = Math.max(0, Math.min(pts.length - 1, i + k));
          sum += pts[idx].ele;
          cnt++;
        }
        pts[i].smoothEle = sum / cnt;
      }
      minE = Infinity;
      maxE = -Infinity;
      let refE = pts[0].smoothEle;
      for (const p of pts) {
        if (p.smoothEle < minE) minE = p.smoothEle;
        if (p.smoothEle > maxE) maxE = p.smoothEle;
        const diff = p.smoothEle - refE;
        if (diff >= 2.5) { gain += diff; refE = p.smoothEle; }
        else if (diff <= -2.5) { refE = p.smoothEle; }
      }
    }

    const hMax = computeTrackHMax(pts, hasEle);

    const timedIndices = [];
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].tMs !== null) timedIndices.push(i);
    }

    let hasRealTime = timedIndices.length >= 2;
    let rawStartMs = 0;
    let rawEndMs = 0;

    if (hasRealTime) {
      const firstTIdx = timedIndices[0];
      const lastTIdx = timedIndices[timedIndices.length - 1];
      const totalTimedDur = Math.max(1000, pts[lastTIdx].tMs - pts[firstTIdx].tMs);
      const totalTimedKm = Math.max(0.001, pts[lastTIdx].km - pts[firstTIdx].km);
      const avgMsPerKm = totalTimedDur / totalTimedKm;

      for (let i = 0; i < firstTIdx; i++) {
        pts[i].tMs = pts[firstTIdx].tMs - (pts[firstTIdx].km - pts[i].km) * avgMsPerKm;
      }
      for (let i = lastTIdx + 1; i < pts.length; i++) {
        pts[i].tMs = pts[lastTIdx].tMs + (pts[i].km - pts[lastTIdx].km) * avgMsPerKm;
      }
      for (let ti = 0; ti < timedIndices.length - 1; ti++) {
        const a = timedIndices[ti], b = timedIndices[ti + 1];
        if (b - a > 1) {
          const dk = Math.max(1e-6, pts[b].km - pts[a].km);
          const dt = pts[b].tMs - pts[a].tMs;
          for (let k = a + 1; k < b; k++) {
            pts[k].tMs = pts[a].tMs + ((pts[k].km - pts[a].km) / dk) * dt;
          }
        }
      }
      rawStartMs = pts[0].tMs;
      rawEndMs = pts[pts.length - 1].tMs;
      if (rawEndMs <= rawStartMs) hasRealTime = false;
    }

    if (!hasRealTime) {
      const estDurMs = Math.max(60000, (totalKm / 20) * 3600 * 1000);
      rawStartMs = 0;
      rawEndMs = estDurMs;
      for (const p of pts) {
        p.tMs = (p.km / totalKm) * estDurMs;
      }
    }

    const durationMs = Math.max(1000, rawEndMs - rawStartMs);
    for (let i = 0; i < pts.length; i++) {
      pts[i].relMs = Math.max(0, pts[i].tMs - rawStartMs);
      if (i > 0 && pts[i].relMs < pts[i - 1].relMs) pts[i].relMs = pts[i - 1].relMs;
    }

    const gapKm = haversineKm(pts[0].lat, pts[0].lon, pts[pts.length - 1].lat, pts[pts.length - 1].lon);
    const isLoop = gapKm < Math.max(0.4, totalKm * 0.025);

    return {
      name: trackName,
      pts,
      importedWpts,
      totalKm,
      gain,
      hasEle,
      minEle: minE,
      maxEle: maxE,
      hMax,
      hasRealTime,
      rawStartMs,
      rawEndMs,
      durationMs,
      simStartMs: 0,
      simEndMs: durationMs,
      cumStartKm: 0,
      isLoop
    };
  }

  window.GPXParser = {
    lonToWorldX,
    latToWorldY,
    worldToLonLat,
    parseCoordsText,
    haversineKm,
    formatClockHHMM,
    formatMsOfDayHHMM,
    computeTrackHMax,
    parseSingleGPX
  };
})();
```
