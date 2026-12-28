import { Fragment, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import ChatChart from './ChatChart';
import { getInternalAuthHeaders } from '../internalAuth';
import type { ChatMapAction, ChatMessage, ChatOverlay, ChatStatus } from '../types';

const STORAGE_KEY = 'ninhbinh_mr_chat_v1';

const QUICK_PROMPTS = [
  'Trong bán kính 3 km quanh Phường Hoa Lư có bao nhiêu dân và quán F&B?',
  'Khoảng cách từ Phủ Lý đến Nam Định là bao nhiêu km?',
  'Mở quán trà sữa ở đâu trong Ninh Bình tiềm năng nhất?',
  'So sánh Phủ Lý, Hoa Lư và Nam Định bằng biểu đồ radar',
  'Bật ánh sáng đêm NASA nền tối và bay tới Phường Hà Nam',
  'Mùa vụ mưa và nhiệt độ năm 2025 ở Hoa Lư thế nào?',
];

const TOOL_LABELS: Record<string, string> = {
  get_province_overview: 'Tổng quan tỉnh',
  get_ward_profile: 'Hồ sơ xã/phường',
  compare_wards: 'So sánh địa bàn',
  rank_potential_wards: 'Chấm điểm MPI',
  find_pois_and_companies: 'Tìm PoI / DN',
  resolve_place: 'Định vị',
  measure_distance: 'Đo khoảng cách',
  analyze_catchment: 'Phân tích bán kính',
  control_map: 'Thao tác bản đồ',
  render_chart: 'Vẽ biểu đồ',
  get_internal_records: 'Dữ liệu nội bộ',
};

function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} className="chat-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function SimpleMarkdown({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  return (
    <div className="chat-md">
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} className="chat-md-gap" />;
        if (line.startsWith('### ')) {
          return <h4 key={i}>{renderInline(line.slice(4))}</h4>;
        }
        if (line.startsWith('## ')) {
          return <h4 key={i}>{renderInline(line.slice(3))}</h4>;
        }
        if (/^[-•*]\s+/.test(line)) {
          return (
            <div key={i} className="chat-md-li">
              <span className="chat-md-dot" />
              <span>{renderInline(line.replace(/^[-•*]\s+/, ''))}</span>
            </div>
          );
        }
        if (/^\d+\.\s+/.test(line)) {
          const num = line.match(/^(\d+\.)\s+/)?.[1];
          return (
            <div key={i} className="chat-md-li">
              <span className="chat-md-num">{num}</span>
              <span>{renderInline(line.replace(/^\d+\.\s+/, ''))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

interface ChatDrawerProps {
  open: boolean;
  onClose: () => void;
  apiUrl: string;
  mapState: {
    page: string;
    selectedWardName: string | null;
    populationMetric: string;
    basemapStyle: string;
    mode3DEnabled: boolean;
  };
  onExecuteMap: (actions: ChatMapAction[], overlays: ChatOverlay[]) => void;
  onSelectWard: (osmId: number) => void;
}

export default function ChatDrawer({
  open,
  onClose,
  apiUrl,
  mapState,
  onExecuteMap,
  onSelectWard,
}: ChatDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [wide, setWide] = useState(false);
  const [status, setStatus] = useState<ChatStatus | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch(`${apiUrl}/api/chat/status`)
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => {});
  }, [apiUrl]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-24)));
    } catch {
      // Ignore storage quota errors
    }
  }, [messages]);

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [messages, loading, open]);

  const sendMessage = async (textRaw?: string) => {
    const text = (textRaw ?? input).trim();
    if (!text || loading) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      ts: Date.now(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch(`${apiUrl}/api/chat`, {
        method: 'POST',
        headers: getInternalAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({
          messages: nextHistory.slice(-12).map((m) => ({ role: m.role, content: m.content })),
          mapState,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      const botMsg: ChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: data.reply || 'Đã hoàn tất.',
        mode: data.mode,
        toolTrace: data.toolTrace || [],
        mapActions: data.mapActions || [],
        overlays: data.overlays || [],
        charts: data.charts || [],
        ts: Date.now(),
      };
      setMessages((prev) => [...prev, botMsg]);

      if (botMsg.mapActions?.length || botMsg.overlays?.length) {
        onExecuteMap(botMsg.mapActions || [], botMsg.overlays || []);
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: `Xin lỗi, có lỗi khi xử lý: ${err?.message || 'Không rõ nguyên nhân'}.`,
          ts: Date.now(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  return (
    <aside className={`chat-drawer ${wide ? 'wide' : ''}`} aria-label="Trợ lý AI Marketing Research">
      <div className="chat-head">
        <div className="chat-head-left">
          <div className="chat-avatar">
            <Sparkles size={15} />
          </div>
          <div>
            <div className="chat-title">Trợ lý Marketing Research</div>
            <div className="chat-status-row">
              <span className={`chat-mode-dot ${status?.mode === 'local' ? 'local' : 'live'}`} />
              <span>
                {status?.mode === 'bedrock'
                  ? `AWS Bedrock • ${status.model.replace(/^global\.anthropic\./, '')}`
                  : status?.mode === 'gemini'
                  ? `Gemini • ${status.model}`
                  : status?.mode === 'openai'
                  ? `LLM • ${status.model}`
                  : 'Phân tích nhanh PostGIS (chưa gắn key LLM)'}
              </span>
            </div>
          </div>
        </div>
        <div className="chat-head-actions">
          <button
            className="expand-btn"
            onClick={() => setWide((w) => !w)}
            title={wide ? 'Thu gọn' : 'Mở rộng xem biểu đồ'}
          >
            {wide ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button
            className="expand-btn"
            onClick={() => {
              setMessages([]);
              localStorage.removeItem(STORAGE_KEY);
            }}
            title="Xóa lịch sử chat"
          >
            <Trash2 size={14} />
          </button>
          <button className="expand-btn" onClick={onClose} title="Đóng">
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="chat-body" ref={bodyRef}>
        {messages.length === 0 ? (
          <div className="chat-empty">
            <div className="chat-empty-icon">
              <Bot size={22} />
            </div>
            <h3>Hỏi đáp, tính bán kính &amp; thao tác bản đồ</h3>
            <p>
              Trả lời hoàn toàn từ dữ liệu thật PostGIS Ninh Bình (129 xã/phường, 32.8k PoI, Ookla,
              NASA ánh sáng đêm, OpenCelliD, 1,39M tòa nhà).
            </p>
            <div className="chat-chips">
              {QUICK_PROMPTS.map((q) => (
                <button key={q} className="chat-chip" onClick={() => sendMessage(q)}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`chat-msg ${m.role}`}>
              <div className="chat-bubble">
                {m.toolTrace && m.toolTrace.length > 0 && (
                  <div className="chat-tools">
                    {m.toolTrace.map((t, idx) => (
                      <span key={idx} className="chat-tool-pill">
                        {TOOL_LABELS[t.name] || t.name}
                      </span>
                    ))}
                  </div>
                )}
                <SimpleMarkdown content={m.content} />
                {m.charts?.map((c) => (
                  <ChatChart key={c.id} spec={c} onSelectWard={onSelectWard} />
                ))}
                {(Boolean(m.mapActions?.length) || Boolean(m.overlays?.length)) && (
                  <button
                    className="chat-replay-btn"
                    onClick={() => onExecuteMap(m.mapActions || [], m.overlays || [])}
                  >
                    <MapPin size={12} /> Xem lại trên bản đồ
                  </button>
                )}
              </div>
            </div>
          ))
        )}

        {loading && (
          <div className="chat-msg assistant">
            <div className="chat-bubble loading">
              <Loader2 size={14} className="spin" />
              <span>Đang truy vấn PostGIS &amp; phân tích...</span>
            </div>
          </div>
        )}
      </div>

      <form
        className="chat-input-bar"
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
      >
        <input
          className="chat-input"
          placeholder="Hỏi dân số bán kính 3km, khoảng cách, so sánh, bật lớp..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={loading}
        />
        <button className="chat-send-btn" type="submit" disabled={loading || !input.trim()}>
          <Send size={14} />
        </button>
      </form>
    </aside>
  );
}
