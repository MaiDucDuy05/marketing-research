import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';
const rawDir = path.resolve('..', 'data', 'raw');

const pool = new pg.Pool({ connectionString: DATABASE_URL });

async function main() {
  const client = await pool.connect();
  try {
    console.log('Ensuring RWI schema on PostGIS...');
    await client.query(`
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS rwi_mean DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS rwi_min DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS rwi_max DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS rwi_count INTEGER DEFAULT 0;

      CREATE TABLE IF NOT EXISTS rwi_grid (
        id SERIAL PRIMARY KEY,
        rwi DOUBLE PRECISION NOT NULL,
        error DOUBLE PRECISION,
        ward_osm_id BIGINT,
        geom GEOMETRY(Point, 4326) NOT NULL
      );
      TRUNCATE rwi_grid RESTART IDENTITY;
    `);

    const lines = fs
      .readFileSync(path.join(rawDir, 'vnm_relative_wealth_index.csv'), 'utf8')
      .trim()
      .split('\n')
      .slice(1);

    const lats = [], lons = [], rwis = [], errs = [];
    for (const line of lines) {
      const [lat, lon, rwi, err] = line.split(',').map(Number);
      if (lon < 105.53 || lon > 106.59 || lat < 19.86 || lat > 20.71) continue;
      if (!Number.isFinite(rwi)) continue;
      lats.push(lat);
      lons.push(lon);
      rwis.push(rwi);
      errs.push(Number.isFinite(err) ? err : null);
    }

    const ins = await client.query(
      `
      WITH input AS (
        SELECT
          unnest($1::double precision[]) AS rwi,
          unnest($2::double precision[]) AS error,
          ST_SetSRID(ST_MakePoint(unnest($3::double precision[]), unnest($4::double precision[])), 4326) AS geom
      ),
      prov AS (SELECT geom FROM provinces LIMIT 1)
      INSERT INTO rwi_grid (rwi, error, geom)
      SELECT i.rwi, i.error, i.geom
      FROM input i, prov p
      WHERE ST_Intersects(p.geom, i.geom);
      `,
      [rwis, errs, lons, lats]
    );
    console.log(`Inserted ${ins.rowCount} Meta RWI 2.4km grid points inside Ninh Bình.`);

    await client.query(`CREATE INDEX IF NOT EXISTS idx_rwi_grid_geom ON rwi_grid USING GIST (geom);`);
    await client.query(`
      UPDATE rwi_grid g SET ward_osm_id = w.osm_id
      FROM wards w WHERE ST_Intersects(g.geom, w.geom);
    `);

    // Aggregate per ward
    await client.query(`
      UPDATE wards w SET
        rwi_mean = ROUND(sub.avg_rwi::numeric, 3)::double precision,
        rwi_min = ROUND(sub.min_rwi::numeric, 3)::double precision,
        rwi_max = ROUND(sub.max_rwi::numeric, 3)::double precision,
        rwi_count = sub.cnt
      FROM (
        SELECT ward_osm_id, AVG(rwi) AS avg_rwi, MIN(rwi) AS min_rwi, MAX(rwi) AS max_rwi, COUNT(*)::int AS cnt
        FROM rwi_grid
        WHERE ward_osm_id IS NOT NULL
        GROUP BY ward_osm_id
      ) sub
      WHERE w.osm_id = sub.ward_osm_id;
    `);

    // Nearest-neighbor fallback for tiny wards with 0 grid centroids inside polygon
    await client.query(`
      UPDATE wards w SET
        rwi_mean = ROUND(nn.rwi::numeric, 3)::double precision,
        rwi_min = ROUND(nn.rwi::numeric, 3)::double precision,
        rwi_max = ROUND(nn.rwi::numeric, 3)::double precision,
        rwi_count = 0
      FROM (
        SELECT w2.osm_id,
          (SELECT g.rwi FROM rwi_grid g ORDER BY g.geom <-> ST_Centroid(w2.geom) LIMIT 1) AS rwi
        FROM wards w2
        WHERE w2.rwi_mean IS NULL
      ) nn
      WHERE w.osm_id = nn.osm_id;
    `);

    await client.query('ANALYZE rwi_grid, wards;');
    const summary = await client.query(`
      SELECT
        COUNT(*)::int AS wards_with_rwi,
        ROUND(MIN(rwi_mean)::numeric, 3) AS min_ward_rwi,
        ROUND(AVG(rwi_mean)::numeric, 3) AS avg_ward_rwi,
        ROUND(MAX(rwi_mean)::numeric, 3) AS max_ward_rwi
      FROM wards;
    `);
    console.log('RWI SUMMARY:', summary.rows[0]);
    const top5 = await client.query(`
      SELECT name, unit_type, population, rwi_mean, rwi_count
      FROM wards ORDER BY rwi_mean DESC LIMIT 8;
    `);
    console.log('Top 8 wealthiest wards (Meta RWI):', top5.rows);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
