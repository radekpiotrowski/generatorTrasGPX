const DARK_MODE_STYLE = {
  version: 8,
  name: 'Dark Mode',
  sources: {
    openmaptiles: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet'
    }
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#182028' } },
    {
      id: 'landuse_urban', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse',
      filter: ['in', 'class', 'residential', 'commercial', 'industrial', 'retail', 'suburb', 'neighbourhood'],
      paint: { 'fill-color': '#2b3438', 'fill-opacity': 0.9 }
    },
    {
      id: 'landcover_grass_wood', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover',
      filter: ['in', 'class', 'grass', 'wood', 'wetland', 'farmland'],
      paint: { 'fill-color': '#3e4b3c', 'fill-opacity': 0.85 }
    },
    {
      id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park',
      paint: { 'fill-color': '#495742', 'fill-opacity': 0.78 }
    },
    {
      id: 'landuse_green', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse',
      filter: ['in', 'class', 'park', 'grass', 'cemetery', 'recreation_ground', 'pitch', 'stadium'],
      paint: { 'fill-color': '#495742', 'fill-opacity': 0.82 }
    },
    {
      id: 'landuse_rail_yard', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse',
      filter: ['==', 'class', 'railway'],
      paint: { 'fill-color': '#232c3b', 'fill-opacity': 0.95 }
    },
    {
      id: 'aeroway_area', type: 'fill', source: 'openmaptiles', 'source-layer': 'aeroway',
      paint: { 'fill-color': '#222a34' }
    },
    {
      id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water',
      paint: { 'fill-color': '#162432' }
    },
    {
      id: 'waterway', type: 'line', source: 'openmaptiles', 'source-layer': 'waterway',
      paint: { 'line-color': '#21364a', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.8, 15, 3] }
    },
    {
      id: 'road_casing_dark', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
      filter: ['all', ['!=', 'class', 'rail'], ['!=', 'class', 'transit'], ['!=', 'class', 'ferry']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#0f141d',
        'line-width': [
          'interpolate', ['linear'], ['zoom'],
          8, 1,
          13, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 5.5, ['secondary', 'tertiary'], 4, 2.2],
          17, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 14, ['secondary', 'tertiary'], 9, 4.5]
        ]
      }
    },
    {
      id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building',
      paint: { 'fill-color': '#3e444a', 'fill-outline-color': '#1e242b', 'fill-opacity': 0.88 }
    },
    {
      id: 'road_gold_lines', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
      filter: ['all', ['!=', 'class', 'rail'], ['!=', 'class', 'transit'], ['!=', 'class', 'ferry'], ['!=', 'brunnel', 'bridge']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': [
          'match', ['get', 'class'],
          ['path', 'track'], '#968f42',
          ['minor', 'service'], '#8f8a48',
          ['secondary', 'tertiary'], '#ada34c',
          '#c49a5c'
        ],
        'line-width': [
          'interpolate', ['linear'], ['zoom'],
          8, 0.5,
          14, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 2.2, 1.1],
          17, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 3.2, 1.5]
        ],
        'line-opacity': 0.85
      }
    },
    {
      id: 'railway_lines', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
      filter: ['in', 'class', 'rail', 'transit'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#5d7c9c',
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 16, 4.5],
        'line-opacity': 0.45
      }
    },
    {
      id: 'bridge_copper', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
      filter: ['all', ['==', 'brunnel', 'bridge'], ['!=', 'class', 'rail']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#c98e68',
        'line-width': [
          'interpolate', ['linear'], ['zoom'],
          10, 2,
          15, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 10, 5],
          17, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 16, 8]
        ],
        'line-opacity': 0.48
      }
    },
    {
      id: 'admin_boundary', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary',
      filter: ['<=', 'admin_level', 4],
      paint: { 'line-color': '#64748b', 'line-width': 1, 'line-dasharray': [3, 2], 'line-opacity': 0.45 }
    }
  ]
};

window.MAP_PROVIDERS = {
  osm: {
    label: { en: 'OpenStreetMap', pl: 'OpenStreetMap' },
    attr: '© OpenStreetMap contributors',
    maxZ: 18,
    url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
  },
  dark_mode: {
    label: { en: 'Dark Mode', pl: 'Dark Mode' },
    attr: '© OpenFreeMap • OpenMapTiles • OpenStreetMap',
    maxZ: 18,
    isVector: true,
    darkAttr: true,
    style: DARK_MODE_STYLE
  },
  ofm_bright: {
    label: { en: 'OpenFreeMap Bright', pl: 'OpenFreeMap Bright' },
    attr: '© OpenFreeMap • OpenMapTiles • OpenStreetMap',
    maxZ: 18,
    isVector: true,
    style: 'https://tiles.openfreemap.org/styles/bright'
  },
  protomaps_light: {
    label: { en: 'Light Basemap Map', pl: 'Light Basemap Map' },
    attr: '© Protomaps • © OpenStreetMap',
    maxZ: 18,
    isVector: true,
    style: 'https://api.protomaps.com/styles/v5/light/en.json?key=e94e094e8690175a'
  },
  stamen_watercolor: {
    label: { en: 'Stamen Watercolor Map', pl: 'Stamen Watercolor Map' },
    attr: '© Stadia Maps • © Stamen Design • © OpenStreetMap',
    maxZ: 16,
    url: (z, x, y) => `https://tiles.stadiamaps.com/tiles/stamen_watercolor/${z}/${x}/${y}.jpg?api_key=e694343e-b92c-4627-a82c-2016d324d6ff`
  },
  maptiler_aquarelle: {
    label: { en: 'Aquarelle map', pl: 'Aquarelle map' },
    attr: '© MapTiler • © OpenStreetMap',
    maxZ: 18,
    isVector: true,
    style: 'https://api.maptiler.com/maps/aquarelle-v4/style.json?key=OUqiy8SKd1Zc5OWRiihp'
  },
  topo_relief: {
    label: { en: 'Topo 3D (Relief)', pl: 'Topo 3D (Relief)' },
    attr: '© OpenTopoMap • Esri World Hillshade',
    maxZ: 17,
    url: (z, x, y) => `https://a.tile.opentopomap.org/${z}/${x}/${y}.png`,
    overlayUrl: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/${z}/${y}/${x}`
  },
  cyclosm: {
    label: { en: 'CyclOSM (Cycling)', pl: 'CyclOSM (Rowerowa)' },
    attr: '© OpenStreetMap contributors • CyclOSM',
    maxZ: 18,
    url: (z, x, y) => `https://a.tile-cyclosm.openstreetmap.fr/cyclosm/${z}/${x}/${y}.png`
  },
  opentopo: {
    label: { en: 'OpenTopoMap', pl: 'OpenTopoMap' },
    attr: '© OpenStreetMap contributors • OpenTopoMap',
    maxZ: 17,
    url: (z, x, y) => `https://a.tile.opentopomap.org/${z}/${x}/${y}.png`
  },
  esri_topo: {
    label: { en: 'Topo (ArcGIS)', pl: 'Topo (ArcGIS)' },
    attr: 'Tiles © Esri & OpenStreetMap contributors',
    maxZ: 18,
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`
  },
  esri_street: {
    label: { en: 'Streets (ArcGIS)', pl: 'Uliczna (ArcGIS)' },
    attr: 'Tiles © Esri & OpenStreetMap contributors',
    maxZ: 18,
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`
  },
  esri_sat: {
    label: { en: 'Satellite (Esri)', pl: 'Satelita (Esri)' },
    attr: 'Tiles © Esri',
    maxZ: 18,
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`
  }
};
