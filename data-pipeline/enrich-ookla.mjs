import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';
const DUCKDB =
  'C:\\Users\\ADMIN\\.gemini\\antigravity\\brain\\f6c8a2bd-9d61-4d8f-9e40-caf4690eef61\\scratch\\duckdb\\duckdb.exe';
const ooklaDir = path.resolve('..', 'data', 'raw', 'ookla');

function readParquetRows(parquetPath) {
  const jsonPath = parquetPath.replace(/\.parquet$/, '.json');
  const pSql = parquetPath.replace(/\\/g, '/');
  const jSql = jsonPath.replace(/\\/g, '/');
  execFileSync(
    DUCKDB,
    ['-c', `COPY (SELECT * FROM read_parquet('${pSql}')) TO '${jSql}' (FORMAT JSON, ARRAY true);`],
    { stdio: 'pipe' }
  );
  return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
}

const pool = new pg.Pool({ connectionString: DATABASE_URL });

async function main() {
  const client = await pool.connect();
  try {
    console.log('Ensuring Ookla connectivity schema on PostGIS...');
    await client.query(`
      CREATE TABLE IF NOT EXISTS connectivity_tiles (
        id SERIAL PRIMARY KEY,
        service_type TEXT NOT NULL,
        quadkey TEXT NOT NULL,
        avg_d_kbps INTEGER NOT NULL,
        avg_u_kbps INTEGER NOT NULL,
        avg_lat_ms DOUBLE PRECISION,
        avg_lat_down_ms DOUBLE PRECISION,
        tests INTEGER NOT NULL,
        devices INTEGER NOT NULL,
        ward_osm_id BIGINT,
        period TEXT NOT NULL DEFAULT '2026-Q3',
        geom GEOMETRY(Polygon, 4326) NOT NULL,
        centroid GEOMETRY(Point, 4326) NOT NULL
      );
      TRUNCATE connectivity_tiles RESTART IDENTITY;

      ALTER TABLE wards ADD COLUMN IF NOT EXISTS mobile_dl_mbps DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS mobile_ul_mbps DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS mobile_lat_ms DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS mobile_tests INTEGER DEFAULT 0;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS fixed_dl_mbps DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS fixed_ul_mbps DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS fixed_lat_ms DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS fixed_tests INTEGER DEFAULT 0;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS digital_score DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS connectivity_source TEXT;
    `);

    const mobile = readParquetRows(path.join(ooklaDir, 'mobile_2026q3.parquet'));
    const fixed = readParquetRows(path.join(ooklaDir, 'fixed_2026q3.parquet'));
    const all = [...mobile, ...fixed];
    console.log(`Loaded ${mobile.length} mobile + ${fixed.length} fixed Ookla tiles in bbox.`);

    const BATCH = 500;
    let inserted = 0;
    for (let i = 0; i < all.length; i += BATCH) {
      const slice = all.slice(i, i + BATCH);
      const stype = slice.map((r) => r.service_type);
      const qk = slice.map((r) => String(r.quadkey));
      const dl = slice.map((r) => Number(r.avg_d_kbps || 0));
      const ul = slice.map((r) => Number(r.avg_u_kbps || 0));
      const lat = slice.map((r) => (r.avg_lat_ms == null ? null : Number(r.avg_lat_ms)));
      const latD = slice.map((r) => (r.avg_lat_down_ms == null ? null : Number(r.avg_lat_down_ms)));
      const tests = slice.map((r) => Number(r.tests || 0));
      const devs = slice.map((r) => Number(r.devices || 0));
      const wkt = slice.map((r) => r.tile);
      const tx = slice.map((r) => Number(r.tile_x));
      const ty = slice.map((r) => Number(r.tile_y));

      const res = await client.query(
        `
        WITH inp AS (
          SELECT
            unnest($1::text[]) AS service_type,
            unnest($2::text[]) AS quadkey,
            unnest($3::int[]) AS avg_d_kbps,
            unnest($4::int[]) AS avg_u_kbps,
            unnest($5::double precision[]) AS avg_lat_ms,
            unnest($6::double precision[]) AS avg_lat_down_ms,
            unnest($7::int[]) AS tests,
            unnest($8::int[]) AS devices,
            ST_GeomFromText(unnest($9::text[]), 4326) AS geom,
            ST_SetSRID(ST_MakePoint(unnest($10::double precision[]), unnest($11::double precision[])), 4326) AS centroid
        ),
        prov AS (SELECT geom FROM provinces LIMIT 1)
        INSERT INTO connectivity_tiles
          (service_type, quadkey, avg_d_kbps, avg_u_kbps, avg_lat_ms, avg_lat_down_ms, tests, devices, geom, centroid)
        SELECT inp.service_type, inp.quadkey, inp.avg_d_kbps, inp.avg_u_kbps, inp.avg_lat_ms, inp.avg_lat_down_ms,
               inp.tests, inp.devices, inp.geom, inp.centroid
        FROM inp, prov p
        WHERE ST_Intersects(p.geom, inp.centroid);
        `,
        [stype, qk, dl, ul, lat, latD, tests, devs, wkt, tx, ty]
      );
      inserted += res.rowCount;
    }

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_conn_geom ON connectivity_tiles USING GIST (geom);
      CREATE INDEX IF NOT EXISTS idx_conn_centroid ON connectivity_tiles USING GIST (centroid);
      CREATE INDEX IF NOT EXISTS idx_conn_type ON connectivity_tiles (service_type);

      UPDATE connectivity_tiles c SET ward_osm_id = w.osm_id
      FROM wards w WHERE ST_Intersects(c.centroid, w.geom);

      UPDATE wards SET
        mobile_dl_mbps = NULL, mobile_ul_mbps = NULL, mobile_lat_ms = NULL, mobile_tests = 0,
        fixed_dl_mbps = NULL, fixed_ul_mbps = NULL, fixed_lat_ms = NULL, fixed_tests = 0,
        digital_score = NULL, connectivity_source = 'Ookla Speedtest Open Data (2026-Q3)';

      UPDATE wards w SET
        mobile_dl_mbps = ROUND((sub.dl / 1000.0)::numeric, 1)::double precision,
        mobile_ul_mbps = ROUND((sub.ul / 1000.0)::numeric, 1)::double precision,
        mobile_lat_ms = ROUND(sub.lat::numeric, 1)::double precision,
        mobile_tests = sub.tests
      FROM (
        SELECT ward_osm_id,
          SUM(avg_d_kbps::double precision * GREATEST(tests, 1)) / SUM(GREATEST(tests, 1)) AS dl,
          SUM(avg_u_kbps::double precision * GREATEST(tests, 1)) / SUM(GREATEST(tests, 1)) AS ul,
          SUM(COALESCE(avg_lat_ms, 0) * GREATEST(tests, 1)) / NULLIF(SUM(CASE WHEN avg_lat_ms IS NOT NULL THEN GREATEST(tests, 1) ELSE 0 END), 0) AS lat,
          SUM(tests)::int AS tests
        FROM connectivity_tiles
        WHERE service_type = 'mobile' AND ward_osm_id IS NOT NULL
        GROUP BY ward_osm_id
      ) sub
      WHERE w.osm_id = sub.ward_osm_id;

      UPDATE wards w SET
        fixed_dl_mbps = ROUND((sub.dl / 1000.0)::numeric, 1)::double precision,
        fixed_ul_mbps = ROUND((sub.ul / 1000.0)::numeric, 1)::double precision,
        fixed_lat_ms = ROUND(sub.lat::numeric, 1)::double precision,
        fixed_tests = sub.tests
      FROM (
        SELECT ward_osm_id,
          SUM(avg_d_kbps::double precision * GREATEST(tests, 1)) / SUM(GREATEST(tests, 1)) AS dl,
          SUM(avg_u_kbps::double precision * GREATEST(tests, 1)) / SUM(GREATEST(tests, 1)) AS ul,
          SUM(COALESCE(avg_lat_ms, 0) * GREATEST(tests, 1)) / NULLIF(SUM(CASE WHEN avg_lat_ms IS NOT NULL THEN GREATEST(tests, 1) ELSE 0 END), 0) AS lat,
          SUM(tests)::int AS tests
        FROM connectivity_tiles
        WHERE service_type = 'fixed' AND ward_osm_id IS NOT NULL
        GROUP BY ward_osm_id
      ) sub
      WHERE w.osm_id = sub.ward_osm_id;

      -- Nearest-neighbor fallback for tiny wards with 0 tile centroids inside polygon
      UPDATE wards w SET
        mobile_dl_mbps = COALESCE(w.mobile_dl_mbps, ROUND((nn.avg_d_kbps / 1000.0)::numeric, 1)::double precision),
        mobile_ul_mbps = COALESCE(w.mobile_ul_mbps, ROUND((nn.avg_u_kbps / 1000.0)::numeric, 1)::double precision),
        mobile_lat_ms = COALESCE(w.mobile_lat_ms, ROUND(nn.avg_lat_ms::numeric, 1)::double precision)
      FROM (
        SELECT w2.osm_id,
          (SELECT c.avg_d_kbps FROM connectivity_tiles c WHERE c.service_type = 'mobile' ORDER BY c.centroid <-> ST_Centroid(w2.geom) LIMIT 1) AS avg_d_kbps,
          (SELECT c.avg_u_kbps FROM connectivity_tiles c WHERE c.service_type = 'mobile' ORDER BY c.centroid <-> ST_Centroid(w2.geom) LIMIT 1) AS avg_u_kbps,
          (SELECT c.avg_lat_ms FROM connectivity_tiles c WHERE c.service_type = 'mobile' ORDER BY c.centroid <-> ST_Centroid(w2.geom) LIMIT 1) AS avg_lat_ms
        FROM wards w2 WHERE w2.mobile_dl_mbps IS NULL
      ) nn
      WHERE w.osm_id = nn.osm_id;

      UPDATE wards w SET
        fixed_dl_mbps = COALESCE(w.fixed_dl_mbps, ROUND((nn.avg_d_kbps / 1000.0)::numeric, 1)::double precision),
        fixed_ul_mbps = COALESCE(w.fixed_ul_mbps, ROUND((nn.avg_u_kbps / 1000.0)::numeric, 1)::double precision),
        fixed_lat_ms = COALESCE(w.fixed_lat_ms, ROUND(nn.avg_lat_ms::numeric, 1)::double precision)
      FROM (
        SELECT w2.osm_id,
          (SELECT c.avg_d_kbps FROM connectivity_tiles c WHERE c.service_type = 'fixed' ORDER BY c.centroid <-> ST_Centroid(w2.geom) LIMIT 1) AS avg_d_kbps,
          (SELECT c.avg_u_kbps FROM connectivity_tiles c WHERE c.service_type = 'fixed' ORDER BY c.centroid <-> ST_Centroid(w2.geom) LIMIT 1) AS avg_u_kbps,
          (SELECT c.avg_lat_ms FROM connectivity_tiles c WHERE c.service_type = 'fixed' ORDER BY c.centroid <-> ST_Centroid(w2.geom) LIMIT 1) AS avg_lat_ms
        FROM wards w2 WHERE w2.fixed_dl_mbps IS NULL
      ) nn
      WHERE w.osm_id = nn.osm_id;

      -- Composite Digital Readiness Score (0-100): 40% mobile DL + 40% fixed DL + 20% test activity (log1p)
      WITH bounds AS (
        SELECT
          MIN(mobile_dl_mbps) AS m_min, MAX(mobile_dl_mbps) AS m_max,
          MIN(fixed_dl_mbps) AS f_min, MAX(fixed_dl_mbps) AS f_max,
          MAX(LN(1 + COALESCE(mobile_tests, 0) + COALESCE(fixed_tests, 0))) AS t_max
        FROM wards
      )
      UPDATE wards w SET
        digital_score = ROUND((
          40 * (w.mobile_dl_mbps - b.m_min) / NULLIF(b.m_max - b.m_min, 0) +
          40 * (w.fixed_dl_mbps - b.f_min) / NULLIF(b.f_max - b.f_min, 0) +
          20 * LN(1 + COALESCE(w.mobile_tests, 0) + COALESCE(w.fixed_tests, 0)) / NULLIF(b.t_max, 0)
        )::numeric, 1)::double precision
      FROM bounds b;
    `);

    const stats = await client.query(`
      SELECT
        (SELECT COUNT(*)::int FROM connectivity_tiles WHERE service_type = 'mobile') AS mobile_tiles,
        (SELECT COUNT(*)::int FROM connectivity_tiles WHERE service_type = 'fixed') AS fixed_tiles,
        COUNT(*) FILTER (WHERE mobile_dl_mbps IS NOT NULL)::int AS wards_mobile,
        COUNT(*) FILTER (WHERE fixed_dl_mbps IS NOT NULL)::int AS wards_fixed,
        ROUND(AVG(mobile_dl_mbps)::numeric, 1) AS avg_mobile_dl,
        ROUND(AVG(fixed_dl_mbps)::numeric, 1) AS avg_fixed_dl,
        ROUND(AVG(digital_score)::numeric, 1) AS avg_digital
      FROM wards;
    `);
    console.log(`Inserted ${inserted} tiles inside Ninh Bình.`);
    console.log('Summary:', stats.rows[0]);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
