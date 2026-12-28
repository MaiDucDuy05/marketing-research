// Nhóm A — Dữ liệu Vùng biên & Kinh tế biển tỉnh Ninh Bình (sau sáp nhập 2025)
// 1. OSM Overpass API: aquaculture, salt_pond, harbour/port/pier, ferry_terminal, beach, dyke, mangrove, protected_area (VQG Xuân Thủy)
// 2. Open-Meteo Marine API (miễn phí, không cần key): sóng biển & nhiệt độ mặt biển (SST) 12 tháng năm 2025 tại 3 trạm bờ biển
// 3. Global Mangrove Watch (probe metadata Zenodo; lưu link tải bổ sung nếu tile GeoPackage quá lớn)
// Lưu chuẩn Spatial Star Schema: coastal_features, marine_stations, marine_monthly, ward_coastal_metrics (1-1 với wards)

import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';
const pool = new pg.Pool({ connectionString: DATABASE_URL });

const RAW_DIR = path.resolve('..', 'data', 'raw', 'coastal');
fs.mkdirSync(RAW_DIR, { recursive: true });

// Bbox vùng ven biển & sông Đáy – Ninh Cơ – Hồng của Ninh Bình mở rộng
const COASTAL_BBOX = '19.86,105.85,20.42,106.66';

const MARINE_HUBS = [
  { name: 'Cửa Đáy (Kim Đông)', lat: 19.95, lng: 106.15, hintWard: 'Xã Kim Đông' },
  { name: 'Thịnh Long (Hải Thịnh)', lat: 20.06, lng: 106.33, hintWard: 'Xã Hải Thịnh' },
  { name: 'Quất Lâm (Giao Thủy)', lat: 20.17, lng: 106.51, hintWard: 'Xã Giao Minh' },
];

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

function classifyOsm(tags = {}) {
  if (tags.landuse === 'aquaculture') return 'aquaculture';
  if (tags.landuse === 'salt_pond') return 'salt_pond';
  if (tags.boundary === 'protected_area' || tags.boundary === 'national_park' || tags.leisure === 'nature_reserve') return 'protected_area';
  if (tags.wetland === 'mangrove') return 'mangrove';
  if (tags.natural === 'beach') return 'beach';
  if (tags.man_made === 'dyke' || tags.waterway === 'dyke') return 'dyke';
  if (tags.amenity === 'ferry_terminal') return 'ferry';
  if (tags.landuse === 'harbour' || tags.harbour || tags.man_made === 'pier' || tags.industrial === 'port') return 'port_pier';
  if (tags.natural === 'wetland') return 'wetland';
  return null;
}

function osmElementToGeoJSON(el) {
  if (el.type === 'node' && el.lon != null && el.lat != null) {
    return { type: 'Point', coordinates: [el.lon, el.lat] };
  }
  if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 2) {
    const coords = el.geometry.map((p) => [p.lon, p.lat]);
    const isClosed =
      coords.length >= 4 &&
      coords[0][0] === coords[coords.length - 1][0] &&
      coords[0][1] === coords[coords.length - 1][1];
    const tags = el.tags || {};
    const wantPolygon =
      isClosed &&
      tags.man_made !== 'dyke' &&
      tags.waterway !== 'dyke' &&
      tags.man_made !== 'pier';
    if (wantPolygon) return { type: 'Polygon', coordinates: [coords] };
    return { type: 'LineString', coordinates: coords };
  }
  if (el.type === 'relation' && Array.isArray(el.members)) {
    const outers = [];
    for (const m of el.members) {
      if (m.role === 'outer' && Array.isArray(m.geometry) && m.geometry.length >= 2) {
        outers.push(m.geometry.map((p) => [p.lon, p.lat]));
      }
    }
    if (!outers.length) return null;
    // Stitch simple contiguous rings or emit closed outer rings
    const polys = [];
    for (const ring of outers) {
      if (ring.length >= 4) {
        const closed =
          ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
            ? ring
            : [...ring, ring[0]];
        polys.push([closed]);
      }
    }
    if (polys.length === 1) return { type: 'Polygon', coordinates: polys[0] };
    if (polys.length > 1) return { type: 'MultiPolygon', coordinates: polys };
    return { type: 'MultiLineString', coordinates: outers };
  }
  return null;
}

async function fetchOverpassCoastal() {
  const query = `
[out:json][timeout:60];
(
  way["landuse"="aquaculture"](${COASTAL_BBOX});
  relation["landuse"="aquaculture"](${COASTAL_BBOX});
  way["landuse"="salt_pond"](${COASTAL_BBOX});
  relation["landuse"="salt_pond"](${COASTAL_BBOX});
  node["landuse"="harbour"](${COASTAL_BBOX});
  way["landuse"="harbour"](${COASTAL_BBOX});
  node["harbour"](${COASTAL_BBOX});
  way["man_made"="pier"](${COASTAL_BBOX});
  node["man_made"="pier"](${COASTAL_BBOX});
  node["amenity"="ferry_terminal"](${COASTAL_BBOX});
  way["amenity"="ferry_terminal"](${COASTAL_BBOX});
  node["natural"="beach"](${COASTAL_BBOX});
  way["natural"="beach"](${COASTAL_BBOX});
  way["man_made"="dyke"](${COASTAL_BBOX});
  way["wetland"="mangrove"](${COASTAL_BBOX});
  relation["wetland"="mangrove"](${COASTAL_BBOX});
  way["natural"="wetland"](19.90,106.00,20.38,106.64);
  relation["natural"="wetland"](19.90,106.00,20.38,106.64);
  way["boundary"~"protected_area|national_park"](${COASTAL_BBOX});
  relation["boundary"~"protected_area|national_park"](${COASTAL_BBOX});
  way["leisure"="nature_reserve"](${COASTAL_BBOX});
  relation["leisure"="nature_reserve"](${COASTAL_BBOX});
);
out tags geom;
`.trim();

  const cacheFile = path.join(RAW_DIR, 'osm_coastal.json');
  for (const ep of OVERPASS_ENDPOINTS) {
    try {
      console.log(`Fetching Overpass coastal features from ${ep}...`);
      const res = await fetch(ep, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'NinhBinhMarketResearch/1.0 (https://github.com/MaiDucDuy05/marketing-research)',
          Accept: 'application/json',
        },
        body: 'data=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(75000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      fs.writeFileSync(cacheFile, JSON.stringify(json));
      console.log(`Overpass returned ${json.elements?.length || 0} raw elements.`);
      return json.elements || [];
    } catch (e) {
      console.warn(`Overpass ${ep} failed:`, e.message);
    }
  }
  if (fs.existsSync(cacheFile)) {
    console.log('Falling back to cached osm_coastal.json');
    return JSON.parse(fs.readFileSync(cacheFile, 'utf8')).elements || [];
  }
  return [];
}

async function fetchOpenMeteoMarine() {
  const results = [];
  for (const hub of MARINE_HUBS) {
    const url = `https://marine-api.open-meteo.com/v1/marine?latitude=${hub.lat}&longitude=${hub.lng}&start_date=2025-01-01&end_date=2025-12-31&daily=wave_height_max,wave_period_max,swell_wave_height_max&hourly=wave_height,wave_period,sea_surface_temperature&timezone=Asia%2FBangkok`;
    console.log(`Fetching Open-Meteo Marine 2025 for ${hub.name}...`);
    const res = await fetch(url, { signal: AbortSignal.timeout(40000) });
    if (!res.ok) {
      const txt = await res.text();
      console.warn(`Marine API ${hub.name} HTTP ${res.status}: ${txt.slice(0, 160)}`);
      continue;
    }
    const json = await res.json();
    fs.writeFileSync(path.join(RAW_DIR, `marine_${hub.lat}_${hub.lng}.json`), JSON.stringify(json));

    const d = json.daily || {};
    const h = json.hourly || {};
    const buckets = Array.from({ length: 12 }, () => ({
      wMax: -1, wSum: 0, wCnt: 0, pSum: 0, pCnt: 0, swMax: -1, highDays: 0, sstSum: 0, sstCnt: 0,
    }));

    for (let i = 0; i < (d.time || []).length; i++) {
      const m = Number(d.time[i].slice(5, 7)) - 1;
      const b = buckets[m];
      const wm = d.wave_height_max?.[i];
      const sm = d.swell_wave_height_max?.[i];
      if (wm != null) { if (wm > b.wMax) b.wMax = wm; if (wm >= 1.5) b.highDays++; }
      if (sm != null && sm > b.swMax) b.swMax = sm;
    }
    for (let i = 0; i < (h.time || []).length; i++) {
      const m = Number(h.time[i].slice(5, 7)) - 1;
      const wh = h.wave_height?.[i];
      const wp = h.wave_period?.[i];
      const sst = h.sea_surface_temperature?.[i];
      if (wh != null) { buckets[m].wSum += wh; buckets[m].wCnt++; }
      if (wp != null) { buckets[m].pSum += wp; buckets[m].pCnt++; }
      if (sst != null) { buckets[m].sstSum += sst; buckets[m].sstCnt++; }
    }

    results.push({ hub, buckets });
  }
  return results;
}

async function probeGmwZenodo() {
  try {
    const res = await fetch('https://zenodo.org/api/records/?q=Global+Mangrove+Watch&size=3', {
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const j = await res.json();
    const hits = (j.hits?.hits || []).map((h) => ({
      id: h.id,
      title: h.metadata?.title,
      doi: h.doi,
      files: (h.files || []).slice(0, 5).map((f) => ({ key: f.key, size_mb: +(f.size / 1e6).toFixed(1) })),
    }));
    fs.writeFileSync(path.join(RAW_DIR, 'gmw_zenodo_meta.json'), JSON.stringify(hits, null, 2));
    return hits;
  } catch (e) {
    console.warn('GMW Zenodo probe skipped:', e.message);
    return null;
  }
}

async function main() {
  const [elements, marineData, gmwHits] = await Promise.all([
    fetchOverpassCoastal(),
    fetchOpenMeteoMarine(),
    probeGmwZenodo(),
  ]);

  if (gmwHits) {
    console.log('GMW Zenodo records found:', JSON.stringify(gmwHits.map((h) => `${h.id}: ${h.title} (${h.files.length} files)`)));
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Create clean Star Schema coastal tables
    await client.query(`
      CREATE TABLE IF NOT EXISTS coastal_features (
        id SERIAL PRIMARY KEY,
        osm_type TEXT NOT NULL,
        osm_id BIGINT NOT NULL,
        feature_type TEXT NOT NULL,
        name TEXT,
        area_ha DOUBLE PRECISION DEFAULT 0,
        length_km DOUBLE PRECISION DEFAULT 0,
        ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
        source TEXT DEFAULT 'OpenStreetMap (Overpass API)',
        tags JSONB DEFAULT '{}'::jsonb,
        geom GEOMETRY(Geometry, 4326) NOT NULL,
        UNIQUE (osm_type, osm_id, feature_type)
      );
      CREATE INDEX IF NOT EXISTS idx_coastal_features_geom ON coastal_features USING GIST (geom);
      CREATE INDEX IF NOT EXISTS idx_coastal_features_type ON coastal_features (feature_type);
      CREATE INDEX IF NOT EXISTS idx_coastal_features_ward ON coastal_features (ward_osm_id);

      CREATE TABLE IF NOT EXISTS marine_stations (
        id SERIAL PRIMARY KEY,
        hub_name TEXT NOT NULL UNIQUE,
        lat DOUBLE PRECISION NOT NULL,
        lng DOUBLE PRECISION NOT NULL,
        ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
        geom GEOMETRY(Point, 4326) NOT NULL
      );

      CREATE TABLE IF NOT EXISTS marine_monthly (
        id SERIAL PRIMARY KEY,
        station_id INTEGER NOT NULL REFERENCES marine_stations(id) ON DELETE CASCADE,
        year INTEGER NOT NULL,
        month INTEGER NOT NULL,
        wave_height_avg_m DOUBLE PRECISION,
        wave_height_max_m DOUBLE PRECISION,
        swell_height_max_m DOUBLE PRECISION,
        wave_period_avg_s DOUBLE PRECISION,
        sst_avg_c DOUBLE PRECISION,
        high_wave_days INTEGER DEFAULT 0,
        source TEXT DEFAULT 'Open-Meteo Marine API (2025)',
        UNIQUE (station_id, year, month)
      );

      CREATE TABLE IF NOT EXISTS ward_coastal_metrics (
        ward_osm_id BIGINT PRIMARY KEY REFERENCES wards(osm_id) ON DELETE CASCADE,
        is_coastal BOOLEAN NOT NULL DEFAULT FALSE,
        dist_to_sea_km DOUBLE PRECISION,
        aquaculture_count INTEGER DEFAULT 0,
        aquaculture_ha DOUBLE PRECISION DEFAULT 0,
        salt_pond_count INTEGER DEFAULT 0,
        salt_pond_ha DOUBLE PRECISION DEFAULT 0,
        mangrove_count INTEGER DEFAULT 0,
        mangrove_ha DOUBLE PRECISION DEFAULT 0,
        port_pier_count INTEGER DEFAULT 0,
        ferry_count INTEGER DEFAULT 0,
        beach_count INTEGER DEFAULT 0,
        dyke_km DOUBLE PRECISION DEFAULT 0,
        protected_area_ha DOUBLE PRECISION DEFAULT 0
      );

      TRUNCATE coastal_features RESTART IDENTITY;
      TRUNCATE marine_monthly RESTART IDENTITY;
      DELETE FROM marine_stations;
    `);

    // 2. Insert OSM coastal features clipped/intersected with Ninh Bình province (incl. sea)
    let insertedFeatures = 0;
    for (const el of elements) {
      const ftype = classifyOsm(el.tags);
      if (!ftype) continue;
      const geo = osmElementToGeoJSON(el);
      if (!geo) continue;
      const name = el.tags?.name || el.tags?.['name:vi'] || el.tags?.['name:en'] || null;
      const res = await client.query(
        `
        WITH g AS (
          SELECT ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($5), 4326)) AS geom
        ),
        prov AS (SELECT geom FROM provinces LIMIT 1)
        INSERT INTO coastal_features (osm_type, osm_id, feature_type, name, area_ha, length_km, tags, geom)
        SELECT
          $1, $2, $3, $4,
          CASE WHEN ST_Dimension(g.geom) = 2 THEN ROUND((ST_Area(g.geom::geography)/10000.0)::numeric, 2)::double precision ELSE 0 END,
          CASE WHEN ST_Dimension(g.geom) = 1 THEN ROUND((ST_Length(g.geom::geography)/1000.0)::numeric, 2)::double precision ELSE 0 END,
          $6::jsonb,
          g.geom
        FROM g, prov p
        WHERE ST_Intersects(p.geom, g.geom) AND NOT ST_IsEmpty(g.geom)
        ON CONFLICT (osm_type, osm_id, feature_type) DO NOTHING
        `,
        [el.type, el.id, ftype, name, JSON.stringify(geo), JSON.stringify(el.tags || {})]
      );
      insertedFeatures += res.rowCount;
    }

    // Assign ward_osm_id (nearest or intersecting ward)
    await client.query(`
      SELECT
        COALESCE(
          (SELECT w.osm_id FROM wards w WHERE ST_Intersects(w.geom, ST_PointOnSurface(cf.geom)) LIMIT 1),
          NULL
        ) AS wid
      FROM coastal_features cf LIMIT 0;
    `);
    await client.query(`
      UPDATE coastal_features cf
      SET ward_osm_id = w.osm_id
      FROM wards w
      WHERE ST_Intersects(w.geom, ST_PointOnSurface(cf.geom));
    `);

    // 3. Insert Open-Meteo Marine stations & 2025 monthly stats
    for (const { hub, buckets } of marineData) {
      const wRes = await client.query(`SELECT osm_id FROM wards WHERE name = $1 LIMIT 1`, [hub.hintWard]);
      const wardId = wRes.rows[0]?.osm_id || null;
      const stRes = await client.query(
        `INSERT INTO marine_stations (hub_name, lat, lng, ward_osm_id, geom) VALUES ($1,$2,$3,$4, ST_SetSRID(ST_MakePoint($3,$2),4326)) RETURNING id`,
        [hub.name, hub.lat, hub.lng, wardId]
      );
      const stId = stRes.rows[0].id;
      for (let m = 0; m < 12; m++) {
        const b = buckets[m];
        await client.query(
          `INSERT INTO marine_monthly (station_id, year, month, wave_height_avg_m, wave_height_max_m, swell_height_max_m, wave_period_avg_s, sst_avg_c, high_wave_days)
           VALUES ($1, 2025, $2, $3, $4, $5, $6, $7, $8)`,
          [
            stId,
            m + 1,
            b.wCnt ? Number((b.wSum / b.wCnt).toFixed(2)) : null,
            b.wMax >= 0 ? Number(b.wMax.toFixed(2)) : null,
            b.swMax >= 0 ? Number(b.swMax.toFixed(2)) : null,
            b.pCnt ? Number((b.pSum / b.pCnt).toFixed(1)) : null,
            b.sstCnt ? Number((b.sstSum / b.sstCnt).toFixed(1)) : null,
            b.highDays,
          ]
        );
      }
    }

    // 4. Populate ward_coastal_metrics (129 rows, 1-1 with wards)
    await client.query(`
      WITH sea AS (
        SELECT ST_Difference(p.geom, ST_Union(w.geom)) AS sea_geom
        FROM provinces p, wards w
        GROUP BY p.geom
      ),
      agg AS (
        SELECT
          ward_osm_id,
          COUNT(*) FILTER (WHERE feature_type = 'aquaculture')::int AS aquaculture_count,
          ROUND(COALESCE(SUM(area_ha) FILTER (WHERE feature_type = 'aquaculture'), 0)::numeric, 2)::double precision AS aquaculture_ha,
          COUNT(*) FILTER (WHERE feature_type = 'salt_pond')::int AS salt_pond_count,
          ROUND(COALESCE(SUM(area_ha) FILTER (WHERE feature_type = 'salt_pond'), 0)::numeric, 2)::double precision AS salt_pond_ha,
          COUNT(*) FILTER (WHERE feature_type = 'mangrove')::int AS mangrove_count,
          ROUND(COALESCE(SUM(area_ha) FILTER (WHERE feature_type = 'mangrove'), 0)::numeric, 2)::double precision AS mangrove_ha,
          COUNT(*) FILTER (WHERE feature_type = 'port_pier')::int AS port_pier_count,
          COUNT(*) FILTER (WHERE feature_type = 'ferry')::int AS ferry_count,
          COUNT(*) FILTER (WHERE feature_type = 'beach')::int AS beach_count,
          ROUND(COALESCE(SUM(length_km) FILTER (WHERE feature_type = 'dyke'), 0)::numeric, 2)::double precision AS dyke_km,
          ROUND(COALESCE(SUM(area_ha) FILTER (WHERE feature_type = 'protected_area'), 0)::numeric, 2)::double precision AS protected_area_ha
        FROM coastal_features
        WHERE ward_osm_id IS NOT NULL
        GROUP BY ward_osm_id
      )
      INSERT INTO ward_coastal_metrics
        (ward_osm_id, is_coastal, dist_to_sea_km, aquaculture_count, aquaculture_ha,
         salt_pond_count, salt_pond_ha, mangrove_count, mangrove_ha,
         port_pier_count, ferry_count, beach_count, dyke_km, protected_area_ha)
      SELECT
        w.osm_id,
        (ST_Distance(w.geom::geography, s.sea_geom::geography) / 1000.0) <= 3.0 AS is_coastal,
        ROUND((ST_Distance(w.geom::geography, s.sea_geom::geography) / 1000.0)::numeric, 2)::double precision AS dist_to_sea_km,
        COALESCE(a.aquaculture_count, 0), COALESCE(a.aquaculture_ha, 0),
        COALESCE(a.salt_pond_count, 0), COALESCE(a.salt_pond_ha, 0),
        COALESCE(a.mangrove_count, 0), COALESCE(a.mangrove_ha, 0),
        COALESCE(a.port_pier_count, 0), COALESCE(a.ferry_count, 0),
        COALESCE(a.beach_count, 0), COALESCE(a.dyke_km, 0), COALESCE(a.protected_area_ha, 0)
      FROM wards w
      CROSS JOIN sea s
      LEFT JOIN agg a ON a.ward_osm_id = w.osm_id
      ON CONFLICT (ward_osm_id) DO UPDATE SET
        is_coastal = EXCLUDED.is_coastal,
        dist_to_sea_km = EXCLUDED.dist_to_sea_km,
        aquaculture_count = EXCLUDED.aquaculture_count,
        aquaculture_ha = EXCLUDED.aquaculture_ha,
        salt_pond_count = EXCLUDED.salt_pond_count,
        salt_pond_ha = EXCLUDED.salt_pond_ha,
        mangrove_count = EXCLUDED.mangrove_count,
        mangrove_ha = EXCLUDED.mangrove_ha,
        port_pier_count = EXCLUDED.port_pier_count,
        ferry_count = EXCLUDED.ferry_count,
        beach_count = EXCLUDED.beach_count,
        dyke_km = EXCLUDED.dyke_km,
        protected_area_ha = EXCLUDED.protected_area_ha;

      COMMENT ON TABLE coastal_features IS 'Lớp kinh tế biển & ven biển từ OSM Overpass (ao nuôi thủy sản, ruộng muối, cảng cá/cầu cảng, bãi tắm, đê biển, rừng ngập mặn, khu bảo tồn)';
      COMMENT ON TABLE marine_stations IS '3 cụm trạm theo dõi sóng biển & nhiệt độ mặt biển (SST) ven bờ Ninh Bình (Open-Meteo Marine 2025)';
      COMMENT ON TABLE marine_monthly IS 'Chuỗi số liệu sóng biển & SST 12 tháng năm 2025 (3NF, FK marine_stations)';
      COMMENT ON TABLE ward_coastal_metrics IS 'Chỉ số kinh tế biển 1-1 theo 129 xã/phường (Star Schema, khoảng cách ra biển, ha ao nuôi/muối/ngập mặn, km đê)';
    `);

    await client.query('COMMIT');

    const summary = await client.query(`
      SELECT feature_type, COUNT(*)::int AS cnt,
             ROUND(COALESCE(SUM(area_ha),0)::numeric,1) AS total_ha,
             ROUND(COALESCE(SUM(length_km),0)::numeric,1) AS total_km
      FROM coastal_features GROUP BY 1 ORDER BY 2 DESC;
    `);
    const marineSum = await client.query(`
      SELECT ms.hub_name, ROUND(AVG(mm.wave_height_avg_m)::numeric,2) AS avg_wave_m,
             ROUND(MAX(mm.wave_height_max_m)::numeric,2) AS max_wave_m,
             ROUND(AVG(mm.sst_avg_c)::numeric,1) AS avg_sst_c,
             SUM(mm.high_wave_days)::int AS high_wave_days
      FROM marine_monthly mm JOIN marine_stations ms ON ms.id = mm.station_id
      GROUP BY 1 ORDER BY 1;
    `);
    const cwCount = await client.query(`SELECT COUNT(*)::int AS coastal_wards FROM ward_coastal_metrics WHERE is_coastal`);

    console.log(`Inserted ${insertedFeatures} coastal_features.`);
    console.log('Coastal breakdown:', summary.rows);
    console.log('Marine 2025 summary:', marineSum.rows);
    console.log('Coastal wards (<=3km from sea):', cwCount.rows[0].coastal_wards);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
