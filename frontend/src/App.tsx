import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Building2, Layers, MapPin, Search, X } from 'lucide-react';
import MapView from './components/MapView';
import type { LayerVisibility, SummaryData, WardAnalytics, WardProps } from './types';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const ENV_TOKEN = import.meta.env.VITE_WEMAP_TOKEN || '';

export default function App() {
  const [activeTab, setActiveTab] = useState<'layers' | 'analytics' | 'wards'>('layers');
  const [wemapToken, setWemapToken] = useState<string>(
    () => localStorage.getItem('wemap_token') || ENV_TOKEN
  );
  const [tokenInput, setTokenInput] = useState<string>(wemapToken);

  const [layers, setLayers] = useState<LayerVisibility>({
    province: true,
    wards: true,
    population: true,
    roads: true,
    pois: true,
    companies: true,
  });

  const [populationMetric, setPopulationMetric] = useState<'population' | 'population_density'>('population');
  const [populationOpacity, setPopulationOpacity] = useState<number>(0.55);
  const [poiCategory, setPoiCategory] = useState<string>('all');
  const [companyIndustry, setCompanyIndustry] = useState<string>('all');
  const [companySearch, setCompanySearch] = useState<string>('');
  const [wardSearch, setWardSearch] = useState<string>('');

  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [wardsList, setWardsList] = useState<WardProps[]>([]);
  const [wardCentroids, setWardCentroids] = useState<Map<number, [number, number]>>(new Map());
  const [selectedWardId, setSelectedWardId] = useState<number | null>(null);
  const [wardDetail, setWardDetail] = useState<WardAnalytics | null>(null);
  const [flyToCoords, setFlyToCoords] = useState<[number, number, number] | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/api/analytics/summary`)
      .then((r) => r.json())
      .then(setSummary)
      .catch(() => {});

    fetch(`${API_URL}/api/layers/wards`)
      .then((r) => r.json())
      .then((fc) => {
        const list: WardProps[] = [];
        const centers = new Map<number, [number, number]>();
        for (const f of fc.features || []) {
          list.push(f.properties);
          const ring =
            f.geometry?.type === 'Polygon'
              ? f.geometry.coordinates[0]
              : f.geometry?.coordinates?.[0]?.[0];
          if (ring?.length) {
            const cx = ring.reduce((s: number, c: number[]) => s + c[0], 0) / ring.length;
            const cy = ring.reduce((s: number, c: number[]) => s + c[1], 0) / ring.length;
            centers.set(f.properties.osm_id, [cx, cy]);
          }
        }
        setWardsList(list);
        setWardCentroids(centers);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedWardId) {
      setWardDetail(null);
      return;
    }
    fetch(`${API_URL}/api/analytics/wards/${selectedWardId}`)
      .then((r) => r.json())
      .then((d) => {
        setWardDetail(d);
        setActiveTab('wards');
      })
      .catch(() => {});
  }, [selectedWardId]);

  const filteredWards = useMemo(() => {
    const q = wardSearch.trim().toLowerCase();
    if (!q) return wardsList;
    return wardsList.filter((w) => w.name.toLowerCase().includes(q));
  }, [wardsList, wardSearch]);

  const toggleLayer = (key: keyof LayerVisibility) =>
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));

  const focusWard = (osmId: number) => {
    setSelectedWardId(osmId);
    const c = wardCentroids.get(osmId);
    if (c) setFlyToCoords([c[0], c[1], 12.2]);
  };

  const applyToken = () => {
    const clean = tokenInput.trim();
    localStorage.setItem('wemap_token', clean);
    setWemapToken(clean);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-header">
          <h1>Ninh Bình Market Research</h1>
          <p>WeMap SDK • {wardsList.length || 129} xã/phường • Dữ liệu OSM &amp; Open Data</p>
        </div>

        <div className="tab-bar">
          <button
            className={`tab-btn ${activeTab === 'layers' ? 'active' : ''}`}
            onClick={() => setActiveTab('layers')}
          >
            <Layers size={14} /> 6 Lớp dữ liệu
          </button>
          <button
            className={`tab-btn ${activeTab === 'analytics' ? 'active' : ''}`}
            onClick={() => setActiveTab('analytics')}
          >
            <BarChart3 size={14} /> Thị trường
          </button>
          <button
            className={`tab-btn ${activeTab === 'wards' ? 'active' : ''}`}
            onClick={() => setActiveTab('wards')}
          >
            <MapPin size={14} /> Xã / Phường
          </button>
        </div>

        <div className="sidebar-body">
          {activeTab === 'layers' && (
            <>
              <div className="section-title">Điều khiển 6 lớp bản đồ</div>

              <div className={`layer-card ${layers.province ? 'active' : ''}`}>
                <div className="layer-row">
                  <label className="layer-label">
                    <input
                      type="checkbox"
                      checked={layers.province}
                      onChange={() => toggleLayer('province')}
                    />
                    <span className="dot" style={{ background: '#0f172a' }} />
                    1. Địa giới hành chính tỉnh
                  </label>
                </div>
              </div>

              <div className={`layer-card ${layers.wards ? 'active' : ''}`}>
                <div className="layer-row">
                  <label className="layer-label">
                    <input
                      type="checkbox"
                      checked={layers.wards}
                      onChange={() => toggleLayer('wards')}
                    />
                    <span className="dot" style={{ background: '#475569' }} />
                    2. Ranh giới xã / phường ({wardsList.length})
                  </label>
                </div>
              </div>

              <div className={`layer-card ${layers.roads ? 'active' : ''}`}>
                <div className="layer-row">
                  <label className="layer-label">
                    <input
                      type="checkbox"
                      checked={layers.roads}
                      onChange={() => toggleLayer('roads')}
                    />
                    <span className="dot" style={{ background: '#ea580c' }} />
                    3. Đường phố, ngõ ngách (MVT)
                  </label>
                </div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                  Zoom vào cấp phường/xã (z≥12) để xem chi tiết ngõ ngách.
                </div>
              </div>

              <div className={`layer-card ${layers.pois ? 'active' : ''}`}>
                <div className="layer-row">
                  <label className="layer-label">
                    <input
                      type="checkbox"
                      checked={layers.pois}
                      onChange={() => toggleLayer('pois')}
                    />
                    <span className="dot" style={{ background: '#10b981' }} />
                    4. Hệ thống PoI địa bàn
                  </label>
                </div>
                {layers.pois && (
                  <div className="control-group">
                    <label>Lọc nhóm PoI:</label>
                    <select
                      className="select-input"
                      value={poiCategory}
                      onChange={(e) => setPoiCategory(e.target.value)}
                    >
                      <option value="all">Tất cả nhóm PoI</option>
                      {(summary?.poi_categories || []).map((c) => (
                        <option key={c.category} value={c.category}>
                          {c.category} ({c.count.toLocaleString('vi-VN')})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className={`layer-card ${layers.population ? 'active' : ''}`}>
                <div className="layer-row">
                  <label className="layer-label">
                    <input
                      type="checkbox"
                      checked={layers.population}
                      onChange={() => toggleLayer('population')}
                    />
                    <span className="dot" style={{ background: '#2563eb' }} />
                    5. Dân số theo phường/xã
                  </label>
                </div>
                {layers.population && (
                  <div className="control-group">
                    <label>Chỉ số tô màu:</label>
                    <select
                      className="select-input"
                      value={populationMetric}
                      onChange={(e) =>
                        setPopulationMetric(e.target.value as 'population' | 'population_density')
                      }
                    >
                      <option value="population">Tổng dân số (người)</option>
                      <option value="population_density">Mật độ dân số (người/km²)</option>
                    </select>
                    <label style={{ marginTop: 8 }}>
                      Độ mờ lớp dân số: {Math.round(populationOpacity * 100)}%
                    </label>
                    <input
                      type="range"
                      min={0.1}
                      max={0.9}
                      step={0.05}
                      value={populationOpacity}
                      onChange={(e) => setPopulationOpacity(Number(e.target.value))}
                      style={{ width: '100%' }}
                    />
                  </div>
                )}
              </div>

              <div className={`layer-card ${layers.companies ? 'active' : ''}`}>
                <div className="layer-row">
                  <label className="layer-label">
                    <input
                      type="checkbox"
                      checked={layers.companies}
                      onChange={() => toggleLayer('companies')}
                    />
                    <span className="dot" style={{ background: '#7c3aed' }} />
                    6. Công ty trong tỉnh ({summary?.totals.total_companies ?? '...'})
                  </label>
                </div>
                {layers.companies && (
                  <div className="control-group">
                    <label>Lọc ngành nghề:</label>
                    <select
                      className="select-input"
                      value={companyIndustry}
                      onChange={(e) => setCompanyIndustry(e.target.value)}
                    >
                      <option value="all">Tất cả ngành nghề</option>
                      {(summary?.company_industries || []).map((ind) => (
                        <option key={ind.industry} value={ind.industry}>
                          {ind.industry} ({ind.count})
                        </option>
                      ))}
                    </select>
                    <label style={{ marginTop: 8 }}>Tìm tên / MST / địa chỉ:</label>
                    <input
                      className="text-input"
                      placeholder="VD: Hyundai, xi măng, dệt may..."
                      value={companySearch}
                      onChange={(e) => setCompanySearch(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div className="section-title">Cấu hình WeMap SDK</div>
              <div className="layer-card">
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 5 }}>
                  WeMap Access Token
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="text-input"
                    placeholder="Dán token WeMap..."
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                  />
                  <button className="btn-primary" onClick={applyToken}>
                    Lưu
                  </button>
                </div>
              </div>
            </>
          )}

          {activeTab === 'analytics' && (
            <>
              <div className="section-title">Tổng quan thị trường Ninh Bình</div>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-value">
                    {summary ? Number(summary.totals.total_population).toLocaleString('vi-VN') : '...'}
                  </div>
                  <div className="kpi-label">Tổng dân số</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-value">{summary?.totals.total_wards ?? '...'}</div>
                  <div className="kpi-label">Xã / Phường</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-value">
                    {summary ? summary.totals.total_pois.toLocaleString('vi-VN') : '...'}
                  </div>
                  <div className="kpi-label">Điểm PoI</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-value">
                    {summary ? summary.totals.total_companies.toLocaleString('vi-VN') : '...'}
                  </div>
                  <div className="kpi-label">Công ty có tọa độ</div>
                </div>
              </div>

              <div className="section-title">Phân bố ngành nghề doanh nghiệp</div>
              {(summary?.company_industries || []).map((ind) => {
                const max = summary?.company_industries[0]?.count || 1;
                return (
                  <div key={ind.industry} className="bar-row">
                    <div className="bar-meta">
                      <span>{ind.industry}</span>
                      <b>{ind.count}</b>
                    </div>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{ width: `${(ind.count / max) * 100}%`, background: '#7c3aed' }}
                      />
                    </div>
                  </div>
                );
              })}

              <div className="section-title">Top khu vực đông dân nhưng ít PoI (Tiềm năng mở rộng)</div>
              {(summary?.underserved_opportunity_wards || []).slice(0, 6).map((w) => (
                <div key={w.osm_id} className="ward-item" onClick={() => focusWard(w.osm_id)}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{w.name}</div>
                  <div style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>
                    Dân số: {w.population.toLocaleString('vi-VN')} • PoI: {w.poi_count} ({w.poi_per_10k} PoI/10k dân)
                  </div>
                </div>
              ))}
            </>
          )}

          {activeTab === 'wards' && (
            <>
              {wardDetail ? (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div className="section-title" style={{ margin: 0 }}>
                      Chi tiết khu vực
                    </div>
                    <button className="btn-secondary" onClick={() => setSelectedWardId(null)}>
                      <X size={12} /> Bỏ chọn
                    </button>
                  </div>
                  <h2 style={{ margin: '8px 0 4px', fontSize: 16 }}>{wardDetail.ward.name}</h2>
                  <div className="kpi-grid" style={{ marginTop: 8 }}>
                    <div className="kpi-card">
                      <div className="kpi-value">
                        {wardDetail.ward.population?.toLocaleString('vi-VN')}
                      </div>
                      <div className="kpi-label">Dân số ({wardDetail.ward.area_km2} km²)</div>
                    </div>
                    <div className="kpi-card">
                      <div className="kpi-value">
                        {wardDetail.ward.population_density?.toLocaleString('vi-VN')}
                      </div>
                      <div className="kpi-label">Mật độ (người/km²)</div>
                    </div>
                    <div className="kpi-card">
                      <div className="kpi-value">{wardDetail.ward.poi_count}</div>
                      <div className="kpi-label">Điểm PoI</div>
                    </div>
                    <div className="kpi-card">
                      <div className="kpi-value">{wardDetail.ward.company_count}</div>
                      <div className="kpi-label">Công ty</div>
                    </div>
                  </div>

                  <div className="section-title">Cơ cấu PoI tại địa bàn</div>
                  {wardDetail.poi_breakdown.slice(0, 6).map((p) => (
                    <div key={p.category} className="bar-meta">
                      <span>{p.category}</span>
                      <b>{p.count}</b>
                    </div>
                  ))}

                  <div className="section-title">
                    <Building2 size={12} style={{ verticalAlign: 'middle' }} /> Doanh nghiệp tiêu biểu
                  </div>
                  {wardDetail.sample_companies.length === 0 ? (
                    <div style={{ fontSize: 12, color: '#64748b' }}>
                      Chưa ghi nhận công ty trong mẫu dữ liệu tại đơn vị này.
                    </div>
                  ) : (
                    wardDetail.sample_companies.map((c) => (
                      <div key={c.id} className="ward-item" style={{ cursor: 'default' }}>
                        <div style={{ fontWeight: 600, fontSize: 12 }}>{c.name}</div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>
                          {c.industry} {c.tax_code ? `• MST: ${c.tax_code}` : ''}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <>
                  <div style={{ position: 'relative', marginBottom: 10 }}>
                    <Search
                      size={14}
                      style={{ position: 'absolute', left: 9, top: 9, color: '#94a3b8' }}
                    />
                    <input
                      className="text-input"
                      style={{ paddingLeft: 28 }}
                      placeholder="Tìm xã, phường..."
                      value={wardSearch}
                      onChange={(e) => setWardSearch(e.target.value)}
                    />
                  </div>
                  {filteredWards.map((w) => (
                    <div key={w.osm_id} className="ward-item" onClick={() => focusWard(w.osm_id)}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{w.name}</div>
                      <div style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>
                        Dân số: {w.population?.toLocaleString('vi-VN')} • {w.area_km2} km² • PoI: {w.poi_count} • Cty: {w.company_count}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      </aside>

      <MapView
        apiUrl={API_URL}
        wemapToken={wemapToken}
        layers={layers}
        populationMetric={populationMetric}
        populationOpacity={populationOpacity}
        poiCategory={poiCategory}
        companyIndustry={companyIndustry}
        companySearch={companySearch}
        selectedWardId={selectedWardId}
        onSelectWard={setSelectedWardId}
        flyToCoords={flyToCoords}
      />
    </div>
  );
}
