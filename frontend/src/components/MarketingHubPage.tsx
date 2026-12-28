import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  Download,
  ExternalLink,
  GitCompareArrows,
  Megaphone,
  Phone,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  Target,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { WardProps } from '../types';

interface MarketingHubPageProps {
  apiUrl: string;
  wardsList: WardProps[];
  onSelectWardOnMap: (osmId: number) => void;
  prefill?: { tab: 'compare' | 'campaign'; osmIds: number[]; ts: number } | null;
}

interface LeadItem {
  id: number;
  name: string;
  category: string;
  subcategory: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  source: string | null;
  confidence: number | null;
  ward_osm_id: number | null;
  ward_name: string | null;
  lng: number;
  lat: number;
}

interface ComparedWard {
  osm_id: number;
  name: string;
  unit_type: string;
  population: number;
  area_km2: number;
  population_density: number;
  poi_count: number;
  company_count: number;
  road_count: number;
  rwi_mean: number | null;
  digital_score: number | null;
  mobile_dl_mbps: number | null;
  fixed_dl_mbps: number | null;
  pop_growth_25_30_pct: number | null;
  pop_youth_15_24: number | null;
  pop_women_15_49: number | null;
  lc_built_pct: number | null;
  industrial_area_ha: number | null;
  ntl_mean_2025: number | null;
  ntl_growth_22_25_pct: number | null;
  cell_tower_count: number | null;
  poi_per_10k: number;
  company_per_10k: number;
  top_poi_categories: Array<{ category: string; count: number }>;
}

interface CampaignAllocation {
  osm_id: number;
  name: string;
  unit_type: string;
  population: number;
  rwi_mean: number;
  digital_score: number;
  poi_count: number;
  lng: number;
  lat: number;
  suggested_radius_km: number;
  share_pct: number;
  budget_vnd: number;
  impressions: number;
  est_reach: number;
  est_clicks: number;
  est_cpc_vnd: number;
}

const COMPARE_COLORS = ['#14532d', '#2563eb', '#d97706', '#7c3aed'];

function fmt(n: number | null | undefined): string {
  return Number(n ?? 0).toLocaleString('vi-VN');
}

function vnd(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  if (Math.abs(v) >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2).replace('.', ',')} tỷ`;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace('.', ',')} tr`;
  return `${Math.round(v).toLocaleString('vi-VN')} đ`;
}

function exportCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const esc = (val: string | number | null | undefined) => {
    const s = String(val ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = ['\uFEFF' + headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function MarketingHubPage({ apiUrl, wardsList, onSelectWardOnMap, prefill }: MarketingHubPageProps) {
  const [tab, setTab] = useState<'leads' | 'compare' | 'campaign'>('leads');

  const sortedWards = useMemo(
    () => [...wardsList].sort((a, b) => (b.population || 0) - (a.population || 0)),
    [wardsList]
  );

  // ----- TAB 1: LEADS -----
  const [target, setTarget] = useState<'pois' | 'companies'>('pois');
  const [leadWard, setLeadWard] = useState('all');
  const [leadCat, setLeadCat] = useState('all');
  const [leadSearch, setLeadSearch] = useState('');
  const [hasPhone, setHasPhone] = useState(true);
  const [hasWebsite, setHasWebsite] = useState(false);
  const [leadOffset, setLeadOffset] = useState(0);
  const [leadTotal, setLeadTotal] = useState(0);
  const [leadItems, setLeadItems] = useState<LeadItem[]>([]);
  const [leadCats, setLeadCats] = useState<Array<{ name: string; count: number }>>([]);
  const [leadLoading, setLeadLoading] = useState(false);

  const loadLeads = useCallback(async () => {
    setLeadLoading(true);
    try {
      const qs = new URLSearchParams({
        target,
        ward_osm_id: leadWard,
        category: leadCat,
        search: leadSearch.trim(),
        has_phone: String(hasPhone),
        has_website: String(hasWebsite),
        limit: '50',
        offset: String(leadOffset),
      });
      const r = await fetch(`${apiUrl}/api/tools/leads?${qs}`);
      if (r.ok) {
        const d = await r.json();
        setLeadTotal(d.total || 0);
        setLeadItems(d.items || []);
        setLeadCats(d.categories || []);
      }
    } finally {
      setLeadLoading(false);
    }
  }, [apiUrl, target, leadWard, leadCat, leadSearch, hasPhone, hasWebsite, leadOffset]);

  useEffect(() => {
    if (tab === 'leads') loadLeads();
  }, [tab, loadLeads]);

  const exportLeadsUrl = () => {
    const qs = new URLSearchParams({
      target,
      ward_osm_id: leadWard,
      category: leadCat,
      search: leadSearch.trim(),
      has_phone: String(hasPhone),
      has_website: String(hasWebsite),
    });
    return `${apiUrl}/api/tools/leads/export?${qs}`;
  };

  // ----- TAB 2: COMPARE -----
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [comparePick, setComparePick] = useState('');
  const [compared, setCompared] = useState<ComparedWard[]>([]);

  useEffect(() => {
    if (compareIds.length === 0 && sortedWards.length >= 3) {
      const defaults = sortedWards.slice(0, 3).map((w) => w.osm_id);
      setCompareIds(defaults);
    }
  }, [sortedWards, compareIds.length]);

  useEffect(() => {
    if (tab !== 'compare' || compareIds.length === 0) return;
    fetch(`${apiUrl}/api/tools/compare-wards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ osm_ids: compareIds }),
    })
      .then((r) => r.json())
      .then((d) => setCompared(d.wards || []))
      .catch(() => {});
  }, [apiUrl, tab, compareIds]);

  const radarData = useMemo(() => {
    if (compared.length === 0) return [];
    const mx = (fn: (w: ComparedWard) => number) => Math.max(0.01, ...compared.map(fn));
    const mp = mx((w) => w.population || 0);
    const mr = mx((w) => Math.max(0, w.rwi_mean || 0));
    const md = mx((w) => w.digital_score || 0);
    const mn = mx((w) => w.ntl_mean_2025 || 0);
    const mpoi = mx((w) => w.poi_per_10k || 0);
    const mc = mx((w) => w.company_count || 0);
    const row = (metric: string, fn: (w: ComparedWard) => number, maxV: number) =>
      Object.assign({ metric }, ...compared.map((w) => ({ [w.name]: Math.round((fn(w) / maxV) * 100) })));
    return [
      row('Dân số', (w) => w.population || 0, mp),
      row('Sức mua RWI', (w) => Math.max(0, w.rwi_mean || 0), mr),
      row('Digital Ookla', (w) => w.digital_score || 0, md),
      row('Kinh tế đêm', (w) => w.ntl_mean_2025 || 0, mn),
      row('PoI / 10k dân', (w) => w.poi_per_10k || 0, mpoi),
      row('Doanh nghiệp', (w) => w.company_count || 0, mc),
    ];
  }, [compared]);

  // ----- TAB 3: CAMPAIGN PLANNER -----
  const [campIds, setCampIds] = useState<number[]>([]);
  const [campPick, setCampPick] = useState('');
  const [budgetVnd, setBudgetVnd] = useState(50_000_000);
  const [cpmVnd, setCpmVnd] = useState(45_000);
  const [ctrPct, setCtrPct] = useState(1.4);
  const [freq, setFreq] = useState(2.5);
  const [radiusKm, setRadiusKm] = useState(2.5);
  const [campResult, setCampResult] = useState<{ totals: any; allocations: CampaignAllocation[] } | null>(null);

  const runCampaignPlan = useCallback(
    async (idsOverride?: number[]) => {
      const ids = idsOverride ?? campIds;
      const r = await fetch(`${apiUrl}/api/tools/campaign-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          osm_ids: ids,
          budget_vnd: budgetVnd,
          cpm_vnd: cpmVnd,
          ctr_pct: ctrPct,
          frequency: freq,
          radius_km: radiusKm,
        }),
      });
      if (r.ok) {
        const d = await r.json();
        setCampResult(d);
        if (ids.length === 0 && d.allocations?.length) {
          setCampIds(d.allocations.map((a: CampaignAllocation) => a.osm_id));
        }
      }
    },
    [apiUrl, campIds, budgetVnd, cpmVnd, ctrPct, freq, radiusKm]
  );

  useEffect(() => {
    if (tab === 'campaign' && !campResult) runCampaignPlan([]);
  }, [tab, campResult, runCampaignPlan]);

  useEffect(() => {
    if (!prefill || !prefill.osmIds.length) return;
    setTab(prefill.tab);
    if (prefill.tab === 'compare') {
      setCompareIds(prefill.osmIds.slice(0, 4));
    } else if (prefill.tab === 'campaign') {
      setCampIds(prefill.osmIds);
      runCampaignPlan(prefill.osmIds);
    }
  }, [prefill?.ts]);

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="id-hero">
          <div>
            <div className="id-eyebrow">Marketing Execution Suite • Khai thác dữ liệu thực chiến</div>
            <h1 className="id-title">Công cụ Marketing: Leads, So sánh &amp; Geo-Targeting</h1>
            <p className="id-sub">
              Khai thác trực tiếp <b>32.824 PoI</b> (23.843 có SĐT), <b>1.396 doanh nghiệp</b> và <b>129 xã/phường</b> để xuất tệp khách hàng B2B, so sánh địa bàn cạnh nhau và phân bổ ngân sách quảng cáo theo tọa độ.
            </p>
          </div>
          <div className="id-head-actions no-print">
            <button className="id-btn" onClick={() => window.print()}>
              <Printer size={13} /> In / Lưu PDF
            </button>
          </div>
        </div>

        <div className="id-tabs-bar no-print">
          <div className="id-tabs">
            <button className={`id-tab ${tab === 'leads' ? 'active' : ''}`} onClick={() => setTab('leads')}>
              <Phone size={13} /> Danh bạ Leads B2B / Đối thủ
            </button>
            <button className={`id-tab ${tab === 'compare' ? 'active' : ''}`} onClick={() => setTab('compare')}>
              <GitCompareArrows size={13} /> So sánh 2–4 Xã/Phường
            </button>
            <button className={`id-tab ${tab === 'campaign' ? 'active' : ''}`} onClick={() => setTab('campaign')}>
              <Megaphone size={13} /> Kế hoạch Ads (Geo-Targeting)
            </button>
          </div>
        </div>

        {/* ===== TAB 1: LEADS DIRECTORY ===== */}
        {tab === 'leads' && (
          <div className="id-card">
            <div className="bcard-head">
              <div>
                <h2 className="bcard-title">Danh bạ Điểm bán &amp; Doanh nghiệp (SĐT / Website / Tọa độ)</h2>
                <p className="bcard-desc">Lọc nhanh đối tác B2B hoặc đối thủ cùng ngành, rồi xuất CSV (tối đa 5.000 dòng / lần).</p>
              </div>
              <a className="id-btn primary no-print" href={exportLeadsUrl()}>
                <Download size={13} /> Xuất CSV ({fmt(Math.min(5000, leadTotal))} dòng)
              </a>
            </div>

            <div className="id-filter-bar no-print">
              <div className="id-tabs" style={{ padding: 2 }}>
                <button
                  className={`id-tab ${target === 'pois' ? 'active' : ''}`}
                  onClick={() => { setTarget('pois'); setLeadCat('all'); setLeadOffset(0); }}
                >
                  <Store size={13} /> Điểm dịch vụ (PoI)
                </button>
                <button
                  className={`id-tab ${target === 'companies' ? 'active' : ''}`}
                  onClick={() => { setTarget('companies'); setLeadCat('all'); setLeadOffset(0); }}
                >
                  <Building2 size={13} /> Doanh nghiệp
                </button>
              </div>

              <div className="id-search">
                <Search size={13} />
                <input
                  placeholder="Tìm tên, địa chỉ, SĐT..."
                  value={leadSearch}
                  onChange={(e) => { setLeadSearch(e.target.value); setLeadOffset(0); }}
                />
              </div>

              <select className="id-select" value={leadWard} onChange={(e) => { setLeadWard(e.target.value); setLeadOffset(0); }}>
                <option value="all">Tất cả xã/phường</option>
                {sortedWards.map((w) => <option key={w.osm_id} value={w.osm_id}>{w.name}</option>)}
              </select>

              <select className="id-select" value={leadCat} onChange={(e) => { setLeadCat(e.target.value); setLeadOffset(0); }}>
                <option value="all">Tất cả nhóm/ngành</option>
                {leadCats.map((c) => <option key={c.name} value={c.name}>{c.name} ({fmt(c.count)})</option>)}
              </select>

              <label className="id-check">
                <input type="checkbox" checked={hasPhone} onChange={(e) => { setHasPhone(e.target.checked); setLeadOffset(0); }} />
                <span>Có SĐT</span>
              </label>
              <label className="id-check">
                <input type="checkbox" checked={hasWebsite} onChange={(e) => { setHasWebsite(e.target.checked); setLeadOffset(0); }} />
                <span>Có Website</span>
              </label>
            </div>

            <div className="id-strip-stats">
              <div><span>Kết quả khớp</span><b>{fmt(leadTotal)}</b></div>
              <div><span>Trang hiện tại</span><b>{Math.floor(leadOffset / 50) + 1} / {Math.max(1, Math.ceil(leadTotal / 50))}</b></div>
              <div><span>Nguồn dữ liệu</span><b>{target === 'pois' ? 'Overture & OSM' : 'Overture, OSM & Du lịch'}</b></div>
            </div>

            <div className="data-table-wrap">
              <table className="id-table">
                <thead>
                  <tr>
                    <th>Tên đơn vị</th>
                    <th>Nhóm / Ngành</th>
                    <th>Xã / Phường</th>
                    <th>Địa chỉ</th>
                    <th>Số điện thoại</th>
                    <th>Website</th>
                    <th className="r">Tọa độ</th>
                  </tr>
                </thead>
                <tbody>
                  {leadLoading ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>Đang tải danh bạ...</td></tr>
                  ) : leadItems.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>Không tìm thấy bản ghi khớp bộ lọc.</td></tr>
                  ) : (
                    leadItems.map((it) => (
                      <tr key={`${target}-${it.id}`}>
                        <td>
                          <b>{it.name}</b>
                          {it.subcategory && <div className="id-cell-sub">{it.subcategory}</div>}
                        </td>
                        <td><span className="id-badge s">{it.category}</span></td>
                        <td>
                          {it.ward_osm_id ? (
                            <button className="id-link-btn" onClick={() => onSelectWardOnMap(Number(it.ward_osm_id))}>
                              {it.ward_name} <ArrowUpRight size={11} />
                            </button>
                          ) : (it.ward_name || '—')}
                        </td>
                        <td style={{ maxWidth: 230, overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.address || '—'}</td>
                        <td>{it.phone ? <span className="id-code">{it.phone}</span> : '—'}</td>
                        <td>
                          {it.website ? (
                            <a
                              href={/^https?:\/\//i.test(it.website) ? it.website : `https://${it.website}`}
                              target="_blank"
                              rel="noreferrer"
                              className="id-link-btn"
                            >
                              Link <ExternalLink size={11} />
                            </a>
                          ) : '—'}
                        </td>
                        <td className="r" style={{ fontSize: 11, color: '#64748b' }}>{it.lat}, {it.lng}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }} className="no-print">
              <button className="id-btn" disabled={leadOffset === 0} onClick={() => setLeadOffset(Math.max(0, leadOffset - 50))}>
                ← Trang trước
              </button>
              <span style={{ fontSize: 12, color: '#64748b' }}>
                Hiển thị {leadItems.length ? leadOffset + 1 : 0}–{Math.min(leadOffset + leadItems.length, leadTotal)} / {fmt(leadTotal)}
              </span>
              <button className="id-btn" disabled={leadOffset + 50 >= leadTotal} onClick={() => setLeadOffset(leadOffset + 50)}>
                Trang sau →
              </button>
            </div>
          </div>
        )}

        {/* ===== TAB 2: COMPARE WARDS ===== */}
        {tab === 'compare' && (
          <>
            <div className="id-card no-print">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <b style={{ fontSize: 12.5, color: '#0f172a' }}>Đang so sánh ({compareIds.length}/4):</b>
                {compared.map((w, i) => (
                  <span
                    key={w.osm_id}
                    className="id-badge"
                    style={{ background: `${COMPARE_COLORS[i % COMPARE_COLORS.length]}18`, color: COMPARE_COLORS[i % COMPARE_COLORS.length], border: `1px solid ${COMPARE_COLORS[i % COMPARE_COLORS.length]}44`, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px' }}
                  >
                    {w.name}
                    <button
                      type="button"
                      onClick={() => setCompareIds((prev) => prev.filter((id) => id !== w.osm_id))}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit', fontWeight: 800, padding: 0 }}
                    >
                      ×
                    </button>
                  </span>
                ))}
                {compareIds.length < 4 && (
                  <select
                    className="id-select"
                    value={comparePick}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (v && !compareIds.includes(v)) setCompareIds((prev) => [...prev, v].slice(0, 4));
                      setComparePick('');
                    }}
                  >
                    <option value="">+ Thêm xã / phường...</option>
                    {sortedWards
                      .filter((w) => !compareIds.includes(w.osm_id))
                      .map((w) => <option key={w.osm_id} value={w.osm_id}>{w.name}</option>)}
                  </select>
                )}
              </div>
            </div>

            {compared.length > 0 && (
              <div className="id-grid-2">
                <div className="id-card">
                  <h2 className="bcard-title" style={{ marginBottom: 4 }}>Biểu đồ Radar đa chiều (chuẩn hóa 0–100)</h2>
                  <p className="bcard-desc" style={{ marginBottom: 10 }}>100 điểm tương ứng giá trị cao nhất trong nhóm đang so sánh.</p>
                  <div style={{ width: '100%', height: 320 }}>
                    <ResponsiveContainer>
                      <RadarChart data={radarData}>
                        <PolarGrid stroke="#e2e8f0" />
                        <PolarAngleAxis dataKey="metric" tick={{ fontSize: 11 }} />
                        <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fontSize: 9 }} />
                        <Tooltip />
                        <Legend />
                        {compared.map((w, i) => (
                          <Radar
                            key={w.osm_id}
                            name={w.name}
                            dataKey={w.name}
                            stroke={COMPARE_COLORS[i % COMPARE_COLORS.length]}
                            fill={COMPARE_COLORS[i % COMPARE_COLORS.length]}
                            fillOpacity={0.18}
                            strokeWidth={2}
                          />
                        ))}
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="id-card">
                  <h2 className="bcard-title" style={{ marginBottom: 10 }}>Bảng so sánh chỉ số Marketing Research</h2>
                  <div className="data-table-wrap">
                    <table className="id-table">
                      <thead>
                        <tr>
                          <th>Chỉ số</th>
                          {compared.map((w) => (
                            <th key={w.osm_id} className="r">{w.name}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        <tr><td>Dân số</td>{compared.map((w) => <td key={w.osm_id} className="r"><b>{fmt(w.population)}</b></td>)}</tr>
                        <tr><td>Mật độ (người/km²)</td>{compared.map((w) => <td key={w.osm_id} className="r">{fmt(Math.round(w.population_density || 0))}</td>)}</tr>
                        <tr><td>Tăng dân 2025–2030</td>{compared.map((w) => <td key={w.osm_id} className="r">{w.pop_growth_25_30_pct ?? '—'}%</td>)}</tr>
                        <tr><td>Sức mua Meta RWI</td>{compared.map((w) => <td key={w.osm_id} className="r"><b>{w.rwi_mean != null ? Number(w.rwi_mean).toFixed(3) : '—'}</b></td>)}</tr>
                        <tr><td>Digital Score Ookla</td>{compared.map((w) => <td key={w.osm_id} className="r">{w.digital_score ?? '—'}</td>)}</tr>
                        <tr><td>Mạng Mobile (Mbps)</td>{compared.map((w) => <td key={w.osm_id} className="r">{w.mobile_dl_mbps ?? '—'}</td>)}</tr>
                        <tr><td>Tổng PoI (điểm)</td>{compared.map((w) => <td key={w.osm_id} className="r">{fmt(w.poi_count)}</td>)}</tr>
                        <tr><td>Mật độ PoI / 10k dân</td>{compared.map((w) => <td key={w.osm_id} className="r">{w.poi_per_10k}</td>)}</tr>
                        <tr><td>Doanh nghiệp</td>{compared.map((w) => <td key={w.osm_id} className="r">{fmt(w.company_count)}</td>)}</tr>
                        <tr><td>Ánh sáng đêm 2025</td>{compared.map((w) => <td key={w.osm_id} className="r">{w.ntl_mean_2025 ?? '—'} nW</td>)}</tr>
                        <tr><td>Tăng ánh sáng 22→25</td>{compared.map((w) => <td key={w.osm_id} className="r">{w.ntl_growth_22_25_pct ?? '—'}%</td>)}</tr>
                        <tr><td>Trạm BTS</td>{compared.map((w) => <td key={w.osm_id} className="r">{fmt(w.cell_tower_count)}</td>)}</tr>
                        <tr><td>KCN (ha)</td>{compared.map((w) => <td key={w.osm_id} className="r">{w.industrial_area_ha ?? 0}</td>)}</tr>
                        <tr><td>Thanh niên (15–24)</td>{compared.map((w) => <td key={w.osm_id} className="r">{fmt(w.pop_youth_15_24)}</td>)}</tr>
                        <tr><td>Nữ (15–49)</td>{compared.map((w) => <td key={w.osm_id} className="r">{fmt(w.pop_women_15_49)}</td>)}</tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* ===== TAB 3: CAMPAIGN GEO-TARGETING ===== */}
        {tab === 'campaign' && (
          <>
            <div className="id-card no-print">
              <div className="bcard-head">
                <div>
                  <h2 className="bcard-title">Thiết lập chiến dịch &amp; phân bổ ngân sách Ads theo tọa độ</h2>
                  <p className="bcard-desc">Trọng số tự động = Dân số × (1 + RWI) × (Digital Score / 60). Hỗ trợ xuất tọa độ dán thẳng vào Facebook / Google Ads.</p>
                </div>
                <div className="id-head-actions">
                  <button className="id-btn" onClick={() => { setCampIds([]); runCampaignPlan([]); }}>
                    <Sparkles size={13} /> Tự chọn Top 6 tiềm năng
                  </button>
                  <button className="id-btn primary" onClick={() => runCampaignPlan()}>
                    <RefreshCw size={13} /> Tính phân bổ
                  </button>
                </div>
              </div>

              <div className="id-filter-bar" style={{ marginBottom: 10 }}>
                <label className="ip-field" style={{ minWidth: 165 }}>
                  <span>Ngân sách (VNĐ)</span>
                  <input className="id-input" type="number" step={1000000} value={budgetVnd} onChange={(e) => setBudgetVnd(Number(e.target.value) || 0)} />
                </label>
                <label className="ip-field" style={{ minWidth: 120 }}>
                  <span>CPM dự kiến (VNĐ)</span>
                  <input className="id-input" type="number" step={5000} value={cpmVnd} onChange={(e) => setCpmVnd(Number(e.target.value) || 0)} />
                </label>
                <label className="ip-field" style={{ minWidth: 95 }}>
                  <span>CTR (%)</span>
                  <input className="id-input" type="number" step={0.1} value={ctrPct} onChange={(e) => setCtrPct(Number(e.target.value) || 0)} />
                </label>
                <label className="ip-field" style={{ minWidth: 105 }}>
                  <span>Tần suất</span>
                  <input className="id-input" type="number" step={0.1} value={freq} onChange={(e) => setFreq(Number(e.target.value) || 1)} />
                </label>
                <label className="ip-field" style={{ minWidth: 115 }}>
                  <span>Bán kính ghim (km)</span>
                  <input className="id-input" type="number" step={0.5} value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value) || 1)} />
                </label>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <b style={{ fontSize: 12 }}>Địa bàn chạy Ads ({campIds.length}):</b>
                {(campResult?.allocations || []).map((a) => (
                  <span key={a.osm_id} className="id-badge b" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px' }}>
                    {a.name}
                    <button
                      type="button"
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit', fontWeight: 800, padding: 0 }}
                      onClick={() => {
                        const next = campIds.filter((id) => id !== a.osm_id);
                        setCampIds(next);
                        if (next.length) runCampaignPlan(next);
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <select
                  className="id-select"
                  value={campPick}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v && !campIds.includes(v)) {
                      const next = [...campIds, v];
                      setCampIds(next);
                      runCampaignPlan(next);
                    }
                    setCampPick('');
                  }}
                >
                  <option value="">+ Thêm xã / phường...</option>
                  {sortedWards.filter((w) => !campIds.includes(w.osm_id)).map((w) => (
                    <option key={w.osm_id} value={w.osm_id}>{w.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {campResult && (
              <>
                <div className="id-kpi-row">
                  <div className="id-kpi">
                    <span className="id-kpi-lbl"><Target size={13} /> Tổng ngân sách</span>
                    <b>{vnd(campResult.totals.budget_vnd)}</b>
                    <small>{campResult.totals.wards} địa bàn mục tiêu</small>
                  </div>
                  <div className="id-kpi">
                    <span className="id-kpi-lbl">Tổng dân số vùng</span>
                    <b>{fmt(campResult.totals.total_population)}</b>
                    <small>Tệp tiềm năng thô</small>
                  </div>
                  <div className="id-kpi">
                    <span className="id-kpi-lbl">Hiển thị ước tính</span>
                    <b style={{ color: '#2563eb' }}>{fmt(campResult.totals.total_impressions)}</b>
                    <small>CPM {vnd(campResult.totals.cpm_vnd)}</small>
                  </div>
                  <div className="id-kpi">
                    <span className="id-kpi-lbl">Reach ước tính</span>
                    <b style={{ color: '#059669' }}>{fmt(campResult.totals.total_reach)}</b>
                    <small>Tần suất {campResult.totals.frequency}×</small>
                  </div>
                  <div className="id-kpi">
                    <span className="id-kpi-lbl">Lượt click ước tính</span>
                    <b style={{ color: '#b45309' }}>{fmt(campResult.totals.total_clicks)}</b>
                    <small>CTR {campResult.totals.ctr_pct}%</small>
                  </div>
                </div>

                <div className="id-card">
                  <div className="bcard-head">
                    <div>
                      <h2 className="bcard-title">Biểu đồ phân bổ ngân sách theo xã/phường (triệu đ)</h2>
                    </div>
                    <button
                      className="id-btn no-print"
                      onClick={() =>
                        exportCsv(
                          'ke_hoach_geo_targeting_ads.csv',
                          ['Xã/Phường', 'Tỷ trọng %', 'Ngân sách VNĐ', 'Dân số', 'RWI', 'Digital', 'Impressions', 'Reach', 'Clicks', 'Vĩ độ (Lat)', 'Kinh độ (Lng)', 'Bán kính (km)'],
                          campResult.allocations.map((a) => [
                            a.name,
                            a.share_pct,
                            a.budget_vnd,
                            a.population,
                            a.rwi_mean,
                            a.digital_score,
                            a.impressions,
                            a.est_reach,
                            a.est_clicks,
                            a.lat,
                            a.lng,
                            a.suggested_radius_km,
                          ])
                        )
                      }
                    >
                      <Download size={13} /> Xuất tệp Geo-Targeting CSV
                    </button>
                  </div>
                  <div style={{ width: '100%', height: 240, marginBottom: 14 }}>
                    <ResponsiveContainer>
                      <BarChart data={campResult.allocations.map((a) => ({ name: a.name, budget_tr: Number((a.budget_vnd / 1_000_000).toFixed(2)) }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => [`${v} triệu đ`, 'Ngân sách']} />
                        <Bar dataKey="budget_tr" fill="#14532d" radius={[5, 5, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="data-table-wrap">
                    <table className="id-table">
                      <thead>
                        <tr>
                          <th>Xã / Phường</th>
                          <th className="r">Tỷ trọng</th>
                          <th className="r">Ngân sách</th>
                          <th className="r">Dân số</th>
                          <th className="r">RWI</th>
                          <th className="r">Digital</th>
                          <th className="r">Impressions</th>
                          <th className="r">Reach</th>
                          <th className="r">Clicks</th>
                          <th className="r">CPC</th>
                          <th className="r">Ghim Ads (Lat, Lng)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {campResult.allocations.map((a) => (
                          <tr key={a.osm_id} className="clickable" onClick={() => onSelectWardOnMap(a.osm_id)}>
                            <td><b>{a.name}</b> <ArrowUpRight size={11} color="#64748b" /></td>
                            <td className="r">{a.share_pct}%</td>
                            <td className="r"><b>{vnd(a.budget_vnd)}</b></td>
                            <td className="r">{fmt(a.population)}</td>
                            <td className="r">{a.rwi_mean.toFixed(3)}</td>
                            <td className="r">{a.digital_score}</td>
                            <td className="r">{fmt(a.impressions)}</td>
                            <td className="r">{fmt(a.est_reach)}</td>
                            <td className="r">{fmt(a.est_clicks)}</td>
                            <td className="r">{vnd(a.est_cpc_vnd)}</td>
                            <td className="r"><span className="id-code">{a.lat}, {a.lng} ({a.suggested_radius_km}km)</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
