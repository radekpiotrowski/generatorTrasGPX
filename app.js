(function () {
  const {
    lonToWorldX,
    latToWorldY,
    worldToLonLat,
    parseCoordsText,
    haversineKm,
    formatClockHHMM,
    computeTrackHMax,
    parseSingleGPX
  } = window.GPXParser;

  const Renderer = window.GPXRenderer;
  const { canvas, ctx } = Renderer;
  const I18N = window.GPX_I18N;

  const PREFS_STORAGE_KEY = 'gpx_alive_prefs_v1';

  const fileInput = document.getElementById('fileInput');
  const slotFileInput = document.getElementById('slotFileInput');
  const photoFileInput = document.getElementById('photoFileInput');
  const dropZone = document.getElementById('dropZone');
  const dropOverlay = document.getElementById('dropOverlay');
  const sampleBtnOverlay = document.getElementById('sampleBtnOverlay');
  const mapBar = document.getElementById('mapBar');
  const slotsGrid = document.getElementById('slotsGrid');
  const poisGrid = document.getElementById('poisGrid');
  const mapPills = document.getElementById('mapPills');

  const photoToolbar = document.getElementById('photoToolbar');
  const photoChangeBtn = document.getElementById('photoChangeBtn');
  const photoCropBtn = document.getElementById('photoCropBtn');
  const photoRemoveBtn = document.getElementById('photoRemoveBtn');
  const inPhotoDim = document.getElementById('inPhotoDim');
  const photoDimVal = document.getElementById('photoDimVal');

  const photoEditorBackdrop = document.getElementById('photoEditorBackdrop');
  const photoModalCloseBtn = document.getElementById('photoModalCloseBtn');
  const photoEditorCanvas = document.getElementById('photoEditorCanvas');
  const photoModalHint = document.getElementById('photoModalHint');
  const photoTabButtons = [...document.querySelectorAll('.photo-tab-btn')];
  const photoTabPanelImage = document.getElementById('photoTabPanelImage');
  const photoTabPanelTrack = document.getElementById('photoTabPanelTrack');
  const photoTabPanelSummary = document.getElementById('photoTabPanelSummary');
  const photoModeButtons = [...document.querySelectorAll('.photo-mode-btn')];
  const inPhotoModalZoom = document.getElementById('inPhotoModalZoom');
  const photoModalZoomVal = document.getElementById('photoModalZoomVal');
  const inPhotoModalDim = document.getElementById('inPhotoModalDim');
  const photoModalDimVal = document.getElementById('photoModalDimVal');
  const photoRotateBtn = document.getElementById('photoRotateBtn');
  const photoResetCropBtn = document.getElementById('photoResetCropBtn');
  const inPhotoTrackScale = document.getElementById('inPhotoTrackScale');
  const photoTrackScaleVal = document.getElementById('photoTrackScaleVal');
  const photoResetTrackBtn = document.getElementById('photoResetTrackBtn');
  const photoResetSummaryBtn = document.getElementById('photoResetSummaryBtn');
  const photoCancelBtn = document.getElementById('photoCancelBtn');
  const photoApplyBtn = document.getElementById('photoApplyBtn');

  const faqOpenBtn = document.getElementById('faqOpenBtn');
  const faqCloseBtn = document.getElementById('faqCloseBtn');
  const faqBackdrop = document.getElementById('faqBackdrop');
  const faqDrawer = document.getElementById('faqDrawer');

  const helpPopover = document.getElementById('helpPopover');
  const helpPopoverContent = document.getElementById('helpPopoverContent');
  const helpPopoverClose = document.getElementById('helpPopoverClose');
  const helpTipButtons = [...document.querySelectorAll('.help-tip-btn')];

  const tracksCard = document.getElementById('tracksCard');
  const collapseTracksBtn = document.getElementById('collapseTracksBtn');
  const tracksDragHint = document.getElementById('tracksDragHint');
  const settingsCard = document.getElementById('settingsCard');
  const collapseSettingsBtn = document.getElementById('collapseSettingsBtn');
  const poisCard = document.getElementById('poisCard');
  const collapsePoisBtn = document.getElementById('collapsePoisBtn');
  const resetPoisBtn = document.getElementById('resetPoisBtn');
  const summaryCard = document.getElementById('summaryCard');
  const collapseSummaryBtn = document.getElementById('collapseSummaryBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const inTimeline = document.getElementById('inTimeline');
  const timelineVal = document.getElementById('timelineVal');
  const finaleBtn = document.getElementById('finaleBtn');
  const recordBtn = document.getElementById('recordBtn');
  const exportResult = document.getElementById('exportResult');
  const exportResultMsg = document.getElementById('exportResultMsg');
  const downloadAgainBtn = document.getElementById('downloadAgainBtn');
  const resetBtn = document.getElementById('resetBtn');
  const statusText = document.getElementById('statusText');
  const tracksSummary = document.getElementById('tracksSummary');
  const aspectTiles = [...document.querySelectorAll('.ratio-tile')];

  const inTimeSync = document.getElementById('inTimeSync');
  const timeSyncWrap = document.getElementById('timeSyncWrap');
  const inDuration = document.getElementById('inDuration');
  const inMultiDay = document.getElementById('inMultiDay');
  const multiDayToggleWrap = document.getElementById('multiDayToggleWrap');
  const inUseGpxPace = document.getElementById('inUseGpxPace');
  const paceToggleWrap = document.getElementById('paceToggleWrap');
  const inShowElev = document.getElementById('inShowElev');
  const inShowHMax = document.getElementById('inShowHMax');
  const hMaxToggleWrap = document.getElementById('hMaxToggleWrap');
  const inShowLegend = document.getElementById('inShowLegend');
  const inShowPoi = document.getElementById('inShowPoi');
  const inShowPoiLabels = document.getElementById('inShowPoiLabels');
  const inPoiScale = document.getElementById('inPoiScale');
  const poiScaleVal = document.getElementById('poiScaleVal');
  const inShowPoiOnElev = document.getElementById('inShowPoiOnElev');

  const inShowSummary = document.getElementById('inShowSummary');
  const summaryOptionsWrap = document.getElementById('summaryOptionsWrap');
  const inSummaryName = document.getElementById('inSummaryName');
  const inSummaryDist = document.getElementById('inSummaryDist');
  const inSummaryGain = document.getElementById('inSummaryGain');
  const inSummaryAvgSpeed = document.getElementById('inSummaryAvgSpeed');
  const inSummaryTime = document.getElementById('inSummaryTime');

  const MAP_PROVIDERS = window.MAP_PROVIDERS || {
    osm: {
      label: { en: 'OpenStreetMap', pl: 'OpenStreetMap' },
      attr: '© OpenStreetMap contributors',
      maxZ: 18,
      url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
    }
  };

  const SAMPLE_GPX_FILES = [
    './gpx-sample-1.gpx',
    './gpx-sample-2.gpx',
    './gpx-sample-3.gpx'
  ];

  let currentLang = window.detectInitialLang();
  const tr = () => I18N[currentLang];

  const BASIC_COLORS = [
    { key: 'orange', name: 'Orange / Pomarańczowy', hex: '#f97316', core: '#ffdfba' },
    { key: 'purple', name: 'Purple / Fioletowy',    hex: '#a855f7', core: '#f3e8ff' },
    { key: 'blue',   name: 'Blue / Niebieski',      hex: '#3b82f6', core: '#dbeafe' },
    { key: 'green',  name: 'Green / Zielony',       hex: '#22c55e', core: '#dcfce7' },
    { key: 'red',    name: 'Red / Czerwony',        hex: '#ef4444', core: '#fecaca' },
    { key: 'yellow', name: 'Yellow / Żółty',        hex: '#eab308', core: '#fef9c3' },
    { key: 'teal',   name: 'Teal / Turkusowy',      hex: '#14b8a6', core: '#ccfbf1' },
    { key: 'pink',   name: 'Pink / Różowy',         hex: '#ec4899', core: '#fce7f3' },
    { key: 'lime',   name: 'Lime / Limonkowy',      hex: '#84cc16', core: '#ecfccb' },
    { key: 'sky',    name: 'Sky / Błękitny',        hex: '#0ea5e9', core: '#e0f2fe' }
  ];

  const POI_COLORS = [
    ...BASIC_COLORS,
    { key: 'white', name: 'White / Biały', hex: '#ffffff', core: '#e2e8f0' }
  ];

  const POI_ICON_KEYS = ['pin', 'diamond', 'flag', 'target', 'dot'];

  function createSlot(idx) {
    return {
      track: null,
      color: BASIC_COLORS[idx % BASIC_COLORS.length]
    };
  }

  const slots = [createSlot(0)];
  let pendingSlotIndex = 0;
  let draggedSlotIdx = null;

  let nextPoiId = 1;
  let mapPickMode = null;
  let osmBlockedNotified = false;
  let isLoadingSample = false;
  let lastSampleIdx = -1;
  let activeHelpBtn = null;
  let summaryNameEditedByUser = false;
  let savedMultiDayPref = null;

  let draftPhoto = null;
  let editorTab = 'photo'; // 'photo' | 'track' | 'summary'
  let editorMaskRect = { x: 0, y: 0, w: 300, h: 300 };
  let isEditorDragging = false;
  const editorPointers = new Map();
  let lastPinchDist = null;
  let summaryEdDrag = null;
  let stageSummaryDrag = null;
  let lastWarmedRecorderSig = '';

  let startTime = null;
  let rafId = null;
  let isRecording = false;
  let recRecorder = null;
  let recStopScheduled = false;
  let recLastPct = -1;
  let recElapsed = 0;
  let recLastFrameTs = null;
  let recWarmupFrames = 0;
  let pausedElapsed = 0;
  let lastElapsed = 0;
  let lastExport = null;

  function getActiveSlots() {
    return slots.filter((s) => s.track !== null);
  }

  function getDurationMs() {
    const sec = parseFloat(inDuration.value);
    return Math.max(1, Math.min(300, isNaN(sec) ? 15 : sec)) * 1000;
  }

  function isMultiDayActive() {
    return inMultiDay.checked && getActiveSlots().length >= 2;
  }

  const appState = {
    providers: MAP_PROVIDERS,
    currentMapStyle: Object.keys(MAP_PROVIDERS)[0] || 'osm',
    customPhoto: {
      id: 0,
      img: null,
      objectUrl: null,
      name: '',
      fitMode: 'cover',
      zoom: 1,
      panX: 0,
      panY: 0,
      rotation: 0,
      dim: 0.25,
      trackOffsetX: 0,
      trackOffsetY: 0,
      trackScale: 1,
      summaryPos: null
    },
    pois: [],
    editingPoiId: null,
    isPaused: false,
    globalMaxKm: 1,
    globalHasElevation: false,
    globalMinEle: 0,
    globalMaxEle: 100,
    globalStartMs: 0,
    globalEndMs: 1,
    globalSpanMs: 1,
    useClockLabels: false,
    ui: {
      useGpxPace: false,
      showElev: true,
      showHMax: true,
      showLegend: false,
      showPoi: true,
      showPoiLabels: true,
      poiScale: 1,
      showPoiOnElev: true,
      showSummary: true,
      summaryName: '',
      summaryDist: true,
      summaryGain: true,
      summaryAvgSpeed: false,
      summaryTime: false
    },
    getActiveSlots,
    isMultiDayActive,
    getDurationMs,
    tr,
    notifyOsmBlocked() {
      if (!osmBlockedNotified) {
        osmBlockedNotified = true;
        statusText.textContent = tr().statusOsmBlocked;
      }
    }
  };

  /* =========================================================
     ZAPISYWANIE I PRZYWRACANIE USTAWIEŃ (localStorage)
     ========================================================= */
  function readSavedPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function savePrefs(partial = null) {
    try {
      const current = readSavedPrefs();
      const next = {
        ...current,
        duration: Math.max(1, Math.min(300, Math.round(parseFloat(inDuration.value) || 15))),
        timeSync: inTimeSync.value === 'relative' ? 'relative' : 'clock',
        showElev: !!inShowElev.checked,
        showHMax: !!inShowHMax.checked,
        useGpxPace: !!inUseGpxPace.checked,
        showLegend: !!inShowLegend.checked,
        showPoi: !!inShowPoi.checked,
        showPoiLabels: !!inShowPoiLabels.checked,
        showPoiOnElev: !!inShowPoiOnElev.checked,
        poiScale: parseFloat(inPoiScale.value) || 1,
        showSummary: !!inShowSummary.checked,
        summaryDist: !!inSummaryDist.checked,
        summaryGain: !!inSummaryGain.checked,
        summaryAvgSpeed: !!inSummaryAvgSpeed.checked,
        summaryTime: !!inSummaryTime.checked
      };
      if (appState.currentMapStyle !== 'custom_photo' && MAP_PROVIDERS[appState.currentMapStyle]) {
        next.mapStyle = appState.currentMapStyle;
      }
      if (savedMultiDayPref !== null) {
        next.multiDay = savedMultiDayPref;
      }
      if (partial) {
        Object.assign(next, partial);
      }
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }

  function restoreSavedPrefs() {
    const p = readSavedPrefs();

    if (typeof p.mapStyle === 'string' && p.mapStyle !== 'custom_photo' && MAP_PROVIDERS[p.mapStyle]) {
      appState.currentMapStyle = p.mapStyle;
    }

    if (typeof p.duration === 'number' && Number.isFinite(p.duration)) {
      inDuration.value = String(Math.max(1, Math.min(300, Math.round(p.duration))));
    }

    if (p.timeSync === 'clock' || p.timeSync === 'relative') {
      inTimeSync.value = p.timeSync;
    }

    if (typeof p.multiDay === 'boolean') {
      savedMultiDayPref = p.multiDay;
    }

    if (typeof p.showElev === 'boolean') inShowElev.checked = p.showElev;
    if (typeof p.showHMax === 'boolean') inShowHMax.checked = p.showHMax;
    inUseGpxPace.checked = typeof p.useGpxPace === 'boolean' ? p.useGpxPace : false;
    inShowLegend.checked = typeof p.showLegend === 'boolean' ? p.showLegend : false;

    if (typeof p.showPoi === 'boolean') inShowPoi.checked = p.showPoi;
    if (typeof p.showPoiLabels === 'boolean') inShowPoiLabels.checked = p.showPoiLabels;
    if (typeof p.showPoiOnElev === 'boolean') inShowPoiOnElev.checked = p.showPoiOnElev;
    if (typeof p.poiScale === 'number' && Number.isFinite(p.poiScale)) {
      const clamped = Math.max(0.4, Math.min(2.5, p.poiScale));
      inPoiScale.value = String(clamped);
      poiScaleVal.textContent = `${Math.round(clamped * 100)}%`;
    }

    if (typeof p.showSummary === 'boolean') inShowSummary.checked = p.showSummary;
    if (typeof p.summaryDist === 'boolean') inSummaryDist.checked = p.summaryDist;
    if (typeof p.summaryGain === 'boolean') inSummaryGain.checked = p.summaryGain;
    if (typeof p.summaryAvgSpeed === 'boolean') inSummaryAvgSpeed.checked = p.summaryAvgSpeed;
    if (typeof p.summaryTime === 'boolean') inSummaryTime.checked = p.summaryTime;

    const hasSavedAspect = typeof p.aspect === 'string' && aspectTiles.some((b) => b.dataset.aspect === p.aspect);
    if (hasSavedAspect) {
      applyAspectRatio(p.aspect, false);
    } else {
      const isMobilePortrait = window.matchMedia('(max-width: 768px)').matches && window.innerHeight > window.innerWidth;
      if (isMobilePortrait) {
        applyAspectRatio('1080x1920', false);
      }
    }
  }

  /* =========================================================
     SUWAK CZASU ANIMACJI + FINAŁ + EKSPORT WIDEO
     ========================================================= */
  function updateTimelineUI(elapsedMs, durMs = getDurationMs()) {
    const durSec = Math.max(1, durMs / 1000);
    const curSec = Math.max(0, Math.min(durSec, elapsedMs / 1000));
    inTimeline.max = durSec.toFixed(2);
    inTimeline.value = curSec.toFixed(2);
    timelineVal.textContent = `${curSec.toFixed(1)} / ${durSec.toFixed(1)} s`;
  }

  function updatePlaybackButtonsDisabled() {
    const hasTracks = getActiveSlots().length > 0;
    const locked = isRecording || !hasTracks;
    pauseBtn.disabled = locked;
    inTimeline.disabled = locked;
    finaleBtn.disabled = locked;
    recordBtn.disabled = locked;
  }

  function clearLastExport() {
    if (lastExport && lastExport.url) {
      try { URL.revokeObjectURL(lastExport.url); } catch {}
    }
    lastExport = null;
    exportResult.hidden = true;
    exportResultMsg.textContent = '';
  }

  function updateExportResultUI() {
    if (!lastExport) {
      exportResult.hidden = true;
      return;
    }
    exportResultMsg.textContent = tr().exportSuccessMsg(lastExport.formatLabel);
    exportResult.hidden = false;
  }

  function triggerExportDownload(exp) {
    if (!exp || !exp.url) return;
    const a = document.createElement('a');
    a.href = exp.url;
    a.download = exp.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  downloadAgainBtn.addEventListener('click', () => {
    triggerExportDownload(lastExport);
  });

  inTimeline.addEventListener('input', () => {
    if (!getActiveSlots().length || isRecording) return;
    const dur = getDurationMs();
    const sec = parseFloat(inTimeline.value) || 0;
    const ms = Math.max(0, Math.min(dur, Math.round(sec * 1000)));
    appState.isPaused = true;
    pausedElapsed = ms;
    lastElapsed = ms;
    updatePauseBtnUI();
    updateTimelineUI(ms, dur);
    Renderer.renderFrame(ms, appState);
  });

  finaleBtn.addEventListener('click', () => {
    if (!getActiveSlots().length || isRecording) return;
    const dur = getDurationMs();
    appState.isPaused = true;
    pausedElapsed = dur;
    lastElapsed = dur;
    updatePauseBtnUI();
    updateTimelineUI(dur, dur);
    Renderer.renderFrame(dur, appState);
  });

  function syncAutoSummaryName() {
    if (summaryNameEditedByUser) return;
    const active = getActiveSlots();
    if (active.length === 0) {
      inSummaryName.value = '';
    } else if (active.length >= 2 && !isMultiDayActive()) {
      inSummaryName.value = '';
    } else {
      inSummaryName.value = active[0].track.name || '';
    }
    appState.ui.summaryName = inSummaryName.value;
  }

  function syncUiFlagsToState() {
    appState.ui.useGpxPace = inUseGpxPace.checked;
    appState.ui.showElev = inShowElev.checked;
    appState.ui.showHMax = inShowHMax.checked;
    appState.ui.showLegend = inShowLegend.checked;
    appState.ui.showPoi = inShowPoi.checked;
    appState.ui.showPoiLabels = inShowPoiLabels.checked;
    appState.ui.poiScale = parseFloat(inPoiScale.value) || 1;
    appState.ui.showPoiOnElev = inShowPoiOnElev.checked;

    const sumOn = inShowSummary.checked;
    appState.ui.showSummary = sumOn;
    appState.ui.summaryName = inSummaryName.value;
    appState.ui.summaryDist = inSummaryDist.checked;
    appState.ui.summaryGain = inSummaryGain.checked;
    appState.ui.summaryAvgSpeed = inSummaryAvgSpeed.checked;
    appState.ui.summaryTime = inSummaryTime.checked;

    summaryOptionsWrap.classList.toggle('disabled-group', !sumOn);
    inSummaryName.disabled = !sumOn;
    inSummaryDist.disabled = !sumOn;
    inSummaryGain.disabled = !sumOn;
    inSummaryAvgSpeed.disabled = !sumOn;
    inSummaryTime.disabled = !sumOn;
  }

  function applyAspectRatio(val, savePref = true) {
    const targetBtn = aspectTiles.find((b) => b.dataset.aspect === val);
    if (!targetBtn) return;
    aspectTiles.forEach((b) => b.classList.toggle('active', b === targetBtn));
    const [w, h] = val.split('x').map(Number);
    canvas.width = w;
    canvas.height = h;
    Renderer.invalidateMapCache();
    if (savePref) savePrefs({ aspect: val });
    if (getActiveSlots().length) {
      Renderer.computeOverviewCamera(appState);
      Renderer.preloadTiles(appState);
      if (!appState.isPaused) startAnimation();
      else Renderer.renderFrame(lastElapsed, appState);
    } else {
      Renderer.syncVectorMapVisibility(appState);
    }
  }

  /* =========================================================
     WŁASNE ZDJĘCIE I EDYTOR MASKI, TRASY ORAZ PODSUMOWANIA
     ========================================================= */
  function updatePhotoToolbarUI() {
    const hasPhoto = !!appState.customPhoto.img;
    const isPhotoActive = appState.currentMapStyle === 'custom_photo' && hasPhoto;
    photoToolbar.hidden = !isPhotoActive;

    const dimPct = Math.round(appState.customPhoto.dim * 100);
    inPhotoDim.value = String(dimPct);
    photoDimVal.textContent = `${dimPct}%`;

    photoChangeBtn.disabled = isRecording;
    photoCropBtn.disabled = isRecording;
    photoRemoveBtn.disabled = isRecording;
    inPhotoDim.disabled = isRecording;
  }

  function syncMapPillsActiveUI() {
    mapPills.querySelectorAll('.map-pill').forEach((btn) => {
      const isActive = btn.dataset.mapKey === appState.currentMapStyle;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
    updatePhotoToolbarUI();
  }

  function handlePhotoFileSelected(file) {
    if (!file) return;
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (appState.customPhoto.objectUrl) {
        try { URL.revokeObjectURL(appState.customPhoto.objectUrl); } catch {}
      }
      appState.customPhoto.img = img;
      appState.customPhoto.objectUrl = objUrl;
      appState.customPhoto.name = file.name || 'photo';
      appState.customPhoto.fitMode = 'cover';
      appState.customPhoto.zoom = 1;
      appState.customPhoto.panX = 0;
      appState.customPhoto.panY = 0;
      appState.customPhoto.rotation = 0;
      appState.customPhoto.dim = (parseFloat(inPhotoDim.value) || 25) / 100;
      appState.customPhoto.trackOffsetX = 0;
      appState.customPhoto.trackOffsetY = 0;
      appState.customPhoto.trackScale = 1;
      appState.customPhoto.summaryPos = null;
      appState.customPhoto.id++;

      selectMapStyle('custom_photo');
      openPhotoEditorModal();
    };
    img.onerror = () => {
      try { URL.revokeObjectURL(objUrl); } catch {}
      statusText.textContent = tr().errPhotoLoad;
    };
    img.src = objUrl;
  }

  function removeCustomPhoto() {
    if (isRecording) return;
    if (appState.customPhoto.objectUrl) {
      try { URL.revokeObjectURL(appState.customPhoto.objectUrl); } catch {}
    }
    appState.customPhoto.img = null;
    appState.customPhoto.objectUrl = null;
    appState.customPhoto.name = '';
    appState.customPhoto.trackOffsetX = 0;
    appState.customPhoto.trackOffsetY = 0;
    appState.customPhoto.trackScale = 1;
    appState.customPhoto.summaryPos = null;
    appState.customPhoto.id++;

    const saved = readSavedPrefs().mapStyle;
    const fallbackKey = (saved && MAP_PROVIDERS[saved]) ? saved : (Object.keys(MAP_PROVIDERS)[0] || 'osm');
    if (appState.currentMapStyle === 'custom_photo') {
      selectMapStyle(fallbackKey);
    } else {
      updatePhotoToolbarUI();
    }
  }

  function getEditorHintForTab(tab) {
    const t = tr();
    if (tab === 'track') return t.photoModalHintTrack;
    if (tab === 'summary') return t.photoModalHintSummary;
    return t.photoModalHint;
  }

  function setEditorTab(tab) {
    const hasTracks = getActiveSlots().length > 0;
    const hasSummary = Renderer.hasSummaryContent(appState);

    if (tab === 'track' && hasTracks) editorTab = 'track';
    else if (tab === 'summary' && hasSummary) editorTab = 'summary';
    else editorTab = 'photo';

    photoTabButtons.forEach((b) => {
      const tKey = b.dataset.edTab;
      if (tKey === 'track') b.disabled = !hasTracks;
      else if (tKey === 'summary') b.disabled = !hasSummary;
      b.classList.toggle('active', tKey === editorTab);
    });

    photoTabPanelImage.hidden = editorTab !== 'photo';
    photoTabPanelTrack.hidden = editorTab !== 'track';
    photoTabPanelSummary.hidden = editorTab !== 'summary';

    photoModalHint.textContent = getEditorHintForTab(editorTab);
    renderPhotoEditorCanvas();
  }

  function syncModalControlsFromDraft() {
    if (!draftPhoto) return;
    photoModeButtons.forEach((b) => {
      b.classList.toggle('active', b.dataset.fit === draftPhoto.fitMode);
    });
    inPhotoModalZoom.value = draftPhoto.zoom.toFixed(2);
    photoModalZoomVal.textContent = `${Math.round(draftPhoto.zoom * 100)}%`;

    const dimPct = Math.round(draftPhoto.dim * 100);
    inPhotoModalDim.value = String(dimPct);
    photoModalDimVal.textContent = `${dimPct}%`;

    const tScale = draftPhoto.trackScale || 1;
    inPhotoTrackScale.value = tScale.toFixed(2);
    photoTrackScaleVal.textContent = `${Math.round(tScale * 100)}%`;
  }

  function clampDraftTrackOffset() {
    if (!draftPhoto) return;
    draftPhoto.trackOffsetX = Math.max(-0.48, Math.min(0.48, draftPhoto.trackOffsetX || 0));
    draftPhoto.trackOffsetY = Math.max(-0.48, Math.min(0.48, draftPhoto.trackOffsetY || 0));
  }

  function renderPhotoEditorCanvas() {
    if (!draftPhoto || !draftPhoto.img || photoEditorBackdrop.hidden) return;
    const edCtx = photoEditorCanvas.getContext('2d');
    const stageW = 640;
    const stageH = 440;
    if (photoEditorCanvas.width !== stageW || photoEditorCanvas.height !== stageH) {
      photoEditorCanvas.width = stageW;
      photoEditorCanvas.height = stageH;
    }

    const vp = Renderer.getMapViewport(appState);
    const targetRatio = vp.mapW / Math.max(1, vp.mapH);
    const pad = 26;
    const availW = stageW - pad * 2;
    const availH = stageH - pad * 2;

    let maskW, maskH;
    if (availW / availH > targetRatio) {
      maskH = availH;
      maskW = Math.round(maskH * targetRatio);
    } else {
      maskW = availW;
      maskH = Math.round(maskW / targetRatio);
    }
    const maskX = Math.round((stageW - maskW) / 2);
    const maskY = Math.round((stageH - maskH) / 2);
    editorMaskRect = { x: maskX, y: maskY, w: maskW, h: maskH };

    Renderer.clampCustomPhotoPan(draftPhoto, maskW, maskH);
    clampDraftTrackOffset();

    edCtx.clearRect(0, 0, stageW, stageH);
    edCtx.fillStyle = '#070d0b';
    edCtx.fillRect(0, 0, stageW, stageH);

    // 1. Całe zdjęcie poza maską (przygaszone)
    edCtx.save();
    Renderer.drawCustomPhotoBackground(edCtx, draftPhoto, maskX, maskY, maskW, maskH, {
      unclipped: true,
      skipBlur: true,
      skipDim: true
    });
    edCtx.fillStyle = 'rgba(6, 12, 10, 0.72)';
    edCtx.fillRect(0, 0, stageW, stageH);
    edCtx.restore();

    // 2. Wyraźny podgląd w masce docelowych proporcji
    edCtx.save();
    edCtx.beginPath();
    edCtx.rect(maskX, maskY, maskW, maskH);
    edCtx.clip();

    Renderer.drawCustomPhotoBackground(edCtx, draftPhoto, maskX, maskY, maskW, maskH, {
      unclipped: false,
      skipBlur: false,
      skipDim: false
    });

    // 3. Zarys aktywnych tras GPX wewnątrz maski
    const active = getActiveSlots();
    if (active.length > 0) {
      const effCam = Renderer.getEffectivePhotoCamera(draftPhoto, vp);
      const pxScale = Math.pow(2, effCam.z) * 256 * (maskW / vp.mapW);
      const toMask = (wx, wy) => ({
        x: maskX + maskW / 2 + (wx - effCam.wx) * pxScale,
        y: maskY + maskH / 2 + (wy - effCam.wy) * pxScale
      });

      const isTrackTab = editorTab === 'track';
      for (const s of active) {
        const pts = s.track.pts;
        if (pts.length < 2) continue;
        edCtx.save();
        edCtx.beginPath();
        const p0 = toMask(pts[0].wx, pts[0].wy);
        edCtx.moveTo(p0.x, p0.y);
        for (let i = 1; i < pts.length; i++) {
          const sp = toMask(pts[i].wx, pts[i].wy);
          edCtx.lineTo(sp.x, sp.y);
        }
        edCtx.lineCap = 'round';
        edCtx.lineJoin = 'round';
        edCtx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
        edCtx.lineWidth = isTrackTab ? 6 : 5;
        edCtx.stroke();

        edCtx.strokeStyle = s.color.hex;
        edCtx.globalAlpha = isTrackTab ? 0.98 : 0.78;
        edCtx.lineWidth = isTrackTab ? 3.4 : 2.6;
        if (!isTrackTab) edCtx.setLineDash([7, 5]);
        edCtx.stroke();
        edCtx.setLineDash([]);

        if (isTrackTab) {
          const pEnd = toMask(pts[pts.length - 1].wx, pts[pts.length - 1].wy);
          edCtx.fillStyle = s.color.hex;
          edCtx.strokeStyle = '#ffffff';
          edCtx.lineWidth = 2;
          edCtx.beginPath();
          edCtx.arc(p0.x, p0.y, 5, 0, Math.PI * 2);
          edCtx.fill();
          edCtx.stroke();
          if (!s.track.isLoop) {
            edCtx.beginPath();
            edCtx.arc(pEnd.x, pEnd.y, 5, 0, Math.PI * 2);
            edCtx.fill();
            edCtx.stroke();
          }
        }
        edCtx.restore();
      }
    }

    // 4. Logo GPX Alive oraz plakietka podsumowania wewnątrz maski
    if (active.length > 0) {
      Renderer.drawPhotoEditorSummaryPreview(
        edCtx,
        appState,
        draftPhoto,
        maskX,
        maskY,
        maskW,
        maskH,
        editorTab === 'summary'
      );
    }

    // 5. Siatka trójpodziału podczas przeciągania
    if (isEditorDragging) {
      edCtx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      edCtx.lineWidth = 1;
      edCtx.beginPath();
      edCtx.moveTo(maskX + maskW / 3, maskY);
      edCtx.lineTo(maskX + maskW / 3, maskY + maskH);
      edCtx.moveTo(maskX + (maskW * 2) / 3, maskY);
      edCtx.lineTo(maskX + (maskW * 2) / 3, maskY + maskH);
      edCtx.moveTo(maskX, maskY + maskH / 3);
      edCtx.lineTo(maskX + maskW, maskY + maskH / 3);
      edCtx.moveTo(maskX, maskY + (maskH * 2) / 3);
      edCtx.lineTo(maskX + maskW, maskY + (maskH * 2) / 3);
      edCtx.stroke();
    }
    edCtx.restore();

    // 6. Ramka maski + narożniki
    edCtx.save();
    edCtx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    edCtx.lineWidth = 1.6;
    edCtx.strokeRect(maskX, maskY, maskW, maskH);

    const cLen = 14;
    edCtx.strokeStyle = '#fb923c';
    edCtx.lineWidth = 3;
    edCtx.beginPath();
    edCtx.moveTo(maskX, maskY + cLen); edCtx.lineTo(maskX, maskY); edCtx.lineTo(maskX + cLen, maskY);
    edCtx.moveTo(maskX + maskW - cLen, maskY); edCtx.lineTo(maskX + maskW, maskY); edCtx.lineTo(maskX + maskW, maskY + cLen);
    edCtx.moveTo(maskX, maskY + maskH - cLen); edCtx.lineTo(maskX, maskY + maskH); edCtx.lineTo(maskX + cLen, maskY + maskH);
    edCtx.moveTo(maskX + maskW - cLen, maskY + maskH); edCtx.lineTo(maskX + maskW, maskY + maskH); edCtx.lineTo(maskX + maskW, maskY + maskH - cLen);
    edCtx.stroke();
    edCtx.restore();
  }

  function openPhotoEditorModal() {
    if (!appState.customPhoto.img || isRecording) return;
    closeHelpPopover();
    closeFaqDrawer();
    draftPhoto = {
      ...appState.customPhoto,
      summaryPos: appState.customPhoto.summaryPos ? { ...appState.customPhoto.summaryPos } : null
    };
    editorPointers.clear();
    isEditorDragging = false;
    summaryEdDrag = null;
    lastPinchDist = null;
    photoEditorBackdrop.hidden = false;
    syncModalControlsFromDraft();
    setEditorTab('photo');
    requestAnimationFrame(renderPhotoEditorCanvas);
  }

  function closePhotoEditorModal() {
    photoEditorBackdrop.hidden = true;
    draftPhoto = null;
    editorPointers.clear();
    isEditorDragging = false;
    summaryEdDrag = null;
    lastPinchDist = null;
  }

  function applyPhotoEditorChanges() {
    if (!draftPhoto) {
      closePhotoEditorModal();
      return;
    }
    Object.assign(appState.customPhoto, draftPhoto);
    appState.customPhoto.summaryPos = draftPhoto.summaryPos ? { ...draftPhoto.summaryPos } : null;
    appState.customPhoto.id++;
    Renderer.invalidateMapCache();
    updatePhotoToolbarUI();
    closePhotoEditorModal();
    if (getActiveSlots().length) {
      if (!appState.isPaused) startAnimation();
      else Renderer.renderFrame(lastElapsed, appState);
    }
  }

  photoFileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      handlePhotoFileSelected(e.target.files[0]);
    }
    photoFileInput.value = '';
  });

  photoChangeBtn.addEventListener('click', () => {
    if (isRecording) return;
    photoFileInput.value = '';
    photoFileInput.click();
  });

  photoCropBtn.addEventListener('click', openPhotoEditorModal);
  photoRemoveBtn.addEventListener('click', removeCustomPhoto);

  inPhotoDim.addEventListener('input', () => {
    const pct = parseFloat(inPhotoDim.value) || 0;
    appState.customPhoto.dim = pct / 100;
    appState.customPhoto.id++;
    photoDimVal.textContent = `${Math.round(pct)}%`;
    Renderer.invalidateMapCache();
  });

  photoTabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      setEditorTab(btn.dataset.edTab);
    });
  });

  photoModalCloseBtn.addEventListener('click', closePhotoEditorModal);
  photoCancelBtn.addEventListener('click', closePhotoEditorModal);
  photoApplyBtn.addEventListener('click', applyPhotoEditorChanges);
  photoEditorBackdrop.addEventListener('click', (e) => {
    if (e.target === photoEditorBackdrop) closePhotoEditorModal();
  });

  photoModeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!draftPhoto) return;
      draftPhoto.fitMode = btn.dataset.fit === 'blur' ? 'blur' : 'cover';
      draftPhoto.zoom = 1;
      draftPhoto.panX = 0;
      draftPhoto.panY = 0;
      syncModalControlsFromDraft();
      renderPhotoEditorCanvas();
    });
  });

  inPhotoModalZoom.addEventListener('input', () => {
    if (!draftPhoto) return;
    draftPhoto.zoom = Math.max(1, Math.min(3.5, parseFloat(inPhotoModalZoom.value) || 1));
    photoModalZoomVal.textContent = `${Math.round(draftPhoto.zoom * 100)}%`;
    renderPhotoEditorCanvas();
  });

  inPhotoModalDim.addEventListener('input', () => {
    if (!draftPhoto) return;
    const pct = parseFloat(inPhotoModalDim.value) || 0;
    draftPhoto.dim = pct / 100;
    photoModalDimVal.textContent = `${Math.round(pct)}%`;
    renderPhotoEditorCanvas();
  });

  photoRotateBtn.addEventListener('click', () => {
    if (!draftPhoto) return;
    draftPhoto.rotation = (draftPhoto.rotation + 90) % 360;
    draftPhoto.panX = 0;
    draftPhoto.panY = 0;
    renderPhotoEditorCanvas();
  });

  photoResetCropBtn.addEventListener('click', () => {
    if (!draftPhoto) return;
    draftPhoto.fitMode = 'cover';
    draftPhoto.zoom = 1;
    draftPhoto.panX = 0;
    draftPhoto.panY = 0;
    draftPhoto.rotation = 0;
    syncModalControlsFromDraft();
    renderPhotoEditorCanvas();
  });

  inPhotoTrackScale.addEventListener('input', () => {
    if (!draftPhoto) return;
    draftPhoto.trackScale = Math.max(0.35, Math.min(1.5, parseFloat(inPhotoTrackScale.value) || 1));
    photoTrackScaleVal.textContent = `${Math.round(draftPhoto.trackScale * 100)}%`;
    renderPhotoEditorCanvas();
  });

  photoResetTrackBtn.addEventListener('click', () => {
    if (!draftPhoto) return;
    draftPhoto.trackOffsetX = 0;
    draftPhoto.trackOffsetY = 0;
    draftPhoto.trackScale = 1;
    syncModalControlsFromDraft();
    renderPhotoEditorCanvas();
  });

  photoResetSummaryBtn.addEventListener('click', () => {
    if (!draftPhoto) return;
    draftPhoto.summaryPos = null;
    renderPhotoEditorCanvas();
  });

  photoEditorCanvas.addEventListener('pointerdown', (e) => {
    if (!draftPhoto) return;
    photoEditorCanvas.setPointerCapture(e.pointerId);
    editorPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    isEditorDragging = true;

    if (editorTab === 'summary' && editorPointers.size === 1) {
      const info = Renderer.getSummaryPlacementForPhoto(appState, draftPhoto);
      if (info) {
        summaryEdDrag = {
          startCardX: info.x,
          startCardY: info.y,
          startClientX: e.clientX,
          startClientY: e.clientY
        };
      }
      lastPinchDist = null;
    } else if (editorPointers.size === 2) {
      summaryEdDrag = null;
      const pts = [...editorPointers.values()];
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    } else {
      lastPinchDist = null;
    }
    renderPhotoEditorCanvas();
  });

  photoEditorCanvas.addEventListener('pointermove', (e) => {
    if (!draftPhoto || !editorPointers.has(e.pointerId)) return;
    const prev = editorPointers.get(e.pointerId);
    const rect = photoEditorCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const scaleX = photoEditorCanvas.width / rect.width;
    const scaleY = photoEditorCanvas.height / rect.height;

    if (editorPointers.size === 1) {
      if (editorTab === 'summary' && summaryEdDrag) {
        const vp = Renderer.getMapViewport(appState);
        const mapScaleX = scaleX * (vp.mapW / Math.max(1, editorMaskRect.w));
        const mapScaleY = scaleY * (vp.mapH / Math.max(1, editorMaskRect.h));
        const targetX = summaryEdDrag.startCardX + (e.clientX - summaryEdDrag.startClientX) * mapScaleX;
        const targetY = summaryEdDrag.startCardY + (e.clientY - summaryEdDrag.startClientY) * mapScaleY;
        const clamped = Renderer.clampSummaryPixelPos(appState, targetX, targetY);
        if (clamped) {
          draftPhoto.summaryPos = { x: clamped.normX, y: clamped.normY };
        }
      } else {
        const dx = (e.clientX - prev.x) * scaleX;
        const dy = (e.clientY - prev.y) * scaleY;
        if (editorTab === 'track') {
          draftPhoto.trackOffsetX = (draftPhoto.trackOffsetX || 0) + dx / Math.max(1, editorMaskRect.w);
          draftPhoto.trackOffsetY = (draftPhoto.trackOffsetY || 0) + dy / Math.max(1, editorMaskRect.h);
        } else if (editorTab === 'photo') {
          draftPhoto.panX += dx / Math.max(1, editorMaskRect.w);
          draftPhoto.panY += dy / Math.max(1, editorMaskRect.h);
        }
      }
      editorPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      renderPhotoEditorCanvas();
    } else if (editorPointers.size === 2) {
      editorPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pts = [...editorPointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (lastPinchDist && lastPinchDist > 5) {
        const factor = dist / lastPinchDist;
        if (editorTab === 'track') {
          draftPhoto.trackScale = Math.max(0.35, Math.min(1.5, (draftPhoto.trackScale || 1) * factor));
          syncModalControlsFromDraft();
        } else if (editorTab === 'photo') {
          draftPhoto.zoom = Math.max(1, Math.min(3.5, draftPhoto.zoom * factor));
          syncModalControlsFromDraft();
        }
      }
      lastPinchDist = dist;
      renderPhotoEditorCanvas();
    }
  });

  function onEditorPointerUp(e) {
    if (!editorPointers.has(e.pointerId)) return;
    editorPointers.delete(e.pointerId);
    if (editorPointers.size < 2) lastPinchDist = null;
    if (editorPointers.size === 0) {
      isEditorDragging = false;
      summaryEdDrag = null;
      renderPhotoEditorCanvas();
    }
  }

  photoEditorCanvas.addEventListener('pointerup', onEditorPointerUp);
  photoEditorCanvas.addEventListener('pointercancel', onEditorPointerUp);

  photoEditorCanvas.addEventListener('wheel', (e) => {
    if (!draftPhoto || editorTab === 'summary') return;
    e.preventDefault();
    const step = e.deltaY > 0 ? -0.08 : 0.08;
    if (editorTab === 'track') {
      draftPhoto.trackScale = Math.max(0.35, Math.min(1.5, (draftPhoto.trackScale || 1) + step));
    } else {
      draftPhoto.zoom = Math.max(1, Math.min(3.5, draftPhoto.zoom + step));
    }
    syncModalControlsFromDraft();
    renderPhotoEditorCanvas();
  }, { passive: false });

  /* PANEL FAQ (DRAWER) */
  function openFaqDrawer() {
    closeHelpPopover();
    faqBackdrop.classList.add('open');
    faqDrawer.classList.add('open');
    faqBackdrop.setAttribute('aria-hidden', 'false');
    faqDrawer.setAttribute('aria-hidden', 'false');
    faqOpenBtn.setAttribute('aria-expanded', 'true');
  }

  function closeFaqDrawer() {
    faqBackdrop.classList.remove('open');
    faqDrawer.classList.remove('open');
    faqBackdrop.setAttribute('aria-hidden', 'true');
    faqDrawer.setAttribute('aria-hidden', 'true');
    faqOpenBtn.setAttribute('aria-expanded', 'false');
  }

  faqOpenBtn.addEventListener('click', () => {
    if (faqDrawer.classList.contains('open')) closeFaqDrawer();
    else openFaqDrawer();
  });
  faqCloseBtn.addEventListener('click', closeFaqDrawer);
  faqBackdrop.addEventListener('click', closeFaqDrawer);

  /* DYMKI PODPOWIEDZI (?) */
  function positionHelpPopover(btn) {
    if (!btn || helpPopover.hidden) return;
    const rect = btn.getBoundingClientRect();
    const popRect = helpPopover.getBoundingClientRect();
    const pad = 12;

    let left = rect.left + rect.width / 2 - popRect.width / 2;
    left = Math.max(pad, Math.min(window.innerWidth - popRect.width - pad, left));

    let top = rect.bottom + 8;
    if (top + popRect.height > window.innerHeight - pad) {
      const aboveTop = rect.top - popRect.height - 8;
      if (aboveTop >= pad) top = aboveTop;
      else top = Math.max(pad, window.innerHeight - popRect.height - pad);
    }

    helpPopover.style.left = `${Math.round(left)}px`;
    helpPopover.style.top = `${Math.round(top)}px`;
  }

  function closeHelpPopover() {
    if (activeHelpBtn) {
      activeHelpBtn.classList.remove('active');
      activeHelpBtn.setAttribute('aria-expanded', 'false');
      activeHelpBtn = null;
    }
    helpPopover.hidden = true;
  }

  function openHelpPopover(btn) {
    const key = btn.dataset.help;
    const html = tr().helpTips?.[key];
    if (!html) return;

    if (activeHelpBtn === btn && !helpPopover.hidden) {
      closeHelpPopover();
      return;
    }

    closeHelpPopover();
    activeHelpBtn = btn;
    btn.classList.add('active');
    btn.setAttribute('aria-expanded', 'true');
    helpPopoverContent.innerHTML = html;
    helpPopover.hidden = false;
    positionHelpPopover(btn);
  }

  helpTipButtons.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openHelpPopover(btn);
    });
  });

  helpPopoverClose.addEventListener('click', (e) => {
    e.stopPropagation();
    closeHelpPopover();
  });

  document.addEventListener('click', (e) => {
    if (helpPopover.hidden) return;
    if (helpPopover.contains(e.target) || (activeHelpBtn && activeHelpBtn.contains(e.target))) return;
    closeHelpPopover();
  });

  window.addEventListener('resize', () => {
    if (activeHelpBtn && !helpPopover.hidden) positionHelpPopover(activeHelpBtn);
  });

  window.addEventListener('scroll', () => {
    if (activeHelpBtn && !helpPopover.hidden) positionHelpPopover(activeHelpBtn);
  }, true);

  /* PRZYKŁADOWE PLIKI GPX */
  function scrollToMapSectionOnMobile() {
    if (window.innerWidth >= 1020 || !mapBar) return;
    requestAnimationFrame(() => {
      const headerEl = document.querySelector('header');
      const headerH = headerEl ? headerEl.getBoundingClientRect().height : 64;
      const targetTop = mapBar.getBoundingClientRect().top + window.scrollY - headerH - 10;
      window.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth'
      });
    });
  }

  function setSampleButtonsLoading(loading) {
    const t = tr();
    const text = loading ? t.btnSampleLoading : t.btnSampleGpx;
    if (sampleBtnOverlay) {
      sampleBtnOverlay.disabled = loading || isRecording;
      sampleBtnOverlay.textContent = text;
    }
    slotsGrid.querySelectorAll('.sample-gpx-slot').forEach((btn) => {
      btn.disabled = loading || isRecording;
      btn.textContent = text;
    });
  }

  async function loadRandomSampleGpx() {
    if (isLoadingSample || isRecording) return;
    isLoadingSample = true;
    setSampleButtonsLoading(true);

    try {
      let idx = Math.floor(Math.random() * SAMPLE_GPX_FILES.length);
      if (SAMPLE_GPX_FILES.length > 1 && idx === lastSampleIdx) {
        idx = (idx + 1 + Math.floor(Math.random() * (SAMPLE_GPX_FILES.length - 1))) % SAMPLE_GPX_FILES.length;
      }
      lastSampleIdx = idx;

      const samplePath = SAMPLE_GPX_FILES[idx];
      const res = await fetch(samplePath);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const fileName = samplePath.split('/').pop();
      const file = new File([text], fileName, { type: 'application/gpx+xml' });
      await loadFilesIntoSlots([file], 0);
      if (getActiveSlots().length > 0) {
        scrollToMapSectionOnMobile();
      }
    } catch (err) {
      statusText.textContent = tr().errSampleLoad;
    } finally {
      isLoadingSample = false;
      setSampleButtonsLoading(false);
    }
  }

  if (sampleBtnOverlay) {
    sampleBtnOverlay.addEventListener('click', (e) => {
      e.stopPropagation();
      loadRandomSampleGpx();
    });
  }

  collapseTracksBtn.addEventListener('click', () => {
    const collapsed = tracksCard.classList.toggle('collapsed');
    collapseTracksBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  });

  collapseSettingsBtn.addEventListener('click', () => {
    const collapsed = settingsCard.classList.toggle('collapsed');
    collapseSettingsBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    if (collapsed && activeHelpBtn && settingsCard.contains(activeHelpBtn)) {
      closeHelpPopover();
    }
  });

  collapsePoisBtn.addEventListener('click', () => {
    const collapsed = poisCard.classList.toggle('collapsed');
    collapsePoisBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  });

  collapseSummaryBtn.addEventListener('click', () => {
    const collapsed = summaryCard.classList.toggle('collapsed');
    collapseSummaryBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  });

  function updateMultiDayAndTimeSyncUI() {
    const wasDisabled = inMultiDay.disabled;
    const canMulti = getActiveSlots().length >= 2;

    inMultiDay.disabled = !canMulti;
    if (wasDisabled && canMulti) {
      inMultiDay.checked = savedMultiDayPref !== null ? savedMultiDayPref : true;
    } else if (!canMulti && inMultiDay.checked) {
      inMultiDay.checked = false;
    }

    multiDayToggleWrap.classList.toggle('disabled-field', !canMulti);
    multiDayToggleWrap.classList.toggle('available-glow', canMulti);
    multiDayToggleWrap.title = canMulti ? '' : tr().alertMultiDayNeedMore;

    if (wasDisabled && canMulti) {
      multiDayToggleWrap.classList.remove('unlock-flash');
      void multiDayToggleWrap.offsetWidth;
      multiDayToggleWrap.classList.add('unlock-flash');
    } else if (!canMulti) {
      multiDayToggleWrap.classList.remove('unlock-flash');
    }

    inTimeSync.disabled = !canMulti;
    timeSyncWrap.classList.toggle('disabled-field', !canMulti);
    timeSyncWrap.title = canMulti ? '' : tr().alertMultiDayNeedMore;
  }

  multiDayToggleWrap.addEventListener('animationend', () => {
    multiDayToggleWrap.classList.remove('unlock-flash');
  });

  function updateResetBtnState() {
    const hasAnyData = getActiveSlots().length > 0 || appState.pois.length > 0;
    resetBtn.disabled = isRecording || !hasAnyData;
    resetPoisBtn.disabled = isRecording || appState.pois.length === 0;
  }

  function setAspectTilesDisabled(flag) {
    aspectTiles.forEach((btn) => { btn.disabled = flag; });
  }

  function setMapPillsDisabled(flag) {
    mapPills.querySelectorAll('.map-pill').forEach((btn) => { btn.disabled = flag; });
    updatePhotoToolbarUI();
  }

  function updatePauseBtnUI() {
    const t = tr();
    pauseBtn.textContent = appState.isPaused ? t.btnResume : t.btnPause;
    pauseBtn.classList.toggle('active-mode', appState.isPaused);
  }

  function getMapSwatchBackground(key, provider) {
    if (provider?.swatch) return provider.swatch;
    if (provider?.color) return provider.color;
    const k = String(key).toLowerCase();
    if (k.includes('dark') || k.includes('night')) return 'linear-gradient(135deg, #1e293b, #0f172a)';
    if (k.includes('topo') || k.includes('hike') || k.includes('mountain')) return 'linear-gradient(135deg, #e6dec8, #a3b88c)';
    if (k.includes('cyclo') || k.includes('bike') || k.includes('cycle')) return 'linear-gradient(135deg, #cce5ff, #9ec5e8)';
    if (k.includes('water') || k.includes('stamen')) return 'linear-gradient(135deg, #99c9d8, #e9d9b0)';
    if (k.includes('sat') || k.includes('esri') || k.includes('imagery')) return 'linear-gradient(135deg, #2e4a2b, #1a2e22)';
    if (k.includes('toner') || k.includes('bw') || k.includes('gray')) return 'linear-gradient(135deg, #e2e8f0, #475569)';
    if (k.includes('light') || k.includes('positron') || k.includes('voyager')) return 'linear-gradient(135deg, #f8fafc, #cbd5e1)';
    if (provider?.darkAttr) return 'linear-gradient(135deg, #1e293b, #0f172a)';
    return 'linear-gradient(135deg, #d8ead3, #f4f1ea)';
  }

  function selectMapStyle(key) {
    if (isRecording) return;
    if (key === 'custom_photo') {
      if (!appState.customPhoto.img) {
        photoFileInput.value = '';
        photoFileInput.click();
        return;
      }
      if (appState.currentMapStyle === 'custom_photo') {
        syncMapPillsActiveUI();
        Renderer.invalidateMapCache();
        Renderer.syncVectorMapVisibility(appState);
        return;
      }
      appState.currentMapStyle = 'custom_photo';
      syncMapPillsActiveUI();
      osmBlockedNotified = false;
      Renderer.invalidateMapCache();
      if (getActiveSlots().length) {
        Renderer.computeOverviewCamera(appState);
        Renderer.preloadTiles(appState);
        updateStatusLine();
      } else {
        Renderer.syncVectorMapVisibility(appState);
      }
      return;
    }

    if (!MAP_PROVIDERS[key] || key === appState.currentMapStyle) return;
    appState.currentMapStyle = key;
    savePrefs({ mapStyle: key });
    syncMapPillsActiveUI();
    osmBlockedNotified = false;
    Renderer.invalidateMapCache();
    if (getActiveSlots().length) {
      Renderer.computeOverviewCamera(appState);
      Renderer.preloadTiles(appState);
      updateStatusLine();
    } else {
      Renderer.syncVectorMapVisibility(appState);
    }
  }

  function populateMapStylesUI() {
    const keys = Object.keys(MAP_PROVIDERS);
    if (appState.currentMapStyle !== 'custom_photo' && !MAP_PROVIDERS[appState.currentMapStyle]) {
      appState.currentMapStyle = keys[0];
    }
    mapPills.innerHTML = '';
    for (const key of keys) {
      const p = MAP_PROVIDERS[key];
      const label = typeof p.label === 'string'
        ? p.label
        : (p.label?.[currentLang] || p.label?.en || key);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-pill' + (key === appState.currentMapStyle ? ' active' : '');
      btn.dataset.mapKey = key;
      btn.disabled = isRecording;
      btn.setAttribute('aria-pressed', key === appState.currentMapStyle ? 'true' : 'false');

      const dot = document.createElement('span');
      dot.className = 'map-pill-dot';
      dot.style.background = getMapSwatchBackground(key, p);

      const txt = document.createElement('span');
      txt.textContent = label;

      btn.appendChild(dot);
      btn.appendChild(txt);
      btn.addEventListener('click', () => selectMapStyle(key));
      mapPills.appendChild(btn);
    }

    const photoBtn = document.createElement('button');
    photoBtn.type = 'button';
    photoBtn.className = 'map-pill photo-pill' + (appState.currentMapStyle === 'custom_photo' ? ' active' : '');
    photoBtn.dataset.mapKey = 'custom_photo';
    photoBtn.disabled = isRecording;
    photoBtn.setAttribute('aria-pressed', appState.currentMapStyle === 'custom_photo' ? 'true' : 'false');

    const pDot = document.createElement('span');
    pDot.className = 'map-pill-dot';
    pDot.style.background = 'linear-gradient(135deg, #38bdf8, #f97316)';

    const pTxt = document.createElement('span');
    pTxt.textContent = tr().pillCustomPhoto;

    photoBtn.appendChild(pDot);
    photoBtn.appendChild(pTxt);
    photoBtn.addEventListener('click', () => selectMapStyle('custom_photo'));
    mapPills.appendChild(photoBtn);

    updatePhotoToolbarUI();
  }

  function applyLanguage(lang, saveChoice = false) {
    currentLang = lang === 'pl' ? 'pl' : 'en';
    if (saveChoice) localStorage.setItem('gpx_anim_lang', currentLang);
    document.documentElement.lang = currentLang;
    const t = tr();
    document.title = t.docTitle;
    paceToggleWrap.title = t.tipUseGpxPace;
    hMaxToggleWrap.title = t.tipHMax;
    resetBtn.title = t.tipReset;
    resetPoisBtn.title = t.tipResetPois;
    inTimeline.setAttribute('aria-label', t.ariaTimeline);

    document.querySelectorAll('.lang-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.lang === currentLang);
    });
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      if (t[key] !== undefined) el.textContent = t[key];
    });
    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const key = el.dataset.i18nHtml;
      if (t[key] !== undefined) el.innerHTML = t[key];
    });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.dataset.i18nTitle;
      if (t[key] !== undefined) el.title = t[key];
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.dataset.i18nPlaceholder;
      if (t[key] !== undefined) el.placeholder = t[key];
    });

    if (activeHelpBtn && !helpPopover.hidden) {
      const html = t.helpTips?.[activeHelpBtn.dataset.help];
      if (html) {
        helpPopoverContent.innerHTML = html;
        positionHelpPopover(activeHelpBtn);
      }
    }

    if (!photoEditorBackdrop.hidden) {
      photoModalHint.textContent = getEditorHintForTab(editorTab);
    }

    populateMapStylesUI();
    updatePauseBtnUI();
    updateMultiDayAndTimeSyncUI();
    updateResetBtnState();
    updateExportResultUI();
    renderSlotsUI();
    renderPoisUI();
    setSampleButtonsLoading(isLoadingSample);
    if (window.GPXInfoPanels) window.GPXInfoPanels.refresh();

    if (!isRecording) {
      if (mapPickMode === 'add') statusText.textContent = t.statusPickAdd;
      else if (typeof mapPickMode === 'number') statusText.textContent = t.statusPickMove;
      else updateStatusLine();
    }
  }

  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyLanguage(btn.dataset.lang, true));
  });

  function reverseTrack(slotIdx) {
    const trk = slots[slotIdx]?.track;
    if (!trk || trk.pts.length < 2) return;
    const rev = [...trk.pts].reverse();
    let cumKm = 0;
    const oldDur = trk.durationMs;
    const oldRelTimes = trk.pts.map((p) => p.relMs);
    for (let i = 0; i < rev.length; i++) {
      if (i > 0) cumKm += haversineKm(rev[i - 1].lat, rev[i - 1].lon, rev[i].lat, rev[i].lon);
      rev[i].km = cumKm;
      rev[i].relMs = oldDur - oldRelTimes[trk.pts.length - 1 - i];
    }
    trk.pts = rev;
    trk.hMax = computeTrackHMax(trk.pts, trk.hasEle);
    recomputeGlobalTimeline();
    startAnimation();
  }

  function syncPoisWithTracks() {
    const active = getActiveSlots();
    for (const poi of appState.pois) {
      poi.trackMatches = [];
      for (const slot of active) {
        const trk = slot.track;
        if (!trk.hasEle) continue;
        let bestIdx = 0, bestDist = Infinity;
        for (let i = 0; i < trk.pts.length; i++) {
          const d = haversineKm(poi.lat, poi.lon, trk.pts[i].lat, trk.pts[i].lon);
          if (d < bestDist) { bestDist = d; bestIdx = i; }
        }
        const thresholdKm = Math.max(0.25, Math.min(2.0, trk.totalKm * 0.015));
        if (bestDist <= thresholdKm) {
          poi.trackMatches.push({
            slot,
            km: trk.pts[bestIdx].km,
            ele: trk.pts[bestIdx].smoothEle
          });
        }
      }
    }
  }

  function addPoiItem({ name, lat, lon, color, icon = 'pin', sourceSlot = null }) {
    const item = {
      id: nextPoiId++,
      name: name || `POI #${appState.pois.length + 1}`,
      lat,
      lon,
      wx: lonToWorldX(lon),
      wy: latToWorldY(lat),
      color: color || POI_COLORS[appState.pois.length % POI_COLORS.length],
      icon,
      sourceSlot,
      trackMatches: []
    };
    appState.pois.push(item);
    syncPoisWithTracks();
    renderPoisUI();
    updateResetBtnState();
    return item;
  }

  function recomputeGlobalTimeline() {
    const active = getActiveSlots();
    updateMultiDayAndTimeSyncUI();

    if (active.length === 0) return;

    const multiDay = isMultiDayActive();
    appState.globalHasElevation = active.some((s) => s.track.hasEle);

    if (appState.globalHasElevation) {
      const eleTracks = active.filter((s) => s.track.hasEle);
      appState.globalMinEle = Math.min(...eleTracks.map((s) => s.track.minEle));
      appState.globalMaxEle = Math.max(...eleTracks.map((s) => s.track.maxEle));
      if (appState.globalMaxEle - appState.globalMinEle < 10) appState.globalMaxEle = appState.globalMinEle + 20;
    }

    if (multiDay) {
      appState.useClockLabels = (inTimeSync.value === 'clock' && active.some((s) => s.track.hasRealTime))
        ? 'multiDayClock'
        : 'multiDay';
      let accMs = 0;
      let accKm = 0;
      for (const s of active) {
        s.track.simStartMs = accMs;
        accMs += s.track.durationMs;
        s.track.simEndMs = accMs;

        s.track.cumStartKm = accKm;
        accKm += s.track.totalKm;
      }
      appState.globalMaxKm = Math.max(0.1, accKm);
      appState.globalStartMs = 0;
      appState.globalEndMs = accMs;
      appState.globalSpanMs = Math.max(1000, accMs);
    } else {
      appState.globalMaxKm = Math.max(0.1, ...active.map((s) => s.track.totalKm));
      for (const s of active) s.track.cumStartKm = 0;

      const mode = inTimeSync.value;
      const realTracks = active.filter((s) => s.track.hasRealTime);

      if (mode === 'clock' && realTracks.length > 0) {
        const minReal = Math.min(...realTracks.map((s) => s.track.rawStartMs));
        const maxReal = Math.max(...realTracks.map((s) => s.track.rawEndMs));
        const samePeriod = (maxReal - minReal) <= 36 * 3600 * 1000;

        if (samePeriod) {
          appState.useClockLabels = 'epoch';
          for (const s of active) {
            if (s.track.hasRealTime) {
              s.track.simStartMs = s.track.rawStartMs;
              s.track.simEndMs = s.track.rawEndMs;
            } else {
              s.track.simStartMs = minReal;
              s.track.simEndMs = minReal + s.track.durationMs;
            }
          }
        } else {
          appState.useClockLabels = 'timeOfDay';
          let earliestDayMs = Infinity;
          for (const s of realTracks) {
            const d = new Date(s.track.rawStartMs);
            const msOfDay = (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) * 1000 + d.getMilliseconds();
            s.track.simStartMs = msOfDay;
            s.track.simEndMs = msOfDay + s.track.durationMs;
            if (msOfDay < earliestDayMs) earliestDayMs = msOfDay;
          }
          for (const s of active) {
            if (!s.track.hasRealTime) {
              s.track.simStartMs = earliestDayMs;
              s.track.simEndMs = earliestDayMs + s.track.durationMs;
            }
          }
        }
      } else {
        appState.useClockLabels = false;
        for (const s of active) {
          s.track.simStartMs = 0;
          s.track.simEndMs = s.track.durationMs;
        }
      }

      appState.globalStartMs = Math.min(...active.map((s) => s.track.simStartMs));
      appState.globalEndMs = Math.max(...active.map((s) => s.track.simEndMs));
      appState.globalSpanMs = Math.max(1000, appState.globalEndMs - appState.globalStartMs);
    }

    syncPoisWithTracks();
    Renderer.computeOverviewCamera(appState);
    Renderer.preloadTiles(appState);
    updateStatusLine();
  }

  function setPickMode(mode) {
    mapPickMode = mode;
    appState.editingPoiId = typeof mode === 'number' ? mode : null;
    canvas.style.cursor = mode ? 'crosshair' : 'default';
    renderPoisUI();
    if (mode === 'add') {
      statusText.textContent = tr().statusPickAdd;
      if (window.innerWidth < 1020) dropZone.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (typeof mode === 'number') {
      statusText.textContent = tr().statusPickMove;
      if (window.innerWidth < 1020) dropZone.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      updateStatusLine();
    }
  }

  function reorderSlots(fromIdx, toIdx) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= slots.length || toIdx >= slots.length) return;
    const oldMap = slots.map((_, i) => i);
    const [movedSlot] = slots.splice(fromIdx, 1);
    slots.splice(toIdx, 0, movedSlot);

    const [movedOldIdx] = oldMap.splice(fromIdx, 1);
    oldMap.splice(toIdx, 0, movedOldIdx);

    appState.pois.forEach((p) => {
      if (p.sourceSlot !== null) {
        const newIdx = oldMap.indexOf(p.sourceSlot);
        p.sourceSlot = newIdx !== -1 ? newIdx : null;
      }
    });

    onTracksChanged();
  }

  function renderSlotsUI() {
    const t = tr();
    const activeCount = getActiveSlots().length;
    if (tracksDragHint) tracksDragHint.hidden = activeCount < 2;
    slotsGrid.innerHTML = '';

    if (activeCount === 0) {
      const card = document.createElement('div');
      card.className = 'slot-card empty';
      card.innerHTML = `<span>${t.slotAddFirst}</span>`;
      card.addEventListener('click', () => {
        pendingSlotIndex = 0;
        slotFileInput.value = '';
        slotFileInput.click();
      });
      card.addEventListener('dragover', (e) => e.preventDefault());
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer.files && e.dataTransfer.files.length) {
          loadFilesIntoSlots(e.dataTransfer.files, 0);
        }
      });
      slotsGrid.appendChild(card);

      const sampleBtn = document.createElement('button');
      sampleBtn.type = 'button';
      sampleBtn.className = 'sample-gpx-btn sample-gpx-slot';
      sampleBtn.disabled = isLoadingSample || isRecording;
      sampleBtn.textContent = isLoadingSample ? t.btnSampleLoading : t.btnSampleGpx;
      sampleBtn.addEventListener('click', loadRandomSampleGpx);
      slotsGrid.appendChild(sampleBtn);
      return;
    }

    slots.forEach((slot, idx) => {
      if (!slot.track) return;

      const trk = slot.track;
      const card = document.createElement('div');
      card.className = 'slot-card draggable-slot';
      card.draggable = true;
      card.title = t.tipDrag;

      card.addEventListener('dragstart', (e) => {
        draggedSlotIdx = idx;
        card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', String(idx)); } catch {}
      });
      card.addEventListener('dragend', () => {
        draggedSlotIdx = null;
        card.classList.remove('dragging');
        slotsGrid.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
      });
      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (draggedSlotIdx !== null && draggedSlotIdx !== idx) {
          card.classList.add('drag-over');
        }
      });
      card.addEventListener('dragleave', () => {
        card.classList.remove('drag-over');
      });
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        card.classList.remove('drag-over');
        if (draggedSlotIdx !== null && draggedSlotIdx !== idx) {
          reorderSlots(draggedSlotIdx, idx);
          draggedSlotIdx = null;
        } else if (e.dataTransfer.files && e.dataTransfer.files.length) {
          loadFilesIntoSlots(e.dataTransfer.files, idx);
        }
      });

      const head = document.createElement('div');
      head.className = 'slot-head';

      const nameWrap = document.createElement('div');
      nameWrap.className = 'slot-name-wrap';

      const grip = document.createElement('span');
      grip.className = 'drag-grip';
      grip.textContent = '⋮⋮';
      grip.title = t.tipDrag;

      const dot = document.createElement('span');
      dot.className = 'slot-dot';
      dot.style.background = slot.color.hex;

      const nameInp = document.createElement('input');
      nameInp.type = 'text';
      nameInp.className = 'slot-name-input';
      nameInp.value = trk.name;
      nameInp.placeholder = `Track #${idx + 1}`;
      nameInp.title = t.tipName;
      nameInp.addEventListener('focus', () => { card.draggable = false; });
      nameInp.addEventListener('blur', () => { card.draggable = true; });
      nameInp.addEventListener('input', () => {
        trk.name = nameInp.value;
        const firstActive = getActiveSlots()[0];
        if (firstActive === slot) {
          syncAutoSummaryName();
        }
      });

      nameWrap.appendChild(grip);
      nameWrap.appendChild(dot);
      nameWrap.appendChild(nameInp);

      const miniBtns = document.createElement('div');
      miniBtns.className = 'slot-mini-btns';

      const revBtn = document.createElement('button');
      revBtn.type = 'button';
      revBtn.className = 'mini-btn';
      revBtn.textContent = '⇄';
      revBtn.title = t.tipRev;
      revBtn.addEventListener('click', () => reverseTrack(idx));

      const randBtn = document.createElement('button');
      randBtn.type = 'button';
      randBtn.className = 'mini-btn';
      randBtn.textContent = '🎲';
      randBtn.title = t.tipRand;
      randBtn.addEventListener('click', () => {
        const others = BASIC_COLORS.filter((c) => c.key !== slot.color.key);
        slot.color = others[Math.floor(Math.random() * others.length)];
        renderSlotsUI();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'mini-btn';
      delBtn.textContent = '×';
      delBtn.title = t.tipDelGpx;
      delBtn.addEventListener('click', () => {
        appState.pois = appState.pois.filter((p) => p.sourceSlot !== idx);
        if (slots.length > 1) {
          slots.splice(idx, 1);
          appState.pois.forEach((p) => { if (p.sourceSlot !== null && p.sourceSlot > idx) p.sourceSlot--; });
        } else {
          slots[0].track = null;
        }
        onTracksChanged();
      });

      miniBtns.appendChild(revBtn);
      miniBtns.appendChild(randBtn);
      miniBtns.appendChild(delBtn);

      head.appendChild(nameWrap);
      head.appendChild(miniBtns);

      const meta = document.createElement('div');
      meta.className = 'slot-meta';
      const durTxt = formatClockHHMM(trk.durationMs, true);
      const timeRangeTxt = trk.hasRealTime
        ? `${formatClockHHMM(trk.rawStartMs)}–${formatClockHHMM(trk.rawEndMs)}`
        : `~${durTxt}`;
      const eleInfo = trk.hasEle ? ` • ↑${Math.round(trk.gain)}m` : '';
      meta.textContent = `#${idx + 1} • ${trk.totalKm.toFixed(1)} km${eleInfo} • ${timeRangeTxt}`;

      const palRow = document.createElement('div');
      palRow.className = 'palette-row';
      BASIC_COLORS.forEach((c) => {
        const sw = document.createElement('button');
        sw.type = 'button';
        sw.className = 'swatch' + (slot.color.key === c.key ? ' active' : '');
        sw.style.background = c.hex;
        sw.title = c.name;
        sw.addEventListener('click', () => {
          slot.color = c;
          renderSlotsUI();
        });
        palRow.appendChild(sw);
      });

      card.appendChild(head);
      card.appendChild(meta);
      card.appendChild(palRow);
      slotsGrid.appendChild(card);
    });

    const addMoreBtn = document.createElement('button');
    addMoreBtn.type = 'button';
    addMoreBtn.className = 'add-slot-btn gpx-add';
    addMoreBtn.innerHTML = `<span>${t.slotAddNext}</span>`;
    addMoreBtn.addEventListener('click', () => {
      fileInput.value = '';
      fileInput.click();
    });
    addMoreBtn.addEventListener('dragover', (e) => e.preventDefault());
    addMoreBtn.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer.files && e.dataTransfer.files.length) {
        loadFilesIntoSlots(e.dataTransfer.files, null);
      }
    });
    slotsGrid.appendChild(addMoreBtn);
  }

  function renderPoisUI() {
    const t = tr();
    const hasTracks = getActiveSlots().length > 0;
    poisGrid.innerHTML = '';

    appState.pois.forEach((poi, idx) => {
      const card = document.createElement('div');
      card.className = 'slot-card';

      const head = document.createElement('div');
      head.className = 'slot-head';

      const nameWrap = document.createElement('div');
      nameWrap.className = 'slot-name-wrap';

      const dot = document.createElement('span');
      dot.className = 'slot-dot';
      dot.style.background = poi.color.hex;

      const nameInp = document.createElement('input');
      nameInp.type = 'text';
      nameInp.className = 'slot-name-input';
      nameInp.value = poi.name;
      nameInp.placeholder = `POI #${idx + 1}`;
      nameInp.title = t.tipName;
      nameInp.addEventListener('input', () => { poi.name = nameInp.value; });

      nameWrap.appendChild(dot);
      nameWrap.appendChild(nameInp);

      const miniBtns = document.createElement('div');
      miniBtns.className = 'slot-mini-btns';

      const moveBtn = document.createElement('button');
      moveBtn.type = 'button';
      moveBtn.className = 'mini-btn' + (mapPickMode === poi.id ? ' active' : '');
      moveBtn.textContent = '🎯';
      moveBtn.title = t.tipMovePoi;
      moveBtn.disabled = !hasTracks;
      moveBtn.addEventListener('click', () => {
        setPickMode(mapPickMode === poi.id ? null : poi.id);
      });

      const randBtn = document.createElement('button');
      randBtn.type = 'button';
      randBtn.className = 'mini-btn';
      randBtn.textContent = '🎲';
      randBtn.title = t.tipRand;
      randBtn.addEventListener('click', () => {
        const others = POI_COLORS.filter((c) => c.key !== poi.color.key);
        poi.color = others[Math.floor(Math.random() * others.length)];
        renderPoisUI();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'mini-btn';
      delBtn.textContent = '×';
      delBtn.title = t.tipDelPoi;
      delBtn.addEventListener('click', () => {
        if (mapPickMode === poi.id) setPickMode(null);
        appState.pois = appState.pois.filter((p) => p.id !== poi.id);
        renderPoisUI();
        updateStatusLine();
        updateResetBtnState();
      });

      miniBtns.appendChild(moveBtn);
      miniBtns.appendChild(randBtn);
      miniBtns.appendChild(delBtn);
      head.appendChild(nameWrap);
      head.appendChild(miniBtns);

      const coordRow = document.createElement('div');
      coordRow.className = 'slot-head';

      const coordInp = document.createElement('input');
      coordInp.type = 'text';
      coordInp.className = 'poi-coord-input';
      coordInp.value = `${poi.lat.toFixed(5)}, ${poi.lon.toFixed(5)}`;
      coordInp.placeholder = '54.3520, 18.6466';
      coordInp.title = t.tipCoord;
      coordInp.addEventListener('change', () => {
        const parsed = parseCoordsText(coordInp.value);
        if (parsed) {
          poi.lat = parsed.lat;
          poi.lon = parsed.lon;
          poi.wx = lonToWorldX(parsed.lon);
          poi.wy = latToWorldY(parsed.lat);
          coordInp.value = `${poi.lat.toFixed(5)}, ${poi.lon.toFixed(5)}`;
          syncPoisWithTracks();
        } else {
          coordInp.value = `${poi.lat.toFixed(5)}, ${poi.lon.toFixed(5)}`;
        }
      });

      const iconSel = document.createElement('select');
      iconSel.className = 'poi-icon-select';
      POI_ICON_KEYS.forEach((key) => {
        const opt = document.createElement('option');
        opt.value = key;
        opt.textContent = t.poiIcons[key];
        if (poi.icon === key) opt.selected = true;
        iconSel.appendChild(opt);
      });
      iconSel.addEventListener('change', () => { poi.icon = iconSel.value; });

      coordRow.appendChild(coordInp);
      coordRow.appendChild(iconSel);

      const palRow = document.createElement('div');
      palRow.className = 'palette-row';
      POI_COLORS.forEach((c) => {
        const sw = document.createElement('button');
        sw.type = 'button';
        sw.className = 'swatch' + (poi.color.key === c.key ? ' active' : '');
        sw.style.background = c.hex;
        sw.title = c.name;
        sw.addEventListener('click', () => {
          poi.color = c;
          renderPoisUI();
        });
        palRow.appendChild(sw);
      });

      card.appendChild(head);
      card.appendChild(coordRow);
      card.appendChild(palRow);
      poisGrid.appendChild(card);
    });

    const addPoiMapBtn = document.createElement('button');
    addPoiMapBtn.type = 'button';
    addPoiMapBtn.className = 'add-slot-btn poi-add' + (mapPickMode === 'add' ? ' active-mode' : '');
    addPoiMapBtn.disabled = !hasTracks;
    addPoiMapBtn.textContent = t.btnAddPoiMap;
    addPoiMapBtn.addEventListener('click', () => {
      if (!getActiveSlots().length) return;
      setPickMode(mapPickMode === 'add' ? null : 'add');
    });
    poisGrid.appendChild(addPoiMapBtn);
  }

  function updateStatusLine() {
    const active = getActiveSlots();
    const t = tr();
    if (!active.length) {
      tracksSummary.textContent = '';
      if (mapPickMode === null && !osmBlockedNotified && !isRecording) {
        statusText.textContent = t.statusInit;
      }
      return;
    }
    const poiTxt = appState.pois.length ? ` • ${appState.pois.length} POI` : '';
    tracksSummary.textContent = t.statusLoaded(active.length, poiTxt, appState.globalMaxKm.toFixed(1), isMultiDayActive());
    if (mapPickMode === null && !osmBlockedNotified && !isRecording) {
      statusText.textContent = '';
    }
  }

  function onTracksChanged() {
    const active = getActiveSlots();
    Renderer.invalidateMapCache();

    if (active.length === 0) {
      appState.pois = [];
      nextPoiId = 1;
      setPickMode(null);
      appState.isPaused = false;
      pausedElapsed = 0;
      lastElapsed = 0;
      summaryNameEditedByUser = false;
      inSummaryName.value = '';
      appState.ui.summaryName = '';
      updateMultiDayAndTimeSyncUI();
      updateResetBtnState();
      updatePauseBtnUI();
      updateTimelineUI(0, getDurationMs());
      dropZone.classList.add('empty-stage');
      dropOverlay.classList.remove('hidden');
      if (sampleBtnOverlay) sampleBtnOverlay.hidden = false;
      updatePlaybackButtonsDisabled();
      renderSlotsUI();
      renderPoisUI();
      updateStatusLine();
      if (rafId) cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    updateMultiDayAndTimeSyncUI();
    syncAutoSummaryName();
    updateResetBtnState();
    dropZone.classList.remove('empty-stage');
    dropOverlay.classList.add('hidden');
    if (sampleBtnOverlay) sampleBtnOverlay.hidden = true;
    updatePlaybackButtonsDisabled();

    recomputeGlobalTimeline();
    renderSlotsUI();
    renderPoisUI();
    startAnimation();
  }

  function resetAllData() {
    if (isRecording) return;
    clearLastExport();
    osmBlockedNotified = false;
    appState.pois = [];
    nextPoiId = 1;
    slots.length = 0;
    slots.push(createSlot(0));
    setPickMode(null);

    tracksCard.classList.remove('collapsed');
    collapseTracksBtn.setAttribute('aria-expanded', 'true');

    onTracksChanged();
  }

  function resetPoisData() {
    if (isRecording) return;
    appState.pois = [];
    nextPoiId = 1;
    if (mapPickMode !== null) setPickMode(null);

    poisCard.classList.remove('collapsed');
    collapsePoisBtn.setAttribute('aria-expanded', 'true');

    renderPoisUI();
    updateStatusLine();
    updateResetBtnState();
    Renderer.invalidateMapCache();
  }

  resetBtn.addEventListener('click', resetAllData);
  resetPoisBtn.addEventListener('click', resetPoisData);

  async function loadFilesIntoSlots(fileList, specificSlotIdx = null) {
    const rawFiles = [...fileList].filter(Boolean);
    const gpxPayloads = [];

    for (const file of rawFiles) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.gpx')) {
        try {
          gpxPayloads.push({ name: file.name, text: await file.text() });
        } catch (err) {
          alert(err.message);
        }
      } else if (lower.endsWith('.zip')) {
        if (typeof JSZip === 'undefined') {
          alert(tr().errZipUnavailable);
          continue;
        }
        try {
          const zip = await JSZip.loadAsync(file);
          const entries = [];
          zip.forEach((relPath, entry) => {
            const baseName = relPath.split('/').pop();
            if (!entry.dir && !relPath.startsWith('__MACOSX') && !baseName.startsWith('._') && baseName.toLowerCase().endsWith('.gpx')) {
              entries.push({ relPath, baseName, entry });
            }
          });
          entries.sort((a, b) => a.relPath.localeCompare(b.relPath, undefined, { numeric: true, sensitivity: 'base' }));
          if (entries.length === 0) {
            alert(tr().errZipEmpty(file.name));
            continue;
          }
          for (const item of entries) {
            gpxPayloads.push({ name: item.baseName, text: await item.entry.async('string') });
          }
        } catch (err) {
          alert(err.message || `ZIP error: ${file.name}`);
        }
      }
    }

    if (!gpxPayloads.length) return;

    for (let i = 0; i < gpxPayloads.length; i++) {
      let targetIdx = (specificSlotIdx !== null && i === 0)
        ? specificSlotIdx
        : slots.findIndex((s) => s.track === null);

      if (targetIdx === -1) {
        slots.push(createSlot(slots.length));
        targetIdx = slots.length - 1;
      }
      try {
        const parsed = parseSingleGPX(gpxPayloads[i].text, gpxPayloads[i].name);
        slots[targetIdx].track = parsed;

        appState.pois = appState.pois.filter((p) => p.sourceSlot !== targetIdx);
        for (const w of parsed.importedWpts) {
          appState.pois.push({
            id: nextPoiId++,
            name: w.name,
            lat: w.lat,
            lon: w.lon,
            wx: lonToWorldX(w.lon),
            wy: latToWorldY(w.lat),
            color: slots[targetIdx].color,
            icon: 'pin',
            sourceSlot: targetIdx,
            trackMatches: []
          });
        }
      } catch (err) {
        alert(err.message);
      }
    }
    osmBlockedNotified = false;
    onTracksChanged();
  }

  function loop(ts) {
    if (!startTime) startTime = ts;
    const dur = getDurationMs();
    const summaryActive = appState.ui.showSummary && getActiveSlots().length > 0;
    let elapsed;

    if (isRecording) {
      if (recLastFrameTs === null) {
        recLastFrameTs = ts;
      } else if (recWarmupFrames > 0) {
        recWarmupFrames--;
        recLastFrameTs = ts;
      } else {
        const rawDt = Math.max(0, ts - recLastFrameTs);
        recLastFrameTs = ts;
        // Ograniczenie kroku dt do 34 ms chroni przed przeskokiem trasy przy ewentualnej przycince enkodera
        recElapsed += Math.min(34, rawDt);
      }
      elapsed = Math.min(dur, recElapsed);
      const pct = Math.min(100, Math.round((elapsed / dur) * 100));
      if (pct !== recLastPct) {
        recLastPct = pct;
        recordBtn.textContent = tr().recProg(pct);
        statusText.textContent = tr().recStatus(pct);
      }
      const stopTarget = dur + (summaryActive ? 150 : 450);
      if (recElapsed >= stopTarget && !recStopScheduled && recRecorder && recRecorder.state === 'recording') {
        recStopScheduled = true;
        recRecorder.stop();
      }
    } else if (appState.isPaused) {
      elapsed = pausedElapsed;
    } else {
      const loopTail = summaryActive ? 250 : 1200;
      elapsed = (ts - startTime) % (dur + loopTail);
    }

    lastElapsed = Math.min(elapsed, dur);
    if (isRecording || !appState.isPaused) {
      updateTimelineUI(lastElapsed, dur);
    }
    Renderer.renderFrame(lastElapsed, appState);
    rafId = requestAnimationFrame(loop);
  }

  function startAnimation() {
    if (rafId) cancelAnimationFrame(rafId);
    appState.isPaused = false;
    pausedElapsed = 0;
    lastElapsed = 0;
    updatePauseBtnUI();
    updateTimelineUI(0, getDurationMs());
    startTime = null;
    rafId = requestAnimationFrame(loop);
  }

  pauseBtn.addEventListener('click', () => {
    if (!getActiveSlots().length || isRecording) return;
    const dur = getDurationMs();
    if (!appState.isPaused) {
      appState.isPaused = true;
      pausedElapsed = lastElapsed;
      updateTimelineUI(pausedElapsed, dur);
    } else {
      appState.isPaused = false;
      if (pausedElapsed >= dur - 20) {
        pausedElapsed = 0;
        lastElapsed = 0;
        startTime = performance.now();
      } else {
        startTime = performance.now() - pausedElapsed;
      }
    }
    updatePauseBtnUI();
  });

  function getCanvasPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      cx: ((clientX - rect.left) / rect.width) * canvas.width,
      cy: ((clientY - rect.top) / rect.height) * canvas.height,
      rect
    };
  }

  canvas.addEventListener('touchstart', (e) => {
    if (isRecording || mapPickMode || appState.currentMapStyle !== 'custom_photo' || !appState.customPhoto.img) return;
    const hit = Renderer.getSummaryHitRect();
    if (!hit || !e.touches || e.touches.length !== 1) return;
    const pt = getCanvasPoint(e.touches[0].clientX, e.touches[0].clientY);
    if (!pt) return;
    if (pt.cx >= hit.x && pt.cx <= hit.x + hit.w && pt.cy >= hit.y && pt.cy <= hit.y + hit.h) {
      e.preventDefault();
    }
  }, { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    if (isRecording || mapPickMode || appState.currentMapStyle !== 'custom_photo' || !appState.customPhoto.img) return;
    const hit = Renderer.getSummaryHitRect();
    if (!hit) return;
    const pt = getCanvasPoint(e.clientX, e.clientY);
    if (!pt) return;
    if (pt.cx >= hit.x && pt.cx <= hit.x + hit.w && pt.cy >= hit.y && pt.cy <= hit.y + hit.h) {
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      if (!appState.isPaused) {
        appState.isPaused = true;
        pausedElapsed = lastElapsed;
        updatePauseBtnUI();
        updateTimelineUI(pausedElapsed, getDurationMs());
      }
      stageSummaryDrag = {
        pointerId: e.pointerId,
        startCardX: hit.x,
        startCardY: hit.y,
        startClientX: e.clientX,
        startClientY: e.clientY
      };
      canvas.style.cursor = 'grabbing';
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (stageSummaryDrag && e.pointerId === stageSummaryDrag.pointerId) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dx = (e.clientX - stageSummaryDrag.startClientX) * (canvas.width / rect.width);
      const dy = (e.clientY - stageSummaryDrag.startClientY) * (canvas.height / rect.height);
      const clamped = Renderer.clampSummaryPixelPos(
        appState,
        stageSummaryDrag.startCardX + dx,
        stageSummaryDrag.startCardY + dy
      );
      if (clamped) {
        appState.customPhoto.summaryPos = { x: clamped.normX, y: clamped.normY };
        Renderer.renderFrame(lastElapsed, appState);
      }
      return;
    }

    if (mapPickMode) {
      canvas.style.cursor = 'crosshair';
      return;
    }
    if (!isRecording && appState.currentMapStyle === 'custom_photo' && appState.customPhoto.img) {
      const hit = Renderer.getSummaryHitRect();
      const pt = hit ? getCanvasPoint(e.clientX, e.clientY) : null;
      const isOver = !!(hit && pt && pt.cx >= hit.x && pt.cx <= hit.x + hit.w && pt.cy >= hit.y && pt.cy <= hit.y + hit.h);
      canvas.style.cursor = isOver ? 'grab' : 'default';
    } else {
      canvas.style.cursor = 'default';
    }
  });

  function onStagePointerUp(e) {
    if (stageSummaryDrag && e.pointerId === stageSummaryDrag.pointerId) {
      stageSummaryDrag = null;
      canvas.style.cursor = mapPickMode ? 'crosshair' : 'default';
    }
  }

  canvas.addEventListener('pointerup', onStagePointerUp);
  canvas.addEventListener('pointercancel', onStagePointerUp);

  canvas.addEventListener('click', (e) => {
    if (!mapPickMode || !getActiveSlots().length) return;
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const { mapY, mapW, mapH } = Renderer.getMapViewport(appState);
    if (cx < 0 || cx > mapW || cy < mapY || cy > mapY + mapH) return;

    const lastCam = Renderer.getLastCam();
    const pxScale = Math.pow(2, lastCam.z) * 256;
    const wx = lastCam.wx + (cx - mapW / 2) / pxScale;
    const wy = lastCam.wy + (cy - (mapY + mapH / 2)) / pxScale;
    const [lon, lat] = worldToLonLat(wx, wy);

    if (mapPickMode === 'add') {
      addPoiItem({ name: `POI #${appState.pois.length + 1}`, lat, lon });
      setPickMode(null);
    } else if (typeof mapPickMode === 'number') {
      const poi = appState.pois.find((p) => p.id === mapPickMode);
      if (poi) {
        poi.lat = lat;
        poi.lon = lon;
        poi.wx = wx;
        poi.wy = wy;
        syncPoisWithTracks();
      }
      setPickMode(null);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!photoEditorBackdrop.hidden) closePhotoEditorModal();
      else if (!helpPopover.hidden) closeHelpPopover();
      else if (faqDrawer.classList.contains('open')) closeFaqDrawer();
      else if (mapPickMode !== null) setPickMode(null);
    }
  });

  inPoiScale.addEventListener('input', () => {
    syncUiFlagsToState();
    const pct = Math.round(appState.ui.poiScale * 100);
    poiScaleVal.textContent = `${pct}%`;
    savePrefs();
  });

  inShowHMax.addEventListener('change', () => { syncUiFlagsToState(); savePrefs(); });
  inShowPoi.addEventListener('change', () => { syncUiFlagsToState(); savePrefs(); });
  inShowPoiLabels.addEventListener('change', () => { syncUiFlagsToState(); savePrefs(); });
  inShowPoiOnElev.addEventListener('change', () => { syncUiFlagsToState(); savePrefs(); });

  inShowSummary.addEventListener('change', () => { syncUiFlagsToState(); savePrefs(); });
  inSummaryName.addEventListener('input', () => {
    summaryNameEditedByUser = true;
    syncUiFlagsToState();
  });
  inSummaryDist.addEventListener('change', () => { syncUiFlagsToState(); savePrefs(); });
  inSummaryGain.addEventListener('change', () => { syncUiFlagsToState(); savePrefs(); });
  inSummaryAvgSpeed.addEventListener('change', () => { syncUiFlagsToState(); savePrefs(); });
  inSummaryTime.addEventListener('change', () => { syncUiFlagsToState(); savePrefs(); });

  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length) loadFilesIntoSlots(e.target.files, null);
    fileInput.value = '';
  });

  slotFileInput.addEventListener('change', (e) => {
    if (e.target.files.length) loadFilesIntoSlots(e.target.files, pendingSlotIndex);
    slotFileInput.value = '';
  });

  dropOverlay.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('dragover', (e) => e.preventDefault());
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length) {
      loadFilesIntoSlots(e.dataTransfer.files, null);
    }
  });

  inMultiDay.addEventListener('change', () => {
    const active = getActiveSlots();
    if (inMultiDay.checked && active.length < 2) {
      inMultiDay.checked = false;
      updateMultiDayAndTimeSyncUI();
      return;
    }
    savedMultiDayPref = inMultiDay.checked;
    savePrefs();
    updateMultiDayAndTimeSyncUI();
    syncAutoSummaryName();
    if (active.length) {
      recomputeGlobalTimeline();
      startAnimation();
    }
  });

  inUseGpxPace.addEventListener('change', () => {
    syncUiFlagsToState();
    savePrefs();
    if (getActiveSlots().length && !appState.isPaused) {
      startAnimation();
    }
  });

  inTimeSync.addEventListener('change', () => {
    savePrefs();
    if (getActiveSlots().length) {
      recomputeGlobalTimeline();
      startAnimation();
    }
  });

  inShowElev.addEventListener('change', () => {
    syncUiFlagsToState();
    savePrefs();
    if (getActiveSlots().length) {
      Renderer.computeOverviewCamera(appState);
      Renderer.preloadTiles(appState);
      if (!appState.isPaused) startAnimation();
      else Renderer.renderFrame(lastElapsed, appState);
    } else {
      Renderer.syncVectorMapVisibility(appState);
    }
  });

  inShowLegend.addEventListener('change', () => {
    syncUiFlagsToState();
    savePrefs();
    if (getActiveSlots().length) {
      Renderer.computeOverviewCamera(appState);
      Renderer.preloadTiles(appState);
      if (!appState.isPaused) startAnimation();
      else Renderer.renderFrame(lastElapsed, appState);
    } else {
      Renderer.syncVectorMapVisibility(appState);
    }
  });

  aspectTiles.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isRecording) return;
      applyAspectRatio(btn.dataset.aspect, true);
    });
  });

  inDuration.addEventListener('input', () => {
    const v = parseFloat(inDuration.value);
    if (!isNaN(v) && v >= 1 && v <= 300) {
      savePrefs();
      if (appState.isPaused || !getActiveSlots().length) {
        const dur = getDurationMs();
        pausedElapsed = Math.min(pausedElapsed, dur);
        lastElapsed = Math.min(lastElapsed, dur);
        updateTimelineUI(lastElapsed, dur);
      }
    }
  });

  inDuration.addEventListener('change', () => {
    let v = parseFloat(inDuration.value);
    if (isNaN(v) || v < 1) v = 1;
    if (v > 300) v = 300;
    inDuration.value = String(Math.round(v));
    savePrefs();

    const dur = getDurationMs();
    if (getActiveSlots().length) {
      if (appState.isPaused) {
        pausedElapsed = Math.min(pausedElapsed, dur);
        lastElapsed = pausedElapsed;
        updateTimelineUI(lastElapsed, dur);
        Renderer.renderFrame(lastElapsed, appState);
      } else {
        startAnimation();
      }
    } else {
      updateTimelineUI(0, dur);
    }
  });

  recordBtn.addEventListener('click', async () => {
    if (!getActiveSlots().length || isRecording) return;
    setPickMode(null);
    clearLastExport();

    appState.isPaused = false;
    updatePauseBtnUI();

    const t = tr();
    isRecording = true;
    updatePlaybackButtonsDisabled();
    setAspectTilesDisabled(true);
    setMapPillsDisabled(true);
    setSampleButtonsLoading(isLoadingSample);
    updateResetBtnState();
    recordBtn.textContent = t.recFetch;
    statusText.textContent = t.recPrep;

    await Promise.race([
      Renderer.preloadTiles(appState),
      new Promise((res) => setTimeout(res, 8000))
    ]);

    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    // Rozgrzanie warstw rysowania (ślad, wykres, znak wodny, fonty, plakietka) przed włączeniem nagrywania
    const dur = getDurationMs();
    Renderer.renderFrame(Math.round(dur * 0.96), appState);
    await new Promise((r) => requestAnimationFrame(r));

    pausedElapsed = 0;
    lastElapsed = 0;
    updateTimelineUI(0, dur);
    Renderer.renderFrame(0, appState);
    await new Promise((r) => requestAnimationFrame(r));
    if (MAP_PROVIDERS[appState.currentMapStyle]?.isVector) {
      await new Promise((r) => setTimeout(r, 80));
      Renderer.renderFrame(0, appState);
      await new Promise((r) => requestAnimationFrame(r));
    }

    const mimeCandidates = [
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm'
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';

    // Jednorazowe rozgrzanie enkodera wideo dla danego formatu i rozdzielczości,
    // żeby pierwsze generowanie nie ucinało początkowych sekund animacji
    const recSig = `${mimeType}|${canvas.width}x${canvas.height}`;
    if (lastWarmedRecorderSig !== recSig) {
      try {
        const warmStream = canvas.captureStream(60);
        const warmRec = new MediaRecorder(warmStream, mimeType ? { mimeType, videoBitsPerSecond: 7000000 } : {});
        let warmDone = false;
        await new Promise((resolve) => {
          const finishWarm = () => {
            if (warmDone) return;
            warmDone = true;
            try { warmStream.getTracks().forEach((track) => track.stop()); } catch {}
            resolve();
          };
          const maxTimer = setTimeout(finishWarm, 4500);
          warmRec.onstop = () => { clearTimeout(maxTimer); finishWarm(); };
          warmRec.onerror = () => { clearTimeout(maxTimer); finishWarm(); };
          warmRec.start();
          setTimeout(() => {
            if (warmRec.state === 'recording') {
              try { warmRec.stop(); } catch { clearTimeout(maxTimer); finishWarm(); }
            } else {
              clearTimeout(maxTimer);
              finishWarm();
            }
          }, 420);
        });
        lastWarmedRecorderSig = recSig;
      } catch {}
      Renderer.renderFrame(0, appState);
      await new Promise((r) => requestAnimationFrame(r));
    }

    const stream = canvas.captureStream(60);
    Renderer.renderFrame(0, appState);
    await new Promise((r) => requestAnimationFrame(r));

    const recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 7000000 } : {});
    const chunks = [];
    recRecorder = recorder;
    recStopScheduled = false;
    recLastPct = -1;
    recElapsed = 0;
    recLastFrameTs = null;
    recWarmupFrames = 12;

    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    recorder.onstop = () => {
      isRecording = false;
      recRecorder = null;
      recStopScheduled = false;
      try { stream.getTracks().forEach((track) => track.stop()); } catch {}

      const finalMime = mimeType || 'video/webm';
      const blob = new Blob(chunks, { type: finalMime });
      const url = URL.createObjectURL(blob);
      const filename = `gpx-alive-animation.${ext}`;
      const formatLabel = ext.toUpperCase();

      lastExport = { url, blob, ext, formatLabel, filename };
      triggerExportDownload(lastExport);
      updateExportResultUI();

      updatePlaybackButtonsDisabled();
      setAspectTilesDisabled(false);
      setMapPillsDisabled(false);
      setSampleButtonsLoading(isLoadingSample);
      updateResetBtnState();
      recordBtn.textContent = tr().btnGenerate;
      updateStatusLine();
      startAnimation();
    };

    recorder.start();
    startTime = null;
    rafId = requestAnimationFrame(loop);
  });

  if (window.GPXInfoPanels) {
    window.GPXInfoPanels.init(tr);
  }
  restoreSavedPrefs();
  syncUiFlagsToState();
  updateTimelineUI(0, getDurationMs());
  applyLanguage(currentLang, false);
})();
