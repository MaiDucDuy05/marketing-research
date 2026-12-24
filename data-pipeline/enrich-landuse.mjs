import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';
const inputFile = path.resolve('..', 'data', 'raw', 'overture', 'land_use_nb.json');

const pool = new pg.Pool({ connectionString: DATABASE_URL });

async function main() {
  const client = await pool.connect();
  try {
    console.log('Ensuring land_use_zones schema...');
    await client.query(`
      CREATE TABLE IF NOT EXISTS land_use_zones (
        id SERIAL PRIMARY KEY,
        overture_id TEXT,
        subtype TEXT NOT NULL,
        class TEXT,
        name TEXT,
        area_ha DOUBLE PRECISION,
        ward_osm_id BIGINT,
        source TEXT DEFAULT 'Overture Maps 2026-12-16.0',
        geom GEOMETRY(MultiPolygon, 4326) NOT NULL
      );
      TRUNCATE land_use_zones RESTART IDENTITY;

      ALTER TABLE wards ADD COLUMN IF NOT EXISTS industrial_area_ha DOUBLE PRECISION DEFAULT 0;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS commercial_area_ha DOUBLE PRECISION DEFAULT 0;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS industrial_zone_count INTEGER DEFAULT 0;
    `);

    const rows = JSON.parse(fs.readFileSync(inputFile, 'utf8'));
    const polyRows = rows.filter((r) => {
      if (!r.geojson) return false;
      const g = typeof r.geojson === 'string' ? JSON.parse(r.geojson) : r.geojson;
      r.geojsonStr = typeof r.geojson === 'string' ? r.geojson : JSON.stringify(r.geojson);
      return g.type === 'Polygon' || g.type === 'MultiPolygon';
    });
    console.log(`Loaded ${polyRows.length}/${rows.length} Polygon/MultiPolygon land_use features.`);

    const BATCH = 250;
    let inserted = 0;
    for (let i = 0; i < polyRows.length; i += BATCH) {
      const slice = polyRows.slice(i, i + BATCH);
      const ids = slice.map((r) => r.id || null);
      const subtypes = slice.map((r) => r.subtype || 'other');
      const classes = slice.map((r) => r.class || r.osm_landuse || null);
      const names = slice.map((r) => r.name || null);
      const geoms = slice.map((r) => r.geojsonStr);

      const res = await client.query(
        `
        WITH inp AS (
          SELECT
            unnest($1::text[]) AS overture_id,
            unnest($2::text[]) AS subtype,
            unnest($3::text[]) AS class,
            unnest($4::text[]) AS name,
            ST_Multi(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(unnest($5::text[])), 4326))) AS geom
        ),
        prov AS (SELECT geom FROM provinces LIMIT 1)
        INSERT INTO land_use_zones (overture_id, subtype, class, name, area_ha, geom)
        SELECT
          inp.overture_id, inp.subtype, inp.class, inp.name,
          ROUND((ST_Area(inp.geom::geography) / 10000.0)::numeric, 2)::double precision,
          ST_CollectionExtract(inp.geom, 3)::geometry(MultiPolygon, 4326)
        FROM inp, prov p
        WHERE ST_Intersects(p.geom, inp.geom)
          AND ST_GeometryType(ST_CollectionExtract(inp.geom, 3)) IN ('ST_Polygon', 'ST_MultiPolygon')
          AND NOT ST_IsEmpty(ST_CollectionExtract(inp.geom, 3));
        `,
        [ids, subtypes, classes, names, geoms]
      );
      inserted += res.rowCount;
    }

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_landuse_geom ON land_use_zones USING GIST (geom);
      CREATE INDEX IF NOT EXISTS idx_landuse_geom_3857 ON land_use_zones USING GIST (ST_Transform(geom, 3857));
      CREATE INDEX IF NOT EXISTS idx_landuse_subtype ON land_use_zones (subtype);

      UPDATE land_use_zones lu SET ward_osm_id = w.osm_id
      FROM wards w WHERE ST_Intersects(ST_PointOnSurface(lu.geom), w.geom);

      UPDATE wards SET industrial_area_ha = 0, commercial_area_ha = 0, industrial_zone_count = 0;

      UPDATE wards w SET
        industrial_area_ha = ROUND(sub.ha::numeric, 1)::double precision,
        industrial_zone_count = sub.cnt
      FROM (
        SELECT ward_osm_id, SUM(area_ha) AS ha, COUNT(*)::int AS cnt
        FROM land_use_zones
        WHERE class IN ('industrial', 'works') AND ward_osm_id IS NOT NULL
        GROUP BY ward_osm_id
      ) sub
      WHERE w.osm_id = sub.ward_osm_id;

      UPDATE wards w SET
        commercial_area_ha = ROUND(sub.ha::numeric, 1)::double precision
      FROM (
        SELECT ward_osm_id, SUM(area_ha) AS ha
        FROM land_use_zones
        WHERE class IN ('commercial', 'retail') AND ward_osm_id IS NOT NULL
        GROUP BY ward_osm_id
      ) sub
      WHERE w.osm_id = sub.ward_osm_id;
    `);

    const stats = await client.query(`
      SELECT subtype, class, COUNT(*)::int AS cnt, ROUND(SUM(area_ha)::numeric, 1) AS total_ha
      FROM land_use_zones GROUP BY subtype, class ORDER BY total_ha DESC LIMIT 20;
    `);
    console.log(`Inserted ${inserted} land_use_zones inside Ninh Bình.`);
    console.log(stats.rows);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
