import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, ClipboardCheck, Loader2, ShieldCheck } from 'lucide-react';

interface PublicSurveyPageProps {
  apiUrl: string;
  projectId: number;
  onBackHome: () => void;
}

interface WardOption {
  osm_id: number;
  name: string;
  unit_type: string;
}

interface SurveyMeta {
  project: {
    id: number;
    title: string;
    problem_statement: string;
    target_segment: string;
  };
  response_count: number;
  wards: WardOption[];
}

const AGE_OPTIONS = ['18–24 tuổi', '25–34 tuổi', '35–44 tuổi', '45–59 tuổi', '60+ tuổi'];
const CHANNEL_OPTIONS = ['Tại cửa hàng', 'Facebook / Messenger', 'Zalo OA', 'TikTok Shop', 'Shopee / App giao hàng', 'Website'];
const BARRIER_OPTIONS = ['Giá cao', 'Xa / khó di chuyển', 'Chất lượng chưa ổn định', 'Chờ giao lâu', 'Ít khuyến mãi', 'Không có rào cản lớn'];

export default function PublicSurveyPage({ apiUrl, projectId, onBackHome }: PublicSurveyPageProps) {
  const [meta, setMeta] = useState<SurveyMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [wardOsmId, setWardOsmId] = useState('');
  const [ageGroup, setAgeGroup] = useState(AGE_OPTIONS[1]);
  const [wtp, setWtp] = useState('65000');
  const [satisfaction, setSatisfaction] = useState(4);
  const [nps, setNps] = useState(8);
  const [channel, setChannel] = useState(CHANNEL_OPTIONS[0]);
  const [barrier, setBarrier] = useState(BARRIER_OPTIONS[0]);
  const [note, setNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [submittedCode, setSubmittedCode] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetch(`${apiUrl}/api/public/surveys/${projectId}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Không tải được khảo sát.');
        setMeta(d);
      })
      .catch((e) => setLoadErr(e.message || 'Không kết nối được máy chủ.'))
      .finally(() => setLoading(false));
  }, [apiUrl, projectId]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitErr(null);
    try {
      const res = await fetch(`${apiUrl}/api/public/surveys/${projectId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ward_osm_id: wardOsmId ? Number(wardOsmId) : null,
          age_group: ageGroup,
          willingness_to_pay: wtp ? Number(wtp) : null,
          satisfaction_score: satisfaction,
          nps_score: nps,
          preferred_channel: channel,
          top_barrier: barrier,
          note,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Gửi phiếu thất bại.');
      setSubmittedCode(d.respondent_code);
    } catch (err: any) {
      setSubmitErr(err.message || 'Lỗi gửi phản hồi.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="ip-loading-shell">
        <div className="ip-loading-inner">
          <div className="ip-loading-mark"><Loader2 size={22} className="ip-spin" /></div>
          <div className="ip-loading-text">Đang tải biểu mẫu khảo sát...</div>
        </div>
      </div>
    );
  }

  if (loadErr || !meta) {
    return (
      <div className="ps-shell">
        <div className="ps-card" style={{ textAlign: 'center', padding: '44px 28px' }}>
          <h2 style={{ margin: '0 0 8px', color: '#0f172a' }}>Không mở được khảo sát</h2>
          <p style={{ color: '#64748b', fontSize: 13.5, marginBottom: 18 }}>{loadErr || 'Khảo sát không tồn tại.'}</p>
          <button className="id-btn primary" onClick={onBackHome}><ArrowLeft size={14} /> Về trang chính</button>
        </div>
      </div>
    );
  }

  if (submittedCode) {
    return (
      <div className="ps-shell">
        <div className="ps-card" style={{ textAlign: 'center', padding: '44px 28px' }}>
          <CheckCircle2 size={46} color="#059669" style={{ marginBottom: 12 }} />
          <h2 style={{ margin: '0 0 8px', color: '#0f172a' }}>Cảm ơn bạn đã tham gia khảo sát!</h2>
          <p style={{ color: '#475569', fontSize: 13.5, lineHeight: 1.55, maxWidth: 420, margin: '0 auto 14px' }}>
            Phản hồi ẩn danh của bạn đã được ghi nhận trực tiếp vào dự án <b>{meta.project.title}</b>.
          </p>
          <div className="id-code" style={{ display: 'inline-block', padding: '6px 12px', fontSize: 12, marginBottom: 20 }}>
            Mã phiếu ẩn danh: {submittedCode}
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="id-btn" onClick={() => setSubmittedCode(null)}>Gửi thêm 1 phiếu</button>
            <button className="id-btn primary" onClick={onBackHome}><ArrowLeft size={14} /> Mở bản đồ Ninh Bình</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ps-shell">
      <div className="ps-wrap">
        <button className="ip-back-text" onClick={onBackHome} style={{ marginBottom: 14 }}>
          <ArrowLeft size={14} /> Bản đồ Ninh Bình Market Research
        </button>

        <form className="ps-card" onSubmit={handleSubmit}>
          <div className="ps-head">
            <div className="ps-ico"><ClipboardCheck size={20} /></div>
            <div>
              <div className="ip-eyebrow-chip" style={{ marginBottom: 6 }}>Khảo sát ẩn danh • {meta.response_count} phản hồi</div>
              <h1 style={{ margin: 0, fontSize: 22, color: '#0f172a', letterSpacing: '-0.02em' }}>{meta.project.title}</h1>
              {meta.project.problem_statement && (
                <p style={{ margin: '6px 0 0', fontSize: 13, color: '#475569', lineHeight: 1.5 }}>{meta.project.problem_statement}</p>
              )}
            </div>
          </div>

          {submitErr && <div className="ip-login-error">{submitErr}</div>}

          <div className="ps-grid">
            <label className="ip-field">
              <span>1. Xã / Phường bạn đang sinh sống hoặc làm việc *</span>
              <select className="id-select" style={{ height: 44 }} value={wardOsmId} onChange={(e) => setWardOsmId(e.target.value)} required>
                <option value="">— Chọn xã / phường —</option>
                {meta.wards.map((w) => (
                  <option key={w.osm_id} value={w.osm_id}>{w.name}</option>
                ))}
              </select>
            </label>

            <label className="ip-field">
              <span>2. Nhóm độ tuổi của bạn</span>
              <select className="id-select" style={{ height: 44 }} value={ageGroup} onChange={(e) => setAgeGroup(e.target.value)}>
                {AGE_OPTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>

            <label className="ip-field">
              <span>3. Mức sẵn sàng chi trả trung bình (VNĐ / lần mua)</span>
              <input
                type="number"
                min={0}
                step={5000}
                className="id-input"
                style={{ height: 44 }}
                value={wtp}
                onChange={(e) => setWtp(e.target.value)}
              />
            </label>

            <label className="ip-field">
              <span>4. Kênh mua hàng bạn ưu tiên nhất</span>
              <select className="id-select" style={{ height: 44 }} value={channel} onChange={(e) => setChannel(e.target.value)}>
                {CHANNEL_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </div>

          <label className="ip-field">
            <span>5. Rào cản lớn nhất khi mua / sử dụng dịch vụ này</span>
            <select className="id-select" style={{ height: 44 }} value={barrier} onChange={(e) => setBarrier(e.target.value)}>
              {BARRIER_OPTIONS.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>

          <div className="ip-field">
            <span>6. Mức độ hài lòng chung hiện tại (1 = Rất thấp, 5 = Rất hài lòng): <b>{satisfaction}/5</b></span>
            <div className="ps-scale">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`ps-pill ${satisfaction === n ? 'active' : ''}`}
                  onClick={() => setSatisfaction(n)}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div className="ip-field">
            <span>7. Mức độ sẵn lòng giới thiệu cho bạn bè (NPS 0–10): <b>{nps}/10</b></span>
            <div className="ps-scale nps">
              {Array.from({ length: 11 }, (_, n) => (
                <button
                  key={n}
                  type="button"
                  className={`ps-pill ${nps === n ? 'active' : ''}`}
                  onClick={() => setNps(n)}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <label className="ip-field">
            <span>8. Góp ý thêm (tùy chọn)</span>
            <textarea
              className="id-input"
              rows={3}
              placeholder="Ví dụ: mong muốn thêm combo, giao nhanh hơn..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>

          <button className="ip-submit-btn" type="submit" disabled={submitting}>
            {submitting ? <><Loader2 size={16} className="ip-spin" /> Đang gửi phản hồi...</> : 'Gửi phiếu khảo sát ẩn danh'}
          </button>

          <div className="ip-login-foot" style={{ marginTop: 4 }}>
            <ShieldCheck size={14} />
            <span>Hoàn toàn ẩn danh — không thu thập họ tên, số điện thoại, email hay CCCD.</span>
          </div>
        </form>
      </div>
    </div>
  );
}
