import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import XLSX from 'xlsx';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import centroid from '@turf/centroid';
import { point } from '@turf/helpers';

const rawDir = path.resolve('..', 'data', 'raw');
const outDir = path.resolve('..', 'data', 'processed');
fs.mkdirSync(outDir, { recursive: true });

const nbProvince = JSON.parse(fs.readFileSync(path.join(rawDir, 'ninhbinh_province.geojson'), 'utf8'));
const wardsFC = JSON.parse(fs.readFileSync(path.join(outDir, 'ninhbinh_wards.geojson'), 'utf8'));

const stripPrefix = (s) =>
  s
    .toLowerCase()
    .replace(/^(thành phố|tỉnh|quận|huyện|thị xã|phường|xã|thị trấn|đặc khu|đường|phố)\s+/i, '')
    .trim();

const normalizeText = (s) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const wardEntries = wardsFC.features.map((f) => {
  const c = centroid(f);
  let pt = c.geometry.coordinates;
  if (!booleanPointInPolygon(point(pt), f)) {
    const ring = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
    pt = ring[0];
  }
  return {
    feature: f,
    osm_id: f.properties.osm_id,
    name: f.properties.name,
    normFull: normalizeText(f.properties.name),
    normBase: normalizeText(stripPrefix(f.properties.name)),
    centroid: pt,
  };
});

// Map old pre-2025 districts/cities/wards across Ninh Bình, Hà Nam, Nam Định to 2025 ward names
const LEGACY_WARD_ALIAS = [
  ['quang trung', 'Phường Nam Định'],
  ['cua bac', 'Phường Nam Định'],
  ['ba trieu', 'Phường Nam Định'],
  ['ngo quyen', 'Phường Nam Định'],
  ['vi xuyen', 'Phường Nam Định'],
  ['tran dang ninh', 'Phường Nam Định'],
  ['hoa vuong', 'Phường Nam Định'],
  ['nang tinh', 'Phường Nam Định'],
  ['cua nam', 'Phường Thành Nam'],
  ['van mien', 'Phường Thành Nam'],
  ['loc vuong', 'Phường Đông A'],
  ['loc ha', 'Phường Thiên Trường'],
  ['loc hoa', 'Phường Thiên Trường'],
  ['loc an', 'Phường Trường Thi'],
  ['my xa', 'Phường Nam Định'],
  ['thanh pho nam dinh', 'Phường Nam Định'],
  ['tp nam dinh', 'Phường Nam Định'],
  ['tan thanh', 'Phường Hoa Lư'],
  ['dong thanh', 'Phường Hoa Lư'],
  ['van giang', 'Phường Hoa Lư'],
  ['phuc thanh', 'Phường Hoa Lư'],
  ['nam thanh', 'Phường Hoa Lư'],
  ['thanh binh', 'Phường Hoa Lư'],
  ['ninh khanh', 'Phường Hoa Lư'],
  ['ninh tien', 'Phường Hoa Lư'],
  ['ninh nhat', 'Phường Hoa Lư'],
  ['ninh my', 'Phường Hoa Lư'],
  ['ninh giang', 'Phường Tây Hoa Lư'],
  ['ninh hai', 'Phường Nam Hoa Lư'],
  ['tam coc', 'Phường Nam Hoa Lư'],
  ['bich dong', 'Phường Nam Hoa Lư'],
  ['ninh thang', 'Phường Nam Hoa Lư'],
  ['ninh phong', 'Phường Nam Hoa Lư'],
  ['ninh son', 'Phường Đông Hoa Lư'],
  ['ninh phuc', 'Phường Đông Hoa Lư'],
  ['thanh pho ninh binh', 'Phường Hoa Lư'],
  ['tp ninh binh', 'Phường Hoa Lư'],
  ['thanh pho hoa lu', 'Phường Hoa Lư'],
  ['tp hoa lu', 'Phường Hoa Lư'],
  ['bac son', 'Phường Tam Điệp'],
  ['nam son', 'Phường Tam Điệp'],
  ['tay son', 'Phường Tam Điệp'],
  ['thanh pho tam diep', 'Phường Tam Điệp'],
  ['tp tam diep', 'Phường Tam Điệp'],
  ['minh khai', 'Phường Phủ Lý'],
  ['tran hung dao', 'Phường Phủ Lý'],
  ['hai ba trung', 'Phường Phủ Lý'],
  ['le hong phong', 'Phường Phủ Lý'],
  ['luong khanh thien', 'Phường Phủ Lý'],
  ['quang trung phu ly', 'Phường Phủ Lý'],
  ['thanh chau', 'Phường Phủ Lý'],
  ['thanh pho phu ly', 'Phường Phủ Lý'],
  ['tp phu ly', 'Phường Phủ Lý'],
  ['thi xa duy tien', 'Phường Duy Tiên'],
  ['hoa mac', 'Phường Duy Tiên'],
  ['thi xa kim bang', 'Phường Kim Bảng'],
  ['que', 'Phường Kim Bảng'],
  ['ba sao', 'Phường Tam Chúc'],
  ['gian khau', 'Xã Gia Trấn'],
  ['khanh phu', 'Phường Đông Hoa Lư'],
  ['huyen gia vien', 'Xã Gia Viễn'],
  ['huyen nho quan', 'Xã Nho Quan'],
  ['huyen yen khanh', 'Xã Yên Khánh'],
  ['huyen yen mo', 'Xã Yên Mô'],
  ['huyen kim son', 'Xã Kim Sơn'],
  ['huyen hoa lu', 'Phường Hoa Lư'],
  ['huyen thanh liem', 'Xã Thanh Liêm'],
  ['huyen binh luc', 'Xã Bình Lục'],
  ['huyen ly nhan', 'Xã Lý Nhân'],
  ['huyen giao thuy', 'Xã Giao Thủy'],
  ['huyen hai hau', 'Xã Hải Hậu'],
  ['huyen xuan truong', 'Xã Xuân Trường'],
  ['huyen nghia hung', 'Xã Nghĩa Hưng'],
  ['huyen truc ninh', 'Xã Trực Ninh'],
  ['huyen vu ban', 'Xã Vụ Bản'],
  ['huyen y yen', 'Xã Ý Yên'],
  ['huyen nam truc', 'Xã Nam Trực'],
  ['huyen my loc', 'Phường Mỹ Lộc'],
];

// Verified industrial parks in Ninh Bình (post-2025 merger: Ninh Bình + Hà Nam + Nam Định)
const INDUSTRIAL_PARKS = [
  { kw: 'gian khau', coords: [105.9244, 20.3208] },
  { kw: 'khanh phu', coords: [106.0385, 20.2145] },
  { kw: 'phuc son', coords: [106.0025, 20.2185] },
  { kw: 'ninh phuc', coords: [106.0175, 20.228] },
  { kw: 'tam diep', coords: [105.9085, 20.1455] },
  { kw: 'khanh cu', coords: [106.0825, 20.181] },
  { kw: 'dong van', coords: [105.915, 20.664] },
  { kw: 'chau son', coords: [105.902, 20.541] },
  { kw: 'hoa mac', coords: [105.968, 20.627] },
  { kw: 'kim bang', coords: [105.875, 20.578] },
  { kw: 'thanh liem', coords: [105.948, 20.478] },
  { kw: 'hoa xa', coords: [106.1355, 20.4405] },
  { kw: 'bao minh', coords: [106.079, 20.371] },
  { kw: 'my thuan', coords: [106.105, 20.467] },
  { kw: 'rang dong', coords: [106.153, 20.015] },
  { kw: 'aurora', coords: [106.153, 20.015] },
];

// Build local street coordinate index from extracted OSM roads
console.log('Indexing local OSM streets...');
const streetCoords = new Map();
const roadRL = readline.createInterface({
  input: fs.createReadStream(path.join(rawDir, 'ninhbinh_roads.ndjson')),
  crlfDelay: Infinity,
});
for await (const line of roadRL) {
  if (!line.trim()) continue;
  const r = JSON.parse(line);
  const name = r.properties?.name;
  if (!name || name.length < 4) continue;
  const norm = normalizeText(stripPrefix(name));
  if (norm.length < 4) continue;
  const coords = r.geometry?.coordinates;
  if (!coords?.length) continue;
  const mid = coords[Math.floor(coords.length / 2)];
  if (!streetCoords.has(norm)) streetCoords.set(norm, []);
  const arr = streetCoords.get(norm);
  if (arr.length < 15) arr.push(mid);
}
console.log(`Indexed ${streetCoords.size} unique street names.`);

// Load OSM PoIs for exact company matching and real company/factory points
const osmPois = fs
  .readFileSync(path.join(rawDir, 'ninhbinh_pois.ndjson'), 'utf8')
  .trim()
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l));

const GOV_OR_NON_COMPANY_RE =
  /^(ubnd|ủy ban|hội đồng|công an|sở |phòng |chi cục|tòa án|viện kiểm sát|kho bạc|bảo hiểm xã hội|trường |tiểu học|thcs|thpt|mầm non|chùa |đền |nhà thờ|đình |miếu |phủ |hội trường|bảo tàng|làng gốm|khu công nghiệp|kcn )/i;

const osmPoiIndex = new Map();
const osmExtraCompanies = [];
for (const p of osmPois) {
  const name = (p.properties.name || '').trim();
  if (!name) continue;
  const norm = normalizeText(name);
  if (norm) osmPoiIndex.set(norm, p.geometry.coordinates);

  const tags = p.properties.tags || {};
  if (tags.office === 'government' || tags.office === 'educational_institution' || tags.office === 'ngo') continue;
  if (GOV_OR_NON_COMPANY_RE.test(name)) continue;

  const isCompany =
    ['company', 'it', 'logistics', 'insurance', 'financial', 'consulting', 'estate_agent', 'travel_agent', 'telecommunication', 'construction', 'architect', 'lawyer', 'accountant', 'advertising', 'energy_supplier', 'moving_company'].includes(tags.office) ||
    ['factory', 'warehouse', 'depot', 'manufacture'].includes(tags.industrial) ||
    tags.man_made === 'works' ||
    Boolean(tags.company) ||
    /^(công ty|cty|doanh nghiệp|tập đoàn|nhà máy|xí nghiệp|hợp tác xã|htx)\b/i.test(name);

  if (isCompany && booleanPointInPolygon(point(p.geometry.coordinates), nbProvince)) {
    osmExtraCompanies.push(p);
  }
}

const wardByName = new Map(wardEntries.map((w) => [w.name, w]));

function findWardFromAddress(addr) {
  if (!addr) return null;
  const normAddr = normalizeText(addr);
  const sorted = [...wardEntries].sort((a, b) => b.normBase.length - a.normBase.length);
  for (const w of sorted) {
    if (normAddr.includes(w.normFull)) return w;
  }
  for (const [alias, targetName] of LEGACY_WARD_ALIAS) {
    if (normAddr.includes(alias) && wardByName.has(targetName)) {
      return wardByName.get(targetName);
    }
  }
  for (const w of sorted) {
    if (w.normBase.length >= 5 && normAddr.includes(w.normBase)) return w;
  }
  return null;
}

function findStreetInAddress(addr, wardEntry) {
  if (!addr) return null;
  const segments = String(addr)
    .split(/[;,]/)
    .map((s) =>
      normalizeText(
        stripPrefix(
          s
            .replace(/^(số|so|lô|lo)\s+[\da-z/\-]+\s*/i, '')
            .replace(/^(khu đô thị|kđt|khu|tổ|thôn|xóm)\s+[^,]+/i, '')
        )
      )
    )
    .filter((s) => s.length >= 4);

  for (const seg of segments) {
    const pts = streetCoords.get(seg);
    if (!pts?.length) continue;
    if (wardEntry) {
      const inside = pts.find((c) => booleanPointInPolygon(point(c), wardEntry.feature));
      if (inside) return inside;
    }
    if (!wardEntry) return pts[0];
  }
  return null;
}

function findWardAtPoint(coords) {
  const pt = point(coords);
  for (const w of wardEntries) {
    if (booleanPointInPolygon(pt, w.feature)) return w;
  }
  return null;
}

function normalizeIndustry(raw) {
  const s = (raw || '').toLowerCase();
  if (!s) return 'Khác / Chưa phân loại';
  if (/ô tô|hyundai|cơ khí|máy móc|thép|kim loại|đóng tàu|thiết bị|khuôn|lắp ráp/.test(s)) return 'Cơ khí / Ô tô / Chế tạo';
  if (/điện tử|linh kiện điện|bán dẫn|vi mạch|công nghệ|phần mềm|tin học|viễn thông|isp|bưu điện|điện lực|vnpt/.test(s)) return 'Điện tử / Công nghệ / Viễn thông';
  if (/dệt|may|da giày|giày|sợi|vải|textile|thêu|chiếu/.test(s)) return 'Dệt may / Da giày / Thủ công';
  if (/nhựa|hóa chất|đạm|phân bón|cao su|bao bì|giấy|gỗ|nội thất|vật liệu|petro|hương phẩm/.test(s)) return 'Vật liệu / Hóa chất / Năng lượng';
  if (/vận tải|logistics|cảng|kho bãi|giao nhận|hàng hải|xuất nhập khẩu|taxi|limousine/.test(s)) return 'Logistics / Vận tải';
  if (/xây dựng|bất động sản|kiến trúc|xi măng|land/.test(s)) return 'Xây dựng / Xi măng / BĐS';
  if (/thực phẩm|nông sản|thủy sản|đồ uống|chăn nuôi|thức ăn|cargill|nông nghiệp|bánh|kẹo|nem/.test(s)) return 'Thực phẩm / Nông sản';
  if (/du lịch|lữ hành|tour|travel|khách sạn|nhà hàng|mua sắm|thương mại|bán buôn|bán lẻ|siêu thị|dịch vụ/.test(s)) return 'Du lịch / Thương mại / Dịch vụ';
  return 'Sản xuất / Kinh doanh khác';
}

const allRecords = [];

// 1. Optional user-supplied Ninh Bình Excel/CSV file
const optionalXlsx = path.join(rawDir, 'ninhbinh_companies.xlsx');
if (fs.existsSync(optionalXlsx)) {
  const wb = XLSX.readFile(optionalXlsx);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
  for (const r of rows) {
    const name = String(r['TÊN CÔNG TY TIẾNG VIỆT'] || r['name'] || r['Tên doanh nghiệp'] || '').trim();
    const address = String(r['ĐỊA CHỈ TIẾNG VIỆT'] || r['address'] || r['Địa chỉ'] || '').trim();
    if (!name || !address) continue;
    allRecords.push({
      tax_code: String(r['MÃ SỐ THUẾ'] || r['tax_code'] || r['MST'] || '').trim() || null,
      name,
      name_en: String(r['TÊN CÔNG TY TIẾNG ANH'] || r['name_en'] || '').trim() || null,
      address,
      industry_raw: String(r['NGÀNH NGHỀ'] || r['industry'] || '').trim(),
      company_type: String(r['LOẠI HÌNH DOANH NGHIỆP'] || r['company_type'] || '').trim() || null,
      founded_year: r['NĂM THÀNH LẬP'] ? Number(r['NĂM THÀNH LẬP']) || null : null,
      employees: r['SỐ LƯỢNG LAO ĐỘNG'] ? Number(r['SỐ LƯỢNG LAO ĐỘNG']) || null : null,
      capital_usd: r['VỐN ĐẦU TƯ (USD)'] ? Number(r['VỐN ĐẦU TƯ (USD)']) || null : null,
      phone: String(r['TEL'] || r['phone'] || r['Điện thoại'] || '').trim() || null,
      email: String(r['EMAIL'] || r['email'] || '').trim() || null,
      website: String(r['WEBSITE'] || r['website'] || '').trim() || null,
      source: 'opendata_ninhbinh_xlsx',
    });
  }
}

// 2. Cached official directory records from Trung tâm Xúc tiến Du lịch Ninh Bình
const dulichPath = path.join(rawDir, 'ninhbinh_dulich_companies.json');
if (fs.existsSync(dulichPath)) {
  const dlRows = JSON.parse(fs.readFileSync(dulichPath, 'utf8'));
  for (const r of dlRows) {
    allRecords.push({
      tax_code: r.tax_code || null,
      name: String(r.name || '').trim(),
      name_en: null,
      address: String(r.address || '').trim(),
      industry_raw: r.industry_raw || r.company_type || 'Du lịch / Thương mại / Dịch vụ',
      company_type: r.company_type || null,
      founded_year: null,
      employees: null,
      capital_usd: null,
      phone: r.phone || null,
      email: r.email || null,
      website: r.website || null,
      source: r.source || 'dulichninhbinh_gov',
    });
  }
}

const features = [];
const coordUseCount = new Map();
const seenNames = new Set();
const stats = { osm_match: 0, kcn_match: 0, street_match: 0, ward_centroid: 0, dropped_no_match: 0, osm_extra: 0 };

function jitterCoord(coords, stepDeg = 0.00028) {
  const key = `${coords[0].toFixed(4)},${coords[1].toFixed(4)}`;
  const count = coordUseCount.get(key) || 0;
  coordUseCount.set(key, count + 1);
  if (count === 0) return coords;
  const angle = count * 2.3999632;
  const radius = stepDeg * Math.sqrt(count);
  return [
    Number((coords[0] + radius * Math.cos(angle)).toFixed(7)),
    Number((coords[1] + radius * Math.sin(angle)).toFixed(7)),
  ];
}

for (const rec of allRecords) {
  const name = rec.name;
  if (!name) continue;
  const normName = normalizeText(name);
  if (seenNames.has(normName)) continue;
  seenNames.add(normName);

  const addr = rec.address;
  const normAddr = normalizeText(addr);
  const wardMatch = findWardFromAddress(addr);

  let coords = null;
  let precision = null;

  if (osmPoiIndex.has(normName) && booleanPointInPolygon(point(osmPoiIndex.get(normName)), nbProvince)) {
    coords = osmPoiIndex.get(normName);
    precision = 'osm_exact';
    stats.osm_match++;
  } else {
    const kcn = INDUSTRIAL_PARKS.find((k) => normAddr.includes(k.kw));
    if (kcn) {
      coords = kcn.coords;
      precision = 'industrial_park';
      stats.kcn_match++;
    } else {
      const streetPt = findStreetInAddress(addr, wardMatch);
      if (streetPt) {
        coords = streetPt;
        precision = 'street_match';
        stats.street_match++;
      } else if (wardMatch) {
        coords = wardMatch.centroid;
        precision = 'ward_centroid';
        stats.ward_centroid++;
      } else {
        stats.dropped_no_match++;
        continue;
      }
    }
  }

  const finalCoords = jitterCoord(coords, precision === 'ward_centroid' ? 0.0006 : 0.00025);
  const ward = findWardAtPoint(finalCoords) || wardMatch;

  features.push({
    type: 'Feature',
    properties: {
      tax_code: rec.tax_code,
      name,
      name_en: rec.name_en,
      address: addr,
      industry: normalizeIndustry(`${rec.industry_raw} ${rec.name}`),
      industry_detail: rec.industry_raw || null,
      company_type: rec.company_type,
      founded_year: rec.founded_year,
      employees: rec.employees,
      capital_usd: rec.capital_usd,
      phone: rec.phone,
      email: rec.email,
      website: rec.website,
      ward_osm_id: ward?.osm_id || null,
      ward_name: ward?.name || null,
      geocode_precision: precision,
      source: rec.source,
    },
    geometry: { type: 'Point', coordinates: finalCoords },
  });
}

for (const p of osmExtraCompanies) {
  const normName = normalizeText(p.properties.name);
  if (seenNames.has(normName)) continue;
  seenNames.add(normName);
  const coords = p.geometry.coordinates;
  const ward = findWardAtPoint(coords);
  stats.osm_extra++;
  features.push({
    type: 'Feature',
    properties: {
      tax_code: null,
      name: p.properties.name,
      name_en: null,
      address: p.properties.address || ward?.name || 'Tỉnh Ninh Bình',
      industry: normalizeIndustry(`${p.properties.tags?.industrial || ''} ${p.properties.tags?.office || ''} ${p.properties.name}`),
      industry_detail: p.properties.subcategory,
      company_type: p.properties.tags?.office || p.properties.tags?.industrial || p.properties.tags?.man_made || 'company',
      founded_year: null,
      employees: null,
      capital_usd: null,
      phone: p.properties.phone,
      email: null,
      website: p.properties.website,
      ward_osm_id: ward?.osm_id || null,
      ward_name: ward?.name || null,
      geocode_precision: 'osm_exact',
      source: 'osm',
    },
    geometry: { type: 'Point', coordinates: coords },
  });
}

fs.writeFileSync(
  path.join(outDir, 'ninhbinh_companies.geojson'),
  JSON.stringify({ type: 'FeatureCollection', features })
);
console.log('Saved ninhbinh_companies.geojson! Total:', features.length, 'Stats:', stats);
