import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getInternalAuthHeaders } from '../internalAuth';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileText,
  FlaskConical,
  MapPin,
  Megaphone,
  Plus,
  Printer,
  Save,
  Scale,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

interface MpiWeights {
  pop: number;
  rwi: number;
  gap: number;
  road: number;
}

interface SamplingPlan {
  confidence: 90 | 95 | 99;
  margin_error: number;
  proportion: number;
  method: string;
  contact_method: string;
}

interface ResearchProject {
  id: number;
  title: string;
  problem_statement: string;
  research_type: 'exploratory' | 'descriptive' | 'causal';
  business_goal: 'new_store' | 'pricing' | 'competitor' | 'expansion' | 'campaign';
  target_poi_category: string;
  target_keyword: string;
  demographic_focus: 'all' | 'women_15_49' | 'youth_15_24' | 'elderly_60p' | 'children_0_5';
  unit_filter: 'all' | 'Phường' | 'Xã';
  target_segment: string;
  mpi_weights: MpiWeights;
  hypotheses: string[];
  sampling_plan: SamplingPlan;
  survey_questions: string[];
  report_markdown: string | null;
  report_model: string | null;
  report_snapshot: {
    generated_at?: string;
    med_rwi?: number;
    med_poi_per_10k?: number;
    white_space_count?: number;
    survey_total?: number;
    survey_nps?: number | null;
  } | null;
  status: string;
  survey_count?: number;
  updated_at: string;
}

interface DataQualityPayload {
  metrics: Record<string, number>;
  sources: Array<{
    name: string;
    period: string;
    role: string;
    relevant: string;
    accurate: string;
    current: string;
    impartial: string;
    status: 'ok' | 'warn';
  }>;
  alerts: Array<{ level: 'warning' | 'info'; title: string; detail: string }>;
}

interface RankingPayload {
  demographic_focus: string;
  demographic_label: string;
  target_keyword: string;
  matched_poi_total: number;
  sample_competitors: Array<{
    id: number;
    name: string;
    category: string;
    subcategory: string | null;
    address: string | null;
    phone: string | null;
    ward_name: string | null;
    ward_osm_id: number | null;
  }>;
  med_rwi: number;
  med_poi_per_10k: number;
  total_wards_considered: number;
  total_pop_considered: number;
  total_demand_considered: number;
  white_space_count: number;
  top_wards: Array<{
    osm_id: number;
    name: string;
    unit_type: string;
    population: number;
    demand_pop: number;
    cat_pois: number;
    rwi: number;
    poi_per_10k: number;
    mpi: number;
    is_white_space: boolean;
  }>;
}

interface SurveySummary {
  total: number;
  demo_count: number;
  matched_ward: number;
  avg_satisfaction: number | null;
  avg_wtp: number | null;
  nps: {
    score: number | null;
    promoters: number;
    passives: number;
    detractors: number;
    total: number;
  };
  by_channel: Array<{ label: string; count: number }>;
  by_barrier: Array<{ label: string; count: number }>;
  wtp_distribution: Array<{ bucket: string; count: number }>;
  by_ward: Array<{
    osm_id: number;
    name: string;
    rwi_mean: number | null;
    responses: number;
    avg_satisfaction: number | null;
    avg_wtp: number | null;
    avg_nps: number | null;
  }>;
}

interface ResearchPageProps {
  apiUrl: string;
  poiCategories: string[];
  onSelectWardOnMap: (osmId: number) => void;
  onApplyToMap: (opts: { poiCategory: string }) => void;
  onSendToMarketing?: (tab: 'compare' | 'campaign', osmIds: number[]) => void;
}

const PROJECT_TEMPLATES: Array<{ label: string; title: string }> = [
  { label: 'Trà sữa / F&B', title: 'Nghiên cứu mở quán trà sữa Ninh Bình 2026' },
  { label: 'Nhà thuốc', title: 'Nghiên cứu mở nhà thuốc Ninh Bình 2026' },
  { label: 'Tiệm Nail / Spa', title: 'Nghiên cứu mở tiệm nail & spa Ninh Bình 2026' },
  { label: 'Siêu thị mini', title: 'Nghiên cứu mở siêu thị mini Ninh Bình 2026' },
  { label: 'Kho giao hàng', title: 'Nghiên cứu mở kho giao hàng logistics Ninh Bình 2026' },
  { label: 'Homestay / Du lịch', title: 'Nghiên cứu mở homestay du lịch Ninh Bình 2026' },
];

const GOAL_META: Record<ResearchProject['business_goal'], { label: string; weights: MpiWeights }> = {
  new_store: { label: 'Mở cửa hàng / Điểm bán mới', weights: { pop: 35, rwi: 35, gap: 20, road: 10 } },
  pricing: { label: 'Định giá phân tầng theo RWI', weights: { pop: 20, rwi: 50, gap: 15, road: 15 } },
  competitor: { label: 'Phân tích đối thủ & bão hòa', weights: { pop: 25, rwi: 25, gap: 35, road: 15 } },
  expansion: { label: 'Mở rộng vùng White Space', weights: { pop: 30, rwi: 30, gap: 25, road: 15 } },
  campaign: { label: 'Chiến dịch Marketing / O2O', weights: { pop: 40, rwi: 30, gap: 10, road: 20 } },
};

const TYPE_META: Record<ResearchProject['research_type'], { label: string; desc: string }> = {
  exploratory: { label: 'Khám phá (Exploratory)', desc: 'Thu thập thông tin sơ bộ để làm rõ vấn đề & đặt giả thuyết.' },
  descriptive: { label: 'Mô tả (Descriptive)', desc: 'Đo lường quy mô thị trường, nhân khẩu & sức mua (thế mạnh của hệ thống).' },
  causal: { label: 'Nhân quả (Causal)', desc: 'Kiểm chứng giả thuyết nguyên nhân – kết quả (A/B test giá / khuyến mãi).' },
};

const Z_SCORE: Record<90 | 95 | 99, number> = { 90: 1.645, 95: 1.96, 99: 2.576 };

function fmt(n: number | null | undefined) {
  return Number(n ?? 0).toLocaleString('vi-VN');
}

function pct(a: number, b: number) {
  if (!b) return '0%';
  return `${((a / b) * 100).toFixed(1).replace('.', ',')}%`;
}

function calcSampleSize(pop: number, confidence: 90 | 95 | 99, marginErrPct: number, p: number) {
  const z = Z_SCORE[confidence] || 1.96;
  const e = Math.max(0.01, marginErrPct / 100);
  const n0 = (z * z * p * (1 - p)) / (e * e);
  if (!pop || pop <= 0) return Math.ceil(n0);
  return Math.ceil(n0 / (1 + (n0 - 1) / pop));
}

function renderInlineMd(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={i} className="chat-code">{part.slice(1, -1)}</code>;
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function ReportMarkdown({ content }: { content: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13.5, lineHeight: 1.6, color: '#1e293b' }}>
      {content.split(/\r?\n/).map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} style={{ height: 4 }} />;
        if (line.startsWith('# ')) {
          return <h2 key={i} style={{ fontSize: 20, fontWeight: 800, color: '#0f172a', margin: '4px 0 6px' }}>{line.slice(2)}</h2>;
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={i} style={{ fontSize: 15, fontWeight: 800, color: '#14532d', margin: '12px 0 4px', borderBottom: '1px solid #e2e8f0', paddingBottom: 4 }}>
              {line.slice(3)}
            </h3>
          );
        }
        if (line.startsWith('### ')) {
          return <h4 key={i} style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a', margin: '8px 0 2px' }}>{line.slice(4)}</h4>;
        }
        if (line.startsWith('> ')) {
          return (
            <div key={i} style={{ background: '#f8fafc', borderLeft: '3px solid #2563eb', padding: '5px 10px', fontSize: 12.5, color: '#334155', borderRadius: 4 }}>
              {renderInlineMd(line.slice(2))}
            </div>
          );
        }
        if (/^[-•*]\s+/.test(line)) {
          return (
            <div key={i} style={{ display: 'flex', gap: 8, paddingLeft: 6 }}>
              <span style={{ color: '#2563eb', fontWeight: 800 }}>•</span>
              <span>{renderInlineMd(line.replace(/^[-•*]\s+/, ''))}</span>
            </div>
          );
        }
        if (/^\d+\.\s+/.test(line)) {
          const m = line.match(/^(\d+\.)\s+(.*)$/);
          return (
            <div key={i} style={{ display: 'flex', gap: 8, paddingLeft: 6 }}>
              <span style={{ color: '#0f766e', fontWeight: 700, minWidth: 18 }}>{m?.[1]}</span>
              <span>{renderInlineMd(m?.[2] || '')}</span>
            </div>
          );
        }
        return <p key={i} style={{ margin: 0 }}>{renderInlineMd(line)}</p>;
      })}
    </div>
  );
}

const CARD_STYLE: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: 12,
  padding: 18,
  boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
};

const LABEL_STYLE: React.CSSProperties = {
  display: 'block',
  fontSize: 12,
  fontWeight: 700,
  color: '#334155',
  marginBottom: 5,
};

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  padding: '8px 11px',
  borderRadius: 8,
  border: '1px solid #cbd5e1',
  fontSize: 13,
  fontFamily: 'inherit',
  color: '#0f172a',
  background: '#fff',
};

export default function ResearchPage({
  apiUrl,
  poiCategories,
  onSelectWardOnMap,
  onApplyToMap,
  onSendToMarketing,
}: ResearchPageProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [draft, setDraft] = useState<ResearchProject | null>(null);
  const [dirty, setDirty] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);
  const [newHypothesis, setNewHypothesis] = useState('');
  const [newQuestion, setNewQuestion] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [creating, setCreating] = useState(false);

  const [quality, setQuality] = useState<DataQualityPayload | null>(null);
  const [ranking, setRanking] = useState<RankingPayload | null>(null);
  const [survey, setSurvey] = useState<SurveySummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const loadedIdRef = useRef<number | null>(null);

  const fmtTime = (iso?: string | null) => {
    const dt = iso ? new Date(iso) : new Date();
    if (Number.isNaN(dt.getTime())) return null;
    return dt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  };

  const updateDraft = (next: ResearchProject) => {
    setDraft(next);
    setDirty(true);
  };

  const flash = (kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    setTimeout(() => setNotice(null), 4500);
  };

  const loadProjects = useCallback(async () => {
    const r = await fetch(`${apiUrl}/api/research/projects`);
    const d = await r.json();
    const list: ResearchProject[] = d.projects || [];
    setProjects(list);
    if (list.length > 0 && activeId === null) {
      loadedIdRef.current = list[0].id;
      setActiveId(list[0].id);
      setDraft(list[0]);
      setDirty(false);
      setLastSavedAt(fmtTime(list[0].updated_at));
    }
  }, [apiUrl, activeId]);

  const loadQuality = useCallback(async () => {
    const r = await fetch(`${apiUrl}/api/research/data-quality`, {
      credentials: 'include',
      headers: getInternalAuthHeaders(),
    });
    setQuality(await r.json());
  }, [apiUrl]);

  const loadProjectDetails = useCallback(
    async (id: number) => {
      const [rk, sv] = await Promise.all([
        fetch(`${apiUrl}/api/research/projects/${id}/ranking`).then((r) => r.json()),
        fetch(`${apiUrl}/api/research/projects/${id}/survey/summary`).then((r) => r.json()),
      ]);
      if (rk.top_wards) setRanking(rk);
      if (sv.total !== undefined) setSurvey(sv);
    },
    [apiUrl]
  );

  useEffect(() => {
    loadProjects().catch(() => {});
    loadQuality().catch(() => {});
  }, [loadProjects, loadQuality]);

  useEffect(() => {
    if (activeId) {
      if (loadedIdRef.current !== activeId) {
        const found = projects.find((p) => p.id === activeId);
        if (found) {
          loadedIdRef.current = activeId;
          setDraft(found);
          setDirty(false);
          setLastSavedAt(fmtTime(found.updated_at));
        }
      }
      loadProjectDetails(activeId).catch(() => {});
    }
  }, [activeId, projects, loadProjectDetails]);

  const createProject = async (presetTitle?: string) => {
    const title = (presetTitle ?? newTitle).trim();
    if (!title) return flash('err', 'Hãy nhập tên dự án nghiên cứu.');
    setBusy('create');
    try {
      const r = await fetch(`${apiUrl}/api/research/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Tạo dự án thất bại');
      setNewTitle('');
      setCreating(false);
      setProjects((prev) => [d.project, ...prev]);
      loadedIdRef.current = d.project.id;
      setActiveId(d.project.id);
      setDraft(d.project);
      setDirty(false);
      setLastSavedAt(fmtTime(d.project.updated_at));
      setStep(1);
      flash(
        'ok',
        `Đã tạo "${d.project.title}" — tự nhận diện ngành: ${d.project.target_poi_category}${d.project.target_keyword ? ` (từ khóa: ${d.project.target_keyword})` : ''}`
      );
    } catch (e: any) {
      flash('err', e.message);
    } finally {
      setBusy(null);
    }
  };

  const saveDraft = async (override?: Partial<ResearchProject>, silent = false): Promise<boolean> => {
    if (!draft) return false;
    setBusy('save');
    try {
      const payload = { ...draft, ...(override || {}) };
      const r = await fetch(`${apiUrl}/api/research/projects/${draft.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Lưu thất bại');
      setProjects((prev) => prev.map((p) => (p.id === d.project.id ? { ...p, ...d.project } : p)));
      setDraft(d.project);
      setDirty(false);
      setLastSavedAt(fmtTime(d.project.updated_at));
      await loadProjectDetails(d.project.id);
      if (!silent) flash('ok', 'Đã lưu kế hoạch nghiên cứu vào PostgreSQL.');
      return true;
    } catch (e: any) {
      flash('err', e.message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const goStep = async (next: 1 | 2 | 3 | 4) => {
    if (next === step) return;
    if (dirty && draft && busy !== 'save') {
      const ok = await saveDraft(undefined, true);
      if (ok) flash('ok', `Đã tự động lưu nháp trước khi chuyển sang Bước ${next}.`);
    }
    setStep(next);
  };

  const deleteProject = async (id: number) => {
    if (!window.confirm('Xóa dự án nghiên cứu và toàn bộ phiếu khảo sát liên quan?')) return;
    await fetch(`${apiUrl}/api/research/projects/${id}`, { method: 'DELETE' });
    const rest = projects.filter((p) => p.id !== id);
    setProjects(rest);
    if (rest.length) {
      loadedIdRef.current = rest[0].id;
      setActiveId(rest[0].id);
      setDraft(rest[0]);
      setDirty(false);
      setLastSavedAt(fmtTime(rest[0].updated_at));
    } else {
      loadedIdRef.current = null;
      setActiveId(null);
      setDraft(null);
      setDirty(false);
      setLastSavedAt(null);
      setRanking(null);
      setSurvey(null);
    }
  };

  const handleImportCsv = async (file: File) => {
    if (!draft) return;
    setBusy('csv');
    try {
      const csv = await file.text();
      const r = await fetch(`${apiUrl}/api/research/projects/${draft.id}/survey/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Import CSV thất bại');
      setSurvey(d.summary);
      flash('ok', `Đã nhập ${d.inserted} phiếu khảo sát (khớp xã/phường: ${d.matched_ward}).`);
    } catch (e: any) {
      flash('err', e.message);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const seedDemoSurvey = async () => {
    if (!draft) return;
    setBusy('demo');
    try {
      const r = await fetch(`${apiUrl}/api/research/projects/${draft.id}/survey/seed-demo`, { method: 'POST' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Không tạo được dữ liệu mẫu');
      setSurvey(d.summary);
      flash('ok', `Đã tạo ${d.seeded} phiếu khảo sát ẩn danh mẫu (gắn nhãn DEMO).`);
    } catch (e: any) {
      flash('err', e.message);
    } finally {
      setBusy(null);
    }
  };

  const clearSurvey = async (demoOnly = false) => {
    if (!draft) return;
    const r = await fetch(`${apiUrl}/api/research/projects/${draft.id}/survey${demoOnly ? '?demoOnly=true' : ''}`, {
      method: 'DELETE',
    });
    const d = await r.json();
    if (d.summary) setSurvey(d.summary);
    flash('ok', demoOnly ? 'Đã xóa phiếu mẫu DEMO.' : 'Đã xóa toàn bộ phiếu khảo sát của dự án.');
  };

  const generateReport = async () => {
    if (!draft) return;
    setBusy('report');
    try {
      await fetch(`${apiUrl}/api/research/projects/${draft.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const r = await fetch(`${apiUrl}/api/research/projects/${draft.id}/generate-report`, {
        method: 'POST',
        credentials: 'include',
        headers: getInternalAuthHeaders(),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Sinh báo cáo thất bại');
      setProjects((prev) => prev.map((p) => (p.id === d.project.id ? { ...p, ...d.project } : p)));
      setDraft(d.project);
      setDirty(false);
      setLastSavedAt(fmtTime(d.project.updated_at));
      setRanking(d.ranking);
      setSurvey(d.survey);
      flash('ok', `Đã tổng hợp & lưu báo cáo (${d.project.report_model}).`);
    } catch (e: any) {
      flash('err', e.message);
    } finally {
      setBusy(null);
    }
  };

  const copySurveyLink = () => {
    if (!draft) return;
    const url = `${window.location.origin}/survey/${draft.id}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    flash('ok', `Đã copy link khảo sát công khai: ${url}`);
  };

  const openSurveyForm = () => {
    if (!draft) return;
    window.open(`/survey/${draft.id}`, '_blank', 'noopener');
  };

  const copyMarkdown = () => {
    if (!draft?.report_markdown) return;
    navigator.clipboard?.writeText(draft.report_markdown).then(
      () => {
        setCopiedMd(true);
        setTimeout(() => setCopiedMd(false), 2200);
        flash('ok', 'Đã copy toàn bộ báo cáo Markdown vào bộ nhớ tạm.');
      },
      () => flash('err', 'Không copy được clipboard trên trình duyệt này.')
    );
  };

  const downloadMarkdown = () => {
    if (!draft?.report_markdown) return;
    const blob = new Blob([`\uFEFF${draft.report_markdown}`], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bao-cao-nghien-cuu-${draft.id}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const samplePop = ranking?.total_pop_considered || Number(quality?.metrics?.total_population || 4412183);
  const sampleSize = useMemo(() => {
    if (!draft) return 385;
    const sp = draft.sampling_plan || { confidence: 95, margin_error: 5, proportion: 0.5 };
    return calcSampleSize(samplePop, sp.confidence || 95, sp.margin_error || 5, sp.proportion || 0.5);
  }, [draft, samplePop]);

  const step1Done = Boolean(draft?.title?.trim() && draft?.problem_statement?.trim());
  const questionCount = draft?.survey_questions?.length || 0;
  const surveyTotal = survey?.total || 0;
  const surveyPctNum = sampleSize > 0 ? Math.min(100, (surveyTotal / sampleSize) * 100) : 0;
  const surveyPctText = sampleSize > 0 ? ((surveyTotal / sampleSize) * 100).toFixed(1).replace('.', ',') : '0,0';
  const surveyRemaining = Math.max(0, sampleSize - surveyTotal);
  const reportDone = Boolean(draft?.report_markdown?.trim());

  const STEPS: Array<{ id: 1 | 2 | 3 | 4; label: string; sub: string; badge: string; done?: boolean }> = [
    {
      id: 1,
      label: 'Bước 1 • Mục tiêu',
      sub: 'Xác định vấn đề & mục tiêu',
      badge: step1Done ? '✓ Đủ mục tiêu' : 'Cần bổ sung',
      done: step1Done,
    },
    {
      id: 2,
      label: 'Bước 2 • Kế hoạch',
      sub: 'Thứ cấp, cỡ mẫu & bảng hỏi',
      badge: `n=${fmt(sampleSize)} • ${questionCount} câu`,
      done: questionCount >= 3,
    },
    {
      id: 3,
      label: 'Bước 3 • Triển khai',
      sub: 'Kiểm định & thu thập phiếu',
      badge: `${surveyTotal} / ${fmt(sampleSize)} phiếu (${surveyPctText}%)`,
      done: surveyTotal >= sampleSize && sampleSize > 0,
    },
    {
      id: 4,
      label: 'Bước 4 • Báo cáo',
      sub: 'Diễn giải STP & 4Ps',
      badge: reportDone ? '✓ Đã có báo cáo' : 'Chưa tổng hợp',
      done: reportDone,
    },
  ];

  const top4Ids = (ranking?.top_wards || []).slice(0, 4).map((w) => w.osm_id);
  const top6Ids = (ranking?.top_wards || []).slice(0, 6).map((w) => w.osm_id);

  const qm = quality?.metrics;

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-head">
          <div>
            <div className="page-eyebrow">MARKETING RESEARCH WORKSPACE • QUY TRÌNH 4 BƯỚC</div>
            <h1 className="page-title">Quy trình Nghiên cứu Thị trường 4 Bước</h1>
            <p className="page-subtitle">
              Khép kín vòng đời Marketing Research: xác định mục tiêu → lập kế hoạch Secondary &amp; Primary → kiểm soát chất lượng &amp; thu thập khảo sát ẩn danh → tổng hợp báo cáo STP/4Ps lưu trong PostgreSQL.
            </p>
          </div>
          <div className="page-actions no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {draft && (
              <button
                type="button"
                disabled={busy === 'save'}
                onClick={() => saveDraft()}
                title={dirty ? 'Bấm để lưu ngay' : 'Trạng thái đồng bộ dữ liệu'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 11px',
                  borderRadius: 999,
                  border: `1px solid ${busy === 'save' ? '#bfdbfe' : dirty ? '#fcd34d' : '#a7f3d0'}`,
                  background: busy === 'save' ? '#eff6ff' : dirty ? '#fffbeb' : '#ecfdf5',
                  color: busy === 'save' ? '#1d4ed8' : dirty ? '#92400e' : '#065f46',
                  fontWeight: 700,
                  fontSize: 12,
                  cursor: dirty ? 'pointer' : 'default',
                }}
              >
                <Save size={12} />
                {busy === 'save'
                  ? 'Đang lưu...'
                  : dirty
                    ? 'Chưa lưu'
                    : lastSavedAt
                      ? `Đã lưu lúc ${lastSavedAt}`
                      : 'Đã đồng bộ'}
              </button>
            )}
            <button
              className="btn-outline"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontWeight: 600, fontSize: 13 }}
              onClick={() => setCreating((v) => !v)}
            >
              <Plus size={14} /> Dự án mới
            </button>
          </div>
        </div>

        {notice && (
          <div
            className="no-print"
            style={{
              marginBottom: 14,
              padding: '10px 14px',
              borderRadius: 10,
              fontSize: 13,
              fontWeight: 600,
              background: notice.kind === 'ok' ? '#ecfdf5' : '#fff1f2',
              color: notice.kind === 'ok' ? '#065f46' : '#9f1239',
              border: `1px solid ${notice.kind === 'ok' ? '#a7f3d0' : '#fecdd3'}`,
            }}
          >
            {notice.text}
          </div>
        )}

        {/* Create new project inline bar */}
        {(creating || projects.length === 0) && (
          <div className="no-print" style={{ ...CARD_STYLE, marginBottom: 16, background: '#f8fafc' }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>
              {projects.length === 0 ? 'Tạo dự án nghiên cứu đầu tiên' : 'Khởi tạo dự án nghiên cứu mới'}
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
              <input
                style={{ ...INPUT_STYLE, flex: 1, minWidth: 260 }}
                placeholder="Vd: Mở tiệm nail, Mở nhà thuốc, Quán trà sữa, Siêu thị mini, Homestay..."
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
              <button
                disabled={busy === 'create'}
                onClick={() => createProject()}
                style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#14532d', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
              >
                {busy === 'create' ? 'Đang tạo...' : 'Tạo dự án (tự lọc dữ liệu thật)'}
              </button>
            </div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: '#64748b' }}>Mẫu nhanh Ninh Bình:</span>
              {PROJECT_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  disabled={busy === 'create'}
                  onClick={() => createProject(tpl.title)}
                  style={{ padding: '6px 11px', borderRadius: 999, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontWeight: 600, cursor: 'pointer', fontSize: 12 }}
                >
                  + {tpl.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Project selector pills */}
        {projects.length > 0 && (
          <div className="no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#64748b' }}>Dự án đã lưu:</span>
            {projects.map((p) => (
              <div key={p.id} style={{ display: 'inline-flex', alignItems: 'center', borderRadius: 999, border: `1px solid ${activeId === p.id ? '#14532d' : '#cbd5e1'}`, background: activeId === p.id ? '#ecfdf5' : '#fff', overflow: 'hidden' }}>
                <button
                  onClick={() => setActiveId(p.id)}
                  style={{ border: 'none', background: 'transparent', padding: '6px 12px', fontSize: 12.5, fontWeight: activeId === p.id ? 700 : 500, color: activeId === p.id ? '#14532d' : '#334155', cursor: 'pointer' }}
                >
                  {p.title}
                </button>
                <button
                  title="Xóa dự án"
                  onClick={() => deleteProject(p.id)}
                  style={{ border: 'none', borderLeft: '1px solid #e2e8f0', background: 'transparent', padding: '6px 8px', color: '#94a3b8', cursor: 'pointer' }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* 4-Step Process Stepper with Live Status Badges */}
        <div className="no-print" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 18 }}>
          {STEPS.map((s) => {
            const isActive = step === s.id;
            return (
              <button
                key={s.id}
                onClick={() => goStep(s.id)}
                style={{
                  textAlign: 'left',
                  padding: '12px 14px',
                  borderRadius: 11,
                  border: `1.5px solid ${isActive ? '#14532d' : s.done ? '#bbf7d0' : '#e2e8f0'}`,
                  background: isActive ? '#14532d' : '#ffffff',
                  color: isActive ? '#ffffff' : '#0f172a',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <div style={{ fontWeight: 800, fontSize: 13 }}>{s.label}</div>
                  {s.done && (
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: isActive ? '#86efac' : '#16a34a',
                        flexShrink: 0,
                      }}
                    />
                  )}
                </div>
                <div style={{ fontSize: 11, opacity: isActive ? 0.85 : 0.65 }}>{s.sub}</div>
                <div style={{ marginTop: 2 }}>
                  <span
                    style={{
                      display: 'inline-block',
                      fontSize: 10.5,
                      fontWeight: 700,
                      padding: '2px 7px',
                      borderRadius: 999,
                      background: isActive
                        ? 'rgba(255,255,255,0.18)'
                        : s.done
                          ? '#ecfdf5'
                          : '#f1f5f9',
                      color: isActive ? '#ecfdf5' : s.done ? '#065f46' : '#475569',
                    }}
                  >
                    {s.badge}
                  </span>
                </div>
                {s.id === 3 && (
                  <div
                    style={{
                      marginTop: 2,
                      height: 4,
                      borderRadius: 999,
                      background: isActive ? 'rgba(255,255,255,0.22)' : '#e2e8f0',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${surveyPctNum}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: isActive ? '#86efac' : surveyTotal >= sampleSize ? '#16a34a' : '#7c3aed',
                        transition: 'width 0.25s ease',
                      }}
                    />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* STEP 1 — DEFINE PROBLEM & OBJECTIVES */}
        {step === 1 && draft && (
          <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 0.65fr', gap: 16 }}>
            <div style={CARD_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                <Target size={18} color="#14532d" />
                <h2 style={{ margin: 0, fontSize: 16 }}>Bước 1: Xác định Vấn đề &amp; Mục tiêu Nghiên cứu</h2>
              </div>

              <div style={{ display: 'grid', gap: 12 }}>
                <div>
                  <label style={LABEL_STYLE}>Tên dự án / Research Brief</label>
                  <input style={INPUT_STYLE} value={draft.title} onChange={(e) => updateDraft({ ...draft, title: e.target.value })} />
                </div>
                <div>
                  <label style={LABEL_STYLE}>Phát biểu bài toán kinh doanh (Problem Statement)</label>
                  <textarea
                    rows={3}
                    style={INPUT_STYLE}
                    value={draft.problem_statement}
                    onChange={(e) => updateDraft({ ...draft, problem_statement: e.target.value })}
                  />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <label style={LABEL_STYLE}>Loại nghiên cứu</label>
                    <select
                      style={INPUT_STYLE}
                      value={draft.research_type}
                      onChange={(e) => updateDraft({ ...draft, research_type: e.target.value as ResearchProject['research_type'] })}
                    >
                      {Object.entries(TYPE_META).map(([k, v]) => (
                        <option key={k} value={k}>{v.label}</option>
                      ))}
                    </select>
                    <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>{TYPE_META[draft.research_type]?.desc}</div>
                  </div>
                  <div>
                    <label style={LABEL_STYLE}>Mục tiêu kinh doanh (tự gợi ý trọng số MPI)</label>
                    <select
                      style={INPUT_STYLE}
                      value={draft.business_goal}
                      onChange={(e) => {
                        const g = e.target.value as ResearchProject['business_goal'];
                        updateDraft({ ...draft, business_goal: g, mpi_weights: GOAL_META[g].weights });
                      }}
                    >
                      {Object.entries(GOAL_META).map(([k, v]) => (
                        <option key={k} value={k}>{v.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <label style={LABEL_STYLE}>Ngành PoI mục tiêu</label>
                    <select
                      style={INPUT_STYLE}
                      value={draft.target_poi_category}
                      onChange={(e) => updateDraft({ ...draft, target_poi_category: e.target.value })}
                    >
                      <option value="all">Tất cả 14 nhóm PoI</option>
                      {poiCategories.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={LABEL_STYLE}>Phạm vi hành chính</label>
                    <select
                      style={INPUT_STYLE}
                      value={draft.unit_filter}
                      onChange={(e) => updateDraft({ ...draft, unit_filter: e.target.value as ResearchProject['unit_filter'] })}
                    >
                      <option value="all">Toàn tỉnh (129 xã/phường)</option>
                      <option value="Phường">Chỉ 32 Phường đô thị</option>
                      <option value="Xã">Chỉ 97 Xã nông thôn</option>
                    </select>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <label style={LABEL_STYLE}>Từ khóa đối thủ (lọc PoI thật, cách bằng dấu phẩy)</label>
                    <input
                      style={INPUT_STYLE}
                      placeholder="Vd: nail,lash,beauty_salon hoặc tra sua hoặc nha thuoc"
                      value={draft.target_keyword || ''}
                      onChange={(e) => updateDraft({ ...draft, target_keyword: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={LABEL_STYLE}>Tệp dân số trọng tâm tính cầu (WorldPop 100m)</label>
                    <select
                      style={INPUT_STYLE}
                      value={draft.demographic_focus || 'all'}
                      onChange={(e) => updateDraft({ ...draft, demographic_focus: e.target.value as ResearchProject['demographic_focus'] })}
                    >
                      <option value="all">Toàn dân số (4.412.183)</option>
                      <option value="women_15_49">Nữ 15–49 tuổi (1.048.358)</option>
                      <option value="youth_15_24">Thanh niên 15–24 tuổi (541.756)</option>
                      <option value="elderly_60p">Người cao tuổi 60+ (730.723)</option>
                      <option value="children_0_5">Trẻ em 0–4 tuổi (311.813)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label style={LABEL_STYLE}>Phân khúc khách hàng mục tiêu</label>
                  <input style={INPUT_STYLE} value={draft.target_segment} onChange={(e) => updateDraft({ ...draft, target_segment: e.target.value })} />
                </div>

                {/* Hypotheses */}
                <div>
                  <label style={LABEL_STYLE}>Giả thuyết cần kiểm chứng (Hypotheses)</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                    {(draft.hypotheses || []).map((h, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: '#f8fafc', padding: '7px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12.5 }}>
                        <span>{h}</span>
                        <button
                          onClick={() => updateDraft({ ...draft, hypotheses: draft.hypotheses.filter((_, idx) => idx !== i) })}
                          style={{ border: 'none', background: 'transparent', color: '#94a3b8', cursor: 'pointer' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      style={{ ...INPUT_STYLE, flex: 1 }}
                      placeholder="Thêm giả thuyết mới (vd: H3: Khu vực có Digital > 60 ưu tiên đặt hàng app)..."
                      value={newHypothesis}
                      onChange={(e) => setNewHypothesis(e.target.value)}
                    />
                    <button
                      onClick={() => {
                        if (!newHypothesis.trim()) return;
                        updateDraft({ ...draft, hypotheses: [...(draft.hypotheses || []), newHypothesis.trim()] });
                        setNewHypothesis('');
                      }}
                      style={{ padding: '0 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 600, cursor: 'pointer' }}
                    >
                      + Thêm
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, paddingTop: 6, flexWrap: 'wrap' }}>
                  <button
                    disabled={busy === 'save'}
                    onClick={() => saveDraft()}
                    style={{ padding: '9px 18px', borderRadius: 8, border: 'none', background: '#14532d', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
                  >
                    {busy === 'save' ? 'Đang lưu...' : 'Lưu Brief & Cập nhật xếp hạng'}
                  </button>
                  <button
                    onClick={() => onApplyToMap({ poiCategory: draft.target_poi_category })}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 8, border: '1px solid #2563eb', background: '#eff6ff', color: '#1d4ed8', fontWeight: 700, cursor: 'pointer' }}
                  >
                    <MapPin size={14} /> Áp dụng ngành lên Bản đồ
                  </button>
                  <button
                    onClick={() => goStep(2)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontWeight: 600, cursor: 'pointer', marginLeft: 'auto' }}
                  >
                    Sang Bước 2 <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            </div>

            {/* Right column: MPI Weights + Live Preview */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={CARD_STYLE}>
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10 }}>Trọng số MPI theo mục tiêu</div>
                {([
                  ['pop', 'Quy mô dân số'],
                  ['rwi', 'Sức mua Meta RWI'],
                  ['gap', 'Khoảng trống cung (PoI/10k)'],
                  ['road', 'Hạ tầng đường/km²'],
                ] as Array<[keyof MpiWeights, string]>).map(([k, lbl]) => (
                  <div key={k} style={{ marginBottom: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 3 }}>
                      <span>{lbl}</span>
                      <b>{draft.mpi_weights[k]}%</b>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={70}
                      value={draft.mpi_weights[k]}
                      onChange={(e) => updateDraft({ ...draft, mpi_weights: { ...draft.mpi_weights, [k]: Number(e.target.value) } })}
                      style={{ width: '100%' }}
                    />
                  </div>
                ))}
              </div>
              {ranking && (
                <div style={CARD_STYLE}>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>Xem nhanh Top 5 (dữ liệu live)</div>
                  <div style={{ fontSize: 11.5, color: '#64748b', marginBottom: 8 }}>
                    Cầu: <b>{ranking.demographic_label}</b> ({fmt(ranking.total_demand_considered)}) • <b>{fmt(ranking.matched_poi_total)}</b> đối thủ thật • {ranking.white_space_count} WS
                  </div>
                  {ranking.top_wards.slice(0, 5).map((w, i) => (
                    <div
                      key={w.osm_id}
                      onClick={() => onSelectWardOnMap(w.osm_id)}
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 8px', borderRadius: 8, cursor: 'pointer', borderBottom: '1px solid #f1f5f9', fontSize: 12.5 }}
                    >
                      <span>
                        <b>#{i + 1}</b> {w.name}{' '}
                        {w.is_white_space && <span style={{ fontSize: 9.5, background: '#d1fae5', color: '#065f46', padding: '1px 5px', borderRadius: 4, fontWeight: 700 }}>WS</span>}
                        <div style={{ fontSize: 10.5, color: '#64748b' }}>Cầu {fmt(w.demand_pop)} • <b>{w.cat_pois}</b> đối thủ ({w.poi_per_10k}/10k)</div>
                      </span>
                      <b style={{ color: '#14532d' }}>{w.mpi}đ</b>
                    </div>
                  ))}
                  {onSendToMarketing && top4Ids.length > 0 && (
                    <div className="no-print" style={{ display: 'flex', gap: 7, marginTop: 10, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => onSendToMarketing('compare', top4Ids)}
                        style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, padding: '7px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
                      >
                        <Scale size={13} /> So sánh Top 4
                      </button>
                      <button
                        type="button"
                        onClick={() => onSendToMarketing('campaign', top6Ids)}
                        style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, padding: '7px 10px', borderRadius: 8, border: '1px solid #99f6e4', background: '#f0fdfa', color: '#0f766e', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
                      >
                        <Megaphone size={13} /> Gửi Top 6 Ads
                      </button>
                    </div>
                  )}
                </div>
              )}
              {ranking && ranking.sample_competitors.length > 0 && (
                <div style={CARD_STYLE}>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
                    Đối thủ thật trong PostGIS ({fmt(ranking.matched_poi_total)} PoI)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                    {ranking.sample_competitors.slice(0, 8).map((c) => (
                      <div
                        key={c.id}
                        onClick={() => c.ward_osm_id && onSelectWardOnMap(c.ward_osm_id)}
                        style={{ padding: '6px 8px', borderRadius: 7, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 11.5, cursor: c.ward_osm_id ? 'pointer' : 'default' }}
                      >
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{c.name}</div>
                        <div style={{ color: '#64748b', fontSize: 10.8 }}>
                          {c.ward_name || 'Ninh Bình'}{c.subcategory ? ` • ${c.subcategory}` : ''}{c.phone ? ` • ${c.phone}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* STEP 2 — RESEARCH PLAN (SECONDARY AUDIT + SAMPLE SIZE + SURVEY BUILDER) */}
        {step === 2 && draft && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Secondary Data 4-Criteria Audit */}
            <div style={CARD_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Database size={18} color="#1d4ed8" />
                  <h2 style={{ margin: 0, fontSize: 16 }}>2.1. Kiểm định Dữ liệu Thứ cấp — 4 Tiêu chí</h2>
                </div>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: '#065f46', background: '#ecfdf5', padding: '4px 10px', borderRadius: 999 }}>
                  13 nguồn (+ Terrarium DEM 3D)
                </span>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', textAlign: 'left', color: '#475569' }}>
                      <th style={{ padding: '8px 10px' }}>Nguồn dữ liệu</th>
                      <th style={{ padding: '8px 10px' }}>Kỳ dữ liệu</th>
                      <th style={{ padding: '8px 10px' }}>Vai trò</th>
                      <th style={{ padding: '8px 10px' }}>Relevant</th>
                      <th style={{ padding: '8px 10px' }}>Accurate</th>
                      <th style={{ padding: '8px 10px' }}>Current</th>
                      <th style={{ padding: '8px 10px' }}>Impartial</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(quality?.sources || []).map((s) => (
                      <tr key={s.name} style={{ borderTop: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '7px 10px', fontWeight: 600 }}>{s.name}</td>
                        <td style={{ padding: '7px 10px', fontFamily: 'monospace', fontSize: 12 }}>{s.period}</td>
                        <td style={{ padding: '7px 10px', color: '#475569' }}>{s.role}</td>
                        <td style={{ padding: '7px 10px' }}>{s.relevant}</td>
                        <td style={{ padding: '7px 10px' }}>{s.accurate}</td>
                        <td style={{ padding: '7px 10px' }}>
                          <span style={{ padding: '2px 7px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: s.status === 'warn' ? '#fef3c7' : '#ecfdf5', color: s.status === 'warn' ? '#92400e' : '#065f46' }}>
                            {s.current}
                          </span>
                        </td>
                        <td style={{ padding: '7px 10px' }}>{s.impartial}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '0.9fr 1.1fr', gap: 16 }}>
              {/* Sample Size Calculator */}
              <div style={CARD_STYLE}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <Calculator size={18} color="#b45309" />
                  <h2 style={{ margin: 0, fontSize: 16 }}>2.2. Tính Cỡ mẫu Sơ cấp (Cochran)</h2>
                </div>
                <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: 14, marginBottom: 12, textAlign: 'center' }}>
                  <div style={{ fontSize: 11.5, color: '#92400e', fontWeight: 700 }}>CỠ MẪU ĐỀ XUẤT (TỔNG DÂN VÙNG: {fmt(samplePop)})</div>
                  <div style={{ fontSize: 34, fontWeight: 800, color: '#b45309', margin: '4px 0' }}>{fmt(sampleSize)} phiếu</div>
                  <div style={{ fontSize: 11.5, color: '#78350f' }}>Độ tin cậy {draft.sampling_plan.confidence}% • Sai số ±{draft.sampling_plan.margin_error}% • p = {draft.sampling_plan.proportion}</div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                  <div>
                    <label style={LABEL_STYLE}>Độ tin cậy</label>
                    <select
                      style={INPUT_STYLE}
                      value={draft.sampling_plan.confidence}
                      onChange={(e) => updateDraft({ ...draft, sampling_plan: { ...draft.sampling_plan, confidence: Number(e.target.value) as 90 | 95 | 99 } })}
                    >
                      <option value={90}>90% (Z = 1,645)</option>
                      <option value={95}>95% (Z = 1,96)</option>
                      <option value={99}>99% (Z = 2,576)</option>
                    </select>
                  </div>
                  <div>
                    <label style={LABEL_STYLE}>Sai số cho phép (±%)</label>
                    <input
                      type="number"
                      min={1}
                      max={15}
                      style={INPUT_STYLE}
                      value={draft.sampling_plan.margin_error}
                      onChange={(e) => updateDraft({ ...draft, sampling_plan: { ...draft.sampling_plan, margin_error: Math.max(1, Number(e.target.value)) } })}
                    />
                  </div>
                </div>
                <div style={{ marginBottom: 10 }}>
                  <label style={LABEL_STYLE}>Phương pháp chọn mẫu</label>
                  <input style={INPUT_STYLE} value={draft.sampling_plan.method} onChange={(e) => updateDraft({ ...draft, sampling_plan: { ...draft.sampling_plan, method: e.target.value } })} />
                </div>
                <div style={{ marginBottom: 12 }}>
                  <label style={LABEL_STYLE}>Kênh thu thập (Contact Method)</label>
                  <input style={INPUT_STYLE} value={draft.sampling_plan.contact_method} onChange={(e) => updateDraft({ ...draft, sampling_plan: { ...draft.sampling_plan, contact_method: e.target.value } })} />
                </div>
                <button
                  onClick={() => saveDraft()}
                  style={{ width: '100%', padding: '9px 14px', borderRadius: 8, border: 'none', background: '#b45309', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
                >
                  Lưu kế hoạch chọn mẫu
                </button>
              </div>

              {/* Survey Builder */}
              <div style={CARD_STYLE}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <ClipboardCheck size={18} color="#0f766e" />
                    <h2 style={{ margin: 0, fontSize: 16 }}>2.3. Thiết kế Bảng hỏi Sơ cấp (Ẩn danh)</h2>
                  </div>
                  <a
                    href={`${apiUrl}/api/research/survey/template`}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700, color: '#0f766e', textDecoration: 'none' }}
                  >
                    <Download size={13} /> Tải CSV mẫu
                  </a>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10, padding: '8px 10px', background: '#f0fdfa', border: '1px solid #ccfbf1', borderRadius: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 11.5, color: '#115e59', fontWeight: 600, flex: 1, minWidth: 160 }}>
                    Link thu phiếu online đã sẵn sàng cho dự án #{draft.id}
                  </span>
                  <button
                    type="button"
                    onClick={copySurveyLink}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 7, border: '1px solid #86efac', background: '#ecfdf5', color: '#065f46', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
                  >
                    <Copy size={12} /> Copy link khảo sát
                  </button>
                  <button
                    type="button"
                    onClick={openSurveyForm}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontWeight: 600, fontSize: 12, cursor: 'pointer' }}
                  >
                    <ExternalLink size={12} /> Mở form online
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 10 }}>
                  {(draft.survey_questions || []).map((q, i) => (
                    <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '8px 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12.5 }}>
                      <b style={{ color: '#0f766e' }}>Q{i + 1}.</b>
                      <span style={{ flex: 1 }}>{q}</span>
                      <button
                        onClick={() => updateDraft({ ...draft, survey_questions: draft.survey_questions.filter((_, idx) => idx !== i) })}
                        style={{ border: 'none', background: 'transparent', color: '#94a3b8', cursor: 'pointer' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                  <input
                    style={{ ...INPUT_STYLE, flex: 1 }}
                    placeholder="Thêm câu hỏi khảo sát mới..."
                    value={newQuestion}
                    onChange={(e) => setNewQuestion(e.target.value)}
                  />
                  <button
                    onClick={() => {
                      if (!newQuestion.trim()) return;
                      updateDraft({ ...draft, survey_questions: [...(draft.survey_questions || []), newQuestion.trim()] });
                      setNewQuestion('');
                    }}
                    style={{ padding: '0 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 600, cursor: 'pointer' }}
                  >
                    + Thêm
                  </button>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <button onClick={() => saveDraft()} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                    Lưu bảng hỏi
                  </button>
                  <button onClick={() => goStep(3)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 600, cursor: 'pointer' }}>
                    Sang Bước 3 <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3 — IMPLEMENT & DATA QUALITY + PRIMARY SURVEY CSV */}
        {step === 3 && draft && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Live Quality Alerts */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
              {(quality?.alerts || []).map((a, i) => (
                <div
                  key={i}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: a.level === 'warning' ? '#fffbeb' : '#eff6ff',
                    border: `1px solid ${a.level === 'warning' ? '#fde68a' : '#bfdbfe'}`,
                    display: 'flex',
                    gap: 10,
                  }}
                >
                  <AlertTriangle size={17} color={a.level === 'warning' ? '#b45309' : '#1d4ed8'} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 12.5, color: a.level === 'warning' ? '#92400e' : '#1e3a8a' }}>{a.title}</div>
                    <div style={{ fontSize: 11.5, color: '#334155', marginTop: 2, lineHeight: 1.4 }}>{a.detail}</div>
                  </div>
                </div>
              ))}
            </div>

            {/* Live PostGIS Integrity Table */}
            {qm && (
              <div style={CARD_STYLE}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <CheckCircle2 size={18} color="#14532d" />
                  <h2 style={{ margin: 0, fontSize: 16 }}>3.1. Giám sát Chất lượng Dữ liệu Live (PostGIS)</h2>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
                  {[
                    ['Phủ WorldPop / Ookla / RWI / ESA', `${qm.wp_cov}/${qm.wards_total}`, '100%'],
                    ['Khớp FK Doanh nghiệp / BTS', `${qm.comp_matched}/${qm.comp_total} • ${qm.bts_matched}/${qm.bts_total}`, '100%'],
                    ['DN có SĐT / Web / MST', `${pct(qm.comp_phone, qm.comp_total)} / ${pct(qm.comp_web, qm.comp_total)} / ${pct(qm.comp_tax, qm.comp_total)}`, `Overture conf TB ${qm.overture_avg_conf}`],
                    ['PoI khớp xã / có SĐT', `${qm.pois_matched}/${qm.pois_total}`, `${pct(qm.pois_phone, qm.pois_total)} có SĐT`],
                  ].map(([lbl, val, sub]) => (
                    <div key={lbl} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12 }}>
                      <div style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>{lbl}</div>
                      <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a', margin: '4px 0' }}>{val}</div>
                      <div style={{ fontSize: 11, color: '#0f766e', fontWeight: 600 }}>{sub}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Primary Data Import & Analytics */}
            <div style={CARD_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FlaskConical size={18} color="#6d28d9" />
                  <h2 style={{ margin: 0, fontSize: 16 }}>3.2. Thu thập &amp; Phân tích Khảo sát Sơ cấp (Primary Data)</h2>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".csv,text/csv"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleImportCsv(f);
                    }}
                  />
                  <button
                    disabled={busy === 'csv'}
                    onClick={() => fileRef.current?.click()}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, border: 'none', background: '#6d28d9', color: '#fff', fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}
                  >
                    <Upload size={13} /> Nhập CSV khảo sát
                  </button>
                  <button
                    type="button"
                    onClick={copySurveyLink}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 8, border: '1px solid #86efac', background: '#ecfdf5', color: '#065f46', fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}
                  >
                    <Copy size={13} /> Copy link khảo sát
                  </button>
                  <button
                    type="button"
                    onClick={openSurveyForm}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontWeight: 600, fontSize: 12.5, cursor: 'pointer' }}
                  >
                    <ExternalLink size={13} /> Mở form online
                  </button>
                  <button
                    disabled={busy === 'demo'}
                    onClick={seedDemoSurvey}
                    style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontWeight: 600, fontSize: 12.5, cursor: 'pointer' }}
                  >
                    Tạo 60 phiếu DEMO
                  </button>
                  {survey && survey.total > 0 && (
                    <button
                      onClick={() => clearSurvey(false)}
                      style={{ padding: '7px 11px', borderRadius: 8, border: '1px solid #fecdd3', background: '#fff1f2', color: '#9f1239', fontWeight: 600, fontSize: 12.5, cursor: 'pointer' }}
                    >
                      Xóa phiếu
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#065f46', background: '#ecfdf5', padding: '8px 12px', borderRadius: 8, marginBottom: 12 }}>
                <ShieldCheck size={15} />
                <span><b>Cam kết Đạo đức &amp; Quyền riêng tư:</b> chỉ lưu mã phiếu ẩn danh (<code className="chat-code">respondent_code</code>), tuyệt đối không lưu họ tên, SĐT hay CCCD người trả lời.</span>
              </div>

              {/* Survey Progress Bar vs Cochran Target */}
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 14px', marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
                  <span>
                    <b>Tiến độ thu thập so với cỡ mẫu Cochran:</b>{' '}
                    <span style={{ color: surveyTotal >= sampleSize ? '#15803d' : '#6d28d9', fontWeight: 800 }}>
                      {surveyTotal} / {fmt(sampleSize)} phiếu ({surveyPctText}%)
                    </span>
                  </span>
                  <span style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>
                    {surveyTotal >= sampleSize
                      ? '✓ Đã đạt cỡ mẫu mục tiêu'
                      : `Còn thiếu ${fmt(surveyRemaining)} phiếu để đạt sai số ±${draft.sampling_plan.margin_error}%`}
                  </span>
                </div>
                <div style={{ height: 9, borderRadius: 999, background: '#e2e8f0', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${surveyPctNum}%`,
                      height: '100%',
                      borderRadius: 999,
                      background:
                        surveyTotal >= sampleSize
                          ? 'linear-gradient(90deg,#16a34a,#14532d)'
                          : 'linear-gradient(90deg,#7c3aed,#0f766e)',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
              </div>

              {!survey || survey.total === 0 ? (
                <div style={{ padding: 28, textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: 10, border: '1px dashed #cbd5e1' }}>
                  Chưa có phiếu khảo sát sơ cấp nào cho dự án này. Hãy tải CSV mẫu ở Bước 2 để nhập phiếu thật hoặc bấm <b>“Tạo 60 phiếu DEMO”</b> để xem trước biểu đồ phân tích.
                </div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 14 }}>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>Tổng số phiếu ({survey.demo_count > 0 ? `gồm ${survey.demo_count} DEMO` : 'dữ liệu thật'})</div>
                      <div style={{ fontSize: 24, fontWeight: 800, color: '#0f172a' }}>{survey.total} <span style={{ fontSize: 12, color: '#64748b' }}>/ {fmt(sampleSize)}</span></div>
                    </div>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>Điểm hài lòng TB (1–5)</div>
                      <div style={{ fontSize: 24, fontWeight: 800, color: '#0f766e' }}>{survey.avg_satisfaction ?? '—'} / 5</div>
                    </div>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>Chỉ số NPS (−100 → +100)</div>
                      <div style={{ fontSize: 24, fontWeight: 800, color: (survey.nps.score ?? 0) >= 0 ? '#14532d' : '#be123c' }}>{survey.nps.score ?? '—'}</div>
                    </div>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>Sẵn sàng chi trả TB</div>
                      <div style={{ fontSize: 24, fontWeight: 800, color: '#b45309' }}>{survey.avg_wtp ? `${fmt(survey.avg_wtp)}đ` : '—'}</div>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                    <div style={{ height: 220, background: '#f8fafc', borderRadius: 10, padding: 12 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Kênh mua / tiếp nhận ưu tiên</div>
                      <ResponsiveContainer width="100%" height={180}>
                        <BarChart data={survey.by_channel} layout="vertical" margin={{ left: 10, right: 16 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis type="number" fontSize={11} />
                          <YAxis type="category" dataKey="label" width={115} fontSize={11} />
                          <Tooltip />
                          <Bar dataKey="count" fill="#6d28d9" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div style={{ height: 220, background: '#f8fafc', borderRadius: 10, padding: 12 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Phân bố mức sẵn sàng chi trả (WTP)</div>
                      <ResponsiveContainer width="100%" height={180}>
                        <BarChart data={survey.wtp_distribution} margin={{ left: 0, right: 16 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="bucket" fontSize={11} />
                          <YAxis fontSize={11} />
                          <Tooltip />
                          <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                            {survey.wtp_distribution.map((_, idx) => (
                              <Cell key={idx} fill={['#94a3b8', '#0f766e', '#d97706', '#14532d', '#cbd5e1'][idx % 5]} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </>
              )}
              <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
                <button onClick={() => goStep(4)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 16px', borderRadius: 8, border: 'none', background: '#14532d', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                  Sang Bước 4: Tổng hợp Báo cáo <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4 — INTERPRET & REPORT (STP / 4Ps) */}
        {step === 4 && draft && (
          <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 0.65fr', gap: 16 }}>
            <div style={CARD_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FileText size={18} color="#14532d" />
                  <h2 style={{ margin: 0, fontSize: 16 }}>Bước 4: Báo cáo Nghiên cứu &amp; Khuyến nghị STP / 4Ps</h2>
                </div>
                <div className="no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    disabled={busy === 'report'}
                    onClick={generateReport}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none', background: 'linear-gradient(135deg,#14532d,#0f766e)', color: '#fff', fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}
                  >
                    <Sparkles size={14} /> {busy === 'report' ? 'Đang tổng hợp...' : draft.report_markdown ? 'Tổng hợp lại' : 'Tổng hợp Báo cáo'}
                  </button>
                  {draft.report_markdown && (
                    <>
                      <button
                        type="button"
                        onClick={copyMarkdown}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', borderRadius: 8, border: `1px solid ${copiedMd ? '#86efac' : '#cbd5e1'}`, background: copiedMd ? '#ecfdf5' : '#fff', color: copiedMd ? '#065f46' : '#0f172a', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}
                      >
                        {copiedMd ? <Check size={13} /> : <Copy size={13} />} {copiedMd ? 'Đã copy' : 'Copy Markdown'}
                      </button>
                      <button onClick={downloadMarkdown} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                        <Download size={13} /> Tải .md
                      </button>
                      <button onClick={() => window.print()} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                        <Printer size={13} /> In / PDF
                      </button>
                    </>
                  )}
                </div>
              </div>

              {draft.report_model && (
                <div style={{ fontSize: 11.5, color: '#64748b', marginBottom: 12 }}>
                  Nguồn tổng hợp: <code className="chat-code">{draft.report_model}</code>
                  {draft.report_snapshot?.generated_at && ` • Lúc ${new Date(draft.report_snapshot.generated_at).toLocaleString('vi-VN')}`}
                </div>
              )}

              {draft.report_markdown ? (
                <ReportMarkdown content={draft.report_markdown} />
              ) : (
                <div style={{ padding: 36, textAlign: 'center', background: '#f8fafc', borderRadius: 10, border: '1px dashed #cbd5e1', color: '#64748b' }}>
                  Bấm <b>“Tổng hợp Báo cáo”</b> để hệ thống kết hợp dữ liệu thứ cấp PostGIS, kết quả khảo sát sơ cấp (nếu có) và hồ sơ nội bộ (nếu đã nạp) thành bản báo cáo nghiên cứu hoàn chỉnh lưu trong PostgreSQL.
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {ranking && (
                <div style={CARD_STYLE}>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Top 8 địa bàn theo Brief hiện tại</div>
                  <div style={{ fontSize: 11.5, color: '#64748b', marginBottom: 8 }}>
                    Nhấn một dòng để bay thẳng tới vị trí trên bản đồ WeMap.
                  </div>
                  {ranking.top_wards.slice(0, 8).map((w, i) => (
                    <div
                      key={w.osm_id}
                      onClick={() => onSelectWardOnMap(w.osm_id)}
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 6px', borderBottom: '1px solid #f1f5f9', cursor: 'pointer', fontSize: 12.5 }}
                    >
                      <div>
                        <b>#{i + 1} {w.name}</b>{' '}
                        {w.is_white_space && <span style={{ fontSize: 9.5, background: '#d1fae5', color: '#065f46', padding: '1px 5px', borderRadius: 4, fontWeight: 700 }}>WS</span>}
                        <div style={{ fontSize: 11, color: '#64748b' }}>Dân {fmt(w.population)} • RWI {Number(w.rwi).toFixed(3)} • {w.poi_per_10k} PoI/10k</div>
                      </div>
                      <b style={{ color: '#14532d' }}>{w.mpi}đ</b>
                    </div>
                  ))}
                  {onSendToMarketing && top4Ids.length > 0 && (
                    <div className="no-print" style={{ display: 'flex', gap: 7, marginTop: 10, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => onSendToMarketing('compare', top4Ids)}
                        style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
                      >
                        <Scale size={13} /> So sánh Top 4
                      </button>
                      <button
                        type="button"
                        onClick={() => onSendToMarketing('campaign', top6Ids)}
                        style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, padding: '8px 10px', borderRadius: 8, border: '1px solid #99f6e4', background: '#f0fdfa', color: '#0f766e', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
                      >
                        <Megaphone size={13} /> Gửi Top 6 Ads
                      </button>
                    </div>
                  )}
                </div>
              )}
              {survey && survey.by_ward.length > 0 && (
                <div style={CARD_STYLE}>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Đối chiếu Khảo sát vs RWI</div>
                  {survey.by_ward.slice(0, 6).map((w) => (
                    <div key={w.osm_id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
                      <span><b>{w.name}</b> ({w.responses} phiếu)</span>
                      <span style={{ color: '#0f766e', fontWeight: 700 }}>HL {w.avg_satisfaction}/5 • {w.avg_wtp ? `${fmt(w.avg_wtp)}đ` : '—'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
