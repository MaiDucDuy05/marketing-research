import { buildSystemPrompt } from './systemPrompt.mjs';
import { TOOL_DECLARATIONS, executeTool } from './tools.mjs';

export function getLlmStatus() {
  const pref = (process.env.LLM_PROVIDER || '').toLowerCase();
  if ((pref === 'bedrock' || !pref) && process.env.BEDROCK_API_KEY) {
    return {
      mode: 'bedrock',
      model: process.env.LLM_MODEL || 'global.anthropic.claude-sonnet-4-6',
    };
  }
  if ((pref === 'gemini' || !pref) && process.env.GEMINI_API_KEY) {
    return {
      mode: 'gemini',
      model: process.env.LLM_MODEL || 'gemini-2.5-flash',
    };
  }
  if ((pref === 'openai' || !pref) && process.env.OPENAI_API_KEY) {
    return {
      mode: 'openai',
      model: process.env.LLM_MODEL || 'gpt-4o-mini',
    };
  }
  return {
    mode: 'local',
    model: 'rule-based-postgis-copilot',
  };
}

function fmt(n) {
  return Number(n ?? 0).toLocaleString('vi-VN');
}

function toGeminiSchema(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  if (schema.type) out.type = String(schema.type).toUpperCase();
  if (schema.description) out.description = schema.description;
  if (schema.enum) out.enum = schema.enum;
  if (schema.properties) {
    out.properties = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      out.properties[k] = toGeminiSchema(v);
    }
  }
  if (schema.items) out.items = toGeminiSchema(schema.items);
  if (schema.required) out.required = schema.required;
  return out;
}

async function runGemini(messages, mapState, pool, isInternalAuthed = false) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.LLM_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = messages.slice(-12).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(m.content || '') }],
  }));

  const toolDecls = TOOL_DECLARATIONS.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: toGeminiSchema(t.parameters),
  }));

  const ctx = { pool, mapActions: [], overlays: [], charts: [], toolTrace: [], isInternalAuthed };
  let finalReply = '';

  for (let step = 0; step < 5; step++) {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemPrompt(mapState) }] },
        contents,
        tools: [{ functionDeclarations: toolDecls }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 1600 },
      }),
      signal: AbortSignal.timeout(35000),
    });

    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(`Gemini HTTP ${resp.status}: ${errTxt.slice(0, 240)}`);
    }

    const data = await resp.json();
    const parts = data.candidates?.[0]?.content?.parts || [];
    const fnCalls = parts.filter((p) => p.functionCall);
    const texts = parts.filter((p) => p.text).map((p) => p.text);

    if (fnCalls.length === 0) {
      finalReply = texts.join('\n').trim();
      break;
    }

    contents.push({ role: 'model', parts });
    const fnResponses = [];
    for (const part of fnCalls) {
      const { name, args } = part.functionCall;
      ctx.toolTrace.push({ name, args });
      const result = await executeTool(name, args || {}, ctx);
      fnResponses.push({
        functionResponse: {
          name,
          response: result,
        },
      });
    }
    contents.push({ role: 'user', parts: fnResponses });
  }

  return {
    mode: 'gemini',
    model,
    reply: finalReply || 'Đã thực thi yêu cầu trên bản đồ và dữ liệu PostGIS.',
    toolTrace: ctx.toolTrace,
    mapActions: ctx.mapActions,
    overlays: ctx.overlays,
    charts: ctx.charts,
  };
}

async function runOpenAI(messages, mapState, pool, isInternalAuthed = false) {
  const apiKey = process.env.OPENAI_API_KEY;
  const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = process.env.LLM_MODEL || 'gpt-4o-mini';

  const convo = [
    { role: 'system', content: buildSystemPrompt(mapState) },
    ...messages.slice(-12).map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: String(m.content || ''),
    })),
  ];

  const tools = TOOL_DECLARATIONS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  const ctx = { pool, mapActions: [], overlays: [], charts: [], toolTrace: [], isInternalAuthed };
  let finalReply = '';

  for (let step = 0; step < 5; step++) {
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages: convo, tools, tool_choice: 'auto', temperature: 0.3 }),
      signal: AbortSignal.timeout(35000),
    });

    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(`OpenAI-compat HTTP ${resp.status}: ${errTxt.slice(0, 240)}`);
    }

    const data = await resp.json();
    const msg = data.choices?.[0]?.message;
    if (!msg) break;

    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      finalReply = msg.content || '';
      break;
    }

    convo.push(msg);
    for (const tc of msg.tool_calls) {
      const name = tc.function?.name;
      let args = {};
      try {
        args = JSON.parse(tc.function?.arguments || '{}');
      } catch {
        args = {};
      }
      ctx.toolTrace.push({ name, args });
      const result = await executeTool(name, args, ctx);
      convo.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(result),
      });
    }
  }

  return {
    mode: 'openai',
    model,
    reply: finalReply || 'Đã thực thi yêu cầu trên bản đồ và dữ liệu PostGIS.',
    toolTrace: ctx.toolTrace,
    mapActions: ctx.mapActions,
    overlays: ctx.overlays,
    charts: ctx.charts,
  };
}

// Built-in Vietnamese rule-based copilot when no LLM key is configured yet.
// Executes the exact same PostGIS tools, map actions, overlays, and Recharts specs!
function detectPoiCategory(text) {
  if (/trà sữa|cà phê|cafe|f&b|ăn uống|quán ăn|nhà hàng/i.test(text)) return 'Ẩm thực / F&B';
  if (/thuốc|y tế|phòng khám|bệnh viện|nha khoa/i.test(text)) return 'Y tế';
  if (/bán lẻ|siêu thị|tạp hóa|cửa hàng|tiện lợi|shop/i.test(text)) return 'Bán lẻ / Cửa hàng';
  if (/trường|giáo dục|học|đại học|trung tâm/i.test(text)) return 'Giáo dục';
  if (/khách sạn|du lịch|lưu trú|homestay|resort/i.test(text)) return 'Du lịch / Lưu trú';
  if (/ngân hàng|tài chính|atm/i.test(text)) return 'Tài chính / Ngân hàng';
  return null;
}

async function runLocalCopilot(messages, mapState, pool, isInternalAuthed = false) {
  const userText = String(messages[messages.length - 1]?.content || '').trim();
  const low = userText.toLowerCase();
  const ctx = { pool, mapActions: [], overlays: [], charts: [], toolTrace: [], isInternalAuthed };
  const call = async (name, args) => {
    ctx.toolTrace.push({ name, args });
    return executeTool(name, args, ctx);
  };

  const pack = (reply) => ({
    mode: 'local',
    model: 'rule-based-postgis-copilot',
    reply,
    toolTrace: ctx.toolTrace,
    mapActions: ctx.mapActions,
    overlays: ctx.overlays,
    charts: ctx.charts,
  });

  // 1. Clear overlays
  if (/xóa.*(vùng|vòng tròn|đường vẽ|overlay)|clear/i.test(low)) {
    await call('control_map', { clear_overlays: true });
    return pack('Đã xóa toàn bộ vòng tròn và đường đo khoảng cách trên bản đồ.');
  }

  // 1b. Internal records (Kotler MIS — strictly gated behind login)
  if (/nội bộ|doanh thu|lợi nhuận|giá vốn|roas|tồn kho|đứt hàng|crm|khách hàng thân thiết|chi phí marketing|cửa hàng nội bộ|cửa hàng của mình/i.test(low)) {
    let scope = 'overview';
    if (/theo tháng|mỗi tháng|xu hướng.*tháng|hàng tháng/i.test(low)) scope = 'monthly';
    else if (/crm|khách hàng|phân khúc|ltv|thân thiết/i.test(low)) scope = 'crm';
    else if (/tồn kho|đứt hàng|hết hàng/i.test(low)) scope = 'inventory';
    else if (/chưa có cửa hàng|bỏ ngỏ|chưa khai thác|rwi cao/i.test(low)) scope = 'untapped_high_rwi';
    else if (/theo phường|theo xã|phường nào|xã nào|địa bàn|so với thị trường/i.test(low)) scope = 'by_ward';

    const data = await call('get_internal_records', { scope, limit: 10 });
    if (data.locked) {
      return pack(
        `### Dữ liệu nội bộ đang được khóa\n${data.message}\n\nVui lòng mở đường dẫn \`/internal\` và đăng nhập tài khoản quản trị để tra cứu doanh thu, lợi nhuận, tồn kho và CRM.`
      );
    }
    if (!data.has_data) {
      return pack(data.message || 'Chưa có dữ liệu nội bộ nào được nạp.');
    }
    const demoNote = data.is_demo_included
      ? '\n\n*Lưu ý minh bạch: Đang bao gồm dữ liệu mô phỏng có cờ `is_demo = true`.*'
      : '';

    if (scope === 'monthly' && Array.isArray(data.monthly)) {
      await call('render_chart', {
        chart_type: 'composed',
        title: 'Xu hướng doanh thu & lợi nhuận ròng nội bộ theo tháng',
        subtitle: data.is_demo_included ? 'Bao gồm dữ liệu mẫu DEMO' : 'Dữ liệu nội bộ đã import',
        x_key: 'month',
        unit: 'đ',
        series: [
          { key: 'revenue', label: 'Doanh thu', color: '#2563eb', kind: 'bar' },
          { key: 'net_profit', label: 'Lợi nhuận ròng', color: '#059669', kind: 'line' },
        ],
        data: data.monthly,
      });
      const totalRev = data.monthly.reduce((s, r) => s + Number(r.revenue || 0), 0);
      const totalNet = data.monthly.reduce((s, r) => s + Number(r.net_profit || 0), 0);
      return pack(
        `### Xu hướng doanh thu nội bộ (${data.monthly.length} tháng)\n- **Tổng doanh thu:** **${fmt(totalRev)} đ**\n- **Tổng lợi nhuận ròng:** **${fmt(totalNet)} đ**${demoNote}`
      );
    }

    if (scope === 'crm' && Array.isArray(data.segments)) {
      await call('render_chart', {
        chart_type: 'bar',
        title: 'Phân khúc khách hàng CRM nội bộ',
        x_key: 'segment',
        unit: 'đ',
        series: [{ key: 'spend', label: 'Tổng chi tiêu', color: '#7c3aed' }],
        data: data.segments,
      });
      return pack(
        `### Phân khúc khách hàng CRM (${data.customers} khách)\n` +
          data.segments
            .map((s) => `- **${s.segment}:** ${s.customers} khách • Chi tiêu **${fmt(s.spend)} đ** • LTV TB **${fmt(s.avg_ltv)} đ**`)
            .join('\n') +
          demoNote
      );
    }

    if (scope === 'inventory' && Array.isArray(data.stockout_alerts)) {
      return pack(
        `### Cảnh báo tồn kho / đứt hàng (${data.stockout_alerts.length} dòng cao nhất)\n` +
          data.stockout_alerts
            .map((r) => `- **${r.store_name}** (${r.ward_name || '—'}) • ${r.month} • ${r.product_category}: đứt hàng **${r.stockout_days} ngày** (tồn ${r.stock_qty})`)
            .join('\n') +
          demoNote
      );
    }

    if (scope === 'untapped_high_rwi' && Array.isArray(data.untapped_high_rwi_wards)) {
      return pack(
        `### Xã/phường giàu có (RWI cao) chưa có cửa hàng nội bộ\n` +
          data.untapped_high_rwi_wards
            .map((w, i) => `${i + 1}. **${w.name}** — RWI **${Number(w.rwi_mean).toFixed(3)}** • **${fmt(w.population)}** dân • Digital **${w.digital_score ?? '—'}đ**`)
            .join('\n') +
          demoNote
      );
    }

    if (scope === 'by_ward' && Array.isArray(data.wards)) {
      await call('render_chart', {
        chart_type: 'horizontal_bar',
        title: 'Doanh thu nội bộ theo xã/phường',
        x_key: 'name',
        unit: 'đ',
        series: [{ key: 'revenue', label: 'Doanh thu', color: '#059669' }],
        data: data.wards,
      });
      return pack(
        `### Doanh thu nội bộ theo địa bàn\n` +
          data.wards
            .map((w) => `- **${w.name}:** **${fmt(w.revenue)} đ** (${w.store_count} CH, biên gộp **${w.gross_margin_pct}%**, ROAS **${w.roas}×**)`)
            .join('\n') +
          demoNote
      );
    }

    const s = data.summary || {};
    await call('render_chart', {
      chart_type: 'bar',
      title: 'Tổng quan hiệu quả tài chính nội bộ',
      subtitle: `${data.stores} cửa hàng • ${data.sales_rows} dòng bán hàng • ${data.customers} khách CRM`,
      x_key: 'metric',
      unit: 'đ',
      series: [{ key: 'value', label: 'Giá trị (VND)', color: '#059669' }],
      data: [
        { metric: 'Doanh thu', value: Number(s.total_revenue || 0) },
        { metric: 'Lợi nhuận gộp', value: Number(s.gross_profit || 0) },
        { metric: 'Chi phí MKT', value: Number(s.marketing_cost || 0) },
        { metric: 'Lợi nhuận ròng', value: Number(s.net_profit || 0) },
      ],
    });
    return pack(
      [
        `### Tổng quan Dữ liệu Nội bộ`,
        `- **Quy mô:** **${data.stores} cửa hàng** • **${fmt(s.total_orders)} đơn** • **${data.customers} khách CRM**.`,
        `- **Doanh thu:** **${fmt(s.total_revenue)} đ**`,
        `- **Lợi nhuận gộp:** **${fmt(s.gross_profit)} đ**`,
        `- **Chi phí marketing:** **${fmt(s.marketing_cost)} đ** (ROAS **${s.roas}×**)`,
        `- **Lợi nhuận ròng:** **${fmt(s.net_profit)} đ**`,
      ].join('\n') + demoNote
    );
  }

  // 2. Pure map toggle commands (nightlights, 3D, dark basemap, etc.)
  const wantsNightlights = /ánh sáng đêm|kinh tế đêm|nasa|viirs|black marble/i.test(low);
  const wants3D = /\b3d\b|tòa nhà 3d|nghiêng/i.test(low);
  const wantsDark = /nền tối|chế độ tối|dark/i.test(low);
  const wantsLight = /nền sáng|chế độ sáng/i.test(low);
  const wantsBTS = /bts|trạm sóng|nhà mạng|viettel|mobifone|vinaphone/i.test(low);
  const wantsOokla = /ookla|tốc độ mạng|4g|5g|internet|sẵn sàng số|digital/i.test(low);
  const wantsKcn = /kcn|khu công nghiệp|công nghiệp/i.test(low);

  if (/bật|tắt|chuyển|đổi nền|bay tới|zoom tới|mở lớp|hiển thị/i.test(low) && !/bán kính|khoảng cách|so sánh|tiềm năng/i.test(low)) {
    const cm = { set_layers: {} };
    const turnOff = /tắt/i.test(low);
    if (wantsNightlights) {
      cm.set_layers.nightlights = !turnOff;
      if (!turnOff) cm.set_metric = 'ntl_mean_2025';
    }
    if (wantsBTS) cm.set_layers.cellTowers = !turnOff;
    if (wantsOokla) {
      cm.set_layers.connectivity = !turnOff;
      if (!turnOff) cm.set_metric = 'digital_score';
    }
    if (wantsKcn) cm.set_layers.landUse = !turnOff;
    if (wantsDark) cm.set_basemap = 'tomtom-night';
    if (wantsLight) cm.set_basemap = 'osm-bright';
    if (wants3D) cm.set_3d = { enabled: !turnOff, buildings: true };

    const flyMatch = userText.match(/(?:bay tới|zoom tới|tới|đến|xem)\s+((?:phường|xã)?\s*[A-Za-zÀ-ỹ\s]{2,28})/i);
    if (flyMatch && !/nền tối|nền sáng|chế độ/i.test(flyMatch[1])) {
      const target = flyMatch[1].replace(/\s*(3d|nền tối|nhé|đi|giúp).*$/i, '').trim();
      if (target.length >= 2) cm.fly_to_ward = target;
    }

    if (Object.keys(cm.set_layers).length === 0) delete cm.set_layers;
    const res = await call('control_map', cm);
    return pack(
      `Đã thao tác trực tiếp trên bản đồ WeMap (${res.action_count} hành động${res.flew_to ? `, bay tới **${res.flew_to}**` : ''}). Bạn có thể tiếp tục hỏi về dân số, bán kính hoặc vẽ biểu đồ cho khu vực này!`
    );
  }

  // 3. Catchment / Radius Analysis
  const radMatch = userText.match(/(?:bán kính|trong vòng|quanh)\s*(\d+(?:[.,]\d+)?)\s*km/i) || userText.match(/(\d+(?:[.,]\d+)?)\s*km\s*quanh/i);
  if (radMatch) {
    const radiusKm = Number(radMatch[1].replace(',', '.'));
    let centerQuery = '';
    const afterQuanh = userText.match(/quanh\s+([^,?.]+?)(?:\s+có|\s+vẽ|\s+và|\s+thì|\?|$)/i);
    if (afterQuanh) centerQuery = afterQuanh[1].trim();
    else centerQuery = mapState?.selectedWardName || 'Phường Hoa Lư';
    centerQuery = centerQuery.replace(/\b\d+(?:[.,]\d+)?\s*km\b/gi, '').trim() || 'Phường Hoa Lư';

    const poiCat = detectPoiCategory(userText);
    const data = await call('analyze_catchment', { center: centerQuery, radius_km: radiusKm, poi_category: poiCat || undefined });
    if (data.error) return pack(data.error);

    await call('render_chart', {
      chart_type: 'bar',
      title: `Cơ cấu dân số tiềm năng — bán kính ${data.radius_km} km quanh ${data.center.name}`,
      subtitle: `Ước tính tổng ${fmt(data.population_estimate)} người (${data.wards_touched} xã/phường giao cắt)`,
      x_key: 'group',
      unit: 'người',
      series: [{ key: 'value', label: 'Dân số ước tính', color: '#2563eb' }],
      data: [
        { group: 'Trẻ em (0–4)', value: data.demographics.children_0_4 },
        { group: 'Thanh niên (15–24)', value: data.demographics.youth_15_24 },
        { group: 'Nữ (15–49)', value: data.demographics.women_15_49 },
        { group: 'Cao tuổi (60+)', value: data.demographics.elderly_60p },
      ],
      insight: `Mức giàu có Meta RWI TB ${data.avg_rwi ?? '—'} • Tốc độ mạng Digital ${data.avg_digital ?? '—'}đ • ${fmt(data.pois.total_pois)} PoI trong vùng.`,
    });

    const lines = [
      `### Phân tích vùng phục vụ **${data.radius_km} km** quanh **${data.center.name}**`,
      `- **Dân số ước tính:** **${fmt(data.population_estimate)} người** (giao cắt ${data.wards_touched} xã/phường).`,
      `- **Nhóm mục tiêu:** Thanh niên 15–24: **${fmt(data.demographics.youth_15_24)}** • Nữ 15–49: **${fmt(data.demographics.women_15_49)}** • Trẻ em 0–4: **${fmt(data.demographics.children_0_4)}** • 60+: **${fmt(data.demographics.elderly_60p)}**.`,
      `- **Đối thủ & Thị trường:** **${fmt(data.pois.total_pois)} PoI**${poiCat ? ` (riêng **${poiCat}**: **${fmt(data.pois.competitor_pois)} điểm**)` : ''} • **${fmt(data.companies)} doanh nghiệp**.`,
      `- **Chỉ số khu vực:** RWI TB **${data.avg_rwi ?? '—'}** • Digital **${data.avg_digital ?? '—'}đ** • Mạng Mobile **${data.infrastructure.mobile_dl_mbps ?? '—'} Mbps** / Fixed **${data.infrastructure.fixed_dl_mbps ?? '—'} Mbps** • Ánh sáng đêm **${data.avg_ntl_2025 ?? '—'} nW** • **${data.infrastructure.cell_towers} trạm BTS** • **${data.infrastructure.industrial_zones} KCN/nhà máy**.`,
      data.buildings?.buildings_in_zone != null
        ? `- **Mật độ xây dựng thực tế:** **${fmt(data.buildings.buildings_in_zone)} tòa nhà** (${fmt(data.buildings.total_footprint_m2)} m² sàn).`
        : null,
      `*Đã vẽ vòng tròn bán kính ${data.radius_km} km trực tiếp lên bản đồ WeMap. Lưu ý: dân số phân bổ theo tỷ lệ giao diện tích xã/phường.*`,
    ].filter(Boolean);

    return pack(lines.join('\n'));
  }

  // 4. Distance measurement
  const distMatch = userText.match(/(?:từ)\s+(.+?)\s+(?:đến|tới)\s+([^?.]+?)(?:\s+bao nhiêu|\s+là|\s+mất|\s+và|\s+vẽ|\?|$)/i);
  if (/khoảng cách|bao xa|mất bao lâu/i.test(low) && distMatch) {
    const res = await call('measure_distance', { origin: distMatch[1].trim(), destination: distMatch[2].trim() });
    if (res.error) return pack(res.error);
    return pack([
      `### Khoảng cách **${res.origin.name}** → **${res.destination.name}**`,
      `- **Đường chim bay (ST_DistanceSphere):** **${res.straight_line_km} km**`,
      `- **Ước tính đường bộ (×1,28):** **~${res.estimated_road_km} km**`,
      `- **Thời gian di chuyển ước tính:** Xe máy **~${res.estimated_motorbike_minutes} phút** • Ô tô **~${res.estimated_car_minutes} phút**.`,
      `*Đã vẽ đường nối và ghim 2 đầu trên bản đồ WeMap.*`,
    ].join('\n'));
  }

  // 5. Compare wards (radar chart)
  if (/so sánh/i.test(low)) {
    const body = userText.replace(/.*so sánh/i, '').replace(/bằng biểu đồ.*|giúp tôi.*|nhé.*|\?/gi, '').trim();
    const parts = body.split(/,| và | với |\s+-\s+/i).map((s) => s.trim()).filter((s) => s.length >= 2);
    const wardNames = parts.length >= 2 ? parts.slice(0, 4) : ['Phường Phủ Lý', 'Phường Hoa Lư', 'Phường Nam Định'];
    const data = await call('compare_wards', { wards: wardNames });
    if (!data.wards.length) {
      return pack('Chưa nhận diện được tên xã/phường cần so sánh. Hãy thử: *"So sánh Phủ Lý, Hoa Lư và Nam Định"*.');
    }
    const maxPop = Math.max(1, ...data.wards.map((w) => w.population || 0));
    const maxRwi = Math.max(0.1, ...data.wards.map((w) => w.rwi_mean || 0));
    const maxDig = Math.max(1, ...data.wards.map((w) => w.digital_score || 0));
    const maxNtl = Math.max(1, ...data.wards.map((w) => w.ntl_mean_2025 || 0));
    const maxPoi = Math.max(1, ...data.wards.map((w) => w.poi_per_10k || 0));
    const palette = ['#2563eb', '#059669', '#d97706', '#7c3aed'];
    const radarData = [
      { metric: 'Dân số', ...Object.fromEntries(data.wards.map((w) => [w.name, Math.round((w.population / maxPop) * 100)])) },
      { metric: 'Sức mua RWI', ...Object.fromEntries(data.wards.map((w) => [w.name, Math.round(((w.rwi_mean || 0) / maxRwi) * 100)])) },
      { metric: 'Digital Ookla', ...Object.fromEntries(data.wards.map((w) => [w.name, Math.round(((w.digital_score || 0) / maxDig) * 100)])) },
      { metric: 'Kinh tế đêm', ...Object.fromEntries(data.wards.map((w) => [w.name, Math.round(((w.ntl_mean_2025 || 0) / maxNtl) * 100)])) },
      { metric: 'Mật độ PoI', ...Object.fromEntries(data.wards.map((w) => [w.name, Math.round(((w.poi_per_10k || 0) / maxPoi) * 100)])) },
    ];
    await call('render_chart', {
      chart_type: 'radar',
      title: `So sánh đa chiều: ${data.wards.map((w) => w.name).join(' vs ')}`,
      subtitle: 'Chuẩn hóa thang 0–100 theo giá trị cao nhất trong nhóm so sánh',
      x_key: 'metric',
      unit: 'điểm',
      series: data.wards.map((w, i) => ({ key: w.name, label: w.name, color: palette[i % palette.length] })),
      data: radarData,
    });
    const summary = data.wards.map(
      (w) =>
        `- **${w.name}:** **${fmt(w.population)}** dân • RWI **${Number(w.rwi_mean || 0).toFixed(3)}** • PoI/10k: **${w.poi_per_10k}** • Digital **${w.digital_score ?? '—'}đ** • Đêm 2025 **${w.ntl_mean_2025 ?? '—'} nW** (+${w.ntl_growth_22_25_pct ?? 0}%) • **${w.cell_tower_count ?? 0}** BTS.`
    );
    return pack(`### Kết quả so sánh\n${summary.join('\n')}`);
  }

  // 6. Site selection / Potential ranking
  if (/tiềm năng|mở quán|mở cửa hàng|nên mở|xếp hạng|top|đề xuất/i.test(low)) {
    const poiCat = detectPoiCategory(userText);
    const focus = wantsKcn
      ? 'industrial_b2b'
      : wantsNightlights
      ? 'night_economy'
      : wantsOokla
      ? 'digital_ecom'
      : poiCat === 'Ẩm thực / F&B'
      ? 'youth_fb'
      : 'balanced';
    const data = await call('rank_potential_wards', { goal: userText, poi_category: poiCat || undefined, focus, limit: 7 });
    await call('render_chart', {
      chart_type: 'horizontal_bar',
      title: `Top 7 địa bàn tiềm năng${poiCat ? ` — ${poiCat}` : ''}`,
      subtitle: `Điểm tổng hợp MPI (0–100) theo bộ trọng số "${focus}"`,
      x_key: 'name',
      unit: 'điểm',
      series: [{ key: 'score', label: 'Điểm MPI', color: '#059669' }],
      data: data.top_wards.map((w) => ({ name: w.name, score: w.score, osm_id: w.osm_id })),
    });
    if (data.top_wards[0]) {
      await call('control_map', { fly_to_ward: data.top_wards[0].name });
    }
    const bullets = data.top_wards.map(
      (w, i) =>
        `${i + 1}. **${w.name}** — **${w.score}đ** (${fmt(w.population)} dân, RWI **${Number(w.rwi_mean).toFixed(2)}**, ${poiCat ? `${w.competitor_count} đối thủ ${poiCat}` : `${w.poi_per_10k} PoI/10k`}, Digital **${w.digital_score}đ**)`
    );
    return pack(
      `### Top 7 xã/phường tiềm năng\n${bullets.join('\n')}\n\n*Đã bay tới vị trí dẫn đầu **${data.top_wards[0]?.name}** trên bản đồ. Click từng thanh trên biểu đồ để xem địa bàn tương ứng.*`
    );
  }

  // 7. Telecom / Carrier chart
  if (wantsBTS) {
    const ov = await call('get_province_overview', { topic: 'telecom' });
    await call('render_chart', {
      chart_type: 'pie',
      title: 'Thị phần trạm BTS di động tại Ninh Bình (OpenCelliD MCC 452)',
      subtitle: `${ov.telecom_carriers.reduce((s, c) => s + c.towers, 0)} trạm BTS`,
      x_key: 'carrier',
      unit: 'trạm',
      series: [{ key: 'towers', label: 'Số trạm BTS' }],
      data: ov.telecom_carriers,
    });
    await call('control_map', { set_layers: { cellTowers: true } });
    return pack(
      `Đã bật lớp **Trạm BTS viễn thông** trên bản đồ.\n` +
        ov.telecom_carriers.map((c) => `- **${c.carrier}:** ${c.towers} trạm (${c.lte_5g} trạm 4G/5G)`).join('\n')
    );
  }

  // 8. Climate seasonality chart
  if (/mưa|nhiệt độ|thời tiết|khí hậu|mùa vụ/i.test(low)) {
    const hub = /phủ lý/i.test(low) ? 'Phủ Lý' : /nam định/i.test(low) ? 'Nam Định' : /giao thủy/i.test(low) ? 'Giao Thủy' : 'Hoa Lư';
    const ov = await call('get_province_overview', { topic: 'climate', climate_hub: hub });
    await call('render_chart', {
      chart_type: 'composed',
      title: `Mùa vụ khí hậu 2025 — ${hub} (Open-Meteo ERA5)`,
      subtitle: 'Lượng mưa (mm) và nhiệt độ trung bình (°C) theo tháng',
      x_key: 'month',
      series: [
        { key: 'precip_mm', label: 'Lượng mưa (mm)', color: '#60a5fa', kind: 'bar' },
        { key: 'temp_avg_c', label: 'Nhiệt độ TB (°C)', color: '#ea580c', kind: 'line' },
      ],
      data: (ov.climate_monthly || []).map((r) => ({ ...r, month: `T${r.month}` })),
    });
    const peak = [...(ov.climate_monthly || [])].sort((a, b) => b.precip_mm - a.precip_mm)[0];
    return pack(
      `### Khí hậu 2025 tại **${hub}**\n- Tháng mưa nhiều nhất: **Tháng ${peak?.month}** (**${peak?.precip_mm} mm**, ${peak?.rainy_days} ngày mưa).\n- Gợi ý Marketing: tối ưu giao hàng & khuyến mãi mùa mưa (T6–T9) và đẩy mạnh chiến dịch du lịch / F&B ngoài trời vào mùa khô mát.`
    );
  }

  // 9. Default: Province Overview
  const ov = await call('get_province_overview', { topic: 'all' });
  const t = ov.totals;
  await call('render_chart', {
    chart_type: 'pie',
    title: 'Cơ cấu phủ đất toàn tỉnh (ESA WorldCover 10m)',
    subtitle: 'Trung bình 129 xã/phường',
    x_key: 'name',
    unit: '%',
    series: [{ key: 'value', label: 'Tỷ trọng (%)' }],
    data: [
      { name: 'Nông nghiệp', value: Number(t.avg_crop_pct) },
      { name: 'Rừng / Cây xanh', value: Number(t.avg_tree_pct) },
      { name: 'Đất xây dựng', value: Number(t.avg_built_pct) },
      { name: 'Mặt nước', value: Number(t.avg_water_pct) },
    ],
  });
  return pack([
    `### Tổng quan Marketing Research — Tỉnh Ninh Bình`,
    `- **Quy mô:** **${fmt(t.population)} dân** • **${t.wards} xã/phường** (${t.phuong} phường, ${t.xa} xã) • **${t.area_km2} km²**.`,
    `- **Thị trường:** **${fmt(t.pois)} PoI** • **${fmt(t.companies)} DN** • **${fmt(t.roads)} đoạn đường** • RWI TB **${t.avg_rwi}**.`,
    `- **Số & Kinh tế đêm:** Digital **${t.avg_digital_score}đ** • Bức xạ đêm NASA tăng **+${ov.nightlights.growth_pct}%** (2022→2025) • **${ov.land_use.industrial_zones} KCN/nhà máy (${fmt(ov.land_use.industrial_ha)} ha)**.`,
    ``,
    `Hãy thử hỏi: *"Trong bán kính 3 km quanh Phường Hoa Lư có bao nhiêu dân và quán F&B?"*, *"Khoảng cách từ Phủ Lý đến Nam Định?"*, hoặc *"So sánh Phủ Lý, Hoa Lư và Nam Định"*.`,
  ].join('\n'));
}

async function runBedrock(messages, mapState, pool, isInternalAuthed = false) {
  const apiKey = process.env.BEDROCK_API_KEY;
  const region = process.env.AWS_REGION || 'ap-southeast-1';
  const model = process.env.LLM_MODEL || 'global.anthropic.claude-sonnet-4-6';
  const url = `https://bedrock-runtime.${region}.amazonaws.com/model/${encodeURIComponent(model)}/converse`;

  const bedrockMessages = messages.slice(-12).map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: [{ text: String(m.content || '') }],
  }));

  // Ensure conversation starts with a user message as required by Bedrock Converse
  while (bedrockMessages.length > 0 && bedrockMessages[0].role !== 'user') {
    bedrockMessages.shift();
  }

  const toolConfig = {
    tools: TOOL_DECLARATIONS.map((t) => ({
      toolSpec: {
        name: t.name,
        description: t.description,
        inputSchema: { json: t.parameters },
      },
    })),
  };

  const ctx = { pool, mapActions: [], overlays: [], charts: [], toolTrace: [], isInternalAuthed };
  let finalReply = '';

  for (let step = 0; step < 6; step++) {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        system: [{ text: buildSystemPrompt(mapState) }],
        messages: bedrockMessages,
        toolConfig,
        inferenceConfig: { maxTokens: 1800, temperature: 0.25 },
      }),
      signal: AbortSignal.timeout(45000),
    });

    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(`Bedrock HTTP ${resp.status}: ${errTxt.slice(0, 260)}`);
    }

    const data = await resp.json();
    const assistantMsg = data.output?.message;
    const contentBlocks = assistantMsg?.content || [];
    const toolUses = contentBlocks.filter((b) => b.toolUse);
    const texts = contentBlocks
      .filter((b) => typeof b.text === 'string')
      .map((b) => b.text.replace(/<thinking>[\s\S]*?<\/thinking>\s*/gi, '').trim())
      .filter(Boolean);

    if (toolUses.length === 0) {
      finalReply = texts.join('\n').trim();
      break;
    }

    bedrockMessages.push({ role: 'assistant', content: contentBlocks });
    const toolResults = [];
    for (const block of toolUses) {
      const { toolUseId, name, input } = block.toolUse;
      ctx.toolTrace.push({ name, args: input || {} });
      const result = await executeTool(name, input || {}, ctx);
      toolResults.push({
        toolResult: {
          toolUseId,
          content: [{ json: JSON.parse(JSON.stringify(result)) }],
        },
      });
    }
    bedrockMessages.push({ role: 'user', content: toolResults });
  }

  return {
    mode: 'bedrock',
    model,
    reply: finalReply || 'Đã thực thi yêu cầu trên bản đồ và dữ liệu PostGIS.',
    toolTrace: ctx.toolTrace,
    mapActions: ctx.mapActions,
    overlays: ctx.overlays,
    charts: ctx.charts,
  };
}

export async function handleChat({ messages, mapState, pool, isInternalAuthed = false }) {
  const status = getLlmStatus();
  if (status.mode === 'bedrock') {
    return runBedrock(messages, mapState, pool, isInternalAuthed);
  }
  if (status.mode === 'gemini') {
    return runGemini(messages, mapState, pool, isInternalAuthed);
  }
  if (status.mode === 'openai') {
    return runOpenAI(messages, mapState, pool, isInternalAuthed);
  }
  return runLocalCopilot(messages, mapState, pool, isInternalAuthed);
}
