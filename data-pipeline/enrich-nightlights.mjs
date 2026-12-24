import path from 'node:path';
import pg from 'pg';
import h5wasm from 'h5wasm/node';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';
const dir = path.resolve('..', 'data', 'raw', 'black_marble');
const BASE_PATH = 'HDFEOS/GRIDS/VIIRS_Grid_DNB_2d/Data Fields';
const MIN_LON = 105.53, MAX_LON = 106.59, MIN_LAT = 19.86, MAX_LAT = 20.71;
const HALF_DEG = 1 / 480; // half of 15 arc-second cell (1/240 deg)

function readBboxCells(filePath) {
  const f = new h5wasm.File(filePath, 'r');
  try {
    const latArr = f.get(`${BASE_PATH}/lat`).value;
    const lonArr = f.get(`${BASE_PATH}/lon`).value;
    const ds = f.get(`${BASE_PATH}/AllAngle_Composite_Snow_Free`);
    const fill = ds.attrs?._FillValue?.value?.[0] ?? -999.9;
    const rows = ds.shape[0];
    const cols = ds.shape[1];

    // Find row/col index ranges overlapping bbox (lat descending, lon ascending)
    let rStart = rows, rEnd = -1, cStart = cols, cEnd = -1;
    for (let r = 0; r < rows; r++) {
      const y = latArr[r];
      if (y >= MIN_LAT - 0.01 && y <= MAX_LAT + 0.01) {
        if (r < rStart) rStart = r;
        if (r > rEnd) rEnd = r;
      }
    }
    for (let c = 0; c < cols; c++) {
      const x = lonArr[c];
      if (x >= MIN_LON - 0.01 && x <= MAX_LON + 0.01) {
        if (c < cStart) cStart = c;
        if (c > cEnd) cEnd = c;
      }
    }

    const out = new Map();
    if (rEnd < rStart || cEnd < cStart) return out;

    const slice = ds.slice([
      [rStart, rEnd + 1],
      [cStart, cEnd + 1],
    ]);
    const w = cEnd - cStart + 1;
    for (let r = rStart; r <= rEnd; r++) {
      const lat = latArr[r];
      for (let c = cStart; c <= cEnd; c++) {
        const lon = lonArr[c];
        if (lon < MIN_LON || lon > MAX_LON || lat < MIN_LAT || lat > MAX_LAT) continue;
        const val = slice[(r - rStart) * w + (c - cStart)];
        const clean = !Number.isFinite(val) || val <= fill + 1 || val < 0 ? 0 : Number(val);
        const key = `${lat.toFixed(5)}_${lon.toFixed(5)}`;
        out.set(key, { lat, lon, rad: clean });
      }
    }
    return out;
  } finally {
    f.close();
  }
}

function loadYearGrid(year) {
  const merged = new Map();
  for (const tile of ['h28v06', 'h28v07']) {
    const fpath = path.join(dir, `VNP46A4_${year}_${tile}.h5`);
    const part = readBboxCells(fpath);
    for (const [k, v] of part) merged.set(k, v);
    console.log(`  ${year} ${tile}: ${part.size} pixels in bbox`);
  }
  return merged;
}

const pool = new pg.Pool({ connectionString: DATABASE_URL });

async function main() {
  await h5wasm.ready;
  const client = await pool.connect();
  try {
    console.log('Reading NASA Black Marble VNP46A4 HDF5 tiles...');
    const g2022 = loadYearGrid(2022);
    const g2025 = loadYearGrid(2025);

    const rows = [];
    for (const [key, v25] of g2025) {
      const r22 = g2022.get(key)?.rad ?? 0;
      const r25 = v25.rad;
      const growth = r22 >= 0.5 ? Number((((r25 - r22) / r22) * 100).toFixed(1)) : null;
      rows.push({ lat: v25.lat, lon: v25.lon, r22, r25, growth });
    }
    console.log(`Merged ${rows.length} 500m pixels covering Ninh Bình bbox.`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS nightlights_grid (
        id SERIAL PRIMARY KEY,
        rad_2022 DOUBLE PRECISION NOT NULL,
        rad_2025 DOUBLE PRECISION NOT NULL,
        rad_growth_pct DOUBLE PRECISION,
        ward_osm_id BIGINT,
        geom GEOMETRY(Polygon, 4326) NOT NULL,
        centroid GEOMETRY(Point, 4326) NOT NULL
      );
      TRUNCATE nightlights_grid RESTART IDENTITY;

      ALTER TABLE wards ADD COLUMN IF NOT EXISTS ntl_mean_2022 DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS ntl_mean_2025 DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS ntl_sum_2025 DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS ntl_max_2025 DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS ntl_growth_22_25_pct DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS ntl_source TEXT;
    `);

    const BATCH = 1500;
    let inserted = 0;
    for (let i = 0; i < rows.length; i += BATCH) {
      const slice = rows.slice(i, i + BATCH);
      const lons = slice.map((r) => r.lon);
      const lats = slice.map((r) => r.lat);
      const r22s = slice.map((r) => Number(r.r22.toFixed(3)));
      const r25s = slice.map((r) => Number(r.r25.toFixed(3)));
      const grs = slice.map((r) => r.growth);

      const res = await client.query(
        `
        WITH inp AS (
          SELECT
            unnest($1::double precision[]) AS r22,
            unnest($2::double precision[]) AS r25,
            unnest($3::double precision[]) AS gr,
            unnest($4::double precision[]) AS lon,
            unnest($5::double precision[]) AS lat
        ),
        cells AS (
          SELECT
            r22, r25, gr,
            ST_MakeEnvelope(lon - $6, lat - $6, lon + $6, lat + $6, 4326) AS geom,
            ST_SetSRID(ST_MakePoint(lon, lat), 4326) AS centroid
          FROM inp
        ),
        prov AS (SELECT geom FROM provinces LIMIT 1)
        INSERT INTO nightlights_grid (rad_2022, rad_2025, rad_growth_pct, geom, centroid)
        SELECT c.r22, c.r25, c.gr, c.geom, c.centroid
        FROM cells c, prov p
        WHERE ST_Intersects(p.geom, c.centroid);
        `,
        [r22s, r25s, grs, lons, lats, HALF_DEG]
      );
      inserted += res.rowCount;
    }

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_ntl_geom ON nightlights_grid USING GIST (geom);
      CREATE INDEX IF NOT EXISTS idx_ntl_geom_3857 ON nightlights_grid USING GIST (ST_Transform(geom, 3857));
      CREATE INDEX IF NOT EXISTS idx_ntl_centroid ON nightlights_grid USING GIST (centroid);

      UPDATE nightlights_grid g SET ward_osm_id = w.osm_id
      FROM wards w WHERE ST_Intersects(g.centroid, w.geom);

      UPDATE wards SET
        ntl_mean_2022 = NULL, ntl_mean_2025 = NULL, ntl_sum_2025 = NULL,
        ntl_max_2025 = NULL, ntl_growth_22_25_pct = NULL,
        ntl_source = 'NASA VIIRS Black Marble VNP46A4 v002 (2022, 2025)';

      UPDATE wards w SET
        ntl_mean_2022 = ROUND(sub.m22::numeric, 2)::double precision,
        ntl_mean_2025 = ROUND(sub.m25::numeric, 2)::double precision,
        ntl_sum_2025 = ROUND(sub.s25::numeric, 1)::double precision,
        ntl_max_2025 = ROUND(sub.mx25::numeric, 2)::double precision,
        ntl_growth_22_25_pct = CASE
          WHEN sub.m22 >= 0.5 THEN ROUND((((sub.m25 - sub.m22) / sub.m22) * 100)::numeric, 1)::double precision
          ELSE NULL
        END
      FROM (
        SELECT ward_osm_id,
          AVG(rad_2022) AS m22,
          AVG(rad_2025) AS m25,
          SUM(rad_2025) AS s25,
          MAX(rad_2025) AS mx25
        FROM nightlights_grid
        WHERE ward_osm_id IS NOT NULL
        GROUP BY ward_osm_id
      ) sub
      WHERE w.osm_id = sub.ward_osm_id;

      -- Nearest neighbor fallback if any tiny ward missed pixel centroids
      UPDATE wards w SET
        ntl_mean_2022 = ROUND(nn.r22::numeric, 2)::double precision,
        ntl_mean_2025 = ROUND(nn.r25::numeric, 2)::double precision,
        ntl_sum_2025 = ROUND(nn.r25::numeric, 1)::double precision,
        ntl_max_2025 = ROUND(nn.r25::numeric, 2)::double precision,
        ntl_growth_22_25_pct = CASE WHEN nn.r22 >= 0.5 THEN ROUND((((nn.r25 - nn.r22)/nn.r22)*100)::numeric, 1)::double precision ELSE NULL END
      FROM (
        SELECT w2.osm_id,
          (SELECT g.rad_2022 FROM nightlights_grid g ORDER BY g.centroid <-> ST_Centroid(w2.geom) LIMIT 1) AS r22,
          (SELECT g.rad_2025 FROM nightlights_grid g ORDER BY g.centroid <-> ST_Centroid(w2.geom) LIMIT 1) AS r25
        FROM wards w2 WHERE w2.ntl_mean_2025 IS NULL
      ) nn
      WHERE w.osm_id = nn.osm_id;
    `);

    const summary = await client.query(`
      SELECT
        (SELECT COUNT(*)::int FROM nightlights_grid) AS grid_cells,
        COUNT(*) FILTER (WHERE ntl_mean_2025 IS NOT NULL)::int AS wards_covered,
        ROUND(AVG(ntl_mean_2022)::numeric, 2) AS avg_2022,
        ROUND(AVG(ntl_mean_2025)::numeric, 2) AS avg_2025,
        ROUND(MAX(ntl_mean_2025)::numeric, 2) AS max_ward_mean_2025,
        ROUND(MAX(ntl_max_2025)::numeric, 2) AS peak_pixel_2025,
        ROUND(((SUM(ntl_sum_2025) - (SELECT SUM(rad_2022) FROM nightlights_grid)) / NULLIF((SELECT SUM(rad_2022) FROM nightlights_grid), 0) * 100)::numeric, 1) AS province_total_growth_pct
      FROM wards;
    `);
    console.log(`Inserted ${inserted} 500m cells inside Ninh Bình.`);
    console.log('Summary:', summary.rows[0]);

    const topBright = await client.query(`
      SELECT name, unit_type, ntl_mean_2022, ntl_mean_2025, ntl_max_2025, ntl_growth_22_25_pct
      FROM wards ORDER BY ntl_mean_2025 DESC LIMIT 8;
    `);
    console.log('Top 8 brightest wards (2025):', topBright.rows);

    const topGrowth = await client.query(`
      SELECT name, unit_type, ntl_mean_2022, ntl_mean_2025, ntl_growth_22_25_pct
      FROM wards WHERE ntl_mean_2022 >= 3 ORDER BY ntl_growth_22_25_pct DESC LIMIT 6;
    `);
    console.log('Top 6 fastest-brightening wards (2022->2025, base >= 3):', topGrowth.rows);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
