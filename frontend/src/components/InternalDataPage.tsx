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
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
  Wallet,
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

interface StoreDetail {
  id: number;
  store_code: string;
  name: string;
  address: string | null;
  channel: string | null;
  area_m2: number | null;
  monthly_rent: number | null;
  opened_at: string | null;
  ward_osm_id: number | null;
  ward_name: string | null;
  rwi_mean: number | null;
  orders_count: number;
  months_count: number;
  revenue: number;
  cogs: number;
  marketing_cost: number;
  operating_cost: number;
  gross_profit: number;
  net_profit: number;
  stock_qty: number;
  stock_value: number;
  stockout_days: number;
  customer_count: number;
}

interface SalesDetail {
  id: number;
  month: string;
  store_code: string | null;
  store_name: string;
  ward_osm_id: number | null;
  ward_name: string | null;
  category: string;
  orders_count: number;
  revenue: number;
  cogs: number;
  marketing_cost: number;
  operating_cost: number;
  gross_profit: number;
  net_profit: number;
}

interface InventoryDetail {
  id: number;
  month: string;
  store_code: string | null;
  store_name: string;
  ward_osm_id: number | null;
  ward_name: string | null;
  category: string;
  stock_qty: number;
  stock_value: number;
  stockout_days: number;
}

interface CustomerDetail {
  id: number;
  customer_code: string;
  segment: string;
  acquired_channel: string;
  first_order_at: string | null;
  last_order_at: string | null;
  total_orders: number;
  total_spend: number;
  ward_osm_id: number | null;
  ward_name: string | null;
}

interface InternalDetails {
  stores: StoreDetail[];
  sales: SalesDetail[];
  inventory: InventoryDetail[];
  customers: CustomerDetail[];
}

interface RfmSegment {
  key: string;
  label: string;
  action: string;
  color: string;
  badge: string;
  customers: number;
  total_spend: number;
  avg_ltv: number;
  avg_recency: number;
  avg_orders: number;
}

interface RfmCustomer {
  id: number;
  customer_code: string;
  original_segment: string;
  acquired_channel: string;
  last_order_at: string | null;
  total_orders: number;
  total_spend: number;
  ward_osm_id: number | null;
  ward_name: string | null;
  recency_days: number;
  r_score: number;
  f_score: number;
  m_score: number;
  rfm_code: string;
  rfm_key: string;
  rfm_label: string;
  rfm_badge: string;
  rfm_action: string;
}

interface RfmData {
  reference_date: string | null;
  total_customers: number;
  churn_risk_count: number;
  churn_risk_revenue: number;
  segments: RfmSegment[];
  customers: RfmCustomer[];
}

interface InternalUserRow {
  id: number;
  username: string;
  display_name: string;
  role: string;
  created_at: string;
}

interface InternalDataPageProps {
  apiUrl: string;
  userRole?: string;
  currentUsername?: string;
  onSelectWardOnMap: (osmId: number) => void;
  onUnauthorized?: () => void;
}

type DatasetType = 'stores' | 'sales' | 'inventory' | 'customers';
type SubTab = 'overview' | 'stores' | 'sales' | 'inventory' | 'crm' | 'import' | 'batches' | 'users';

const TYPE_LABELS: Record<DatasetType, string> = {
  stores: 'Cửa hàng / Điểm bán',
  sales: 'Doanh thu & Chi phí',
  inventory: 'Tồn kho & Đứt hàng',
  customers: 'Khách hàng CRM',
};

const SEG_COLORS = ['#1d4ed8', '#059669', '#d97706', '#64748b', '#7c3aed'];
const CH_COLORS = ['#14532d', '#0f766e', '#2563eb', '#d97706', '#7c3aed'];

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

function exportCsvFile(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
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

function segBadgeClass(seg: string): string {
  const l = seg.toLowerCase();
  if (l.includes('vip')) return 'b';
  if (l.includes('thân') || l.includes('loyal')) return 'g';
  if (l.includes('phổ thông')) return 'a';
  return 's';
}

export default function InternalDataPage({
  apiUrl,
  userRole = 'admin',
  currentUsername = '',
  onSelectWardOnMap,
  onUnauthorized,
}: InternalDataPageProps) {
  const isAdmin = userRole === 'admin';
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [summary, setSummary] = useState<InternalSummary | null>(null);
  const [details, setDetails] = useState<InternalDetails | null>(null);
  const [rfm, setRfm] = useState<RfmData | null>(null);
  const [schemas, setSchemas] = useState<Record<DatasetType, DatasetSchema> | null>(null);
  const [usersList, setUsersList] = useState<InternalUserRow[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplay, setNewDisplay] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newRole, setNewRole] = useState<'viewer' | 'admin'>('viewer');
  const [userMsg, setUserMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  // Filters
  const [wardSearch, setWardSearch] = useState('');
  const [storeSearch, setStoreSearch] = useState('');
  const [storeChannel, setStoreChannel] = useState('all');

  const [salesMonth, setSalesMonth] = useState('all');
  const [salesStore, setSalesStore] = useState('all');
  const [salesCat, setSalesCat] = useState('all');
  const [salesSearch, setSalesSearch] = useState('');

  const [invMonth, setInvMonth] = useState('all');
  const [invStore, setInvStore] = useState('all');
  const [invCat, setInvCat] = useState('all');
  const [invStatus, setInvStatus] = useState<'all' | 'stockout' | 'severe' | 'ok'>('all');

  const [crmSeg, setCrmSeg] = useState('all');
  const [crmRfm, setCrmRfm] = useState('all');
  const [crmChannel, setCrmChannel] = useState('all');
  const [crmSearch, setCrmSearch] = useState('');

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
      const headers = getInternalAuthHeaders();
      const [sRes, dRes, rfmRes, scRes] = await Promise.all([
        fetch(`${apiUrl}/api/internal/summary`, { credentials: 'include', headers }),
        fetch(`${apiUrl}/api/internal/details`, { credentials: 'include', headers }),
        fetch(`${apiUrl}/api/internal/crm/rfm`, { credentials: 'include', headers }),
        fetch(`${apiUrl}/api/internal/schemas`, { credentials: 'include', headers }),
      ]);
      if (sRes.status === 401 || dRes.status === 401 || rfmRes.status === 401 || scRes.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (sRes.ok) setSummary(await sRes.json());
      if (dRes.ok) setDetails(await dRes.json());
      if (rfmRes.ok) setRfm(await rfmRes.json());
      if (scRes.ok) setSchemas(await scRes.json());
      if (isAdmin) {
        const uRes = await fetch(`${apiUrl}/api/auth/users`, { credentials: 'include', headers });
        if (uRes.ok) {
          const uj = await uRes.json();
          setUsersList(uj.users || []);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [apiUrl, isAdmin, onUnauthorized]);

  const handleCreateUser = async () => {
    setUserMsg(null);
    const res = await fetch(`${apiUrl}/api/auth/users`, {
      method: 'POST',
      credentials: 'include',
      headers: getInternalAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        username: newUsername.trim(),
        display_name: newDisplay.trim() || newUsername.trim(),
        password: newPass,
        role: newRole,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setUserMsg({ kind: 'err', text: d.error || 'Tạo tài khoản thất bại.' });
      return;
    }
    setUserMsg({ kind: 'ok', text: `Đã tạo tài khoản '${d.user.username}' (${d.user.role}).` });
    setNewUsername('');
    setNewDisplay('');
    setNewPass('');
    await loadAll();
  };

  const handleDeleteUser = async (id: number) => {
    setUserMsg(null);
    const res = await fetch(`${apiUrl}/api/auth/users/${id}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: getInternalAuthHeaders(),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setUserMsg({ kind: 'err', text: d.error || 'Xóa tài khoản thất bại.' });
      return;
    }
    await loadAll();
  };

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
    setCsvText(await file.text());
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

  // Distinct filter options
  const storeChannels = useMemo(
    () => Array.from(new Set((details?.stores || []).map((s) => s.channel || 'Khác'))),
    [details]
  );
  const salesMonths = useMemo(
    () => Array.from(new Set((details?.sales || []).map((s) => s.month))).sort().reverse(),
    [details]
  );
  const salesStores = useMemo(
    () => Array.from(new Set((details?.sales || []).map((s) => s.store_name))).sort(),
    [details]
  );
  const salesCats = useMemo(
    () => Array.from(new Set((details?.sales || []).map((s) => s.category))).sort(),
    [details]
  );
  const invMonths = useMemo(
    () => Array.from(new Set((details?.inventory || []).map((i) => i.month))).sort().reverse(),
    [details]
  );
  const invStores = useMemo(
    () => Array.from(new Set((details?.inventory || []).map((i) => i.store_name))).sort(),
    [details]
  );
  const invCats = useMemo(
    () => Array.from(new Set((details?.inventory || []).map((i) => i.category))).sort(),
    [details]
  );
  const crmSegs = useMemo(
    () => Array.from(new Set((details?.customers || []).map((c) => c.segment))).sort(),
    [details]
  );
  const crmChannels = useMemo(
    () => Array.from(new Set((details?.customers || []).map((c) => c.acquired_channel))).sort(),
    [details]
  );

  // Filtered datasets
  const filteredWards = useMemo(() => {
    const q = wardSearch.trim().toLowerCase();
    return (summary?.ward_comparison || []).filter((w) => !q || w.name.toLowerCase().includes(q));
  }, [summary, wardSearch]);

  const filteredStores = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    return (details?.stores || []).filter((s) => {
      if (storeChannel !== 'all' && (s.channel || 'Khác') !== storeChannel) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.store_code.toLowerCase().includes(q) ||
        (s.ward_name || '').toLowerCase().includes(q) ||
        (s.address || '').toLowerCase().includes(q)
      );
    });
  }, [details, storeChannel, storeSearch]);

  const filteredSales = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    return (details?.sales || []).filter((r) => {
      if (salesMonth !== 'all' && r.month !== salesMonth) return false;
      if (salesStore !== 'all' && r.store_name !== salesStore) return false;
      if (salesCat !== 'all' && r.category !== salesCat) return false;
      if (!q) return true;
      return (
        r.store_name.toLowerCase().includes(q) ||
        (r.store_code || '').toLowerCase().includes(q) ||
        (r.ward_name || '').toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
      );
    });
  }, [details, salesMonth, salesStore, salesCat, salesSearch]);

  const salesTotals = useMemo(() => {
    const orders = filteredSales.reduce((a, r) => a + r.orders_count, 0);
    const revenue = filteredSales.reduce((a, r) => a + r.revenue, 0);
    const gp = filteredSales.reduce((a, r) => a + r.gross_profit, 0);
    const mkt = filteredSales.reduce((a, r) => a + r.marketing_cost, 0);
    const np = filteredSales.reduce((a, r) => a + r.net_profit, 0);
    return {
      orders,
      revenue,
      gp,
      mkt,
      np,
      aov: orders > 0 ? Math.round(revenue / orders) : 0,
      margin: revenue > 0 ? ((gp / revenue) * 100).toFixed(1) : '0.0',
      roas: mkt > 0 ? (revenue / mkt).toFixed(2) : '—',
    };
  }, [filteredSales]);

  const filteredInv = useMemo(() => {
    return (details?.inventory || []).filter((r) => {
      if (invMonth !== 'all' && r.month !== invMonth) return false;
      if (invStore !== 'all' && r.store_name !== invStore) return false;
      if (invCat !== 'all' && r.category !== invCat) return false;
      if (invStatus === 'stockout' && r.stockout_days <= 0) return false;
      if (invStatus === 'severe' && r.stockout_days < 3) return false;
      if (invStatus === 'ok' && r.stockout_days > 0) return false;
      return true;
    });
  }, [details, invMonth, invStore, invCat, invStatus]);

  const invTotals = useMemo(() => {
    const qty = filteredInv.reduce((a, r) => a + r.stock_qty, 0);
    const val = filteredInv.reduce((a, r) => a + r.stock_value, 0);
    const days = filteredInv.reduce((a, r) => a + r.stockout_days, 0);
    const alerts = filteredInv.filter((r) => r.stockout_days > 0).length;
    return { qty, val, days, alerts };
  }, [filteredInv]);

  const rfmByCode = useMemo(() => {
    const m = new Map<string, RfmCustomer>();
    for (const c of rfm?.customers || []) m.set(c.customer_code, c);
    return m;
  }, [rfm]);

  const filteredCrm = useMemo(() => {
    const q = crmSearch.trim().toLowerCase();
    return (details?.customers || []).filter((c) => {
      if (crmSeg !== 'all' && c.segment !== crmSeg) return false;
      if (crmChannel !== 'all' && c.acquired_channel !== crmChannel) return false;
      if (crmRfm !== 'all' && rfmByCode.get(c.customer_code)?.rfm_key !== crmRfm) return false;
      if (!q) return true;
      return c.customer_code.toLowerCase().includes(q) || (c.ward_name || '').toLowerCase().includes(q);
    });
  }, [details, crmSeg, crmRfm, crmChannel, crmSearch, rfmByCode]);

  const crmTotals = useMemo(() => {
    const count = filteredCrm.length;
    const orders = filteredCrm.reduce((a, c) => a + c.total_orders, 0);
    const spend = filteredCrm.reduce((a, c) => a + c.total_spend, 0);
    return {
      count,
      orders,
      spend,
      avgLtv: count > 0 ? Math.round(spend / count) : 0,
      avgOrders: count > 0 ? (orders / count).toFixed(1) : '0.0',
    };
  }, [filteredCrm]);

  const activeSchema = schemas?.[datasetType];
  const aovGlobal =
    summary && summary.totals.total_orders > 0
      ? Math.round(summary.totals.total_revenue / summary.totals.total_orders)
      : 0;
  const netMarginGlobal =
    summary && summary.totals.total_revenue > 0
      ? ((summary.totals.net_profit / summary.totals.total_revenue) * 100).toFixed(1)
      : '0.0';
  const mktPctGlobal =
    summary && summary.totals.total_revenue > 0
      ? ((summary.totals.total_marketing_cost / summary.totals.total_revenue) * 100).toFixed(1)
      : '0.0';
  const totalSegSpend = (summary?.by_segment || []).reduce((a, s) => a + s.spend, 0) || 1;

  return (
    <div className="page-scroll">
      <div className="page-container">
        {/* Header */}
        <div className="id-hero">
          <div>
            <div className="id-eyebrow">Internal Databases • Bảo mật theo phiên đăng nhập</div>
            <h1 className="id-title">Kho Dữ liệu Nội bộ Doanh nghiệp</h1>
            <p className="id-sub">
              Theo dõi chi tiết hệ thống cửa hàng, P&amp;L từng tháng, tồn kho, CRM ẩn danh và đối chiếu trực tiếp với sức mua 129 xã/phường trên bản đồ Ninh Bình.
            </p>
          </div>
          <button className="id-btn" onClick={loadAll} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'spin' : ''} /> Làm mới
          </button>
        </div>

        {/* Full 7-tab workspace navigation */}
        <div className="id-tabs-bar">
          <div className="id-tabs">
            <button className={`id-tab ${subTab === 'overview' ? 'active' : ''}`} onClick={() => setSubTab('overview')}>
              <TrendingUp size={13} /> Tổng quan
            </button>
            <button className={`id-tab ${subTab === 'stores' ? 'active' : ''}`} onClick={() => setSubTab('stores')}>
              <Store size={13} /> Cửa hàng ({details?.stores.length ?? summary?.totals.stores ?? 0})
            </button>
            <button className={`id-tab ${subTab === 'sales' ? 'active' : ''}`} onClick={() => setSubTab('sales')}>
              <Receipt size={13} /> Doanh thu &amp; P&amp;L ({details?.sales.length ?? summary?.totals.sales_rows ?? 0})
            </button>
            <button className={`id-tab ${subTab === 'inventory' ? 'active' : ''}`} onClick={() => setSubTab('inventory')}>
              <Package size={13} /> Tồn kho ({details?.inventory.length ?? summary?.totals.inventory_rows ?? 0})
            </button>
            <button className={`id-tab ${subTab === 'crm' ? 'active' : ''}`} onClick={() => setSubTab('crm')}>
              <Users size={13} /> CRM ({details?.customers.length ?? summary?.totals.customers ?? 0})
            </button>
            {isAdmin && (
              <>
                <button className={`id-tab ${subTab === 'import' ? 'active' : ''}`} onClick={() => setSubTab('import')}>
                  <Upload size={13} /> Import CSV
                </button>
                <button className={`id-tab ${subTab === 'batches' ? 'active' : ''}`} onClick={() => setSubTab('batches')}>
                  <History size={13} /> Lịch sử ({summary?.batches.length || 0})
                </button>
                <button className={`id-tab ${subTab === 'users' ? 'active' : ''}`} onClick={() => setSubTab('users')}>
                  <ShieldCheck size={13} /> Tài khoản ({usersList.length})
                </button>
              </>
            )}
          </div>
        </div>

        {/* Demo transparency banner */}
        {summary?.has_demo && (
          <div className="id-banner-demo">
            <AlertTriangle size={16} />
            <div>
              <b>Đang bao gồm dữ liệu nội bộ mô phỏng (DEMO):</b> số liệu được gắn cờ <span className="id-code">is_demo = true</span> để minh họa MIS — tách biệt hoàn toàn với 13 nguồn dữ liệu công khai. Bạn có thể xóa các đợt DEMO trong tab <b>Lịch sử</b> hoặc nạp file CSV thật bất cứ lúc nào.
            </div>
          </div>
        )}

        {loading && !summary && (
          <div className="id-card" style={{ padding: 48, textAlign: 'center', color: '#64748b' }}>
            Đang tải kho dữ liệu nội bộ...
          </div>
        )}

        {/* ===== TAB 1: OVERVIEW ===== */}
        {subTab === 'overview' && summary && !summary.has_data && (
          <div className="id-empty">
            <FileSpreadsheet size={40} color="#2563eb" />
            <h2>Chưa có dữ liệu nội bộ doanh nghiệp nào</h2>
            <p>
              Tải file CSV mẫu (cửa hàng, doanh thu/chi phí, tồn kho, khách hàng CRM ẩn danh) và import dữ liệu thật, hoặc nạp nhanh <b>bộ dữ liệu mô phỏng</b> để kiểm thử đối chiếu thị trường.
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
            <div className="id-kpi-row-6">
              <div className="id-kpi">
                <span className="id-kpi-lbl"><TrendingUp size={13} /> Doanh thu</span>
                <b className="tabular">{vnd(summary.totals.total_revenue)}</b>
                <small>{fmt(summary.totals.total_orders)} đơn • AOV {vnd(aovGlobal)}</small>
              </div>
              <div className="id-kpi">
                <span className="id-kpi-lbl"><Layers size={13} /> Lợi nhuận gộp</span>
                <b className="tabular" style={{ color: '#059669' }}>{vnd(summary.totals.gross_profit)}</b>
                <small>Biên gộp {summary.totals.gross_margin_pct}% • Giá vốn {vnd(summary.totals.total_cogs)}</small>
              </div>
              <div className="id-kpi">
                <span className="id-kpi-lbl"><Wallet size={13} /> Lợi nhuận ròng</span>
                <b className="tabular" style={{ color: summary.totals.net_profit >= 0 ? '#14532d' : '#be123c' }}>
                  {vnd(summary.totals.net_profit)}
                </b>
                <small>Biên ròng {netMarginGlobal}% • VH {vnd(summary.totals.total_operating_cost)}</small>
              </div>
              <div className="id-kpi">
                <span className="id-kpi-lbl"><Sparkles size={13} /> Chi phí MKT</span>
                <b className="tabular" style={{ color: '#b45309' }}>{vnd(summary.totals.total_marketing_cost)}</b>
                <small>ROAS {summary.totals.roas.toFixed(2)}× • {mktPctGlobal}% doanh thu</small>
              </div>
              <div className="id-kpi">
                <span className="id-kpi-lbl"><Package size={13} /> Tồn kho</span>
                <b className="tabular">{fmt(summary.totals.total_stock_qty)}</b>
                <small>{vnd(summary.totals.total_stock_value)} • {summary.totals.total_stockout_days} ngày đứt</small>
              </div>
              <div className="id-kpi">
                <span className="id-kpi-lbl"><Users size={13} /> Khách CRM</span>
                <b className="tabular" style={{ color: '#1d4ed8' }}>{fmt(summary.totals.customers)}</b>
                <small>LTV TB {vnd(summary.totals.avg_ltv)} / khách</small>
              </div>
            </div>

            <div className="id-grid-2">
              <div className="id-card">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Xu hướng Doanh thu, Lợi nhuận &amp; Chi phí MKT</h2>
                    <p className="bcard-desc">Đơn vị triệu đồng • 6 kỳ gần nhất.</p>
                  </div>
                  <button className="id-link-btn" onClick={() => setSubTab('sales')}>
                    Xem 216 dòng <ArrowUpRight size={12} />
                  </button>
                </div>
                <div style={{ width: '100%', height: 255 }}>
                  <ResponsiveContainer>
                    <ComposedChart
                      data={summary.monthly_trend.map((m) => ({
                        ...m,
                        rev_tr: Number((m.revenue / 1_000_000).toFixed(1)),
                        gp_tr: Number((m.gross_profit / 1_000_000).toFixed(1)),
                        np_tr: Number((m.net_profit / 1_000_000).toFixed(1)),
                        mkt_tr: Number((m.marketing_cost / 1_000_000).toFixed(1)),
                      }))}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(val: any, name: any) => [`${val} tr`, name]} />
                      <Bar dataKey="rev_tr" name="Doanh thu" fill="#2563eb" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="gp_tr" name="Lợi nhuận gộp" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Line type="monotone" dataKey="np_tr" name="Lợi nhuận ròng" stroke="#14532d" strokeWidth={2.5} dot={{ r: 3.5 }} />
                      <Line type="monotone" dataKey="mkt_tr" name="Chi phí MKT" stroke="#d97706" strokeWidth={2} strokeDasharray="4 3" dot={{ r: 3 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="id-card">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Doanh thu &amp; Lợi nhuận gộp theo Nhóm hàng</h2>
                    <p className="bcard-desc">Đơn vị triệu đồng • so sánh hiệu suất ngành hàng.</p>
                  </div>
                </div>
                <div style={{ width: '100%', height: 155 }}>
                  <ResponsiveContainer>
                    <BarChart
                      layout="vertical"
                      data={summary.by_category.map((c) => ({
                        ...c,
                        rev_tr: Number((c.revenue / 1_000_000).toFixed(1)),
                        gp_tr: Number((c.gross_profit / 1_000_000).toFixed(1)),
                      }))}
                      margin={{ left: 8, right: 16 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis type="number" tick={{ fontSize: 10 }} />
                      <YAxis type="category" dataKey="category" width={145} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any, name: any) => [`${v} triệu đ`, name]} />
                      <Bar dataKey="rev_tr" name="Doanh thu" fill="#0f766e" radius={[0, 4, 4, 0]} />
                      <Bar dataKey="gp_tr" name="Lợi nhuận gộp" fill="#34d399" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="id-cat-grid">
                  {summary.by_category.map((c) => {
                    const mg = c.revenue > 0 ? ((c.gross_profit / c.revenue) * 100).toFixed(1) : '0.0';
                    return (
                      <div key={c.category} className="id-cat-pill">
                        <b>{c.category}</b>
                        <span>{fmt(c.orders)} đơn • Biên {mg}%</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="id-grid-2">
              <div className="id-card">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Kênh thu hút khách hàng CRM</h2>
                    <p className="bcard-desc">Số lượng khách &amp; tổng chi tiêu theo nguồn tiếp cận.</p>
                  </div>
                  <button className="id-link-btn" onClick={() => setSubTab('crm')}>
                    Xem 240 KH <ArrowUpRight size={12} />
                  </button>
                </div>
                <div style={{ width: '100%', height: 195 }}>
                  <ResponsiveContainer>
                    <BarChart
                      layout="vertical"
                      data={(summary.by_channel || []).map((c) => ({
                        ...c,
                        spend_tr: Number((c.spend / 1_000_000).toFixed(1)),
                      }))}
                      margin={{ left: 8, right: 16 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis type="number" tick={{ fontSize: 10 }} />
                      <YAxis type="category" dataKey="channel" width={120} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any, name: any) => [name === 'Khách hàng' ? `${v} KH` : `${v} tr`, name]} />
                      <Bar dataKey="customers" name="Khách hàng" radius={[0, 4, 4, 0]}>
                        {(summary.by_channel || []).map((_, i) => (
                          <Cell key={i} fill={CH_COLORS[i % CH_COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="id-card">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Phân khúc giá trị khách hàng (CRM)</h2>
                    <p className="bcard-desc">Tỷ trọng chi tiêu và giá trị vòng đời trung bình (LTV).</p>
                  </div>
                </div>
                <div className="id-seg-list-rich">
                  {summary.by_segment.map((s, i) => {
                    const pct = Math.round((s.spend / totalSegSpend) * 100);
                    return (
                      <div key={s.segment} className="id-seg-card">
                        <div className="id-seg-top">
                          <span className="id-seg-name">
                            <span className="id-seg-dot" style={{ background: SEG_COLORS[i % SEG_COLORS.length] }} />
                            <b>{s.segment}</b>
                            <span className="muted">({s.customers} KH • {fmt(s.orders)} đơn)</span>
                          </span>
                          <span className="tabular"><b>{vnd(s.spend)}</b> ({pct}%)</span>
                        </div>
                        <div className="id-bar-bg">
                          <div
                            className="id-bar-fill"
                            style={{ width: `${pct}%`, background: SEG_COLORS[i % SEG_COLORS.length] }}
                          />
                        </div>
                        <div className="id-seg-sub">LTV TB: {vnd(s.avg_ltv)} / khách</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Internal vs Market Table */}
            <div className="id-card">
              <div className="bcard-head">
                <div>
                  <h2 className="bcard-title">Đối chiếu Hiệu quả Nội bộ vs Tiềm năng Thị trường</h2>
                  <p className="bcard-desc">Nhấn vào xã/phường bất kỳ để mở đúng vị trí trên bản đồ GIS.</p>
                </div>
                <div className="id-head-actions">
                  <div className="id-search">
                    <Search size={13} />
                    <input
                      placeholder="Tìm xã/phường..."
                      value={wardSearch}
                      onChange={(e) => setWardSearch(e.target.value)}
                    />
                  </div>
                  <button
                    className="id-btn"
                    onClick={() =>
                      exportCsvFile(
                        'noi_bo_vs_thi_truong_ninh_binh.csv',
                        ['Xã/Phường', 'Cửa hàng', 'Dân số', 'RWI', 'PoI', 'Doanh thu', 'DT/10k dân', 'Biên gộp %', 'ROAS', 'Ngày đứt hàng', 'Khách CRM'],
                        filteredWards.map((w) => [
                          w.name,
                          w.store_count,
                          w.population,
                          w.rwi_mean,
                          w.poi_count,
                          w.revenue,
                          w.revenue_per_10k_pop,
                          w.gross_margin_pct,
                          w.roas,
                          w.stockout_days,
                          w.customer_count,
                        ])
                      )
                    }
                  >
                    <Download size={13} /> Xuất CSV
                  </button>
                </div>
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
                    {filteredWards.map((w) => (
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
              <div className="id-card">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Xã/Phường sức mua cao chưa có điểm bán</h2>
                    <p className="bcard-desc">Cơ hội mở rộng dựa trên Meta RWI và tốc độ tăng trưởng ánh sáng đêm.</p>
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

              <div className="id-card">
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Cảnh báo đứt hàng nổi bật</h2>
                    <p className="bcard-desc">Các kỳ phát sinh ngày đứt hàng cao nhất cần rà soát bổ sung tồn.</p>
                  </div>
                  <button className="id-link-btn" onClick={() => { setInvStatus('stockout'); setSubTab('inventory'); }}>
                    Xem toàn bộ <ArrowUpRight size={12} />
                  </button>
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
                          <small>{a.month} • {a.category} • Tồn {fmt(a.stock_qty)}</small>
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

        {/* ===== TAB 2: STORES DIRECTORY & P&L ===== */}
        {subTab === 'stores' && (
          <div className="id-card">
            <div className="bcard-head">
              <div>
                <h2 className="bcard-title">Danh sách &amp; Hiệu suất từng Cửa hàng / Điểm bán</h2>
                <p className="bcard-desc">Diện tích, tiền thuê, hiệu quả doanh thu/m², tỷ lệ thuê/doanh thu và lợi nhuận ròng từng cơ sở.</p>
              </div>
              <button
                className="id-btn"
                onClick={() =>
                  exportCsvFile(
                    'danh_sach_cua_hang_noi_bo.csv',
                    ['Mã CH', 'Tên', 'Địa chỉ', 'Xã/Phường', 'Kênh', 'Diện tích m2', 'Thuê/tháng', 'Ngày mở', 'Đơn hàng', 'Doanh thu', 'LN gộp', 'LN ròng', 'Ngày đứt hàng'],
                    filteredStores.map((s) => [
                      s.store_code,
                      s.name,
                      s.address,
                      s.ward_name,
                      s.channel,
                      s.area_m2,
                      s.monthly_rent,
                      s.opened_at,
                      s.orders_count,
                      s.revenue,
                      s.gross_profit,
                      s.net_profit,
                      s.stockout_days,
                    ])
                  )
                }
              >
                <Download size={13} /> Xuất CSV
              </button>
            </div>

            <div className="id-filter-bar">
              <div className="id-search">
                <Search size={13} />
                <input
                  placeholder="Tìm mã CH, tên, địa chỉ, xã/phường..."
                  value={storeSearch}
                  onChange={(e) => setStoreSearch(e.target.value)}
                />
              </div>
              <select className="id-select" value={storeChannel} onChange={(e) => setStoreChannel(e.target.value)}>
                <option value="all">Tất cả kênh ({storeChannels.length})</option>
                {storeChannels.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <span className="id-filter-count">Hiển thị {filteredStores.length} / {details?.stores.length || 0} điểm bán</span>
            </div>

            <div className="data-table-wrap">
              <table className="id-table">
                <thead>
                  <tr>
                    <th>Mã</th>
                    <th>Điểm bán &amp; Địa chỉ</th>
                    <th>Xã / Phường</th>
                    <th>Kênh</th>
                    <th className="r">m²</th>
                    <th className="r">Thuê/tháng</th>
                    <th className="r">Đơn</th>
                    <th className="r">Doanh thu</th>
                    <th className="r">DT / m²</th>
                    <th className="r">Thuê / DT</th>
                    <th className="r">LN ròng</th>
                    <th className="r">ROAS</th>
                    <th className="r">Đứt hàng</th>
                    <th>Ngày mở</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStores.map((s) => {
                    const revPerM2 = s.area_m2 && s.area_m2 > 0 ? s.revenue / s.area_m2 : 0;
                    const rentTotal = (s.monthly_rent || 0) * Math.max(1, s.months_count || 1);
                    const rentPct = s.revenue > 0 ? ((rentTotal / s.revenue) * 100).toFixed(1) : '—';
                    const roas = s.marketing_cost > 0 ? (s.revenue / s.marketing_cost).toFixed(2) : '—';
                    return (
                      <tr
                        key={s.id}
                        className={s.ward_osm_id ? 'clickable' : ''}
                        onClick={() => s.ward_osm_id && onSelectWardOnMap(Number(s.ward_osm_id))}
                      >
                        <td><span className="id-code">{s.store_code}</span></td>
                        <td>
                          <b>{s.name}</b>
                          <div className="id-cell-sub">{s.address || '—'}</div>
                        </td>
                        <td>{s.ward_name || '—'} {s.ward_osm_id ? <ArrowUpRight size={11} color="#64748b" /> : null}</td>
                        <td><span className="id-badge s">{s.channel || '—'}</span></td>
                        <td className="r">{s.area_m2 ?? '—'}</td>
                        <td className="r">{vnd(s.monthly_rent)}</td>
                        <td className="r">{fmt(s.orders_count)}</td>
                        <td className="r"><b>{vnd(s.revenue)}</b></td>
                        <td className="r">{revPerM2 > 0 ? vnd(revPerM2) : '—'}</td>
                        <td className="r">{rentPct !== '—' ? `${rentPct}%` : '—'}</td>
                        <td className="r" style={{ color: s.net_profit >= 0 ? '#059669' : '#be123c', fontWeight: 700 }}>
                          {vnd(s.net_profit)}
                        </td>
                        <td className="r">{roas !== '—' ? `${roas}×` : '—'}</td>
                        <td className="r" style={{ color: s.stockout_days > 0 ? '#be123c' : '#64748b', fontWeight: s.stockout_days > 0 ? 700 : 400 }}>
                          {s.stockout_days > 0 ? `${s.stockout_days} ng` : '0'}
                        </td>
                        <td style={{ fontSize: 11.5, color: '#64748b' }}>{s.opened_at || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ===== TAB 3: SALES & P&L LEDGER ===== */}
        {subTab === 'sales' && (
          <div className="id-card">
            <div className="bcard-head">
              <div>
                <h2 className="bcard-title">Sổ chi tiết Doanh thu, Chi phí &amp; P&amp;L theo kỳ</h2>
                <p className="bcard-desc">Lọc linh hoạt theo tháng, cửa hàng, nhóm sản phẩm — số liệu tổng phía dưới tự cập nhật theo bộ lọc.</p>
              </div>
              <button
                className="id-btn"
                onClick={() =>
                  exportCsvFile(
                    'chi_tiet_doanh_thu_pnl.csv',
                    ['Tháng', 'Mã CH', 'Cửa hàng', 'Xã/Phường', 'Nhóm SP', 'Số đơn', 'Doanh thu', 'Giá vốn', 'Chi phí MKT', 'Chi phí VH', 'LN gộp', 'LN ròng'],
                    filteredSales.map((r) => [
                      r.month,
                      r.store_code,
                      r.store_name,
                      r.ward_name,
                      r.category,
                      r.orders_count,
                      r.revenue,
                      r.cogs,
                      r.marketing_cost,
                      r.operating_cost,
                      r.gross_profit,
                      r.net_profit,
                    ])
                  )
                }
              >
                <Download size={13} /> Xuất CSV
              </button>
            </div>

            <div className="id-filter-bar">
              <div className="id-search">
                <Search size={13} />
                <input
                  placeholder="Tìm cửa hàng, xã, nhóm hàng..."
                  value={salesSearch}
                  onChange={(e) => setSalesSearch(e.target.value)}
                />
              </div>
              <select className="id-select" value={salesMonth} onChange={(e) => setSalesMonth(e.target.value)}>
                <option value="all">Tất cả tháng</option>
                {salesMonths.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <select className="id-select" value={salesStore} onChange={(e) => setSalesStore(e.target.value)}>
                <option value="all">Tất cả cửa hàng</option>
                {salesStores.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select className="id-select" value={salesCat} onChange={(e) => setSalesCat(e.target.value)}>
                <option value="all">Tất cả nhóm SP</option>
                {salesCats.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div className="id-strip-stats">
              <div><span>Số dòng</span><b>{fmt(filteredSales.length)}</b></div>
              <div><span>Tổng đơn</span><b>{fmt(salesTotals.orders)}</b></div>
              <div><span>AOV TB</span><b>{vnd(salesTotals.aov)}</b></div>
              <div><span>Doanh thu</span><b style={{ color: '#1d4ed8' }}>{vnd(salesTotals.revenue)}</b></div>
              <div><span>LN gộp ({salesTotals.margin}%)</span><b style={{ color: '#059669' }}>{vnd(salesTotals.gp)}</b></div>
              <div><span>ROAS</span><b style={{ color: '#b45309' }}>{salesTotals.roas !== '—' ? `${salesTotals.roas}×` : '—'}</b></div>
              <div><span>LN ròng</span><b style={{ color: salesTotals.np >= 0 ? '#14532d' : '#be123c' }}>{vnd(salesTotals.np)}</b></div>
            </div>

            <div className="data-table-wrap">
              <table className="id-table">
                <thead>
                  <tr>
                    <th>Tháng</th>
                    <th>Cửa hàng</th>
                    <th>Xã / Phường</th>
                    <th>Nhóm SP</th>
                    <th className="r">Đơn</th>
                    <th className="r">AOV</th>
                    <th className="r">Doanh thu</th>
                    <th className="r">Giá vốn</th>
                    <th className="r">Chi phí MKT</th>
                    <th className="r">Vận hành</th>
                    <th className="r">LN gộp</th>
                    <th className="r">LN ròng</th>
                    <th className="r">Biên gộp</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSales.map((r) => {
                    const aov = r.orders_count > 0 ? Math.round(r.revenue / r.orders_count) : 0;
                    const mg = r.revenue > 0 ? ((r.gross_profit / r.revenue) * 100).toFixed(1) : '0.0';
                    return (
                      <tr key={r.id}>
                        <td><span className="id-code">{r.month}</span></td>
                        <td><b>{r.store_name}</b></td>
                        <td>{r.ward_name || '—'}</td>
                        <td>{r.category}</td>
                        <td className="r">{fmt(r.orders_count)}</td>
                        <td className="r">{vnd(aov)}</td>
                        <td className="r"><b>{vnd(r.revenue)}</b></td>
                        <td className="r">{vnd(r.cogs)}</td>
                        <td className="r">{vnd(r.marketing_cost)}</td>
                        <td className="r">{vnd(r.operating_cost)}</td>
                        <td className="r" style={{ color: '#059669' }}>{vnd(r.gross_profit)}</td>
                        <td className="r" style={{ color: r.net_profit >= 0 ? '#14532d' : '#be123c', fontWeight: 700 }}>
                          {vnd(r.net_profit)}
                        </td>
                        <td className="r">{mg}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ===== TAB 4: FULL INVENTORY ===== */}
        {subTab === 'inventory' && (
          <div className="id-card">
            <div className="bcard-head">
              <div>
                <h2 className="bcard-title">Quản trị Tồn kho &amp; Cảnh báo đứt hàng</h2>
                <p className="bcard-desc">Toàn bộ bản ghi tồn kho theo tháng, cửa hàng và nhóm sản phẩm (không chỉ riêng dòng cảnh báo).</p>
              </div>
              <button
                className="id-btn"
                onClick={() =>
                  exportCsvFile(
                    'ton_kho_noi_bo.csv',
                    ['Tháng', 'Mã CH', 'Cửa hàng', 'Xã/Phường', 'Nhóm SP', 'Số lượng tồn', 'Giá trị tồn', 'Số ngày đứt hàng'],
                    filteredInv.map((r) => [
                      r.month,
                      r.store_code,
                      r.store_name,
                      r.ward_name,
                      r.category,
                      r.stock_qty,
                      r.stock_value,
                      r.stockout_days,
                    ])
                  )
                }
              >
                <Download size={13} /> Xuất CSV
              </button>
            </div>

            <div className="id-filter-bar">
              <select className="id-select" value={invMonth} onChange={(e) => setInvMonth(e.target.value)}>
                <option value="all">Tất cả tháng</option>
                {invMonths.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <select className="id-select" value={invStore} onChange={(e) => setInvStore(e.target.value)}>
                <option value="all">Tất cả cửa hàng</option>
                {invStores.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select className="id-select" value={invCat} onChange={(e) => setInvCat(e.target.value)}>
                <option value="all">Tất cả nhóm SP</option>
                {invCats.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select className="id-select" value={invStatus} onChange={(e) => setInvStatus(e.target.value as any)}>
                <option value="all">Mọi trạng thái</option>
                <option value="stockout">Có đứt hàng (&gt; 0 ngày)</option>
                <option value="severe">Đứt hàng nặng (≥ 3 ngày)</option>
                <option value="ok">An toàn (0 ngày đứt)</option>
              </select>
            </div>

            <div className="id-strip-stats">
              <div><span>Số dòng</span><b>{fmt(filteredInv.length)}</b></div>
              <div><span>Tổng SL tồn</span><b>{fmt(invTotals.qty)}</b></div>
              <div><span>Tổng giá trị tồn</span><b style={{ color: '#1d4ed8' }}>{vnd(invTotals.val)}</b></div>
              <div><span>Tổng ngày đứt</span><b style={{ color: invTotals.days > 0 ? '#be123c' : '#059669' }}>{fmt(invTotals.days)} ngày</b></div>
              <div><span>Dòng cảnh báo</span><b style={{ color: invTotals.alerts > 0 ? '#b45309' : '#059669' }}>{fmt(invTotals.alerts)} dòng</b></div>
            </div>

            <div className="data-table-wrap">
              <table className="id-table">
                <thead>
                  <tr>
                    <th>Tháng</th>
                    <th>Cửa hàng</th>
                    <th>Xã / Phường</th>
                    <th>Nhóm SP</th>
                    <th className="r">Số lượng tồn</th>
                    <th className="r">Giá trị tồn</th>
                    <th className="r">Ngày đứt hàng</th>
                    <th>Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInv.map((r) => (
                    <tr key={r.id}>
                      <td><span className="id-code">{r.month}</span></td>
                      <td><b>{r.store_name}</b></td>
                      <td>{r.ward_name || '—'}</td>
                      <td>{r.category}</td>
                      <td className="r">{fmt(r.stock_qty)}</td>
                      <td className="r"><b>{vnd(r.stock_value)}</b></td>
                      <td className="r" style={{ color: r.stockout_days > 0 ? '#be123c' : '#64748b', fontWeight: r.stockout_days > 0 ? 700 : 400 }}>
                        {r.stockout_days}
                      </td>
                      <td>
                        {r.stockout_days >= 3 ? (
                          <span className="id-badge r">Đứt hàng nặng</span>
                        ) : r.stockout_days > 0 ? (
                          <span className="id-badge a">Cần bổ sung</span>
                        ) : (
                          <span className="id-badge g">An toàn</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ===== TAB 5: FULL CRM DIRECTORY + RFM CHURN ===== */}
        {subTab === 'crm' && (
          <>
            {rfm && rfm.total_customers > 0 && (
              <div className="id-card" style={{ marginBottom: 14 }}>
                <div className="bcard-head">
                  <div>
                    <h2 className="bcard-title">Phân tích RFM &amp; Cảnh báo khách sắp rời bỏ (Churn Risk)</h2>
                    <p className="bcard-desc">
                      Chấm điểm R (độ mới) – F (tần suất) – M (chi tiêu) thang 1–5 theo mốc dữ liệu <b>{rfm.reference_date}</b>. Nhấn vào thẻ nhóm để lọc danh sách phía dưới.
                    </p>
                  </div>
                  <div className="id-badge r" style={{ padding: '6px 12px', fontSize: 12 }}>
                    <AlertTriangle size={13} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
                    {rfm.churn_risk_count} KH nguy cơ rời bỏ ({vnd(rfm.churn_risk_revenue)})
                  </div>
                </div>
                <div className="id-grid-2" style={{ alignItems: 'center', marginBottom: 8 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))', gap: 8 }}>
                    {rfm.segments.map((seg) => (
                      <button
                        key={seg.key}
                        type="button"
                        onClick={() => setCrmRfm((prev) => (prev === seg.key ? 'all' : seg.key))}
                        style={{
                          textAlign: 'left',
                          border: crmRfm === seg.key ? `2px solid ${seg.color}` : '1px solid #e2e8f0',
                          background: crmRfm === seg.key ? '#f0fdf4' : '#ffffff',
                          borderRadius: 10,
                          padding: '10px 11px',
                          cursor: 'pointer',
                          borderTop: `3px solid ${seg.color}`,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                          <b style={{ fontSize: 12, color: '#0f172a' }}>{seg.label}</b>
                          <span className={`id-badge ${seg.badge}`}>{seg.customers} KH</span>
                        </div>
                        <div style={{ fontSize: 12.5, fontWeight: 800, color: seg.color }}>{vnd(seg.total_spend)}</div>
                        <div style={{ fontSize: 10.5, color: '#64748b', marginTop: 2 }}>
                          TB {seg.avg_recency} ngày • {seg.avg_orders} đơn • LTV {vnd(seg.avg_ltv)}
                        </div>
                        <div style={{ fontSize: 10.5, color: '#334155', marginTop: 4, lineHeight: 1.35 }}>
                          {seg.action}
                        </div>
                      </button>
                    ))}
                  </div>
                  <div style={{ width: '100%', height: 220 }}>
                    <ResponsiveContainer>
                      <BarChart
                        layout="vertical"
                        data={rfm.segments.map((s) => ({
                          name: s.label,
                          spend_tr: Number((s.total_spend / 1_000_000).toFixed(1)),
                          color: s.color,
                        }))}
                        margin={{ left: 8, right: 16 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis type="number" tick={{ fontSize: 10 }} />
                        <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => [`${v} triệu đ`, 'Tổng chi tiêu']} />
                        <Bar dataKey="spend_tr" radius={[0, 5, 5, 0]}>
                          {rfm.segments.map((s, idx) => (
                            <Cell key={idx} fill={s.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}

          <div className="id-card">
            <div className="bcard-head">
              <div>
                <h2 className="bcard-title">Danh sách Khách hàng CRM ẩn danh</h2>
                <p className="bcard-desc">Chỉ lưu mã khách ẩn danh kèm phân khúc, điểm RFM, độ mới mua hàng và gợi ý hành động chăm sóc.</p>
              </div>
              <button
                className="id-btn"
                onClick={() =>
                  exportCsvFile(
                    'crm_rfm_khach_hang_an_danh.csv',
                    ['Mã KH', 'Xã/Phường', 'Phân khúc', 'Nhóm RFM', 'Điểm RFM', 'Ngày chưa mua', 'Kênh thu hút', 'Đơn gần nhất', 'Tổng đơn', 'Tổng chi tiêu', 'Gợi ý hành động'],
                    filteredCrm.map((c) => {
                      const rc = rfmByCode.get(c.customer_code);
                      return [
                        c.customer_code,
                        c.ward_name,
                        c.segment,
                        rc?.rfm_label || '',
                        rc?.rfm_code || '',
                        rc?.recency_days ?? '',
                        c.acquired_channel,
                        c.last_order_at,
                        c.total_orders,
                        c.total_spend,
                        rc?.rfm_action || '',
                      ];
                    })
                  )
                }
              >
                <Download size={13} /> Xuất CSV
              </button>
            </div>

            <div className="id-filter-bar">
              <div className="id-search">
                <Search size={13} />
                <input
                  placeholder="Tìm mã khách, xã/phường..."
                  value={crmSearch}
                  onChange={(e) => setCrmSearch(e.target.value)}
                />
              </div>
              <select className="id-select" value={crmRfm} onChange={(e) => setCrmRfm(e.target.value)}>
                <option value="all">Tất cả nhóm RFM</option>
                {(rfm?.segments || []).map((s) => <option key={s.key} value={s.key}>{s.label} ({s.customers})</option>)}
              </select>
              <select className="id-select" value={crmSeg} onChange={(e) => setCrmSeg(e.target.value)}>
                <option value="all">Tất cả phân khúc</option>
                {crmSegs.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select className="id-select" value={crmChannel} onChange={(e) => setCrmChannel(e.target.value)}>
                <option value="all">Tất cả kênh thu hút</option>
                {crmChannels.map((ch) => <option key={ch} value={ch}>{ch}</option>)}
              </select>
            </div>

            <div className="id-strip-stats">
              <div><span>Số khách</span><b>{fmt(crmTotals.count)}</b></div>
              <div><span>Tổng đơn</span><b>{fmt(crmTotals.orders)}</b></div>
              <div><span>Đơn TB / KH</span><b>{crmTotals.avgOrders}</b></div>
              <div><span>Tổng chi tiêu</span><b style={{ color: '#1d4ed8' }}>{vnd(crmTotals.spend)}</b></div>
              <div><span>LTV trung bình</span><b style={{ color: '#059669' }}>{vnd(crmTotals.avgLtv)}</b></div>
            </div>

            <div className="data-table-wrap">
              <table className="id-table">
                <thead>
                  <tr>
                    <th>Mã khách</th>
                    <th>Xã / Phường</th>
                    <th>Nhóm RFM</th>
                    <th className="r">RFM</th>
                    <th className="r">Recency</th>
                    <th>Phân khúc</th>
                    <th>Kênh</th>
                    <th>Đơn gần nhất</th>
                    <th className="r">Đơn</th>
                    <th className="r">Chi tiêu</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCrm.map((c) => {
                    const rc = rfmByCode.get(c.customer_code);
                    return (
                      <tr
                        key={c.id}
                        className={c.ward_osm_id ? 'clickable' : ''}
                        onClick={() => c.ward_osm_id && onSelectWardOnMap(Number(c.ward_osm_id))}
                      >
                        <td><span className="id-code">{c.customer_code}</span></td>
                        <td>{c.ward_name || '—'} {c.ward_osm_id ? <ArrowUpRight size={11} color="#64748b" /> : null}</td>
                        <td>{rc ? <span className={`id-badge ${rc.rfm_badge}`} title={rc.rfm_action}>{rc.rfm_label}</span> : '—'}</td>
                        <td className="r"><span className="id-code">{rc?.rfm_code || '—'}</span></td>
                        <td className="r" style={{ color: rc && rc.recency_days > 60 ? '#be123c' : '#475569' }}>
                          {rc ? `${rc.recency_days} ng` : '—'}
                        </td>
                        <td><span className={`id-badge ${segBadgeClass(c.segment)}`}>{c.segment}</span></td>
                        <td>{c.acquired_channel}</td>
                        <td style={{ fontSize: 11.5, color: '#64748b' }}>{c.last_order_at || '—'}</td>
                        <td className="r">{fmt(c.total_orders)}</td>
                        <td className="r"><b>{vnd(c.total_spend)}</b></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          </>
        )}

        {/* ===== TAB 6: IMPORT CSV ===== */}
        {subTab === 'import' && isAdmin && (
          <div className="id-card">
            <div className="id-import-grid">
              <div>
                <h2 className="bcard-title" style={{ marginBottom: 6 }}>1. Chọn loại dữ liệu &amp; tải file CSV mẫu</h2>
                <p className="bcard-desc" style={{ marginBottom: 12 }}>
                  Hệ thống tự khớp xã/phường theo tên tiếng Việt (hoặc tọa độ với cửa hàng) và lưu nguyên tử theo giao dịch dữ liệu.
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
                  {importing ? 'Đang import...' : 'Thực hiện Import vào kho dữ liệu'}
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

        {/* ===== TAB 7: BATCHES ===== */}
        {subTab === 'batches' && isAdmin && summary && (
          <div className="id-card">
            <div className="bcard-head">
              <div>
                <h2 className="bcard-title">Lịch sử đợt nạp &amp; Rollback</h2>
                <p className="bcard-desc">Xóa một đợt nạp sẽ tự động gỡ toàn bộ dòng dữ liệu thuộc đợt đó.</p>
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
                      <th>Loại dữ liệu</th>
                      <th>Tên file</th>
                      <th>Nguồn</th>
                      <th className="r">Số dòng</th>
                      <th className="r">Khớp xã</th>
                      <th className="r">Bỏ qua</th>
                      <th>Ghi chú</th>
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
                        <td><span className={`id-badge ${b.is_demo ? 'a' : 'g'}`}>{b.is_demo ? 'DEMO' : 'Dữ liệu nạp'}</span></td>
                        <td className="r">{fmt(b.row_count)}</td>
                        <td className="r">{fmt(b.matched_ward_count)}</td>
                        <td className="r">{b.skipped_count}</td>
                        <td style={{ fontSize: 11.5, color: '#64748b' }}>{b.notes || '—'}</td>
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

        {/* ===== TAB 8: TEAM ACCOUNTS (RBAC ADMIN ONLY) ===== */}
        {subTab === 'users' && isAdmin && (
          <div className="id-card">
            <div className="id-import-grid">
              <div>
                <h2 className="bcard-title" style={{ marginBottom: 6 }}>Tạo tài khoản nhóm Marketing</h2>
                <p className="bcard-desc" style={{ marginBottom: 14 }}>
                  Phân quyền <b>Chỉ xem (Viewer)</b> cho nhân sự Marketing/Sale khai thác báo cáo &amp; xuất CSV mà không thể ghi đè hay xóa dữ liệu nội bộ.
                </p>
                <div className="id-form-row">
                  <input
                    className="id-input"
                    placeholder="Tên đăng nhập (vd: mkt_viewer)"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                  />
                  <input
                    className="id-input"
                    placeholder="Tên hiển thị (vd: Nhân viên Marketing)"
                    value={newDisplay}
                    onChange={(e) => setNewDisplay(e.target.value)}
                  />
                  <input
                    className="id-input"
                    type="password"
                    placeholder="Mật khẩu (tối thiểu 6 ký tự)"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                  />
                  <select className="id-select" value={newRole} onChange={(e) => setNewRole(e.target.value as 'viewer' | 'admin')}>
                    <option value="viewer">Chỉ xem (Viewer — Marketing / Sale)</option>
                    <option value="admin">Quản trị (Admin — Toàn quyền import/xóa)</option>
                  </select>
                </div>
                <button className="id-btn primary" onClick={handleCreateUser} disabled={!newUsername.trim() || newPass.length < 6}>
                  <UserPlus size={14} /> Tạo tài khoản
                </button>
                {userMsg && (
                  <div className={`id-result ${userMsg.kind}`}>{userMsg.text}</div>
                )}
              </div>

              <div>
                <h2 className="bcard-title" style={{ marginBottom: 10 }}>Danh sách tài khoản hiện có</h2>
                <div className="data-table-wrap">
                  <table className="id-table">
                    <thead>
                      <tr>
                        <th>Username</th>
                        <th>Tên hiển thị</th>
                        <th>Quyền</th>
                        <th>Ngày tạo</th>
                        <th className="r">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {usersList.map((u) => (
                        <tr key={u.id}>
                          <td><span className="id-code">{u.username}</span></td>
                          <td><b>{u.display_name}</b></td>
                          <td>
                            <span className={`id-badge ${u.role === 'admin' ? 'g' : 'b'}`}>
                              {u.role === 'admin' ? 'Admin' : 'Viewer'}
                            </span>
                          </td>
                          <td style={{ fontSize: 11.5, color: '#64748b' }}>
                            {new Date(u.created_at).toLocaleDateString('vi-VN')}
                          </td>
                          <td className="r">
                            {u.username !== currentUsername ? (
                              <button className="id-del-btn" onClick={() => handleDeleteUser(u.id)}>
                                <Trash2 size={13} /> Xóa
                              </button>
                            ) : (
                              <span style={{ fontSize: 11, color: '#64748b' }}>Đang dùng</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
