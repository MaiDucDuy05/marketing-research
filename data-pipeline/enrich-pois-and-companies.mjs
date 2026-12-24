import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';
const WEMAP_KEY = process.env.VITE_WEMAP_TOKEN || '';

const rawDir = path.resolve('..', 'data', 'raw');
const geocodeCachePath = path.join(rawDir, 'wemap_geocode_cache.json');
let geocodeCache = fs.existsSync(geocodeCachePath)
  ? JSON.parse(fs.readFileSync(geocodeCachePath, 'utf8'))
  : {};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normalizeText(s) {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapOvertureCategory(catL1, prim, name) {
  const p = (prim || '').toLowerCase();
  const l1 = (catL1 || '').toLowerCase();
  const n = (name || '').toLowerCase();

  if (l1 === 'health_care' || /hospital|clinic|doctor|dentist|pharmacy|medical|drugstore/.test(p))
    return 'Y tế';
  if (l1 === 'education' || /school|university|college|kindergarten|preschool|academy|tutor/.test(p))
    return 'Giáo dục';
  if (l1 === 'food_and_drink' || /restaurant|cafe|coffee|bakery|fast_food|bar|pub|tea_room|eatery|noodle/.test(p))
    return 'Ẩm thực / F&B';
  if (l1 === 'lodging' || /hotel|motel|resort|homestay|hostel|guest_house|inn/.test(p))
    return 'Du lịch / Lưu trú';
  if (l1 === 'travel_and_transportation' || /bus_station|train_station|gas_station|fuel|parking|airport|taxi|ferry|port/.test(p))
    return 'Giao thông / Vận tải';
  if (l1 === 'sports_and_recreation' || l1 === 'arts_and_entertainment' || /gym|fitness|stadium|park|pool|billiard|karaoke|cinema|museum/.test(p))
    return 'Giải trí / Thể thao';
  if (l1 === 'community_and_government' || /government|police|post_office|courthouse|fire_station|town_hall/.test(p))
    return 'Hành chính / Công cộng';
  if (l1 === 'cultural_and_historic' || /church|temple|pagoda|mosque|religious|shrine|historic|monument/.test(p))
    return 'Văn hóa / Tôn giáo';
  if (/bank|atm|credit_union|financial|insurance|investment|pawn/.test(p))
    return 'Tài chính / Ngân hàng';
  if (l1 === 'shopping' || /store|shop|market|supermarket|mall|boutique|pharmacy|electronics|hardware|jewelry/.test(p))
    return 'Bán lẻ / Cửa hàng';
  if (l1 === 'services_and_business' || l1 === 'lifestyle_services') {
    if (/\b(công ty|cty|tnhh|cổ phần|tập đoàn|nhà máy|xí nghiệp|doanh nghiệp|jsc|co\.,?\s*ltd)\b/i.test(n))
      return 'Doanh nghiệp / Văn phòng';
    return 'Thương mại / Dịch vụ';
  }
  return 'Tiện ích khác';
}

function normalizeIndustry(raw) {
  const s = (raw || '').toLowerCase();
  if (!s) return 'Sản xuất / Kinh doanh khác';
  if (/ô tô|hyundai|cơ khí|máy móc|thép|kim loại|đóng tàu|thiết bị|khuôn|lắp ráp|automotive|manufactur|machinery|metal/.test(s))
    return 'Cơ khí / Ô tô / Chế tạo';
  if (/điện tử|linh kiện|bán dẫn|công nghệ|phần mềm|tin học|viễn thông|isp|bưu điện|điện lực|vnpt|it_|software|computer|telecom|electronic/.test(s))
    return 'Điện tử / Công nghệ / Viễn thông';
  if (/dệt|may|da giày|giày|sợi|vải|textile|thêu|chiếu|apparel|garment|clothing/.test(s))
    return 'Dệt may / Da giày / Thủ công';
  if (/nhựa|hóa chất|đạm|phân bón|cao su|bao bì|giấy|gỗ|nội thất|vật liệu|petro|hương phẩm|plastic|chemical|furniture|packaging|energy/.test(s))
    return 'Vật liệu / Hóa chất / Năng lượng';
  if (/vận tải|logistics|cảng|kho bãi|giao nhận|hàng hải|xuất nhập khẩu|taxi|limousine|shipping|freight|cargo|moving/.test(s))
    return 'Logistics / Vận tải';
  if (/xây dựng|bất động sản|kiến trúc|xi măng|land|construction|real_estate|architect|contractor|building/.test(s))
    return 'Xây dựng / Xi măng / BĐS';
  if (/thực phẩm|nông sản|thủy sản|đồ uống|chăn nuôi|thức ăn|cargill|nông nghiệp|bánh|kẹo|nem|food|agri|farm/.test(s))
    return 'Thực phẩm / Nông sản';
  if (/du lịch|lữ hành|tour|travel|khách sạn|nhà hàng|mua sắm|thương mại|bán buôn|bán lẻ|siêu thị|dịch vụ|spa|giải trí|hotel|restaurant|retail|wholesale|event/.test(s))
    return 'Du lịch / Thương mại / Dịch vụ';
  return 'Sản xuất / Kinh doanh khác';
}

const COMP_NAME_RE =
  /\b(công ty|cty|tnhh|cổ phần|tập đoàn|nhà máy|xí nghiệp|doanh nghiệp|chi nhánh|hợp tác xã|htx|jsc|co\.,?\s*ltd|corp|corporation|group|logistics|xi măng|dệt may)\b/i;

const COMP_GOV_SKIP_RE =
  /^(ubnd|ủy ban|hội đồng|công an|sở |phòng |chi cục|tòa án|viện kiểm sát|kho bạc|trường |tiểu học|thcs|thpt|mầm non|chùa |đền |nhà thờ|đình |miếu |phủ )/i;

const COMP_CAT_RE =
  /(manufacturer|factory|industrial|logistics|freight|shipping|wholesal|construction|contractor|b2b|corporate_office|business_office|engineering|accounting|law_firm|real_estate|advertising|marketing|printing|energy|software|it_service)/i;

async function geocodeWithWeMap(address, name) {
  const cleanAddr = `${address}`.replace(/\s+/g, ' ').trim();
  const key = normalizeText(`${cleanAddr} ninh binh`);
  if (key in geocodeCache) return geocodeCache[key];
  if (!WEMAP_KEY || WEMAP_KEY === 'YOUR_WEMAP_ACCESS_TOKEN') return null;

  const queries = [
    `${cleanAddr}, Ninh Bình, Việt Nam`,
    `${name}, Ninh Bình, Việt Nam`,
  ];
  for (const q of queries) {
    try {
      const url = `https://apis.wemap.asia/v2/geocode-2/search?q=${encodeURIComponent(q)}&key=${WEMAP_KEY}&limit=1`;
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        const arr = await r.json();
        if (Array.isArray(arr) && arr[0]?.lon && arr[0]?.lat) {
          const lon = Number(arr[0].lon);
          const lat = Number(arr[0].lat);
          if (lon >= 105.53 && lon <= 106.59 && lat >= 19.86 && lat <= 20.71) {
            const val = { lon, lat, display: arr[0].display_name || '' };
            geocodeCache[key] = val;
            await sleep(120);
            return val;
          }
        }
      }
      await sleep(120);
    } catch {}
  }
  geocodeCache[key] = null;
  return null;
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 6 });

async function main() {
  const client = await pool.connect();
  try {
    console.log('Ensuring enrichment columns exist on pois and companies...');
    await client.query(`
      ALTER TABLE pois ADD COLUMN IF NOT EXISTS external_id TEXT;
      ALTER TABLE pois ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'osm';
      ALTER TABLE pois ADD COLUMN IF NOT EXISTS brand TEXT;
      ALTER TABLE pois ADD COLUMN IF NOT EXISTS email TEXT;
      ALTER TABLE pois ADD COLUMN IF NOT EXISTS confidence DOUBLE PRECISION;
      CREATE INDEX IF NOT EXISTS idx_pois_source ON pois (source);
      UPDATE pois SET source = 'osm' WHERE source IS NULL;

      ALTER TABLE companies ADD COLUMN IF NOT EXISTS overture_id TEXT;
      ALTER TABLE companies ADD COLUMN IF NOT EXISTS confidence DOUBLE PRECISION;

      ALTER TABLE wards ADD COLUMN IF NOT EXISTS overture_poi_count INTEGER DEFAULT 0;
    `);

    // 1. Load existing OSM PoIs normalized keys for quick dedup
    const osmPoisRes = await client.query(`
      SELECT name, ST_X(geom) AS lon, ST_Y(geom) AS lat
      FROM pois WHERE source = 'osm' AND name IS NOT NULL AND name <> '';
    `);
    const osmGrid = new Map(); // "lon3,lat3" -> Set(normName)
    for (const r of osmPoisRes.rows) {
      const k = `${r.lon.toFixed(3)},${r.lat.toFixed(3)}`;
      if (!osmGrid.has(k)) osmGrid.set(k, new Set());
      osmGrid.get(k).add(normalizeText(r.name));
    }
    const isNearOsmDup = (name, lon, lat) => {
      const norm = normalizeText(name);
      if (!norm) return false;
      const baseLon = Math.round(lon * 1000);
      const baseLat = Math.round(lat * 1000);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const s = osmGrid.get(`${((baseLon + dx) / 1000).toFixed(3)},${((baseLat + dy) / 1000).toFixed(3)}`);
          if (s && s.has(norm)) return true;
        }
      }
      return false;
    };

    // 2. Remove previous Overture imports for idempotent re-run
    await client.query(`DELETE FROM pois WHERE source = 'overture';`);
    await client.query(`DELETE FROM companies WHERE source IN ('overture', 'dulichninhbinh_gov');`);

    // 3. Stream Overture places NDJSON
    console.log('Streaming Overture Maps places (confidence >= 0.45)...');
    const ndjsonPath = path.join(rawDir, 'ninhbinh_overture_places.ndjson');
    const rl = readline.createInterface({ input: fs.createReadStream(ndjsonPath), crlfDelay: Infinity });

    let poiBatch = [];
    let poiInserted = 0;
    let poiSkippedLowConf = 0;
    let poiSkippedDup = 0;
    const overtureCompanies = [];
    const seenCompNames = new Set();

    const flushPois = async () => {
      if (poiBatch.length === 0) return;
      const extIds = [], names = [], cats = [], subs = [], brands = [], phones = [], emails = [], webs = [], addrs = [], confs = [], lons = [], lats = [];
      for (const p of poiBatch) {
        extIds.push(p.ext_id);
        names.push(p.name);
        cats.push(p.category);
        subs.push(p.subcategory);
        brands.push(p.brand);
        phones.push(p.phone);
        emails.push(p.email);
        webs.push(p.website);
        addrs.push(p.address);
        confs.push(p.confidence);
        lons.push(p.lon);
        lats.push(p.lat);
      }
      const res = await client.query(
        `
        WITH input AS (
          SELECT
            unnest($1::text[]) AS external_id,
            unnest($2::text[]) AS name,
            unnest($3::text[]) AS category,
            unnest($4::text[]) AS subcategory,
            unnest($5::text[]) AS brand,
            unnest($6::text[]) AS phone,
            unnest($7::text[]) AS email,
            unnest($8::text[]) AS website,
            unnest($9::text[]) AS address,
            unnest($10::double precision[]) AS confidence,
            ST_SetSRID(ST_MakePoint(unnest($11::double precision[]), unnest($12::double precision[])), 4326) AS geom
        ),
        prov AS (SELECT geom FROM provinces LIMIT 1)
        INSERT INTO pois (external_id, source, name, category, subcategory, brand, phone, email, website, address, confidence, geom)
        SELECT i.external_id, 'overture', i.name, i.category, i.subcategory, i.brand, i.phone, i.email, i.website, i.address, i.confidence, i.geom
        FROM input i, prov p
        WHERE ST_Intersects(p.geom, i.geom);
        `,
        [extIds, names, cats, subs, brands, phones, emails, webs, addrs, confs, lons, lats]
      );
      poiInserted += res.rowCount || 0;
      poiBatch = [];
    };

    for await (const line of rl) {
      if (!line.trim()) continue;
      let r;
      try { r = JSON.parse(line); } catch { continue; }
      const name = (r.name || '').trim();
      const conf = Number(r.confidence ?? 0);
      const lon = Number(r.lon);
      const lat = Number(r.lat);
      if (!name || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      if (conf < 0.45) {
        poiSkippedLowConf++;
        continue;
      }

      const category = mapOvertureCategory(r.cat_l1, r.category_primary, name);
      const fullAddr = [r.address, r.locality].filter(Boolean).join(', ') || null;

      if (!isNearOsmDup(name, lon, lat)) {
        poiBatch.push({
          ext_id: r.id,
          name,
          category,
          subcategory: r.category_primary || r.basic_category || r.cat_l1 || 'place',
          brand: r.brand || null,
          phone: r.phone || null,
          email: r.email || null,
          website: r.website || null,
          address: fullAddr,
          confidence: Number(conf.toFixed(3)),
          lon,
          lat,
        });
        if (poiBatch.length >= 2000) await flushPois();
      } else {
        poiSkippedDup++;
      }

      // Extract real businesses/companies
      if (!COMP_GOV_SKIP_RE.test(name)) {
        const isCompName = COMP_NAME_RE.test(name);
        const isCompCat = COMP_CAT_RE.test(r.category_primary || '') && conf >= 0.65;
        if ((isCompName && conf >= 0.48) || isCompCat) {
          const normN = normalizeText(name);
          if (!seenCompNames.has(normN)) {
            seenCompNames.add(normN);
            overtureCompanies.push({
              overture_id: r.id,
              name,
              address: fullAddr,
              industry_raw: `${r.category_primary || ''} ${r.cat_l2 || ''} ${name}`,
              company_type: r.category_primary || (isCompName ? 'company' : 'business'),
              phone: r.phone || null,
              email: r.email || null,
              website: r.website || null,
              confidence: Number(conf.toFixed(3)),
              lon,
              lat,
            });
          }
        }
      }
    }
    await flushPois();

    console.log(`Overture PoIs: inserted=${poiInserted}, skipped_low_conf=${poiSkippedLowConf}, skipped_osm_dup=${poiSkippedDup}`);

    // Spatial join ward_osm_id on new Overture PoIs
    console.log('Joining ward_osm_id onto Overture PoIs...');
    await client.query(`
      UPDATE pois p SET ward_osm_id = w.osm_id
      FROM wards w
      WHERE p.ward_osm_id IS NULL AND p.source = 'overture' AND ST_Intersects(p.geom, w.geom);
    `);

    // 4. Insert Overture companies (clipped strictly to province & avoiding duplicates with OSM)
    const osmCompRes = await client.query(`SELECT name FROM companies WHERE source = 'osm';`);
    const existingCompNames = new Set(osmCompRes.rows.map((r) => normalizeText(r.name)));

    let compInsertedOverture = 0;
    const filteredOvertureComps = overtureCompanies.filter((c) => !existingCompNames.has(normalizeText(c.name)));
    for (let i = 0; i < filteredOvertureComps.length; i += 500) {
      const slice = filteredOvertureComps.slice(i, i + 500);
      const ovIds = [], names = [], addrs = [], inds = [], indDetails = [], types = [], phones = [], emails = [], webs = [], confs = [], lons = [], lats = [];
      for (const c of slice) {
        ovIds.push(c.overture_id);
        names.push(c.name);
        addrs.push(c.address);
        inds.push(normalizeIndustry(c.industry_raw));
        indDetails.push(c.company_type);
        types.push(c.company_type);
        phones.push(c.phone);
        emails.push(c.email);
        webs.push(c.website);
        confs.push(c.confidence);
        lons.push(c.lon);
        lats.push(c.lat);
        existingCompNames.add(normalizeText(c.name));
      }
      const res = await client.query(
        `
        WITH input AS (
          SELECT
            unnest($1::text[]) AS overture_id,
            unnest($2::text[]) AS name,
            unnest($3::text[]) AS address,
            unnest($4::text[]) AS industry,
            unnest($5::text[]) AS industry_detail,
            unnest($6::text[]) AS company_type,
            unnest($7::text[]) AS phone,
            unnest($8::text[]) AS email,
            unnest($9::text[]) AS website,
            unnest($10::double precision[]) AS confidence,
            ST_SetSRID(ST_MakePoint(unnest($11::double precision[]), unnest($12::double precision[])), 4326) AS geom
        ),
        prov AS (SELECT geom FROM provinces LIMIT 1)
        INSERT INTO companies (overture_id, name, address, industry, industry_detail, company_type, phone, email, website, confidence, geocode_precision, source, geom)
        SELECT i.overture_id, i.name, i.address, i.industry, i.industry_detail, i.company_type, i.phone, i.email, i.website, i.confidence, 'overture_exact', 'overture', i.geom
        FROM input i, prov p
        WHERE ST_Intersects(p.geom, i.geom);
        `,
        [ovIds, names, addrs, inds, indDetails, types, phones, emails, webs, confs, lons, lats]
      );
      compInsertedOverture += res.rowCount || 0;
    }

    // 5. Insert verified dulichninhbinh.com.vn records geocoded via WeMap Geocoding v2 API!
    const dlPath = path.join(rawDir, 'ninhbinh_dulich_companies.json');
    let dlInserted = 0;
    let dlGeocoded = 0;
    if (fs.existsSync(dlPath)) {
      const dlRecords = JSON.parse(fs.readFileSync(dlPath, 'utf8'));
      console.log(`Geocoding ${dlRecords.length} verified dulichninhbinh.com.vn records via WeMap Geocoding v2...`);
      for (const rec of dlRecords) {
        const normN = normalizeText(rec.name);
        if (existingCompNames.has(normN)) continue;
        const geo = await geocodeWithWeMap(rec.address, rec.name);
        if (!geo) continue;
        dlGeocoded++;
        existingCompNames.add(normN);
        await client.query(
          `INSERT INTO companies (tax_code, name, address, industry, industry_detail, company_type, phone, email, website, confidence, geocode_precision, source, geom)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'wemap_geocode','dulichninhbinh_gov',ST_SetSRID(ST_MakePoint($11,$12),4326))`,
          [
            rec.tax_code || null,
            rec.name,
            rec.address,
            normalizeIndustry(`${rec.industry_raw || ''} ${rec.name}`),
            rec.industry_raw || rec.company_type || null,
            rec.company_type || null,
            rec.phone || null,
            rec.email || null,
            rec.website || null,
            0.95,
            geo.lon,
            geo.lat,
          ]
        );
        dlInserted++;
      }
      fs.writeFileSync(geocodeCachePath, JSON.stringify(geocodeCache, null, 2));
    }

    // Update ward_osm_id and ward_name on all newly inserted companies
    await client.query(`
      UPDATE companies c SET ward_osm_id = w.osm_id, ward_name = w.name
      FROM wards w
      WHERE c.ward_osm_id IS NULL AND ST_Intersects(c.geom, w.geom);
    `);
    await client.query(`DELETE FROM companies WHERE ward_osm_id IS NULL;`);

    // 6. Refresh aggregated ward stats
    await client.query(`
      UPDATE wards w SET
        poi_count = COALESCE((SELECT COUNT(*) FROM pois p WHERE p.ward_osm_id = w.osm_id), 0),
        overture_poi_count = COALESCE((SELECT COUNT(*) FROM pois p WHERE p.ward_osm_id = w.osm_id AND p.source = 'overture'), 0),
        company_count = COALESCE((SELECT COUNT(*) FROM companies c WHERE c.ward_osm_id = w.osm_id), 0);
    `);
    await client.query('ANALYZE pois, companies, wards;');

    const totals = await client.query(`
      SELECT
        (SELECT COUNT(*)::int FROM pois) AS pois_total,
        (SELECT COUNT(*)::int FROM pois WHERE source='osm') AS pois_osm,
        (SELECT COUNT(*)::int FROM pois WHERE source='overture') AS pois_overture,
        (SELECT COUNT(*)::int FROM pois WHERE phone IS NOT NULL AND phone <> '') AS pois_phone,
        (SELECT COUNT(*)::int FROM pois WHERE address IS NOT NULL AND address <> '') AS pois_addr,
        (SELECT COUNT(*)::int FROM companies) AS comp_total,
        (SELECT COUNT(*)::int FROM companies WHERE phone IS NOT NULL AND phone <> '') AS comp_phone,
        (SELECT COUNT(*)::int FROM companies WHERE website IS NOT NULL AND website <> '') AS comp_web
    `);
    console.log('ENRICHMENT SUMMARY:', {
      ...totals.rows[0],
      compInsertedOverture,
      dlInserted,
      dlGeocoded,
    });
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
