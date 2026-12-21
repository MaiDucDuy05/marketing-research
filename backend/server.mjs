import path from 'node:path';
import express from 'express';
import cors from 'cors';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const PORT = Number(process.env.PORT || 4000);
const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 20 });
const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/health', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM provinces) AS provinces,
        (SELECT COUNT(*)::int FROM wards) AS wards,
        (SELECT COUNT(*)::int FROM roads) AS roads,
        (SELECT COUNT(*)::int FROM pois) AS pois,
        (SELECT COUNT(*)::int FROM companies) AS companies
    `);
    res.json({ ok: true, counts: rows[0] });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Layer 1: Province administrative boundary
app.get('/api/layers/province', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(jsonb_agg(
          jsonb_build_object(
            'type', 'Feature',
            'id', osm_id,
            'properties', jsonb_build_object('osm_id', osm_id, 'name', name, 'name_en', name_en),
            'geometry', ST_AsGeoJSON(geom)::jsonb
          )
        ), '[]'::jsonb)
      ) AS fc
      FROM provinces;
    `);
    res.json(rows[0].fc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Layer 2 & 5: Wards + Population distribution
app.get('/api/layers/wards', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(jsonb_agg(
          jsonb_build_object(
            'type', 'Feature',
            'id', osm_id,
            'properties', jsonb_build_object(
              'osm_id', osm_id,
              'name', name,
              'name_en', name_en,
              'unit_type', unit_type,
              'population', population,
              'area_km2', area_km2,
              'population_density', population_density,
              'pop_source', pop_source,
              'poi_count', poi_count,
              'company_count', company_count,
              'road_count', road_count,
              'poi_per_10k', CASE WHEN population > 0 THEN ROUND((poi_count::numeric / population) * 10000, 1) ELSE 0 END,
              'company_per_10k', CASE WHEN population > 0 THEN ROUND((company_count::numeric / population) * 10000, 1) ELSE 0 END
            ),
            'geometry', ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, 0.0002))::jsonb
          ) ORDER BY name
        ), '[]'::jsonb)
      ) AS fc
      FROM wards;
    `);
    res.json(rows[0].fc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Layer 6: Companies with coordinates & filters
app.get('/api/layers/companies', async (req, res) => {
  try {
    const { industry, ward_osm_id, q } = req.query;
    const where = [];
    const params = [];
    if (industry && industry !== 'all') {
      params.push(industry);
      where.push(`industry = $${params.length}`);
    }
    if (ward_osm_id && ward_osm_id !== 'all') {
      params.push(Number(ward_osm_id));
      where.push(`ward_osm_id = $${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      where.push(`(name ILIKE $${params.length} OR tax_code ILIKE $${params.length} OR address ILIKE $${params.length})`);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `
      SELECT jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(jsonb_agg(
          jsonb_build_object(
            'type', 'Feature',
            'id', id,
            'properties', jsonb_build_object(
              'id', id,
              'tax_code', tax_code,
              'name', name,
              'address', address,
              'industry', industry,
              'industry_detail', industry_detail,
              'company_type', company_type,
              'phone', phone,
              'email', email,
              'website', website,
              'ward_osm_id', ward_osm_id,
              'ward_name', ward_name,
              'geocode_precision', geocode_precision,
              'source', source
            ),
            'geometry', ST_AsGeoJSON(geom)::jsonb
          )
        ), '[]'::jsonb)
      ) AS fc
      FROM companies
      ${whereSql};
      `,
      params
    );
    res.json(rows[0].fc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Layer 3 Vector Tiles (MVT): Road & alley network
app.get('/api/tiles/roads/:z/:x/:y.pbf', async (req, res) => {
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const y = Number(req.params.y);
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 0 || z > 22) {
    return res.status(400).send('Invalid tile coordinates');
  }

  let allowedClasses = ['arterial_major', 'arterial'];
  if (z >= 10) allowedClasses.push('collector');
  if (z >= 12) allowedClasses.push('street');
  if (z >= 13) allowedClasses.push('alley', 'other');

  try {
    const { rows } = await pool.query(
      `
      WITH bounds AS (
        SELECT ST_TileEnvelope($1, $2, $3) AS geom
      ),
      mvtgeom AS (
        SELECT
          r.id,
          r.name,
          r.highway,
          r.road_class,
          r.oneway,
          ST_AsMVTGeom(
            ST_Transform(r.geom, 3857),
            bounds.geom,
            4096,
            64,
            true
          ) AS geom
        FROM roads r, bounds
        WHERE r.road_class = ANY($4::text[])
          AND ST_Transform(r.geom, 3857) && bounds.geom
      )
      SELECT ST_AsMVT(mvtgeom.*, 'roads', 4096, 'geom') AS mvt
      FROM mvtgeom
      WHERE geom IS NOT NULL;
      `,
      [z, x, y, allowedClasses]
    );

    const tile = rows[0]?.mvt;
    if (!tile || tile.length === 0) {
      return res.status(204).end();
    }
    res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(tile);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Layer 4 Vector Tiles (MVT): PoIs with optional category filter
app.get('/api/tiles/pois/:z/:x/:y.pbf', async (req, res) => {
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const y = Number(req.params.y);
  const category = req.query.category && req.query.category !== 'all' ? String(req.query.category) : null;

  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 0 || z > 22) {
    return res.status(400).send('Invalid tile coordinates');
  }

  try {
    const params = [z, x, y];
    let catFilter = '';
    if (category) {
      params.push(category);
      catFilter = `AND p.category = $4`;
    }
    const { rows } = await pool.query(
      `
      WITH bounds AS (
        SELECT ST_TileEnvelope($1, $2, $3) AS geom
      ),
      mvtgeom AS (
        SELECT
          p.id,
          p.osm_id,
          COALESCE(NULLIF(p.name, ''), p.subcategory) AS name,
          p.category,
          p.subcategory,
          p.address,
          p.phone,
          p.ward_osm_id,
          ST_AsMVTGeom(
            ST_Transform(p.geom, 3857),
            bounds.geom,
            4096,
            64,
            true
          ) AS geom
        FROM pois p, bounds
        WHERE ST_Transform(p.geom, 3857) && bounds.geom
          ${catFilter}
      )
      SELECT ST_AsMVT(mvtgeom.*, 'pois', 4096, 'geom') AS mvt
      FROM mvtgeom
      WHERE geom IS NOT NULL;
      `,
      params
    );

    const tile = rows[0]?.mvt;
    if (!tile || tile.length === 0) {
      return res.status(204).end();
    }
    res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.send(tile);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Market Research Summary Analytics
app.get('/api/analytics/summary', async (_req, res) => {
  try {
    const [totalsRes, poiCatsRes, compIndRes, topWardsRes, oppWardsRes] = await Promise.all([
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM wards) AS total_wards,
          (SELECT COALESCE(SUM(population), 0)::bigint FROM wards) AS total_population,
          (SELECT ROUND(COALESCE(SUM(area_km2), 0)::numeric, 2) FROM wards) AS total_area_km2,
          (SELECT COUNT(*)::int FROM roads) AS total_roads,
          (SELECT COUNT(*)::int FROM pois) AS total_pois,
          (SELECT COUNT(*)::int FROM companies) AS total_companies
      `),
      pool.query(`
        SELECT category, COUNT(*)::int AS count
        FROM pois
        GROUP BY category
        ORDER BY count DESC
      `),
      pool.query(`
        SELECT industry, COUNT(*)::int AS count
        FROM companies
        GROUP BY industry
        ORDER BY count DESC
      `),
      pool.query(`
        SELECT osm_id, name, unit_type, population, area_km2, population_density, poi_count, company_count
        FROM wards
        ORDER BY population DESC NULLS LAST
        LIMIT 10
      `),
      pool.query(`
        SELECT osm_id, name, unit_type, population, area_km2, poi_count, company_count,
          ROUND((poi_count::numeric / GREATEST(population, 1)) * 10000, 1) AS poi_per_10k
        FROM wards
        WHERE population >= 30000
        ORDER BY (poi_count::numeric / GREATEST(population, 1)) ASC
        LIMIT 10
      `),
    ]);

    res.json({
      totals: totalsRes.rows[0],
      poi_categories: poiCatsRes.rows,
      company_industries: compIndRes.rows,
      top_population_wards: topWardsRes.rows,
      underserved_opportunity_wards: oppWardsRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Ward-specific Market Research Breakdown
app.get('/api/analytics/wards/:osmId', async (req, res) => {
  const osmId = Number(req.params.osmId);
  if (!Number.isFinite(osmId)) return res.status(400).json({ error: 'Invalid ward osm_id' });

  try {
    const [wardRes, poiRes, compRes, sampleCompRes] = await Promise.all([
      pool.query(`SELECT osm_id, name, unit_type, population, area_km2, population_density, poi_count, company_count, road_count FROM wards WHERE osm_id = $1`, [osmId]),
      pool.query(`SELECT category, COUNT(*)::int AS count FROM pois WHERE ward_osm_id = $1 GROUP BY category ORDER BY count DESC`, [osmId]),
      pool.query(`SELECT industry, COUNT(*)::int AS count FROM companies WHERE ward_osm_id = $1 GROUP BY industry ORDER BY count DESC`, [osmId]),
      pool.query(`SELECT id, tax_code, name, address, industry, industry_detail, phone, website FROM companies WHERE ward_osm_id = $1 ORDER BY id LIMIT 15`, [osmId]),
    ]);

    if (wardRes.rows.length === 0) return res.status(404).json({ error: 'Ward not found' });

    res.json({
      ward: wardRes.rows[0],
      poi_breakdown: poiRes.rows,
      company_breakdown: compRes.rows,
      sample_companies: sampleCompRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Ninh Binh Market Research API listening on http://localhost:${PORT}`);
});
