import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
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
    console.log('Ensuring maxspeed column on roads...');
    await client.query(`ALTER TABLE roads ADD COLUMN IF NOT EXISTS maxspeed INTEGER;`);
    await client.query(`
      CREATE TEMP TABLE ov_roads (
        name TEXT,
        surface TEXT,
        maxspeed INTEGER,
        geom GEOMETRY(LineString, 4326)
      );
    `);

    const rl = readline.createInterface({
      input: fs.createReadStream(path.join(rawDir, 'ninhbinh_overture_roads_attr.ndjson')),
      crlfDelay: Infinity,
    });

    let names = [], surfaces = [], speeds = [], wkts = [];
    let staged = 0;
    const flush = async () => {
      if (wkts.length === 0) return;
      const res = await client.query(
        `
        WITH input AS (
          SELECT
            unnest($1::text[]) AS name,
            unnest($2::text[]) AS surface,
            unnest($3::int[]) AS maxspeed,
            ST_SetSRID(ST_GeomFromText(unnest($4::text[])), 4326) AS geom
        ),
        prov AS (SELECT geom FROM provinces LIMIT 1)
        INSERT INTO ov_roads (name, surface, maxspeed, geom)
        SELECT i.name, i.surface, i.maxspeed, i.geom
        FROM input i, prov p
        WHERE ST_Intersects(p.geom, i.geom);
        `,
        [names, surfaces, speeds, wkts]
      );
      staged += res.rowCount || 0;
      names = []; surfaces = []; speeds = []; wkts = [];
    };

    for await (const line of rl) {
      if (!line.trim()) continue;
      let r;
      try { r = JSON.parse(line); } catch { continue; }
      if (!r.wkt || !r.wkt.startsWith('LINESTRING')) continue;
      names.push(r.name || null);
      surfaces.push(r.surface || null);
      let sp = r.maxspeed ? Number(r.maxspeed) : null;
      if (sp && r.maxspeed_unit === 'mph') sp = Math.round(sp * 1.60934);
      speeds.push(Number.isFinite(sp) && sp > 0 && sp <= 150 ? Math.round(sp) : null);
      wkts.push(r.wkt);
      if (wkts.length >= 2000) await flush();
    }
    await flush();
    console.log(`Staged ${staged} Overture road segments inside Ninh Bình.`);

    await client.query(`CREATE INDEX ON ov_roads USING GIST (geom);`);
    await client.query(`ANALYZE ov_roads;`);

    console.log('Matching Overture attributes onto roads table (midpoint within ~12m)...');
    const upd = await client.query(`
      WITH matches AS (
        SELECT DISTINCT ON (r.id)
          r.id,
          o.name AS ov_name,
          o.surface AS ov_surface,
          o.maxspeed AS ov_maxspeed
        FROM roads r
        JOIN ov_roads o
          ON ST_DWithin(ST_LineInterpolatePoint(r.geom, 0.5), o.geom, 0.00012)
        ORDER BY r.id, ST_Distance(ST_LineInterpolatePoint(r.geom, 0.5), o.geom) ASC
      )
      UPDATE roads r SET
        name = CASE WHEN (r.name IS NULL OR r.name = '') AND m.ov_name IS NOT NULL THEN m.ov_name ELSE r.name END,
        surface = CASE WHEN (r.surface IS NULL OR r.surface = '') AND m.ov_surface IS NOT NULL THEN m.ov_surface ELSE r.surface END,
        maxspeed = COALESCE(r.maxspeed, m.ov_maxspeed)
      FROM matches m
      WHERE r.id = m.id
        AND (
          ((r.name IS NULL OR r.name = '') AND m.ov_name IS NOT NULL)
          OR ((r.surface IS NULL OR r.surface = '') AND m.ov_surface IS NOT NULL)
          OR (r.maxspeed IS NULL AND m.ov_maxspeed IS NOT NULL)
        );
    `);
    console.log(`Updated ${upd.rowCount} road segments with Overture attributes.`);

    await client.query('ANALYZE roads;');
    const stats = await client.query(`
      SELECT
        COUNT(*)::int AS roads_total,
        COUNT(*) FILTER (WHERE name IS NOT NULL AND name <> '')::int AS with_name,
        COUNT(*) FILTER (WHERE surface IS NOT NULL AND surface <> '')::int AS with_surface,
        COUNT(*) FILTER (WHERE maxspeed IS NOT NULL)::int AS with_maxspeed,
        COUNT(*) FILTER (WHERE lanes IS NOT NULL)::int AS with_lanes
      FROM roads;
    `);
    console.log('ROADS SUMMARY:', stats.rows[0]);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
