import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Database,
  Download,
  GitCompareArrows,
  Layers,
  MapPin,
  Megaphone,
  Printer,
  Search,
  Server,
  SlidersHorizontal,
  Sparkles,
  Store,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import type { ChartsData, CoastalAnalytics } from '../types';

interface AnalyticsPageProps {
  mode: 'analytics' | 'data';
  data: ChartsData;
  coastalData?: CoastalAnalytics | null;
  onSelectWardOnMap: (osmId: number) => void;
  onSendToMarketing?: (tab: 'compare' | 'campaign', osmIds: number[]) => void;
}

type AnalyticsTab = 'overview' | 'people' | 'digital' | 'marine' | 'table' | 'all';

const MPI_PRESETS: Array<{
  id: string;
  label: string;
  weights: { pop: number; rwi: number; gap: number; road: number; digital: number; ntl: number; growth: number };
}> = [
  { id: 'balanced', label: 'Cân bằng', weights: { pop: 25, rwi: 25, gap: 20, road: 5, digital: 10, ntl: 10, growth: 5 } },
  { id: 'fb', label: 'F&B giới trẻ', weights: { pop: 20, rwi: 18, gap: 22, road: 8, digital: 12, ntl: 12, growth: 8 } },
  { id: 'retail', label: 'Bán lẻ cao cấp', weights: { pop: 18, rwi: 36, gap: 18, road: 6, digital: 10, ntl: 8, growth: 4 } },
  { id: 'ecom', label: 'TMĐT & Giao vận', weights: { pop: 22, rwi: 18, gap: 10, road: 12, digital: 24, ntl: 6, growth: 8 } },
  { id: 'b2b', label: 'B2B / KCN', weights: { pop: 12, rwi: 15, gap: 8, road: 15, digital: 10, ntl: 28, growth: 12 } },
  { id: 'night', label: 'Kinh tế đêm', weights: { pop: 15, rwi: 20, gap: 12, road: 5, digital: 10, ntl: 30, growth: 8 } },
];

function pearsonR(xs: number[], ys: number[]): number | null {
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < xs.length; i++) {
    if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) pairs.push([xs[i], ys[i]]);
  }
  if (pairs.length < 5) return null;
  const n = pairs.length;
  const mx = pairs.reduce((s, p) => s + p[0], 0) / n;
  const my = pairs.reduce((s, p) => s + p[1], 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (const [x, y] of pairs) {
    num += (x - mx) * (y - my);
    dx += (x - mx) * (x - mx);
    dy += (y - my) * (y - my);
  }
  const den = Math.sqrt(dx * dy);
  return den === 0 ? null : Number((num / den).toFixed(2));
}

const ROAD_LABELS: Record<string, string> = {
  street: 'Đường phố',
  alley: 'Ngõ ngách',
  arterial: 'Đường chính',
  collector: 'Liên khu vực',
  arterial_major: 'Cao tốc / QL',
  other: 'Khác',
};

const SOURCE_LABELS: Record<string, string> = {
  overture: 'Overture Maps',
  osm: 'OpenStreetMap',
  dulichninhbinh_gov: 'Du lịch Ninh Bình',
};

function median(vals: number[]): number {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function fmt(n: number | string | null | undefined): string {
  return Number(n ?? 0).toLocaleString('vi-VN');
}

function compact(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2).replace('.', ',')}M`;
  if (v >= 10_000) return `${(v / 1_000).toFixed(1).replace('.', ',')}k`;
  return v.toLocaleString('vi-VN');
}

const TOOLTIP_STYLE = {
  background: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '10px',
  boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
  fontSize: '12px',
  padding: '8px 11px',
};

export default function AnalyticsPage({
  mode,
  data,
  coastalData,
  onSelectWardOnMap,
  onSendToMarketing,
}: AnalyticsPageProps) {
  const [subTab, setSubTab] = useState<AnalyticsTab>('overview');
  const [unitFilter, setUnitFilter] = useState<'all' | 'Phường' | 'Xã'>('all');
  const [poiCatFilter, setPoiCatFilter] = useState<string>('all');
  const [bizView, setBizView] = useState<'industry' | 'hubs'>('industry');
  const [climateHub, setClimateHub] = useState<string>('Hoa Lư (Trung tâm)');
  const [showWeights, setShowWeights] = useState(false);
  const [activePreset, setActivePreset] = useState('balanced');
  const [weights, setWeights] = useState({ pop: 25, rwi: 25, gap: 20, road: 5, digital: 10, ntl: 10, growth: 5 });
  const [searchQ, setSearchQ] = useState('');
  const [onlyWhiteSpace, setOnlyWhiteSpace] = useState(false);
  const [onlyIndustrial, setOnlyIndustrial] = useState(false);
  const [minRwiFilter, setMinRwiFilter] = useState<number>(0);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [sortCol, setSortCol] = useState<
    'mpi' | 'population' | 'rwi' | 'poiPer10k' | 'companies' | 'roadPerKm2'
  >('mpi');

  const wardCatCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const row of data.poi_by_ward_category || []) {
      m.set(`${row.ward_osm_id}__${row.category}`, row.count);
    }
    return m;
  }, [data.poi_by_ward_category]);

  const enrichedWards = useMemo(() => {
    const base = data.wards.map((w) => {
      const catPois =
        poiCatFilter === 'all'
          ? Number(w.poi_count || 0)
          : wardCatCount.get(`${w.osm_id}__${poiCatFilter}`) || 0;
      const pop = Math.max(0, Number(w.population || 0));
      const poiPer10k = pop > 0 ? Number(((catPois / pop) * 10000).toFixed(1)) : 0;
      const rwi = Number(w.rwi_mean ?? 0);
      const roadPerKm2 = Number(w.road_per_km2 ?? 0);
      return { ...w, osm_id: Number(w.osm_id), catPois, poiPer10k, rwi, roadPerKm2 };
    });

    const filtered = unitFilter === 'all' ? base : base.filter((w) => w.unit_type === unitFilter);

    const maxPop = Math.max(1, ...base.map((w) => w.population || 0));
    const minRwi = Math.min(...base.map((w) => w.rwi));
    const spanRwi = Math.max(0.01, Math.max(...base.map((w) => w.rwi)) - minRwi);
    const maxSat = Math.max(1, ...base.map((w) => w.poiPer10k));
    const maxRoad = Math.max(1, ...base.map((w) => w.roadPerKm2));
    const maxDig = Math.max(1, ...base.map((w) => Number(w.digital_score || 0)));
    const maxNtl = Math.max(1, ...base.map((w) => Number(w.ntl_mean_2025 || 0)));
    const minGr = Math.min(...base.map((w) => Number(w.pop_growth_25_30_pct || 0)));
    const spanGr = Math.max(0.01, Math.max(...base.map((w) => Number(w.pop_growth_25_30_pct || 0))) - minGr);
    const wSum = Math.max(
      1,
      weights.pop + weights.rwi + weights.gap + weights.road + weights.digital + weights.ntl + weights.growth
    );

    return filtered.map((w) => {
      const pNorm = (w.population || 0) / maxPop;
      const rNorm = (w.rwi - minRwi) / spanRwi;
      const gapNorm = 1 - Math.min(1, w.poiPer10k / maxSat);
      const rdNorm = Math.min(1, w.roadPerKm2 / maxRoad);
      const digNorm = Number(w.digital_score || 0) / maxDig;
      const ntlNorm = Number(w.ntl_mean_2025 || 0) / maxNtl;
      const grNorm = (Number(w.pop_growth_25_30_pct || 0) - minGr) / spanGr;
      const mpi = Number(
        (
          ((pNorm * weights.pop +
            rNorm * weights.rwi +
            gapNorm * weights.gap +
            rdNorm * weights.road +
            digNorm * weights.digital +
            ntlNorm * weights.ntl +
            grNorm * weights.growth) /
            wSum) *
          100
        ).toFixed(1)
      );
      return { ...w, mpi };
    });
  }, [data.wards, wardCatCount, poiCatFilter, unitFilter, weights]);

  const medSat = useMemo(() => median(enrichedWards.map((w) => w.poiPer10k)), [enrichedWards]);
  const medRwi = useMemo(() => median(enrichedWards.map((w) => w.rwi)), [enrichedWards]);
  const maxSatVal = useMemo(
    () => Math.max(10, Math.ceil(Math.max(0, ...enrichedWards.map((w) => w.poiPer10k)) * 1.05)),
    [enrichedWards]
  );
  const maxRwiVal = useMemo(
    () => Math.max(1.1, Number((Math.max(0, ...enrichedWards.map((w) => w.rwi)) + 0.08).toFixed(2))),
    [enrichedWards]
  );
  const minRwiVal = useMemo(
    () => Math.max(0, Number((Math.min(...enrichedWards.map((w) => w.rwi)) - 0.06).toFixed(2))),
    [enrichedWards]
  );

  const scatterPhuong = useMemo(
    () => enrichedWards.filter((w) => w.unit_type === 'Phường'),
    [enrichedWards]
  );
  const scatterXa = useMemo(
    () => enrichedWards.filter((w) => w.unit_type !== 'Phường'),
    [enrichedWards]
  );

  const whiteSpaceWards = useMemo(
    () =>
      enrichedWards
        .filter((w) => w.rwi >= medRwi && w.poiPer10k <= medSat)
        .sort((a, b) => b.mpi - a.mpi),
    [enrichedWards, medRwi, medSat]
  );

  const topMpi = useMemo(
    () => [...enrichedWards].sort((a, b) => b.mpi - a.mpi).slice(0, 10),
    [enrichedWards]
  );

  const avgMpi = useMemo(
    () =>
      enrichedWards.length
        ? Number((enrichedWards.reduce((s, w) => s + w.mpi, 0) / enrichedWards.length).toFixed(1))
        : 0,
    [enrichedWards]
  );

  const urbanRuralData = useMemo(() => {
    const totPop = data.urban_rural.reduce((s, u) => s + Number(u.population || 0), 0) || 1;
    const totPoi = data.urban_rural.reduce((s, u) => s + Number(u.poi_count || 0), 0) || 1;
    const totComp = data.urban_rural.reduce((s, u) => s + Number(u.company_count || 0), 0) || 1;
    const totRoad = data.urban_rural.reduce((s, u) => s + Number(u.road_count || 0), 0) || 1;
    const pRow = data.urban_rural.find((u) => u.unit_type === 'Phường');
    const xRow = data.urban_rural.find((u) => u.unit_type === 'Xã');
    const pct = (v: number | string | undefined, tot: number) =>
      Number(((Number(v || 0) / tot) * 100).toFixed(1));
    return [
      { metric: 'Dân số', Phuong: pct(pRow?.population, totPop), Xa: pct(xRow?.population, totPop) },
      { metric: 'Điểm PoI', Phuong: pct(pRow?.poi_count, totPoi), Xa: pct(xRow?.poi_count, totPoi) },
      { metric: 'Doanh nghiệp', Phuong: pct(pRow?.company_count, totComp), Xa: pct(xRow?.company_count, totComp) },
      { metric: 'Đoạn đường', Phuong: pct(pRow?.road_count, totRoad), Xa: pct(xRow?.road_count, totRoad) },
    ];
  }, [data.urban_rural]);

  const demoSegments = useMemo(() => {
    const d = data.demographics;
    const total = Number(d.total || 0);
    const c04 = Number(d.children_0_5 || 0);
    const y1524 = Number(d.youth_15_24 || 0);
    const e60 = Number(d.elderly_60p || 0);
    const rest = Math.max(0, total - c04 - y1524 - e60);
    return [
      { name: '5–14 & 25–59 tuổi', value: rest, color: '#2563eb' },
      { name: 'Cao tuổi (60+)', value: e60, color: '#64748b' },
      { name: 'Thanh niên (15–24)', value: y1524, color: '#10b981' },
      { name: 'Trẻ em (0–4)', value: c04, color: '#f59e0b' },
    ];
  }, [data.demographics]);

  const rwiArea = useMemo(
    () =>
      data.rwi_histogram.map((b) => ({
        range: `${b.bin_start.toFixed(1)}`,
        label: `${b.bin_start.toFixed(1)} đến ${b.bin_end.toFixed(1)}`,
        count: b.count,
      })),
    [data.rwi_histogram]
  );

  const roadChart = useMemo(
    () =>
      data.road_classes.map((r) => ({
        name: ROAD_LABELS[r.road_class] || r.road_class,
        count: r.count,
        road_class: r.road_class,
      })),
    [data.road_classes]
  );

  const tableRows = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    const list = enrichedWards.filter((w) => {
      if (q && !w.name.toLowerCase().includes(q)) return false;
      if (onlyWhiteSpace && !(w.rwi >= medRwi && w.poiPer10k <= medSat)) return false;
      if (onlyIndustrial && Number(w.industrial_area_ha || 0) <= 0) return false;
      if (minRwiFilter > 0 && w.rwi < minRwiFilter) return false;
      return true;
    });
    list.sort((a, b) => {
      if (sortCol === 'population') return (b.population || 0) - (a.population || 0);
      if (sortCol === 'rwi') return b.rwi - a.rwi;
      if (sortCol === 'poiPer10k') return b.poiPer10k - a.poiPer10k;
      if (sortCol === 'companies') return (b.company_count || 0) - (a.company_count || 0);
      if (sortCol === 'roadPerKm2') return b.roadPerKm2 - a.roadPerKm2;
      return b.mpi - a.mpi;
    });
    return list;
  }, [enrichedWards, searchQ, sortCol, onlyWhiteSpace, onlyIndustrial, minRwiFilter, medRwi, medSat]);

  const toggleSelectWard = (osmId: number) => {
    setSelectedIds((prev) =>
      prev.includes(osmId) ? prev.filter((id) => id !== osmId) : [...prev, osmId].slice(-12)
    );
  };

  // Market Concentration CR5 (share held by Top 5 wards in active filter)
  const cr5Stats = useMemo(() => {
    const shareOf = (getter: (w: any) => number) => {
      const vals = enrichedWards.map(getter).sort((a, b) => b - a);
      const total = vals.reduce((s, v) => s + v, 0);
      const top5 = vals.slice(0, 5).reduce((s, v) => s + v, 0);
      return total > 0 ? Number(((top5 / total) * 100).toFixed(1)) : 0;
    };
    return {
      pop: shareOf((w) => Number(w.population || 0)),
      poi: shareOf((w) => Number(w.catPois || 0)),
      comp: shareOf((w) => Number(w.company_count || 0)),
      ind: shareOf((w) => Number(w.industrial_area_ha || 0)),
    };
  }, [enrichedWards]);

  // Pearson correlation matrix across key marketing indicators
  const corrMatrix = useMemo(() => {
    const metrics = [
      { key: 'rwi', label: 'Sức mua RWI', vals: enrichedWards.map((w) => w.rwi) },
      { key: 'dig', label: 'Digital Ookla', vals: enrichedWards.map((w) => Number(w.digital_score ?? NaN)) },
      { key: 'ntl', label: 'Ánh sáng đêm', vals: enrichedWards.map((w) => Number(w.ntl_mean_2025 ?? NaN)) },
      { key: 'sat', label: 'Mật độ PoI', vals: enrichedWards.map((w) => w.poiPer10k) },
      { key: 'pop', label: 'Dân số', vals: enrichedWards.map((w) => Number(w.population || 0)) },
    ];
    return {
      metrics,
      rows: metrics.map((rowM) => ({
        key: rowM.key,
        label: rowM.label,
        cells: metrics.map((colM) => (rowM.key === colM.key ? 1 : pearsonR(rowM.vals, colM.vals))),
      })),
    };
  }, [enrichedWards]);

  const exportCsv = () => {
    const header = [
      'Xã/Phường',
      'Loại',
      'Dân số',
      'Diện tích (km2)',
      'Mật độ (ng/km2)',
      'Sức mua RWI',
      `PoI (${poiCatFilter === 'all' ? 'Tất cả' : poiCatFilter})`,
      'PoI/10k dân',
      'Doanh nghiệp',
      'Đoạn đường',
      'Đường/km2',
      'Digital Score (Ookla)',
      'Mobile DL (Mbps)',
      'Fixed DL (Mbps)',
      'Tăng dân 25-30 (%)',
      'Đất XD (%)',
      'KCN (ha)',
      'Ánh sáng đêm 2025 (nW)',
      'Tăng trưởng đêm 22-25 (%)',
      'Trạm BTS (OpenCelliD)',
      'Chỉ số MPI (0-100)',
    ];
    const lines = [header.join(',')];
    for (const w of tableRows) {
      lines.push(
        [
          `"${w.name}"`,
          `"${w.unit_type}"`,
          w.population,
          w.area_km2,
          w.population_density,
          w.rwi.toFixed(3),
          w.catPois,
          w.poiPer10k,
          w.company_count,
          w.road_count,
          w.roadPerKm2,
          w.digital_score ?? '',
          w.mobile_dl_mbps ?? '',
          w.fixed_dl_mbps ?? '',
          w.pop_growth_25_30_pct ?? '',
          w.lc_built_pct ?? '',
          w.industrial_area_ha ?? 0,
          w.ntl_mean_2025 ?? '',
          w.ntl_growth_22_25_pct ?? '',
          w.cell_tower_count ?? 0,
          w.mpi,
        ].join(',')
      );
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ninhbinh_market_research_${poiCatFilter === 'all' ? 'all' : poiCatFilter.replace(/\W+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalPop = Number(data.demographics.total || 0);
  const menPop = Number(data.demographics.men || 0);
  const womenPop = Number(data.demographics.women || 0);
  const menPct = ((menPop / Math.max(1, menPop + womenPop)) * 100).toFixed(1);
  const womenPct = ((womenPop / Math.max(1, menPop + womenPop)) * 100).toFixed(1);
  const totalPois = data.poi_categories.reduce((s, c) => s + c.count, 0);
  const totalComps = data.company_industries.reduce((s, c) => s + c.count, 0);
  const maxPoiCat = data.poi_categories[0]?.count || 1;
  const maxCompInd = data.company_industries[0]?.count || 1;
  const maxHubComp = data.top_company_wards[0]?.company_count || 1;

  const connMobile = data.connectivity_summary?.find((c) => c.service_type === 'mobile');
  const connFixed = data.connectivity_summary?.find((c) => c.service_type === 'fixed');
  const topDigitalWards = useMemo(
    () =>
      [...enrichedWards]
        .filter((w) => w.digital_score != null)
        .sort((a, b) => Number(b.digital_score ?? 0) - Number(a.digital_score ?? 0))
        .slice(0, 7),
    [enrichedWards]
  );
  const topGrowthWards = useMemo(
    () =>
      [...enrichedWards]
        .filter((w) => w.pop_growth_25_30_pct != null)
        .sort((a, b) => Number(b.pop_growth_25_30_pct ?? 0) - Number(a.pop_growth_25_30_pct ?? 0))
        .slice(0, 7),
    [enrichedWards]
  );
  const topIndustrialWards = useMemo(
    () =>
      [...enrichedWards]
        .filter((w) => Number(w.industrial_area_ha || 0) > 0)
        .sort((a, b) => Number(b.industrial_area_ha || 0) - Number(a.industrial_area_ha || 0))
        .slice(0, 6),
    [enrichedWards]
  );
  const maxIndHa = Number(topIndustrialWards[0]?.industrial_area_ha || 1);
  const climateHubs = useMemo(
    () => Array.from(new Set((data.climate_monthly || []).map((r) => r.hub_name))),
    [data.climate_monthly]
  );
  const activeClimate = useMemo(
    () =>
      (data.climate_monthly || [])
        .filter((r) => r.hub_name === climateHub)
        .map((r) => ({ ...r, label: `T${r.month}` })),
    [data.climate_monthly, climateHub]
  );
  const wp20 = Number(data.worldpop_growth_totals?.pop_2020 || 0);
  const wp25 = Number(data.worldpop_growth_totals?.pop_2025 || 0);
  const wp30 = Number(data.worldpop_growth_totals?.pop_2030 || 0);
  const g2025 = wp20 > 0 ? (((wp25 - wp20) / wp20) * 100).toFixed(2) : '0.00';
  const g2530 = wp25 > 0 ? (((wp30 - wp25) / wp25) * 100).toFixed(2) : '0.00';
  const wc = data.worldcover_avg;
  const totalIndZones = (data.land_use_summary || [])
    .filter((z) => z.zone_class === 'industrial' || z.zone_class === 'works')
    .reduce((s, z) => s + z.count, 0);
  const totalIndHa = (data.land_use_summary || [])
    .filter((z) => z.zone_class === 'industrial' || z.zone_class === 'works')
    .reduce((s, z) => s + z.total_ha, 0);
  const ntl = data.nightlights_summary;
  const topNtlBright = useMemo(
    () =>
      [...enrichedWards]
        .filter((w) => w.ntl_mean_2025 != null)
        .sort((a, b) => Number(b.ntl_mean_2025 ?? 0) - Number(a.ntl_mean_2025 ?? 0))
        .slice(0, 7),
    [enrichedWards]
  );
  const maxNtlBright = Number(topNtlBright[0]?.ntl_mean_2025 || 1);
  const topNtlGrowth = useMemo(
    () =>
      [...enrichedWards]
        .filter((w) => Number(w.ntl_mean_2022 || 0) >= 3 && w.ntl_growth_22_25_pct != null)
        .sort((a, b) => Number(b.ntl_growth_22_25_pct ?? 0) - Number(a.ntl_growth_22_25_pct ?? 0))
        .slice(0, 7),
    [enrichedWards]
  );
  const maxNtlGrowth = Math.max(1, Number(topNtlGrowth[0]?.ntl_growth_22_25_pct || 1));
  const cell = data.cell_summary;
  const topCellWards = useMemo(
    () =>
      [...enrichedWards]
        .filter((w) => Number(w.cell_tower_count || 0) > 0)
        .sort((a, b) => Number(b.cell_tower_count || 0) - Number(a.cell_tower_count || 0))
        .slice(0, 7),
    [enrichedWards]
  );
  const maxCellW = Math.max(1, Number(topCellWards[0]?.cell_tower_count || 1));

  // Shared 129-ward explorer table (reused in #analytics table tab and #data)
  const wardTableSection = (
    <section className="bento-card" style={{ marginTop: mode === 'analytics' && subTab === 'all' ? 16 : 0 }}>
      <div className="bcard-head">
        <div>
          <h2 className="bcard-title">
            <MapPin size={15} style={{ verticalAlign: 'middle', marginRight: 5 }} />
            Bảng chỉ số Thị trường ({tableRows.length} đơn vị)
          </h2>
          <p className="bcard-desc">
            Click tiêu đề cột để sắp xếp • Tích chọn địa bàn để so sánh hoặc lập kế hoạch Ads • Click tên dòng để mở trên bản đồ.
          </p>
        </div>
        <div className="id-head-actions no-print">
          <div className="search-wrap" style={{ width: 210 }}>
            <Search size={13} className="search-icon" />
            <input
              className="text-input"
              placeholder="Tìm tên xã, phường..."
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
            />
          </div>
          <select
            className="id-select"
            value={minRwiFilter}
            onChange={(e) => setMinRwiFilter(Number(e.target.value))}
          >
            <option value={0}>Mọi mức RWI</option>
            <option value={0.3}>RWI ≥ 0,3</option>
            <option value={0.5}>RWI ≥ 0,5</option>
            <option value={0.7}>RWI ≥ 0,7</option>
          </select>
          <button
            type="button"
            className={`btn-ghost sm ${onlyWhiteSpace ? 'active' : ''}`}
            onClick={() => setOnlyWhiteSpace((v) => !v)}
          >
            White Space
          </button>
          <button
            type="button"
            className={`btn-ghost sm ${onlyIndustrial ? 'active' : ''}`}
            onClick={() => setOnlyIndustrial((v) => !v)}
          >
            Có KCN
          </button>
        </div>
      </div>

      {selectedIds.length > 0 && onSendToMarketing && (
        <div className="an-select-bar no-print">
          <span>Đã chọn <b>{selectedIds.length}</b> xã/phường</span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="id-btn"
              onClick={() => onSendToMarketing('compare', selectedIds.slice(0, 4))}
            >
              <GitCompareArrows size={13} /> So sánh Radar ({Math.min(4, selectedIds.length)})
            </button>
            <button
              type="button"
              className="id-btn primary"
              onClick={() => onSendToMarketing('campaign', selectedIds)}
            >
              <Megaphone size={13} /> Lập kế hoạch Ads ({selectedIds.length})
            </button>
            <button type="button" className="id-btn" onClick={() => setSelectedIds([])}>
              Bỏ chọn
            </button>
          </div>
        </div>
      )}

      <div className="data-table-wrap">
        <table className="bi-table tabular">
          <thead>
            <tr>
              <th style={{ width: 28 }} className="no-print" />
              <th>#</th>
              <th>Đơn vị hành chính</th>
              <th>Loại</th>
              <th className="sortable" onClick={() => setSortCol('population')}>
                Dân số {sortCol === 'population' ? '↓' : ''}
              </th>
              <th>Diện tích</th>
              <th className="sortable" onClick={() => setSortCol('rwi')}>
                Sức mua RWI {sortCol === 'rwi' ? '↓' : ''}
              </th>
              <th>PoI</th>
              <th className="sortable" onClick={() => setSortCol('poiPer10k')}>
                PoI/10k dân {sortCol === 'poiPer10k' ? '↓' : ''}
              </th>
              <th className="sortable" onClick={() => setSortCol('companies')}>
                Doanh nghiệp {sortCol === 'companies' ? '↓' : ''}
              </th>
              <th className="sortable" onClick={() => setSortCol('roadPerKm2')}>
                Đường/km² {sortCol === 'roadPerKm2' ? '↓' : ''}
              </th>
              <th>Digital</th>
              <th>Tăng 25–30</th>
              <th>Đất XD</th>
              <th>KCN</th>
              <th>Đêm 2025</th>
              <th>Đêm +%</th>
              <th>BTS</th>
              <th className="sortable" onClick={() => setSortCol('mpi')}>
                MPI {sortCol === 'mpi' ? '↓' : ''}
              </th>
            </tr>
          </thead>
          <tbody>
            {tableRows.map((w, i) => {
              const isWs = w.rwi >= medRwi && w.poiPer10k <= medSat;
              const checked = selectedIds.includes(w.osm_id);
              return (
                <tr key={w.osm_id} onClick={() => onSelectWardOnMap(Number(w.osm_id))}>
                  <td
                    className="no-print"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelectWard(w.osm_id);
                    }}
                  >
                    <input type="checkbox" checked={checked} readOnly />
                  </td>
                  <td style={{ color: '#94a3b8' }}>{i + 1}</td>
                  <td>
                    <b style={{ color: '#0f172a' }}>{w.name}</b>{' '}
                    {isWs && <span className="bkpi-tag green" style={{ marginLeft: 4 }}>White Space</span>}
                  </td>
                  <td>
                    <span className={`unit-tag ${w.unit_type === 'Phường' ? 'urban' : 'rural'}`}>
                      {w.unit_type}
                    </span>
                  </td>
                  <td>{fmt(w.population)}</td>
                  <td>{w.area_km2} km²</td>
                  <td><b>{w.rwi.toFixed(3)}</b></td>
                  <td>{fmt(w.catPois)}</td>
                  <td>{w.poiPer10k}</td>
                  <td>{fmt(w.company_count)}</td>
                  <td>{w.roadPerKm2}</td>
                  <td>{w.digital_score != null ? `${Number(w.digital_score).toFixed(0)}đ` : '—'}</td>
                  <td style={{ color: '#0f766e' }}>
                    {w.pop_growth_25_30_pct != null ? `+${Number(w.pop_growth_25_30_pct).toFixed(1)}%` : '—'}
                  </td>
                  <td>{w.lc_built_pct != null ? `${w.lc_built_pct}%` : '—'}</td>
                  <td>{Number(w.industrial_area_ha || 0) > 0 ? `${w.industrial_area_ha}ha` : '—'}</td>
                  <td>{w.ntl_mean_2025 != null ? `${Number(w.ntl_mean_2025).toFixed(1)}` : '—'}</td>
                  <td style={{ color: '#c2410c' }}>
                    {w.ntl_growth_22_25_pct != null ? `${Number(w.ntl_growth_22_25_pct) >= 0 ? '+' : ''}${Number(w.ntl_growth_22_25_pct).toFixed(0)}%` : '—'}
                  </td>
                  <td>{Number(w.cell_tower_count || 0) > 0 ? w.cell_tower_count : '—'}</td>
                  <td>
                    <div className="mpi-cell">
                      <div className="mpi-bar">
                        <div style={{ width: `${w.mpi}%` }} />
                      </div>
                      <b>{w.mpi}</b>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );

  const topGrowthInsight = topGrowthWards[0];
  const topNtlInsight = topNtlGrowth[0];
  const topWsInsight = whiteSpaceWards[0];

  return (
    <div className="page-scroll">
      <div className="page-container">
        {/* Clean Editorial Page Header */}
        <div className="page-head">
          <div>
            <div className="page-eyebrow">
              {mode === 'analytics' ? 'Báo cáo nghiên cứu thị trường' : 'Kho dữ liệu & Kiến trúc'}
            </div>
            <h1 className="page-title">
              {mode === 'analytics'
                ? 'Phân tích Không gian — Tỉnh Ninh Bình'
                : 'Bảng Dữ liệu 129 Xã / Phường & Sơ đồ Hệ thống'}
            </h1>
            <p className="page-subtitle">
              {mode === 'analytics'
                ? 'Dữ liệu hợp nhất 2025 (Ninh Bình, Hà Nam, Nam Định) • Chọn ngành PoI để cập nhật ma trận cơ hội và điểm MPI tức thì.'
                : 'Tra cứu, sắp xếp, xuất CSV toàn bộ chỉ số thị trường và theo dõi luồng ETL từ 7 nguồn dữ liệu mở vào PostGIS.'}
            </p>
          </div>
          <div className="page-actions">
            {mode === 'analytics' && (
              <button className="btn-ghost" onClick={() => window.print()}>
                <Printer size={14} /> In báo cáo
              </button>
            )}
            <button className="btn-solid" onClick={exportCsv}>
              <Download size={14} /> Xuất CSV
            </button>
          </div>
        </div>

        {/* Sticky Filter Strip */}
        <div className="filter-strip">
          <div className="filter-left">
            <div className="seg-group">
              {(['all', 'Phường', 'Xã'] as const).map((u) => (
                <button
                  key={u}
                  className={`seg-btn ${unitFilter === u ? 'active' : ''}`}
                  onClick={() => setUnitFilter(u)}
                >
                  {u === 'all' ? 'Tất cả (129)' : u === 'Phường' ? 'Phường (32)' : 'Xã (97)'}
                </button>
              ))}
            </div>

            <select
              className="select-clean"
              value={poiCatFilter}
              onChange={(e) => setPoiCatFilter(e.target.value)}
            >
              <option value="all">Ngành PoI: Tất cả 14 nhóm</option>
              {data.poi_categories.map((c) => (
                <option key={c.category} value={c.category}>
                  {c.category} ({fmt(c.count)})
                </option>
              ))}
            </select>
          </div>

          <div className="filter-right">
            <span className="filter-chip">
              <Sparkles size={12} color="#059669" />
              <b>{whiteSpaceWards.length}</b> vùng White Space
            </span>
            <button
              className={`btn-ghost sm ${showWeights ? 'active' : ''}`}
              onClick={() => setShowWeights((s) => !s)}
            >
              <SlidersHorizontal size={13} /> Trọng số MPI
            </button>
          </div>
        </div>

        {/* Collapsible MPI Weights Drawer (v2: 7 factors + 6 presets) */}
        {showWeights && (
          <div className="weights-drawer">
            <div className="weights-note" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <span>
                <b>MPI v2 (0–100):</b> Kết hợp 7 biến (dân số, sức mua, dư địa PoI, hạ tầng đường, tốc độ mạng, ánh sáng đêm &amp; tăng trưởng dân).
              </span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {MPI_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`trade-pill ${activePreset === p.id ? 'active' : ''}`}
                    style={{ flex: 'none', padding: '4px 10px' }}
                    onClick={() => {
                      setActivePreset(p.id);
                      setWeights(p.weights);
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="weights-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
              {(
                [
                  ['pop', 'Quy mô dân số'],
                  ['rwi', 'Sức mua RWI'],
                  ['gap', 'Khoảng trống PoI'],
                  ['road', 'Hạ tầng đường'],
                  ['digital', 'Digital Ookla'],
                  ['ntl', 'Ánh sáng đêm'],
                  ['growth', 'Tăng dân 25–30'],
                ] as const
              ).map(([k, lbl]) => (
                <div key={k} className="weight-col">
                  <div className="field-label">
                    <span>{lbl}</span>
                    <span className="tabular">{weights[k]}%</span>
                  </div>
                  <input
                    type="range"
                    className="slider"
                    min={0}
                    max={60}
                    step={2}
                    value={weights[k]}
                    onChange={(e) => {
                      setActivePreset('custom');
                      setWeights((prev) => ({ ...prev, [k]: Number(e.target.value) }));
                    }}
                    style={{
                      background: `linear-gradient(90deg, #14532d ${(weights[k] / 60) * 100}%, #e2e8f0 ${(weights[k] / 60) * 100}%)`,
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {mode === 'analytics' ? (
          <>
            {/* Thematic Sticky Sub-Tabs */}
            <div className="id-tabs-bar no-print" style={{ marginBottom: 14 }}>
              <div className="id-tabs">
                {(
                  [
                    ['overview', 'Cơ hội & MPI'],
                    ['people', 'Dân cư & Sức mua'],
                    ['digital', 'Hạ tầng số & Đêm'],
                    ['marine', 'Biển & Khí hậu'],
                    ['table', `Bảng 129 xã (${tableRows.length})`],
                    ['all', 'Xem tất cả'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`id-tab ${subTab === id ? 'active' : ''}`}
                    onClick={() => setSubTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {(subTab === 'overview' || subTab === 'all') && (
              <>
                {/* Executive KPI Row */}
                <div className="bento-kpis tabular">
              <div className="bkpi">
                <div className="bkpi-head">
                  <span>Quy mô dân số</span>
                  <Users size={15} color="#64748b" />
                </div>
                <div className="bkpi-val">{fmt(totalPop)}</div>
                <div className="bkpi-foot">
                  <span className="bkpi-tag">129 đv</span> 3.826 km² • TB{' '}
                  {fmt(Math.round(totalPop / 3826))} ng/km²
                </div>
              </div>
              <div className="bkpi">
                <div className="bkpi-head">
                  <span>Trung vị sức mua RWI</span>
                  <TrendingUp size={15} color="#64748b" />
                </div>
                <div className="bkpi-val">{medRwi.toFixed(3)}</div>
                <div className="bkpi-foot">
                  <span className="bkpi-tag amber">719 ô lưới</span> Đô thị 0,636 vs Xã 0,501
                </div>
              </div>
              <div className="bkpi">
                <div className="bkpi-head">
                  <span>Nguồn cung PoI</span>
                  <Store size={15} color="#64748b" />
                </div>
                <div className="bkpi-val">{fmt(totalPois)}</div>
                <div className="bkpi-foot">
                  <span className="bkpi-tag green">87% Overture</span> 14 ngành thương mại &amp; DV
                </div>
              </div>
              <div className="bkpi">
                <div className="bkpi-head">
                  <span>Doanh nghiệp định vị</span>
                  <Building2 size={15} color="#64748b" />
                </div>
                <div className="bkpi-val">{fmt(totalComps)}</div>
                  <div className="bkpi-foot">
                    <span className="bkpi-tag blue">73% ở Phường</span> 100% có tọa độ chính xác
                  </div>
                </div>
              </div>

                {/* Auto Executive Insights */}
                <div className="an-insight-strip">
                  <div className="an-insight-item">
                    <span>Vùng White Space #1</span>
                    <b>{topWsInsight ? topWsInsight.name : '—'}</b>
                    <small>{topWsInsight ? `RWI ${topWsInsight.rwi.toFixed(2)} • ${topWsInsight.poiPer10k} PoI/10k` : 'Đổi bộ lọc để xem'}</small>
                  </div>
                  <div className="an-insight-item">
                    <span>Kinh tế đêm tăng nhanh nhất</span>
                    <b>{topNtlInsight ? topNtlInsight.name : '—'}</b>
                    <small>{topNtlInsight ? `+${Number(topNtlInsight.ntl_growth_22_25_pct).toFixed(1)}% (2022→2025)` : '—'}</small>
                  </div>
                  <div className="an-insight-item">
                    <span>Tăng dân dự báo 2025→2030</span>
                    <b>{topGrowthInsight ? topGrowthInsight.name : '—'}</b>
                    <small>{topGrowthInsight ? `+${Number(topGrowthInsight.pop_growth_25_30_pct).toFixed(1)}%` : '—'}</small>
                  </div>
                  <div className="an-insight-item">
                    <span>Độ tập trung Top 5 (CR5)</span>
                    <b>{cr5Stats.poi}% PoI • {cr5Stats.comp}% DN</b>
                    <small>Dân số {cr5Stats.pop}% • KCN {cr5Stats.ind}%</small>
                  </div>
                </div>

            {/* Bento Row 1: Hero White Space Matrix (8) + Priority Leaderboard (4) */}
            <div className="bento-12">
              <section className="bento-card span-8">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Ma trận Cơ hội Thị trường (White Space)</h2>
                    <p className="bcard-desc">
                      So sánh sức mua (RWI) và mức bão hòa ({poiCatFilter === 'all' ? 'Tất cả PoI' : poiCatFilter}/10.000 dân) — kích thước bóng là dân số.
                    </p>
                  </div>
                  <div className="inline-legend">
                    <span><i style={{ background: '#2563eb' }} /> Phường</span>
                    <span><i style={{ background: '#94a3b8' }} /> Xã</span>
                  </div>
                </div>

                <div style={{ width: '100%', height: 390 }}>
                  <ResponsiveContainer>
                    <ScatterChart margin={{ top: 18, right: 20, bottom: 26, left: 4 }}>
                      {/* Subtle emerald wash for the White Space quadrant (top-left) */}
                      <ReferenceArea
                        x1={0}
                        x2={medSat}
                        y1={medRwi}
                        y2={maxRwiVal}
                        fill="#10b981"
                        fillOpacity={0.08}
                        ifOverflow="extendDomain"
                      />
                      <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" />
                      <XAxis
                        type="number"
                        dataKey="poiPer10k"
                        domain={[0, maxSatVal]}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        label={{
                          value: 'Mức bão hòa cung (PoI / 10.000 dân)',
                          position: 'insideBottom',
                          offset: -14,
                          style: { fontSize: 11, fill: '#64748b', fontWeight: 500 },
                        }}
                      />
                      <YAxis
                        type="number"
                        dataKey="rwi"
                        domain={[minRwiVal, maxRwiVal]}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        tickFormatter={(v) => Number(v).toFixed(2)}
                        width={42}
                      />
                      <ZAxis type="number" dataKey="population" range={[50, 520]} />
                      <ReferenceLine
                        x={medSat}
                        stroke="#cbd5e1"
                        strokeDasharray="4 4"
                      />
                      <ReferenceLine
                        y={medRwi}
                        stroke="#cbd5e1"
                        strokeDasharray="4 4"
                      />
                      <Tooltip
                        cursor={{ strokeDasharray: '3 3', stroke: '#94a3b8' }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const d = payload[0].payload;
                          const isWs = d.rwi >= medRwi && d.poiPer10k <= medSat;
                          return (
                            <div className="clean-tooltip">
                              <div className="ct-head">
                                <span>{d.name}</span>
                                {isWs && <span className="bkpi-tag green">White Space</span>}
                              </div>
                              <div className="ct-grid">
                                <span>Dân số</span><b>{fmt(d.population)}</b>
                                <span>Sức mua RWI</span><b>{d.rwi.toFixed(3)}</b>
                                <span>PoI / 10k dân</span><b>{d.poiPer10k}</b>
                                <span>Điểm MPI</span><b>{d.mpi} / 100</b>
                              </div>
                              <div className="ct-cta">Click để định vị trên bản đồ →</div>
                            </div>
                          );
                        }}
                      />
                      <Scatter
                        name="Xã"
                        data={scatterXa}
                        fill="#94a3b8"
                        fillOpacity={0.55}
                        stroke="#ffffff"
                        strokeWidth={1.2}
                        onClick={(pt: any) => pt?.osm_id && onSelectWardOnMap(Number(pt.osm_id))}
                        style={{ cursor: 'pointer' }}
                      />
                      <Scatter
                        name="Phường"
                        data={scatterPhuong}
                        fill="#2563eb"
                        fillOpacity={0.78}
                        stroke="#ffffff"
                        strokeWidth={1.4}
                        onClick={(pt: any) => pt?.osm_id && onSelectWardOnMap(Number(pt.osm_id))}
                        style={{ cursor: 'pointer' }}
                      />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>

                <div className="quad-notes">
                  <span className="q-ws">↖ Vùng cơ hội: RWI ≥ {medRwi.toFixed(2)} &amp; PoI/10k ≤ {medSat}</span>
                  <span>↗ Cạnh tranh trưởng thành: RWI cao, nhiều PoI</span>
                  <span>↙ Cầu thấp: RWI thấp, ít PoI</span>
                  <span>↘ Bão hòa: RWI thấp, mật độ PoI cao</span>
                </div>
              </section>

              <section className="bento-card span-4">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Top 7 điểm mở rộng ưu tiên</h2>
                    <p className="bcard-desc">Xếp hạng trong vùng White Space theo điểm MPI.</p>
                  </div>
                  <span className="bkpi-tag green">{whiteSpaceWards.length} đv</span>
                </div>

                <div className="rank-list">
                  {whiteSpaceWards.slice(0, 7).map((w, idx) => (
                    <button
                      key={w.osm_id}
                      className="rank-row"
                      onClick={() => onSelectWardOnMap(Number(w.osm_id))}
                    >
                      <span className="rank-num">{idx + 1}</span>
                      <div className="rank-meta">
                        <div className="rank-name">{w.name}</div>
                        <div className="rank-sub tabular">
                          {compact(w.population)} dân • RWI {w.rwi.toFixed(2)} • {w.poiPer10k} PoI/10k
                        </div>
                      </div>
                      <div className="rank-score tabular">
                        <span>{w.mpi}</span>
                        <ArrowUpRight size={13} className="rank-arrow" />
                      </div>
                    </button>
                  ))}
                  {whiteSpaceWards.length === 0 && (
                    <div className="empty-state">Không có đơn vị khớp bộ lọc hiện tại.</div>
                  )}
                </div>
                {onSendToMarketing && whiteSpaceWards.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 10 }} className="no-print">
                    <button
                      type="button"
                      className="id-btn"
                      style={{ flex: 1, justifyContent: 'center', fontSize: 11.5 }}
                      onClick={() => onSendToMarketing('compare', whiteSpaceWards.slice(0, 4).map((w) => w.osm_id))}
                    >
                      <GitCompareArrows size={12} /> So sánh Top 4
                    </button>
                    <button
                      type="button"
                      className="id-btn primary"
                      style={{ flex: 1, justifyContent: 'center', fontSize: 11.5 }}
                      onClick={() => onSendToMarketing('campaign', whiteSpaceWards.slice(0, 6).map((w) => w.osm_id))}
                    >
                      <Megaphone size={12} /> Gửi Top 6 Ads
                    </button>
                  </div>
                )}
              </section>
            </div>

            {/* Bento Row 2: MPI Top 10 (7) + RWI Smooth Distribution Area (5) */}
            <div className="bento-12">
              <section className="bento-card span-7">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Chỉ số Tiềm năng Thị trường (MPI)</h2>
                    <p className="bcard-desc">
                      Top 10 xã/phường điểm cao nhất • Đường đứt đỏ là trung bình ({avgMpi} điểm).
                    </p>
                  </div>
                </div>
                <div style={{ width: '100%', height: 290 }}>
                  <ResponsiveContainer>
                    <BarChart data={topMpi} layout="vertical" margin={{ top: 2, right: 20, bottom: 2, left: 6 }}>
                      <defs>
                        <linearGradient id="mpiGrad" x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0%" stopColor="#60a5fa" />
                          <stop offset="100%" stopColor="#1d4ed8" />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#eef2f6" />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={126}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11.5, fill: '#0f172a', fontWeight: 500 }}
                      />
                      <ReferenceLine x={avgMpi} stroke="#ef4444" strokeDasharray="4 4" />
                      <Tooltip
                        cursor={{ fill: '#f8fafc' }}
                        contentStyle={TOOLTIP_STYLE}
                        formatter={(val: any) => [`${val} điểm`, 'MPI']}
                      />
                      <Bar
                        dataKey="mpi"
                        fill="url(#mpiGrad)"
                        radius={[0, 6, 6, 0]}
                        barSize={18}
                        onClick={(d: any) => d?.osm_id && onSelectWardOnMap(Number(d.osm_id))}
                        style={{ cursor: 'pointer' }}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="bento-card span-5">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Đường cong Mức sống (Meta RWI)</h2>
                    <p className="bcard-desc">
                      Phân phối {fmt(data.rwi_histogram.reduce((s, b) => s + b.count, 0))} ô lưới 2,4 km trên toàn tỉnh.
                    </p>
                  </div>
                </div>
                <div style={{ width: '100%', height: 290 }}>
                  <ResponsiveContainer>
                    <AreaChart data={rwiArea} margin={{ top: 10, right: 12, bottom: 16, left: -8 }}>
                      <defs>
                        <linearGradient id="rwiFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#2563eb" stopOpacity={0.26} />
                          <stop offset="100%" stopColor="#2563eb" stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f6" />
                      <XAxis
                        dataKey="range"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        label={{
                          value: 'Chỉ số RWI (bước 0,2)',
                          position: 'insideBottom',
                          offset: -10,
                          style: { fontSize: 11, fill: '#64748b' },
                        }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                      />
                      <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        formatter={(val: any) => [`${val} ô lưới`, 'Số lượng']}
                        labelFormatter={(_, payload) =>
                          payload?.[0]?.payload?.label ? `RWI ${payload[0].payload.label}` : ''
                        }
                      />
                      <Area
                        type="monotone"
                        dataKey="count"
                        stroke="#2563eb"
                        strokeWidth={2.2}
                        fill="url(#rwiFill)"
                        activeDot={{ r: 5, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 2 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>
            </div>

                {/* CR5 Market Concentration & Pearson Correlation Matrix */}
                <div className="bento-12" style={{ marginTop: 16 }}>
                  <section className="bento-card span-5">
                    <div className="bcard-head">
                      <div>
                        <h2 className="bcard-title">Độ tập trung Thị trường (CR5 — Top 5 xã/phường)</h2>
                        <p className="bcard-desc">Cho thấy nguồn lực thị trường đang dồn vào lõi đô thị mạnh đến mức nào.</p>
                      </div>
                    </div>
                    <div className="clean-bars-1col tabular">
                      {[
                        { label: 'Dân số toàn vùng', val: cr5Stats.pop, color: '#2563eb' },
                        { label: 'Nguồn cung PoI', val: cr5Stats.poi, color: '#059669' },
                        { label: 'Doanh nghiệp định vị', val: cr5Stats.comp, color: '#7c3aed' },
                        { label: 'Diện tích KCN / Nhà máy', val: cr5Stats.ind, color: '#d97706' },
                      ].map((row) => (
                        <div key={row.label} className="hbar-static">
                          <div className="hbar-meta">
                            <span>{row.label}</span>
                            <b>{row.val}% <em>tại Top 5</em></b>
                          </div>
                          <div className="hbar-track">
                            <div className="hbar-fill" style={{ width: `${Math.min(100, row.val)}%`, background: row.color }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="bento-card span-7">
                    <div className="bcard-head">
                      <div>
                        <h2 className="bcard-title">Ma trận Tương quan Pearson (r)</h2>
                        <p className="bcard-desc">Đo mức liên hệ tuyến tính giữa các chỉ số (−1 đến +1) trên {enrichedWards.length} địa bàn.</p>
                      </div>
                    </div>
                    <div className="data-table-wrap">
                      <table className="corr-table tabular">
                        <thead>
                          <tr>
                            <th />
                            {corrMatrix.metrics.map((m) => (
                              <th key={m.key}>{m.label}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {corrMatrix.rows.map((row) => (
                            <tr key={row.key}>
                              <td className="corr-lbl">{row.label}</td>
                              {row.cells.map((v, ci) => {
                                const abs = v == null ? 0 : Math.abs(v);
                                const bg =
                                  v == null
                                    ? '#f8fafc'
                                    : v >= 0
                                    ? `rgba(20, 83, 45, ${0.08 + abs * 0.62})`
                                    : `rgba(190, 18, 60, ${0.08 + abs * 0.55})`;
                                const fg = v != null && abs >= 0.55 ? '#ffffff' : '#0f172a';
                                return (
                                  <td key={ci} style={{ background: bg, color: fg }}>
                                    {v == null ? '—' : v.toFixed(2)}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              </>
            )}

            {(subTab === 'people' || subTab === 'all') && (
              <>
            {/* Bento Row 3: Urban vs Rural (5) + Clean PoI Ranking List (7) */}
            <div className="bento-12">
              <section className="bento-card span-5">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Đô thị vs Nông thôn</h2>
                    <p className="bcard-desc">32 Phường chỉ chiếm 25% số đơn vị nhưng nắm phần lớn dịch vụ &amp; DN.</p>
                  </div>
                  <div className="inline-legend">
                    <span><i style={{ background: '#0f172a' }} /> Phường</span>
                    <span><i style={{ background: '#cbd5e1' }} /> Xã</span>
                  </div>
                </div>
                <div style={{ width: '100%', height: 270 }}>
                  <ResponsiveContainer>
                    <BarChart data={urbanRuralData} margin={{ top: 8, right: 8, bottom: 2, left: -10 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f6" />
                      <XAxis
                        dataKey="metric"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11.5, fill: '#334155', fontWeight: 500 }}
                      />
                      <YAxis
                        unit="%"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                      />
                      <Tooltip
                        cursor={{ fill: '#f8fafc' }}
                        contentStyle={TOOLTIP_STYLE}
                        formatter={(val: any) => [`${val}%`, '']}
                      />
                      <Bar dataKey="Phuong" name="Phường (32)" fill="#0f172a" radius={[5, 5, 0, 0]} barSize={22} />
                      <Bar dataKey="Xa" name="Xã (97)" fill="#cbd5e1" radius={[5, 5, 0, 0]} barSize={22} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="bento-card span-7">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Cơ cấu Nguồn cung PoI (14 ngành)</h2>
                    <p className="bcard-desc">
                      {data.poi_sources
                        .map((s) => `${SOURCE_LABELS[s.source] || s.source}: ${fmt(s.count)}`)
                        .join(' • ')}
                    </p>
                  </div>
                  <span className="bkpi-tag">{fmt(totalPois)} điểm</span>
                </div>
                <div className="clean-bars-2col tabular">
                  {data.poi_categories.slice(0, 12).map((c) => {
                    const pct = (c.count / Math.max(1, totalPois)) * 100;
                    const isSel = poiCatFilter === c.category;
                    return (
                      <button
                        key={c.category}
                        className={`hbar-btn ${isSel ? 'active' : ''}`}
                        onClick={() =>
                          setPoiCatFilter((prev) => (prev === c.category ? 'all' : c.category))
                        }
                        title="Click để lọc ma trận theo ngành này"
                      >
                        <div className="hbar-meta">
                          <span>{c.category}</span>
                          <b>
                            {fmt(c.count)} <em>{pct.toFixed(1)}%</em>
                          </b>
                        </div>
                        <div className="hbar-track">
                          <div
                            className="hbar-fill"
                            style={{
                              width: `${(c.count / maxPoiCat) * 100}%`,
                              background: isSel ? '#059669' : '#2563eb',
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Bento Row 4: Demographics (5) + Businesses switcher (7) */}
            <div className="bento-12">
              <section className="bento-card span-5">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Cơ cấu Nhân khẩu học</h2>
                    <p className="bcard-desc">WorldPop 100m (36 dải tuổi × giới tính quy đổi 2025).</p>
                  </div>
                </div>
                <div className="demo-layout">
                  <div className="donut-wrap">
                    <ResponsiveContainer width="100%" height={190}>
                      <PieChart>
                        <Pie
                          data={demoSegments}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={58}
                          outerRadius={82}
                          paddingAngle={2}
                          stroke="none"
                        >
                          {demoSegments.map((s) => (
                            <Cell key={s.name} fill={s.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={TOOLTIP_STYLE}
                          formatter={(val: any) => [fmt(val), '']}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="donut-center">
                      <div className="donut-val">{compact(totalPop)}</div>
                      <div className="donut-lbl">Tổng dân</div>
                    </div>
                  </div>
                  <div className="demo-legend tabular">
                    {demoSegments.map((s) => (
                      <div key={s.name} className="demo-leg-item">
                        <span className="demo-dot" style={{ background: s.color }} />
                        <span className="demo-name">{s.name}</span>
                        <b>{((s.value / Math.max(1, totalPop)) * 100).toFixed(1)}%</b>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Gender split stacked strip */}
                <div className="gender-strip-wrap tabular">
                  <div className="hbar-meta" style={{ marginBottom: 5 }}>
                    <span>Nam {menPct}% ({compact(menPop)})</span>
                    <span>Nữ {womenPct}% ({compact(womenPop)})</span>
                  </div>
                  <div className="gender-strip">
                    <div style={{ width: `${menPct}%`, background: '#2563eb' }} />
                    <div style={{ width: `${womenPct}%`, background: '#ec4899' }} />
                  </div>
                  <div className="gender-note">
                    Nhóm mục tiêu <b>Nữ 15–49 tuổi</b>: {fmt(data.demographics.women_15_49)} người (
                    {((Number(data.demographics.women_15_49 || 0) / Math.max(1, totalPop)) * 100).toFixed(1)}%)
                  </div>
                </div>
              </section>

              <section className="bento-card span-7">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Hệ sinh thái Doanh nghiệp</h2>
                    <p className="bcard-desc">
                      {fmt(totalComps)} DN •{' '}
                      {data.company_sources
                        .map((s) => `${SOURCE_LABELS[s.source] || s.source}: ${fmt(s.count)}`)
                        .join(' • ')}
                    </p>
                  </div>
                  <div className="seg-group">
                    <button
                      className={`seg-btn sm ${bizView === 'industry' ? 'active' : ''}`}
                      onClick={() => setBizView('industry')}
                    >
                      Theo ngành
                    </button>
                    <button
                      className={`seg-btn sm ${bizView === 'hubs' ? 'active' : ''}`}
                      onClick={() => setBizView('hubs')}
                    >
                      Top 10 địa bàn
                    </button>
                  </div>
                </div>

                <div className="clean-bars-1col tabular">
                  {bizView === 'industry'
                    ? data.company_industries.map((ind) => (
                        <div key={ind.industry} className="hbar-static">
                          <div className="hbar-meta">
                            <span>{ind.industry}</span>
                            <b>
                              {fmt(ind.count)}{' '}
                              <em>{((ind.count / Math.max(1, totalComps)) * 100).toFixed(1)}%</em>
                            </b>
                          </div>
                          <div className="hbar-track">
                            <div
                              className="hbar-fill"
                              style={{
                                width: `${(ind.count / maxCompInd) * 100}%`,
                                background: '#0f172a',
                              }}
                            />
                          </div>
                        </div>
                      ))
                    : data.top_company_wards.map((w) => (
                        <button
                          key={w.osm_id}
                          className="hbar-btn"
                          onClick={() => onSelectWardOnMap(Number(w.osm_id))}
                        >
                          <div className="hbar-meta">
                            <span>{w.name}</span>
                            <b>{fmt(w.company_count)} DN</b>
                          </div>
                          <div className="hbar-track">
                            <div
                              className="hbar-fill"
                              style={{
                                width: `${(w.company_count / maxHubComp) * 100}%`,
                                background: '#2563eb',
                              }}
                            />
                          </div>
                        </button>
                      ))}
                </div>
              </section>
            </div>
              </>
            )}

            {(subTab === 'digital' || subTab === 'all') && (
              <>
            {/* Bento Row 5: Road Infrastructure full-width */}
            <section className="bento-card">
              <div className="bcard-head">
                <div>
                  <h2 className="bcard-title">Hạ tầng Giao thông &amp; Mức độ Số hóa</h2>
                  <p className="bcard-desc">
                    {fmt(data.road_quality.total)} đoạn đường (OSM + Overture Maps) — phân cấp từ cao tốc đến ngõ ngách nội bộ.
                  </p>
                </div>
              </div>
              <div className="road-bento">
                <div className="road-stats tabular">
                  <div className="rstat">
                    <b>{fmt(data.road_quality.with_name)}</b>
                    <span>Đoạn có tên đường</span>
                  </div>
                  <div className="rstat">
                    <b>{fmt(data.road_quality.with_surface)}</b>
                    <span>Có thông tin mặt đường</span>
                  </div>
                  <div className="rstat">
                    <b>{fmt(data.road_quality.with_maxspeed)}</b>
                    <span>Có giới hạn tốc độ</span>
                  </div>
                  <div className="rstat">
                    <b>{fmt(data.road_classes.find((r) => r.road_class === 'alley')?.count || 0)}</b>
                    <span>Ngõ ngách / nội bộ</span>
                  </div>
                </div>
                <div style={{ width: '100%', height: 210 }}>
                  <ResponsiveContainer>
                    <BarChart data={roadChart} margin={{ top: 8, right: 12, bottom: 0, left: -10 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f6" />
                      <XAxis
                        dataKey="name"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11.5, fill: '#334155', fontWeight: 500 }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        tickFormatter={(v) => compact(v)}
                      />
                      <Tooltip
                        cursor={{ fill: '#f8fafc' }}
                        contentStyle={TOOLTIP_STYLE}
                        formatter={(val: any) => [`${fmt(val)} đoạn`, 'Số lượng']}
                      />
                      <Bar dataKey="count" radius={[6, 6, 0, 0]} barSize={38}>
                        {roadChart.map((r) => (
                          <Cell
                            key={r.road_class}
                            fill={
                              r.road_class === 'street'
                                ? '#0f172a'
                                : r.road_class === 'alley'
                                ? '#64748b'
                                : r.road_class === 'arterial' || r.road_class === 'arterial_major'
                                ? '#2563eb'
                                : '#94a3b8'
                            }
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>

            {/* Bento Row 6: Digital Readiness (Ookla 2026-Q3) + Population Growth (WorldPop R2025A) */}
            <div className="bento-12" style={{ marginTop: 16 }}>
              <section className="bento-card span-6">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Sẵn sàng Số &amp; Tốc độ Mạng (Ookla 2026-Q3)</h2>
                    <p className="bcard-desc">
                      Proxy mức độ sẵn sàng TMĐT &amp; mua sắm online từ {fmt((connMobile?.total_tests || 0) + (connFixed?.total_tests || 0))} lượt đo Speedtest thực tế.
                    </p>
                  </div>
                  <span className="bkpi-tag blue">
                    {fmt((connMobile?.tiles || 0) + (connFixed?.tiles || 0))} ô lưới
                  </span>
                </div>

                <div className="road-stats tabular" style={{ gridTemplateColumns: 'repeat(4, minmax(0,1fr))', marginBottom: 14 }}>
                  <div className="rstat">
                    <b>{connMobile?.weighted_dl_mbps ?? '—'}</b>
                    <span>Mobile DL (Mbps)</span>
                  </div>
                  <div className="rstat">
                    <b>{connFixed?.weighted_dl_mbps ?? '—'}</b>
                    <span>Fixed DL (Mbps)</span>
                  </div>
                  <div className="rstat">
                    <b>{connMobile?.avg_lat_ms ?? '—'} ms</b>
                    <span>Latency Mobile</span>
                  </div>
                  <div className="rstat">
                    <b>{connFixed?.avg_lat_ms ?? '—'} ms</b>
                    <span>Latency Fixed</span>
                  </div>
                </div>

                <div className="clean-bars-1col tabular">
                  {topDigitalWards.map((w) => (
                    <button
                      key={w.osm_id}
                      className="hbar-btn"
                      onClick={() => onSelectWardOnMap(Number(w.osm_id))}
                    >
                      <div className="hbar-meta">
                        <span>{w.name}</span>
                        <b>
                          {Number(w.digital_score).toFixed(1)}đ{' '}
                          <em>{w.mobile_dl_mbps} / {w.fixed_dl_mbps} Mbps</em>
                        </b>
                      </div>
                      <div className="hbar-track">
                        <div
                          className="hbar-fill"
                          style={{
                            width: `${Math.min(100, Number(w.digital_score || 0))}%`,
                            background: '#7c3aed',
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              <section className="bento-card span-6">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Động lực Tăng dân 2020 → 2030 (WorldPop R2025A)</h2>
                    <p className="bcard-desc">
                      Chuỗi thời gian 100m (UN-adjusted) phản ánh xu hướng dịch chuyển dân số theo từng xã/phường.
                    </p>
                  </div>
                  <span className="bkpi-tag green">+{g2530}% (25–30)</span>
                </div>

                <div className="road-stats tabular" style={{ gridTemplateColumns: 'repeat(3, minmax(0,1fr))', marginBottom: 14 }}>
                  <div className="rstat">
                    <b>{compact(wp20)}</b>
                    <span>Năm 2020</span>
                  </div>
                  <div className="rstat">
                    <b>{compact(wp25)}</b>
                    <span>Năm 2025 (+{g2025}%)</span>
                  </div>
                  <div className="rstat">
                    <b>{compact(wp30)}</b>
                    <span>Dự báo 2030 (+{g2530}%)</span>
                  </div>
                </div>

                <div className="clean-bars-1col tabular">
                  {topGrowthWards.map((w) => {
                    const g = Number(w.pop_growth_25_30_pct || 0);
                    return (
                      <button
                        key={w.osm_id}
                        className="hbar-btn"
                        onClick={() => onSelectWardOnMap(Number(w.osm_id))}
                      >
                        <div className="hbar-meta">
                          <span>{w.name}</span>
                          <b>
                            +{g.toFixed(2)}%{' '}
                            <em>{compact(w.wp_pop_2025)} → {compact(w.wp_pop_2030)}</em>
                          </b>
                        </div>
                        <div className="hbar-track">
                          <div
                            className="hbar-fill"
                            style={{
                              width: `${Math.min(100, (g / 3.6) * 100)}%`,
                              background: '#0d9488',
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
              </>
            )}

            {(subTab === 'marine' || subTab === 'all') && (
              <>
            {/* Bento Row 7: Land Cover & Industrial Parks (6) + Climate Seasonality (6) */}
            <div className="bento-12" style={{ marginTop: 16 }}>
              <section className="bento-card span-6">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Độ Đô thị hóa (ESA 10m) &amp; Khu Công nghiệp</h2>
                    <p className="bcard-desc">
                      {totalIndZones} khu/nhà máy ({fmt(Math.round(totalIndHa))} ha) từ Overture Maps + tỷ trọng phủ đất TB toàn tỉnh.
                    </p>
                  </div>
                </div>

                {wc && (
                  <div style={{ marginBottom: 16 }}>
                    <div className="gender-strip" style={{ height: 14, borderRadius: 7 }}>
                      <div style={{ width: `${wc.crop_pct}%`, background: '#eab308' }} title={`Nông nghiệp ${wc.crop_pct}%`} />
                      <div style={{ width: `${wc.tree_pct}%`, background: '#16a34a' }} title={`Cây xanh / Rừng ${wc.tree_pct}%`} />
                      <div style={{ width: `${wc.built_pct}%`, background: '#0f172a' }} title={`Đất xây dựng ${wc.built_pct}%`} />
                      <div style={{ width: `${wc.water_pct}%`, background: '#2563eb' }} title={`Mặt nước ${wc.water_pct}%`} />
                    </div>
                    <div className="inline-legend" style={{ marginTop: 8, flexWrap: 'wrap', gap: 12 }}>
                      <span><i style={{ background: '#eab308' }} /> Nông nghiệp {wc.crop_pct}%</span>
                      <span><i style={{ background: '#16a34a' }} /> Rừng / Cây {wc.tree_pct}%</span>
                      <span><i style={{ background: '#0f172a' }} /> Xây dựng {wc.built_pct}%</span>
                      <span><i style={{ background: '#2563eb' }} /> Mặt nước {wc.water_pct}%</span>
                    </div>
                  </div>
                )}

                <div className="clean-bars-1col tabular">
                  {topIndustrialWards.map((w) => (
                    <button
                      key={w.osm_id}
                      className="hbar-btn"
                      onClick={() => onSelectWardOnMap(Number(w.osm_id))}
                    >
                      <div className="hbar-meta">
                        <span>{w.name} ({w.industrial_zone_count || 0} khu)</span>
                        <b>{Number(w.industrial_area_ha).toFixed(1)} ha <em>XD {w.lc_built_pct ?? 0}%</em></b>
                      </div>
                      <div className="hbar-track">
                        <div
                          className="hbar-fill"
                          style={{
                            width: `${(Number(w.industrial_area_ha || 0) / maxIndHa) * 100}%`,
                            background: '#ea580c',
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              <section className="bento-card span-6">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Mùa vụ Khí hậu 2025 (Open-Meteo ERA5)</h2>
                    <p className="bcard-desc">
                      Phân tích lượng mưa &amp; nhiệt độ theo tháng hỗ trợ hoạch định F&amp;B, du lịch &amp; giao hàng.
                    </p>
                  </div>
                  <select
                    className="select-input"
                    style={{ width: 170, fontSize: 11.5, padding: '5px 8px' }}
                    value={climateHub}
                    onChange={(e) => setClimateHub(e.target.value)}
                  >
                    {climateHubs.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                </div>
                <div style={{ width: '100%', height: 265 }}>
                  <ResponsiveContainer>
                    <ComposedChart data={activeClimate} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f6" />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis yAxisId="rain" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} unit="mm" />
                      <YAxis yAxisId="temp" orientation="right" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#ea580c' }} domain={[12, 36]} unit="°" />
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                      <Bar yAxisId="rain" dataKey="precip_mm" name="Lượng mưa (mm)" fill="#60a5fa" radius={[4, 4, 0, 0]} barSize={18} />
                      <Line yAxisId="temp" type="monotone" dataKey="temp_avg_c" name="Nhiệt độ TB (°C)" stroke="#ea580c" strokeWidth={2.2} dot={{ r: 3 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </section>
            </div>
              </>
            )}

            {(subTab === 'digital' || subTab === 'all') && (
              <>
            {/* Bento Row 8: Nighttime Lights Economic Activity (NASA VIIRS Black Marble VNP46A4) */}
            {ntl && (
              <div className="bento-12" style={{ marginTop: 16 }}>
                <section className="bento-card span-6">
                  <div className="bcard-head">
                    <div>
                      <h2 className="bcard-title">Kinh tế Đêm — Bức xạ Sáng nhất 2025 (NASA VIIRS)</h2>
                      <p className="bcard-desc">
                        VNP46A4 v002 (~460m, {fmt(ntl.grid_cells)} ô) • Đỉnh pixel {ntl.peak_2025} nW/(cm²·sr) — proxy hoạt động thương mại &amp; KCN ban đêm.
                      </p>
                    </div>
                    <span className="bkpi-tag" style={{ background: '#fef3c7', color: '#92400e' }}>
                      TB {ntl.avg_2025} nW
                    </span>
                  </div>
                  <div className="clean-bars-1col tabular">
                    {topNtlBright.map((w) => (
                      <button
                        key={w.osm_id}
                        className="hbar-btn"
                        onClick={() => onSelectWardOnMap(Number(w.osm_id))}
                      >
                        <div className="hbar-meta">
                          <span>{w.name}</span>
                          <b>
                            {Number(w.ntl_mean_2025).toFixed(2)} nW{' '}
                            <em>đỉnh {Number(w.ntl_max_2025 || 0).toFixed(1)}</em>
                          </b>
                        </div>
                        <div className="hbar-track">
                          <div
                            className="hbar-fill"
                            style={{
                              width: `${(Number(w.ntl_mean_2025 || 0) / maxNtlBright) * 100}%`,
                              background: '#d97706',
                            }}
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                </section>

                <section className="bento-card span-6">
                  <div className="bcard-head">
                    <div>
                      <h2 className="bcard-title">Tốc độ Mở rộng Kinh tế Đêm (2022 → 2025)</h2>
                      <p className="bcard-desc">
                        Tổng bức xạ toàn tỉnh tăng <b>+{ntl.growth_pct}%</b> ({ntl.avg_2022} → {ntl.avg_2025} nW TB). Lọc các xã/phường nền sáng ≥ 3 nW.
                      </p>
                    </div>
                    <span className="bkpi-tag green">+{ntl.growth_pct}% toàn tỉnh</span>
                  </div>
                  <div className="clean-bars-1col tabular">
                    {topNtlGrowth.map((w) => (
                      <button
                        key={w.osm_id}
                        className="hbar-btn"
                        onClick={() => onSelectWardOnMap(Number(w.osm_id))}
                      >
                        <div className="hbar-meta">
                          <span>{w.name}</span>
                          <b>
                            +{Number(w.ntl_growth_22_25_pct).toFixed(1)}%{' '}
                            <em>{w.ntl_mean_2022} → {w.ntl_mean_2025} nW</em>
                          </b>
                        </div>
                        <div className="hbar-track">
                          <div
                            className="hbar-fill"
                            style={{
                              width: `${(Number(w.ntl_growth_22_25_pct || 0) / maxNtlGrowth) * 100}%`,
                              background: '#c2410c',
                            }}
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* Bento Row 9: Telecom Infrastructure & Carrier Share (OpenCelliD MCC 452) */}
            {cell && (
              <div className="bento-12" style={{ marginTop: 16 }}>
                <section className="bento-card span-5">
                  <div className="bcard-head">
                    <div>
                      <h2 className="bcard-title">Thị phần Hạ tầng Di động (OpenCelliD)</h2>
                      <p className="bcard-desc">
                        {fmt(cell.total_towers)} trạm BTS (MCC 452) • {fmt(cell.total_samples)} lượt bắt sóng thực tế.
                      </p>
                    </div>
                  </div>
                  <div className="clean-bars-1col tabular" style={{ marginBottom: 14 }}>
                    {cell.by_carrier.map((c) => {
                      const pct = ((c.towers / Math.max(1, cell.total_towers)) * 100).toFixed(1);
                      const col = c.carrier === 'Viettel' ? '#dc2626' : c.carrier === 'MobiFone' ? '#2563eb' : '#0ea5e9';
                      return (
                        <div key={c.carrier} className="hbar-static">
                          <div className="hbar-meta">
                            <span>{c.carrier} ({c.lte_5g} 4G/5G)</span>
                            <b>{fmt(c.towers)} <em>{pct}%</em></b>
                          </div>
                          <div className="hbar-track">
                            <div className="hbar-fill" style={{ width: `${pct}%`, background: col }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="inline-legend" style={{ flexWrap: 'wrap', gap: 10 }}>
                    {cell.by_radio.map((r) => (
                      <span key={r.radio} className="bkpi-tag">
                        {r.radio}: {fmt(r.towers)}
                      </span>
                    ))}
                  </div>
                </section>

                <section className="bento-card span-7">
                  <div className="bcard-head">
                    <div>
                      <h2 className="bcard-title">Top Địa bàn Mật độ Trạm BTS Cao nhất</h2>
                      <p className="bcard-desc">
                        Proxy trực tiếp cho lưu lượng di động &amp; độ phủ sóng 4G/5G phục vụ bán lẻ đa kênh.
                      </p>
                    </div>
                  </div>
                  <div className="clean-bars-1col tabular">
                    {topCellWards.map((w) => (
                      <button
                        key={w.osm_id}
                        className="hbar-btn"
                        onClick={() => onSelectWardOnMap(Number(w.osm_id))}
                      >
                        <div className="hbar-meta">
                          <span>{w.name}</span>
                          <b>
                            {w.cell_tower_count} trạm{' '}
                            <em>{w.cell_lte_count || 0} 4G/5G • {fmt(w.cell_samples)} mẫu</em>
                          </b>
                        </div>
                        <div className="hbar-track">
                          <div
                            className="hbar-fill"
                            style={{
                              width: `${(Number(w.cell_tower_count || 0) / maxCellW) * 100}%`,
                              background: '#0f172a',
                            }}
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}
              </>
            )}

            {(subTab === 'marine' || subTab === 'all') && (
              <>
            {/* Bento Row 10: Kinh tế Biển & Vùng Ven Biển (Nhóm A & B: OSM Coastal + Open-Meteo Marine + GFW AIS + Copernicus Ocean) */}
            {coastalData && (
              <div style={{ marginTop: 18 }}>
                <div className="bcard-head" style={{ marginBottom: 12 }}>
                  <div>
                    <h2 className="bcard-title" style={{ fontSize: 18 }}>Kinh tế Biển &amp; Vùng Ven Biển Ninh Bình (Nhóm A &amp; B)</h2>
                    <p className="bcard-desc">
                      OSM Overpass (98 hạ tầng biển) • Open-Meteo Marine 2025 (3 trạm sóng) • Global Fishing Watch v3 AIS (22.291 ô) • Copernicus Marine (146 ô đại dương).
                    </p>
                  </div>
                  <span className="bkpi-tag blue">8 bảng dữ liệu biển live</span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 14 }}>
                  <div className="bento-card" style={{ padding: '14px 16px' }}>
                    <div style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>Tách Đất liền / Vùng biển</div>
                    <div style={{ fontSize: 22, fontWeight: 800, color: '#0369a1', marginTop: 3 }}>{fmt(coastalData.area_split.sea_estimated_km2)} km²</div>
                    <div style={{ fontSize: 11, color: '#475569' }}>Đất liền {fmt(coastalData.area_split.land_wards_km2)} km² • Tổng {fmt(coastalData.area_split.province_total_km2)} km²</div>
                  </div>
                  <div className="bento-card" style={{ padding: '14px 16px' }}>
                    <div style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>Đánh bắt AIS trong biển Ninh Bình</div>
                    <div style={{ fontSize: 22, fontWeight: 800, color: '#c2410c', marginTop: 3 }}>{fmt(Math.round(coastalData.gfw_summary.hours_in_nb_sea))} giờ</div>
                    <div style={{ fontSize: 11, color: '#475569' }}>{fmt(coastalData.gfw_summary.cells_in_nb_sea)} ô trong biển • {fmt(Math.round(coastalData.gfw_summary.hours_total))}h cả vùng</div>
                  </div>
                  <div className="bento-card" style={{ padding: '14px 16px' }}>
                    <div style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>Hải dương học (Copernicus 2025)</div>
                    <div style={{ fontSize: 22, fontWeight: 800, color: '#0f766e', marginTop: 3 }}>{coastalData.ocean_summary.avg_sst_c}°C • {coastalData.ocean_summary.avg_salinity_psu} PSU</div>
                    <div style={{ fontSize: 11, color: '#475569' }}>Chl-a TB {coastalData.ocean_summary.avg_chl} • Đỉnh {coastalData.ocean_summary.max_chl} mg/m³</div>
                  </div>
                  <div className="bento-card" style={{ padding: '14px 16px' }}>
                    <div style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>Xã ven biển (≤ 3 km từ biển)</div>
                    <div style={{ fontSize: 22, fontWeight: 800, color: '#14532d', marginTop: 3 }}>{coastalData.coastal_wards.length} xã</div>
                    <div style={{ fontSize: 11, color: '#475569' }}>{coastalData.marine_companies.length} DN biển sạch • {coastalData.features_summary.reduce((s, f) => s + f.count, 0)} đối tượng OSM</div>
                  </div>
                </div>

                <div className="bento-12">
                  <section className="bento-card span-6">
                    <div className="bcard-head">
                      <div>
                        <h3 className="bcard-title">Mùa vụ Tàu cá &amp; Hiện diện Mọi tàu AIS (GFW 2025)</h3>
                        <p className="bcard-desc">Đỉnh tàu hoạt động tháng 4–5 trùng khớp mùa sóng êm ngoài khơi Vịnh Bắc Bộ.</p>
                      </div>
                    </div>
                    <div style={{ height: 240 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={Array.from({ length: 12 }, (_, idx) => {
                            const m = idx + 1;
                            const fish = coastalData.gfw_summary.monthly_fishing.find((r) => r.month === m)?.hours || 0;
                            const pres = coastalData.gfw_summary.monthly_presence.find((r) => r.month === m)?.hours || 0;
                            return { month: `T${m}`, fishing_hours: Math.round(fish), presence_hours: Math.round(pres) };
                          })}
                          margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="month" fontSize={11} />
                          <YAxis yAxisId="left" fontSize={11} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                          <YAxis yAxisId="right" orientation="right" fontSize={11} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                          <Tooltip contentStyle={TOOLTIP_STYLE} />
                          <Bar yAxisId="left" dataKey="fishing_hours" name="Giờ đánh bắt (cá)" fill="#ea580c" radius={[4, 4, 0, 0]} />
                          <Line yAxisId="right" type="monotone" dataKey="presence_hours" name="Hiện diện mọi tàu AIS" stroke="#0369a1" strokeWidth={2.4} dot={{ r: 3 }} />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  </section>

                  <section className="bento-card span-6">
                    <div className="bcard-head">
                      <div>
                        <h3 className="bcard-title">Sóng biển (Open-Meteo) &amp; SST / Độ mặn (Copernicus)</h3>
                        <p className="bcard-desc">Trạm Thịnh Long (đỉnh sóng T8–T9) kết hợp chuỗi độ mặn giảm mùa lũ sông Hồng/Đáy.</p>
                      </div>
                    </div>
                    <div style={{ height: 240 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={coastalData.ocean_summary.monthly.map((o) => {
                            const w = coastalData.marine_monthly.find((r) => r.hub_name.includes('Thịnh Long') && r.month === o.month);
                            return {
                              month: `T${o.month}`,
                              wave_max: w?.wave_height_max_m ?? 0,
                              sst: o.sst_c ?? 0,
                              chl: o.chlorophyll_mg_m3 ?? 0,
                            };
                          })}
                          margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="month" fontSize={11} />
                          <YAxis yAxisId="wave" fontSize={11} unit="m" />
                          <YAxis yAxisId="sst" orientation="right" domain={[16, 34]} fontSize={11} unit="°C" />
                          <Tooltip contentStyle={TOOLTIP_STYLE} />
                          <Bar yAxisId="wave" dataKey="wave_max" name="Sóng đỉnh (m)" fill="#0284c7" radius={[4, 4, 0, 0]} />
                          <Line yAxisId="sst" type="monotone" dataKey="sst" name="SST Copernicus (°C)" stroke="#dc2626" strokeWidth={2.2} dot={{ r: 3 }} />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  </section>

                  <section className="bento-card span-5">
                    <div className="bcard-head">
                      <div>
                        <h3 className="bcard-title">Ngư cụ, Quốc tịch &amp; Doanh nghiệp Biển</h3>
                        <p className="bcard-desc">Dữ liệu GFW v3 &amp; DN biển đã lọc sạch (loại nhiễu quảng cáo/biển số).</p>
                      </div>
                    </div>
                    <div className="clean-bars-1col tabular" style={{ marginBottom: 12 }}>
                      {coastalData.gfw_summary.by_geartype.slice(0, 4).map((g) => {
                        const pct = ((g.hours / Math.max(1, coastalData.gfw_summary.hours_total)) * 100).toFixed(1);
                        return (
                          <div key={g.geartype} className="hbar-static">
                            <div className="hbar-meta">
                              <span>{g.geartype}</span>
                              <b>{fmt(Math.round(g.hours))}h <em>{pct}%</em></b>
                            </div>
                            <div className="hbar-track">
                              <div className="hbar-fill" style={{ width: `${pct}%`, background: '#ea580c' }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                      {coastalData.gfw_summary.by_flag.slice(0, 5).map((f) => (
                        <span key={f.flag} className="bkpi-tag">
                          {f.flag}: {fmt(Math.round(f.hours))}h
                        </span>
                      ))}
                    </div>
                    <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 8, fontSize: 11.5, color: '#334155', lineHeight: 1.55 }}>
                      <b>7 DN biển tiêu biểu:</b>{' '}
                      {coastalData.marine_companies.map((c) => c.name).join(' • ')}
                    </div>
                  </section>

                  <section className="bento-card span-7">
                    <div className="bcard-head">
                      <div>
                        <h3 className="bcard-title">17 Xã Ven Biển (≤ 3 km) — Chỉ số Không gian &amp; Hạ tầng</h3>
                        <p className="bcard-desc">Nhấn một dòng để bay thẳng tới vị trí trên bản đồ WeMap.</p>
                      </div>
                    </div>
                    <div style={{ maxHeight: 280, overflowY: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', textAlign: 'left', color: '#475569', position: 'sticky', top: 0 }}>
                            <th style={{ padding: '6px 8px' }}>Xã</th>
                            <th style={{ padding: '6px 8px', textAlign: 'right' }}>Dân số</th>
                            <th style={{ padding: '6px 8px', textAlign: 'right' }}>Nước %</th>
                            <th style={{ padding: '6px 8px', textAlign: 'right' }}>Ngập mặn %</th>
                            <th style={{ padding: '6px 8px', textAlign: 'right' }}>Cảng/Phà</th>
                            <th style={{ padding: '6px 8px', textAlign: 'right' }}>KCN (ha)</th>
                            <th style={{ padding: '6px 8px', textAlign: 'right' }}>Digital</th>
                          </tr>
                        </thead>
                        <tbody>
                          {coastalData.coastal_wards.map((w) => (
                            <tr
                              key={w.osm_id}
                              onClick={() => onSelectWardOnMap(Number(w.osm_id))}
                              style={{ borderTop: '1px solid #f1f5f9', cursor: 'pointer' }}
                            >
                              <td style={{ padding: '6px 8px', fontWeight: 600 }}>{w.name}</td>
                              <td style={{ padding: '6px 8px', textAlign: 'right' }}>{fmt(w.population)}</td>
                              <td style={{ padding: '6px 8px', textAlign: 'right' }}>{w.lc_water_pct ?? 0}%</td>
                              <td style={{ padding: '6px 8px', textAlign: 'right' }}>{w.lc_wetland_pct ?? 0}%</td>
                              <td style={{ padding: '6px 8px', textAlign: 'right' }}>{w.port_pier_count + w.ferry_count}</td>
                              <td style={{ padding: '6px 8px', textAlign: 'right' }}>{Number(w.industrial_area_ha || 0).toFixed(1)}</td>
                              <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700, color: '#0369a1' }}>{w.digital_score != null ? Number(w.digital_score).toFixed(1) : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              </div>
            )}
              </>
            )}

            {(subTab === 'table' || subTab === 'all') && wardTableSection}
          </>
        ) : (
          <>
            {/* Dedicated Data Lineage Architecture Canvas */}
            <section className="bento-card arch-canvas" style={{ marginBottom: 16 }}>
              <div className="bcard-head">
                <div>
                  <h2 className="bcard-title">Sơ đồ Kiến trúc &amp; Luồng Dữ liệu Hệ thống</h2>
                  <p className="bcard-desc">
                    13 nguồn dữ liệu mở được ETL, chuẩn hóa hình học và đánh chỉ mục không gian trong PostgreSQL + PostGIS.
                  </p>
                </div>
                <span className="bkpi-tag blue">PostGIS + MVT + WeMap</span>
              </div>
              <div className="arch-flow">
                <div className="arch-col">
                  <div className="arch-col-title">1. Nguồn dữ liệu</div>
                  <div className="arch-node"><b>OSM PBF &amp; XTDL Ninh Bình</b><span>Ranh giới tỉnh, 129 xã/phường, đường, PoI, du lịch</span></div>
                  <div className="arch-node"><b>Overture Maps 2026-12</b><span>28.600 PoI, 1.348 DN, đường, 1.076 vùng SD đất/KCN</span></div>
                  <div className="arch-node"><b>WorldPop R2025A &amp; Meta RWI</b><span>Độ tuổi/giới, tăng dân 2020–2030 &amp; 719 ô RWI</span></div>
                  <div className="arch-node"><b>Ookla Q3-26 • ESA 10m • ERA5</b><span>7.436 ô mạng 4G/cáp, phủ đất 10m &amp; khí hậu 2025</span></div>
                  <div className="arch-node"><b>MS ML + Google 2.5D</b><span>1,39M mặt bằng &amp; 924k chiều cao vệ tinh</span></div>
                  <div className="arch-node"><b>NASA VIIRS &amp; OpenCelliD</b><span>VNP46A4 ({fmt(ntl?.grid_cells || 26731)} ô đêm) &amp; {fmt(cell?.total_towers || 707)} trạm BTS</span></div>
                </div>
                <div className="arch-arrow"><ArrowRight size={18} /></div>
                <div className="arch-col">
                  <div className="arch-col-title">2. Lưu trữ không gian</div>
                  <div className="arch-node accent">
                    <Database size={15} />
                    <b>PostgreSQL 16 + PostGIS 3.4 (Star Schema)</b>
                    <span>• Lõi: provinces (1) → wards (129, 15 cột)</span>
                    <span>• 5 bảng 1-1: demographics, connectivity, land, nightlights, telecom</span>
                    <span>• 7 bảng FK: pois, companies, rwi, ookla, land_use, ntl, cell_towers</span>
                    <span>• climate_stations (4) → climate_monthly (48)</span>
                    <span>• Lớp lớn: roads ({fmt(data.road_quality.total)}) &amp; buildings ({fmt(data.buildings.total)})</span>
                    <span>• Views: v_wards_full &amp; v_climate_monthly</span>
                  </div>
                </div>
                <div className="arch-arrow"><ArrowRight size={18} /></div>
                <div className="arch-col">
                  <div className="arch-col-title">3. API &amp; Vector Tiles</div>
                  <div className="arch-node green">
                    <Server size={15} />
                    <b>Express + ST_AsMVT</b>
                    <span>• /api/layers/wards, rwi, companies</span>
                    <span>• /api/layers/landuse, connectivity, cell-towers</span>
                    <span>• /api/tiles/roads, pois, buildings, nightlights</span>
                    <span>• /api/analytics/charts &amp; wards/:id</span>
                  </div>
                </div>
                <div className="arch-arrow"><ArrowRight size={18} /></div>
                <div className="arch-col">
                  <div className="arch-col-title">4. Ứng dụng Web</div>
                  <div className="arch-node purple">
                    <Layers size={15} />
                    <b>React + WeMap SDK + Recharts</b>
                    <span>• Bản đồ GIS 2D / 3D</span>
                    <span>• Trang Phân tích Bento BI</span>
                    <span>• Bảng 129 địa bàn &amp; Xuất CSV</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Full-page 129-Ward Explorer Table */}
            {wardTableSection}
          </>
        )}
      </div>
    </div>
  );
}
