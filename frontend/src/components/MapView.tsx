import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Compass,
  Crosshair,
  Maximize2,
  PanelLeftOpen,
  Store,
  X,
} from 'lucide-react';
import wemapgl from 'wemap-gl-js';
import 'wemap-gl-js/dist/wemap-gl.css';
import { getInternalAuthHeaders } from '../internalAuth';
import type {
  BasemapStyle,
  ChatOverlay,
  LayerVisibility,
  Map3DSettings,
  PopulationMetric,
} from '../types';

interface MapViewProps {
  apiUrl: string;
  wemapToken: string;
  basemapStyle: BasemapStyle;
  onChangeBasemap: (s: BasemapStyle) => void;
  sidebarOpen: boolean;
  onOpenSidebar: () => void;
  layers: LayerVisibility;
  mode3D: Map3DSettings;
  onChangeMode3D: (next: Map3DSettings) => void;
  onToggle3D: () => void;
  populationMetric: PopulationMetric;
  populationOpacity: number;
  poiCategory: string;
  companyIndustry: string;
  companySearch: string;
  selectedWardId: number | null;
  onSelectWard: (osmId: number | null) => void;
  flyToCoords: { lng: number; lat: number; zoom: number; pitch?: number; bearing?: number; ts: number } | null;
  fitBoundsRequest: { bounds: [[number, number], [number, number]]; ts: number } | null;
  chatOverlays: ChatOverlay[];
  onClearChatOverlays: () => void;
  onFlyPreset: (preset: 'province' | 'hoalu' | 'namdinh' | 'phuly' | 'trangan') => void;
  resetSignal: number;
}

function overlaysToFeatureCollection(overlays: ChatOverlay[]) {
  const features: any[] = [];
  for (const ov of overlays || []) {
    if (ov.kind === 'catchment' && ov.geometry) {
      features.push({
        type: 'Feature',
        properties: { kind: 'catchment', label: ov.label },
        geometry: ov.geometry,
      });
      if (ov.center) {
        features.push({
          type: 'Feature',
          properties: { kind: 'pin', color: '#059669', label: ov.label },
          geometry: { type: 'Point', coordinates: [ov.center.lng, ov.center.lat] },
        });
      }
    } else if (ov.kind === 'distance' && ov.geometry) {
      features.push({
        type: 'Feature',
        properties: { kind: 'distance', label: ov.label },
        geometry: ov.geometry,
      });
      if (ov.origin) {
        features.push({
          type: 'Feature',
          properties: { kind: 'pin', color: '#2563eb', label: ov.origin.name },
          geometry: { type: 'Point', coordinates: [ov.origin.lng, ov.origin.lat] },
        });
      }
      if (ov.destination) {
        features.push({
          type: 'Feature',
          properties: { kind: 'pin', color: '#dc2626', label: ov.destination.name },
          geometry: { type: 'Point', coordinates: [ov.destination.lng, ov.destination.lat] },
        });
      }
      if (ov.origin && ov.destination) {
        features.push({
          type: 'Feature',
          properties: { kind: 'midlabel', label: ov.label },
          geometry: {
            type: 'Point',
            coordinates: [
              (ov.origin.lng + ov.destination.lng) / 2,
              (ov.origin.lat + ov.destination.lat) / 2,
            ],
          },
        });
      }
    }
  }
  return { type: 'FeatureCollection', features };
}

const OFFLINE_STYLE = {
  version: 8,
  sources: {},
  layers: [
    {
      id: 'offline-bg',
      type: 'background',
      paint: { 'background-color': '#eef2f7' },
    },
  ],
};

const SATELLITE_STYLE = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    'esri-imagery': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    },
    'esri-labels': {
      type: 'raster',
      tiles: [
        'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 19,
    },
  },
  layers: [
    {
      id: 'satellite-bg',
      type: 'background',
      paint: { 'background-color': '#0b1526' },
    },
    {
      id: 'esri-imagery-layer',
      type: 'raster',
      source: 'esri-imagery',
      minzoom: 0,
      maxzoom: 22,
    },
    {
      id: 'esri-labels-layer',
      type: 'raster',
      source: 'esri-labels',
      minzoom: 0,
      maxzoom: 22,
      paint: { 'raster-opacity': 0.9 },
    },
  ],
};

const ROAD_CLASS_LABEL: Record<string, string> = {
  arterial_major: 'Cao tốc / Quốc lộ chính',
  arterial: 'Đường chính / Tỉnh lộ',
  collector: 'Đường liên khu vực',
  street: 'Đường phố / Dân cư',
  alley: 'Ngõ ngách / Đường nội bộ',
  other: 'Đường khác',
};

const SURFACE_LABEL: Record<string, string> = {
  asphalt: 'Nhựa (asphalt)',
  concrete: 'Bê tông (concrete)',
  paved: 'Đã trải mặt (paved)',
  unpaved: 'Chưa trải nhựa',
  gravel: 'Đá dăm',
  dirt: 'Đường đất',
  ground: 'Đường đất',
};

function hasValidToken(token: string) {
  return Boolean(token && token.trim() && token !== 'YOUR_WEMAP_ACCESS_TOKEN');
}

function escapeHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeHref(url: unknown): string | null {
  const s = String(url ?? '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(s)) return `https://${s}`;
  return null;
}

function sliderBg(value: number, min: number, max: number) {
  const pct = ((value - min) / (max - min)) * 100;
  return `linear-gradient(90deg, #2563eb 0%, #2563eb ${pct}%, #e2e8f0 ${pct}%, #e2e8f0 100%)`;
}

function getPopulationColorExpr(metric: PopulationMetric) {
  if (metric === 'rwi_mean') {
    return [
      'interpolate',
      ['linear'],
      ['coalesce', ['get', 'rwi_mean'], 0],
      0.0, '#fef9c3',
      0.3, '#fde047',
      0.5, '#fb923c',
      0.7, '#ea580c',
      0.9, '#b91c1c',
      1.1, '#7f1d1d',
    ];
  }
  if (metric === 'digital_score') {
    return [
      'interpolate',
      ['linear'],
      ['coalesce', ['get', 'digital_score'], 0],
      10, '#f5f3ff',
      30, '#ddd6fe',
      45, '#a78bfa',
      60, '#7c3aed',
      75, '#5b21b6',
      95, '#2e1065',
    ];
  }
  if (metric === 'pop_growth_25_30_pct') {
    return [
      'interpolate',
      ['linear'],
      ['coalesce', ['get', 'pop_growth_25_30_pct'], 2.5],
      2.5, '#f0fdfa',
      2.62, '#99f6e4',
      2.75, '#2dd4bf',
      2.9, '#0d9488',
      3.1, '#0f766e',
      3.45, '#134e4a',
    ];
  }
  if (metric === 'lc_built_pct') {
    return [
      'interpolate',
      ['linear'],
      ['coalesce', ['get', 'lc_built_pct'], 0],
      0, '#f1f5f9',
      10, '#cbd5e1',
      20, '#94a3b8',
      32, '#475569',
      45, '#1e293b',
      60, '#020617',
    ];
  }
  if (metric === 'ntl_mean_2025') {
    return [
      'interpolate',
      ['linear'],
      ['coalesce', ['get', 'ntl_mean_2025'], 0],
      0, '#0f172a',
      2, '#1e3a8a',
      6, '#7c3aed',
      12, '#f59e0b',
      18, '#fbbf24',
      25, '#fef08a',
    ];
  }
  if (metric === 'ntl_growth_22_25_pct') {
    return [
      'interpolate',
      ['linear'],
      ['coalesce', ['get', 'ntl_growth_22_25_pct'], 0],
      -10, '#dc2626',
      0, '#f1f5f9',
      15, '#fde047',
      30, '#f97316',
      55, '#c2410c',
      95, '#7c2d12',
    ];
  }
  return metric === 'population'
    ? [
        'interpolate',
        ['linear'],
        ['coalesce', ['get', 'population'], 0],
        0, '#eff6ff',
        20000, '#bfdbfe',
        40000, '#60a5fa',
        70000, '#2563eb',
        110000, '#1e40af',
        160000, '#1e1b4b',
      ]
    : [
        'interpolate',
        ['linear'],
        ['coalesce', ['get', 'population_density'], 0],
        0, '#f0fdf4',
        800, '#bbf7d0',
        2000, '#4ade80',
        5000, '#16a34a',
        12000, '#166534',
        25000, '#052e16',
      ];
}

function getPopulationHeightExpr(metric: PopulationMetric, scale: number) {
  const propExpr =
    metric === 'rwi_mean'
      ? [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'rwi_mean'], 0],
          0.0, 400 * scale,
          0.3, 4500 * scale,
          0.55, 9500 * scale,
          0.8, 15500 * scale,
          1.1, 22000 * scale,
        ]
      : metric === 'digital_score'
      ? [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'digital_score'], 0],
          0, 300 * scale,
          40, 6000 * scale,
          65, 13000 * scale,
          95, 22000 * scale,
        ]
      : metric === 'pop_growth_25_30_pct'
      ? [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'pop_growth_25_30_pct'], 2.5],
          2.45, 500 * scale,
          2.7, 7000 * scale,
          2.95, 14500 * scale,
          3.45, 22500 * scale,
        ]
      : metric === 'lc_built_pct'
      ? [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'lc_built_pct'], 0],
          0, 200 * scale,
          20, 6000 * scale,
          40, 14000 * scale,
          60, 22000 * scale,
        ]
      : metric === 'ntl_mean_2025'
      ? [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'ntl_mean_2025'], 0],
          0, 200 * scale,
          5, 5500 * scale,
          12, 13000 * scale,
          25, 23000 * scale,
        ]
      : metric === 'ntl_growth_22_25_pct'
      ? [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'ntl_growth_22_25_pct'], 0],
          -10, 200 * scale,
          0, 2500 * scale,
          30, 11500 * scale,
          95, 23000 * scale,
        ]
      : metric === 'population'
      ? [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'population'], 0],
          0, 0,
          20000, 2200 * scale,
          40000, 5200 * scale,
          70000, 9500 * scale,
          120000, 15500 * scale,
          190000, 23000 * scale,
        ]
      : [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'population_density'], 0],
          0, 0,
          800, 1800 * scale,
          2000, 4800 * scale,
          5000, 10000 * scale,
          12000, 17000 * scale,
          25000, 24000 * scale,
        ];

  return ['interpolate', ['linear'], ['zoom'], 8, propExpr, 11.6, propExpr, 12.8, 0];
}

export default function MapView({
  apiUrl,
  wemapToken,
  basemapStyle,
  onChangeBasemap,
  sidebarOpen,
  onOpenSidebar,
  layers,
  mode3D,
  onChangeMode3D,
  onToggle3D,
  populationMetric,
  populationOpacity,
  poiCategory,
  companyIndustry,
  companySearch,
  selectedWardId,
  onSelectWard,
  flyToCoords,
  fitBoundsRequest,
  chatOverlays,
  onClearChatOverlays,
  onFlyPreset,
  resetSignal,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const popupRef = useRef<any>(null);
  const provinceBoundsRef = useRef<[[number, number], [number, number]] | null>(null);
  const cameraRef = useRef<{ center: [number, number]; zoom: number; pitch: number; bearing: number } | null>(null);
  const [styleLoaded, setStyleLoaded] = useState(false);
  const [tokenError, setTokenError] = useState(false);
  const [panel3DOpen, setPanel3DOpen] = useState(true);
  const [internalStoresGeo, setInternalStoresGeo] = useState<any>(null);
  const [showInternalStores, setShowInternalStores] = useState(true);
  const [tradeMode, setTradeMode] = useState(false);
  const [tradeRadius, setTradeRadius] = useState(3);
  const [tradePoiCat, setTradePoiCat] = useState('all');
  const [tradeCenter, setTradeCenter] = useState<{ lng: number; lat: number } | null>(null);
  const [tradeLoading, setTradeLoading] = useState(false);
  const [tradeData, setTradeData] = useState<any>(null);
  const [pinnedSiteA, setPinnedSiteA] = useState<any>(null);
  const tradeModeRef = useRef(tradeMode);
  tradeModeRef.current = tradeMode;

  const layersRef = useRef(layers);
  layersRef.current = layers;
  const mode3DRef = useRef(mode3D);
  mode3DRef.current = mode3D;
  const popMetricRef = useRef(populationMetric);
  popMetricRef.current = populationMetric;
  const popOpacityRef = useRef(populationOpacity);
  popOpacityRef.current = populationOpacity;
  const prev3DEnabledRef = useRef(mode3D.enabled);
  const onSelectWardRef = useRef(onSelectWard);
  onSelectWardRef.current = onSelectWard;
  const poiCategoryRef = useRef(poiCategory);
  poiCategoryRef.current = poiCategory;
  const selectedWardRef = useRef(selectedWardId);
  selectedWardRef.current = selectedWardId;
  const companyIndustryRef = useRef(companyIndustry);
  companyIndustryRef.current = companyIndustry;
  const companySearchRef = useRef(companySearch);
  companySearchRef.current = companySearch;
  const chatOverlaysRef = useRef(chatOverlays);
  chatOverlaysRef.current = chatOverlays;

  useEffect(() => {
    if (mode3D.enabled) setPanel3DOpen(true);
  }, [mode3D.enabled]);

  // Initialize WeMap SDK map instance (re-initializes cleanly when switching basemap style)
  useEffect(() => {
    if (!containerRef.current) return;
    setStyleLoaded(false);
    setTokenError(false);

    const useSatellite = basemapStyle === 'satellite';
    const useWeMapStyle = !useSatellite && hasValidToken(wemapToken);
    const savedCam = cameraRef.current;
    const map = new (wemapgl as any).Map({
      container: containerRef.current,
      accessToken: useWeMapStyle ? wemapToken : 'placeholder',
      style: useSatellite
        ? SATELLITE_STYLE
        : useWeMapStyle
          ? `wemap://${basemapStyle}/style.json`
          : OFFLINE_STYLE,
      center: savedCam ? savedCam.center : [106.02, 20.32],
      zoom: savedCam ? savedCam.zoom : 9.2,
      pitch: savedCam ? savedCam.pitch : mode3DRef.current.enabled ? mode3DRef.current.pitch : 0,
      bearing: savedCam ? savedCam.bearing : mode3DRef.current.enabled ? -18 : 0,
      maxPitch: 80,
      antialias: true,
    });

    map.addControl(new (wemapgl as any).NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new (wemapgl as any).ScaleControl({ unit: 'metric' }), 'bottom-left');
    mapRef.current = map;

    let needsInitialFit = false;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width === 0 || rect.height === 0) return;
      map.resize();
      if (needsInitialFit && provinceBoundsRef.current) {
        needsInitialFit = false;
        map.fitBounds(provinceBoundsRef.current, { padding: 36, duration: 0 });
      }
    });
    ro.observe(containerRef.current);

    map.on('moveend', () => {
      const c = map.getCenter();
      cameraRef.current = {
        center: [c.lng, c.lat],
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      };
    });

    map.on('error', (e: any) => {
      if (useWeMapStyle && e?.error?.message?.toLowerCase().includes('token')) {
        setTokenError(true);
        map.setStyle(OFFLINE_STYLE);
      }
    });

    map.on('style.load', async () => {
      const compParams = new URLSearchParams();
      if (companyIndustryRef.current !== 'all') compParams.set('industry', companyIndustryRef.current);
      if (selectedWardRef.current) compParams.set('ward_osm_id', String(selectedWardRef.current));
      if (companySearchRef.current.trim()) compParams.set('q', companySearchRef.current.trim());

      const [provRes, wardsRes, compRes, rwiRes, landUseRes, connRes, cellRes, coastalRes, maritimeRes, oceanRes] = await Promise.all([
        fetch(`${apiUrl}/api/layers/province`).then((r) => r.json()),
        fetch(`${apiUrl}/api/layers/wards`).then((r) => r.json()),
        fetch(`${apiUrl}/api/layers/companies?${compParams.toString()}`).then((r) => r.json()),
        fetch(`${apiUrl}/api/layers/rwi`).then((r) => r.json()).catch(() => ({ type: 'FeatureCollection', features: [] })),
        fetch(`${apiUrl}/api/layers/landuse`).then((r) => r.json()).catch(() => ({ type: 'FeatureCollection', features: [] })),
        fetch(`${apiUrl}/api/layers/connectivity?type=mobile`).then((r) => r.json()).catch(() => ({ type: 'FeatureCollection', features: [] })),
        fetch(`${apiUrl}/api/layers/cell-towers`).then((r) => r.json()).catch(() => ({ type: 'FeatureCollection', features: [] })),
        fetch(`${apiUrl}/api/layers/coastal`).then((r) => r.json()).catch(() => ({ type: 'FeatureCollection', features: [] })),
        fetch(`${apiUrl}/api/layers/maritime-traffic?minHours=2`).then((r) => r.json()).catch(() => ({ type: 'FeatureCollection', features: [] })),
        fetch(`${apiUrl}/api/layers/ocean`).then((r) => r.json()).catch(() => ({ type: 'FeatureCollection', features: [] })),
      ]);

      if (!map.getSource('nb-wards')) {
        map.addSource('nb-wards', { type: 'geojson', data: wardsRes });
      }
      if (!map.getSource('nb-rwi')) {
        map.addSource('nb-rwi', { type: 'geojson', data: rwiRes });
      }
      if (!map.getSource('nb-landuse')) {
        map.addSource('nb-landuse', { type: 'geojson', data: landUseRes });
      }
      if (!map.getSource('nb-connectivity')) {
        map.addSource('nb-connectivity', { type: 'geojson', data: connRes });
      }
      if (!map.getSource('nb-cell-towers')) {
        map.addSource('nb-cell-towers', { type: 'geojson', data: cellRes });
      }
      if (!map.getSource('nb-coastal')) {
        map.addSource('nb-coastal', { type: 'geojson', data: coastalRes });
      }
      if (!map.getSource('nb-maritime-traffic')) {
        map.addSource('nb-maritime-traffic', { type: 'geojson', data: maritimeRes });
      }
      if (!map.getSource('nb-ocean')) {
        map.addSource('nb-ocean', { type: 'geojson', data: oceanRes });
      }
      if (!map.getSource('nb-nightlights')) {
        map.addSource('nb-nightlights', {
          type: 'vector',
          tiles: [`${apiUrl}/api/tiles/nightlights/{z}/{x}/{y}.pbf`],
          minzoom: 7,
          maxzoom: 14,
        });
      }
      if (!map.getSource('nb-province')) {
        map.addSource('nb-province', { type: 'geojson', data: provRes });
      }
      if (!map.getSource('nb-roads')) {
        map.addSource('nb-roads', {
          type: 'vector',
          tiles: [`${apiUrl}/api/tiles/roads/{z}/{x}/{y}.pbf`],
          minzoom: 8,
          maxzoom: 16,
        });
      }
      if (!map.getSource('nb-pois')) {
        map.addSource('nb-pois', {
          type: 'vector',
          tiles: [`${apiUrl}/api/tiles/pois/{z}/{x}/{y}.pbf`],
          minzoom: 9,
          maxzoom: 16,
        });
      }
      if (!map.getSource('nb-buildings')) {
        map.addSource('nb-buildings', {
          type: 'vector',
          tiles: [`${apiUrl}/api/tiles/buildings/{z}/{x}/{y}.pbf`],
          minzoom: 12,
          maxzoom: 16,
        });
      }
      if (!map.getSource('nb-companies')) {
        map.addSource('nb-companies', {
          type: 'geojson',
          data: compRes,
          cluster: true,
          clusterMaxZoom: 13,
          clusterRadius: 42,
        });
      }
      if (!map.getSource('nb-terrain-dem')) {
        try {
          map.addSource('nb-terrain-dem', {
            type: 'raster-dem',
            tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
            tileSize: 256,
            maxzoom: 15,
            encoding: 'terrarium',
          });
        } catch {
          // Ignore if terrain DEM is unsupported by fallback style
        }
      }

      const show3DPop =
        layersRef.current.population &&
        mode3DRef.current.enabled &&
        mode3DRef.current.populationExtrusion;

      // Insert flat choropleth BELOW basemap symbol layers so WeMap landmark/city/street names remain crisp
      const firstSymbolId = map
        .getStyle()
        ?.layers?.find((l: any) => l.type === 'symbol')?.id;

      // Layer 5 (2D): Population / density / RWI / Digital / Growth / Built-up choropleth
      map.addLayer(
        {
          id: 'layer-population-fill',
          type: 'fill',
          source: 'nb-wards',
          paint: {
            'fill-color': getPopulationColorExpr(popMetricRef.current),
            'fill-opacity': popOpacityRef.current,
          },
          layout: {
            visibility: layersRef.current.population && !show3DPop ? 'visible' : 'none',
          },
        },
        firstSymbolId
      );

      // Ookla 2026-Q3 Mobile Speedtest tile grid overlay
      map.addLayer({
        id: 'layer-connectivity-fill',
        type: 'fill',
        source: 'nb-connectivity',
        paint: {
          'fill-color': [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'dl_mbps'], 0],
            15, '#ef4444',
            60, '#f59e0b',
            120, '#10b981',
            220, '#2563eb',
            350, '#4f46e5',
          ],
          'fill-opacity': 0.58,
          'fill-outline-color': 'rgba(255,255,255,0.22)',
        },
        layout: {
          visibility: layersRef.current.connectivity ? 'visible' : 'none',
        },
      });

      // NASA VIIRS Black Marble (VNP46A4 v002) 500m Nighttime Lights MVT overlay
      map.addLayer({
        id: 'layer-nightlights-fill',
        type: 'fill',
        source: 'nb-nightlights',
        'source-layer': 'nightlights',
        paint: {
          'fill-color': [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'rad_2025'], 0],
            0.4, '#1e3a8a',
            2, '#4338ca',
            5, '#a855f7',
            12, '#f59e0b',
            25, '#facc15',
            50, '#fef08a',
          ],
          'fill-opacity': [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'rad_2025'], 0],
            0.4, 0.35,
            3, 0.62,
            15, 0.82,
            50, 0.92,
          ],
        },
        layout: {
          visibility: layersRef.current.nightlights ? 'visible' : 'none',
        },
      });

      // Overture Maps Land Use zones (industrial, commercial, university, hospital, resorts)
      map.addLayer({
        id: 'layer-landuse-fill',
        type: 'fill',
        source: 'nb-landuse',
        paint: {
          'fill-color': [
            'match',
            ['get', 'class'],
            ['industrial', 'works'], '#ea580c',
            'brownfield', '#78716c',
            ['commercial', 'retail'], '#8b5cf6',
            ['university', 'college'], '#2563eb',
            'hospital', '#0891b2',
            ['resort', 'water_park'], '#059669',
            '#d97706',
          ],
          'fill-opacity': 0.34,
        },
        layout: {
          visibility: layersRef.current.landUse ? 'visible' : 'none',
        },
      });
      map.addLayer({
        id: 'layer-landuse-line',
        type: 'line',
        source: 'nb-landuse',
        paint: {
          'line-color': [
            'match',
            ['get', 'class'],
            ['industrial', 'works'], '#c2410c',
            ['commercial', 'retail'], '#6d28d9',
            ['university', 'college'], '#1d4ed8',
            'hospital', '#0e7490',
            '#047857',
          ],
          'line-width': 1.4,
          'line-opacity': 0.82,
        },
        layout: {
          visibility: layersRef.current.landUse ? 'visible' : 'none',
        },
      });

      // Layer 5 (3D): Extruded prism columns
      map.addLayer({
        id: 'layer-population-3d',
        type: 'fill-extrusion',
        source: 'nb-wards',
        paint: {
          'fill-extrusion-color': getPopulationColorExpr(popMetricRef.current),
          'fill-extrusion-height': getPopulationHeightExpr(
            popMetricRef.current,
            mode3DRef.current.extrusionScale
          ),
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': [
            'interpolate',
            ['linear'],
            ['zoom'],
            8, Math.min(0.92, Math.max(0.45, popOpacityRef.current + 0.25)),
            11.6, Math.min(0.88, Math.max(0.4, popOpacityRef.current + 0.2)),
            12.8, 0.15,
          ],
          'fill-extrusion-ambient-occlusion-intensity': 0.35,
        },
        layout: {
          visibility: show3DPop ? 'visible' : 'none',
        },
      });

      // Layer 2: Ward boundaries & labels
      const isDark = basemapStyle === 'tomtom-night' || basemapStyle === 'satellite';
      const symFont: Record<string, unknown> =
        basemapStyle === 'satellite' ? { 'text-font': ['Noto Sans Regular'] } : {};
      map.addLayer({
        id: 'layer-wards-line',
        type: 'line',
        source: 'nb-wards',
        paint: {
          'line-color': isDark ? '#94a3b8' : '#475569',
          'line-width': 1,
          'line-opacity': isDark ? 0.65 : 0.78,
        },
        layout: {
          visibility: layersRef.current.wards ? 'visible' : 'none',
        },
      });

      map.addLayer({
        id: 'layer-wards-selected',
        type: 'line',
        source: 'nb-wards',
        filter: ['==', ['get', 'osm_id'], selectedWardRef.current ?? -1],
        paint: {
          'line-color': '#ef4444',
          'line-width': 3,
        },
      });

      map.addLayer({
        id: 'layer-wards-label',
        type: 'symbol',
        source: 'nb-wards',
        minzoom: 9.8,
        maxzoom: 15,
        layout: {
          ...symFont,
          'text-field': ['get', 'name'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 10, 11, 13, 12.5],
          'text-allow-overlap': false,
          visibility: layersRef.current.wards ? 'visible' : 'none',
        },
        paint: {
          'text-color': isDark ? '#f8fafc' : '#0f172a',
          'text-halo-color': isDark ? '#0f172a' : '#ffffff',
          'text-halo-width': 1.8,
          'text-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.92, 13, 0.78, 14.5, 0.25],
        },
      });

      // Layer 3: Roads & alleys (MVT)
      map.addLayer({
        id: 'layer-roads-alley',
        type: 'line',
        source: 'nb-roads',
        'source-layer': 'roads',
        minzoom: 13,
        filter: ['in', ['get', 'road_class'], ['literal', ['alley', 'other']]],
        paint: {
          'line-color': isDark ? '#64748b' : '#94a3b8',
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.8, 16, 2.2],
        },
        layout: {
          visibility: layersRef.current.roads ? 'visible' : 'none',
        },
      });

      map.addLayer({
        id: 'layer-roads-street',
        type: 'line',
        source: 'nb-roads',
        'source-layer': 'roads',
        minzoom: 11.5,
        filter: ['==', ['get', 'road_class'], 'street'],
        paint: {
          'line-color': isDark ? '#94a3b8' : '#64748b',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11.5, 0.9, 16, 3.2],
        },
        layout: {
          visibility: layersRef.current.roads ? 'visible' : 'none',
        },
      });

      map.addLayer({
        id: 'layer-roads-collector',
        type: 'line',
        source: 'nb-roads',
        'source-layer': 'roads',
        minzoom: 9.5,
        filter: ['==', ['get', 'road_class'], 'collector'],
        paint: {
          'line-color': '#f59e0b',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.1, 16, 4],
        },
        layout: {
          visibility: layersRef.current.roads ? 'visible' : 'none',
        },
      });

      map.addLayer({
        id: 'layer-roads-arterial',
        type: 'line',
        source: 'nb-roads',
        'source-layer': 'roads',
        filter: ['in', ['get', 'road_class'], ['literal', ['arterial', 'arterial_major']]],
        paint: {
          'line-color': '#ea580c',
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.4, 14, 4.5],
        },
        layout: {
          visibility: layersRef.current.roads ? 'visible' : 'none',
        },
      });

      // Street name labels along named roads (zoom >= 13)
      map.addLayer({
        id: 'layer-roads-label',
        type: 'symbol',
        source: 'nb-roads',
        'source-layer': 'roads',
        minzoom: 13,
        filter: ['all', ['has', 'name'], ['!=', ['get', 'name'], '']],
        layout: {
          ...symFont,
          'symbol-placement': 'line',
          'text-field': ['get', 'name'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 16, 12],
          'text-max-angle': 30,
          'symbol-spacing': 320,
          visibility: layersRef.current.roads ? 'visible' : 'none',
        },
        paint: {
          'text-color': isDark ? '#e2e8f0' : '#334155',
          'text-halo-color': isDark ? '#0f172a' : '#ffffff',
          'text-halo-width': 1.5,
        },
      });

      // Land Use zone names (KCN, hospitals, universities, parks) when layer enabled
      map.addLayer({
        id: 'layer-landuse-label',
        type: 'symbol',
        source: 'nb-landuse',
        minzoom: 11.5,
        filter: ['all', ['has', 'name'], ['!=', ['get', 'name'], '']],
        layout: {
          ...symFont,
          'text-field': ['get', 'name'],
          'text-size': 11,
          'text-max-width': 11,
          'text-allow-overlap': false,
          visibility: layersRef.current.landUse ? 'visible' : 'none',
        },
        paint: {
          'text-color': isDark ? '#fed7aa' : '#9a3412',
          'text-halo-color': isDark ? '#0f172a' : '#ffffff',
          'text-halo-width': 1.6,
        },
      });

      // Layer 1: Province administrative boundary
      map.addLayer({
        id: 'layer-province-line',
        type: 'line',
        source: 'nb-province',
        paint: {
          'line-color': isDark ? '#e2e8f0' : '#0f172a',
          'line-width': 2.8,
        },
        layout: {
          visibility: layersRef.current.province ? 'visible' : 'none',
        },
      });

      // Layer 7 (3D): Dense buildings from Microsoft ML + Google 2.5D satellite heights
      map.addLayer({
        id: 'layer-buildings-3d',
        type: 'fill-extrusion',
        source: 'nb-buildings',
        'source-layer': 'buildings',
        minzoom: 12,
        paint: {
          'fill-extrusion-color': [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'height'], 6],
            0, isDark ? '#334155' : '#e2e8f0',
            5, isDark ? '#475569' : '#cbd5e1',
            10, isDark ? '#64748b' : '#94a3b8',
            18, isDark ? '#818cf8' : '#64748b',
            32, isDark ? '#a5b4fc' : '#475569',
            55, isDark ? '#c7d2fe' : '#1e293b',
          ],
          'fill-extrusion-height': [
            'interpolate',
            ['linear'],
            ['zoom'],
            12, 0,
            12.8, ['coalesce', ['get', 'height'], 6],
          ],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.88,
          'fill-extrusion-ambient-occlusion-intensity': 0.4,
        },
        layout: {
          visibility: mode3DRef.current.enabled && mode3DRef.current.buildings ? 'visible' : 'none',
        },
      });

      // Layer 4: PoIs (MVT)
      map.addLayer({
        id: 'layer-pois-circle',
        type: 'circle',
        source: 'nb-pois',
        'source-layer': 'pois',
        minzoom: 10,
        filter:
          poiCategoryRef.current === 'all'
            ? null
            : ['==', ['get', 'category'], poiCategoryRef.current],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 15, 5.5],
          'circle-color': [
            'match',
            ['get', 'category'],
            'Bán lẻ / Cửa hàng', '#10b981',
            'Ẩm thực / F&B', '#f97316',
            'Y tế', '#ef4444',
            'Giáo dục', '#3b82f6',
            'Tài chính / Ngân hàng', '#eab308',
            'Giao thông / Vận tải', '#06b6d4',
            'Du lịch / Lưu trú', '#ec4899',
            '#6b7280',
          ],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1,
        },
        layout: {
          visibility: layersRef.current.pois ? 'visible' : 'none',
        },
      });

      // PoI landmark names (zoom >= 13.5, auto-decluttered)
      map.addLayer({
        id: 'layer-pois-label',
        type: 'symbol',
        source: 'nb-pois',
        'source-layer': 'pois',
        minzoom: 13.5,
        filter:
          poiCategoryRef.current === 'all'
            ? ['all', ['has', 'name'], ['!=', ['get', 'name'], '']]
            : ['all', ['==', ['get', 'category'], poiCategoryRef.current], ['has', 'name'], ['!=', ['get', 'name'], '']],
        layout: {
          ...symFont,
          'text-field': ['get', 'name'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 10, 16, 11.5],
          'text-offset': [0, 0.9],
          'text-anchor': 'top',
          'text-max-width': 10,
          'text-allow-overlap': false,
          'text-optional': true,
          visibility: layersRef.current.pois ? 'visible' : 'none',
        },
        paint: {
          'text-color': isDark ? '#f1f5f9' : '#0f172a',
          'text-halo-color': isDark ? '#0f172a' : '#ffffff',
          'text-halo-width': 1.5,
        },
      });

      // Meta Relative Wealth Index (2.4km grid dots)
      map.addLayer({
        id: 'layer-rwi-points',
        type: 'circle',
        source: 'nb-rwi',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 3.2, 12, 6, 14, 9],
          'circle-color': [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'rwi'], 0],
            -0.5, '#3b82f6',
            0.1, '#fef08a',
            0.5, '#fb923c',
            0.9, '#dc2626',
            1.3, '#7f1d1d',
          ],
          'circle-opacity': 0.88,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 0.9,
        },
        layout: {
          visibility: layersRef.current.rwiPoints ? 'visible' : 'none',
        },
      });

      // OpenCelliD (MCC 452) cell towers layer
      map.addLayer({
        id: 'layer-cell-towers',
        type: 'circle',
        source: 'nb-cell-towers',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 3.2, 12, 5.2, 15, 7],
          'circle-color': [
            'match',
            ['get', 'carrier'],
            'Viettel', '#dc2626',
            'MobiFone', '#2563eb',
            'VinaPhone', '#0ea5e9',
            '#f59e0b',
          ],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.2,
          'circle-opacity': 0.9,
        },
        layout: {
          visibility: layersRef.current.cellTowers ? 'visible' : 'none',
        },
      });

      // Nhóm B — Copernicus Marine Service (Ocean Grid ~9km, colored by Chlorophyll-a mg/m³)
      map.addLayer({
        id: 'layer-ocean-fill',
        type: 'fill',
        source: 'nb-ocean',
        paint: {
          'fill-color': [
            'interpolate', ['linear'], ['coalesce', ['get', 'chlorophyll_mg_m3'], 0.3],
            0.25, '#1e3a8a',
            0.45, '#0284c7',
            0.70, '#0d9488',
            1.10, '#10b981',
            1.50, '#84cc16',
          ],
          'fill-opacity': 0.58,
          'fill-outline-color': 'rgba(255,255,255,0.22)',
        },
        layout: {
          visibility: layersRef.current.ocean ? 'visible' : 'none',
        },
      });

      // Nhóm B — Global Fishing Watch AIS Fishing Effort Heatmap (~1.1 km cells)
      map.addLayer({
        id: 'layer-maritime-traffic-fill',
        type: 'fill',
        source: 'nb-maritime-traffic',
        paint: {
          'fill-color': [
            'interpolate', ['linear'], ['coalesce', ['get', 'hours'], 0],
            2, '#fde68a',
            10, '#fb923c',
            30, '#ea580c',
            80, '#dc2626',
            160, '#7f1d1d',
          ],
          'fill-opacity': 0.78,
        },
        layout: {
          visibility: layersRef.current.maritimeTraffic ? 'visible' : 'none',
        },
      });

      // Nhóm A — Coastal Economy & Blue Infrastructure (OSM Overpass)
      map.addLayer({
        id: 'layer-coastal-fill',
        type: 'fill',
        source: 'nb-coastal',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: {
          'fill-color': [
            'match', ['get', 'feature_type'],
            'mangrove', '#065f46',
            'wetland', '#0d9488',
            'protected_area', '#15803d',
            'beach', '#f59e0b',
            'aquaculture', '#0284c7',
            'salt_pond', '#cbd5e1',
            '#38bdf8',
          ],
          'fill-opacity': 0.42,
        },
        layout: {
          visibility: layersRef.current.coastal ? 'visible' : 'none',
        },
      });

      map.addLayer({
        id: 'layer-coastal-line',
        type: 'line',
        source: 'nb-coastal',
        filter: ['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'Polygon']],
        paint: {
          'line-color': [
            'match', ['get', 'feature_type'],
            'port_pier', '#1d4ed8',
            'dyke', '#78350f',
            'mangrove', '#064e3b',
            'beach', '#b45309',
            '#0f766e',
          ],
          'line-width': ['match', ['get', 'feature_type'], 'port_pier', 2.4, 'dyke', 2.6, 1.4],
        },
        layout: {
          visibility: layersRef.current.coastal ? 'visible' : 'none',
        },
      });

      map.addLayer({
        id: 'layer-coastal-point',
        type: 'circle',
        source: 'nb-coastal',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 4, 13, 6.5],
          'circle-color': [
            'match', ['get', 'feature_type'],
            'port_pier', '#1d4ed8',
            'ferry', '#0ea5e9',
            'beach', '#f59e0b',
            '#0f766e',
          ],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.5,
        },
        layout: {
          visibility: layersRef.current.coastal ? 'visible' : 'none',
        },
      });

      // Layer 6: Companies (GeoJSON + Clustering)
      map.addLayer({
        id: 'layer-companies-clusters',
        type: 'circle',
        source: 'nb-companies',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': ['step', ['get', 'point_count'], '#8b5cf6', 20, '#7c3aed', 60, '#5b21b6'],
          'circle-radius': ['step', ['get', 'point_count'], 15, 20, 20, 60, 26],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
        layout: {
          visibility: layersRef.current.companies ? 'visible' : 'none',
        },
      });

      map.addLayer({
        id: 'layer-companies-cluster-count',
        type: 'symbol',
        source: 'nb-companies',
        filter: ['has', 'point_count'],
        layout: {
          ...symFont,
          'text-field': '{point_count_abbreviated}',
          'text-size': 12,
          visibility: layersRef.current.companies ? 'visible' : 'none',
        },
        paint: {
          'text-color': '#ffffff',
        },
      });

      map.addLayer({
        id: 'layer-companies-point',
        type: 'circle',
        source: 'nb-companies',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': '#7c3aed',
          'circle-radius': 6,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.6,
        },
        layout: {
          visibility: layersRef.current.companies ? 'visible' : 'none',
        },
      });

      // Company name labels when zoomed in (zoom >= 13)
      map.addLayer({
        id: 'layer-companies-label',
        type: 'symbol',
        source: 'nb-companies',
        minzoom: 13,
        filter: ['all', ['!', ['has', 'point_count']], ['has', 'name'], ['!=', ['get', 'name'], '']],
        layout: {
          ...symFont,
          'text-field': ['get', 'name'],
          'text-size': 10.5,
          'text-offset': [0, 1.0],
          'text-anchor': 'top',
          'text-max-width': 11,
          'text-allow-overlap': false,
          visibility: layersRef.current.companies ? 'visible' : 'none',
        },
        paint: {
          'text-color': isDark ? '#ddd6fe' : '#5b21b6',
          'text-halo-color': isDark ? '#0f172a' : '#ffffff',
          'text-halo-width': 1.5,
        },
      });

      // AI Chatbot overlays (catchment circles & distance lines)
      if (!map.getSource('nb-chat-overlays')) {
        map.addSource('nb-chat-overlays', {
          type: 'geojson',
          data: overlaysToFeatureCollection(chatOverlaysRef.current),
        });
      }
      map.addLayer({
        id: 'layer-chat-catchment-fill',
        type: 'fill',
        source: 'nb-chat-overlays',
        filter: ['==', ['get', 'kind'], 'catchment'],
        paint: {
          'fill-color': '#10b981',
          'fill-opacity': 0.16,
        },
      });
      map.addLayer({
        id: 'layer-chat-catchment-line',
        type: 'line',
        source: 'nb-chat-overlays',
        filter: ['==', ['get', 'kind'], 'catchment'],
        paint: {
          'line-color': '#059669',
          'line-width': 2.6,
          'line-dasharray': [2.5, 2],
        },
      });
      map.addLayer({
        id: 'layer-chat-distance-line',
        type: 'line',
        source: 'nb-chat-overlays',
        filter: ['==', ['get', 'kind'], 'distance'],
        paint: {
          'line-color': '#2563eb',
          'line-width': 3.2,
          'line-dasharray': [2, 1.4],
        },
      });
      map.addLayer({
        id: 'layer-chat-pins',
        type: 'circle',
        source: 'nb-chat-overlays',
        filter: ['==', ['get', 'kind'], 'pin'],
        paint: {
          'circle-radius': 7,
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2.2,
        },
      });
      map.addLayer({
        id: 'layer-chat-labels',
        type: 'symbol',
        source: 'nb-chat-overlays',
        filter: ['in', ['get', 'kind'], ['literal', ['pin', 'midlabel']]],
        layout: {
          ...symFont,
          'text-field': ['get', 'label'],
          'text-size': 12,
          'text-offset': [0, -1.25],
          'text-anchor': 'bottom',
          'text-allow-overlap': true,
        },
        paint: {
          'text-color': '#0f172a',
          'text-halo-color': '#ffffff',
          'text-halo-width': 2.2,
        },
      });

      // Compute & save province bounds; only fit automatically on initial load
      const coords: number[][] = [];
      const walk = (c: any) => {
        if (typeof c[0] === 'number') coords.push(c);
        else c.forEach(walk);
      };
      provRes.features?.[0]?.geometry?.coordinates?.forEach(walk);
      if (coords.length > 0) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const [x, y] of coords) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
        provinceBoundsRef.current = [[minX, minY], [maxX, maxY]];
        if (!savedCam) {
          const el = containerRef.current;
          if (el && el.clientWidth > 0 && el.clientHeight > 0) {
            map.fitBounds([[minX, minY], [maxX, maxY]], { padding: 36, duration: 0 });
          } else {
            needsInitialFit = true;
          }
        }
      }

      // Click handlers
      map.on('click', (e: any) => {
        if (!tradeModeRef.current) return;
        setTradeCenter({ lng: Number(e.lngLat.lng.toFixed(5)), lat: Number(e.lngLat.lat.toFixed(5)) });
      });

      map.on('click', 'layer-companies-clusters', (e: any) => {
        if (tradeModeRef.current) return;
        const feat = e.features?.[0];
        if (!feat) return;
        const clusterId = feat.properties.cluster_id;
        map.getSource('nb-companies').getClusterExpansionZoom(clusterId, (err: any, zoom: number) => {
          if (!err) map.easeTo({ center: feat.geometry.coordinates, zoom });
        });
      });

      map.on('click', 'layer-companies-point', (e: any) => {
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        const webHref = safeHref(p.website);
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 10 })
          .setLngLat(f.geometry.coordinates)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#6d28d9">${escapeHtml(p.name)}</div>
              <div class="pop-grid">
                ${p.tax_code ? `<span class="pop-key">MST</span><span class="pop-val">${escapeHtml(p.tax_code)}</span>` : ''}
                <span class="pop-key">Ngành</span><span class="pop-val">${escapeHtml(p.industry)}</span>
                ${p.industry_detail ? `<span class="pop-key">Chi tiết</span><span class="pop-val">${escapeHtml(p.industry_detail)}</span>` : ''}
                ${p.address ? `<span class="pop-key">Địa chỉ</span><span class="pop-val">${escapeHtml(p.address)}</span>` : ''}
                ${p.ward_name ? `<span class="pop-key">Địa bàn</span><span class="pop-val">${escapeHtml(p.ward_name)}</span>` : ''}
                ${p.phone ? `<span class="pop-key">ĐT</span><span class="pop-val"><a href="tel:${escapeHtml(p.phone)}">${escapeHtml(p.phone)}</a></span>` : ''}
                ${p.email ? `<span class="pop-key">Email</span><span class="pop-val"><a href="mailto:${escapeHtml(p.email)}">${escapeHtml(p.email)}</a></span>` : ''}
                ${webHref ? `<span class="pop-key">Web</span><span class="pop-val"><a href="${escapeHtml(webHref)}" target="_blank" rel="noreferrer">${escapeHtml(p.website)}</a></span>` : ''}
              </div>
              <div class="pop-foot">
                <span class="pop-badge purple">${escapeHtml(p.source || 'osm')}</span>
                ${p.geocode_precision ? `<span class="pop-badge">${escapeHtml(p.geocode_precision)}</span>` : ''}
              </div>
            </div>
          `)
          .addTo(map);
      });

      map.on('click', 'layer-pois-circle', (e: any) => {
        if (map.queryRenderedFeatures(e.point, { layers: ['layer-companies-point', 'layer-companies-clusters'] }).length > 0) return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        const webHref = safeHref(p.website);
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 8 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#0f172a">${escapeHtml(p.name || 'PoI')}</div>
              <div class="pop-grid">
                <span class="pop-key">Nhóm</span><span class="pop-val">${escapeHtml(p.category)}</span>
                <span class="pop-key">Loại</span><span class="pop-val">${escapeHtml(p.subcategory)}</span>
                ${p.brand ? `<span class="pop-key">Hãng</span><span class="pop-val">${escapeHtml(p.brand)}</span>` : ''}
                ${p.address ? `<span class="pop-key">Địa chỉ</span><span class="pop-val">${escapeHtml(p.address)}</span>` : ''}
                ${p.phone ? `<span class="pop-key">ĐT</span><span class="pop-val"><a href="tel:${escapeHtml(p.phone)}">${escapeHtml(p.phone)}</a></span>` : ''}
                ${p.email ? `<span class="pop-key">Email</span><span class="pop-val"><a href="mailto:${escapeHtml(p.email)}">${escapeHtml(p.email)}</a></span>` : ''}
                ${webHref ? `<span class="pop-key">Web</span><span class="pop-val"><a href="${escapeHtml(webHref)}" target="_blank" rel="noreferrer">${escapeHtml(p.website)}</a></span>` : ''}
              </div>
              <div class="pop-foot">
                <span class="pop-badge green">${p.source === 'overture' ? 'Overture Maps' : 'OpenStreetMap'}</span>
              </div>
            </div>
          `)
          .addTo(map);
      });

      const handleRoadClick = (e: any) => {
        const blocking = map.queryRenderedFeatures(e.point, {
          layers: ['layer-companies-point', 'layer-companies-clusters', 'layer-pois-circle', 'layer-rwi-points'],
        });
        if (blocking.length > 0) return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        const roadName = p.name || 'Đường chưa đặt tên';
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 6 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#c2410c">${escapeHtml(roadName)}</div>
              <div class="pop-grid">
                <span class="pop-key">Cấp đường</span><span class="pop-val">${escapeHtml(ROAD_CLASS_LABEL[p.road_class] || p.road_class)}</span>
                <span class="pop-key">Phân loại</span><span class="pop-val">${escapeHtml(p.highway)}</span>
                ${p.surface ? `<span class="pop-key">Mặt đường</span><span class="pop-val">${escapeHtml(SURFACE_LABEL[p.surface] || p.surface)}</span>` : ''}
                ${p.maxspeed ? `<span class="pop-key">Tốc độ</span><span class="pop-val">${escapeHtml(p.maxspeed)} km/h</span>` : ''}
                ${p.oneway === 'yes' ? `<span class="pop-key">Lưu thông</span><span class="pop-val">Đường một chiều</span>` : ''}
              </div>
              <div class="pop-foot">
                <span class="pop-badge">OSM + Overture</span>
              </div>
            </div>
          `)
          .addTo(map);
      };

      for (const rLid of ['layer-roads-arterial', 'layer-roads-collector', 'layer-roads-street', 'layer-roads-alley']) {
        map.on('click', rLid, handleRoadClick);
      }

      map.on('click', 'layer-buildings-3d', (e: any) => {
        const hits = map.queryRenderedFeatures(e.point, {
          layers: ['layer-companies-point', 'layer-companies-clusters', 'layer-pois-circle'],
        });
        if (hits.length > 0 || tradeModeRef.current) return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        const isSat = p.height_src === 'google_2.5d';
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 8 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#0f172a">Công trình #${escapeHtml(p.id)}</div>
              <div class="pop-grid">
                <span class="pop-key">Diện tích</span><span class="pop-val">${Number(p.area_m2 || 0).toLocaleString('vi-VN')} m²</span>
                <span class="pop-key">Chiều cao</span><span class="pop-val">${escapeHtml(p.height)} m</span>
                <span class="pop-key">Đo cao</span><span class="pop-val">${isSat ? 'Vệ tinh Google 2.5D (2023)' : 'Ước tính diện tích sàn'}</span>
              </div>
              <div class="pop-foot">
                <span class="pop-badge blue">Microsoft ML</span>
                ${isSat ? '<span class="pop-badge green">Google 2.5D</span>' : ''}
              </div>
            </div>
          `)
          .addTo(map);
      });

      map.on('click', 'layer-rwi-points', (e: any) => {
        const hits = map.queryRenderedFeatures(e.point, {
          layers: ['layer-companies-point', 'layer-companies-clusters', 'layer-pois-circle'],
        });
        if (hits.length > 0 || tradeModeRef.current) return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 6 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#b45309">Chỉ số sức mua Meta RWI</div>
              <div class="pop-grid">
                <span class="pop-key">RWI</span><span class="pop-val">${Number(p.rwi).toFixed(3)}</span>
                ${p.error ? `<span class="pop-key">Sai số</span><span class="pop-val">±${Number(p.error).toFixed(3)}</span>` : ''}
                <span class="pop-key">Độ phân giải</span><span class="pop-val">Lưới 2,4 km × 2,4 km</span>
              </div>
              <div class="pop-foot">
                <span class="pop-badge">Meta Data for Good</span>
              </div>
            </div>
          `)
          .addTo(map);
      });

      const handleWardClick = (e: any) => {
        const hits = map.queryRenderedFeatures(e.point, {
          layers: [
            'layer-companies-point',
            'layer-companies-clusters',
            'layer-pois-circle',
            'layer-rwi-points',
            'layer-roads-arterial',
            'layer-roads-collector',
            'layer-roads-street',
            'layer-roads-alley',
            'layer-buildings-3d',
          ],
        });
        if (hits.length > 0 || tradeModeRef.current) return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        onSelectWardRef.current(Number(p.osm_id));
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 8 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#1e3a8a">${escapeHtml(p.name)}</div>
              <div class="pop-grid">
                <span class="pop-key">Dân số</span><span class="pop-val">${Number(p.population || 0).toLocaleString('vi-VN')} người</span>
                <span class="pop-key">Diện tích</span><span class="pop-val">${escapeHtml(p.area_km2)} km²</span>
                <span class="pop-key">Mật độ</span><span class="pop-val">${Number(p.population_density || 0).toLocaleString('vi-VN')} người/km²</span>
                ${p.rwi_mean !== null && p.rwi_mean !== undefined ? `<span class="pop-key">Sức mua</span><span class="pop-val">RWI ${Number(p.rwi_mean).toFixed(3)}</span>` : ''}
                <span class="pop-key">PoI / DN</span><span class="pop-val">${Number(p.poi_count || 0).toLocaleString('vi-VN')} PoI • ${Number(p.company_count || 0).toLocaleString('vi-VN')} DN</span>
                ${p.digital_score !== null && p.digital_score !== undefined ? `<span class="pop-key">Digital / Mạng</span><span class="pop-val">${Number(p.digital_score).toFixed(1)}đ • ${escapeHtml(p.mobile_dl_mbps ?? '—')} / ${escapeHtml(p.fixed_dl_mbps ?? '—')} Mbps</span>` : ''}
                ${p.pop_growth_25_30_pct !== null && p.pop_growth_25_30_pct !== undefined ? `<span class="pop-key">Tăng trưởng 25–30</span><span class="pop-val">${Number(p.pop_growth_25_30_pct) >= 0 ? '+' : ''}${Number(p.pop_growth_25_30_pct).toFixed(1)}%</span>` : ''}
                ${p.lc_built_pct !== null && p.lc_built_pct !== undefined ? `<span class="pop-key">Đất xây dựng</span><span class="pop-val">${Number(p.lc_built_pct).toFixed(1)}% (ESA 10m)</span>` : ''}
                ${p.ntl_mean_2025 !== null && p.ntl_mean_2025 !== undefined ? `<span class="pop-key">Ánh sáng đêm</span><span class="pop-val">${Number(p.ntl_mean_2025).toFixed(2)} nW (${p.ntl_growth_22_25_pct != null ? `${Number(p.ntl_growth_22_25_pct) >= 0 ? '+' : ''}${p.ntl_growth_22_25_pct}%` : '—'})</span>` : ''}
                ${Number(p.cell_tower_count || 0) > 0 ? `<span class="pop-key">Trạm BTS</span><span class="pop-val">${p.cell_tower_count} trạm (${p.cell_lte_count || 0} 4G/5G)</span>` : ''}
                ${Number(p.industrial_area_ha || 0) > 0 ? `<span class="pop-key">KCN / Nhà máy</span><span class="pop-val">${Number(p.industrial_area_ha).toFixed(1)} ha</span>` : ''}
              </div>
            </div>
          `)
          .addTo(map);
      };

      map.on('click', 'layer-landuse-fill', (e: any) => {
        const hits = map.queryRenderedFeatures(e.point, {
          layers: ['layer-companies-point', 'layer-companies-clusters', 'layer-pois-circle'],
        });
        if (hits.length > 0 || tradeModeRef.current) return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        const labelMap: Record<string, string> = {
          industrial: 'Khu công nghiệp',
          works: 'Nhà máy / xưởng lớn',
          brownfield: 'Đất công nghiệp chờ khai thác',
          commercial: 'Khu thương mại',
          retail: 'Khu bán lẻ',
          university: 'Đại học',
          college: 'Cao đẳng / CĐ nghề',
          hospital: 'Bệnh viện',
          resort: 'Khu nghỉ dưỡng',
          water_park: 'Công viên nước',
          construction: 'Đang xây dựng',
        };
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 6 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#c2410c">${escapeHtml(p.name || labelMap[p.class] || p.class)}</div>
              <div class="pop-grid">
                <span class="pop-key">Phân loại</span><span class="pop-val">${escapeHtml(labelMap[p.class] || p.class)}</span>
                <span class="pop-key">Diện tích</span><span class="pop-val">${Number(p.area_ha || 0).toLocaleString('vi-VN')} ha</span>
              </div>
              <div class="pop-foot"><span class="pop-badge">Overture Maps 2026-12</span></div>
            </div>
          `)
          .addTo(map);
      });

      map.on('click', 'layer-connectivity-fill', (e: any) => {
        const hits = map.queryRenderedFeatures(e.point, {
          layers: ['layer-companies-point', 'layer-companies-clusters', 'layer-pois-circle', 'layer-landuse-fill'],
        });
        if (hits.length > 0 || tradeModeRef.current) return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 6 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#5b21b6">Ookla Speedtest Mobile (2026-Q3)</div>
              <div class="pop-grid">
                <span class="pop-key">Download</span><span class="pop-val">${Number(p.dl_mbps || 0).toFixed(1)} Mbps</span>
                <span class="pop-key">Upload</span><span class="pop-val">${Number(p.ul_mbps || 0).toFixed(1)} Mbps</span>
                ${p.lat_ms != null ? `<span class="pop-key">Độ trễ</span><span class="pop-val">${Number(p.lat_ms).toFixed(0)} ms</span>` : ''}
                <span class="pop-key">Lượt đo</span><span class="pop-val">${Number(p.tests || 0).toLocaleString('vi-VN')} (${Number(p.devices || 0)} thiết bị)</span>
              </div>
              <div class="pop-foot"><span class="pop-badge">Ookla Open Data • ~610m</span></div>
            </div>
          `)
          .addTo(map);
      });

      map.on('click', 'layer-nightlights-fill', (e: any) => {
        const hits = map.queryRenderedFeatures(e.point, {
          layers: ['layer-companies-point', 'layer-companies-clusters', 'layer-pois-circle', 'layer-landuse-fill'],
        });
        if (hits.length > 0 || tradeModeRef.current) return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 6 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#b45309">NASA Black Marble (VNP46A4)</div>
              <div class="pop-grid">
                <span class="pop-key">Bức xạ 2025</span><span class="pop-val">${Number(p.rad_2025 || 0).toFixed(2)} nW/(cm²·sr)</span>
                <span class="pop-key">Bức xạ 2022</span><span class="pop-val">${Number(p.rad_2022 || 0).toFixed(2)} nW/(cm²·sr)</span>
                ${p.rad_growth_pct != null ? `<span class="pop-key">Biến động 22–25</span><span class="pop-val">${Number(p.rad_growth_pct) >= 0 ? '+' : ''}${Number(p.rad_growth_pct).toFixed(1)}%</span>` : ''}
              </div>
              <div class="pop-foot"><span class="pop-badge">NASA VIIRS • ~460m</span></div>
            </div>
          `)
          .addTo(map);
      });

      map.on('click', 'layer-cell-towers', (e: any) => {
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        const color = p.carrier === 'Viettel' ? '#dc2626' : p.carrier === 'MobiFone' ? '#2563eb' : '#0284c7';
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 8 })
          .setLngLat(f.geometry.coordinates)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:${color}">Trạm BTS ${escapeHtml(p.carrier)}</div>
              <div class="pop-grid">
                <span class="pop-key">Công nghệ</span><span class="pop-val">${escapeHtml(p.radio)} (MCC 452-${escapeHtml(String(p.mnc).padStart(2, '0'))})</span>
                <span class="pop-key">Bán kính phủ</span><span class="pop-val">${Number(p.range_m || 0).toLocaleString('vi-VN')} m</span>
                <span class="pop-key">Lượt bắt sóng</span><span class="pop-val">${Number(p.samples || 0).toLocaleString('vi-VN')} mẫu</span>
              </div>
              <div class="pop-foot"><span class="pop-badge">OpenCelliD</span></div>
            </div>
          `)
          .addTo(map);
      });

      // Popups for Nhóm A & B Marine/Coastal layers
      map.on('click', 'layer-ocean-fill', (e: any) => {
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 6 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#0284c7">Ô Hải dương học (2025)</div>
              <div class="pop-grid">
                <span class="pop-key">Nhiệt độ mặt (SST)</span><span class="pop-val">${p.sst_c ?? '—'} °C</span>
                <span class="pop-key">Độ mặn (Salinity)</span><span class="pop-val">${p.salinity_psu ?? '—'} PSU</span>
                <span class="pop-key">Dòng chảy mặt</span><span class="pop-val">${p.current_speed_ms ?? '—'} m/s</span>
                <span class="pop-key">Mực nước biển</span><span class="pop-val">${p.ssh_m ?? '—'} m</span>
                <span class="pop-key">Chlorophyll-a</span><span class="pop-val" style="color:#059669;font-weight:700">${p.chlorophyll_mg_m3 ?? '—'} mg/m³</span>
                <span class="pop-key">Phạm vi</span><span class="pop-val">${p.in_province_sea ? 'Trong biển Ninh Bình' : 'Vịnh Bắc Bộ lân cận'}</span>
              </div>
              <div class="pop-foot"><span class="pop-badge">Copernicus Marine</span></div>
            </div>
          `)
          .addTo(map);
      });

      map.on('click', 'layer-maritime-traffic-fill', (e: any) => {
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 6 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#c2410c">Hoạt động Tàu cá AIS (2025)</div>
              <div class="pop-grid">
                <span class="pop-key">Giờ đánh bắt</span><span class="pop-val"><b>${Number(p.hours || 0).toLocaleString('vi-VN')} giờ</b></span>
                <span class="pop-key">Lượt tàu AIS</span><span class="pop-val">${Number(p.vessel_hits || 0).toLocaleString('vi-VN')} lượt</span>
                <span class="pop-key">Ngư cụ chính</span><span class="pop-val">${escapeHtml(p.top_geartype || '—')}</span>
                <span class="pop-key">Quốc tịch chính</span><span class="pop-val">${escapeHtml(p.top_flag || '—')}</span>
                <span class="pop-key">Phạm vi</span><span class="pop-val">${p.in_province_sea ? 'Trong biển Ninh Bình' : 'Ngoài khơi lân cận'}</span>
              </div>
              <div class="pop-foot"><span class="pop-badge">Global Fishing Watch v3</span></div>
            </div>
          `)
          .addTo(map);
      });

      const handleCoastalClick = (e: any) => {
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        const labels: Record<string, string> = {
          ferry: 'Bến đò / Phà',
          port_pier: 'Cảng cá / Cầu cảng',
          beach: 'Bãi tắm',
          mangrove: 'Rừng ngập mặn',
          wetland: 'Đất ngập nước ven biển',
          protected_area: 'Khu bảo tồn / Di sản',
          aquaculture: 'Ao nuôi thủy sản',
          salt_pond: 'Ruộng muối',
          dyke: 'Tuyến đê biển',
        };
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 6 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div class="pop-title" style="color:#0f766e">${escapeHtml(p.name || labels[p.feature_type] || 'Hạ tầng biển')}</div>
              <div class="pop-grid">
                <span class="pop-key">Phân loại</span><span class="pop-val">${escapeHtml(labels[p.feature_type] || p.feature_type)}</span>
                ${Number(p.area_ha) > 0 ? `<span class="pop-key">Diện tích</span><span class="pop-val">${Number(p.area_ha).toLocaleString('vi-VN')} ha</span>` : ''}
                ${Number(p.length_km) > 0 ? `<span class="pop-key">Chiều dài</span><span class="pop-val">${Number(p.length_km).toLocaleString('vi-VN')} km</span>` : ''}
              </div>
              <div class="pop-foot"><span class="pop-badge">OSM Overpass</span></div>
            </div>
          `)
          .addTo(map);
      };
      map.on('click', 'layer-coastal-fill', handleCoastalClick);
      map.on('click', 'layer-coastal-line', handleCoastalClick);
      map.on('click', 'layer-coastal-point', handleCoastalClick);

      map.on('click', 'layer-population-fill', handleWardClick);
      map.on('click', 'layer-population-3d', handleWardClick);

      for (const lid of [
        'layer-companies-clusters',
        'layer-companies-point',
        'layer-cell-towers',
        'layer-ocean-fill',
        'layer-maritime-traffic-fill',
        'layer-coastal-fill',
        'layer-coastal-line',
        'layer-coastal-point',
        'layer-pois-circle',
        'layer-rwi-points',
        'layer-landuse-fill',
        'layer-connectivity-fill',
        'layer-nightlights-fill',
        'layer-buildings-3d',
        'layer-roads-arterial',
        'layer-roads-collector',
        'layer-roads-street',
        'layer-roads-alley',
        'layer-population-fill',
        'layer-population-3d',
      ]) {
        map.on('mouseenter', lid, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', lid, () => (map.getCanvas().style.cursor = ''));
      }

      setStyleLoaded(true);
    });

    return () => {
      ro.disconnect();
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
  }, [apiUrl, wemapToken, basemapStyle]);

  // Layer visibilities
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    const toggle = (id: string, on: boolean) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    };
    const show3DPop = layers.population && mode3D.enabled && mode3D.populationExtrusion;
    const show3DBuildings = mode3D.enabled && mode3D.buildings;

    toggle('layer-province-line', layers.province);
    toggle('layer-wards-line', layers.wards);
    toggle('layer-wards-label', layers.wards);
    toggle('layer-population-fill', layers.population && !show3DPop);
    toggle('layer-population-3d', show3DPop);
    toggle('layer-rwi-points', layers.rwiPoints);
    toggle('layer-landuse-fill', layers.landUse);
    toggle('layer-landuse-line', layers.landUse);
    toggle('layer-landuse-label', layers.landUse);
    toggle('layer-connectivity-fill', layers.connectivity);
    toggle('layer-nightlights-fill', layers.nightlights);
    toggle('layer-cell-towers', layers.cellTowers);
    toggle('layer-ocean-fill', layers.ocean);
    toggle('layer-maritime-traffic-fill', layers.maritimeTraffic);
    toggle('layer-coastal-fill', layers.coastal);
    toggle('layer-coastal-line', layers.coastal);
    toggle('layer-coastal-point', layers.coastal);
    toggle('layer-buildings-3d', show3DBuildings);
    if (map.getLayer('building-top')) {
      map.setLayoutProperty('building-top', 'visibility', show3DBuildings ? 'none' : 'visible');
    }
    if (map.getLayer('building')) {
      map.setLayoutProperty('building', 'visibility', show3DBuildings ? 'none' : 'visible');
    }
    toggle('layer-roads-alley', layers.roads);
    toggle('layer-roads-street', layers.roads);
    toggle('layer-roads-collector', layers.roads);
    toggle('layer-roads-arterial', layers.roads);
    toggle('layer-roads-label', layers.roads);
    toggle('layer-pois-circle', layers.pois);
    toggle('layer-pois-label', layers.pois);
    toggle('layer-companies-clusters', layers.companies);
    toggle('layer-companies-cluster-count', layers.companies);
    toggle('layer-companies-point', layers.companies);
    toggle('layer-companies-label', layers.companies);
  }, [layers, mode3D.enabled, mode3D.buildings, mode3D.populationExtrusion, styleLoaded]);

  // 3D Terrain & Fog
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    try {
      if (mode3D.enabled && mode3D.terrain && map.getSource('nb-terrain-dem')) {
        map.setTerrain({ source: 'nb-terrain-dem', exaggeration: 1.8 });
        map.setFog?.({
          color: basemapStyle === 'tomtom-night' ? 'rgb(15, 23, 42)' : 'rgb(220, 232, 248)',
          'high-color': basemapStyle === 'tomtom-night' ? 'rgb(30, 41, 59)' : 'rgb(110, 160, 220)',
          'horizon-blend': 0.12,
          'space-color': basemapStyle === 'tomtom-night' ? 'rgb(2, 6, 23)' : 'rgb(180, 205, 235)',
          'star-intensity': basemapStyle === 'tomtom-night' ? 0.35 : 0.0,
        });
      } else {
        map.setTerrain?.(null);
        map.setFog?.(null);
      }
    } catch {
      // Ignore terrain/fog errors if unsupported on current style
    }
  }, [mode3D.enabled, mode3D.terrain, basemapStyle, styleLoaded]);

  // Camera transition for 2D <-> 3D and pitch slider
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    const wasEnabled = prev3DEnabledRef.current;
    prev3DEnabledRef.current = mode3D.enabled;

    if (mode3D.enabled && !wasEnabled) {
      map.easeTo({
        pitch: mode3D.pitch,
        bearing: Math.abs(map.getBearing()) < 1 ? -18 : map.getBearing(),
        duration: 750,
      });
    } else if (!mode3D.enabled && wasEnabled) {
      map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
    } else if (mode3D.enabled) {
      map.easeTo({ pitch: mode3D.pitch, duration: 180 });
    }
  }, [mode3D.enabled, mode3D.pitch, styleLoaded]);

  // Population metric, opacity, extrusion height
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    const colorExpr = getPopulationColorExpr(populationMetric);
    if (map.getLayer('layer-population-fill')) {
      map.setPaintProperty('layer-population-fill', 'fill-color', colorExpr);
      map.setPaintProperty('layer-population-fill', 'fill-opacity', populationOpacity);
    }
    if (map.getLayer('layer-population-3d')) {
      map.setPaintProperty('layer-population-3d', 'fill-extrusion-color', colorExpr);
      map.setPaintProperty(
        'layer-population-3d',
        'fill-extrusion-height',
        getPopulationHeightExpr(populationMetric, mode3D.extrusionScale)
      );
      map.setPaintProperty('layer-population-3d', 'fill-extrusion-opacity', [
        'interpolate',
        ['linear'],
        ['zoom'],
        8, Math.min(0.92, Math.max(0.45, populationOpacity + 0.25)),
        11.6, Math.min(0.88, Math.max(0.4, populationOpacity + 0.2)),
        12.8, 0.15,
      ]);
    }
  }, [populationMetric, populationOpacity, mode3D.extrusionScale, styleLoaded]);

  // PoI category filter
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded || !map.getLayer('layer-pois-circle')) return;
    map.setFilter('layer-pois-circle', poiCategory === 'all' ? null : ['==', ['get', 'category'], poiCategory]);
    if (map.getLayer('layer-pois-label')) {
      map.setFilter(
        'layer-pois-label',
        poiCategory === 'all'
          ? ['all', ['has', 'name'], ['!=', ['get', 'name'], '']]
          : ['all', ['==', ['get', 'category'], poiCategory], ['has', 'name'], ['!=', ['get', 'name'], '']]
      );
    }
  }, [poiCategory, styleLoaded]);

  // Companies filter
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded || !map.getSource('nb-companies')) return;
    const params = new URLSearchParams();
    if (companyIndustry !== 'all') params.set('industry', companyIndustry);
    if (selectedWardId) params.set('ward_osm_id', String(selectedWardId));
    if (companySearch.trim()) params.set('q', companySearch.trim());
    fetch(`${apiUrl}/api/layers/companies?${params.toString()}`)
      .then((r) => r.json())
      .then((fc) => {
        map.getSource('nb-companies')?.setData(fc);
      })
      .catch(() => {});
  }, [apiUrl, companyIndustry, selectedWardId, companySearch, styleLoaded]);

  // Highlight selected ward
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded || !map.getLayer('layer-wards-selected')) return;
    map.setFilter('layer-wards-selected', ['==', ['get', 'osm_id'], selectedWardId ?? -1]);
  }, [selectedWardId, styleLoaded]);

  // Fly to location
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToCoords) return;
    const opts: any = {
      center: [flyToCoords.lng, flyToCoords.lat],
      zoom: flyToCoords.zoom,
      duration: 950,
    };
    if (flyToCoords.pitch !== undefined) opts.pitch = flyToCoords.pitch;
    if (flyToCoords.bearing !== undefined) opts.bearing = flyToCoords.bearing;
    map.flyTo(opts);
  }, [flyToCoords]);

  // Fit bounds requested by AI Chatbot (e.g. distance endpoints)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitBoundsRequest) return;
    map.fitBounds(fitBoundsRequest.bounds, {
      padding: 76,
      duration: 850,
      maxZoom: 13.5,
    });
  }, [fitBoundsRequest]);

  // Sync AI Chatbot overlays
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded || !map.getSource('nb-chat-overlays')) return;
    map.getSource('nb-chat-overlays').setData(overlaysToFeatureCollection(chatOverlays));
  }, [chatOverlays, styleLoaded]);

  // Auth-gated internal stores pin layer (only loaded when logged into /internal)
  useEffect(() => {
    let cancelled = false;
    fetch(`${apiUrl}/api/internal/stores/geojson`, {
      credentials: 'include',
      headers: getInternalAuthHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((fc) => {
        if (!cancelled && fc?.features?.length) setInternalStoresGeo(fc);
        else if (!cancelled) setInternalStoresGeo(null);
      })
      .catch(() => {
        if (!cancelled) setInternalStoresGeo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [apiUrl]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded || !internalStoresGeo) return;

    if (!map.getSource('nb-internal-stores')) {
      map.addSource('nb-internal-stores', { type: 'geojson', data: internalStoresGeo });
      map.addLayer({
        id: 'layer-internal-stores-circle',
        type: 'circle',
        source: 'nb-internal-stores',
        paint: {
          'circle-radius': 9,
          'circle-color': '#b45309',
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#fef3c7',
        },
      });
      map.addLayer({
        id: 'layer-internal-stores-label',
        type: 'symbol',
        source: 'nb-internal-stores',
        layout: {
          ...(basemapStyle === 'satellite' ? { 'text-font': ['Noto Sans Regular'] } : {}),
          'text-field': ['get', 'store_code'],
          'text-size': 10.5,
          'text-offset': [0, 1.35],
          'text-anchor': 'top',
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': '#78350f',
          'text-halo-color': '#ffffff',
          'text-halo-width': 2,
        },
      });
      map.on('mouseenter', 'layer-internal-stores-circle', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'layer-internal-stores-circle', () => {
        map.getCanvas().style.cursor = '';
      });
      map.on('click', 'layer-internal-stores-circle', (e: any) => {
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties || {};
        const fmtV = (v: any) => {
          const n = Number(v || 0);
          if (Math.abs(n) >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2).replace('.', ',')} tỷ`;
          if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.', ',')} tr`;
          return `${Math.round(n).toLocaleString('vi-VN')} đ`;
        };
        const html = `
          <div style="font-family:system-ui,sans-serif;min-width:215px;font-size:12px;color:#0f172a">
            <div style="font-size:10px;font-weight:700;color:#b45309;text-transform:uppercase;letter-spacing:.04em">Cửa hàng nội bộ • ${p.store_code || ''}</div>
            <div style="font-size:14px;font-weight:800;margin:2px 0">${p.name || ''}</div>
            <div style="font-size:11px;color:#64748b;margin-bottom:6px">${p.ward_name || ''} • ${p.channel || ''}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;border-top:1px solid #e2e8f0;padding-top:6px">
              <span>Doanh thu:</span><b style="text-align:right">${fmtV(p.revenue)}</b>
              <span>LN ròng:</span><b style="text-align:right;color:${Number(p.net_profit) >= 0 ? '#059669' : '#be123c'}">${fmtV(p.net_profit)}</b>
              <span>ROAS:</span><b style="text-align:right">${Number(p.roas || 0).toFixed(2)}×</b>
              <span>Đơn hàng:</span><b style="text-align:right">${Number(p.orders_count || 0).toLocaleString('vi-VN')}</b>
              <span>Đứt hàng:</span><b style="text-align:right;color:${Number(p.stockout_days) > 0 ? '#be123c' : '#475569'}">${p.stockout_days || 0} ngày</b>
              <span>RWI xã:</span><b style="text-align:right">${p.rwi_mean != null ? Number(p.rwi_mean).toFixed(3) : '—'}</b>
            </div>
          </div>`;
        if (popupRef.current) popupRef.current.remove();
        popupRef.current = new wemapgl.Popup({ maxWidth: '280px' })
          .setLngLat(f.geometry.coordinates)
          .setHTML(html)
          .addTo(map);
      });
    } else {
      map.getSource('nb-internal-stores').setData(internalStoresGeo);
    }

    const vis = showInternalStores ? 'visible' : 'none';
    if (map.getLayer('layer-internal-stores-circle')) map.setLayoutProperty('layer-internal-stores-circle', 'visibility', vis);
    if (map.getLayer('layer-internal-stores-label')) map.setLayoutProperty('layer-internal-stores-label', 'visibility', vis);
  }, [internalStoresGeo, showInternalStores, styleLoaded]);

  // Interactive Trade Area Catchment (click anywhere on map + radius slider)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    map.getCanvas().style.cursor = tradeMode ? 'crosshair' : '';
  }, [tradeMode, styleLoaded]);

  useEffect(() => {
    if (!tradeCenter) return;
    let cancelled = false;
    setTradeLoading(true);
    fetch(`${apiUrl}/api/tools/catchment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lng: tradeCenter.lng,
        lat: tradeCenter.lat,
        radius_km: tradeRadius,
        poi_category: tradePoiCat,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d) setTradeData(d);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setTradeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiUrl, tradeCenter, tradeRadius, tradePoiCat]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    const feats: any[] = [];
    if (pinnedSiteA?.geometry) {
      feats.push({ type: 'Feature', properties: { slot: 'A', label: `Vị trí A (${pinnedSiteA.radius_km} km)` }, geometry: pinnedSiteA.geometry });
      feats.push({ type: 'Feature', properties: { slot: 'pinA', label: 'A' }, geometry: { type: 'Point', coordinates: [pinnedSiteA.center.lng, pinnedSiteA.center.lat] } });
    }
    if (tradeData?.geometry) {
      feats.push({ type: 'Feature', properties: { slot: 'B', label: `Đang xem (${tradeData.radius_km} km)` }, geometry: tradeData.geometry });
      feats.push({ type: 'Feature', properties: { slot: 'pinB', label: pinnedSiteA ? 'B' : 'Tâm' }, geometry: { type: 'Point', coordinates: [tradeData.center.lng, tradeData.center.lat] } });
    }
    const fc = { type: 'FeatureCollection', features: feats };
    if (!map.getSource('nb-trade-area')) {
      map.addSource('nb-trade-area', { type: 'geojson', data: fc });
      map.addLayer({
        id: 'layer-trade-fill',
        type: 'fill',
        source: 'nb-trade-area',
        filter: ['in', ['get', 'slot'], ['literal', ['A', 'B']]],
        paint: {
          'fill-color': ['match', ['get', 'slot'], 'A', '#2563eb', '#059669'],
          'fill-opacity': 0.16,
        },
      });
      map.addLayer({
        id: 'layer-trade-line',
        type: 'line',
        source: 'nb-trade-area',
        filter: ['in', ['get', 'slot'], ['literal', ['A', 'B']]],
        paint: {
          'line-color': ['match', ['get', 'slot'], 'A', '#1d4ed8', '#047857'],
          'line-width': 2.5,
          'line-dasharray': [2, 1.5],
        },
      });
      map.addLayer({
        id: 'layer-trade-pins',
        type: 'circle',
        source: 'nb-trade-area',
        filter: ['in', ['get', 'slot'], ['literal', ['pinA', 'pinB']]],
        paint: {
          'circle-radius': 8,
          'circle-color': ['match', ['get', 'slot'], 'pinA', '#1d4ed8', '#047857'],
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#ffffff',
        },
      });
    } else {
      map.getSource('nb-trade-area').setData(fc);
    }
  }, [tradeData, pinnedSiteA, styleLoaded]);

  // Reset view to full province
  useEffect(() => {
    if (!resetSignal) return;
    const map = mapRef.current;
    const b = provinceBoundsRef.current;
    if (!map || !b) return;
    map.fitBounds(b, { padding: 36, duration: 750, pitch: mode3D.enabled ? mode3D.pitch : 0, bearing: 0 });
  }, [resetSignal]);

  const legendMeta =
    populationMetric === 'population'
      ? {
          title: 'Dân số xã/phường',
          unit: 'người',
          gradient: 'linear-gradient(90deg, #eff6ff 0%, #bfdbfe 20%, #60a5fa 40%, #2563eb 65%, #1e40af 85%, #1e1b4b 100%)',
          ticks: ['0', '40k', '110k', '189k'],
        }
      : populationMetric === 'population_density'
      ? {
          title: 'Mật độ dân số',
          unit: 'ng/km²',
          gradient: 'linear-gradient(90deg, #f0fdf4 0%, #bbf7d0 20%, #4ade80 42%, #16a34a 65%, #166534 85%, #052e16 100%)',
          ticks: ['0', '2k', '10k', '25k+'],
        }
      : populationMetric === 'digital_score'
      ? {
          title: 'Digital Readiness (Ookla)',
          unit: 'điểm',
          gradient: 'linear-gradient(90deg, #f5f3ff 0%, #ddd6fe 22%, #a78bfa 45%, #7c3aed 68%, #5b21b6 86%, #2e1065 100%)',
          ticks: ['10', '45', '70', '95+'],
        }
      : populationMetric === 'pop_growth_25_30_pct'
      ? {
          title: 'Dự báo tăng dân 2025–30',
          unit: '% (R2025A)',
          gradient: 'linear-gradient(90deg, #f0fdfa 0%, #99f6e4 24%, #2dd4bf 48%, #0d9488 70%, #0f766e 86%, #134e4a 100%)',
          ticks: ['2,5%', '2,7%', '3,0%', '3,4%'],
        }
      : populationMetric === 'lc_built_pct'
      ? {
          title: 'Đất xây dựng (ESA 10m)',
          unit: '%',
          gradient: 'linear-gradient(90deg, #f1f5f9 0%, #cbd5e1 22%, #94a3b8 42%, #475569 65%, #1e293b 85%, #020617 100%)',
          ticks: ['0%', '20%', '40%', '60%'],
        }
      : populationMetric === 'ntl_mean_2025'
      ? {
          title: 'Ánh sáng đêm NASA (2025)',
          unit: 'nW/cm²·sr',
          gradient: 'linear-gradient(90deg, #0f172a 0%, #1e3a8a 22%, #7c3aed 45%, #f59e0b 68%, #fbbf24 85%, #fef08a 100%)',
          ticks: ['0', '5', '15', '25+'],
        }
      : populationMetric === 'ntl_growth_22_25_pct'
      ? {
          title: 'Tăng trưởng đêm (2022–25)',
          unit: '%',
          gradient: 'linear-gradient(90deg, #dc2626 0%, #f1f5f9 20%, #fde047 42%, #f97316 64%, #c2410c 84%, #7c2d12 100%)',
          ticks: ['-10%', '0%', '+35%', '+95%'],
        }
      : {
          title: 'Sức mua Meta RWI',
          unit: 'chỉ số',
          gradient: 'linear-gradient(90deg, #fef9c3 0%, #fde047 25%, #fb923c 50%, #ea580c 70%, #b91c1c 88%, #7f1d1d 100%)',
          ticks: ['0.0', '0.4', '0.8', '1.1+'],
        };

  return (
    <div className="map-wrapper">
      <div ref={containerRef} className="map-container" />

      {/* Top-Left HUD: Reopen Sidebar + Area Jump Pills */}
      <div className="map-hud-left">
        {!sidebarOpen && (
          <button
            className="hud-icon-btn"
            onClick={onOpenSidebar}
            title="Mở bảng điều khiển"
            aria-label="Mở bảng điều khiển"
          >
            <PanelLeftOpen size={17} />
          </button>
        )}
        <div className="glass-bar preset-bar" role="group" aria-label="Xem nhanh khu vực">
          <button className="hud-btn" onClick={() => onFlyPreset('province')}>
            <Maximize2 size={12} /> Toàn tỉnh
          </button>
          <button className="hud-btn" onClick={() => onFlyPreset('hoalu')}>
            Hoa Lư
          </button>
          <button className="hud-btn" onClick={() => onFlyPreset('namdinh')}>
            Nam Định
          </button>
          <button className="hud-btn" onClick={() => onFlyPreset('phuly')}>
            Phủ Lý
          </button>
          <button className="hud-btn" onClick={() => onFlyPreset('trangan')}>
            Tràng An
          </button>
        </div>
        {chatOverlays.length > 0 && (
          <button
            className="chat-overlay-clear"
            onClick={onClearChatOverlays}
            title="Xóa vòng tròn / đường đo từ AI"
          >
            <X size={12} /> Xóa vùng vẽ AI
          </button>
        )}
        {internalStoresGeo?.features?.length > 0 && (
          <button
            className={`hud-btn ${showInternalStores ? 'active' : ''}`}
            style={{
              background: showInternalStores ? '#b45309' : 'rgba(255,255,255,0.92)',
              color: showInternalStores ? '#ffffff' : '#78350f',
              border: '1px solid #fcd34d',
              borderRadius: 999,
              padding: '5px 10px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
            onClick={() => setShowInternalStores((s) => !s)}
            title="Bật/tắt ghim cửa hàng nội bộ (chỉ hiện khi đã đăng nhập)"
          >
            <Store size={12} /> CH nội bộ ({internalStoresGeo.features.length})
          </button>
        )}
        <button
          className={`hud-btn ${tradeMode ? 'active' : ''}`}
          style={{
            background: tradeMode ? '#14532d' : 'rgba(255,255,255,0.94)',
            color: tradeMode ? '#ffffff' : '#14532d',
            border: '1px solid #86efac',
            borderRadius: 999,
            padding: '5px 10px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontWeight: 700,
          }}
          onClick={() => setTradeMode((m) => !m)}
          title="Nhấn bất kỳ vị trí nào trên bản đồ để tính bán kính dân số & đối thủ"
        >
          <Crosshair size={12} /> {tradeMode ? 'Đang chọn tâm...' : 'Khoanh vùng'}
        </button>
      </div>

      {/* Top-Right HUD: Basemap Switcher + 2D/3D Toggle */}
      <div className="map-hud-right">
        <div className="glass-bar" role="group" aria-label="Kiểu bản đồ nền">
          <button
            className={`hud-btn ${basemapStyle === 'osm-bright' ? 'active' : ''}`}
            onClick={() => onChangeBasemap('osm-bright')}
          >
            Sáng
          </button>
          <button
            className={`hud-btn ${basemapStyle === 'carto' ? 'active' : ''}`}
            onClick={() => onChangeBasemap('carto')}
          >
            Tối giản
          </button>
          <button
            className={`hud-btn ${basemapStyle === 'tomtom-night' ? 'active' : ''}`}
            onClick={() => onChangeBasemap('tomtom-night')}
          >
            Tối
          </button>
          <button
            className={`hud-btn ${basemapStyle === 'satellite' ? 'active' : ''}`}
            onClick={() => onChangeBasemap('satellite')}
          >
            Vệ tinh
          </button>
        </div>

        <div className="glass-bar" role="group" aria-label="Chế độ bản đồ">
          <button
            className={`hud-btn ${!mode3D.enabled ? 'active' : ''}`}
            onClick={() => mode3D.enabled && onToggle3D()}
          >
            2D
          </button>
          <button
            className={`hud-btn ${mode3D.enabled ? 'active' : ''}`}
            onClick={() => !mode3D.enabled && onToggle3D()}
          >
            <Box size={12} /> 3D
          </button>
        </div>
      </div>

      {basemapStyle !== 'satellite' && (!hasValidToken(wemapToken) || tokenError) && (
        <div className="map-overlay-banner">
          {tokenError
            ? 'WeMap Token không hợp lệ — đang hiển thị trên nền tối giản.'
            : 'Chưa cấu hình VITE_WEMAP_TOKEN trong .env — đang hiển thị trên nền tối giản.'}
        </div>
      )}

      {/* Floating 3D Controls HUD (only shown in 3D mode) */}
      {mode3D.enabled &&
        (panel3DOpen ? (
          <div className="panel-3d">
            <div className="panel-3d-head">
              <div className="panel-3d-title">
                <Box size={14} color="#2563eb" />
                Điều khiển 3D
              </div>
              <button
                className="expand-btn"
                onClick={() => setPanel3DOpen(false)}
                title="Thu gọn"
              >
                <X size={14} />
              </button>
            </div>
            <div className="panel-3d-body">
              <label className="switch-row">
                <span>Tòa nhà 3D (z ≥ 12)</span>
                <span className="switch">
                  <input
                    type="checkbox"
                    checked={mode3D.buildings}
                    onChange={() => onChangeMode3D({ ...mode3D, buildings: !mode3D.buildings })}
                  />
                  <span className="switch-track">
                    <span className="switch-thumb" />
                  </span>
                </span>
              </label>

              <label className="switch-row">
                <span>Cột 3D dân số / RWI</span>
                <span className="switch">
                  <input
                    type="checkbox"
                    checked={mode3D.populationExtrusion}
                    onChange={() =>
                      onChangeMode3D({
                        ...mode3D,
                        populationExtrusion: !mode3D.populationExtrusion,
                      })
                    }
                  />
                  <span className="switch-track">
                    <span className="switch-thumb" />
                  </span>
                </span>
              </label>

              <label className="switch-row">
                <span>Địa hình núi 3D (DEM)</span>
                <span className="switch">
                  <input
                    type="checkbox"
                    checked={mode3D.terrain}
                    onChange={() => onChangeMode3D({ ...mode3D, terrain: !mode3D.terrain })}
                  />
                  <span className="switch-track">
                    <span className="switch-thumb" />
                  </span>
                </span>
              </label>

              <div className="field">
                <div className="field-label">
                  <span>Góc nghiêng</span>
                  <span className="tabular">{mode3D.pitch}°</span>
                </div>
                <input
                  type="range"
                  className="slider"
                  min={15}
                  max={75}
                  step={1}
                  value={mode3D.pitch}
                  style={{ background: sliderBg(mode3D.pitch, 15, 75) }}
                  onChange={(e) => onChangeMode3D({ ...mode3D, pitch: Number(e.target.value) })}
                />
              </div>

              {mode3D.populationExtrusion && (
                <div className="field">
                  <div className="field-label">
                    <span>Độ cao cột</span>
                    <span className="tabular">{mode3D.extrusionScale.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    className="slider"
                    min={0.4}
                    max={2.4}
                    step={0.1}
                    value={mode3D.extrusionScale}
                    style={{ background: sliderBg(mode3D.extrusionScale, 0.4, 2.4) }}
                    onChange={(e) =>
                      onChangeMode3D({ ...mode3D, extrusionScale: Number(e.target.value) })
                    }
                  />
                </div>
              )}

              <div className="preset-3d-grid">
                <button className="btn-chip" onClick={() => onFlyPreset('hoalu')}>
                  Hoa Lư 3D
                </button>
                <button className="btn-chip" onClick={() => onFlyPreset('namdinh')}>
                  Nam Định
                </button>
                <button className="btn-chip" onClick={() => onFlyPreset('trangan')}>
                  Tràng An
                </button>
              </div>
            </div>
          </div>
        ) : (
          <button
            className="hud-icon-btn"
            style={{ position: 'absolute', bottom: 44, left: 12, width: 'auto', padding: '0 11px', gap: 6, display: 'inline-flex', zIndex: 8, fontSize: 11.5, fontWeight: 700 }}
            onClick={() => setPanel3DOpen(true)}
          >
            <Compass size={14} color="#2563eb" /> 3D
          </button>
        ))}

      {/* Interactive Trade Area Floating Card */}
      {(tradeMode || tradeData || pinnedSiteA) && (
        <div className="trade-panel">
          <div className="trade-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 12.5, color: '#14532d' }}>
              <Crosshair size={14} /> Phân tích vùng bán kính
            </div>
            <button
              className="expand-btn"
              onClick={() => {
                setTradeMode(false);
                setTradeCenter(null);
                setTradeData(null);
                setPinnedSiteA(null);
              }}
              title="Đóng công cụ khoanh vùng"
            >
              <X size={13} />
            </button>
          </div>

          <div className="trade-controls">
            <div className="trade-pills">
              {[1, 2, 3, 5, 7].map((km) => (
                <button
                  key={km}
                  type="button"
                  className={`trade-pill ${tradeRadius === km ? 'active' : ''}`}
                  onClick={() => setTradeRadius(km)}
                >
                  {km} km
                </button>
              ))}
            </div>
            <select
              className="id-select"
              style={{ width: '100%', padding: '5px 8px', fontSize: 11.5 }}
              value={tradePoiCat}
              onChange={(e) => setTradePoiCat(e.target.value)}
            >
              <option value="all">Tất cả nhóm PoI</option>
              <option value="Ẩm thực / F&B">Ẩm thực / F&amp;B</option>
              <option value="Bán lẻ / Cửa hàng">Bán lẻ / Cửa hàng</option>
              <option value="Y tế">Y tế</option>
              <option value="Giáo dục">Giáo dục</option>
              <option value="Du lịch / Lưu trú">Du lịch / Lưu trú</option>
              <option value="Tài chính / Ngân hàng">Tài chính / Ngân hàng</option>
            </select>
          </div>

          {!tradeData && !tradeLoading && (
            <div style={{ fontSize: 11.5, color: '#64748b', lineHeight: 1.45 }}>
              Click bất kỳ ngã tư / khu dân cư nào trên bản đồ WeMap để ước tính dân số, đối thủ PoI, sức mua RWI và so sánh vị trí A vs B.
            </div>
          )}
          {tradeLoading && (
            <div style={{ fontSize: 11.5, color: '#0f766e', fontWeight: 600 }}>Đang truy vấn PostGIS...</div>
          )}

          {tradeData && (
            <div className="trade-body">
              <div className="trade-kpis">
                <div><span>Dân số</span><b>{Number(tradeData.population_estimate || 0).toLocaleString('vi-VN')}</b></div>
                <div><span>PoI / Đối thủ</span><b>{tradePoiCat !== 'all' ? tradeData.pois?.competitor_pois : tradeData.pois?.total_pois}</b></div>
                <div><span>Bão hòa /10k</span><b>{tradeData.saturation_per_10k}</b></div>
                <div><span>RWI TB</span><b>{tradeData.avg_rwi ?? '—'}</b></div>
                <div><span>Digital</span><b>{tradeData.avg_digital ?? '—'}đ</b></div>
                <div><span>DN / BTS</span><b>{tradeData.companies} / {tradeData.infrastructure?.cell_towers}</b></div>
              </div>
              <div style={{ fontSize: 11, color: '#475569', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
                <span>Trẻ 0–4: <b>{Number(tradeData.demographics?.children_0_4 || 0).toLocaleString('vi-VN')}</b></span>
                <span>TN 15–24: <b>{Number(tradeData.demographics?.youth_15_24 || 0).toLocaleString('vi-VN')}</b></span>
                <span>Nữ 15–49: <b>{Number(tradeData.demographics?.women_15_49 || 0).toLocaleString('vi-VN')}</b></span>
              </div>
              {tradeData.buildings && (
                <div style={{ fontSize: 11, color: '#64748b' }}>
                  Tòa nhà trong vùng: <b>{Number(tradeData.buildings.buildings_in_zone || 0).toLocaleString('vi-VN')}</b>
                </div>
              )}

              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                <button
                  type="button"
                  className="btn-chip"
                  style={{ flex: 1, background: '#eff6ff', color: '#1d4ed8', borderColor: '#bfdbfe' }}
                  onClick={() => setPinnedSiteA(tradeData)}
                >
                  {pinnedSiteA ? 'Cập nhật Vị trí A' : 'Ghim làm Vị trí A'}
                </button>
                {pinnedSiteA && (
                  <button type="button" className="btn-chip" onClick={() => setPinnedSiteA(null)}>
                    Xóa A
                  </button>
                )}
              </div>

              {pinnedSiteA && (
                <div className="trade-compare">
                  <div className="trade-cmp-row head">
                    <span>Chỉ số</span><span>Vị trí A</span><span>Đang xem</span>
                  </div>
                  <div className="trade-cmp-row">
                    <span>Dân số</span>
                    <b>{Number(pinnedSiteA.population_estimate).toLocaleString('vi-VN')}</b>
                    <b>{Number(tradeData.population_estimate).toLocaleString('vi-VN')}</b>
                  </div>
                  <div className="trade-cmp-row">
                    <span>RWI TB</span>
                    <b>{pinnedSiteA.avg_rwi ?? '—'}</b>
                    <b>{tradeData.avg_rwi ?? '—'}</b>
                  </div>
                  <div className="trade-cmp-row">
                    <span>Bão hòa /10k</span>
                    <b>{pinnedSiteA.saturation_per_10k}</b>
                    <b>{tradeData.saturation_per_10k}</b>
                  </div>
                  <div className="trade-cmp-row">
                    <span>Digital</span>
                    <b>{pinnedSiteA.avg_digital ?? '—'}</b>
                    <b>{tradeData.avg_digital ?? '—'}</b>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Bottom-Right Compact Gradient Legend */}
      {(layers.population || layers.rwiPoints) && (
        <div className="legend-box">
          {layers.population && (
            <>
              <div className="legend-title">
                <span>{legendMeta.title}</span>
                <span style={{ fontWeight: 500, color: '#64748b', fontSize: 10 }}>
                  {legendMeta.unit}
                </span>
              </div>
              <div className="legend-gradient" style={{ background: legendMeta.gradient }} />
              <div className="legend-ticks">
                {legendMeta.ticks.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
            </>
          )}
          {layers.rwiPoints && (
            <div className="legend-rwi-note" style={!layers.population ? { marginTop: 0, paddingTop: 0, borderTop: 'none' } : undefined}>
              <span className="legend-dot" />
              <span>Lưới điểm sức mua Meta RWI (2,4 km)</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
