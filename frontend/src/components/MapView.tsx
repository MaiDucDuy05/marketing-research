import { useEffect, useRef, useState } from 'react';
import wemapgl from 'wemap-gl-js';
import 'wemap-gl-js/dist/wemap-gl.css';
import type { LayerVisibility } from '../types';

interface MapViewProps {
  apiUrl: string;
  wemapToken: string;
  layers: LayerVisibility;
  populationMetric: 'population' | 'population_density';
  populationOpacity: number;
  poiCategory: string;
  companyIndustry: string;
  companySearch: string;
  selectedWardId: number | null;
  onSelectWard: (osmId: number | null) => void;
  flyToCoords: [number, number, number] | null;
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

function hasValidToken(token: string) {
  return Boolean(token && token.trim() && token !== 'YOUR_WEMAP_ACCESS_TOKEN');
}

function escapeHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export default function MapView({
  apiUrl,
  wemapToken,
  layers,
  populationMetric,
  populationOpacity,
  poiCategory,
  companyIndustry,
  companySearch,
  selectedWardId,
  onSelectWard,
  flyToCoords,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const popupRef = useRef<any>(null);
  const [styleLoaded, setStyleLoaded] = useState(false);
  const [tokenError, setTokenError] = useState(false);

  const layersRef = useRef(layers);
  layersRef.current = layers;
  const onSelectWardRef = useRef(onSelectWard);
  onSelectWardRef.current = onSelectWard;

  // Initialize WeMap SDK map instance
  useEffect(() => {
    if (!containerRef.current) return;
    setStyleLoaded(false);
    setTokenError(false);

    const useWeMapStyle = hasValidToken(wemapToken);
    const map = new (wemapgl as any).Map({
      container: containerRef.current,
      accessToken: useWeMapStyle ? wemapToken : 'placeholder',
      style: useWeMapStyle ? 'wemap://osm-bright/style.json' : OFFLINE_STYLE,
      center: [106.02, 20.32],
      zoom: 9.2,
    });

    map.addControl(new (wemapgl as any).NavigationControl(), 'top-right');
    map.addControl(new (wemapgl as any).ScaleControl({ unit: 'metric' }), 'bottom-left');
    mapRef.current = map;

    map.on('error', (e: any) => {
      if (useWeMapStyle && e?.error?.message?.toLowerCase().includes('token')) {
        setTokenError(true);
        map.setStyle(OFFLINE_STYLE);
      }
    });

    map.on('style.load', async () => {
      // Load GeoJSON sources from backend
      const [provRes, wardsRes, compRes] = await Promise.all([
        fetch(`${apiUrl}/api/layers/province`).then((r) => r.json()),
        fetch(`${apiUrl}/api/layers/wards`).then((r) => r.json()),
        fetch(`${apiUrl}/api/layers/companies`).then((r) => r.json()),
      ]);

      if (!map.getSource('nb-wards')) {
        map.addSource('nb-wards', { type: 'geojson', data: wardsRes });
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
      if (!map.getSource('nb-companies')) {
        map.addSource('nb-companies', {
          type: 'geojson',
          data: compRes,
          cluster: true,
          clusterMaxZoom: 13,
          clusterRadius: 42,
        });
      }

      // Layer 5: Population choropleth fill
      map.addLayer({
        id: 'layer-population-fill',
        type: 'fill',
        source: 'nb-wards',
        paint: {
          'fill-color': [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'population'], 0],
            0, '#eff6ff',
            20000, '#bfdbfe',
            40000, '#60a5fa',
            70000, '#2563eb',
            110000, '#1e40af',
            160000, '#1e1b4b',
          ],
          'fill-opacity': populationOpacity,
        },
        layout: {
          visibility: layersRef.current.population ? 'visible' : 'none',
        },
      });

      // Layer 2: Ward boundaries & labels
      map.addLayer({
        id: 'layer-wards-line',
        type: 'line',
        source: 'nb-wards',
        paint: {
          'line-color': '#475569',
          'line-width': 1,
          'line-opacity': 0.85,
        },
        layout: {
          visibility: layersRef.current.wards ? 'visible' : 'none',
        },
      });

      map.addLayer({
        id: 'layer-wards-selected',
        type: 'line',
        source: 'nb-wards',
        filter: ['==', ['get', 'osm_id'], -1],
        paint: {
          'line-color': '#dc2626',
          'line-width': 3,
        },
      });

      map.addLayer({
        id: 'layer-wards-label',
        type: 'symbol',
        source: 'nb-wards',
        minzoom: 10,
        layout: {
          'text-field': ['get', 'name'],
          'text-size': 11,
          'text-allow-overlap': false,
          visibility: layersRef.current.wards ? 'visible' : 'none',
        },
        paint: {
          'text-color': '#0f172a',
          'text-halo-color': '#ffffff',
          'text-halo-width': 1.5,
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
          'line-color': '#94a3b8',
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.7, 16, 2],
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
          'line-color': '#64748b',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11.5, 0.8, 16, 3],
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
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 16, 4],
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
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.2, 14, 4.5],
        },
        layout: {
          visibility: layersRef.current.roads ? 'visible' : 'none',
        },
      });

      // Layer 1: Province administrative boundary
      map.addLayer({
        id: 'layer-province-line',
        type: 'line',
        source: 'nb-province',
        paint: {
          'line-color': '#0f172a',
          'line-width': 3,
        },
        layout: {
          visibility: layersRef.current.province ? 'visible' : 'none',
        },
      });

      // Layer 4: PoIs (MVT)
      map.addLayer({
        id: 'layer-pois-circle',
        type: 'circle',
        source: 'nb-pois',
        'source-layer': 'pois',
        minzoom: 10,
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

      // Layer 6: Companies (GeoJSON + Clustering)
      map.addLayer({
        id: 'layer-companies-clusters',
        type: 'circle',
        source: 'nb-companies',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': [
            'step',
            ['get', 'point_count'],
            '#8b5cf6',
            20, '#7c3aed',
            60, '#5b21b6',
          ],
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
          'circle-stroke-width': 1.5,
        },
        layout: {
          visibility: layersRef.current.companies ? 'visible' : 'none',
        },
      });

      // Fit bounds to Ninh Bình province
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
        map.fitBounds([[minX, minY], [maxX, maxY]], { padding: 30, duration: 0 });
      }

      // Click handlers
      map.on('click', 'layer-companies-clusters', (e: any) => {
        const feat = e.features?.[0];
        if (!feat) return;
        const clusterId = feat.properties.cluster_id;
        map.getSource('nb-companies').getClusterExpansionZoom(clusterId, (err: any, zoom: number) => {
          if (!err) {
            map.easeTo({ center: feat.geometry.coordinates, zoom });
          }
        });
      });

      map.on('click', 'layer-companies-point', (e: any) => {
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 10 })
          .setLngLat(f.geometry.coordinates)
          .setHTML(`
            <div>
              <div style="font-weight:700;color:#5b21b6;margin-bottom:4px;">${escapeHtml(p.name)}</div>
              ${p.tax_code ? `<div><b>MST:</b> ${escapeHtml(p.tax_code)}</div>` : ''}
              <div><b>Ngành:</b> ${escapeHtml(p.industry)}</div>
              ${p.industry_detail ? `<div><b>Chi tiết:</b> ${escapeHtml(p.industry_detail)}</div>` : ''}
              <div><b>Địa chỉ:</b> ${escapeHtml(p.address)}</div>
              ${p.ward_name ? `<div><b>Đơn vị:</b> ${escapeHtml(p.ward_name)}</div>` : ''}
              ${p.phone ? `<div><b>ĐT:</b> ${escapeHtml(p.phone)}</div>` : ''}
            </div>
          `)
          .addTo(map);
      });

      map.on('click', 'layer-pois-circle', (e: any) => {
        const compHits = map.queryRenderedFeatures(e.point, { layers: ['layer-companies-point', 'layer-companies-clusters'] });
        if (compHits.length > 0) return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 8 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div style="font-weight:700;color:#0f172a;margin-bottom:3px;">${escapeHtml(p.name || 'PoI')}</div>
              <div><b>Nhóm:</b> ${escapeHtml(p.category)}</div>
              <div><b>Loại:</b> ${escapeHtml(p.subcategory)}</div>
              ${p.address ? `<div><b>Địa chỉ:</b> ${escapeHtml(p.address)}</div>` : ''}
            </div>
          `)
          .addTo(map);
      });

      map.on('click', 'layer-population-fill', (e: any) => {
        const hits = map.queryRenderedFeatures(e.point, {
          layers: ['layer-companies-point', 'layer-companies-clusters', 'layer-pois-circle'],
        });
        if (hits.length > 0) return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties;
        onSelectWardRef.current(Number(p.osm_id));
        popupRef.current?.remove();
        popupRef.current = new (wemapgl as any).Popup({ offset: 8 })
          .setLngLat(e.lngLat)
          .setHTML(`
            <div>
              <div style="font-weight:700;color:#1e3a8a;margin-bottom:4px;">${escapeHtml(p.name)}</div>
              <div><b>Dân số:</b> ${Number(p.population || 0).toLocaleString('vi-VN')} người</div>
              <div><b>Diện tích:</b> ${escapeHtml(p.area_km2)} km²</div>
              <div><b>Mật độ:</b> ${Number(p.population_density || 0).toLocaleString('vi-VN')} người/km²</div>
              <div><b>PoI:</b> ${p.poi_count} | <b>Công ty:</b> ${p.company_count}</div>
            </div>
          `)
          .addTo(map);
      });

      for (const lid of ['layer-companies-clusters', 'layer-companies-point', 'layer-pois-circle', 'layer-population-fill']) {
        map.on('mouseenter', lid, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', lid, () => (map.getCanvas().style.cursor = ''));
      }

      setStyleLoaded(true);
    });

    return () => {
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
  }, [apiUrl, wemapToken]);

  // Update layer visibilities
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    const toggle = (id: string, on: boolean) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    };
    toggle('layer-province-line', layers.province);
    toggle('layer-wards-line', layers.wards);
    toggle('layer-wards-label', layers.wards);
    toggle('layer-population-fill', layers.population);
    toggle('layer-roads-alley', layers.roads);
    toggle('layer-roads-street', layers.roads);
    toggle('layer-roads-collector', layers.roads);
    toggle('layer-roads-arterial', layers.roads);
    toggle('layer-pois-circle', layers.pois);
    toggle('layer-companies-clusters', layers.companies);
    toggle('layer-companies-cluster-count', layers.companies);
    toggle('layer-companies-point', layers.companies);
  }, [layers, styleLoaded]);

  // Update population metric & opacity
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded || !map.getLayer('layer-population-fill')) return;
    const colorExpr =
      populationMetric === 'population'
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
    map.setPaintProperty('layer-population-fill', 'fill-color', colorExpr);
    map.setPaintProperty('layer-population-fill', 'fill-opacity', populationOpacity);
  }, [populationMetric, populationOpacity, styleLoaded]);

  // Update PoI category filter on MVT layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded || !map.getLayer('layer-pois-circle')) return;
    if (poiCategory === 'all') {
      map.setFilter('layer-pois-circle', null);
    } else {
      map.setFilter('layer-pois-circle', ['==', ['get', 'category'], poiCategory]);
    }
  }, [poiCategory, styleLoaded]);

  // Update Companies filter via backend GeoJSON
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

  // Fly to location when requested
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToCoords) return;
    map.flyTo({ center: [flyToCoords[0], flyToCoords[1]], zoom: flyToCoords[2], duration: 900 });
  }, [flyToCoords]);

  return (
    <div className="map-wrapper">
      <div ref={containerRef} className="map-container" />

      {(!hasValidToken(wemapToken) || tokenError) && (
        <div className="map-overlay-top">
          <div className="token-banner">
            <span>
              {tokenError
                ? 'WeMap Token không hợp lệ — đang hiển thị 6 lớp dữ liệu trên nền tối giản.'
                : 'Chưa cấu hình WeMap Token — đang hiển thị 6 lớp dữ liệu trên nền tối giản (nhập token ở thanh bên để bật bản đồ nền WeMap).'}
            </span>
          </div>
        </div>
      )}

      {layers.population && (
        <div className="legend-box">
          <div style={{ fontWeight: 700, marginBottom: 4 }}>
            {populationMetric === 'population' ? 'Dân số xã/phường (người)' : 'Mật độ dân số (người/km²)'}
          </div>
          {(populationMetric === 'population'
            ? [
                ['#eff6ff', '< 20.000'],
                ['#bfdbfe', '20.000 – 40.000'],
                ['#60a5fa', '40.000 – 70.000'],
                ['#2563eb', '70.000 – 110.000'],
                ['#1e40af', '110.000 – 160.000'],
                ['#1e1b4b', '> 160.000'],
              ]
            : [
                ['#f0fdf4', '< 800'],
                ['#bbf7d0', '800 – 2.000'],
                ['#4ade80', '2.000 – 5.000'],
                ['#16a34a', '5.000 – 12.000'],
                ['#166534', '12.000 – 25.000'],
                ['#052e16', '> 25.000'],
              ]
          ).map(([color, label]) => (
            <div key={label} className="legend-item">
              <span className="legend-swatch" style={{ background: color }} />
              <span>{label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
