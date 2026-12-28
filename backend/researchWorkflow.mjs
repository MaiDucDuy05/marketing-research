// Kotler & Armstrong (17e) Ch.4 — 4-Step Marketing Research Workflow API
// Smart domain inference from project title + REAL PostGIS PoI competitor keyword filtering
// + demographic-specific demand weighting + Secondary Data 4-criteria audit + Primary Survey CSV + STP/4Ps report.

import { bedrockConverse, isBedrockEnabled } from './chat/bedrockClient.mjs';

const DEFAULT_WEIGHTS_BY_GOAL = {
  new_store: { pop: 35, rwi: 35, gap: 20, road: 10 },
  pricing: { pop: 20, rwi: 50, gap: 15, road: 15 },
  competitor: { pop: 25, rwi: 25, gap: 35, road: 15 },
  expansion: { pop: 30, rwi: 30, gap: 25, road: 15 },
  campaign: { pop: 40, rwi: 30, gap: 10, road: 20 },
};

const GOAL_LABELS = {
  new_store: 'Mở cửa hàng / Điểm bán mới',
  pricing: 'Định giá phân tầng theo sức mua',
  competitor: 'Phân tích đối thủ & bão hòa cung',
  expansion: 'Mở rộng vùng White Space',
  campaign: 'Chiến dịch Marketing / O2O',
};

const TYPE_LABELS = {
  exploratory: 'Khám phá (Exploratory)',
  descriptive: 'Mô tả (Descriptive)',
  causal: 'Nhân quả (Causal)',
};

const DEMO_LABELS = {
  all: 'Toàn dân số',
  women_15_49: 'Nữ 15–49 tuổi',
  youth_15_24: 'Thanh niên 15–24 tuổi',
  elderly_60p: 'Người cao tuổi 60+',
  children_0_5: 'Trẻ em 0–4 tuổi',
};

const DEFAULT_QUESTIONS = [
  'Bạn thường chi trả bao nhiêu cho mỗi lần mua/sử dụng dịch vụ thuộc nhóm ngành này? (VNĐ)',
  'Mức độ hài lòng của bạn với các điểm bán hiện có tại xã/phường sinh sống (1–5)?',
  'Khả năng bạn giới thiệu một thương hiệu mới chất lượng tương xứng cho người quen (NPS 0–10)?',
  'Kênh mua sắm / tiếp nhận thông tin ưu tiên của bạn là gì?',
  'Rào cản lớn nhất khiến bạn chưa chọn các thương hiệu hiện tại tại khu vực?',
];

function stripPrefix(s) {
  return String(s || '')
    .trim()
    .replace(/^(phường|xã|thị trấn|tp\.?|thành phố|tỉnh)\s+/i, '')
    .trim();
}

function normText(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function inferBriefFromTitle(title) {
  const t = normText(title);
  const rules = [
    {
      match: /\b(nail|mong|lash|noi mi|mi|manicure|pedicure)\b/,
      category: 'Thương mại / Dịch vụ',
      keyword: 'nail,lash,nail_salon,beauty_salon',
      demo: 'women_15_49',
      goal: 'new_store',
      segment: 'Nữ 15–49 tuổi có thu nhập ổn định tại phường trung tâm, khu dân cư đông & gần KCN.',
      weights: { pop: 30, rwi: 40, gap: 20, road: 10 },
      wtpBase: [120000, 180000, 250000, 350000],
      channels: ['TikTok / Reels', 'Facebook / Zalo', 'Giới thiệu bạn bè', 'Tại tiệm / Google Maps'],
      barriers: ['Chưa tìm được tiệm làm đẹp bền', 'Giá dịch vụ chưa minh bạch', 'Phải chờ lâu cuối tuần', 'Mẫu mã chưa đa dạng'],
      questions: [
        'Mức chi trả trung bình mỗi lần làm nail/mi của bạn là bao nhiêu? (VNĐ)',
        'Mức độ hài lòng với các tiệm nail hiện tại ở khu vực bạn sống (1–5)?',
        'Bạn có sẵn sàng giới thiệu tiệm nail mới uy tín cho bạn bè (NPS 0–10)?',
        'Bạn thường tìm & đặt lịch tiệm nail qua kênh nào?',
        'Rào cản lớn nhất khi chọn tiệm nail tại địa phương?',
      ],
    },
    {
      match: /\b(spa|tham my|lam dep|salon|toc|hair|massage|skin|beauty|my pham)\b/,
      category: 'Thương mại / Dịch vụ',
      keyword: 'spa,salon,beauty,toc,tham my,massage',
      demo: 'women_15_49',
      goal: 'new_store',
      segment: 'Nữ 15–49 tuổi và khách du lịch có mức chi trả khá trở lên (RWI ≥ 0,65).',
      weights: { pop: 25, rwi: 45, gap: 20, road: 10 },
      wtpBase: [200000, 350000, 500000, 800000],
      channels: ['Facebook / Zalo', 'TikTok / Reels', 'Google Maps / Review', 'Giới thiệu bạn bè'],
      barriers: ['Lo ngại chất lượng / uy tín', 'Giá liệu trình cao', 'Xa trung tâm', 'Khó đặt lịch khung giờ tối'],
    },
    {
      match: /\b(tra sua|milk tea|boba)\b/,
      category: 'Ẩm thực / F&B',
      keyword: 'trà sữa,tra sua,milk tea',
      demo: 'youth_15_24',
      goal: 'new_store',
      segment: 'Thanh niên 15–24 tuổi, học sinh – sinh viên & nhân viên văn phòng trẻ.',
      weights: { pop: 35, rwi: 30, gap: 25, road: 10 },
      wtpBase: [25000, 35000, 45000, 65000],
      channels: ['Ứng dụng giao hàng', 'TikTok Shop / Review', 'Tại cửa hàng', 'Facebook / Zalo'],
      barriers: ['Vị đồ uống đại trà', 'Giao hàng chậm', 'Giá cao so với khu vực', 'Ít không gian ngồi'],
    },
    {
      match: /\b(ca phe|cafe|coffee)\b/,
      category: 'Ẩm thực / F&B',
      keyword: 'cà phê,ca phe,cafe,coffee',
      demo: 'youth_15_24',
      goal: 'new_store',
      segment: 'Thanh niên 15–24, dân văn phòng và khách du lịch tìm không gian làm việc/check-in.',
      weights: { pop: 30, rwi: 35, gap: 20, road: 15 },
      wtpBase: [25000, 40000, 55000, 75000],
      channels: ['Tại cửa hàng', 'Google Maps / Review', 'Facebook / Zalo', 'Ứng dụng giao hàng'],
      barriers: ['Thiếu chỗ đỗ xe', 'Wifi / ổ cắm yếu', 'Không gian ồn ào', 'Giá đồ uống chưa tương xứng'],
    },
    {
      match: /\b(nha hang|quan an|pho|bun|lau|nuong|f&b|am thuc|do an|an uong|banh|com)\b/,
      category: 'Ẩm thực / F&B',
      keyword: '',
      demo: 'all',
      goal: 'new_store',
      segment: 'Hộ gia đình, người đi làm KCN & khách du lịch tại địa bàn đông dân.',
      weights: { pop: 35, rwi: 30, gap: 25, road: 10 },
      wtpBase: [35000, 60000, 120000, 220000],
      channels: ['Tại cửa hàng', 'Ứng dụng giao hàng', 'Facebook / Zalo', 'Giới thiệu bạn bè'],
      barriers: ['Vệ sinh an toàn thực phẩm', 'Chờ lâu giờ cao điểm', 'Giá hơi cao', 'Thiếu chỗ đỗ ô tô'],
    },
    {
      match: /\b(nha thuoc|duoc|pharmacy|thuoc|phong kham|nha khoa|y te|benh vien)\b/,
      category: 'Y tế',
      keyword: t.includes('nha khoa') ? 'nha khoa,dental' : t.includes('phong kham') ? 'phòng khám,phong kham,clinic' : 'nhà thuốc,nha thuoc,pharmacy',
      demo: 'elderly_60p',
      goal: 'new_store',
      segment: 'Người cao tuổi 60+, hộ gia đình có trẻ nhỏ 0–4 tuổi và khu dân cư xa trung tâm.',
      weights: { pop: 35, rwi: 25, gap: 30, road: 10 },
      wtpBase: [50000, 120000, 220000, 400000],
      channels: ['Tại cửa hàng', 'Zalo OA / Tư vấn dược sĩ', 'Giới thiệu người thân', 'Google Maps'],
      barriers: ['Lo ngại nguồn gốc thuốc', 'Thiếu tư vấn chuyên môn', 'Không bán ban đêm', 'Chủng loại hạn chế'],
    },
    {
      match: /\b(gym|fitness|yoga|pilates|be boi|the thao|cau long|pickleball)\b/,
      category: 'Giải trí / Thể thao',
      keyword: 'gym,fitness,yoga,pilates,pickleball,the thao',
      demo: 'youth_15_24',
      goal: 'new_store',
      segment: 'Thanh niên 15–24 & người đi làm đô thị quan tâm sức khỏe, thu nhập khá (RWI cao).',
      weights: { pop: 30, rwi: 40, gap: 20, road: 10 },
      wtpBase: [250000, 400000, 600000, 950000],
      channels: ['Facebook / Zalo', 'TikTok / Reels', 'Tại phòng tập', 'Giới thiệu bạn bè'],
      barriers: ['Xa nhà / khó di chuyển', 'Thiếu thiết bị mới', 'Học phí cao', 'Thiếu HLV hướng dẫn'],
    },
    {
      match: /\b(mam non|nha tre|me va be|sua|ta|tre em|do choi)\b/,
      category: t.includes('mam non') || t.includes('nha tre') ? 'Giáo dục' : 'Bán lẻ / Cửa hàng',
      keyword: t.includes('mam non') || t.includes('nha tre') ? 'mam non,kindergarten' : 'me va be,baby,sua',
      demo: 'children_0_5',
      goal: 'new_store',
      segment: 'Trẻ em 0–4 tuổi và các mẹ trong độ tuổi sinh đẻ (Nữ 15–49 tuổi).',
      weights: { pop: 40, rwi: 30, gap: 20, road: 10 },
      wtpBase: [150000, 300000, 550000, 1200000],
      channels: ['Facebook / Hội nhóm mẹ bỉm', 'Tại cửa hàng', 'Zalo OA', 'Shopee / TikTok Shop'],
      barriers: ['Lo ngại hàng giả/an toàn', 'Khoảng cách xa nhà', 'Giá cao', 'Thiếu tư vấn'],
    },
    {
      match: /\b(tieng anh|anh ngu|ngoai ngu|trung tam|gia su|dao tao|hoc)\b/,
      category: 'Giáo dục',
      keyword: 'anh ngu,english,tieng anh,trung tam',
      demo: 'youth_15_24',
      goal: 'new_store',
      segment: 'Học sinh – sinh viên & thanh niên 15–24 tại đô thị và cụm trường học.',
      weights: { pop: 35, rwi: 35, gap: 20, road: 10 },
      wtpBase: [600000, 1000000, 1500000, 2500000],
      channels: ['Facebook / Zalo', 'Giới thiệu phụ huynh', 'Tại trung tâm', 'TikTok / YouTube'],
      barriers: ['Học phí cao', 'Chưa thấy cam kết đầu ra', 'Lịch học không linh hoạt', 'Xa khu dân cư'],
    },
    {
      match: /\b(khach san|homestay|resort|nha nghi|luu tru|du lich)\b/,
      category: 'Du lịch / Lưu trú',
      keyword: 'hotel,homestay,resort,khach san,villa',
      demo: 'all',
      goal: 'expansion',
      segment: 'Khách du lịch nội địa & quốc tế quanh Tràng An, Tam Cốc, Hoa Lư, Cúc Phương.',
      weights: { pop: 20, rwi: 40, gap: 25, road: 15 },
      wtpBase: [400000, 750000, 1200000, 2200000],
      channels: ['Booking / Agoda', 'Google Maps', 'TikTok / Review du lịch', 'Facebook / Zalo'],
      barriers: ['Mùa vụ mưa T5–T10', 'Giá phòng biến động dịp lễ', 'Di chuyển khó từ ga/QL', 'Thiếu dịch vụ đi kèm'],
    },
    {
      match: /\b(sieu thi|tien loi|tap hoa|mini mart|thoi trang|quan ao|giay dep|ban le)\b/,
      category: 'Bán lẻ / Cửa hàng',
      keyword: t.includes('thoi trang') || t.includes('quan ao') ? 'thoi trang,fashion,boutique' : t.includes('tien loi') || t.includes('mini mart') ? 'mart,sieu thi,circle,winmart' : '',
      demo: t.includes('thoi trang') ? 'women_15_49' : 'all',
      goal: 'expansion',
      segment: t.includes('thoi trang') ? 'Nữ 15–49 tuổi & giới trẻ thích mua sắm.' : 'Hộ gia đình & công nhân KCN mua sắm thiết yếu hàng ngày.',
      weights: { pop: 40, rwi: 25, gap: 25, road: 10 },
      wtpBase: [80000, 180000, 350000, 650000],
      channels: ['Tại cửa hàng', 'TikTok Shop / Live', 'Facebook / Zalo', 'Ứng dụng giao hàng'],
      barriers: ['Cạnh tranh giá với chợ/online', 'Mẫu mã cập nhật chậm', 'Chỗ để xe hẹp', 'Thiếu khuyến mãi'],
    },
    {
      match: /\b(o to|gara|garage|rua xe|sua xe|xe may|phu tung)\b/,
      category: 'Giao thông / Vận tải',
      keyword: 'garage,sua xe,rua xe,o to,auto',
      demo: 'all',
      goal: 'new_store',
      segment: 'Chủ phương tiện cá nhân, vận tải hàng hóa dọc trục Quốc lộ & KCN.',
      weights: { pop: 25, rwi: 30, gap: 20, road: 25 },
      wtpBase: [80000, 250000, 600000, 1500000],
      channels: ['Google Maps', 'Giới thiệu bạn bè', 'Đi ngang trục đường', 'Facebook / Zalo'],
      barriers: ['Thiếu minh bạch giá phụ tùng', 'Chờ sửa lâu', 'Không gian chờ nóng', 'Thiếu bảo hành rõ ràng'],
    },
    {
      match: /\b(ngan hang|tai chinh|bao hiem|tin dung)\b/,
      category: 'Tài chính / Ngân hàng',
      keyword: '',
      demo: 'all',
      goal: 'expansion',
      segment: 'Hộ kinh doanh, DN vừa và nhỏ (1.396 DN) và dân cư thu nhập cao.',
      weights: { pop: 25, rwi: 45, gap: 20, road: 10 },
      wtpBase: [100000, 300000, 800000, 2000000],
      channels: ['Ứng dụng Mobile Banking', 'Tại quầy giao dịch', 'Tư vấn viên trực tiếp', 'Giới thiệu đối tác'],
      barriers: ['Thủ tục giấy tờ phức tạp', 'Ít điểm ATM/PGD tại xã', 'Phí dịch vụ chưa rõ', 'Hỗ trợ ngoài giờ hạn chế'],
    },
  ];

  const hit = rules.find((r) => r.match.test(t));
  if (hit) {
    return {
      category: hit.category,
      keyword: hit.keyword,
      demo: hit.demo,
      goal: hit.goal,
      segment: hit.segment,
      weights: hit.weights,
      wtpBase: hit.wtpBase,
      channels: hit.channels,
      barriers: hit.barriers,
      questions: hit.questions || DEFAULT_QUESTIONS,
      problem_statement: `Đánh giá quy mô cầu (${DEMO_LABELS[hit.demo]}), mật độ đối thủ cạnh tranh thực tế (${hit.category}${hit.keyword ? ` • lọc từ khóa "${hit.keyword}"` : ''}) và xác định địa bàn White Space phù hợp cho dự án "${title}" tại tỉnh Ninh Bình sau sáp nhập 2025.`,
      hypotheses: [
        `H1: Các địa bàn có ${DEMO_LABELS[hit.demo]} lớn và sức mua RWI cao nhưng mật độ đối thủ (${hit.keyword || hit.category}) thấp là vùng ưu tiên mở mới.`,
        `H2: Hạ tầng số (Ookla Digital Score) và ánh sáng đêm NASA tăng trưởng mạnh phản ánh sức tiêu thụ dịch vụ tốt hơn mặt bằng chung.`,
      ],
    };
  }

  return {
    category: 'all',
    keyword: '',
    demo: 'all',
    goal: 'new_store',
    segment: 'Người tiêu dùng trên địa bàn 129 xã/phường tỉnh Ninh Bình sau sáp nhập 2025 (tùy chỉnh lại nhóm tuổi & từ khóa đối thủ ở Bước 1).',
    weights: DEFAULT_WEIGHTS_BY_GOAL.new_store,
    wtpBase: [50000, 100000, 200000, 350000],
    channels: ['Tại cửa hàng', 'Facebook / Zalo', 'Ứng dụng giao hàng', 'Giới thiệu bạn bè'],
    barriers: ['Ít lựa chọn tại khu vực', 'Giá chưa phù hợp', 'Khoảng cách xa', 'Thiếu thông tin thương hiệu'],
    questions: DEFAULT_QUESTIONS,
    problem_statement: `Nghiên cứu nhu cầu thị trường, sức mua và mức độ cạnh tranh phục vụ dự án "${title}" trên 129 xã/phường tỉnh Ninh Bình sau sáp nhập 2025.`,
    hypotheses: [
      `H1: Địa bàn có sức mua RWI ≥ trung vị nhưng mật độ cung thấp mang lại biên lợi nhuận tốt hơn vùng lõi đã bão hòa.`,
      `H2: Cụm đô thị mới & hành lang KCN tăng trưởng kinh tế đêm cao kéo theo nhu cầu tiêu dùng tăng nhanh.`,
    ],
  };
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuote && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuote = !inQuote;
    } else if (ch === ',' && !inQuote) {
      out.push(cur.trim()); cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function parseCsv(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { headers: [], rows: [] };
  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const rows = lines.slice(1).map((line) => {
    const vals = parseCsvLine(line);
    const obj = {};
    headers.forEach((h, i) => { obj[h] = vals[i] ?? ''; });
    return obj;
  });
  return { headers, rows };
}

function toInt(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function pick(row, keys) {
  for (const k of keys) if (row[k] !== undefined && row[k] !== '') return row[k];
  const lower = Object.fromEntries(Object.entries(row).map(([k, v]) => [normText(k), v]));
  for (const k of keys) {
    const val = lower[normText(k)];
    if (val !== undefined && val !== '') return val;
  }
  return '';
}

function fmt(n) {
  return Number(n ?? 0).toLocaleString('vi-VN');
}

function getDemoColumn(focus) {
  if (focus === 'women_15_49') return 'pop_women_15_49';
  if (focus === 'youth_15_24') return 'pop_youth_15_24';
  if (focus === 'elderly_60p') return 'pop_elderly_60p';
  if (focus === 'children_0_5') return 'pop_children_0_5';
  return 'population';
}

function buildCompetitorFilterSql(category, keywordRaw) {
  const where = ['p.ward_osm_id IS NOT NULL'];
  const params = [];

  const kws = String(keywordRaw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (kws.length > 0) {
    // Keyword search across name + subcategory (optionally scoped by category if keyword is generic)
    const ors = [];
    for (const kw of kws) {
      params.push(`%${kw}%`);
      const idx = params.length;
      ors.push(`p.name ILIKE $${idx} OR COALESCE(p.subcategory, '') ILIKE $${idx}`);
    }
    where.push(`(${ors.join(' OR ')})`);
    if (kws.some((k) => normText(k) === 'nail')) {
      where.push(`COALESCE(p.subcategory, '') NOT IN ('contractor', 'construction_company')`);
    }
    // Avoid matching unrelated construction companies when looking up "móng" or beauty
    if (category && category !== 'all') {
      params.push(category);
      where.push(`p.category = $${params.length}`);
    }
  } else if (category && category !== 'all') {
    params.push(category);
    where.push(`p.category = $${params.length}`);
  }

  return { whereSql: where.join(' AND '), params, hasKeyword: kws.length > 0 };
}

async function computeProjectTopWards(pool, project, limit = 10) {
  const weights = project.mpi_weights || DEFAULT_WEIGHTS_BY_GOAL.new_store;
  const wPop = Number(weights.pop ?? 35);
  const wRwi = Number(weights.rwi ?? 35);
  const wGap = Number(weights.gap ?? 20);
  const wRoad = Number(weights.road ?? 10);
  const wSum = Math.max(1, wPop + wRwi + wGap + wRoad);

  const demoCol = getDemoColumn(project.demographic_focus);
  const compFilter = buildCompetitorFilterSql(project.target_poi_category, project.target_keyword);

  const [wardsRes, catRes, sampleRes, totalCompRes] = await Promise.all([
    pool.query(`
      SELECT
        osm_id, name, unit_type, population, area_km2, poi_count, company_count, road_count,
        rwi_mean, digital_score, ntl_mean_2025, ntl_growth_22_25_pct, lc_built_pct,
        industrial_area_ha, cell_tower_count, pop_children_0_5, pop_youth_15_24, pop_women_15_49, pop_elderly_60p,
        CASE WHEN area_km2 > 0 THEN (road_count::numeric / area_km2::numeric)::double precision ELSE 0 END AS road_per_km2
      FROM v_wards_full
    `),
    pool.query(
      `SELECT p.ward_osm_id, COUNT(*)::int AS cnt FROM pois p WHERE ${compFilter.whereSql} GROUP BY p.ward_osm_id`,
      compFilter.params
    ),
    pool.query(
      `
      SELECT p.id, p.name, p.category, p.subcategory, p.address, p.phone, w.name AS ward_name, w.osm_id AS ward_osm_id
      FROM pois p
      LEFT JOIN wards w ON w.osm_id = p.ward_osm_id
      WHERE ${compFilter.whereSql}
      ORDER BY (p.phone IS NOT NULL AND p.phone <> '') DESC, p.confidence DESC NULLS LAST, p.id
      LIMIT 12
      `,
      compFilter.params
    ),
    pool.query(
      `SELECT COUNT(*)::int AS cnt FROM pois p WHERE ${compFilter.whereSql}`,
      compFilter.params
    ),
  ]);

  const catMap = new Map(catRes.rows.map((r) => [Number(r.ward_osm_id), r.cnt]));
  const base = wardsRes.rows.map((w) => {
    const demandPop = Math.max(0, Number(w[demoCol] ?? w.population ?? 0));
    const catPois = catMap.get(Number(w.osm_id)) || 0;
    const poiPer10k = demandPop > 0 ? Number(((catPois / demandPop) * 10000).toFixed(1)) : 0;
    return {
      ...w,
      osm_id: Number(w.osm_id),
      demand_pop: demandPop,
      cat_pois: catPois,
      poi_per_10k: poiPer10k,
      rwi: Number(w.rwi_mean ?? 0),
      road_per_km2: Number(w.road_per_km2 ?? 0),
    };
  });

  const maxPop = Math.max(1, ...base.map((w) => w.demand_pop));
  const minRwi = Math.min(...base.map((w) => w.rwi));
  const spanRwi = Math.max(0.01, Math.max(...base.map((w) => w.rwi)) - minRwi);
  const maxSat = Math.max(1, ...base.map((w) => w.poi_per_10k));
  const maxRoad = Math.max(1, ...base.map((w) => w.road_per_km2));

  const sortedR = base.map((w) => w.rwi).sort((a, b) => a - b);
  const sortedP = base.map((w) => w.poi_per_10k).sort((a, b) => a - b);
  const medR = sortedR[Math.floor(sortedR.length / 2)] ?? 0.5;
  const medP = sortedP[Math.floor(sortedP.length / 2)] ?? 0;

  const filtered =
    project.unit_filter && project.unit_filter !== 'all'
      ? base.filter((w) => w.unit_type === project.unit_filter)
      : base;

  const scored = filtered
    .map((w) => {
      const pNorm = w.demand_pop / maxPop;
      const rNorm = (w.rwi - minRwi) / spanRwi;
      const gapNorm = 1 - Math.min(1, w.poi_per_10k / maxSat);
      const rdNorm = Math.min(1, w.road_per_km2 / maxRoad);
      const mpi = Number(
        (((pNorm * wPop + rNorm * wRwi + gapNorm * wGap + rdNorm * wRoad) / wSum) * 100).toFixed(1)
      );
      return {
        ...w,
        mpi,
        is_white_space: w.rwi >= medR && w.poi_per_10k <= medP,
      };
    })
    .sort((a, b) => b.mpi - a.mpi);

  return {
    demographic_focus: project.demographic_focus || 'all',
    demographic_label: DEMO_LABELS[project.demographic_focus || 'all'] || 'Toàn dân số',
    target_keyword: project.target_keyword || '',
    matched_poi_total: totalCompRes.rows[0]?.cnt || 0,
    sample_competitors: sampleRes.rows,
    med_rwi: Number(medR.toFixed(3)),
    med_poi_per_10k: Number(medP.toFixed(1)),
    total_wards_considered: scored.length,
    total_pop_considered: scored.reduce((s, w) => s + Number(w.population || 0), 0),
    total_demand_considered: scored.reduce((s, w) => s + Number(w.demand_pop || 0), 0),
    white_space_count: scored.filter((w) => w.is_white_space).length,
    top_wards: scored.slice(0, limit),
    top_white_space: scored.filter((w) => w.is_white_space).slice(0, 5),
  };
}

async function getSurveySummary(pool, projectId) {
  const [totRes, chRes, barRes, wtpRes, wardRes] = await Promise.all([
    pool.query(
      `
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE is_demo)::int AS demo_count,
        COUNT(ward_osm_id)::int AS matched_ward,
        ROUND(AVG(satisfaction_score)::numeric, 2)::double precision AS avg_satisfaction,
        ROUND(AVG(willingness_to_pay)::numeric, 0)::double precision AS avg_wtp,
        COUNT(*) FILTER (WHERE nps_score >= 9)::int AS promoters,
        COUNT(*) FILTER (WHERE nps_score BETWEEN 7 AND 8)::int AS passives,
        COUNT(*) FILTER (WHERE nps_score <= 6)::int AS detractors,
        COUNT(nps_score)::int AS nps_count
      FROM research_survey_responses
      WHERE project_id = $1
      `,
      [projectId]
    ),
    pool.query(
      `SELECT COALESCE(NULLIF(preferred_channel, ''), 'Chưa rõ') AS label, COUNT(*)::int AS count FROM research_survey_responses WHERE project_id = $1 GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
      [projectId]
    ),
    pool.query(
      `SELECT COALESCE(NULLIF(top_barrier, ''), 'Chưa rõ') AS label, COUNT(*)::int AS count FROM research_survey_responses WHERE project_id = $1 GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
      [projectId]
    ),
    pool.query(
      `
      SELECT
        CASE
          WHEN willingness_to_pay IS NULL THEN 'Chưa rõ'
          WHEN willingness_to_pay < 50000 THEN '< 50k'
          WHEN willingness_to_pay < 150000 THEN '50k–150k'
          WHEN willingness_to_pay < 300000 THEN '150k–300k'
          ELSE '≥ 300k'
        END AS bucket,
        COUNT(*)::int AS count
      FROM research_survey_responses
      WHERE project_id = $1
      GROUP BY 1
      `,
      [projectId]
    ),
    pool.query(
      `
      SELECT w.osm_id, w.name, w.rwi_mean,
             COUNT(*)::int AS responses,
             ROUND(AVG(r.satisfaction_score)::numeric, 2)::double precision AS avg_satisfaction,
             ROUND(AVG(r.willingness_to_pay)::numeric, 0)::double precision AS avg_wtp,
             ROUND(AVG(r.nps_score)::numeric, 1)::double precision AS avg_nps
      FROM research_survey_responses r
      JOIN v_wards_full w ON w.osm_id = r.ward_osm_id
      WHERE r.project_id = $1
      GROUP BY w.osm_id, w.name, w.rwi_mean
      ORDER BY responses DESC
      LIMIT 10
      `,
      [projectId]
    ),
  ]);

  const t = totRes.rows[0];
  const npsScore = t.nps_count > 0 ? Math.round(((t.promoters - t.detractors) / t.nps_count) * 100) : null;
  const wtpOrder = ['< 50k', '50k–150k', '150k–300k', '≥ 300k', 'Chưa rõ'];

  return {
    total: t.total,
    demo_count: t.demo_count,
    matched_ward: t.matched_ward,
    avg_satisfaction: t.avg_satisfaction,
    avg_wtp: t.avg_wtp,
    nps: { score: npsScore, promoters: t.promoters, passives: t.passives, detractors: t.detractors, total: t.nps_count },
    by_channel: chRes.rows,
    by_barrier: barRes.rows,
    wtp_distribution: wtpRes.rows.sort((a, b) => wtpOrder.indexOf(a.bucket) - wtpOrder.indexOf(b.bucket)),
    by_ward: wardRes.rows,
  };
}

function buildLocalReportMarkdown({ project, ranking, survey, internalSummary }) {
  const weights = project.mpi_weights || DEFAULT_WEIGHTS_BY_GOAL.new_store;
  const hypotheses = Array.isArray(project.hypotheses) ? project.hypotheses : [];
  const sp = project.sampling_plan || {};
  const top3 = ranking.top_wards.slice(0, 3);
  const wsTop = ranking.top_white_space.slice(0, 3);

  const lines = [
    `# Báo cáo Nghiên cứu Thị trường: ${project.title}`,
    ``,
    `> Chuẩn quy trình **4 bước Marketing Research — Kotler & Armstrong (17e), Chương 4 (tr. 130–140)**`,
    `> - **Loại nghiên cứu:** ${TYPE_LABELS[project.research_type] || project.research_type} | **Mục tiêu:** ${GOAL_LABELS[project.business_goal] || project.business_goal}`,
    `> - **Ngành PoI:** **${project.target_poi_category === 'all' ? 'Tất cả 14 nhóm' : project.target_poi_category}**${project.target_keyword ? ` • **Từ khóa đối thủ:** \`${project.target_keyword}\`` : ''}`,
    `> - **Tệp cầu mục tiêu:** **${ranking.demographic_label}** (**${fmt(ranking.total_demand_considered)} người** trong phạm vi ${ranking.total_wards_considered} địa bàn)`,
    `> - **Trọng số MPI:** Cầu ${weights.pop}% / RWI ${weights.rwi}% / Khoảng trống đối thủ ${weights.gap}% / Đường ${weights.road}%`,
    ``,
    `## 1. Vấn đề & Mục tiêu Nghiên cứu (Bước 1)`,
    project.problem_statement || 'Chưa nhập mô tả bài toán cụ thể.',
    project.target_segment ? `- **Phân khúc khách hàng mục tiêu:** ${project.target_segment}` : '',
    ...(hypotheses.length ? [`- **Giả thuyết kiểm chứng:**`, ...hypotheses.map((h) => `  - ${h}`)] : []),
    ``,
    `## 2. Phương pháp & Kế hoạch Dữ liệu (Bước 2)`,
    `- **Dữ liệu thứ cấp (thật từ PostGIS):** 13 nguồn mở/vệ tinh (OSM, Overture 2026-12, WorldPop 100m & R2025A, Meta RWI, Ookla 2026-Q3, NASA VIIRS VNP46A4, ESA 10m, OpenCelliD, Open-Meteo ERA5 2025, Google 2.5D, MS ML).`,
    `- **Đối thủ tìm thấy trực tiếp trong DB:** **${fmt(ranking.matched_poi_total)} điểm PoI** khớp bộ lọc ngành/từ khóa.`,
    `- **Kế hoạch chọn mẫu sơ cấp:** Độ tin cậy **${sp.confidence || 95}%**, sai số **±${sp.margin_error || 5}%**, phương pháp *${sp.method || 'Phân tầng theo Phường/Xã'}*, kênh *${sp.contact_method || 'Online Survey'}*.`,
    ``,
    `## 3. Phát hiện Chính từ Dữ liệu Thật (Bước 3)`,
    `### 3.1. Xếp hạng Tiềm năng & Đối thủ Thực tế`,
    `- Trung vị RWI toàn tỉnh: **${ranking.med_rwi}** | Trung vị mật độ đối thủ: **${ranking.med_poi_per_10k} điểm / 10.000 ${ranking.demographic_label.toLowerCase()}**.`,
    `- **Top 5 địa bàn điểm MPI cao nhất cho bài toán này:**`,
    ...ranking.top_wards.slice(0, 5).map(
      (w, i) =>
        `  ${i + 1}. **${w.name}** — MPI **${w.mpi}đ** | Cầu (${ranking.demographic_label}): ${fmt(w.demand_pop)} | Đối thủ thật: **${w.cat_pois}** (${w.poi_per_10k}/10k) | RWI: ${Number(w.rwi).toFixed(3)}${w.is_white_space ? ' *(White Space)*' : ''}`
    ),
    ...(ranking.sample_competitors.length
      ? [
          `- **Một số đối thủ thực tế tiêu biểu từ PostGIS:**`,
          ...ranking.sample_competitors.slice(0, 6).map(
            (c) => `  - **${c.name}**${c.ward_name ? ` — ${c.ward_name}` : ''}${c.subcategory ? ` (\`${c.subcategory}\`)` : ''}${c.phone ? ` • SĐT: ${c.phone}` : ''}`
          ),
        ]
      : []),
    wsTop.length
      ? `- **Cơ hội White Space nổi bật (${ranking.white_space_count} địa bàn):** ${wsTop.map((w) => `${w.name} (${w.mpi}đ, ${w.cat_pois} đối thủ)`).join(', ')}.`
      : `- Không có địa bàn nào rơi vào vùng White Space theo bộ lọc hiện tại.`,
    ``,
    `### 3.2. Kết quả Khảo sát Sơ cấp (Primary Data)`,
    survey.total > 0
      ? [
          `- Tổng phiếu: **${fmt(survey.total)} phiếu ẩn danh**${survey.demo_count > 0 ? ` *(LƯU Ý: gồm ${survey.demo_count} phiếu DEMO minh họa — không phải khảo sát thực địa)*` : ''}.`,
          `- Điểm hài lòng TB: **${survey.avg_satisfaction ?? '—'}/5** | Sẵn sàng chi trả TB: **${survey.avg_wtp ? `${fmt(survey.avg_wtp)} đ` : '—'}** | NPS: **${survey.nps.score ?? '—'}**.`,
          survey.by_channel[0] ? `- Kênh ưu tiên hàng đầu: **${survey.by_channel[0].label}** (${survey.by_channel[0].count} phiếu).` : '',
          survey.by_barrier[0] ? `- Rào cản lớn nhất: **${survey.by_barrier[0].label}** (${survey.by_barrier[0].count} phiếu).` : '',
        ].filter(Boolean).join('\n')
      : `- *Chưa thu thập phiếu khảo sát sơ cấp.* Nhập CSV ở Bước 3 để ghép phản hồi thực tế vào địa bàn.`,
    ``,
    `### 3.3. Đối chiếu Hồ sơ Nội bộ (Internal Databases)`,
    internalSummary.locked
      ? `- *Dữ liệu nội bộ đang được bảo vệ bằng mật khẩu.* Đăng nhập tại Cổng Nội bộ (\`/internal\`) rồi tạo lại báo cáo nếu muốn đối chiếu doanh thu thực tế.`
      : internalSummary.stores > 0 || internalSummary.sales_rows > 0
      ? `- Đang lưu **${internalSummary.stores} cửa hàng nội bộ**, **${internalSummary.sales_rows} dòng doanh thu tháng** (tổng doanh thu **${fmt(internalSummary.revenue)} đ**).`
      : `- *Chưa có dữ liệu giao dịch nội bộ.*`,
    ``,
    `## 4. Khuyến nghị Chiến lược STP & 4Ps (Bước 4)`,
    `- **Segmentation & Targeting:** Tập trung vào nhóm dẫn đầu (**${top3.map((w) => w.name).join(', ')}**)${wsTop[0] ? ` và cân nhắc đón đầu White Space **${wsTop[0].name}** (RWI ${Number(wsTop[0].rwi).toFixed(3)}, chỉ **${wsTop[0].cat_pois} đối thủ**)` : ''}.`,
    `- **Product:** Khác biệt hóa dịch vụ bám đúng tệp **${ranking.demographic_label}**${survey.by_barrier[0] ? ` và khắc phục rào cản *"${survey.by_barrier[0].label}"*` : ''}.`,
    `- **Price:** Neo giá theo RWI từng khu vực${survey.avg_wtp ? ` và mức chi trả khảo sát TB (**${fmt(survey.avg_wtp)} đ**)` : ''}.`,
    `- **Place:** Rà soát thực địa tại các tuyến phố/KCN quanh top địa bàn có mật độ đối thủ thấp nhưng sức mua cao.`,
    `- **Promotion:** Ưu tiên O2O/mạng xã hội ở nơi Digital Score mạnh${survey.by_channel[0] ? `, trọng tâm **${survey.by_channel[0].label}**` : ''}.`,
    ``,
    `## 5. Hạn chế, Độ tin cậy & Đạo đức Dữ liệu (Kotler tr. 147–148)`,
    `- Mã số thuế DN nguồn mở (\`tax_code\`) hiện = 0%; chỉ số \`Meta RWI\` thuộc kỳ 2021 (đọc chéo NASA 2025 & Ookla 2026-Q3).`,
    `- Bảng khảo sát chỉ lưu mã ẩn danh (\`respondent_code\`), tuyệt đối không thu thập họ tên, SĐT hay CCCD.`,
  ];

  return lines.join('\n');
}

async function synthesizeWithBedrock({ project, ranking, survey, internalSummary }) {
  if (!isBedrockEnabled()) return null;
  const region = process.env.AWS_REGION || 'ap-southeast-1';
  const model = process.env.LLM_MODEL || 'apac.amazon.nova-pro-v1:0';

  const data = await bedrockConverse({
    region,
    model,
    timeoutMs: 40000,
    payload: {
      system: [{
        text: 'Bạn là chuyên gia Nghiên cứu Thị trường chuẩn Kotler & Armstrong (17e), Chương 4. Viết báo cáo tiếng Việt Markdown 5 mục rõ ràng CHỈ dùng số liệu thật từ JSON (kể cả danh sách đối thủ thật sample_competitors). Tuyệt đối không bịa số hay %. Dùng dấu chấm ngăn cách hàng nghìn kiểu Việt Nam.',
      }],
      messages: [{ role: 'user', content: [{ text: JSON.stringify({ project, ranking, survey, internalSummary }) }] }],
      inferenceConfig: { maxTokens: 2000, temperature: 0.25 },
    },
  });
  const text = (data.output?.message?.content || [])
    .filter((b) => typeof b.text === 'string')
    .map((b) => b.text.replace(/<thinking>[\s\S]*?<\/thinking>\s*/gi, '').trim())
    .join('\n').trim();
  return text ? { markdown: text, model: `bedrock:${model}` } : null;
}

export function registerResearchRoutes(app, pool, getInternalUser = () => null) {
  pool.query(`
    ALTER TABLE research_projects ADD COLUMN IF NOT EXISTS target_keyword TEXT NOT NULL DEFAULT '';
    ALTER TABLE research_projects ADD COLUMN IF NOT EXISTS demographic_focus TEXT NOT NULL DEFAULT 'all';
  `).catch(() => {});

  // Step 2 & 3: Live Data Quality & Secondary Source Audit
  app.get('/api/research/data-quality', async (req, res) => {
    const isInternalAuthed = Boolean(getInternalUser(req));
    try {
      const { rows } = await pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM wards) AS wards_total,
          (SELECT COUNT(*)::int FROM v_wards_full WHERE wp_pop_2025 IS NOT NULL) AS wp_cov,
          (SELECT COUNT(*)::int FROM v_wards_full WHERE digital_score IS NOT NULL) AS ookla_cov,
          (SELECT COUNT(*)::int FROM v_wards_full WHERE rwi_mean IS NOT NULL) AS rwi_cov,
          (SELECT COUNT(*)::int FROM v_wards_full WHERE lc_built_pct IS NOT NULL) AS esa_cov,
          (SELECT COUNT(*)::int FROM pois) AS pois_total,
          (SELECT COUNT(*)::int FROM pois WHERE ward_osm_id IS NOT NULL) AS pois_matched,
          (SELECT COUNT(*)::int FROM pois WHERE phone IS NOT NULL AND phone <> '') AS pois_phone,
          (SELECT COUNT(*)::int FROM pois WHERE website IS NOT NULL AND website <> '') AS pois_web,
          (SELECT ROUND(AVG(confidence)::numeric, 3)::double precision FROM pois WHERE source = 'overture') AS overture_avg_conf,
          (SELECT COUNT(*)::int FROM companies) AS comp_total,
          (SELECT COUNT(*)::int FROM companies WHERE ward_osm_id IS NOT NULL) AS comp_matched,
          (SELECT COUNT(*)::int FROM companies WHERE phone IS NOT NULL AND phone <> '') AS comp_phone,
          (SELECT COUNT(*)::int FROM companies WHERE website IS NOT NULL AND website <> '') AS comp_web,
          (SELECT COUNT(*)::int FROM companies WHERE tax_code IS NOT NULL AND tax_code <> '') AS comp_tax,
          (SELECT COUNT(*)::int FROM rwi_grid) AS rwi_total,
          (SELECT COUNT(*)::int FROM rwi_grid WHERE ward_osm_id IS NOT NULL) AS rwi_matched,
          (SELECT COUNT(*)::int FROM connectivity_tiles) AS conn_total,
          (SELECT COUNT(*)::int FROM connectivity_tiles WHERE ward_osm_id IS NOT NULL) AS conn_matched,
          (SELECT COUNT(*)::int FROM land_use_zones) AS lu_total,
          (SELECT COUNT(*)::int FROM land_use_zones WHERE ward_osm_id IS NOT NULL) AS lu_matched,
          (SELECT COUNT(*)::int FROM nightlights_grid) AS ntl_total,
          (SELECT COUNT(*)::int FROM nightlights_grid WHERE ward_osm_id IS NOT NULL) AS ntl_matched,
          (SELECT COUNT(*)::int FROM cell_towers) AS bts_total,
          (SELECT COUNT(*)::int FROM cell_towers WHERE ward_osm_id IS NOT NULL) AS bts_matched,
          (SELECT COALESCE(SUM(population), 0)::bigint FROM wards) AS total_population
      `);
      const q = rows[0];
      if (isInternalAuthed) {
        const iRes = await pool.query(`
          SELECT
            (SELECT COUNT(*)::int FROM internal_stores) AS internal_stores,
            (SELECT COUNT(*)::int FROM internal_sales_monthly) AS internal_sales_rows
        `);
        q.internal_stores = iRes.rows[0].internal_stores;
        q.internal_sales_rows = iRes.rows[0].internal_sales_rows;
      } else {
        q.internal_stores = null;
        q.internal_sales_rows = null;
        q.internal_locked = true;
      }
      const sources = [
        { name: 'OpenStreetMap PBF', period: '2026', role: 'Ranh giới, đường, PoI, DN', relevant: 'Cao', accurate: 'Cao', current: 'Cao', impartial: 'Cao', status: 'ok' },
        { name: 'Overture Maps Places & Land Use', period: '2026-12', role: '28.600 PoI, 1.348 DN, 127 KCN', relevant: 'Cao', accurate: 'Cao', current: 'Rất mới', impartial: 'Cao', status: 'ok' },
        { name: 'dulichninhbinh.com.vn', period: '2026', role: '25 cơ sở du lịch/DN chính thức', relevant: 'Cao', accurate: 'Cao', current: 'Cao', impartial: 'Trung bình', status: 'ok' },
        { name: 'Microsoft Global ML Buildings', period: '2026-02', role: '1.390.665 polygon tòa nhà', relevant: 'Cao', accurate: 'Khá cao', current: 'Rất mới', impartial: 'Cao', status: 'ok' },
        { name: 'Google Open Buildings 2.5D', period: '2023-06', role: '924.441 độ cao tòa nhà thật', relevant: 'Cao', accurate: 'Cao', current: 'Khá tốt', impartial: 'Cao', status: 'ok' },
        { name: 'WorldPop 100m Age/Sex & R2025A', period: '2020–2030', role: 'Cơ cấu tuổi/giới & tốc độ tăng %', relevant: 'Cao', accurate: 'Khá cao', current: 'Tốt', impartial: 'Cao', status: 'ok' },
        { name: 'Meta Relative Wealth Index (HDX)', period: '2021', role: '719 điểm lưới sức mua 2,4 km', relevant: 'Cao', accurate: 'Khá cao', current: 'Cũ (2021)', impartial: 'Cao', status: 'warn' },
        { name: 'Ookla Speedtest Open Data', period: '2026-Q3', role: '7.436 ô băng thông & Digital Score', relevant: 'Cao', accurate: 'Cao', current: 'Rất mới', impartial: 'Cao', status: 'ok' },
        { name: 'ESA WorldCover 10m v200', period: '2021', role: '% đất xây dựng, nông nghiệp, rừng', relevant: 'Cao', accurate: 'Cao', current: 'Khá cũ', impartial: 'Cao', status: 'warn' },
        { name: 'NASA VIIRS Black Marble (VNP46A4)', period: '2022 & 2025', role: '26.731 ô ánh sáng kinh tế đêm', relevant: 'Cao', accurate: 'Cao', current: 'Mới', impartial: 'Cao', status: 'ok' },
        { name: 'OpenCelliD (MCC 452)', period: '2026', role: '707 trạm BTS (Viettel/Mobi/Vina)', relevant: 'Trung bình', accurate: 'Khá', current: 'Tốt', impartial: 'Cao', status: 'ok' },
        { name: 'Open-Meteo ERA5 Reanalysis', period: '2025', role: 'Mưa, nhiệt độ, gió 4 cụm trạm', relevant: 'Cao', accurate: 'Cao', current: 'Mới', impartial: 'Cao', status: 'ok' },
        { name: 'AWS Terrarium DEM', period: 'Runtime 3D', role: 'Địa hình karst Tràng An 3D', relevant: 'Hỗ trợ 3D', accurate: 'Cao', current: 'Ổn định', impartial: 'Cao', status: 'ok' },
      ];
      const alerts = [];
      if (q.comp_tax === 0) alerts.push({ level: 'warning', title: 'Thiếu Mã số thuế doanh nghiệp (tax_code = 0%)', detail: 'Nguồn mở Overture/OSM chưa có MST chính thức. Cần bổ sung từ ĐKDN / Ban Quản lý KCN.' });
      alerts.push({ level: 'info', title: 'Cảnh báo độ trễ vệ tinh (Meta RWI 2021 & ESA 2021)', detail: 'Đối chiếu chéo với NASA VNP46A4 (2025) và Ookla (2026-Q3) để bù sai số đô thị hóa mới.' });
      if (q.ntl_total - q.ntl_matched > 0) alerts.push({ level: 'info', title: `${fmt(q.ntl_total - q.ntl_matched)} ô NASA nằm rìa bbox ngoài polygon xã`, detail: 'Được giữ lại có chủ đích để vector tile hiển thị liền mạch dọc bờ biển và biên tỉnh.' });
      res.json({ metrics: q, sources, alerts });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/research/projects', async (_req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT p.*, COALESCE((SELECT COUNT(*)::int FROM research_survey_responses r WHERE r.project_id = p.id), 0) AS survey_count
        FROM research_projects p
        ORDER BY p.updated_at DESC, p.id DESC
      `);
      res.json({ projects: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Smart create: auto-infers category, competitor keyword, demographic target, hypotheses & weights from title!
  app.post('/api/research/projects', async (req, res) => {
    try {
      const b = req.body || {};
      const title = String(b.title || '').trim();
      if (!title) return res.status(400).json({ error: 'Vui lòng nhập tên dự án nghiên cứu.' });

      const inferred = inferBriefFromTitle(title);
      const goal = DEFAULT_WEIGHTS_BY_GOAL[b.business_goal] ? b.business_goal : inferred.goal;
      const category = b.target_poi_category && b.target_poi_category !== 'auto' ? String(b.target_poi_category) : inferred.category;
      const keyword = b.target_keyword !== undefined ? String(b.target_keyword) : inferred.keyword;
      const demo = b.demographic_focus && DEMO_LABELS[b.demographic_focus] ? b.demographic_focus : inferred.demo;
      const weights = b.mpi_weights || inferred.weights || DEFAULT_WEIGHTS_BY_GOAL[goal];
      const problem = b.problem_statement ? String(b.problem_statement) : inferred.problem_statement;
      const segment = b.target_segment ? String(b.target_segment) : inferred.segment;
      const hypotheses = Array.isArray(b.hypotheses) && b.hypotheses.length ? b.hypotheses : inferred.hypotheses;
      const questions = Array.isArray(b.survey_questions) && b.survey_questions.length ? b.survey_questions : inferred.questions;

      const { rows } = await pool.query(
        `
        INSERT INTO research_projects
          (title, problem_statement, research_type, business_goal, target_poi_category, target_keyword,
           demographic_focus, unit_filter, target_segment, mpi_weights, hypotheses, sampling_plan, survey_questions, status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'active')
        RETURNING *
        `,
        [
          title,
          problem,
          ['exploratory', 'descriptive', 'causal'].includes(b.research_type) ? b.research_type : 'descriptive',
          goal,
          category,
          keyword,
          demo,
          ['all', 'Phường', 'Xã'].includes(b.unit_filter) ? b.unit_filter : 'all',
          segment,
          JSON.stringify(weights),
          JSON.stringify(hypotheses),
          JSON.stringify(b.sampling_plan || {
            confidence: 95, margin_error: 5, proportion: 0.5,
            method: 'Phân tầng theo Phường/Xã', contact_method: 'Online Survey + QR tại điểm bán',
          }),
          JSON.stringify(questions),
        ]
      );
      res.status(201).json({ project: { ...rows[0], survey_count: 0 }, inferred });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/research/projects/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID không hợp lệ.' });
    try {
      const b = req.body || {};
      const { rows } = await pool.query(
        `
        UPDATE research_projects SET
          title = COALESCE($2, title),
          problem_statement = COALESCE($3, problem_statement),
          research_type = COALESCE($4, research_type),
          business_goal = COALESCE($5, business_goal),
          target_poi_category = COALESCE($6, target_poi_category),
          target_keyword = COALESCE($7, target_keyword),
          demographic_focus = COALESCE($8, demographic_focus),
          unit_filter = COALESCE($9, unit_filter),
          target_segment = COALESCE($10, target_segment),
          mpi_weights = COALESCE($11::jsonb, mpi_weights),
          hypotheses = COALESCE($12::jsonb, hypotheses),
          secondary_audit = COALESCE($13::jsonb, secondary_audit),
          sampling_plan = COALESCE($14::jsonb, sampling_plan),
          survey_questions = COALESCE($15::jsonb, survey_questions),
          status = COALESCE($16, status),
          updated_at = NOW()
        WHERE id = $1
        RETURNING *
        `,
        [
          id,
          b.title !== undefined ? String(b.title).trim() : null,
          b.problem_statement !== undefined ? String(b.problem_statement) : null,
          b.research_type !== undefined ? b.research_type : null,
          b.business_goal !== undefined ? b.business_goal : null,
          b.target_poi_category !== undefined ? b.target_poi_category : null,
          b.target_keyword !== undefined ? String(b.target_keyword) : null,
          b.demographic_focus !== undefined ? b.demographic_focus : null,
          b.unit_filter !== undefined ? b.unit_filter : null,
          b.target_segment !== undefined ? String(b.target_segment) : null,
          b.mpi_weights !== undefined ? JSON.stringify(b.mpi_weights) : null,
          b.hypotheses !== undefined ? JSON.stringify(b.hypotheses) : null,
          b.secondary_audit !== undefined ? JSON.stringify(b.secondary_audit) : null,
          b.sampling_plan !== undefined ? JSON.stringify(b.sampling_plan) : null,
          b.survey_questions !== undefined ? JSON.stringify(b.survey_questions) : null,
          b.status !== undefined ? b.status : null,
        ]
      );
      if (!rows.length) return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      res.json({ project: rows[0] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/research/projects/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID không hợp lệ.' });
    try {
      await pool.query(`DELETE FROM research_projects WHERE id = $1`, [id]);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/research/projects/:id/ranking', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID không hợp lệ.' });
    try {
      const { rows } = await pool.query(`SELECT * FROM research_projects WHERE id = $1`, [id]);
      if (!rows.length) return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      res.json(await computeProjectTopWards(pool, rows[0], 10));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/research/survey/template', (_req, res) => {
    const csv =
      '\uFEFFrespondent_code,ward_name,age_group,willingness_to_pay,satisfaction_score,nps_score,preferred_channel,top_barrier\n' +
      'KS-001,Phường Hoa Lư,18-24,150000,4,8,TikTok / Reels,Giá hơi cao\n' +
      'KS-002,Xã Xuân Hưng,25-34,120000,3,7,Facebook / Zalo,Ít lựa chọn tại khu vực\n' +
      'KS-003,Phường Nam Định,25-34,200000,5,9,Giới thiệu bạn bè,Chờ đợi giờ cao điểm\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="mau_khao_sat_so_cap_an_danh.csv"');
    res.send(csv);
  });

  app.get('/api/research/projects/:id/survey/summary', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID không hợp lệ.' });
    try {
      res.json(await getSurveySummary(pool, id));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/research/projects/:id/survey/import', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID không hợp lệ.' });
    try {
      const { rows } = parseCsv(String(req.body?.csv || ''));
      if (!rows.length) return res.status(400).json({ error: 'File CSV trống hoặc không đúng định dạng.' });
      const wardRes = await pool.query(`SELECT osm_id, name FROM wards`);
      const wardMap = new Map();
      for (const w of wardRes.rows) {
        wardMap.set(normText(w.name), w.osm_id);
        wardMap.set(normText(stripPrefix(w.name)), w.osm_id);
      }
      let inserted = 0, matched = 0;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const code = pick(r, ['respondent_code', 'ma_phieu', 'code', 'id']) || `KS-${Date.now()}-${i + 1}`;
          const wRaw = pick(r, ['ward_name', 'xa_phuong', 'phuong_xa', 'ward', 'dia_ban']);
          const wId = wRaw ? wardMap.get(normText(wRaw)) || wardMap.get(normText(stripPrefix(wRaw))) || null : null;
          if (wId) matched++;
          const age = pick(r, ['age_group', 'nhom_tuoi', 'tuoi', 'age']);
          const wtp = toInt(pick(r, ['willingness_to_pay', 'chi_tra', 'muc_gia', 'wtp']));
          const satRaw = toInt(pick(r, ['satisfaction_score', 'hai_long', 'satisfaction']));
          const sat = satRaw !== null ? Math.min(5, Math.max(1, satRaw)) : null;
          const npsRaw = toInt(pick(r, ['nps_score', 'nps']));
          const nps = npsRaw !== null ? Math.min(10, Math.max(0, npsRaw)) : null;
          const ch = pick(r, ['preferred_channel', 'kenh_uu_tien', 'channel']);
          const bar = pick(r, ['top_barrier', 'rao_can', 'barrier']);
          await client.query(
            `INSERT INTO research_survey_responses (project_id, respondent_code, ward_osm_id, ward_name_raw, age_group, willingness_to_pay, satisfaction_score, nps_score, preferred_channel, top_barrier, is_demo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,FALSE)`,
            [id, code, wId, wRaw || null, age || null, wtp, sat, nps, ch || null, bar || null]
          );
          inserted++;
        }
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK'); throw e; }
      finally { client.release(); }
      res.json({ inserted, matched_ward: matched, summary: await getSurveySummary(pool, id) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Clearly flagged DEMO survey tailored to project domain (NOT real survey data)
  app.post('/api/research/projects/:id/survey/seed-demo', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID không hợp lệ.' });
    try {
      const pRes = await pool.query(`SELECT * FROM research_projects WHERE id = $1`, [id]);
      if (!pRes.rows.length) return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      const project = pRes.rows[0];
      const inferred = inferBriefFromTitle(`${project.title} ${project.target_keyword || ''}`);
      const ranking = await computeProjectTopWards(pool, project, 6);
      const targetWards = ranking.top_wards;
      const ages = project.demographic_focus === 'women_15_49'
        ? ['18-24', '25-34', '25-34', '35-44', '45-49']
        : project.demographic_focus === 'youth_15_24'
        ? ['15-17', '18-24', '18-24', '25-34']
        : project.demographic_focus === 'elderly_60p'
        ? ['45-59', '60+', '60+', '35-44']
        : ['18-24', '25-34', '35-44', '45-59', '60+'];

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`DELETE FROM research_survey_responses WHERE project_id = $1 AND is_demo = TRUE`, [id]);
        for (let i = 0; i < 60; i++) {
          const w = targetWards[i % targetWards.length];
          const wtpIdx = (i + (Number(w.rwi || 0) >= 0.8 ? 2 : 0) + id) % inferred.wtpBase.length;
          const wtp = inferred.wtpBase[wtpIdx];
          const sat = w.is_white_space ? (i % 3 === 0 ? 4 : 3) : (i % 4 === 0 ? 5 : 4);
          const nps = w.is_white_space ? 6 + ((i + id) % 4) : 7 + ((i + id) % 4);
          const ch = inferred.channels[(i + id) % inferred.channels.length];
          const bar = inferred.barriers[(i + (w.is_white_space ? 0 : 1)) % inferred.barriers.length];
          await client.query(
            `INSERT INTO research_survey_responses (project_id, respondent_code, ward_osm_id, ward_name_raw, age_group, willingness_to_pay, satisfaction_score, nps_score, preferred_channel, top_barrier, is_demo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE)`,
            [id, `DEMO-${id}-${String(i + 1).padStart(3, '0')}`, w.osm_id, w.name, ages[i % ages.length], wtp, sat, Math.min(10, nps), ch, bar]
          );
        }
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK'); throw e; }
      finally { client.release(); }
      res.json({ seeded: 60, summary: await getSurveySummary(pool, id) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/research/projects/:id/survey', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID không hợp lệ.' });
    try {
      if (req.query.demoOnly === 'true') await pool.query(`DELETE FROM research_survey_responses WHERE project_id = $1 AND is_demo = TRUE`, [id]);
      else await pool.query(`DELETE FROM research_survey_responses WHERE project_id = $1`, [id]);
      res.json({ ok: true, summary: await getSurveySummary(pool, id) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/research/projects/:id/generate-report', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID không hợp lệ.' });
    try {
      const pRes = await pool.query(`SELECT * FROM research_projects WHERE id = $1`, [id]);
      if (!pRes.rows.length) return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      const project = pRes.rows[0];
      const isInternalAuthed = Boolean(getInternalUser(req));
      const [ranking, survey, intRes] = await Promise.all([
        computeProjectTopWards(pool, project, 10),
        getSurveySummary(pool, id),
        isInternalAuthed
          ? pool.query(`SELECT (SELECT COUNT(*)::int FROM internal_stores) AS stores, (SELECT COUNT(*)::int FROM internal_sales_monthly) AS sales_rows, (SELECT COALESCE(SUM(revenue), 0)::double precision FROM internal_sales_monthly) AS revenue`)
          : Promise.resolve({ rows: [{ stores: 0, sales_rows: 0, revenue: 0, locked: true }] }),
      ]);
      const internalSummary = intRes.rows[0];

      let markdown = '';
      let model = 'local-postgis-synthesizer';
      try {
        const ai = await synthesizeWithBedrock({ project, ranking, survey, internalSummary });
        if (ai) { markdown = ai.markdown; model = ai.model; }
      } catch (e) {
        console.warn('Bedrock report fallback to local:', e.message);
      }
      if (!markdown) markdown = buildLocalReportMarkdown({ project, ranking, survey, internalSummary });

      const snapshot = {
        generated_at: new Date().toISOString(),
        med_rwi: ranking.med_rwi,
        med_poi_per_10k: ranking.med_poi_per_10k,
        white_space_count: ranking.white_space_count,
        matched_poi_total: ranking.matched_poi_total,
        survey_total: survey.total,
        survey_nps: survey.nps.score,
      };
      const upd = await pool.query(
        `UPDATE research_projects SET report_markdown = $2, report_model = $3, report_snapshot = $4::jsonb, status = 'completed', updated_at = NOW() WHERE id = $1 RETURNING *`,
        [id, markdown, model, JSON.stringify(snapshot)]
      );
      res.json({ project: upd.rows[0], ranking, survey });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Public anonymized online survey form (Kotler Step 2 -> live responses in research_survey_responses)
  const publicSubmitHits = new Map();
  app.get('/api/public/surveys/:id', async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'Mã khảo sát không hợp lệ.' });
      const [projRes, wardsRes, cntRes] = await Promise.all([
        pool.query(
          `SELECT id, title, problem_statement, target_segment, survey_questions FROM research_projects WHERE id = $1`,
          [id]
        ),
        pool.query(`SELECT osm_id, name, unit_type FROM wards ORDER BY unit_type ASC, name ASC`),
        pool.query(`SELECT COUNT(*)::int AS total FROM research_survey_responses WHERE project_id = $1`, [id]),
      ]);
      if (projRes.rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy khảo sát này.' });
      res.json({
        project: projRes.rows[0],
        response_count: cntRes.rows[0].total,
        wards: wardsRes.rows,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/public/surveys/:id/submit', async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'Mã khảo sát không hợp lệ.' });
      const ip = String(req.headers['x-forwarded-for'] || req.ip || 'local').split(',')[0].trim();
      const now = Date.now();
      const hit = publicSubmitHits.get(ip);
      if (hit && now - hit.t < 10 * 60 * 1000 && hit.c >= 20) {
        return res.status(429).json({ error: 'Bạn đã gửi quá nhiều phiếu trong thời gian ngắn. Vui lòng thử lại sau.' });
      }
      if (!hit || now - hit.t >= 10 * 60 * 1000) publicSubmitHits.set(ip, { c: 1, t: now });
      else hit.c += 1;

      const projCheck = await pool.query(`SELECT id FROM research_projects WHERE id = $1`, [id]);
      if (projCheck.rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy khảo sát này.' });

      const b = req.body || {};
      const wardOsmId = b.ward_osm_id ? Number(b.ward_osm_id) : null;
      const ageGroup = b.age_group ? String(b.age_group).slice(0, 40) : null;
      const wtp = b.willingness_to_pay !== '' && b.willingness_to_pay != null ? Math.max(0, Math.round(Number(b.willingness_to_pay) || 0)) : null;
      const sat = b.satisfaction_score != null && b.satisfaction_score !== '' ? Math.min(5, Math.max(1, Math.round(Number(b.satisfaction_score)))) : null;
      const nps = b.nps_score != null && b.nps_score !== '' ? Math.min(10, Math.max(0, Math.round(Number(b.nps_score)))) : null;
      const channel = b.preferred_channel ? String(b.preferred_channel).slice(0, 80) : null;
      const barrier = b.top_barrier ? String(b.top_barrier).slice(0, 120) : null;
      const note = b.note ? String(b.note).trim().slice(0, 500) : '';

      let wardNameRaw = b.ward_name ? String(b.ward_name).slice(0, 100) : null;
      if (wardOsmId && Number.isFinite(wardOsmId) && !wardNameRaw) {
        const w = await pool.query(`SELECT name FROM wards WHERE osm_id = $1`, [wardOsmId]);
        wardNameRaw = w.rows[0]?.name || null;
      }

      const code = `WEB-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
      await pool.query(
        `INSERT INTO research_survey_responses (
          project_id, respondent_code, ward_osm_id, ward_name_raw, age_group,
          willingness_to_pay, satisfaction_score, nps_score, preferred_channel, top_barrier, answers, is_demo
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,false)`,
        [
          id,
          code,
          Number.isFinite(wardOsmId) ? wardOsmId : null,
          wardNameRaw,
          ageGroup,
          wtp,
          sat,
          nps,
          channel,
          barrier,
          JSON.stringify(note ? { note } : {}),
        ]
      );

      res.status(201).json({ ok: true, respondent_code: code });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}
