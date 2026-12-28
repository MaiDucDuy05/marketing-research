// Internal Records API module (Kotler & Armstrong 17e Ch.4 — Internal Databases)
// Handles CSV import (with column mapping + ward matching + ST_Intersects fallback),
// batch management/rollback, UTF-8 BOM templates, explicit demo seeding, and analytics summary.

export const DATASET_TYPES = ['stores', 'sales', 'inventory', 'customers'];

export const DATASET_SCHEMAS = {
  stores: {
    label: 'Cửa hàng / Điểm bán',
    required: ['store_code', 'name'],
    fields: [
      { key: 'store_code', label: 'Mã cửa hàng', aliases: ['ma_cua_hang', 'ma_ch', 'code', 'store_id'] },
      { key: 'name', label: 'Tên cửa hàng', aliases: ['ten_cua_hang', 'ten', 'store_name'] },
      { key: 'ward_name', label: 'Xã / Phường', aliases: ['xa_phuong', 'phuong_xa', 'ward', 'dia_ban'] },
      { key: 'address', label: 'Địa chỉ', aliases: ['dia_chi', 'addr'] },
      { key: 'channel', label: 'Kênh', aliases: ['kenh', 'loai', 'type'] },
      { key: 'area_m2', label: 'Diện tích (m²)', aliases: ['dien_tich', 'area'] },
      { key: 'monthly_rent', label: 'Tiền thuê/tháng (VNĐ)', aliases: ['tien_thue', 'rent'] },
      { key: 'opened_at', label: 'Ngày mở (YYYY-MM-DD)', aliases: ['ngay_mo', 'open_date'] },
      { key: 'lon', label: 'Kinh độ (lon)', aliases: ['kinh_do', 'lng', 'longitude'] },
      { key: 'lat', label: 'Vĩ độ (lat)', aliases: ['vi_do', 'latitude'] },
    ],
    template:
      'store_code,name,ward_name,address,channel,area_m2,monthly_rent,opened_at,lon,lat\n' +
      'NB-HL-01,Cửa hàng Hoa Lư Trung tâm,Phường Hoa Lư,"12 Trần Hưng Đạo, Hoa Lư",Cửa hàng,85,18000000,2024-03-15,105.975,20.253\n' +
      'NB-ND-01,Cửa hàng Nam Định 1,Phường Nam Định,"45 Lê Hồng Phong, Nam Định",Cửa hàng,110,22000000,2023-11-01,106.168,20.434\n',
  },
  sales: {
    label: 'Doanh thu & Chi phí tháng',
    required: ['period_month', 'revenue'],
    fields: [
      { key: 'period_month', label: 'Tháng (YYYY-MM)', aliases: ['thang', 'month', 'period', 'ky'] },
      { key: 'store_code', label: 'Mã cửa hàng', aliases: ['ma_cua_hang', 'ma_ch', 'code'] },
      { key: 'ward_name', label: 'Xã / Phường', aliases: ['xa_phuong', 'phuong_xa', 'ward', 'dia_ban'] },
      { key: 'product_category', label: 'Nhóm sản phẩm', aliases: ['nhom_sp', 'nganh_hang', 'category', 'product'] },
      { key: 'orders_count', label: 'Số đơn hàng', aliases: ['so_don', 'orders', 'don_hang'] },
      { key: 'revenue', label: 'Doanh thu (VNĐ)', aliases: ['doanh_thu', 'sales', 'dt'] },
      { key: 'cogs', label: 'Giá vốn (VNĐ)', aliases: ['gia_von', 'cost_of_goods'] },
      { key: 'marketing_cost', label: 'Chi phí Marketing (VNĐ)', aliases: ['chi_phi_mkt', 'mkt_cost', 'marketing', 'ads_cost'] },
      { key: 'operating_cost', label: 'Chi phí vận hành (VNĐ)', aliases: ['chi_phi_vh', 'opex', 'operating'] },
    ],
    template:
      'period_month,store_code,ward_name,product_category,orders_count,revenue,cogs,marketing_cost,operating_cost\n' +
      '2026-06,NB-HL-01,Phường Hoa Lư,Đồ uống,1850,92500000,46250000,9500000,19000000\n' +
      '2026-06,NB-ND-01,Phường Nam Định,Đồ uống,2420,121000000,60500000,11800000,22500000\n',
  },
  inventory: {
    label: 'Tồn kho & Đứt hàng tháng',
    required: ['period_month', 'stock_qty'],
    fields: [
      { key: 'period_month', label: 'Tháng (YYYY-MM)', aliases: ['thang', 'month', 'period'] },
      { key: 'store_code', label: 'Mã cửa hàng', aliases: ['ma_cua_hang', 'ma_ch', 'code'] },
      { key: 'ward_name', label: 'Xã / Phường', aliases: ['xa_phuong', 'phuong_xa', 'ward'] },
      { key: 'product_category', label: 'Nhóm sản phẩm', aliases: ['nhom_sp', 'nganh_hang', 'category'] },
      { key: 'stock_qty', label: 'Số lượng tồn', aliases: ['ton_kho', 'qty', 'quantity'] },
      { key: 'stock_value', label: 'Giá trị tồn (VNĐ)', aliases: ['gia_tri_ton', 'value'] },
      { key: 'stockout_days', label: 'Số ngày đứt hàng', aliases: ['ngay_dut_hang', 'stockout'] },
    ],
    template:
      'period_month,store_code,ward_name,product_category,stock_qty,stock_value,stockout_days\n' +
      '2026-06,NB-HL-01,Phường Hoa Lư,Đồ uống,420,21000000,2\n' +
      '2026-06,NB-ND-01,Phường Nam Định,Đồ uống,610,30500000,0\n',
  },
  customers: {
    label: 'Khách hàng CRM (ẩn danh)',
    required: ['customer_code'],
    fields: [
      { key: 'customer_code', label: 'Mã khách (ẩn danh)', aliases: ['ma_khach', 'ma_kh', 'id', 'cust_id'] },
      { key: 'ward_name', label: 'Xã / Phường', aliases: ['xa_phuong', 'phuong_xa', 'ward'] },
      { key: 'segment', label: 'Phân khúc', aliases: ['phan_khuc', 'nhom_kh', 'tier'] },
      { key: 'acquired_channel', label: 'Kênh thu hút', aliases: ['kenh_thu_hut', 'channel', 'source'] },
      { key: 'first_order_at', label: 'Đơn đầu tiên (YYYY-MM-DD)', aliases: ['don_dau', 'first_date'] },
      { key: 'last_order_at', label: 'Đơn gần nhất (YYYY-MM-DD)', aliases: ['don_cuoi', 'last_date'] },
      { key: 'total_orders', label: 'Tổng số đơn', aliases: ['so_don', 'orders'] },
      { key: 'total_spend', label: 'Tổng chi tiêu (VNĐ)', aliases: ['chi_tieu', 'spend', 'ltv'] },
    ],
    template:
      'customer_code,ward_name,segment,acquired_channel,first_order_at,last_order_at,total_orders,total_spend\n' +
      'KH-0001,Phường Hoa Lư,VIP,Tại cửa hàng,2025-11-04,2026-06-18,18,2450000\n' +
      'KH-0002,Phường Nam Định,Thân thiết,Zalo OA,2026-01-12,2026-06-10,9,1120000\n',
  },
};

function normText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripUnitPrefix(s) {
  return normText(s).replace(/^(phuong|xa|thi tran|p|x|tt|tp|thanh pho)\s+/, '').trim();
}

function toNum(v, fallback = 0) {
  if (v === null || v === undefined || v === '') return fallback;
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  const s = String(v).trim().replace(/\s/g, '');
  // Standard decimal number (e.g. 105.975, 20.253, 92500000, -12.3)
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  }
  // Vietnamese/European thousands dots (e.g. 92.500.000 or 1.250,5)
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    const n = Number(s.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : fallback;
  }
  // US thousands commas (e.g. 92,500,000 or 1,250.5)
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
    const n = Number(s.replace(/,/g, ''));
    return Number.isFinite(n) ? n : fallback;
  }
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

function toInt(v, fallback = 0) {
  return Math.round(toNum(v, fallback));
}

function parseDate(v) {
  if (!v) return null;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-01`;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const m2 = /^(\d{1,2})\/(\d{4})$/.exec(s);
  if (m2) return `${m2[2]}-${m2[1].padStart(2, '0')}-01`;
  return null;
}

function parseMonth(v) {
  const d = parseDate(v);
  if (!d) return null;
  return `${d.slice(0, 7)}-01`;
}

// RFC-4180 compliant CSV parser supporting quotes, commas, CRLF, and UTF-8 BOM
export function parseCsv(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  if (rows.length < 2) return { headers: rows[0] || [], records: [] };
  const headers = rows[0];
  const records = rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] ?? '';
    });
    return obj;
  });
  return { headers, records };
}

async function buildWardMatcher(pool) {
  const { rows } = await pool.query(`SELECT osm_id, name, unit_type FROM wards`);
  const exact = new Map();
  const bare = new Map();
  for (const w of rows) {
    exact.set(normText(w.name), Number(w.osm_id));
    const b = stripUnitPrefix(w.name);
    if (!bare.has(b)) bare.set(b, []);
    bare.get(b).push(Number(w.osm_id));
  }
  return (wardName) => {
    if (!wardName) return null;
    const n = normText(wardName);
    if (exact.has(n)) return exact.get(n);
    const b = stripUnitPrefix(wardName);
    if (bare.has(b) && bare.get(b).length >= 1) return bare.get(b)[0];
    return null;
  };
}

function mapRecord(raw, datasetType, columnMap) {
  const out = {};
  const schema = DATASET_SCHEMAS[datasetType];
  if (columnMap && typeof columnMap === 'object' && Object.keys(columnMap).length > 0) {
    for (const f of schema.fields) {
      const col = columnMap[f.key];
      if (col && raw[col] !== undefined) out[f.key] = raw[col];
    }
    return out;
  }
  // Auto-match by field key or known Vietnamese/English aliases
  const normKeys = new Map();
  for (const k of Object.keys(raw)) normKeys.set(normText(k).replace(/\s+/g, '_'), k);
  for (const f of schema.fields) {
    const candidates = [f.key, ...f.aliases];
    for (const c of candidates) {
      if (raw[c] !== undefined) {
        out[f.key] = raw[c];
        break;
      }
      const matchKey = normKeys.get(c);
      if (matchKey !== undefined) {
        out[f.key] = raw[matchKey];
        break;
      }
    }
  }
  return out;
}

// Deterministic pseudo-random helper so demo seeding is realistic & reproducible
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export async function runDemoSeed(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Remove previous demo batches so clicking twice stays idempotent & clean
    await client.query(`DELETE FROM internal_import_batches WHERE is_demo = true`);

    const storesDef = [
      ['NB-ND-01', 'Cửa hàng Nam Định 1', 'Phường Nam Định', '45 Lê Hồng Phong', 'Cửa hàng', 110, 22000000, '2023-09-10', 106.168, 20.434, 1.32],
      ['NB-ND-02', 'Cửa hàng Trường Thi', 'Phường Trường Thi', '118 Trần Thái Tông', 'Cửa hàng', 78, 14500000, '2024-06-01', 106.185, 20.422, 0.96],
      ['NB-HL-01', 'Flagship Hoa Lư', 'Phường Hoa Lư', '12 Trần Hưng Đạo', 'Cửa hàng', 120, 24000000, '2023-05-15', 105.975, 20.253, 1.42],
      ['NB-HL-02', 'Kiosk Du lịch Nam Hoa Lư', 'Phường Nam Hoa Lư', 'Đường Tràng An', 'Cửa hàng', 55, 11000000, '2025-01-20', 105.955, 20.215, 0.88],
      ['NB-PL-01', 'Cửa hàng Phủ Lý Trung tâm', 'Phường Phủ Lý', '88 Biên Hòa', 'Cửa hàng', 95, 19500000, '2024-01-10', 105.913, 20.545, 1.24],
      ['NB-DV-01', 'Điểm bán KCN Đồng Văn', 'Phường Đồng Văn', 'Cổng KCN Đồng Văn II', 'Đại lý', 70, 9500000, '2024-08-01', 105.932, 20.654, 1.15],
      ['NB-HN-01', 'Đại lý Hà Nam', 'Phường Hà Nam', 'Trục QL1A Mới', 'Đại lý', 65, 8200000, '2025-03-05', 105.912, 20.515, 0.92],
      ['NB-XT-01', 'Cửa hàng Xuân Trường', 'Xã Xuân Trường', 'Khu phố Trung tâm', 'Cửa hàng', 68, 7500000, '2025-02-14', 106.342, 20.292, 0.78],
      ['NB-GT-01', 'Đại lý Giao Thủy', 'Xã Giao Thủy', 'Ngã tư Ngô Đồng', 'Đại lý', 60, 6800000, '2025-04-01', 106.453, 20.268, 0.72],
      ['NB-YY-01', 'Kho & Điểm bán Ý Yên', 'Xã Ý Yên', 'QL10 Lâm', 'Kho', 160, 8000000, '2024-10-12', 106.018, 20.324, 0.64],
      ['NB-LT-01', 'Kiosk Liêm Tuyền', 'Phường Liêm Tuyền', 'Gần nút giao Cao tốc', 'Điểm bán di động', 35, 5200000, '2025-09-01', 105.948, 20.506, 0.58],
      ['NB-TD-01', 'Đại lý Tam Điệp', 'Phường Tam Điệp', 'Quang Trung', 'Đại lý', 64, 7000000, '2024-11-22', 105.922, 20.155, 0.69],
    ];

    const matchWard = await buildWardMatcher(client);
    const rng = seeded(20261227);

    // 1. Seed stores
    const bStore = await client.query(
      `INSERT INTO internal_import_batches (dataset_type, file_name, is_demo, notes)
       VALUES ('stores', 'DEMO_cua_hang_ninh_binh.csv', true, 'Bộ dữ liệu nội bộ mô phỏng cho trình diễn Kotler MIS') RETURNING id`
    );
    const storeIdByCode = new Map();
    const wardIdByStoreCode = new Map();
    let storeMatched = 0;

    for (const [code, name, wName, addr, channel, area, rent, opened, lon, lat] of storesDef) {
      let wardId = matchWard(wName);
      if (!wardId) {
        const sp = await client.query(
          `SELECT osm_id FROM wards WHERE ST_Intersects(geom, ST_SetSRID(ST_MakePoint($1,$2),4326)) LIMIT 1`,
          [lon, lat]
        );
        wardId = sp.rows[0]?.osm_id ?? null;
      }
      if (wardId) storeMatched++;
      const res = await client.query(
        `INSERT INTO internal_stores (batch_id, store_code, name, address, channel, area_m2, monthly_rent, opened_at, ward_osm_id, ward_name_raw, geom)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,ST_SetSRID(ST_MakePoint($11,$12),4326))
         ON CONFLICT (store_code) DO UPDATE SET name = EXCLUDED.name, batch_id = EXCLUDED.batch_id, ward_osm_id = EXCLUDED.ward_osm_id
         RETURNING id, ward_osm_id`,
        [bStore.rows[0].id, code, name, addr, channel, area, rent, opened, wardId, wName, lon, lat]
      );
      storeIdByCode.set(code, res.rows[0].id);
      wardIdByStoreCode.set(code, res.rows[0].ward_osm_id);
    }
    await client.query(`UPDATE internal_import_batches SET row_count = $1, matched_ward_count = $2 WHERE id = $3`, [
      storesDef.length,
      storeMatched,
      bStore.rows[0].id,
    ]);

    // 2. Seed 6 months sales (2026-01 -> 2026-06) x 3 product categories
    const months = ['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01'];
    const cats = [
      ['Đồ uống & F&B', 0.50, 0.44, 0.11],
      ['Tiêu dùng nhanh (FMCG)', 0.32, 0.62, 0.08],
      ['Combo Du lịch / Quà', 0.18, 0.48, 0.14],
    ];
    const bSales = await client.query(
      `INSERT INTO internal_import_batches (dataset_type, file_name, is_demo, notes)
       VALUES ('sales', 'DEMO_doanh_thu_6_thang_2026.csv', true, 'Mô phỏng 6 tháng × 12 điểm bán × 3 nhóm sản phẩm') RETURNING id`
    );
    let salesCount = 0;
    let salesMatched = 0;
    for (let mi = 0; mi < months.length; mi++) {
      const seasonal = [0.92, 1.08, 0.96, 1.05, 1.14, 1.22][mi]; // Tet bump T2 + summer peak T5-T6
      for (const [code, , wName, , , , rent, , , , mult] of storesDef) {
        const sId = storeIdByCode.get(code);
        const wId = wardIdByStoreCode.get(code);
        for (const [catName, share, cogsPct, mktPct] of cats) {
          const rev = Math.round((85000000 * mult * share * seasonal * (0.9 + rng() * 0.22)) / 1000) * 1000;
          const orders = Math.max(45, Math.round(rev / (48000 + rng() * 14000)));
          const cogs = Math.round(rev * (cogsPct + (rng() - 0.5) * 0.04));
          const mkt = Math.round(rev * (mktPct + (rng() - 0.5) * 0.03));
          const opex = Math.round((rent * share) + rev * 0.07);
          await client.query(
            `INSERT INTO internal_sales_monthly (batch_id, store_id, store_code, ward_osm_id, ward_name_raw, period_month, product_category, orders_count, revenue, cogs, marketing_cost, operating_cost)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
            [bSales.rows[0].id, sId, code, wId, wName, months[mi], catName, orders, rev, cogs, mkt, opex]
          );
          salesCount++;
          if (wId) salesMatched++;
        }
      }
    }
    await client.query(`UPDATE internal_import_batches SET row_count = $1, matched_ward_count = $2 WHERE id = $3`, [
      salesCount,
      salesMatched,
      bSales.rows[0].id,
    ]);

    // 3. Seed 3 months inventory (2026-04 -> 2026-06) with realistic rainy-season stockout alerts
    const invMonths = ['2026-04-01', '2026-05-01', '2026-06-01'];
    const bInv = await client.query(
      `INSERT INTO internal_import_batches (dataset_type, file_name, is_demo, notes)
       VALUES ('inventory', 'DEMO_ton_kho_Q2_2026.csv', true, 'Mô phỏng tồn kho quý 2 & cảnh báo đứt hàng mùa mưa') RETURNING id`
    );
    let invCount = 0;
    let invMatched = 0;
    for (let mi = 0; mi < invMonths.length; mi++) {
      for (const [code, , , , , , , , , , mult] of storesDef) {
        const sId = storeIdByCode.get(code);
        const wId = wardIdByStoreCode.get(code);
        for (const [catName, share] of cats) {
          const qty = Math.round(620 * mult * share * (0.75 + rng() * 0.55));
          const val = Math.round(qty * (42000 + rng() * 18000));
          const stockout = (code === 'NB-HL-01' || code === 'NB-DV-01' || code === 'NB-GT-01') && mi >= 1 && rng() > 0.35
            ? Math.ceil(rng() * 5)
            : rng() > 0.85 ? 1 : 0;
          await client.query(
            `INSERT INTO internal_inventory_monthly (batch_id, store_id, store_code, ward_osm_id, period_month, product_category, stock_qty, stock_value, stockout_days)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [bInv.rows[0].id, sId, code, wId, invMonths[mi], catName, qty, val, stockout]
          );
          invCount++;
          if (wId) invMatched++;
        }
      }
    }
    await client.query(`UPDATE internal_import_batches SET row_count = $1, matched_ward_count = $2 WHERE id = $3`, [
      invCount,
      invMatched,
      bInv.rows[0].id,
    ]);

    // 4. Seed 240 anonymized CRM customers across stores' wards + White Space wards (e.g. Xuân Hưng)
    const custWards = [
      ...storesDef.map((s) => s[2]),
      'Xã Xuân Hưng',
      'Xã Hải Hưng',
      'Phường Châu Sơn',
    ];
    const segments = [
      ['VIP', 0.14, 14, 24, 1900000, 4200000],
      ['Thân thiết', 0.30, 6, 13, 650000, 1550000],
      ['Phổ thông', 0.42, 2, 5, 190000, 560000],
      ['Mới / Tiềm năng', 0.14, 1, 2, 65000, 210000],
    ];
    const channels = ['Tại cửa hàng', 'Zalo OA', 'Facebook Ads', 'Giới thiệu bạn bè', 'App giao hàng'];
    const bCust = await client.query(
      `INSERT INTO internal_import_batches (dataset_type, file_name, is_demo, notes)
       VALUES ('customers', 'DEMO_crm_khach_hang_an_danh.csv', true, '240 hồ sơ CRM ẩn danh (không chứa SĐT/email/CCCD)') RETURNING id`
    );
    let custMatched = 0;
    for (let i = 1; i <= 240; i++) {
      const code = `DEMO-KH-${String(i).padStart(4, '0')}`;
      const wName = custWards[Math.floor(rng() * custWards.length)];
      const wId = matchWard(wName);
      if (wId) custMatched++;
      const r = rng();
      let acc = 0;
      let seg = segments[2];
      for (const s of segments) {
        acc += s[1];
        if (r <= acc) { seg = s; break; }
      }
      const orders = Math.floor(seg[2] + rng() * (seg[3] - seg[2] + 1));
      const spend = Math.round((seg[4] + rng() * (seg[5] - seg[4])) / 1000) * 1000;
      const ch = channels[Math.floor(rng() * channels.length)];
      const fMonth = 1 + Math.floor(rng() * 5);
      const lMonth = Math.min(6, fMonth + Math.floor(rng() * 4));
      await client.query(
        `INSERT INTO internal_customers (batch_id, customer_code, segment, acquired_channel, first_order_at, last_order_at, total_orders, total_spend, ward_osm_id, ward_name_raw)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (customer_code) DO UPDATE SET total_spend = EXCLUDED.total_spend, batch_id = EXCLUDED.batch_id`,
        [
          bCust.rows[0].id,
          code,
          seg[0],
          ch,
          `2026-0${fMonth}-${String(1 + Math.floor(rng() * 27)).padStart(2, '0')}`,
          `2026-0${lMonth}-${String(1 + Math.floor(rng() * 27)).padStart(2, '0')}`,
          orders,
          spend,
          wId,
          wName,
        ]
      );
    }
    await client.query(`UPDATE internal_import_batches SET row_count = $1, matched_ward_count = $2 WHERE id = $3`, [
      240,
      custMatched,
      bCust.rows[0].id,
    ]);

    await client.query('COMMIT');
    return {
      ok: true,
      stores: storesDef.length,
      sales_rows: salesCount,
      inventory_rows: invCount,
      customers: 240,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export function registerInternalRoutes(app, pool, requireAuth, requireAdmin = requireAuth) {
  if (typeof requireAuth === 'function') {
    app.use('/api/internal', requireAuth);
  }
  // List schemas + column mapping specs
  app.get('/api/internal/schemas', (_req, res) => {
    res.json(DATASET_SCHEMAS);
  });

  // Download UTF-8 BOM CSV template for Excel
  app.get('/api/internal/templates/:type', (req, res) => {
    const type = String(req.params.type || '');
    const schema = DATASET_SCHEMAS[type];
    if (!schema) return res.status(400).json({ error: 'Loại dữ liệu không hợp lệ.' });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="mau_${type}_ninh_binh.csv"`);
    res.send(`\uFEFF${schema.template}`);
  });

  // List import batches
  app.get('/api/internal/batches', async (_req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT id, dataset_type, file_name, row_count, matched_ward_count, skipped_count, is_demo, notes, uploaded_at
        FROM internal_import_batches
        ORDER BY uploaded_at DESC, id DESC
      `);
      res.json({ batches: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Delete / rollback an import batch
  app.delete('/api/internal/batches/:id', requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID đợt nạp không hợp lệ.' });
    try {
      const { rowCount } = await pool.query(`DELETE FROM internal_import_batches WHERE id = $1`, [id]);
      if (!rowCount) return res.status(404).json({ error: 'Không tìm thấy đợt nạp.' });
      res.json({ ok: true, deleted_batch_id: id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Seed realistic simulated demo dataset (clearly flagged is_demo = true)
  app.post('/api/internal/seed-demo', requireAdmin, async (_req, res) => {
    try {
      const result = await runDemoSeed(pool);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Import CSV text or pre-parsed rows into a dataset table
  app.post('/api/internal/import', requireAdmin, async (req, res) => {
    const datasetType = String(req.body?.dataset_type || '');
    if (!DATASET_TYPES.includes(datasetType)) {
      return res.status(400).json({ error: 'dataset_type phải là stores | sales | inventory | customers.' });
    }
    const fileName = String(req.body?.file_name || `import_${datasetType}.csv`).slice(0, 120);
    const isDemo = Boolean(req.body?.is_demo);
    const notes = req.body?.notes ? String(req.body.notes).slice(0, 400) : null;
    const columnMap = req.body?.column_map || null;

    let rawRecords = [];
    if (Array.isArray(req.body?.rows)) {
      rawRecords = req.body.rows;
    } else if (typeof req.body?.csv_text === 'string') {
      rawRecords = parseCsv(req.body.csv_text).records;
    }
    if (!rawRecords.length) {
      return res.status(400).json({ error: 'Không tìm thấy dòng dữ liệu nào để import.' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const matchWard = await buildWardMatcher(client);
      const existingStores = await client.query(`SELECT id, store_code, ward_osm_id FROM internal_stores`);
      const storeMap = new Map(existingStores.rows.map((s) => [String(s.store_code).trim(), s]));

      const batchRes = await client.query(
        `INSERT INTO internal_import_batches (dataset_type, file_name, is_demo, notes)
         VALUES ($1, $2, $3, $4) RETURNING id, dataset_type, file_name, is_demo, uploaded_at`,
        [datasetType, fileName, isDemo, notes]
      );
      const batchId = batchRes.rows[0].id;

      let imported = 0;
      let matchedWard = 0;
      let skipped = 0;
      const errors = [];

      for (let i = 0; i < rawRecords.length; i++) {
        const rec = mapRecord(rawRecords[i], datasetType, columnMap);
        const rowNum = i + 2;

        try {
          let wardId = matchWard(rec.ward_name);

          if (datasetType === 'stores') {
            const code = String(rec.store_code || '').trim();
            const name = String(rec.name || '').trim();
            if (!code || !name) {
              skipped++;
              if (errors.length < 15) errors.push(`Dòng ${rowNum}: thiếu mã hoặc tên cửa hàng.`);
              continue;
            }
            const lon = rec.lon !== '' && rec.lon !== undefined ? Number(String(rec.lon).trim().replace(',', '.')) : NaN;
            const lat = rec.lat !== '' && rec.lat !== undefined ? Number(String(rec.lat).trim().replace(',', '.')) : NaN;
            const hasCoords = Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
            if (!wardId && hasCoords) {
              const sp = await client.query(
                `SELECT osm_id FROM wards WHERE ST_Intersects(geom, ST_SetSRID(ST_MakePoint($1,$2),4326)) LIMIT 1`,
                [lon, lat]
              );
              wardId = sp.rows[0]?.osm_id ?? null;
            }
            await client.query(
              `INSERT INTO internal_stores (batch_id, store_code, name, address, channel, area_m2, monthly_rent, opened_at, ward_osm_id, ward_name_raw, geom)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,${hasCoords ? 'ST_SetSRID(ST_MakePoint($11,$12),4326)' : 'NULL'})
               ON CONFLICT (store_code) DO UPDATE SET
                 batch_id = EXCLUDED.batch_id,
                 name = EXCLUDED.name,
                 address = EXCLUDED.address,
                 channel = EXCLUDED.channel,
                 area_m2 = EXCLUDED.area_m2,
                 monthly_rent = EXCLUDED.monthly_rent,
                 opened_at = EXCLUDED.opened_at,
                 ward_osm_id = COALESCE(EXCLUDED.ward_osm_id, internal_stores.ward_osm_id),
                 ward_name_raw = EXCLUDED.ward_name_raw,
                 geom = COALESCE(EXCLUDED.geom, internal_stores.geom)`,
              hasCoords
                ? [batchId, code, name, rec.address || null, rec.channel || 'Cửa hàng', toNum(rec.area_m2, null), toNum(rec.monthly_rent, 0), parseDate(rec.opened_at), wardId, rec.ward_name || null, lon, lat]
                : [batchId, code, name, rec.address || null, rec.channel || 'Cửa hàng', toNum(rec.area_m2, null), toNum(rec.monthly_rent, 0), parseDate(rec.opened_at), wardId, rec.ward_name || null]
            );
            imported++;
            if (wardId) matchedWard++;
          } else if (datasetType === 'sales') {
            const period = parseMonth(rec.period_month);
            if (!period) {
              skipped++;
              if (errors.length < 15) errors.push(`Dòng ${rowNum}: tháng không hợp lệ (${rec.period_month || 'trống'}).`);
              continue;
            }
            const sc = String(rec.store_code || '').trim();
            const store = sc ? storeMap.get(sc) : null;
            if (!wardId && store?.ward_osm_id) wardId = Number(store.ward_osm_id);
            await client.query(
              `INSERT INTO internal_sales_monthly (batch_id, store_id, store_code, ward_osm_id, ward_name_raw, period_month, product_category, orders_count, revenue, cogs, marketing_cost, operating_cost)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
              [
                batchId,
                store?.id ?? null,
                sc || null,
                wardId,
                rec.ward_name || null,
                period,
                rec.product_category || 'Tổng hợp',
                toInt(rec.orders_count, 0),
                toNum(rec.revenue, 0),
                toNum(rec.cogs, 0),
                toNum(rec.marketing_cost, 0),
                toNum(rec.operating_cost, 0),
              ]
            );
            imported++;
            if (wardId) matchedWard++;
          } else if (datasetType === 'inventory') {
            const period = parseMonth(rec.period_month);
            if (!period) {
              skipped++;
              if (errors.length < 15) errors.push(`Dòng ${rowNum}: tháng không hợp lệ.`);
              continue;
            }
            const sc = String(rec.store_code || '').trim();
            const store = sc ? storeMap.get(sc) : null;
            if (!wardId && store?.ward_osm_id) wardId = Number(store.ward_osm_id);
            await client.query(
              `INSERT INTO internal_inventory_monthly (batch_id, store_id, store_code, ward_osm_id, period_month, product_category, stock_qty, stock_value, stockout_days)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
              [
                batchId,
                store?.id ?? null,
                sc || null,
                wardId,
                period,
                rec.product_category || 'Tổng hợp',
                toInt(rec.stock_qty, 0),
                toNum(rec.stock_value, 0),
                toInt(rec.stockout_days, 0),
              ]
            );
            imported++;
            if (wardId) matchedWard++;
          } else if (datasetType === 'customers') {
            const code = String(rec.customer_code || '').trim();
            if (!code) {
              skipped++;
              if (errors.length < 15) errors.push(`Dòng ${rowNum}: thiếu customer_code.`);
              continue;
            }
            await client.query(
              `INSERT INTO internal_customers (batch_id, customer_code, segment, acquired_channel, first_order_at, last_order_at, total_orders, total_spend, ward_osm_id, ward_name_raw)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
               ON CONFLICT (customer_code) DO UPDATE SET
                 batch_id = EXCLUDED.batch_id,
                 segment = EXCLUDED.segment,
                 acquired_channel = EXCLUDED.acquired_channel,
                 first_order_at = EXCLUDED.first_order_at,
                 last_order_at = EXCLUDED.last_order_at,
                 total_orders = EXCLUDED.total_orders,
                 total_spend = EXCLUDED.total_spend,
                 ward_osm_id = COALESCE(EXCLUDED.ward_osm_id, internal_customers.ward_osm_id)`,
              [
                batchId,
                code,
                rec.segment || 'Phổ thông',
                rec.acquired_channel || 'Tại cửa hàng',
                parseDate(rec.first_order_at),
                parseDate(rec.last_order_at),
                toInt(rec.total_orders, 0),
                toNum(rec.total_spend, 0),
                wardId,
                rec.ward_name || null,
              ]
            );
            imported++;
            if (wardId) matchedWard++;
          }
        } catch (rowErr) {
          skipped++;
          if (errors.length < 15) errors.push(`Dòng ${rowNum}: ${rowErr.message}`);
        }
      }

      if (imported === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Không import được dòng hợp lệ nào.', skipped, errors });
      }

      await client.query(
        `UPDATE internal_import_batches SET row_count = $1, matched_ward_count = $2, skipped_count = $3 WHERE id = $4`,
        [imported, matchedWard, skipped, batchId]
      );
      await client.query('COMMIT');

      res.json({
        ok: true,
        batch: { ...batchRes.rows[0], row_count: imported, matched_ward_count: matchedWard, skipped_count: skipped },
        imported,
        matched_ward: matchedWard,
        skipped,
        errors,
      });
    } catch (err) {
      await client.query('ROLLBACK');
      res.status(500).json({ error: err.message });
    } finally {
      client.release();
    }
  });

  // Aggregated summary joining Internal Records with Market Context (v_internal_vs_market)
  app.get('/api/internal/summary', async (_req, res) => {
    try {
      const [batchesRes, totalsRes, monthlyRes, catRes, segRes, chRes, invAlertRes, wardsRes, storesRes] =
        await Promise.all([
          pool.query(`SELECT id, dataset_type, file_name, row_count, matched_ward_count, skipped_count, is_demo, notes, uploaded_at FROM internal_import_batches ORDER BY uploaded_at DESC, id DESC`),
          pool.query(`
            SELECT
              (SELECT COUNT(*)::int FROM internal_stores) AS stores,
              (SELECT COUNT(*)::int FROM internal_sales_monthly) AS sales_rows,
              (SELECT COUNT(*)::int FROM internal_inventory_monthly) AS inventory_rows,
              (SELECT COUNT(*)::int FROM internal_customers) AS customers,
              (SELECT COALESCE(SUM(orders_count), 0)::int FROM internal_sales_monthly) AS total_orders,
              (SELECT COALESCE(SUM(revenue), 0)::double precision FROM internal_sales_monthly) AS total_revenue,
              (SELECT COALESCE(SUM(cogs), 0)::double precision FROM internal_sales_monthly) AS total_cogs,
              (SELECT COALESCE(SUM(marketing_cost), 0)::double precision FROM internal_sales_monthly) AS total_marketing_cost,
              (SELECT COALESCE(SUM(operating_cost), 0)::double precision FROM internal_sales_monthly) AS total_operating_cost,
              (SELECT COALESCE(SUM(stock_qty), 0)::int FROM internal_inventory_monthly) AS total_stock_qty,
              (SELECT COALESCE(SUM(stock_value), 0)::double precision FROM internal_inventory_monthly) AS total_stock_value,
              (SELECT COALESCE(SUM(stockout_days), 0)::int FROM internal_inventory_monthly) AS total_stockout_days,
              (SELECT COALESCE(SUM(total_spend), 0)::double precision FROM internal_customers) AS total_customer_spend,
              (SELECT BOOL_OR(is_demo) FROM internal_import_batches) AS has_demo
          `),
          pool.query(`
            SELECT TO_CHAR(period_month, 'YYYY-MM') AS month,
                   COALESCE(SUM(orders_count), 0)::int AS orders,
                   COALESCE(SUM(revenue), 0)::double precision AS revenue,
                   COALESCE(SUM(revenue - cogs), 0)::double precision AS gross_profit,
                   COALESCE(SUM(marketing_cost), 0)::double precision AS marketing_cost,
                   COALESCE(SUM(revenue - cogs - marketing_cost - operating_cost), 0)::double precision AS net_profit
            FROM internal_sales_monthly
            GROUP BY period_month
            ORDER BY period_month
          `),
          pool.query(`
            SELECT product_category AS category,
                   COALESCE(SUM(orders_count), 0)::int AS orders,
                   COALESCE(SUM(revenue), 0)::double precision AS revenue,
                   COALESCE(SUM(revenue - cogs), 0)::double precision AS gross_profit
            FROM internal_sales_monthly
            GROUP BY product_category
            ORDER BY revenue DESC
          `),
          pool.query(`
            SELECT COALESCE(segment, 'Khác') AS segment,
                   COUNT(*)::int AS customers,
                   COALESCE(SUM(total_orders), 0)::int AS orders,
                   COALESCE(SUM(total_spend), 0)::double precision AS spend,
                   ROUND(AVG(total_spend)::numeric, 0)::double precision AS avg_ltv
            FROM internal_customers
            GROUP BY COALESCE(segment, 'Khác')
            ORDER BY spend DESC
          `),
          pool.query(`
            SELECT COALESCE(acquired_channel, 'Khác') AS channel,
                   COUNT(*)::int AS customers,
                   COALESCE(SUM(total_spend), 0)::double precision AS spend
            FROM internal_customers
            GROUP BY COALESCE(acquired_channel, 'Khác')
            ORDER BY customers DESC
          `),
          pool.query(`
            SELECT COALESCE(s.name, i.store_code, 'Chưa rõ') AS store_name,
                   i.store_code,
                   TO_CHAR(i.period_month, 'YYYY-MM') AS month,
                   i.product_category AS category,
                   i.stock_qty,
                   i.stock_value::double precision AS stock_value,
                   i.stockout_days,
                   w.name AS ward_name
            FROM internal_inventory_monthly i
            LEFT JOIN internal_stores s ON s.id = i.store_id
            LEFT JOIN wards w ON w.osm_id = i.ward_osm_id
            WHERE i.stockout_days > 0
            ORDER BY i.stockout_days DESC, i.period_month DESC
            LIMIT 12
          `),
          pool.query(`
            SELECT osm_id, name, unit_type, population, poi_count, company_count, rwi_mean, digital_score,
                   store_count, orders_count, revenue, gross_profit, net_profit, gross_margin_pct, roas,
                   revenue_per_10k_pop, stockout_days, customer_count, avg_ltv
            FROM v_internal_vs_market
            WHERE revenue > 0 OR store_count > 0 OR customer_count > 0
            ORDER BY revenue DESC, rwi_mean DESC NULLS LAST
          `),
          pool.query(`
            SELECT osm_id, name, unit_type, population, poi_count, rwi_mean, digital_score, ntl_growth_22_25_pct
            FROM v_internal_vs_market
            WHERE store_count = 0 AND revenue = 0 AND rwi_mean IS NOT NULL
            ORDER BY rwi_mean DESC, population DESC
            LIMIT 8
          `),
        ]);

      const t = totalsRes.rows[0];
      const hasData = t.stores > 0 || t.sales_rows > 0 || t.inventory_rows > 0 || t.customers > 0;
      const grossProfit = t.total_revenue - t.total_cogs;
      const netProfit = grossProfit - t.total_marketing_cost - t.total_operating_cost;

      res.json({
        has_data: hasData,
        has_demo: Boolean(t.has_demo),
        totals: {
          ...t,
          gross_profit: grossProfit,
          net_profit: netProfit,
          gross_margin_pct: t.total_revenue > 0 ? Number(((grossProfit / t.total_revenue) * 100).toFixed(1)) : 0,
          roas: t.total_marketing_cost > 0 ? Number((t.total_revenue / t.total_marketing_cost).toFixed(2)) : 0,
          avg_ltv: t.customers > 0 ? Math.round(t.total_customer_spend / t.customers) : 0,
        },
        monthly_trend: monthlyRes.rows,
        by_category: catRes.rows,
        by_segment: segRes.rows,
        by_channel: chRes.rows,
        inventory_alerts: invAlertRes.rows,
        ward_comparison: wardsRes.rows,
        untapped_high_rwi_wards: storesRes.rows,
        batches: batchesRes.rows,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Detailed records for drill-down tabs (stores P&L, sales ledger, inventory, CRM)
  app.get('/api/internal/details', async (_req, res) => {
    try {
      const [storesRes, salesRes, invRes, custRes] = await Promise.all([
        pool.query(`
          SELECT
            s.id,
            s.store_code,
            s.name,
            s.address,
            s.channel,
            s.area_m2::double precision AS area_m2,
            s.monthly_rent::double precision AS monthly_rent,
            TO_CHAR(s.opened_at, 'YYYY-MM-DD') AS opened_at,
            s.ward_osm_id,
            COALESCE(w.name, s.ward_name_raw) AS ward_name,
            wd.rwi_mean,
            COALESCE(sl.orders_count, 0)::int AS orders_count,
            COALESCE(sl.months_count, 0)::int AS months_count,
            COALESCE(sl.revenue, 0)::double precision AS revenue,
            COALESCE(sl.cogs, 0)::double precision AS cogs,
            COALESCE(sl.marketing_cost, 0)::double precision AS marketing_cost,
            COALESCE(sl.operating_cost, 0)::double precision AS operating_cost,
            COALESCE(sl.gross_profit, 0)::double precision AS gross_profit,
            COALESCE(sl.net_profit, 0)::double precision AS net_profit,
            COALESCE(iv.stock_qty, 0)::int AS stock_qty,
            COALESCE(iv.stock_value, 0)::double precision AS stock_value,
            COALESCE(iv.stockout_days, 0)::int AS stockout_days,
            COALESCE(cu.customer_count, 0)::int AS customer_count
          FROM internal_stores s
          LEFT JOIN wards w ON w.osm_id = s.ward_osm_id
          LEFT JOIN ward_demographics wd ON wd.ward_osm_id = s.ward_osm_id
          LEFT JOIN (
            SELECT store_id,
                   COUNT(DISTINCT period_month)::int AS months_count,
                   SUM(orders_count)::int AS orders_count,
                   SUM(revenue) AS revenue,
                   SUM(cogs) AS cogs,
                   SUM(marketing_cost) AS marketing_cost,
                   SUM(operating_cost) AS operating_cost,
                   SUM(revenue - cogs) AS gross_profit,
                   SUM(revenue - cogs - marketing_cost - operating_cost) AS net_profit
            FROM internal_sales_monthly
            GROUP BY store_id
          ) sl ON sl.store_id = s.id
          LEFT JOIN (
            SELECT store_id,
                   SUM(stock_qty)::int AS stock_qty,
                   SUM(stock_value) AS stock_value,
                   SUM(stockout_days)::int AS stockout_days
            FROM internal_inventory_monthly
            GROUP BY store_id
          ) iv ON iv.store_id = s.id
          LEFT JOIN (
            SELECT ward_osm_id, COUNT(*)::int AS customer_count
            FROM internal_customers
            WHERE ward_osm_id IS NOT NULL
            GROUP BY ward_osm_id
          ) cu ON cu.ward_osm_id = s.ward_osm_id
          ORDER BY COALESCE(sl.revenue, 0) DESC, s.store_code ASC
        `),
        pool.query(`
          SELECT
            sm.id,
            TO_CHAR(sm.period_month, 'YYYY-MM') AS month,
            sm.store_code,
            COALESCE(s.name, sm.store_code, 'Chưa rõ') AS store_name,
            sm.ward_osm_id,
            COALESCE(w.name, sm.ward_name_raw) AS ward_name,
            sm.product_category AS category,
            sm.orders_count::int AS orders_count,
            sm.revenue::double precision AS revenue,
            sm.cogs::double precision AS cogs,
            sm.marketing_cost::double precision AS marketing_cost,
            sm.operating_cost::double precision AS operating_cost,
            (sm.revenue - sm.cogs)::double precision AS gross_profit,
            (sm.revenue - sm.cogs - sm.marketing_cost - sm.operating_cost)::double precision AS net_profit
          FROM internal_sales_monthly sm
          LEFT JOIN internal_stores s ON s.id = sm.store_id
          LEFT JOIN wards w ON w.osm_id = sm.ward_osm_id
          ORDER BY sm.period_month DESC, sm.revenue DESC
          LIMIT 1000
        `),
        pool.query(`
          SELECT
            i.id,
            TO_CHAR(i.period_month, 'YYYY-MM') AS month,
            i.store_code,
            COALESCE(s.name, i.store_code, 'Chưa rõ') AS store_name,
            i.ward_osm_id,
            w.name AS ward_name,
            i.product_category AS category,
            i.stock_qty::int AS stock_qty,
            i.stock_value::double precision AS stock_value,
            i.stockout_days::int AS stockout_days
          FROM internal_inventory_monthly i
          LEFT JOIN internal_stores s ON s.id = i.store_id
          LEFT JOIN wards w ON w.osm_id = i.ward_osm_id
          ORDER BY i.period_month DESC, i.stockout_days DESC, i.stock_value DESC
          LIMIT 1000
        `),
        pool.query(`
          SELECT
            c.id,
            c.customer_code,
            COALESCE(c.segment, 'Khác') AS segment,
            COALESCE(c.acquired_channel, 'Khác') AS acquired_channel,
            TO_CHAR(c.first_order_at, 'YYYY-MM-DD') AS first_order_at,
            TO_CHAR(c.last_order_at, 'YYYY-MM-DD') AS last_order_at,
            c.total_orders::int AS total_orders,
            c.total_spend::double precision AS total_spend,
            c.ward_osm_id,
            COALESCE(w.name, c.ward_name_raw) AS ward_name
          FROM internal_customers c
          LEFT JOIN wards w ON w.osm_id = c.ward_osm_id
          ORDER BY c.total_spend DESC, c.total_orders DESC
          LIMIT 1000
        `),
      ]);

      res.json({
        stores: storesRes.rows,
        sales: salesRes.rows,
        inventory: invRes.rows,
        customers: custRes.rows,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // RFM Analysis & Churn Risk segmentation (computed against MAX(last_order_at) for accurate cohorts)
  app.get('/api/internal/crm/rfm', async (_req, res) => {
    try {
      const { rows } = await pool.query(`
        WITH ref AS (
          SELECT COALESCE(MAX(last_order_at), CURRENT_DATE) AS ref_date FROM internal_customers
        ),
        base AS (
          SELECT
            c.id,
            c.customer_code,
            COALESCE(c.segment, 'Khác') AS original_segment,
            COALESCE(c.acquired_channel, 'Khác') AS acquired_channel,
            TO_CHAR(c.last_order_at, 'YYYY-MM-DD') AS last_order_at,
            c.total_orders::int AS total_orders,
            c.total_spend::double precision AS total_spend,
            c.ward_osm_id,
            COALESCE(w.name, c.ward_name_raw) AS ward_name,
            GREATEST(0, (ref.ref_date - COALESCE(c.last_order_at, ref.ref_date)))::int AS recency_days,
            TO_CHAR(ref.ref_date, 'YYYY-MM-DD') AS ref_date
          FROM internal_customers c
          CROSS JOIN ref
          LEFT JOIN wards w ON w.osm_id = c.ward_osm_id
        ),
        scored AS (
          SELECT
            *,
            NTILE(5) OVER (ORDER BY recency_days DESC, total_spend ASC)::int AS r_score,
            NTILE(5) OVER (ORDER BY total_orders ASC, total_spend ASC)::int AS f_score,
            NTILE(5) OVER (ORDER BY total_spend ASC, total_orders ASC)::int AS m_score
          FROM base
        )
        SELECT
          *,
          CASE
            WHEN r_score >= 4 AND f_score >= 4 AND m_score >= 4 THEN 'Champions'
            WHEN r_score >= 3 AND f_score >= 3 THEN 'Loyal'
            WHEN r_score <= 2 AND (f_score >= 3 OR m_score >= 4) THEN 'At Risk'
            WHEN r_score >= 4 AND f_score <= 2 THEN 'New Potential'
            WHEN r_score <= 2 AND f_score <= 2 THEN 'Hibernating'
            ELSE 'Developing'
          END AS rfm_key
        FROM scored
        ORDER BY
          CASE
            WHEN r_score <= 2 AND (f_score >= 3 OR m_score >= 4) THEN 0
            WHEN r_score >= 4 AND f_score >= 4 AND m_score >= 4 THEN 1
            ELSE 2
          END,
          total_spend DESC;
      `);

      const META = {
        Champions: { label: 'Khách chủ lực', action: 'Giữ VIP, tặng đặc quyền & chương trình giới thiệu bạn bè', color: '#14532d', badge: 'g' },
        Loyal: { label: 'Trung thành', action: 'Upsell combo giá trị cao & tích điểm định kỳ', color: '#0f766e', badge: 'b' },
        'At Risk': { label: 'Nguy cơ rời bỏ', action: 'Gửi voucher kéo lại ngay qua Zalo OA / SMS trong 7 ngày', color: '#be123c', badge: 'r' },
        'New Potential': { label: 'Mới tiềm năng', action: 'Chăm sóc 30 ngày đầu để chốt đơn thứ 2', color: '#2563eb', badge: 'b' },
        Developing: { label: 'Đang phát triển', action: 'Đề xuất ưu đãi mua lặp lại theo mùa vụ', color: '#d97706', badge: 'a' },
        Hibernating: { label: 'Ngủ đông', action: 'Remarketing chi phí thấp hoặc tách khỏi tệp ads chính', color: '#64748b', badge: 's' },
      };

      const aggMap = new Map();
      for (const k of Object.keys(META)) {
        aggMap.set(k, { key: k, ...META[k], customers: 0, total_spend: 0, avg_recency: 0, avg_orders: 0 });
      }
      const customers = rows.map((r) => {
        const m = META[r.rfm_key] || META.Developing;
        const a = aggMap.get(r.rfm_key) || aggMap.get('Developing');
        a.customers++;
        a.total_spend += Number(r.total_spend || 0);
        a.avg_recency += Number(r.recency_days || 0);
        a.avg_orders += Number(r.total_orders || 0);
        return {
          ...r,
          rfm_label: m.label,
          rfm_badge: m.badge,
          rfm_action: m.action,
          rfm_code: `${r.r_score}${r.f_score}${r.m_score}`,
        };
      });

      const segments = Array.from(aggMap.values())
        .filter((a) => a.customers > 0)
        .map((a) => ({
          ...a,
          avg_ltv: Math.round(a.total_spend / a.customers),
          avg_recency: Math.round(a.avg_recency / a.customers),
          avg_orders: Number((a.avg_orders / a.customers).toFixed(1)),
        }))
        .sort((a, b) => b.total_spend - a.total_spend);

      res.json({
        reference_date: rows[0]?.ref_date || null,
        total_customers: customers.length,
        churn_risk_count: aggMap.get('At Risk').customers,
        churn_risk_revenue: Math.round(aggMap.get('At Risk').total_spend),
        segments,
        customers,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Auth-gated GeoJSON of internal store pins for plotting on WeMap when logged in
  app.get('/api/internal/stores/geojson', async (_req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'id', s.id,
              'properties', jsonb_build_object(
                'id', s.id,
                'store_code', s.store_code,
                'name', s.name,
                'address', s.address,
                'channel', s.channel,
                'area_m2', s.area_m2,
                'monthly_rent', s.monthly_rent,
                'ward_osm_id', s.ward_osm_id,
                'ward_name', COALESCE(w.name, s.ward_name_raw),
                'rwi_mean', wd.rwi_mean,
                'revenue', COALESCE(sl.revenue, 0)::double precision,
                'net_profit', COALESCE(sl.net_profit, 0)::double precision,
                'orders_count', COALESCE(sl.orders_count, 0)::int,
                'roas', CASE WHEN COALESCE(sl.mkt, 0) > 0 THEN ROUND((sl.revenue / sl.mkt)::numeric, 2)::double precision ELSE 0 END,
                'stockout_days', COALESCE(iv.stockout_days, 0)::int
              ),
              'geometry', ST_AsGeoJSON(s.geom)::jsonb
            )
          ), '[]'::jsonb)
        ) AS fc
        FROM internal_stores s
        LEFT JOIN wards w ON w.osm_id = s.ward_osm_id
        LEFT JOIN ward_demographics wd ON wd.ward_osm_id = s.ward_osm_id
        LEFT JOIN (
          SELECT store_id, SUM(revenue) AS revenue, SUM(revenue - cogs - marketing_cost - operating_cost) AS net_profit,
                 SUM(orders_count) AS orders_count, SUM(marketing_cost) AS mkt
          FROM internal_sales_monthly GROUP BY store_id
        ) sl ON sl.store_id = s.id
        LEFT JOIN (
          SELECT store_id, SUM(stockout_days)::int AS stockout_days
          FROM internal_inventory_monthly GROUP BY store_id
        ) iv ON iv.store_id = s.id
        WHERE s.geom IS NOT NULL;
      `);
      res.json(rows[0].fc);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}
