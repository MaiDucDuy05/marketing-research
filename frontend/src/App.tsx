import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Box,
  Building2,
  ChevronDown,
  ClipboardCheck,
  Database,
  Globe,
  Layers,
  Lock,
  Map as MapIcon,
  MapPin,
  Megaphone,
  PanelLeftClose,
  Phone,
  Route,
  Search,
  Sparkles,
  Store,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import MapView from './components/MapView';
import AnalyticsPage from './components/AnalyticsPage';
import InternalPortal from './components/InternalPortal';
import MarketingHubPage from './components/MarketingHubPage';
import PublicSurveyPage from './components/PublicSurveyPage';
import ResearchPage from './components/ResearchPage';
import ChatDrawer from './components/ChatDrawer';
import type {
  BasemapStyle,
  ChartsData,
  ChatMapAction,
  ChatOverlay,
  CoastalAnalytics,
  LayerVisibility,
  Map3DSettings,
  PopulationMetric,
  SummaryData,
  WardAnalytics,
  WardProps,
} from './types';

const RAW_API_URL = import.meta.env.VITE_API_URL;
const API_URL =
  RAW_API_URL === 'same-origin' || RAW_API_URL === ''
    ? window.location.origin
    : RAW_API_URL || 'http://localhost:4000';
const WEMAP_TOKEN = import.meta.env.VITE_WEMAP_TOKEN || '';

type WardSortKey = 'population' | 'rwi' | 'poi' | 'company';
type AppPage = 'map' | 'analytics' | 'data' | 'research' | 'marketing';

function isInternalPathname(): boolean {
  const p = window.location.pathname;
  return p === '/internal' || p.startsWith('/internal/');
}

function getSurveyProjectId(): number | null {
  const m = window.location.pathname.match(/^\/survey\/(\d+)\/?$/);
  return m ? Number(m[1]) : null;
}

function getInitialPage(): AppPage {
  const h = window.location.hash.replace('#', '');
  if (h === 'analytics' || h === 'data' || h === 'research' || h === 'marketing') return h;
  return 'map';
}

function compactNum(n: number | string | undefined | null): string {
  const num = Number(n ?? 0);
  if (!Number.isFinite(num)) return '0';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2).replace('.', ',')}M`;
  if (num >= 10_000) return `${(num / 1_000).toFixed(1).replace('.', ',')}k`;
  return num.toLocaleString('vi-VN');
}

function sliderBg(value: number, min: number, max: number) {
  const pct = ((value - min) / (max - min)) * 100;
  return `linear-gradient(90deg, #2563eb 0%, #2563eb ${pct}%, #e2e8f0 ${pct}%, #e2e8f0 100%)`;
}

function safeHref(url: string | null): string | null {
  if (!url) return null;
  const s = url.trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(s)) return `https://${s}`;
  return null;
}

export default function App() {
  const [inInternalPortal, setInInternalPortal] = useState<boolean>(() => {
    if (isInternalPathname()) return true;
    if (window.location.hash === '#internal') {
      window.history.replaceState(null, '', '/internal');
      return true;
    }
    return false;
  });
  const [page, setPage] = useState<AppPage>(getInitialPage);
  const [marketingPrefill, setMarketingPrefill] = useState<{
    tab: 'compare' | 'campaign';
    osmIds: number[];
    ts: number;
  } | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<'layers' | 'analytics' | 'wards'>('layers');
  const [basemapStyle, setBasemapStyle] = useState<BasemapStyle>('osm-bright');

  const [layers, setLayers] = useState<LayerVisibility>({
    province: true,
    wards: true,
    population: true,
    rwiPoints: false,
    roads: true,
    pois: true,
    companies: true,
    landUse: false,
    connectivity: false,
    nightlights: false,
    cellTowers: false,
    coastal: false,
    maritimeTraffic: false,
    ocean: false,
  });

  const [expanded, setExpanded] = useState<{ pois: boolean; population: boolean; companies: boolean }>({
    pois: false,
    population: true,
    companies: false,
  });

  const [mode3D, setMode3D] = useState<Map3DSettings>({
    enabled: false,
    buildings: true,
    populationExtrusion: true,
    terrain: false,
    pitch: 55,
    extrusionScale: 1,
  });

  const [populationMetric, setPopulationMetric] = useState<PopulationMetric>('population');
  const [populationOpacity, setPopulationOpacity] = useState<number>(0.55);
  const [poiCategory, setPoiCategory] = useState<string>('all');
  const [companyIndustry, setCompanyIndustry] = useState<string>('all');
  const [companySearch, setCompanySearch] = useState<string>('');
  const [wardSearch, setWardSearch] = useState<string>('');
  const [wardSort, setWardSort] = useState<WardSortKey>('population');

  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [chartsData, setChartsData] = useState<ChartsData | null>(null);
  const [coastalData, setCoastalData] = useState<CoastalAnalytics | null>(null);
  const [wardsList, setWardsList] = useState<WardProps[]>([]);
  const [wardCentroids, setWardCentroids] = useState<Map<number, [number, number]>>(new Map());
  const [selectedWardId, setSelectedWardId] = useState<number | null>(null);
  const [wardDetail, setWardDetail] = useState<WardAnalytics | null>(null);
  const [flyToCoords, setFlyToCoords] = useState<{
    lng: number;
    lat: number;
    zoom: number;
    pitch?: number;
    bearing?: number;
    ts: number;
  } | null>(null);
  const [fitBoundsRequest, setFitBoundsRequest] = useState<{
    bounds: [[number, number], [number, number]];
    ts: number;
  } | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatOverlays, setChatOverlays] = useState<ChatOverlay[]>([]);
  const [resetSignal, setResetSignal] = useState(0);

  const navigatePage = (next: AppPage) => {
    if (inInternalPortal) {
      window.history.pushState(null, '', `/#${next}`);
      setInInternalPortal(false);
    } else {
      window.location.hash = next;
    }
    setPage(next);
    if (next === 'map') {
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }
  };

  const openInternalPortal = () => {
    window.history.pushState(null, '', '/internal');
    setInInternalPortal(true);
  };

  const goBackPublic = (targetPage: AppPage = 'map') => {
    window.history.pushState(null, '', targetPage === 'map' ? '/' : `/#${targetPage}`);
    setInInternalPortal(false);
    setPage(targetPage);
    if (targetPage === 'map') {
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }
  };

  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === '#internal') {
        window.history.replaceState(null, '', '/internal');
        setInInternalPortal(true);
        return;
      }
      if (isInternalPathname()) {
        setInInternalPortal(true);
        return;
      }
      const next = getInitialPage();
      setInInternalPortal(false);
      setPage(next);
      if (next === 'map') requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    };
    const onPop = () => {
      setInInternalPortal(isInternalPathname());
      setPage(getInitialPage());
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('popstate', onPop);
    };
  }, []);

  useEffect(() => {
    if (inInternalPortal && wardsList.length > 0) return;
    fetch(`${API_URL}/api/analytics/summary`)
      .then((r) => r.json())
      .then(setSummary)
      .catch(() => {});

    fetch(`${API_URL}/api/analytics/charts`)
      .then((r) => r.json())
      .then(setChartsData)
      .catch(() => {});

    fetch(`${API_URL}/api/analytics/coastal`)
      .then((r) => r.json())
      .then(setCoastalData)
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
    const list = q ? wardsList.filter((w) => w.name.toLowerCase().includes(q)) : [...wardsList];
    list.sort((a, b) => {
      if (wardSort === 'rwi') return Number(b.rwi_mean ?? -1) - Number(a.rwi_mean ?? -1);
      if (wardSort === 'poi') return (b.poi_count ?? 0) - (a.poi_count ?? 0);
      if (wardSort === 'company') return (b.company_count ?? 0) - (a.company_count ?? 0);
      return (b.population ?? 0) - (a.population ?? 0);
    });
    return list;
  }, [wardsList, wardSearch, wardSort]);

  const toggleLayer = (key: keyof LayerVisibility) =>
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));

  const toggleExpand = (key: 'pois' | 'population' | 'companies') =>
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  const allCoreOn =
    layers.province &&
    layers.wards &&
    layers.roads &&
    layers.pois &&
    layers.population &&
    layers.companies;

  const toggleAllCore = () => {
    const next = !allCoreOn;
    setLayers((prev) => ({
      ...prev,
      province: next,
      wards: next,
      roads: next,
      pois: next,
      population: next,
      companies: next,
    }));
  };

  const focusWard = (osmId: number) => {
    setSelectedWardId(osmId);
    const c = wardCentroids.get(osmId);
    if (c) setFlyToCoords({ lng: c[0], lat: c[1], zoom: 12.2, ts: Date.now() });
  };

  const jumpToWardFromReport = (osmId: number) => {
    navigatePage('map');
    setTimeout(() => focusWard(osmId), 80);
  };

  const toggle3D = () => setMode3D((prev) => ({ ...prev, enabled: !prev.enabled }));

  const executeMapActions = (actions: ChatMapAction[], overlays: ChatOverlay[]) => {
    const needsMapSwitch =
      overlays.length > 0 ||
      actions.some((a) =>
        ['fly_to', 'fly_to_preset', 'fit_bounds', 'set_layers', 'set_metric', 'set_3d', 'set_basemap'].includes(
          a.type
        )
      );
    if (needsMapSwitch && page !== 'map') {
      navigatePage('map');
    }
    if (overlays.length > 0) {
      setChatOverlays(overlays);
    }
    for (const a of actions) {
      if (a.type === 'clear_overlays') {
        setChatOverlays([]);
      } else if (a.type === 'set_basemap' && a.basemap) {
        setBasemapStyle(a.basemap);
      } else if (a.type === 'set_metric' && a.metric) {
        setPopulationMetric(a.metric);
        setLayers((prev) => ({ ...prev, population: true }));
      } else if (a.type === 'set_layers' && a.layers) {
        setLayers((prev) => ({ ...prev, ...a.layers }));
      } else if (a.type === 'set_poi_category' && a.category) {
        setPoiCategory(a.category);
        setLayers((prev) => ({ ...prev, pois: true }));
      } else if (a.type === 'set_company_industry' && a.industry) {
        setCompanyIndustry(a.industry);
        setLayers((prev) => ({ ...prev, companies: true }));
      } else if (a.type === 'set_3d' && a.settings) {
        setMode3D((prev) => ({ ...prev, ...a.settings }));
      } else if (a.type === 'fly_to_preset' && a.preset) {
        handleFlyPreset(a.preset);
      } else if (a.type === 'fit_bounds' && a.bounds) {
        setTimeout(() => setFitBoundsRequest({ bounds: a.bounds!, ts: Date.now() }), needsMapSwitch ? 120 : 0);
      } else if (a.type === 'fly_to' && a.lng !== undefined && a.lat !== undefined) {
        if (a.ward_osm_id) setSelectedWardId(a.ward_osm_id);
        setTimeout(
          () =>
            setFlyToCoords({
              lng: a.lng!,
              lat: a.lat!,
              zoom: a.zoom ?? 12.6,
              ts: Date.now(),
            }),
          needsMapSwitch ? 120 : 0
        );
      }
    }
  };

  const handleFlyPreset = (preset: 'province' | 'hoalu' | 'namdinh' | 'phuly' | 'trangan') => {
    if (preset === 'province') {
      setSelectedWardId(null);
      setResetSignal((s) => s + 1);
      return;
    }
    if (preset === 'hoalu') {
      setMode3D((prev) => ({ ...prev, enabled: true, buildings: true, terrain: false, pitch: 60 }));
      setFlyToCoords({ lng: 105.975, lat: 20.253, zoom: 14.8, pitch: 60, bearing: -25, ts: Date.now() });
      return;
    }
    if (preset === 'namdinh') {
      setMode3D((prev) => ({ ...prev, enabled: true, buildings: true, terrain: false, pitch: 60 }));
      setFlyToCoords({ lng: 106.168, lat: 20.434, zoom: 14.8, pitch: 60, bearing: -20, ts: Date.now() });
      return;
    }
    if (preset === 'phuly') {
      setMode3D((prev) => ({ ...prev, enabled: true, buildings: true, terrain: false, pitch: 58 }));
      setFlyToCoords({ lng: 105.915, lat: 20.541, zoom: 14.6, pitch: 58, bearing: -15, ts: Date.now() });
      return;
    }
    if (preset === 'trangan') {
      setMode3D((prev) => ({
        ...prev,
        enabled: true,
        terrain: true,
        populationExtrusion: false,
        pitch: 62,
      }));
      setFlyToCoords({ lng: 105.908, lat: 20.252, zoom: 12.8, pitch: 62, bearing: -35, ts: Date.now() });
    }
  };

  const renderSwitch = (checked: boolean, onChange: () => void, ariaLabel: string) => (
    <label className="switch" aria-label={ariaLabel} onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span className="switch-track">
        <span className="switch-thumb" />
      </span>
    </label>
  );

  if (inInternalPortal) {
    return (
      <InternalPortal
        apiUrl={API_URL}
        onBackPublic={() => goBackPublic('map')}
        onSelectWardOnMap={(osmId) => {
          goBackPublic('map');
          setTimeout(() => jumpToWardFromReport(osmId), 80);
        }}
      />
    );
  }

  const surveyProjectId = getSurveyProjectId();
  if (surveyProjectId !== null) {
    return (
      <PublicSurveyPage
        apiUrl={API_URL}
        projectId={surveyProjectId}
        onBackHome={() => goBackPublic('map')}
      />
    );
  }

  return (
    <div className="root-layout">
      {/* Persistent Slim Top Navigation Bar */}
      <header className="topbar">
        <div className="topbar-left">
          <div className="topbar-brand" onClick={() => navigatePage('map')}>
            <div className="brand-mark sm">
              <MapIcon size={15} color="#ffffff" />
            </div>
            <span className="topbar-name">Ninh Bình</span>
            <span className="topbar-tag">Market Research</span>
          </div>
        </div>

        <nav className="topbar-nav" aria-label="Điều hướng chính">
          <button
            className={`nav-link ${page === 'map' ? 'active' : ''}`}
            onClick={() => navigatePage('map')}
          >
            <MapIcon size={14} /> Bản đồ GIS
          </button>
          <button
            className={`nav-link ${page === 'analytics' ? 'active' : ''}`}
            onClick={() => navigatePage('analytics')}
          >
            <BarChart3 size={14} /> Phân tích &amp; Biểu đồ
          </button>
          <button
            className={`nav-link ${page === 'data' ? 'active' : ''}`}
            onClick={() => navigatePage('data')}
          >
            <Database size={14} /> Dữ liệu &amp; Kiến trúc
          </button>
          <button
            className="nav-link"
            onClick={openInternalPortal}
            title="Mở trang riêng Cổng Dữ liệu nội bộ (yêu cầu đăng nhập)"
          >
            <Lock size={13} /> Cổng nội bộ
          </button>
          <button
            className={`nav-link ${page === 'research' ? 'active' : ''}`}
            onClick={() => navigatePage('research')}
          >
            <ClipboardCheck size={14} /> Nghiên cứu 4 bước
          </button>
          <button
            className={`nav-link ${page === 'marketing' ? 'active' : ''}`}
            onClick={() => navigatePage('marketing')}
          >
            <Megaphone size={14} /> Công cụ MKT
          </button>
        </nav>

        <div className="topbar-right tabular">
          <span className="topbar-status">
            <span className="live-dot" />
            {wardsList.length || 129} xã/phường • {summary ? compactNum(summary.totals.total_pois) : '—'} PoI
          </span>
          <button
            className={`topbar-ai-btn ${chatOpen ? 'active' : ''}`}
            onClick={() => setChatOpen((o) => !o)}
          >
            <Sparkles size={14} /> Trợ lý AI
          </button>
        </div>
      </header>

      {/* Main Map Workspace (kept mounted for instant 0ms switching) */}
      <div className={`app-shell ${page === 'map' ? '' : 'hidden-view'}`}>
        <aside className={`sidebar ${sidebarOpen ? '' : 'collapsed'}`}>
          <div className="sidebar-header">
            <div className="brand-row">
              <div className="brand-left">
                <div style={{ minWidth: 0 }}>
                  <h1 className="brand-title">Không gian Bản đồ 2D / 3D</h1>
                  <p className="brand-sub">
                    WeMap SDK • {wardsList.length || 129} xã/phường • 2025
                  </p>
                </div>
              </div>
              <button
                className="icon-btn-dark"
                onClick={() => setSidebarOpen(false)}
                title="Thu gọn thanh bên"
                aria-label="Thu gọn thanh bên"
              >
                <PanelLeftClose size={15} />
              </button>
            </div>

          <div className="header-stats tabular">
            <div className="header-stat">
              <div className="header-stat-val">
                {summary ? compactNum(summary.totals.total_population) : '—'}
              </div>
              <div className="header-stat-lbl">Dân số</div>
            </div>
            <div className="header-stat">
              <div className="header-stat-val">
                {summary ? compactNum(summary.totals.total_pois) : '—'}
              </div>
              <div className="header-stat-lbl">Điểm PoI</div>
            </div>
            <div className="header-stat">
              <div className="header-stat-val">
                {summary ? summary.totals.total_companies.toLocaleString('vi-VN') : '—'}
              </div>
              <div className="header-stat-lbl">Doanh nghiệp</div>
            </div>
          </div>
        </div>

        <div className="tab-bar-wrap">
          <div className="tab-bar" role="tablist">
            <button
              role="tab"
              aria-selected={activeTab === 'layers'}
              className={`tab-btn ${activeTab === 'layers' ? 'active' : ''}`}
              onClick={() => setActiveTab('layers')}
            >
              <Layers size={13} /> Lớp bản đồ
            </button>
            <button
              role="tab"
              aria-selected={activeTab === 'analytics'}
              className={`tab-btn ${activeTab === 'analytics' ? 'active' : ''}`}
              onClick={() => setActiveTab('analytics')}
            >
              <BarChart3 size={13} /> Thị trường
            </button>
            <button
              role="tab"
              aria-selected={activeTab === 'wards'}
              className={`tab-btn ${activeTab === 'wards' ? 'active' : ''}`}
              onClick={() => setActiveTab('wards')}
            >
              <MapPin size={13} /> Địa bàn
            </button>
          </div>
        </div>

        <div className="sidebar-body">
          {activeTab === 'layers' && (
            <>
              <div className="section-header">
                <span className="section-title">6 lớp dữ liệu chính</span>
                <button className="link-btn" onClick={toggleAllCore}>
                  {allCoreOn ? 'Ẩn tất cả' : 'Hiện tất cả'}
                </button>
              </div>

              <div className="layer-list">
                {/* Layer 1 */}
                <div className={`layer-card ${layers.province ? 'on' : ''}`}>
                  <div className="layer-head">
                    <div className="layer-icon" style={{ background: '#f1f5f9', color: '#0f172a' }}>
                      <MapIcon size={15} />
                    </div>
                    <div className="layer-meta" onClick={() => toggleLayer('province')}>
                      <div className="layer-name-row">
                        <span className="layer-name">Địa giới tỉnh</span>
                        <span className="count-pill">1</span>
                      </div>
                      <div className="layer-desc">Ranh giới hành chính • OSM</div>
                    </div>
                    <div className="layer-actions">
                      {renderSwitch(layers.province, () => toggleLayer('province'), 'Bật địa giới tỉnh')}
                    </div>
                  </div>
                </div>

                {/* Layer 2 */}
                <div className={`layer-card ${layers.wards ? 'on' : ''}`}>
                  <div className="layer-head">
                    <div className="layer-icon" style={{ background: '#f1f5f9', color: '#334155' }}>
                      <MapPin size={15} />
                    </div>
                    <div className="layer-meta" onClick={() => toggleLayer('wards')}>
                      <div className="layer-name-row">
                        <span className="layer-name">Ranh giới xã / phường</span>
                        <span className="count-pill">{wardsList.length || 129}</span>
                      </div>
                      <div className="layer-desc">32 phường, 97 xã • NQ 1674</div>
                    </div>
                    <div className="layer-actions">
                      {renderSwitch(layers.wards, () => toggleLayer('wards'), 'Bật ranh giới xã phường')}
                    </div>
                  </div>
                </div>

                {/* Layer 3 */}
                <div className={`layer-card ${layers.roads ? 'on' : ''}`}>
                  <div className="layer-head">
                    <div className="layer-icon" style={{ background: '#fff7ed', color: '#ea580c' }}>
                      <Route size={15} />
                    </div>
                    <div className="layer-meta" onClick={() => toggleLayer('roads')}>
                      <div className="layer-name-row">
                        <span className="layer-name">Đường phố &amp; ngõ ngách</span>
                        <span className="count-pill">
                          {summary ? compactNum(summary.totals.total_roads) : '...'}
                        </span>
                      </div>
                      <div className="layer-desc">OSM + Overture • Click xem tốc độ</div>
                    </div>
                    <div className="layer-actions">
                      {renderSwitch(layers.roads, () => toggleLayer('roads'), 'Bật đường phố')}
                    </div>
                  </div>
                </div>

                {/* Layer 4 */}
                <div className={`layer-card ${layers.pois ? 'on' : ''}`}>
                  <div className="layer-head">
                    <div className="layer-icon" style={{ background: '#ecfdf5', color: '#059669' }}>
                      <Store size={15} />
                    </div>
                    <div className="layer-meta" onClick={() => toggleExpand('pois')}>
                      <div className="layer-name-row">
                        <span className="layer-name">Hệ thống PoI</span>
                        <span className="count-pill">
                          {summary ? summary.totals.total_pois.toLocaleString('vi-VN') : '...'}
                        </span>
                      </div>
                      <div className="layer-desc">
                        {poiCategory === 'all' ? 'Overture + OSM • 14 nhóm' : poiCategory}
                      </div>
                    </div>
                    <div className="layer-actions">
                      <button
                        className={`expand-btn ${expanded.pois ? 'open' : ''}`}
                        onClick={() => toggleExpand('pois')}
                        title="Bộ lọc PoI"
                      >
                        <ChevronDown size={14} />
                      </button>
                      {renderSwitch(layers.pois, () => toggleLayer('pois'), 'Bật PoI')}
                    </div>
                  </div>
                  {expanded.pois && (
                    <div className="layer-body">
                      <div className="field">
                        <span className="field-label">Nhóm PoI</span>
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
                    </div>
                  )}
                </div>

                {/* Layer 5 */}
                <div className={`layer-card ${layers.population ? 'on' : ''}`}>
                  <div className="layer-head">
                    <div className="layer-icon" style={{ background: '#eff6ff', color: '#2563eb' }}>
                      <Users size={15} />
                    </div>
                    <div className="layer-meta" onClick={() => toggleExpand('population')}>
                      <div className="layer-name-row">
                        <span className="layer-name">Dân số &amp; Sức mua</span>
                        <span className="count-pill">RWI</span>
                      </div>
                      <div className="layer-desc">
                        {populationMetric === 'population'
                          ? 'Tổng dân số • WorldPop'
                          : populationMetric === 'population_density'
                          ? 'Mật độ (người/km²)'
                          : populationMetric === 'digital_score'
                          ? 'Sẵn sàng số • Ookla 2026-Q3'
                          : populationMetric === 'pop_growth_25_30_pct'
                          ? 'Dự báo tăng dân 2025–2030'
                          : populationMetric === 'lc_built_pct'
                          ? 'Độ đô thị hóa • ESA 10m'
                          : populationMetric === 'ntl_mean_2025'
                          ? 'Kinh tế đêm • NASA VIIRS 2025'
                          : populationMetric === 'ntl_growth_22_25_pct'
                          ? 'Tăng trưởng đêm 2022–2025'
                          : 'Chỉ số sức mua Meta RWI'}
                      </div>
                    </div>
                    <div className="layer-actions">
                      <button
                        className={`expand-btn ${expanded.population ? 'open' : ''}`}
                        onClick={() => toggleExpand('population')}
                        title="Tùy chỉnh lớp dân số"
                      >
                        <ChevronDown size={14} />
                      </button>
                      {renderSwitch(
                        layers.population,
                        () => toggleLayer('population'),
                        'Bật dân số & sức mua'
                      )}
                    </div>
                  </div>
                  {expanded.population && (
                    <div className="layer-body">
                      <div className="field">
                        <span className="field-label">Chỉ số tô màu</span>
                        <select
                          className="select-input"
                          value={populationMetric}
                          onChange={(e) => setPopulationMetric(e.target.value as PopulationMetric)}
                        >
                          <option value="population">Tổng dân số (người)</option>
                          <option value="population_density">Mật độ dân số (người/km²)</option>
                          <option value="rwi_mean">Sức mua / giàu có (Meta RWI)</option>
                          <option value="digital_score">Sẵn sàng số (Ookla 2026-Q3)</option>
                          <option value="pop_growth_25_30_pct">Dự báo tăng dân 2025–2030 (%)</option>
                          <option value="lc_built_pct">% Đất xây dựng (ESA WorldCover 10m)</option>
                          <option value="ntl_mean_2025">Ánh sáng kinh tế đêm (NASA VIIRS 2025)</option>
                          <option value="ntl_growth_22_25_pct">Tăng trưởng kinh tế đêm 2022–2025 (%)</option>
                        </select>
                      </div>
                      <div className="field">
                        <div className="field-label">
                          <span>Độ mờ lớp tô</span>
                          <span className="tabular">{Math.round(populationOpacity * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          className="slider"
                          min={0.1}
                          max={0.9}
                          step={0.05}
                          value={populationOpacity}
                          style={{ background: sliderBg(populationOpacity, 0.1, 0.9) }}
                          onChange={(e) => setPopulationOpacity(Number(e.target.value))}
                        />
                      </div>
                      <label className="switch-row">
                        <span>Lưới điểm RWI ({summary?.totals.total_rwi_points ?? 719})</span>
                        <span className="switch">
                          <input
                            type="checkbox"
                            checked={layers.rwiPoints}
                            onChange={() => toggleLayer('rwiPoints')}
                          />
                          <span className="switch-track">
                            <span className="switch-thumb" />
                          </span>
                        </span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Layer 6 */}
                <div className={`layer-card ${layers.companies ? 'on' : ''}`}>
                  <div className="layer-head">
                    <div className="layer-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}>
                      <Building2 size={15} />
                    </div>
                    <div className="layer-meta" onClick={() => toggleExpand('companies')}>
                      <div className="layer-name-row">
                        <span className="layer-name">Doanh nghiệp</span>
                        <span className="count-pill">
                          {summary ? summary.totals.total_companies.toLocaleString('vi-VN') : '...'}
                        </span>
                      </div>
                      <div className="layer-desc">
                        {companyIndustry === 'all' ? '100% có tọa độ & xã/phường' : companyIndustry}
                      </div>
                    </div>
                    <div className="layer-actions">
                      <button
                        className={`expand-btn ${expanded.companies ? 'open' : ''}`}
                        onClick={() => toggleExpand('companies')}
                        title="Bộ lọc doanh nghiệp"
                      >
                        <ChevronDown size={14} />
                      </button>
                      {renderSwitch(layers.companies, () => toggleLayer('companies'), 'Bật doanh nghiệp')}
                    </div>
                  </div>
                  {expanded.companies && (
                    <div className="layer-body">
                      <div className="field">
                        <span className="field-label">Ngành nghề</span>
                        <select
                          className="select-input"
                          value={companyIndustry}
                          onChange={(e) => setCompanyIndustry(e.target.value)}
                        >
                          <option value="all">Tất cả ngành nghề</option>
                          {(summary?.company_industries || []).map((ind) => (
                            <option key={ind.industry} value={ind.industry}>
                              {ind.industry} ({ind.count.toLocaleString('vi-VN')})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <span className="field-label">Tìm kiếm</span>
                        <div className="search-wrap">
                          <Search size={13} className="search-icon" />
                          <input
                            className="text-input"
                            placeholder="Tên công ty, địa chỉ..."
                            value={companySearch}
                            onChange={(e) => setCompanySearch(e.target.value)}
                          />
                          {companySearch && (
                            <button
                              className="search-clear"
                              onClick={() => setCompanySearch('')}
                              aria-label="Xóa tìm kiếm"
                            >
                              <X size={11} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="section-title">Nâng cao</div>
              <div className={`layer-card ${layers.landUse ? 'on' : ''}`}>
                <div className="layer-head">
                  <div className="layer-icon" style={{ background: '#fff7ed', color: '#ea580c' }}>
                    <Layers size={15} />
                  </div>
                  <div className="layer-meta" onClick={() => toggleLayer('landUse')}>
                    <div className="layer-name-row">
                      <span className="layer-name">Khu CN &amp; Thương mại</span>
                      <span className="count-pill">
                        {summary?.totals.total_industrial_zones ?? 127} KCN
                      </span>
                    </div>
                    <div className="layer-desc">
                      Overture Land Use • {summary?.totals.total_industrial_ha ? `${Number(summary.totals.total_industrial_ha).toLocaleString('vi-VN')} ha` : '4.939 ha'}
                    </div>
                  </div>
                  <div className="layer-actions">
                    {renderSwitch(layers.landUse, () => toggleLayer('landUse'), 'Bật khu công nghiệp & thương mại')}
                  </div>
                </div>
              </div>

              <div className={`layer-card ${layers.connectivity ? 'on' : ''}`}>
                <div className="layer-head">
                  <div className="layer-icon" style={{ background: '#f5f3ff', color: '#6d28d9' }}>
                    <Globe size={15} />
                  </div>
                  <div className="layer-meta" onClick={() => toggleLayer('connectivity')}>
                    <div className="layer-name-row">
                      <span className="layer-name">Lưới 4G/5G (Ookla)</span>
                      <span className="count-pill">Q3-26</span>
                    </div>
                    <div className="layer-desc">
                      {summary?.totals.avg_digital_score ? `Digital TB ${summary.totals.avg_digital_score}đ` : 'Tốc độ tải xuống ~610m'}
                    </div>
                  </div>
                  <div className="layer-actions">
                    {renderSwitch(layers.connectivity, () => toggleLayer('connectivity'), 'Bật lưới tốc độ mạng Ookla')}
                  </div>
                </div>
              </div>

              <div className={`layer-card ${layers.nightlights ? 'on' : ''}`}>
                <div className="layer-head">
                  <div className="layer-icon" style={{ background: '#fef3c7', color: '#b45309' }}>
                    <Sparkles size={15} />
                  </div>
                  <div className="layer-meta" onClick={() => toggleLayer('nightlights')}>
                    <div className="layer-name-row">
                      <span className="layer-name">Ánh sáng đêm (NASA)</span>
                      <span className="count-pill">
                        {summary?.totals.ntl_growth_pct ? `+${summary.totals.ntl_growth_pct}%` : '2025'}
                      </span>
                    </div>
                    <div className="layer-desc">
                      VIIRS Black Marble • {summary?.totals.total_ntl_cells ? `${compactNum(summary.totals.total_ntl_cells)} ô 460m` : '26.7k ô'}
                    </div>
                  </div>
                  <div className="layer-actions">
                    {renderSwitch(layers.nightlights, () => toggleLayer('nightlights'), 'Bật ánh sáng đêm NASA VIIRS')}
                  </div>
                </div>
              </div>

              <div className={`layer-card ${layers.cellTowers ? 'on' : ''}`}>
                <div className="layer-head">
                  <div className="layer-icon" style={{ background: '#fee2e2', color: '#dc2626' }}>
                    <MapPin size={15} />
                  </div>
                  <div className="layer-meta" onClick={() => toggleLayer('cellTowers')}>
                    <div className="layer-name-row">
                      <span className="layer-name">Trạm BTS viễn thông</span>
                      <span className="count-pill">
                        {summary?.totals.total_cell_towers ?? 707}
                      </span>
                    </div>
                    <div className="layer-desc">
                      Viettel • MobiFone • VinaPhone (MCC 452)
                    </div>
                  </div>
                  <div className="layer-actions">
                    {renderSwitch(layers.cellTowers, () => toggleLayer('cellTowers'), 'Bật trạm BTS viễn thông')}
                  </div>
                </div>
              </div>

              <div className={`layer-card ${layers.coastal ? 'on' : ''}`}>
                <div className="layer-head">
                  <div className="layer-icon" style={{ background: '#ccfbf1', color: '#0f766e' }}>
                    <Globe size={15} />
                  </div>
                  <div className="layer-meta" onClick={() => toggleLayer('coastal')}>
                    <div className="layer-name-row">
                      <span className="layer-name">Hạ tầng biển &amp; ven biển</span>
                      <span className="count-pill">
                        {summary?.totals.coastal_features ?? 98}
                      </span>
                    </div>
                    <div className="layer-desc">
                      Cảng/bến phà, bãi tắm, ngập mặn, VQG (OSM)
                    </div>
                  </div>
                  <div className="layer-actions">
                    {renderSwitch(layers.coastal, () => toggleLayer('coastal'), 'Bật hạ tầng ven biển')}
                  </div>
                </div>
              </div>

              <div className={`layer-card ${layers.maritimeTraffic ? 'on' : ''}`}>
                <div className="layer-head">
                  <div className="layer-icon" style={{ background: '#ffedd5', color: '#c2410c' }}>
                    <TrendingUp size={15} />
                  </div>
                  <div className="layer-meta" onClick={() => toggleLayer('maritimeTraffic')}>
                    <div className="layer-name-row">
                      <span className="layer-name">Tàu cá AIS (GFW 2025)</span>
                      <span className="count-pill">
                        {summary?.totals.maritime_traffic_grid ? compactNum(summary.totals.maritime_traffic_grid) : '22,3k'}
                      </span>
                    </div>
                    <div className="layer-desc">
                      Heatmap giờ đánh bắt AIS vịnh Bắc Bộ (~1,1 km)
                    </div>
                  </div>
                  <div className="layer-actions">
                    {renderSwitch(layers.maritimeTraffic, () => toggleLayer('maritimeTraffic'), 'Bật heatmap tàu cá AIS')}
                  </div>
                </div>
              </div>

              <div className={`layer-card ${layers.ocean ? 'on' : ''}`}>
                <div className="layer-head">
                  <div className="layer-icon" style={{ background: '#e0f2fe', color: '#0369a1' }}>
                    <Layers size={15} />
                  </div>
                  <div className="layer-meta" onClick={() => toggleLayer('ocean')}>
                    <div className="layer-name-row">
                      <span className="layer-name">Hải dương học (Copernicus)</span>
                      <span className="count-pill">
                        {summary?.totals.ocean_grid ?? 146}
                      </span>
                    </div>
                    <div className="layer-desc">
                      SST, độ mặn PSU, dòng chảy &amp; Chlorophyll-a
                    </div>
                  </div>
                  <div className="layer-actions">
                    {renderSwitch(layers.ocean, () => toggleLayer('ocean'), 'Bật lớp hải dương học')}
                  </div>
                </div>
              </div>

              <div className={`layer-card ${mode3D.enabled ? 'on' : ''}`}>
                <div className="layer-head">
                  <div className="layer-icon" style={{ background: '#eff6ff', color: '#1d4ed8' }}>
                    <Box size={15} />
                  </div>
                  <div className="layer-meta" onClick={toggle3D}>
                    <div className="layer-name-row">
                      <span className="layer-name">Bản đồ 3D</span>
                      <span className="count-pill">
                        {summary?.totals.total_buildings
                          ? compactNum(summary.totals.total_buildings)
                          : '1.39M'}
                      </span>
                    </div>
                    <div className="layer-desc">
                      {mode3D.enabled
                        ? 'Đang bật — tinh chỉnh ở góc trái bản đồ'
                        : 'Nhà 3D MS ML + Google 2.5D + DEM'}
                    </div>
                  </div>
                  <div className="layer-actions">
                    {renderSwitch(mode3D.enabled, toggle3D, 'Bật bản đồ 3D')}
                  </div>
                </div>
              </div>

              <div className="info-card">
                <b>Nguồn dữ liệu:</b> OSM, Overture Maps (2026-12), Microsoft ML, Google 2.5D, NASA
                VIIRS Black Marble (VNP46A4), OpenCelliD (MCC 452), WorldPop R2025A, ESA WorldCover
                10m, Ookla 2026-Q3, Meta RWI, Open-Meteo &amp; XTDL Ninh Bình.
              </div>
            </>
          )}

          {activeTab === 'analytics' && (
            <>
              <button
                className="bi-launch-btn"
                disabled={!chartsData}
                onClick={() => navigatePage('analytics')}
              >
                <BarChart3 size={15} />
                {chartsData
                  ? 'Mở trang Phân tích & Biểu đồ'
                  : 'Đang tải dữ liệu phân tích...'}
              </button>

              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">Tổng dân số</span>
                    <span className="kpi-icon" style={{ background: '#eff6ff', color: '#2563eb' }}>
                      <Users size={13} />
                    </span>
                  </div>
                  <div className="kpi-value">
                    {summary ? Number(summary.totals.total_population).toLocaleString('vi-VN') : '—'}
                  </div>
                  <div className="kpi-sub">
                    {summary?.totals.total_wards ?? 129} xã/phường • {summary?.totals.total_area_km2 ?? '—'} km²
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">Điểm PoI</span>
                    <span className="kpi-icon" style={{ background: '#ecfdf5', color: '#059669' }}>
                      <Store size={13} />
                    </span>
                  </div>
                  <div className="kpi-value">
                    {summary ? summary.totals.total_pois.toLocaleString('vi-VN') : '—'}
                  </div>
                  <div className="kpi-sub">
                    {summary?.totals.total_pois_overture?.toLocaleString('vi-VN') ?? 0} từ Overture
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">Doanh nghiệp</span>
                    <span className="kpi-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}>
                      <Building2 size={13} />
                    </span>
                  </div>
                  <div className="kpi-value">
                    {summary ? summary.totals.total_companies.toLocaleString('vi-VN') : '—'}
                  </div>
                  <div className="kpi-sub">100% có tọa độ &amp; đơn vị</div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">Sức mua TB</span>
                    <span className="kpi-icon" style={{ background: '#fff7ed', color: '#c2410c' }}>
                      <TrendingUp size={13} />
                    </span>
                  </div>
                  <div className="kpi-value">
                    {summary?.totals.avg_rwi ? Number(summary.totals.avg_rwi).toFixed(3) : '—'}
                  </div>
                  <div className="kpi-sub">
                    {summary?.totals.total_buildings_google_25d
                      ? `${compactNum(summary.totals.total_buildings_google_25d)} nhà 2.5D`
                      : 'Meta RWI 2,4 km'}
                  </div>
                </div>
              </div>

              {summary?.demographics && Number(summary.demographics.men) > 0 && (
                <>
                  <div className="section-title">Cơ cấu nhân khẩu học (WorldPop 100m)</div>
                  <div className="panel-card">
                    {[
                      ['Nam', Number(summary.demographics.men), '#2563eb'],
                      ['Nữ', Number(summary.demographics.women), '#ec4899'],
                      ['Trẻ em (0–4 tuổi)', Number(summary.demographics.children_0_5), '#f59e0b'],
                      ['Thanh niên (15–24)', Number(summary.demographics.youth_15_24), '#10b981'],
                      ['Phụ nữ (15–49)', Number(summary.demographics.women_15_49), '#a855f7'],
                      ['Người cao tuổi (60+)', Number(summary.demographics.elderly_60p), '#64748b'],
                    ].map(([label, val, color]) => {
                      const tot = Number(summary.totals.total_population) || 1;
                      const pct = (Number(val) / tot) * 100;
                      return (
                        <div key={String(label)} className="bar-row">
                          <div className="bar-meta">
                            <span>{label}</span>
                            <b>
                              {Number(val).toLocaleString('vi-VN')} ({pct.toFixed(1)}%)
                            </b>
                          </div>
                          <div className="bar-track">
                            <div
                              className="bar-fill"
                              style={{ width: `${Math.min(100, pct)}%`, background: String(color) }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              <div className="section-title">Phân bố ngành nghề doanh nghiệp</div>
              <div className="panel-card">
                {(summary?.company_industries || []).map((ind) => {
                  const max = summary?.company_industries[0]?.count || 1;
                  return (
                    <div key={ind.industry} className="bar-row">
                      <div className="bar-meta">
                        <span>{ind.industry}</span>
                        <b>{ind.count.toLocaleString('vi-VN')}</b>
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
              </div>

              {summary?.top_wealth_wards && summary.top_wealth_wards.length > 0 && (
                <>
                  <div className="section-title">Top sức mua cao nhất (Meta RWI)</div>
                  {summary.top_wealth_wards.slice(0, 6).map((w) => (
                    <div key={w.osm_id} className="ward-item" onClick={() => focusWard(w.osm_id)}>
                      <div className="ward-item-top">
                        <span className="ward-name">{w.name}</span>
                        <span className="mini-chip rwi">RWI {Number(w.rwi_mean).toFixed(3)}</span>
                      </div>
                      <div className="ward-chips">
                        <span className="mini-chip">{w.population.toLocaleString('vi-VN')} dân</span>
                        <span className="mini-chip">{w.poi_count.toLocaleString('vi-VN')} PoI</span>
                        <span className="mini-chip">{w.company_count} DN</span>
                      </div>
                    </div>
                  ))}
                </>
              )}

              <div className="section-title">
                <Sparkles size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                Tiềm năng mở rộng (đông dân, ít PoI)
              </div>
              {(summary?.underserved_opportunity_wards || []).slice(0, 6).map((w) => (
                <div key={w.osm_id} className="ward-item" onClick={() => focusWard(w.osm_id)}>
                  <div className="ward-item-top">
                    <span className="ward-name">{w.name}</span>
                    <span className="mini-chip opp">{w.poi_per_10k} PoI/10k</span>
                  </div>
                  <div className="ward-chips">
                    <span className="mini-chip">{w.population.toLocaleString('vi-VN')} dân</span>
                    <span className="mini-chip">{w.poi_count} PoI</span>
                    <span className="mini-chip">{w.company_count} DN</span>
                  </div>
                </div>
              ))}
            </>
          )}

          {activeTab === 'wards' && (
            <>
              {wardDetail ? (
                <div>
                  <div className="ward-detail-header">
                    <button className="back-btn" onClick={() => setSelectedWardId(null)}>
                      <ArrowLeft size={13} /> Danh sách
                    </button>
                    <span className="badge-type">{wardDetail.ward.unit_type}</span>
                  </div>

                  <h2 style={{ margin: '0 0 10px', fontSize: 17, fontWeight: 700, letterSpacing: '-0.02em' }}>
                    {wardDetail.ward.name}
                  </h2>

                  <div className="kpi-grid">
                    <div className="kpi-card">
                      <div className="kpi-label">Dân số</div>
                      <div className="kpi-value">
                        {wardDetail.ward.population?.toLocaleString('vi-VN')}
                      </div>
                      <div className="kpi-sub">{wardDetail.ward.area_km2} km²</div>
                    </div>
                    <div className="kpi-card">
                      <div className="kpi-label">Mật độ</div>
                      <div className="kpi-value">
                        {wardDetail.ward.population_density?.toLocaleString('vi-VN')}
                      </div>
                      <div className="kpi-sub">người/km²</div>
                    </div>
                    <div className="kpi-card">
                      <div className="kpi-label">Điểm PoI</div>
                      <div className="kpi-value">
                        {wardDetail.ward.poi_count.toLocaleString('vi-VN')}
                      </div>
                      <div className="kpi-sub">
                        {wardDetail.ward.overture_poi_count ?? 0} từ Overture
                      </div>
                    </div>
                    <div className="kpi-card">
                      <div className="kpi-label">Doanh nghiệp</div>
                      <div className="kpi-value">
                        {wardDetail.ward.company_count.toLocaleString('vi-VN')}
                      </div>
                      <div className="kpi-sub">đường: {wardDetail.ward.road_count?.toLocaleString('vi-VN')}</div>
                    </div>
                  </div>

                  {wardDetail.ward.rwi_mean !== null && wardDetail.ward.rwi_mean !== undefined && (
                    <div className="panel-card">
                      <div className="bar-meta" style={{ marginBottom: 2 }}>
                        <span>Chỉ số sức mua Meta RWI</span>
                        <b style={{ color: '#b91c1c' }}>{Number(wardDetail.ward.rwi_mean).toFixed(3)}</b>
                      </div>
                      <div className="rwi-gauge">
                        <span
                          className="rwi-marker"
                          style={{
                            left: `${Math.min(100, Math.max(0, (Number(wardDetail.ward.rwi_mean) / 1.2) * 100))}%`,
                          }}
                        />
                      </div>
                      <div className="legend-ticks">
                        <span>Min {Number(wardDetail.ward.rwi_min).toFixed(3)}</span>
                        <span>Max {Number(wardDetail.ward.rwi_max).toFixed(3)}</span>
                      </div>
                    </div>
                  )}

                  {wardDetail.ward.pop_men ? (
                    <>
                      <div className="section-title">Nhân khẩu học (WorldPop 100m)</div>
                      <div className="panel-card">
                        {[
                          ['Nam', wardDetail.ward.pop_men || 0, '#2563eb'],
                          ['Nữ', wardDetail.ward.pop_women || 0, '#ec4899'],
                          ['Trẻ em (0–4)', wardDetail.ward.pop_children_0_5 || 0, '#f59e0b'],
                          ['Thanh niên (15–24)', wardDetail.ward.pop_youth_15_24 || 0, '#10b981'],
                          ['Phụ nữ (15–49)', wardDetail.ward.pop_women_15_49 || 0, '#a855f7'],
                          ['Người cao tuổi (60+)', wardDetail.ward.pop_elderly_60p || 0, '#64748b'],
                        ].map(([label, v, color]) => {
                          const pct =
                            (Number(v) / Math.max(1, wardDetail.ward.population)) * 100;
                          return (
                            <div key={String(label)} className="bar-row">
                              <div className="bar-meta">
                                <span>{label}</span>
                                <b>
                                  {Number(v).toLocaleString('vi-VN')} ({pct.toFixed(1)}%)
                                </b>
                              </div>
                              <div className="bar-track">
                                <div
                                  className="bar-fill"
                                  style={{ width: `${Math.min(100, pct)}%`, background: String(color) }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : null}

                  <div className="section-title">Cơ cấu PoI tại địa bàn</div>
                  <div className="panel-card">
                    {wardDetail.poi_breakdown.slice(0, 7).map((p) => {
                      const max = wardDetail.poi_breakdown[0]?.count || 1;
                      return (
                        <div key={p.category} className="bar-row">
                          <div className="bar-meta">
                            <span>{p.category}</span>
                            <b>{p.count.toLocaleString('vi-VN')}</b>
                          </div>
                          <div className="bar-track">
                            <div
                              className="bar-fill"
                              style={{ width: `${(p.count / max) * 100}%`, background: '#059669' }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="section-title">Doanh nghiệp tiêu biểu</div>
                  {wardDetail.sample_companies.length === 0 ? (
                    <div className="info-card">Chưa ghi nhận doanh nghiệp tại đơn vị này.</div>
                  ) : (
                    wardDetail.sample_companies.map((c) => {
                      const href = safeHref(c.website);
                      return (
                        <div key={c.id} className="comp-item">
                          <div className="comp-name">{c.name}</div>
                          <div className="comp-sub">
                            {c.industry}
                            {c.address ? ` • ${c.address}` : ''}
                          </div>
                          {(c.phone || href) && (
                            <div className="comp-links">
                              {c.phone && (
                                <a href={`tel:${c.phone}`}>
                                  <Phone size={10} style={{ verticalAlign: 'middle' }} /> {c.phone}
                                </a>
                              )}
                              {href && (
                                <a href={href} target="_blank" rel="noreferrer">
                                  <Globe size={10} style={{ verticalAlign: 'middle' }} /> Website
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              ) : (
                <>
                  <div className="search-wrap" style={{ marginBottom: 8 }}>
                    <Search size={13} className="search-icon" />
                    <input
                      className="text-input"
                      placeholder="Tìm xã, phường..."
                      value={wardSearch}
                      onChange={(e) => setWardSearch(e.target.value)}
                    />
                    {wardSearch && (
                      <button
                        className="search-clear"
                        onClick={() => setWardSearch('')}
                        aria-label="Xóa tìm kiếm"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>

                  <div className="pill-row">
                    {(
                      [
                        ['population', 'Dân số'],
                        ['rwi', 'Sức mua RWI'],
                        ['poi', 'PoI'],
                        ['company', 'Doanh nghiệp'],
                      ] as Array<[WardSortKey, string]>
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        className={`pill-btn ${wardSort === k ? 'active' : ''}`}
                        onClick={() => setWardSort(k)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  {filteredWards.map((w) => (
                    <div
                      key={w.osm_id}
                      className={`ward-item ${selectedWardId === w.osm_id ? 'selected' : ''}`}
                      onClick={() => focusWard(w.osm_id)}
                    >
                      <div className="ward-item-top">
                        <span className="ward-name">{w.name}</span>
                        {w.rwi_mean !== null && w.rwi_mean !== undefined && (
                          <span className="mini-chip rwi">RWI {Number(w.rwi_mean).toFixed(2)}</span>
                        )}
                      </div>
                      <div className="ward-chips">
                        <span className="mini-chip">
                          {w.population?.toLocaleString('vi-VN')} dân
                        </span>
                        <span className="mini-chip">{w.area_km2} km²</span>
                        <span className="mini-chip">{w.poi_count?.toLocaleString('vi-VN')} PoI</span>
                        <span className="mini-chip">{w.company_count} DN</span>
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
        wemapToken={WEMAP_TOKEN}
        basemapStyle={basemapStyle}
        onChangeBasemap={setBasemapStyle}
        sidebarOpen={sidebarOpen}
        onOpenSidebar={() => setSidebarOpen(true)}
        layers={layers}
        mode3D={mode3D}
        onChangeMode3D={setMode3D}
        onToggle3D={toggle3D}
        populationMetric={populationMetric}
        populationOpacity={populationOpacity}
        poiCategory={poiCategory}
        companyIndustry={companyIndustry}
        companySearch={companySearch}
        selectedWardId={selectedWardId}
        onSelectWard={setSelectedWardId}
        flyToCoords={flyToCoords}
        fitBoundsRequest={fitBoundsRequest}
        chatOverlays={chatOverlays}
        onClearChatOverlays={() => setChatOverlays([])}
        onFlyPreset={handleFlyPreset}
        resetSignal={resetSignal}
      />
      </div>

      {/* Dedicated Full-Page Analytics & Data Views */}
      {(page === 'analytics' || page === 'data') &&
        (chartsData ? (
          <AnalyticsPage
            mode={page}
            data={chartsData}
            coastalData={coastalData}
            onSelectWardOnMap={jumpToWardFromReport}
            onSendToMarketing={(tab, osmIds) => {
              setMarketingPrefill({ tab, osmIds, ts: Date.now() });
              navigatePage('marketing');
            }}
          />
        ) : (
          <div className="page-scroll">
            <div className="page-container">
              <div className="bento-card" style={{ padding: 48, textAlign: 'center', color: '#64748b' }}>
                Đang tải dữ liệu phân tích thị trường...
              </div>
            </div>
          </div>
        ))}

      {page === 'research' && (
        <ResearchPage
          apiUrl={API_URL}
          poiCategories={(chartsData?.poi_categories || []).map((c) => c.category)}
          onSelectWardOnMap={jumpToWardFromReport}
          onApplyToMap={({ poiCategory: cat }) => {
            setPoiCategory(cat || 'all');
            setLayers((prev) => ({ ...prev, pois: true }));
            navigatePage('map');
          }}
          onSendToMarketing={(tab, osmIds) => {
            setMarketingPrefill({ tab, osmIds, ts: Date.now() });
            navigatePage('marketing');
          }}
        />
      )}

      {page === 'marketing' && (
        <MarketingHubPage
          apiUrl={API_URL}
          wardsList={wardsList}
          onSelectWardOnMap={jumpToWardFromReport}
          prefill={marketingPrefill}
        />
      )}

      <ChatDrawer
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        apiUrl={API_URL}
        mapState={{
          page,
          selectedWardName: wardsList.find((w) => w.osm_id === selectedWardId)?.name || null,
          populationMetric,
          basemapStyle,
          mode3DEnabled: mode3D.enabled,
        }}
        onExecuteMap={executeMapActions}
        onSelectWard={jumpToWardFromReport}
      />
    </div>
  );
}
