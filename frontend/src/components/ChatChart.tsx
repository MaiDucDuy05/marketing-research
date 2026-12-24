import { useState } from 'react';
import { Download, Maximize2, X } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ChatChartSpec } from '../types';

const PALETTE = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#0ea5e9', '#ef4444', '#0f172a'];

const TOOLTIP_STYLE = {
  background: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '8px',
  boxShadow: '0 8px 20px rgba(15, 23, 42, 0.08)',
  fontSize: '11.5px',
  padding: '6px 10px',
};

function compact(n: any): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return String(n ?? '');
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 10_000) return `${(v / 1_000).toFixed(0)}k`;
  return v.toLocaleString('vi-VN');
}

interface ChatChartProps {
  spec: ChatChartSpec;
  onSelectWard?: (osmId: number) => void;
}

export default function ChatChart({ spec, onSelectWard }: ChatChartProps) {
  const [expanded, setExpanded] = useState(false);

  const exportCsv = () => {
    const keys = [spec.x_key, ...spec.series.map((s) => s.key)];
    const header = [spec.x_key, ...spec.series.map((s) => s.label)].join(',');
    const rows = spec.data.map((d) =>
      keys.map((k) => `"${String(d[k] ?? '').replace(/"/g, '""')}"`).join(',')
    );
    const blob = new Blob(['\uFEFF' + [header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${spec.title.replace(/[^\wÀ-ỹ]+/g, '_').slice(0, 40)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderInner = (height: number) => {
    if (!spec.data?.length) return <div className="chat-chart-empty">Không có dữ liệu biểu đồ.</div>;
    const primary = spec.series[0];

    if (spec.chart_type === 'horizontal_bar') {
      return (
        <ResponsiveContainer width="100%" height={height}>
          <BarChart data={spec.data} layout="vertical" margin={{ top: 4, right: 16, left: 6, bottom: 2 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#eef2f6" />
            <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={compact} />
            <YAxis type="category" dataKey={spec.x_key} width={118} tick={{ fontSize: 10.5, fill: '#334155' }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v: any) => [`${Number(v).toLocaleString('vi-VN')} ${spec.unit || ''}`.trim(), primary?.label || '']} />
            {spec.series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={s.color || PALETTE[i % PALETTE.length]}
                radius={[0, 5, 5, 0]}
                barSize={16}
                style={onSelectWard ? { cursor: 'pointer' } : undefined}
                onClick={(entry: any) => {
                  const id = entry?.osm_id ?? entry?.payload?.osm_id;
                  if (id && onSelectWard) onSelectWard(Number(id));
                }}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      );
    }

    if (spec.chart_type === 'bar') {
      return (
        <ResponsiveContainer width="100%" height={height}>
          <BarChart data={spec.data} margin={{ top: 6, right: 8, left: -10, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f6" />
            <XAxis dataKey={spec.x_key} tick={{ fontSize: 10, fill: '#475569' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={compact} />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v: any) => [`${Number(v).toLocaleString('vi-VN')} ${spec.unit || ''}`.trim(), '']} />
            {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: 10.5 }} />}
            {spec.series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={s.color || PALETTE[i % PALETTE.length]}
                radius={[5, 5, 0, 0]}
                barSize={spec.series.length > 1 ? 14 : 26}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      );
    }

    if (spec.chart_type === 'line') {
      return (
        <ResponsiveContainer width="100%" height={height}>
          <LineChart data={spec.data} margin={{ top: 6, right: 10, left: -10, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f6" />
            <XAxis dataKey={spec.x_key} tick={{ fontSize: 10, fill: '#475569' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={compact} />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: 10.5 }} />}
            {spec.series.map((s, i) => (
              <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color || PALETTE[i % PALETTE.length]} strokeWidth={2.2} dot={{ r: 3 }} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      );
    }

    if (spec.chart_type === 'area') {
      return (
        <ResponsiveContainer width="100%" height={height}>
          <AreaChart data={spec.data} margin={{ top: 6, right: 10, left: -10, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f6" />
            <XAxis dataKey={spec.x_key} tick={{ fontSize: 10, fill: '#475569' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={compact} />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            {spec.series.map((s, i) => {
              const col = s.color || PALETTE[i % PALETTE.length];
              return <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={col} fill={col} fillOpacity={0.18} strokeWidth={2} />;
            })}
          </AreaChart>
        </ResponsiveContainer>
      );
    }

    if (spec.chart_type === 'pie') {
      const valKey = primary?.key || 'value';
      return (
        <ResponsiveContainer width="100%" height={height}>
          <PieChart>
            <Pie
              data={spec.data}
              dataKey={valKey}
              nameKey={spec.x_key}
              cx="50%"
              cy="50%"
              innerRadius={height * 0.22}
              outerRadius={height * 0.36}
              paddingAngle={2}
              stroke="none"
            >
              {spec.data.map((_, idx) => (
                <Cell key={idx} fill={PALETTE[idx % PALETTE.length]} />
              ))}
            </Pie>
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v: any) => [`${Number(v).toLocaleString('vi-VN')} ${spec.unit || ''}`.trim(), '']} />
            <Legend wrapperStyle={{ fontSize: 10.5 }} />
          </PieChart>
        </ResponsiveContainer>
      );
    }

    if (spec.chart_type === 'radar') {
      return (
        <ResponsiveContainer width="100%" height={height}>
          <RadarChart data={spec.data} cx="50%" cy="50%" outerRadius="70%">
            <PolarGrid stroke="#e2e8f0" />
            <PolarAngleAxis dataKey={spec.x_key} tick={{ fontSize: 10.5, fill: '#334155' }} />
            <PolarRadiusAxis domain={[0, 100]} tick={{ fontSize: 9, fill: '#94a3b8' }} />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            <Legend wrapperStyle={{ fontSize: 10.5 }} />
            {spec.series.map((s, i) => {
              const col = s.color || PALETTE[i % PALETTE.length];
              return <Radar key={s.key} name={s.label} dataKey={s.key} stroke={col} fill={col} fillOpacity={0.18} strokeWidth={2} />;
            })}
          </RadarChart>
        </ResponsiveContainer>
      );
    }

    if (spec.chart_type === 'scatter') {
      const yKey = spec.series[0]?.key || 'y';
      return (
        <ResponsiveContainer width="100%" height={height}>
          <ScatterChart margin={{ top: 8, right: 12, left: -8, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" />
            <XAxis type="number" dataKey={spec.x_key} name={spec.x_key} tick={{ fontSize: 10, fill: '#64748b' }} />
            <YAxis type="number" dataKey={yKey} name={spec.series[0]?.label || yKey} tick={{ fontSize: 10, fill: '#64748b' }} />
            <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ strokeDasharray: '3 3' }} />
            <Scatter name={spec.series[0]?.label || spec.title} data={spec.data} fill={spec.series[0]?.color || '#2563eb'} />
          </ScatterChart>
        </ResponsiveContainer>
      );
    }

    // composed (bar + line/area)
    return (
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={spec.data} margin={{ top: 8, right: 8, left: -12, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f6" />
          <XAxis dataKey={spec.x_key} tick={{ fontSize: 10, fill: '#475569' }} axisLine={false} tickLine={false} />
          <YAxis yAxisId="left" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={compact} />
          {spec.series.length > 1 && (
            <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: '#ea580c' }} axisLine={false} tickLine={false} />
          )}
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Legend wrapperStyle={{ fontSize: 10.5 }} />
          {spec.series.map((s, i) => {
            const col = s.color || PALETTE[i % PALETTE.length];
            const axisId = i === 0 ? 'left' : 'right';
            if (s.kind === 'line') return <Line key={s.key} yAxisId={axisId} type="monotone" dataKey={s.key} name={s.label} stroke={col} strokeWidth={2.2} dot={{ r: 3 }} />;
            if (s.kind === 'area') return <Area key={s.key} yAxisId={axisId} type="monotone" dataKey={s.key} name={s.label} stroke={col} fill={col} fillOpacity={0.18} />;
            return <Bar key={s.key} yAxisId={axisId} dataKey={s.key} name={s.label} fill={col} radius={[4, 4, 0, 0]} barSize={16} />;
          })}
        </ComposedChart>
      </ResponsiveContainer>
    );
  };

  return (
    <>
      <div className="chat-chart-card">
        <div className="chat-chart-head">
          <div>
            <div className="chat-chart-title">{spec.title}</div>
            {spec.subtitle && <div className="chat-chart-sub">{spec.subtitle}</div>}
          </div>
          <div className="chat-chart-actions">
            <button onClick={exportCsv} title="Tải CSV" aria-label="Tải CSV">
              <Download size={12} />
            </button>
            <button onClick={() => setExpanded(true)} title="Phóng to" aria-label="Phóng to">
              <Maximize2 size={12} />
            </button>
          </div>
        </div>
        {renderInner(spec.chart_type === 'horizontal_bar' ? Math.max(190, spec.data.length * 28) : 210)}
        {spec.insight && <div className="chat-chart-insight">{spec.insight}</div>}
      </div>

      {expanded && (
        <div className="chat-chart-modal-bg" onClick={() => setExpanded(false)}>
          <div className="chat-chart-modal" onClick={(e) => e.stopPropagation()}>
            <div className="chat-chart-head" style={{ marginBottom: 12 }}>
              <div>
                <div className="chat-chart-title" style={{ fontSize: 15 }}>{spec.title}</div>
                {spec.subtitle && <div className="chat-chart-sub">{spec.subtitle}</div>}
              </div>
              <button className="expand-btn" onClick={() => setExpanded(false)} aria-label="Đóng">
                <X size={16} />
              </button>
            </div>
            {renderInner(420)}
            {spec.insight && <div className="chat-chart-insight" style={{ marginTop: 10 }}>{spec.insight}</div>}
          </div>
        </div>
      )}
    </>
  );
}
