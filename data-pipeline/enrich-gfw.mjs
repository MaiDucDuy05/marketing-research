// Nhóm B — Global Fishing Watch (GFW) API v3 (4Wings)
// Tải dữ liệu AIS 2025 cho vùng biển Ninh Bình (Cửa Đáy – Ninh Cơ – Ba Lạt, 105.95–107.15°E, 19.41–20.40°N):
// 1. public-global-fishing-effort:latest (HIGH 0.01° ~1.1km, cả năm 2025 + theo tháng)
// 2. public-global-presence:latest (mọi loại tàu AIS: hàng hóa, tàu cá, chở dầu...)
// Bảo mật: đọc GFW_API_TOKEN từ .env (không hardcode / không log token).

import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';
const GFW_TOKEN = process.env.GFW_API_TOKEN;
if (!GFW_TOKEN) {
  console.error('Missing GFW_API_TOKEN in .env');
  process.exit(1);
}

const RAW_DIR = path.resolve('..', 'data', 'raw', 'gfw');
fs.mkdirSync(RAW_DIR, { recursive: true });

// Vùng biển vịnh Bắc Bộ quanh bờ biển Ninh Bình (mở rộng nhẹ để bao cả luồng hàng hải ngoài khơi)
const SEA_POLY = {
  type: 'Polygon',
  coordinates: [
    [
      [105.95, 19.41],
      [107.15, 19.41],
      [107.15, 20.40],
      [105.95, 20.40],
      [105.95, 19.41],
    ],
  ],
};

const DATE_RANGE = '2025-01-01,2025-12-31';

async function fetch4Wings({ dataset, temporal, spatial, groupBy, spatialAgg, cacheName }) {
  const fp = path.join(RAW_DIR, cacheName);
  const url =
    `https://gateway.api.globalfishingwatch.org/v3/4wings/report` +
    `?spatial-resolution=${spatial}` +
    `&temporal-resolution=${temporal}` +
    `&group-by=${groupBy}` +
    `&datasets[0]=${encodeURIComponent(dataset)}` +
    `&date-range=${DATE_RANGE}` +
    `&format=JSON` +
    `&spatial-aggregation=${spatialAgg ? 'true' : 'false'}`;

  console.log(`Fetching GFW ${cacheName}...`);
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${GFW_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ geojson: SEA_POLY }),
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) {
    const txt = await res.text();
    console.warn(`GFW ${cacheName} HTTP ${res.status}: ${txt.slice(0, 220)}`);
    return null;
  }
  const json = await res.json();
  fs.writeFileSync(fp, JSON.stringify(json));
  const entryObj = json.entries?.[0] || {};
  const dsKey = Object.keys(entryObj)[0];
  const rows = dsKey ? entryObj[dsKey] : [];
  console.log(`  -> ${dsKey}: ${rows.length} rows (${(fs.statSync(fp).size / 1e6).toFixed(2)} MB)`);
  return { dsKey, rows };
}

async function main() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // GFW free token allows 1 concurrent report at a time -> run sequentially
  const fishingGrid = await fetch4Wings({
    dataset: 'public-global-fishing-effort:latest',
    temporal: 'ENTIRE',
    spatial: 'HIGH',
    groupBy: 'FLAGANDGEARTYPE',
    spatialAgg: false,
    cacheName: 'fishing_effort_grid_2025.json',
  });
  await sleep(1500);
  const fishingMonthly = await fetch4Wings({
    dataset: 'public-global-fishing-effort:latest',
    temporal: 'MONTHLY',
    spatial: 'HIGH',
    groupBy: 'FLAGANDGEARTYPE',
    spatialAgg: true,
    cacheName: 'fishing_effort_monthly_2025.json',
  });
  await sleep(1500);
  const presenceGrid = await fetch4Wings({
    dataset: 'public-global-presence:latest',
    temporal: 'ENTIRE',
    spatial: 'HIGH',
    groupBy: 'VESSEL_ID',
    spatialAgg: true,
    cacheName: 'vessel_presence_summary_2025.json',
  });
  await sleep(1500);
  const presenceMonthly = await fetch4Wings({
    dataset: 'public-global-presence:latest',
    temporal: 'MONTHLY',
    spatial: 'LOW',
    groupBy: 'FLAG',
    spatialAgg: true,
    cacheName: 'vessel_presence_monthly_2025.json',
  });

  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS maritime_traffic_grid (
        id SERIAL PRIMARY KEY,
        metric_type TEXT NOT NULL,
        cell_lat DOUBLE PRECISION NOT NULL,
        cell_lng DOUBLE PRECISION NOT NULL,
        flag TEXT,
        geartype TEXT,
        hours DOUBLE PRECISION NOT NULL DEFAULT 0,
        vessel_ids INTEGER DEFAULT 0,
        in_province_sea BOOLEAN DEFAULT FALSE,
        period TEXT NOT NULL DEFAULT '2025',
        source TEXT NOT NULL DEFAULT 'Global Fishing Watch API v3 (AIS)',
        geom GEOMETRY(Polygon, 4326) NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_maritime_grid_geom ON maritime_traffic_grid USING GIST (geom);
      CREATE INDEX IF NOT EXISTS idx_maritime_grid_type ON maritime_traffic_grid (metric_type);
      CREATE INDEX IF NOT EXISTS idx_maritime_grid_insea ON maritime_traffic_grid (in_province_sea);

      CREATE TABLE IF NOT EXISTS maritime_monthly_stats (
        id SERIAL PRIMARY KEY,
        metric_type TEXT NOT NULL,
        year INTEGER NOT NULL,
        month INTEGER NOT NULL,
        flag TEXT,
        geartype TEXT,
        hours DOUBLE PRECISION NOT NULL DEFAULT 0,
        vessel_ids INTEGER DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'Global Fishing Watch API v3 (AIS)'
      );
      CREATE INDEX IF NOT EXISTS idx_maritime_monthly_type ON maritime_monthly_stats (metric_type, year, month);

      TRUNCATE maritime_traffic_grid RESTART IDENTITY;
      TRUNCATE maritime_monthly_stats RESTART IDENTITY;
    `);

    // 1. Insert gridded fishing effort (~0.01 deg = 1.1 km cells)
    const fRows = (fishingGrid?.rows || []).filter((r) => r.lat != null && r.lon != null && Number(r.hours) > 0);
    const BATCH = 500;
    let insGrid = 0;
    for (let i = 0; i < fRows.length; i += BATCH) {
      const slice = fRows.slice(i, i + BATCH);
      const lats = slice.map((r) => Number(r.lat));
      const lons = slice.map((r) => Number(r.lon));
      const flags = slice.map((r) => (r.flag ? String(r.flag).toUpperCase() : 'UNKNOWN'));
      const gears = slice.map((r) => (r.geartype ? String(r.geartype) : 'unknown'));
      const hours = slice.map((r) => Number(Number(r.hours).toFixed(2)));
      const vids = slice.map((r) => Number(r.vesselIDs || 0));

      const res = await client.query(
        `
        WITH inp AS (
          SELECT
            unnest($1::double precision[]) AS lat,
            unnest($2::double precision[]) AS lon,
            unnest($3::text[]) AS flag,
            unnest($4::text[]) AS geartype,
            unnest($5::double precision[]) AS hours,
            unnest($6::int[]) AS vessel_ids
        ),
        cells AS (
          SELECT *,
            ST_MakeEnvelope(lon - 0.005, lat - 0.005, lon + 0.005, lat + 0.005, 4326) AS geom
          FROM inp
        ),
        prov AS (SELECT geom FROM provinces LIMIT 1)
        INSERT INTO maritime_traffic_grid
          (metric_type, cell_lat, cell_lng, flag, geartype, hours, vessel_ids, in_province_sea, period, source, geom)
        SELECT
          'fishing_effort', c.lat, c.lon, c.flag, c.geartype, c.hours, c.vessel_ids,
          ST_Intersects(p.geom, ST_SetSRID(ST_MakePoint(c.lon, c.lat), 4326)),
          '2025', $7, c.geom
        FROM cells c, prov p
        `,
        [lats, lons, flags, gears, hours, vids, fishingGrid?.dsKey || 'public-global-fishing-effort:v5.0']
      );
      insGrid += res.rowCount;
    }

    // 2. Insert monthly fishing effort stats
    let insMonthly = 0;
    for (const r of fishingMonthly?.rows || []) {
      const mStr = String(r.date || '');
      const match = /^(\d{4})-(\d{2})/.exec(mStr);
      if (!match) continue;
      await client.query(
        `INSERT INTO maritime_monthly_stats (metric_type, year, month, flag, geartype, hours, vessel_ids, source)
         VALUES ('fishing_effort', $1, $2, $3, $4, $5, $6, $7)`,
        [
          Number(match[1]),
          Number(match[2]),
          r.flag ? String(r.flag).toUpperCase() : 'UNKNOWN',
          r.geartype ? String(r.geartype) : 'unknown',
          Number(Number(r.hours || 0).toFixed(2)),
          Number(r.vesselIDs || 0),
          fishingMonthly?.dsKey || 'public-global-fishing-effort:v5.0',
        ]
      );
      insMonthly++;
    }

    // 3. Insert monthly all-vessel presence stats (by flag)
    let insPresence = 0;
    for (const r of presenceMonthly?.rows || []) {
      const mStr = String(r.date || '');
      const match = /^(\d{4})-(\d{2})/.exec(mStr);
      if (!match) continue;
      await client.query(
        `INSERT INTO maritime_monthly_stats (metric_type, year, month, flag, geartype, hours, vessel_ids, source)
         VALUES ('vessel_presence', $1, $2, $3, 'all_vessels', $4, $5, $6)`,
        [
          Number(match[1]),
          Number(match[2]),
          r.flag ? String(r.flag).toUpperCase() : 'UNKNOWN',
          Number(Number(r.hours || 0).toFixed(2)),
          Number(r.vesselIDs || 0),
          presenceMonthly?.dsKey || 'public-global-presence:v5.0',
        ]
      );
      insPresence++;
    }

    await client.query(`
      COMMENT ON TABLE maritime_traffic_grid IS 'Lưới 0.01° (~1.1 km) giờ đánh bắt cá AIS năm 2025 từ Global Fishing Watch v3 (gắn cờ in_province_sea theo ranh biển Ninh Bình)';
      COMMENT ON TABLE maritime_monthly_stats IS 'Thống kê AIS theo tháng năm 2025 (fishing_effort & vessel_presence theo quốc tịch/ngư cụ từ GFW v3)';
    `);

    await client.query('COMMIT');

    const gridSum = await client.query(`
        SELECT COUNT(*)::int AS cells,
               COUNT(*) FILTER (WHERE in_province_sea)::int AS cells_in_nb_sea,
               ROUND(SUM(hours)::numeric, 1) AS total_hours,
               ROUND(COALESCE(SUM(hours) FILTER (WHERE in_province_sea), 0)::numeric, 1) AS hours_in_nb_sea
        FROM maritime_traffic_grid
      `);
    const gearSum = await client.query(`
        SELECT geartype, ROUND(SUM(hours)::numeric, 1) AS hours, SUM(vessel_ids)::int AS vessel_hits
        FROM maritime_traffic_grid GROUP BY 1 ORDER BY 2 DESC LIMIT 8
      `);
    const flagSum = await client.query(`
        SELECT flag, ROUND(SUM(hours)::numeric, 1) AS hours
        FROM maritime_traffic_grid GROUP BY 1 ORDER BY 2 DESC LIMIT 8
      `);
    const monthSum = await client.query(`
        SELECT metric_type, month, ROUND(SUM(hours)::numeric, 1) AS hours
        FROM maritime_monthly_stats GROUP BY 1,2 ORDER BY 1,2
      `);

    console.log(`Loaded ${insGrid} grid cells, ${insMonthly} fishing monthly rows, ${insPresence} presence monthly rows.`);
    console.log('Grid summary:', gridSum.rows[0]);
    console.log('Top geartypes:', gearSum.rows);
    console.log('Top flags:', flagSum.rows);
    console.log('Sample monthly (presence):', monthSum.rows.filter((r) => r.metric_type === 'vessel_presence').slice(0, 6));
    console.log('Unique vessels (presence summary rows):', presenceGrid?.rows?.length || 0);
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
