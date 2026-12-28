import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  Layers,
  MapPin,
  Package,
  RefreshCw,
  Sparkles,
  Store,
  Trash2,
  TrendingUp,
  Upload,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getInternalAuthHeaders } from '../internalAuth';

interface InternalBatch {
  id: number;
  dataset_type: 'stores' | 'sales' | 'inventory' | 'customers';
  file_name: string | null;
  row_count: number;
  matched_ward_count: number;
  skipped_count: number;
  is_demo: boolean;
  notes: string | null;
  uploaded_at: string;
}

interface DatasetField {
  key: string;
  label: string;
  aliases: string[];
}

interface DatasetSchema {
  label: string;
  required: string[];
  fields: DatasetField[];
}

interface InternalSummary {
  has_data: boolean;
  has_demo: boolean;
  totals: {
    stores: number;
    sales_rows: number;
    inventory_rows: number;
    customers: number;
    total_orders: number;
    total_revenue: number;
    total_cogs: number;
    total_marketing_cost: number;
    total_operating_cost: number;
    gross_profit: number;
    net_profit: number;
    gross_margin_pct: number;
    roas: number;
    total_stock_qty: number;
    total_stock_value: number;
    total_stockout_days: number;
    total_customer_spend: number;
    avg_ltv: number;
  };
  monthly_trend: Array<{
    month: string;
    orders: number;
    revenue: number;
    gross_profit: number;
    marketing_cost: number;
    net_profit: number;
  }>;
  by_category: Array<{ category: string; orders: number; revenue: number; gross_profit: number }>;
  by_segment: Array<{ segment: string; customers: number; orders: number; spend: number; avg_ltv: number }>;
  by_channel: Array<{ channel: string; customers: number; spend: number }>;
  inventory_alerts: Array<{
    store_name: string;
    store_code: string;
    month: string;
    category: string;
    stock_qty: number;
    stock_value: number;
    stockout_days: number;
    ward_name: string | null;
  }>;
  ward_comparison: Array<{
    osm_id: number;
    name: string;
    unit_type: string;
    population: number;
    poi_count: number;
    company_count: number;
    rwi_mean: number | null;
    digital_score: number | null;
    store_count: number;
    orders_count: number;
    revenue: number;
    gross_profit: number;
    net_profit: number;
    gross_margin_pct: number;
    roas: number;
    revenue_per_10k_pop: number;
    stockout_days: number;
    customer_count: number;
    avg_ltv: number;
  }>;
  untapped_high_rwi_wards: Array<{
    osm_id: number;
    name: string;
    unit_type: string;
    population: number;
    poi_count: number;
    rwi_mean: number | null;
    digital_score: number | null;
    ntl_growth_22_25_pct: number | null;
  }>;
  batches: InternalBatch[];
}

interface InternalDataPageProps {
  apiUrl: string;
  onSelectWardOnMap: (osmId: number) => void;
  onUnauthorized?: () => void;
}

type DatasetType = 'stores' | 'sales' | 'inventory' | 'customers';

const TYPE_LABELS: Record<DatasetType, string> = {
  stores: 'Cửa hàng / Điểm bán',
  sales: 'Doanh thu & Chi phí',
  inventory: 'Tồn kho & Đứt hàng',
  customers: 'Khách hàng CRM',
};

const SEG_COLORS = ['#1d4ed8', '#059669', '#d97706', '#64748b', '#7c3aed'];

function vnd(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  if (Math.abs(v) >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2).replace('.', ',')} tỷ`;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace('.', ',')} tr`;
  return `${Math.round(v).toLocaleString('vi-VN')} đ`;
}

function fmt(n: number | null | undefined): string {
  return Number(n ?? 0).toLocaleString('vi-VN');
}

function normKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, '_')
    .trim();
}

function previewCsv(text: string): { headers: string[]; rows: string[][] } {
  const src = text.replace(/^\uFEFF/, '');
  const lines: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQ = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQ = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c !== '')) lines.push(row);
      row = [];
      field = '';
      if (lines.length >= 6) break;
    } else {
      field += ch;
    }
  }
  if (lines.length < 6) {
    row.push(field.trim());
    if (row.some((c) => c !== '')) lines.push(row);
  }
  return { headers: lines[0] || [], rows: lines.slice(1) };
}

export default function InternalDataPage({ apiUrl, onSelectWardOnMap, onUnauthorized }: InternalDataPageProps) {
  const [subTab, setSubTab] = useState<'overview' | 'import' | 'batches'>('overview');
  const [summary, setSummary] = useState<InternalSummary | null>(null);
  const [schemas, setSchemas] = useState<Record<DatasetType, DatasetSchema> | null>(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  // Import state
  const [datasetType, setDatasetType] = useState<DatasetType>('sales');
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [isDemo, setIsDemo] = useState(false);
  const [notes, setNotes] = useState('');
  const [colMap, setColMap] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    ok?: boolean;
    imported?: number;
    matched_ward?: number;
    skipped?: number;
    errors?: string[];
    error?: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, scRes] = await Promise.all([
        fetch(`${apiUrl}/api/internal/summary`, {
          credentials: 'include',
          headers: getInternalAuthHeaders(),
        }),
        fetch(`${apiUrl}/api/internal/schemas`, {
          credentials: 'include',
          headers: getInternalAuthHeaders(),
        }),
      ]);
      if (sRes.status === 401 || scRes.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (sRes.ok) setSummary(await sRes.json());
      if (scRes.ok) setSchemas(await scRes.json());
    } finally {
      setLoading(false);
    }
  }, [apiUrl, onUnauthorized]);

  const downloadTemplate = async (type: DatasetType) => {
    const res = await fetch(`${apiUrl}/api/internal/templates/${type}`, {
      credentials: 'include',
      headers: getInternalAuthHeaders(),
    });
    if (res.status === 401) {
      onUnauthorized?.();
      return;
    }
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mau_${type}_ninh_binh.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const parsedPreview = useMemo(() => (csvText ? previewCsv(csvText) : { headers: [], rows: [] }), [csvText]);

  // Auto-map columns when CSV headers or dataset type changes
  useEffect(() => {
    if (!schemas || !parsedPreview.headers.length) return;
    const schema = schemas[datasetType];
    if (!schema) return;
    const headerNorms = new Map<string, string>();
    for (const h of parsedPreview.headers) headerNorms.set(normKey(h), h);
    const next: Record<string, string> = {};
    for (const f of schema.fields) {
      const candidates = [f.key, ...f.aliases];
      for (const c of candidates) {
        if (parsedPreview.headers.includes(c)) {
          next[f.key] = c;
          break;
        }
        const matched = headerNorms.get(c);
        if (matched) {
          next[f.key] = matched;
          break;
        }
      }
    }
    setColMap(next);
  }, [schemas, datasetType, parsedPreview.headers]);

  const handleFile = async (file: File | null) => {
    if (!file) return;
    setFileName(file.name);
    setImportResult(null);
    const text = await file.text();
    setCsvText(text);
  };

  const handleImport = async () => {
    if (!csvText.trim()) return;
    setImporting(true);
    setImportResult(null);
    try {
      const res = await fetch(`${apiUrl}/api/internal/import`, {
        method: 'POST',
        headers: getInternalAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({
          dataset_type: datasetType,
          file_name: fileName || `import_${datasetType}.csv`,
          is_demo: isDemo,
          notes: notes.trim() || null,
          csv_text: csvText,
          column_map: colMap,
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (!res.ok) {
        setImportResult({ error: data.error || 'Import thất bại.', errors: data.errors, skipped: data.skipped });
      } else {
        setImportResult(data);
        await loadAll();
      }
    } catch (e: any) {
      setImportResult({ error: e.message || 'Lỗi kết nối backend.' });
    } finally {
      setImporting(false);
    }
  };

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      const res = await fetch(`${apiUrl}/api/internal/seed-demo`, {
        method: 'POST',
        credentials: 'include',
        headers: getInternalAuthHeaders(),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (res.ok) {
        await loadAll();
        setSubTab('overview');
      }
    } finally {
      setSeeding(false);
    }
  };

  const handleDeleteBatch = async (id: number) => {
    const res = await fetch(`${apiUrl}/api/internal/batches/${id}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: getInternalAuthHeaders(),
    });
    if (res.status === 401) {
      onUnauthorized?.();
      return;
    }
    if (res.ok) await loadAll();
  };

  const activeSchema = schemas?.[datasetType];

  return (
    <div className="page-scroll">
      <div className="page-container">
        {/* Header */}
        <div className="id-hero">
          <div>
            <div className="id-eyebrow">Kotler &amp; Armstrong (17e) Chương 4 • Internal Databases</div>
            <h1 className="id-title">Dữ liệu Nội bộ Doanh nghiệp &amp; Import CSV</h1>
            <p className="id-sub">
              Lưu trực tiếp vào PostgreSQL/PostGIS (nối FK <span className="id-code">ward_osm_id</span> với Star Schema 129 xã/phường) để so sánh hiệu quả nội bộ với tiềm năng thị trường ngoài và hỏi đáp qua AI Copilot.
            </p>
          </div>
          <div className="id-tabs">
            <button className={`id-tab ${subTab === 'overview' ? 'active' : ''}`} onClick={() => setSubTab('overview')}>
              <TrendingUp size={14} /> Tổng quan &amp; Phân tích
            </button>
            <button className={`id-tab ${subTab === 'import' ? 'active' : ''}`} onClick={() => setSubTab('import')}>
              <Upload size={14} /> Import CSV
            </button>
            <button className={`id-tab ${subTab === 'batches' ? 'active' : ''}`} onClick={() => setSubTab('batches')}>
              <History size={14} /> Lịch sử đợt nạp ({summary?.batches.length || 0})
            </button>
          </div>
        </div>

        {/* Demo transparency banner */}
        {summary?.has_demo && (
          <div className="id-banner-demo">
            <AlertTriangle size={16} />
            <div>
              <b>Đang bao gồm dữ liệu nội bộ mô phỏng (DEMO):</b> số liệu doanh thu, chi phí, tồn kho và CRM mẫu được gắn cờ <span className="id-code">is_demo = true</span> để minh họa trọn vẹn MIS — tách biệt hoàn toàn với 13 nguồn dữ liệu thật công khai. Bạn có thể xóa các đợt DEMO trong tab <b>Lịch sử đợt nạp</b> hoặc nạp file CSV thật bất cứ lúc nào.
            </div>
          </div>
        )}

        {loading && !summary && (
          <div className="bento-card" style={{ padding: 48, textAlign: 'center', color: '#64748b' }}>
            Đang tải kho dữ liệu nội bộ...
          </div>
        )}

        {/* ===== TAB 1: OVERVIEW ===== */}
        {subTab === 'overview' && summary && !summary.has_data && (
          <div className="id-empty">
            <FileSpreadsheet size={40} color="#2563eb" />
            <h2>Chưa có dữ liệu nội bộ doanh nghiệp nào</h2>
            <p>
              Bạn có thể tải file CSV mẫu (cửa hàng, doanh thu/chi phí, tồn kho, khách hàng CRM ẩn danh) và import dữ liệu thật của mình, hoặc nạp nhanh <b>bộ dữ liệu mô phỏng có gắn nhãn DEMO</b> để kiểm thử phân tích <i>Internal vs Market</i>.
            </p>
            <div className="id-empty-actions">
              <button className="id-btn primary" onClick={handleSeedDemo} disabled={seeding}>
                <Sparkles size={15} /> {seeding ? 'Đang nạp dữ liệu mẫu...' : 'Nạp bộ dữ liệu mẫu (DEMO)'}
              </button>
              <button className="id-btn" onClick={() => setSubTab('import')}>
                <Upload size={15} /> Import file CSV của tôi
              </button>
            </div>
            <div className="id-tpl-row">
              {(['stores', 'sales', 'inventory', 'customers'] as DatasetType[]).map((t) => (
                <button key={t} type="button" className="id-tpl-link" onClick={() => downloadTemplate(t)}>
                  <Download size={13} /> Mẫu {TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </div>
        )}

        {subTab === 'overview' && summary && summary.has_data && (
          <>
            <div className="id-kpi-row">
              <div className="id-kpi">
                <span className="id-kpi-lbl"><TrendingUp size={13} /> Doanh thu nội bộ</span>
                <b className="tabular">{vnd(summary.totals.total_revenue)}</b>
                <small>{fmt(summary.totals.total_orders)} đơn • {summary.totals.stores} điểm bán</small>
              </div>
              <div className="id-kpi">
                <span className="id-kpi-lbl"><Layers size={13} /> Lợi nhuận gộp</span>
                <b className="tabular" style={{ color: '#059669' }}>{vnd(summary.totals.gross_profit)}</b>
                <small>Biên gộp {summary.totals.gross_margin_pct}% • Ròng {vnd(summary.totals.net_profit)}</small>
              </div>
              <div className="id-kpi">
                <span className="id-kpi-lbl"><Sparkles size={13} /> Chi phí Marketing</span>
                <b className="tabular" style={{ color: '#b45309' }}>{vnd(summary.totals.total_marketing_cost)}</b>
                <small>ROAS {summary.totals.roas.toFixed(2)}× (Doanh thu / MKT)</small>
              </div>
              <div className="id-kpi">
                <span className="id-kpi-lbl"><Package size={13} /> Tồn kho &amp; Đứt hàng</span>
                <b className="tabular">{fmt(summary.totals.total_stock_qty)}</b>
                <small>Giá trị {vnd(summary.totals.total_stock_value)} • {summary.totals.total_stockout_days} ngày đứt</small>
              </div>
              <div className="id-kpi">
                <span className="id-kpi-lbl"><Users size={13} /> Khách hàng CRM</span>
                <b className="tabular" style={{ color: '#1d4ed8' }}>{fmt(summary.totals.customers)}</b>
                <small>LTV TB {vnd(summary.totals.avg_ltv)} / khách (ẩn danh)</small>
              </div>
            </div>

            <div className="id-grid-2">
              <div className="bento-card id-card">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Doanh thu, Lợi nhuận gộp &amp; Chi phí MKT theo tháng</h2>
                    <p className="bcard-desc">Đơn vị triệu đồng • theo dõi hiệu quả từng kỳ bán hàng.</p>
                  </div>
                </div>
                <div style={{ width: '100%', height: 260 }}>
                  <ResponsiveContainer>
                    <ComposedChart data={summary.monthly_trend.map((m) => ({
                      ...m,
                      rev_tr: Number((m.revenue / 1_000_000).toFixed(1)),
                      gp_tr: Number((m.gross_profit / 1_000_000).toFixed(1)),
                      mkt_tr: Number((m.marketing_cost / 1_000_000).toFixed(1)),
                    }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(val: any, name: any) => [`${val} tr`, name]} />
                      <Bar dataKey="rev_tr" name="Doanh thu" fill="#2563eb" radius={[5, 5, 0, 0]} />
                      <Bar dataKey="gp_tr" name="Lợi nhuận gộp" fill="#10b981" radius={[5, 5, 0, 0]} />
                      <Line type="monotone" dataKey="mkt_tr" name="Chi phí MKT" stroke="#d97706" strokeWidth={2.5} dot={{ r: 3.5 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bento-card id-card">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Cơ cấu theo Nhóm sản phẩm &amp; Phân khúc CRM</h2>
                    <p className="bcard-desc">Doanh thu theo nhóm hàng và giá trị khách hàng theo phân khúc.</p>
                  </div>
                </div>
                <div style={{ width: '100%', height: 140 }}>
                  <ResponsiveContainer>
                    <BarChart
                      layout="vertical"
                      data={summary.by_category.map((c) => ({ ...c, rev_tr: Number((c.revenue / 1_000_000).toFixed(1)) }))}
                      margin={{ left: 10, right: 18 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis type="number" tick={{ fontSize: 10 }} />
                      <YAxis type="category" dataKey="category" width={140} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => [`${v} triệu đ`, 'Doanh thu']} />
                      <Bar dataKey="rev_tr" fill="#0f766e" radius={[0, 5, 5, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="id-seg-list">
                  {summary.by_segment.map((s, i) => (
                    <div key={s.segment} className="id-seg-row">
                      <span className="id-seg-dot" style={{ background: SEG_COLORS[i % SEG_COLORS.length] }} />
                      <b>{s.segment}</b>
                      <span className="muted">{s.customers} KH</span>
                      <span className="tabular">{vnd(s.spend)}</span>
                      <span className="id-ltv">LTV {vnd(s.avg_ltv)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Internal vs Market Table */}
            <div className="bento-card id-card">
              <div className="bcard-head">
                <div>
                  <h2 className="bcard-title">So sánh Hiệu quả Nội bộ vs Tiềm năng Thị trường (<span className="id-code">v_internal_vs_market</span>)</h2>
                  <p className="bcard-desc">Nhấn bất kỳ dòng xã/phường nào để bay thẳng tới vị trí trên bản đồ GIS.</p>
                </div>
                <button className="id-btn" onClick={() => setSubTab('import')}>
                  <Upload size={13} /> Nạp thêm CSV
                </button>
              </div>
              <div className="data-table-wrap">
                <table className="id-table">
                  <thead>
                    <tr>
                      <th>Xã / Phường</th>
                      <th className="r">Cửa hàng</th>
                      <th className="r">Dân số</th>
                      <th className="r">RWI</th>
                      <th className="r">PoI</th>
                      <th className="r">Doanh thu</th>
                      <th className="r">DT / 10k dân</th>
                      <th className="r">Biên gộp</th>
                      <th className="r">ROAS</th>
                      <th className="r">Đứt hàng</th>
                      <th className="r">Khách CRM</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.ward_comparison.map((w) => (
                      <tr key={w.osm_id} className="clickable" onClick={() => onSelectWardOnMap(Number(w.osm_id))}>
                        <td><b>{w.name}</b> <ArrowUpRight size={12} color="#64748b" /></td>
                        <td className="r">{w.store_count}</td>
                        <td className="r">{fmt(w.population)}</td>
                        <td className="r">{w.rwi_mean != null ? Number(w.rwi_mean).toFixed(3) : '—'}</td>
                        <td className="r">{fmt(w.poi_count)}</td>
                        <td className="r"><b>{vnd(w.revenue)}</b></td>
                        <td className="r">{vnd(w.revenue_per_10k_pop)}</td>
                        <td className="r">{w.gross_margin_pct}%</td>
                        <td className="r">{w.roas > 0 ? `${w.roas.toFixed(2)}×` : '—'}</td>
                        <td className="r" style={{ color: w.stockout_days > 0 ? '#be123c' : '#64748b', fontWeight: w.stockout_days > 0 ? 700 : 400 }}>
                          {w.stockout_days > 0 ? `${w.stockout_days} ng` : '0'}
                        </td>
                        <td className="r">{w.customer_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="id-grid-2">
              <div className="bento-card id-card">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Xã/Phường Sức mua cao chưa có điểm bán</h2>
                    <p className="bcard-desc">Gợi ý mở rộng từ JOIN nội bộ với Meta RWI &amp; NASA ánh sáng đêm.</p>
                  </div>
                </div>
                <div className="id-mini-list">
                  {summary.untapped_high_rwi_wards.map((w) => (
                    <button key={w.osm_id} className="id-opp-row" onClick={() => onSelectWardOnMap(Number(w.osm_id))}>
                      <span><MapPin size={13} color="#059669" /> <b>{w.name}</b></span>
                      <span className="muted">Dân {fmt(w.population)} • PoI {fmt(w.poi_count)}</span>
                      <span className="id-badge g">RWI {Number(w.rwi_mean).toFixed(3)}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="bento-card id-card">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Cảnh báo đứt hàng (Stockout Alerts)</h2>
                    <p className="bcard-desc">Các điểm bán có số ngày đứt hàng &gt; 0 cần rà soát tồn kho mùa mưa.</p>
                  </div>
                </div>
                {summary.inventory_alerts.length === 0 ? (
                  <p style={{ fontSize: 12.5, color: '#059669', margin: '8px 0' }}>
                    <CheckCircle2 size={14} style={{ verticalAlign: 'middle' }} /> Không có cảnh báo đứt hàng nào.
                  </p>
                ) : (
                  <div className="id-mini-list">
                    {summary.inventory_alerts.slice(0, 7).map((a, i) => (
                      <div key={i} className="id-alert-row">
                        <div>
                          <b>{a.store_name}</b>
                          <small>{a.month} • {a.category}</small>
                        </div>
                        <span className="id-badge r">{a.stockout_days} ngày đứt</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* ===== TAB 2: IMPORT CSV ===== */}
        {subTab === 'import' && (
          <div className="bento-card id-card">
            <div className="id-import-grid">
              <div>
                <h2 className="bcard-title" style={{ marginBottom: 6 }}>1. Chọn loại dữ liệu &amp; tải file CSV mẫu</h2>
                <p className="bcard-desc" style={{ marginBottom: 12 }}>
                  Hệ thống tự khớp <span className="id-code">ward_osm_id</span> theo tên xã/phường tiếng Việt (hoặc tọa độ <span className="id-code">lon/lat</span> đối với cửa hàng) và lưu nguyên tử theo transaction PostgreSQL.
                </p>

                <div className="id-type-grid">
                  {(['stores', 'sales', 'inventory', 'customers'] as DatasetType[]).map((t) => (
                    <button
                      key={t}
                      className={`id-type-card ${datasetType === t ? 'active' : ''}`}
                      onClick={() => { setDatasetType(t); setImportResult(null); }}
                    >
                      <Store size={15} />
                      <span>{TYPE_LABELS[t]}</span>
                    </button>
                  ))}
                </div>

                <div style={{ margin: '12px 0' }}>
                  <button type="button" className="id-btn" onClick={() => downloadTemplate(datasetType)}>
                    <Download size={14} /> Tải file CSV mẫu ({TYPE_LABELS[datasetType]})
                  </button>
                </div>

                <label className="id-dropzone">
                  <Upload size={22} color="#2563eb" />
                  <b>{fileName || 'Chọn file .csv từ máy tính (UTF-8)'}</b>
                  <span>Hỗ trợ tiêu đề tiếng Việt có dấu hoặc tiếng Anh</span>
                  <input type="file" accept=".csv,text/csv" onChange={(e) => handleFile(e.target.files?.[0] || null)} hidden />
                </label>

                <div className="id-form-row">
                  <label className="id-check">
                    <input type="checkbox" checked={isDemo} onChange={(e) => setIsDemo(e.target.checked)} />
                    <span>Gắn nhãn đây là <b>dữ liệu mô phỏng (DEMO)</b></span>
                  </label>
                  <input
                    className="id-input"
                    placeholder="Ghi chú đợt nạp (tùy chọn, vd: Số liệu bán hàng Quý 2)"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                <button className="id-btn primary" onClick={handleImport} disabled={importing || !csvText.trim()}>
                  <RefreshCw size={14} className={importing ? 'spin' : ''} />
                  {importing ? 'Đang import vào PostGIS...' : 'Thực hiện Import vào Database'}
                </button>

                {importResult && (
                  <div className={`id-result ${importResult.error ? 'err' : 'ok'}`}>
                    {importResult.error ? (
                      <>
                        <b>Import thất bại:</b> {importResult.error}
                        {importResult.errors?.map((e, i) => <div key={i} className="id-err-line">• {e}</div>)}
                      </>
                    ) : (
                      <>
                        <b><CheckCircle2 size={14} style={{ verticalAlign: 'middle' }} /> Import thành công!</b> Đã nạp <b>{importResult.imported}</b> dòng • Khớp ranh giới xã/phường: <b>{importResult.matched_ward}</b> • Bỏ qua: <b>{importResult.skipped}</b>.
                        {importResult.errors?.length ? importResult.errors.map((e, i) => <div key={i} className="id-err-line">• {e}</div>) : null}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div>
                <h2 className="bcard-title" style={{ marginBottom: 6 }}>2. Mapping cột &amp; Xem trước</h2>
                {!parsedPreview.headers.length ? (
                  <div className="id-preview-empty">Chọn một file CSV ở bên trái để tự động nhận diện cột và xem trước 5 dòng đầu.</div>
                ) : (
                  <>
                    <div className="id-map-grid">
                      {activeSchema?.fields.map((f) => {
                        const req = activeSchema.required.includes(f.key);
                        return (
                          <div key={f.key} className="id-map-row">
                            <label>{f.label}{req ? ' *' : ''}</label>
                            <select
                              value={colMap[f.key] || ''}
                              onChange={(e) => setColMap((prev) => ({ ...prev, [f.key]: e.target.value }))}
                            >
                              <option value="">— Bỏ qua —</option>
                              {parsedPreview.headers.map((h) => (
                                <option key={h} value={h}>{h}</option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                    <div className="data-table-wrap" style={{ marginTop: 12 }}>
                      <table className="id-table">
                        <thead>
                          <tr>{parsedPreview.headers.map((h) => <th key={h}>{h}</th>)}</tr>
                        </thead>
                        <tbody>
                          {parsedPreview.rows.map((r, ri) => (
                            <tr key={ri}>{r.map((c, ci) => <td key={ci}>{c}</td>)}</tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ===== TAB 3: BATCHES ===== */}
        {subTab === 'batches' && summary && (
          <div className="bento-card id-card">
            <div className="bcard-head">
              <div>
                <h2 className="bcard-title">Lịch sử đợt nạp &amp; Rollback (<span className="id-code">internal_import_batches</span>)</h2>
                <p className="bcard-desc">Xóa một đợt nạp sẽ tự động xóa toàn bộ dòng dữ liệu thuộc đợt đó (<span className="id-code">ON DELETE CASCADE</span>).</p>
              </div>
              <button className="id-btn primary" onClick={handleSeedDemo} disabled={seeding}>
                <Sparkles size={13} /> {seeding ? 'Đang nạp...' : 'Nạp lại dữ liệu mẫu DEMO'}
              </button>
            </div>
            {summary.batches.length === 0 ? (
              <p style={{ color: '#64748b', fontSize: 13 }}>Chưa có đợt nạp nào.</p>
            ) : (
              <div className="data-table-wrap">
                <table className="id-table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Loại bảng</th>
                      <th>Tên file</th>
                      <th>Nguồn</th>
                      <th className="r">Số dòng</th>
                      <th className="r">Khớp xã</th>
                      <th className="r">Bỏ qua</th>
                      <th>Thời gian</th>
                      <th className="r">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.batches.map((b) => (
                      <tr key={b.id}>
                        <td>#{b.id}</td>
                        <td><b>{TYPE_LABELS[b.dataset_type]}</b></td>
                        <td><span className="id-code">{b.file_name}</span></td>
                        <td><span className={`id-badge ${b.is_demo ? 'a' : 'g'}`}>{b.is_demo ? 'DEMO mô phỏng' : 'Dữ liệu thật'}</span></td>
                        <td className="r">{fmt(b.row_count)}</td>
                        <td className="r">{fmt(b.matched_ward_count)}</td>
                        <td className="r">{b.skipped_count}</td>
                        <td style={{ fontSize: 11.5 }}>{new Date(b.uploaded_at).toLocaleString('vi-VN')}</td>
                        <td className="r">
                          <button className="id-del-btn" onClick={() => handleDeleteBatch(b.id)} title="Xóa đợt nạp">
                            <Trash2 size={13} /> Xóa
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
