import path from 'node:path';
import express from 'express';
import cors from 'cors';
import pg from 'pg';
import dotenv from 'dotenv';
import { getLlmStatus, handleChat } from './chat/llm.mjs';
import { initAuth, registerAuthRoutes, requireInternalAuth, requireInternalAdmin, getInternalUserFromReq } from './auth.mjs';
import { registerInternalRoutes } from './internalRecords.mjs';
import { registerResearchRoutes } from './researchWorkflow.mjs';
import { registerMarketingToolsRoutes } from './marketingTools.mjs';

dotenv.config({ path: path.resolve('..', '.env') });

const PORT = Number(process.env.PORT || 4000);
const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';

const PGSSL = ['true', '1', 'require'].includes(String(process.env.PGSSL || '').toLowerCase());
const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  max: Number(process.env.PG_POOL_MAX || 20),
  ...(PGSSL ? { ssl: { rejectUnauthorized: false } } : {}),
});
const app = express();

const corsOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
app.use(cors({ origin: corsOrigins.length ? corsOrigins : true, credentials: true }));
app.use(express.json({ limit: '15mb' }));

registerAuthRoutes(app, pool);
registerInternalRoutes(app, pool, requireInternalAuth, requireInternalAdmin);
registerResearchRoutes(app, pool, getInternalUserFromReq);
registerMarketingToolsRoutes(app, pool);

app.get('/api/health', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM provinces) AS provinces,
        (SELECT COUNT(*)::int FROM wards) AS wards,
        (SELECT COUNT(*)::int FROM roads) AS roads,
        (SELECT COUNT(*)::int FROM pois) AS pois,
        (SELECT COUNT(*)::int FROM pois WHERE source = 'overture') AS pois_overture,
        (SELECT COUNT(*)::int FROM companies) AS companies,
        (SELECT COUNT(*)::int FROM buildings) AS buildings,
        (SELECT COUNT(*)::int FROM buildings WHERE height_src = 'google_2.5d') AS buildings_google_25d,
        (SELECT COUNT(*)::int FROM rwi_grid) AS rwi_grid,
        (SELECT COUNT(*)::int FROM connectivity_tiles) AS connectivity_tiles,
        (SELECT COUNT(*)::int FROM land_use_zones) AS land_use_zones,
        (SELECT COUNT(*)::int FROM climate_monthly) AS climate_rows,
        (SELECT COUNT(*)::int FROM nightlights_grid) AS nightlights_grid,
        (SELECT COUNT(*)::int FROM cell_towers) AS cell_towers,
        (SELECT COUNT(*)::int FROM coastal_features) AS coastal_features,
        (SELECT COUNT(*)::int FROM maritime_traffic_grid) AS maritime_traffic_grid,
        (SELECT COUNT(*)::int FROM ocean_grid) AS ocean_grid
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
              'overture_poi_count', overture_poi_count,
              'company_count', company_count,
              'road_count', road_count,
              'rwi_mean', rwi_mean,
              'rwi_min', rwi_min,
              'rwi_max', rwi_max,
              'rwi_count', rwi_count,
              'pop_children_0_5', pop_children_0_5,
              'pop_youth_15_24', pop_youth_15_24,
              'pop_elderly_60p', pop_elderly_60p,
              'pop_men', pop_men,
              'pop_women', pop_women,
              'pop_women_15_49', pop_women_15_49
            ) || jsonb_build_object(
              'mobile_dl_mbps', mobile_dl_mbps,
              'mobile_ul_mbps', mobile_ul_mbps,
              'mobile_lat_ms', mobile_lat_ms,
              'mobile_tests', mobile_tests,
              'fixed_dl_mbps', fixed_dl_mbps,
              'fixed_ul_mbps', fixed_ul_mbps,
              'fixed_lat_ms', fixed_lat_ms,
              'fixed_tests', fixed_tests,
              'digital_score', digital_score,
              'wp_pop_2020', wp_pop_2020,
              'wp_pop_2025', wp_pop_2025,
              'wp_pop_2030', wp_pop_2030,
              'pop_growth_20_25_pct', pop_growth_20_25_pct,
              'pop_growth_25_30_pct', pop_growth_25_30_pct,
              'industrial_area_ha', industrial_area_ha,
              'commercial_area_ha', commercial_area_ha,
              'industrial_zone_count', industrial_zone_count,
              'lc_built_pct', lc_built_pct,
              'lc_crop_pct', lc_crop_pct,
              'lc_tree_pct', lc_tree_pct,
              'lc_water_pct', lc_water_pct,
              'ntl_mean_2022', ntl_mean_2022,
              'ntl_mean_2025', ntl_mean_2025,
              'ntl_sum_2025', ntl_sum_2025,
              'ntl_max_2025', ntl_max_2025,
              'ntl_growth_22_25_pct', ntl_growth_22_25_pct,
              'cell_tower_count', cell_tower_count,
              'cell_lte_count', cell_lte_count,
              'cell_samples', cell_samples,
              'poi_per_10k', CASE WHEN population > 0 THEN ROUND((poi_count::numeric / population) * 10000, 1) ELSE 0 END,
              'company_per_10k', CASE WHEN population > 0 THEN ROUND((company_count::numeric / population) * 10000, 1) ELSE 0 END
            ),
            'geometry', ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, 0.0002))::jsonb
          ) ORDER BY name
        ), '[]'::jsonb)
      ) AS fc
      FROM v_wards_full;
    `);
    res.json(rows[0].fc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Meta Relative Wealth Index (2.4km grid points inside Ninh Bình)
app.get('/api/layers/rwi', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(jsonb_agg(
          jsonb_build_object(
            'type', 'Feature',
            'id', id,
            'properties', jsonb_build_object('rwi', rwi, 'error', error, 'ward_osm_id', ward_osm_id),
            'geometry', ST_AsGeoJSON(geom)::jsonb
          )
        ), '[]'::jsonb)
      ) AS fc
      FROM rwi_grid;
    `);
    res.json(rows[0].fc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Overture Maps Land Use zones (industrial parks, commercial, education, medical, parks)
app.get('/api/layers/landuse', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(jsonb_agg(
          jsonb_build_object(
            'type', 'Feature',
            'id', id,
            'properties', jsonb_build_object(
              'id', id,
              'subtype', subtype,
              'class', class,
              'name', name,
              'area_ha', area_ha,
              'ward_osm_id', ward_osm_id
            ),
            'geometry', ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, 0.0001))::jsonb
          )
        ), '[]'::jsonb)
      ) AS fc
      FROM land_use_zones
      WHERE class IN ('industrial', 'works', 'brownfield', 'commercial', 'retail', 'university', 'college', 'hospital', 'resort', 'water_park', 'construction');
    `);
    res.json(rows[0].fc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Ookla Speedtest Open Data (2026-Q3) connectivity tiles
app.get('/api/layers/connectivity', async (req, res) => {
  try {
    const serviceType = req.query.type === 'fixed' ? 'fixed' : 'mobile';
    const { rows } = await pool.query(
      `
      SELECT jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(jsonb_agg(
          jsonb_build_object(
            'type', 'Feature',
            'id', id,
            'properties', jsonb_build_object(
              'service_type', service_type,
              'dl_mbps', ROUND((avg_d_kbps / 1000.0)::numeric, 1)::double precision,
              'ul_mbps', ROUND((avg_u_kbps / 1000.0)::numeric, 1)::double precision,
              'lat_ms', avg_lat_ms,
              'tests', tests,
              'devices', devices,
              'ward_osm_id', ward_osm_id
            ),
            'geometry', ST_AsGeoJSON(geom)::jsonb
          )
        ), '[]'::jsonb)
      ) AS fc
      FROM connectivity_tiles
      WHERE service_type = $1;
      `,
      [serviceType]
    );
    res.json(rows[0].fc);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// OpenCelliD (MCC 452 Vietnam) Cell Towers GeoJSON
app.get('/api/layers/cell-towers', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(jsonb_agg(
          jsonb_build_object(
            'type', 'Feature',
            'id', id,
            'properties', jsonb_build_object(
              'radio', radio,
              'carrier', carrier,
              'mnc', mnc,
              'range_m', range_m,
              'samples', samples,
              'ward_osm_id', ward_osm_id
            ),
            'geometry', ST_AsGeoJSON(geom)::jsonb
          )
        ), '[]'::jsonb)
      ) AS fc
      FROM cell_towers;
    `);
    res.json(rows[0].fc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Nhóm A — Coastal & Marine Economy GeoJSON layer
app.get('/api/layers/coastal', async (req, res) => {
  try {
    const ftype = req.query.type && req.query.type !== 'all' ? String(req.query.type) : null;
    const params = [];
    let where = '';
    if (ftype) {
      params.push(ftype);
      where = `WHERE feature_type = $1`;
    }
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
              'feature_type', feature_type,
              'name', name,
              'area_ha', area_ha,
              'length_km', length_km,
              'ward_osm_id', ward_osm_id,
              'source', source
            ),
            'geometry', ST_AsGeoJSON(geom)::jsonb
          )
        ), '[]'::jsonb)
      ) AS fc
      FROM coastal_features
      ${where};
      `,
      params
    );
    res.json(rows[0].fc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Nhóm B — Global Fishing Watch (GFW v3 AIS) Fishing Effort Heatmap GeoJSON
app.get('/api/layers/maritime-traffic', async (req, res) => {
  try {
    const inSeaOnly = req.query.inSeaOnly === 'true';
    const minHours = Number.isFinite(Number(req.query.minHours)) ? Number(req.query.minHours) : 1;
    const where = ['hours >= $1'];
    if (inSeaOnly) where.push('in_province_sea = TRUE');
    const { rows } = await pool.query(
      `
      WITH agg AS (
        SELECT
          cell_lat, cell_lng,
          BOOL_OR(in_province_sea) AS in_province_sea,
          ROUND(SUM(hours)::numeric, 1)::double precision AS total_hours,
          SUM(vessel_ids)::int AS vessel_hits,
          (ARRAY_AGG(geartype ORDER BY hours DESC))[1] AS top_geartype,
          (ARRAY_AGG(flag ORDER BY hours DESC))[1] AS top_flag,
          ST_MakeEnvelope(cell_lng - 0.005, cell_lat - 0.005, cell_lng + 0.005, cell_lat + 0.005, 4326) AS geom
        FROM maritime_traffic_grid
        WHERE ${where.join(' AND ')}
        GROUP BY cell_lat, cell_lng
      )
      SELECT jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(jsonb_agg(
          jsonb_build_object(
            'type', 'Feature',
            'properties', jsonb_build_object(
              'hours', total_hours,
              'vessel_hits', vessel_hits,
              'top_geartype', top_geartype,
              'top_flag', top_flag,
              'in_province_sea', in_province_sea
            ),
            'geometry', ST_AsGeoJSON(geom)::jsonb
          )
        ), '[]'::jsonb)
      ) AS fc
      FROM agg;
      `,
      [minHours]
    );
    res.json(rows[0].fc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Nhóm B — Copernicus Marine Service (0.083° Ocean Physics + 0.25° Chlorophyll-a) GeoJSON
app.get('/api/layers/ocean', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(jsonb_agg(
          jsonb_build_object(
            'type', 'Feature',
            'id', id,
            'properties', jsonb_build_object(
              'sst_c', sst_c,
              'salinity_psu', salinity_psu,
              'current_speed_ms', current_speed_ms,
              'current_u_ms', current_u_ms,
              'current_v_ms', current_v_ms,
              'ssh_m', ssh_m,
              'chlorophyll_mg_m3', chlorophyll_mg_m3,
              'in_province_sea', in_province_sea
            ),
            'geometry', ST_AsGeoJSON(geom)::jsonb
          )
        ), '[]'::jsonb)
      ) AS fc
      FROM ocean_grid;
    `);
    res.json(rows[0].fc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Nhóm A & B — Coastal & Marine Economy Analytics (land vs sea split, 17 coastal wards, wave/SST 2025, GFW AIS, Copernicus Ocean, marine companies)
app.get('/api/analytics/coastal', async (_req, res) => {
  try {
    const [areaRes, featuresRes, wardsRes, marineRes, companiesRes, gfwTotRes, gfwGearRes, gfwFlagRes, gfwMonthlyRes, oceanMonthlyRes, oceanGridRes] = await Promise.all([
      pool.query(`
        SELECT
          ROUND((ST_Area((SELECT geom FROM provinces LIMIT 1)::geography) / 1e6)::numeric, 1)::double precision AS province_total_km2,
          ROUND(COALESCE(SUM(area_km2), 0)::numeric, 1)::double precision AS land_wards_km2
        FROM wards
      `),
      pool.query(`
        SELECT feature_type, COUNT(*)::int AS count,
               ROUND(COALESCE(SUM(area_ha), 0)::numeric, 1)::double precision AS total_ha,
               ROUND(COALESCE(SUM(length_km), 0)::numeric, 1)::double precision AS total_km
        FROM coastal_features
        GROUP BY feature_type
        ORDER BY count DESC
      `),
      pool.query(`
        SELECT w.osm_id, w.name, w.population, w.area_km2, w.rwi_mean, w.digital_score,
               w.lc_water_pct, w.lc_wetland_pct, w.lc_built_pct, w.ntl_mean_2025, w.industrial_area_ha,
               c.dist_to_sea_km, c.aquaculture_ha, c.salt_pond_ha, c.mangrove_ha,
               c.port_pier_count, c.ferry_count, c.beach_count, c.dyke_km, c.protected_area_ha
        FROM ward_coastal_metrics c
        JOIN v_wards_full w ON w.osm_id = c.ward_osm_id
        WHERE c.is_coastal
        ORDER BY c.dist_to_sea_km ASC, w.population DESC
      `),
      pool.query(`
        SELECT ms.hub_name, ms.lat, ms.lng, mm.year, mm.month,
               mm.wave_height_avg_m, mm.wave_height_max_m, mm.swell_height_max_m,
               mm.wave_period_avg_s, mm.sst_avg_c, mm.high_wave_days
        FROM marine_monthly mm
        JOIN marine_stations ms ON ms.id = mm.station_id
        ORDER BY ms.hub_name, mm.month
      `),
      pool.query(`
        SELECT id, name, industry, ward_name, phone, website
        FROM companies
        WHERE industry IN ('Thực phẩm / Nông sản', 'Logistics / Vận tải', 'Cơ khí / Ô tô / Chế tạo', 'Du lịch / Thương mại / Dịch vụ')
          AND name ~* 'thủy sản|hải sản|cảng|biển|muối|đóng tàu|tàu biển'
          AND name !~* 'quảng cáo|biển số'
        ORDER BY industry, name
        LIMIT 30
      `),
      pool.query(`
        SELECT COUNT(*)::int AS cells_total,
               COUNT(*) FILTER (WHERE in_province_sea)::int AS cells_in_nb_sea,
               ROUND(COALESCE(SUM(hours), 0)::numeric, 1)::double precision AS hours_total,
               ROUND(COALESCE(SUM(hours) FILTER (WHERE in_province_sea), 0)::numeric, 1)::double precision AS hours_in_nb_sea
        FROM maritime_traffic_grid
      `),
      pool.query(`
        SELECT geartype, ROUND(SUM(hours)::numeric, 1)::double precision AS hours, SUM(vessel_ids)::int AS vessel_hits
        FROM maritime_traffic_grid GROUP BY 1 ORDER BY 2 DESC LIMIT 8
      `),
      pool.query(`
        SELECT flag, ROUND(SUM(hours)::numeric, 1)::double precision AS hours
        FROM maritime_traffic_grid GROUP BY 1 ORDER BY 2 DESC LIMIT 8
      `),
      pool.query(`
        SELECT metric_type, month, ROUND(SUM(hours)::numeric, 1)::double precision AS hours
        FROM maritime_monthly_stats GROUP BY 1, 2 ORDER BY 1, 2
      `),
      pool.query(`
        SELECT year, month, sst_c, salinity_psu, current_u_ms, current_v_ms, current_speed_ms, ssh_m, chlorophyll_mg_m3
        FROM ocean_monthly ORDER BY month
      `),
      pool.query(`
        SELECT COUNT(*)::int AS cells_total,
               COUNT(*) FILTER (WHERE in_province_sea)::int AS cells_in_nb_sea,
               ROUND(AVG(sst_c)::numeric, 2)::double precision AS avg_sst_c,
               ROUND(AVG(salinity_psu)::numeric, 2)::double precision AS avg_salinity_psu,
               ROUND(MIN(salinity_psu)::numeric, 2)::double precision AS min_salinity_psu,
               ROUND(AVG(current_speed_ms)::numeric, 3)::double precision AS avg_current_ms,
               ROUND(AVG(chlorophyll_mg_m3)::numeric, 3)::double precision AS avg_chl,
               ROUND(MAX(chlorophyll_mg_m3)::numeric, 3)::double precision AS max_chl
        FROM ocean_grid
      `),
    ]);

    const a = areaRes.rows[0];
    res.json({
      area_split: {
        province_total_km2: a.province_total_km2,
        land_wards_km2: a.land_wards_km2,
        sea_estimated_km2: Number(Math.max(0, a.province_total_km2 - a.land_wards_km2).toFixed(1)),
      },
      features_summary: featuresRes.rows,
      coastal_wards: wardsRes.rows,
      marine_monthly: marineRes.rows,
      marine_companies: companiesRes.rows,
      gfw_summary: {
        ...gfwTotRes.rows[0],
        by_geartype: gfwGearRes.rows,
        by_flag: gfwFlagRes.rows,
        monthly_fishing: gfwMonthlyRes.rows.filter((r) => r.metric_type === 'fishing_effort'),
        monthly_presence: gfwMonthlyRes.rows.filter((r) => r.metric_type === 'vessel_presence'),
      },
      ocean_summary: {
        ...oceanGridRes.rows[0],
        monthly: oceanMonthlyRes.rows,
      },
    });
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
              'confidence', confidence,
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
          r.surface,
          r.maxspeed,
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
          p.brand,
          p.address,
          p.phone,
          p.email,
          p.website,
          p.source,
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

// 3D Buildings Vector Tiles (MVT) from Microsoft Global ML Building Footprints
app.get('/api/tiles/buildings/:z/:x/:y.pbf', async (req, res) => {
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const y = Number(req.params.y);
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 0 || z > 22) {
    return res.status(400).send('Invalid tile coordinates');
  }
  if (z < 12) {
    return res.status(204).end();
  }

  let minArea = 12;
  if (z === 12) minArea = 250;
  else if (z === 13) minArea = 75;

  try {
    const { rows } = await pool.query(
      `
      WITH bounds AS (
        SELECT ST_TileEnvelope($1, $2, $3) AS geom
      ),
      mvtgeom AS (
        SELECT
          b.id,
          b.height,
          b.height_src,
          b.area_m2,
          b.source,
          ST_AsMVTGeom(
            ST_Transform(b.geom, 3857),
            bounds.geom,
            4096,
            64,
            true
          ) AS geom
        FROM buildings b, bounds
        WHERE b.area_m2 >= $4
          AND ST_Transform(b.geom, 3857) && bounds.geom
      )
      SELECT ST_AsMVT(mvtgeom.*, 'buildings', 4096, 'geom') AS mvt
      FROM mvtgeom
      WHERE geom IS NOT NULL;
      `,
      [z, x, y, minArea]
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

// NASA VIIRS Black Marble (VNP46A4 v002) Nighttime Lights Vector Tiles (MVT)
app.get('/api/tiles/nightlights/:z/:x/:y.pbf', async (req, res) => {
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const y = Number(req.params.y);
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 0 || z > 22) {
    return res.status(400).send('Invalid tile coordinates');
  }
  if (z < 7) {
    return res.status(204).end();
  }
  try {
    const { rows } = await pool.query(
      `
      WITH bounds AS (
        SELECT ST_TileEnvelope($1, $2, $3) AS geom
      ),
      mvtgeom AS (
        SELECT
          n.id,
          n.rad_2022,
          n.rad_2025,
          n.rad_growth_pct,
          ST_AsMVTGeom(
            ST_Transform(n.geom, 3857),
            bounds.geom,
            4096,
            16,
            true
          ) AS geom
        FROM nightlights_grid n, bounds
        WHERE ST_Transform(n.geom, 3857) && bounds.geom
          AND (n.rad_2025 >= 0.4 OR n.rad_2022 >= 0.4)
      )
      SELECT ST_AsMVT(mvtgeom.*, 'nightlights', 4096, 'geom') AS mvt
      FROM mvtgeom
      WHERE geom IS NOT NULL;
      `,
      [z, x, y]
    );
    const tile = rows[0]?.mvt;
    if (!tile || tile.length === 0) return res.status(204).end();
    res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(tile);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Market Research Summary Analytics
app.get('/api/analytics/summary', async (_req, res) => {
  try {
    const [totalsRes, poiCatsRes, compIndRes, topWardsRes, oppWardsRes, topWealthRes, demoRes] = await Promise.all([
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM wards) AS total_wards,
          (SELECT COALESCE(SUM(population), 0)::bigint FROM wards) AS total_population,
          (SELECT ROUND(COALESCE(SUM(area_km2), 0)::numeric, 2) FROM wards) AS total_area_km2,
          (SELECT COUNT(*)::int FROM roads) AS total_roads,
          (SELECT COUNT(*)::int FROM pois) AS total_pois,
          (SELECT COUNT(*)::int FROM pois WHERE source = 'overture') AS total_pois_overture,
          (SELECT COUNT(*)::int FROM companies) AS total_companies,
          (SELECT COUNT(*)::int FROM buildings) AS total_buildings,
          (SELECT COUNT(*)::int FROM buildings WHERE height_src = 'google_2.5d') AS total_buildings_google_25d,
          (SELECT COUNT(*)::int FROM rwi_grid) AS total_rwi_points,
          (SELECT ROUND(AVG(rwi_mean)::numeric, 3) FROM v_wards_full) AS avg_rwi,
          (SELECT COUNT(*)::int FROM connectivity_tiles) AS total_connectivity_tiles,
          (SELECT ROUND(AVG(digital_score)::numeric, 1) FROM v_wards_full) AS avg_digital_score,
          (SELECT COUNT(*)::int FROM land_use_zones WHERE class IN ('industrial', 'works')) AS total_industrial_zones,
          (SELECT ROUND(COALESCE(SUM(area_ha), 0)::numeric, 0) FROM land_use_zones WHERE class IN ('industrial', 'works')) AS total_industrial_ha,
          (SELECT COUNT(*)::int FROM nightlights_grid) AS total_ntl_cells,
          (SELECT ROUND(AVG(ntl_mean_2025)::numeric, 2) FROM v_wards_full) AS avg_ntl_2025,
          (SELECT ROUND(((SUM(rad_2025) - SUM(rad_2022)) / NULLIF(SUM(rad_2022), 0) * 100)::numeric, 1) FROM nightlights_grid) AS ntl_growth_pct,
          (SELECT COUNT(*)::int FROM cell_towers) AS total_cell_towers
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
        SELECT osm_id, name, unit_type, population, area_km2, population_density, poi_count, company_count, rwi_mean
        FROM v_wards_full
        ORDER BY population DESC NULLS LAST
        LIMIT 10
      `),
      pool.query(`
        SELECT osm_id, name, unit_type, population, area_km2, poi_count, company_count, rwi_mean,
          ROUND((poi_count::numeric / GREATEST(population, 1)) * 10000, 1) AS poi_per_10k
        FROM v_wards_full
        WHERE population >= 30000
        ORDER BY (poi_count::numeric / GREATEST(population, 1)) ASC
        LIMIT 10
      `),
      pool.query(`
        SELECT osm_id, name, unit_type, population, area_km2, poi_count, company_count, rwi_mean, rwi_count
        FROM v_wards_full
        ORDER BY rwi_mean DESC NULLS LAST
        LIMIT 10
      `),
      pool.query(`
        SELECT
          COALESCE(SUM(pop_men), 0)::bigint AS men,
          COALESCE(SUM(pop_women), 0)::bigint AS women,
          COALESCE(SUM(pop_children_0_5), 0)::bigint AS children_0_5,
          COALESCE(SUM(pop_youth_15_24), 0)::bigint AS youth_15_24,
          COALESCE(SUM(pop_elderly_60p), 0)::bigint AS elderly_60p,
          COALESCE(SUM(pop_women_15_49), 0)::bigint AS women_15_49
        FROM v_wards_full
      `),
    ]);

    res.json({
      totals: totalsRes.rows[0],
      demographics: demoRes.rows[0],
      poi_categories: poiCatsRes.rows,
      company_industries: compIndRes.rows,
      top_population_wards: topWardsRes.rows,
      top_wealth_wards: topWealthRes.rows,
      underserved_opportunity_wards: oppWardsRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Rich Analytics endpoint powering Market Research BI Charts & White Space Matrix
app.get('/api/analytics/charts', async (_req, res) => {
  try {
    const [
      wardsRes,
      rwiHistRes,
      roadClassRes,
      roadQualRes,
      urbanRuralRes,
      poiCatRes,
      poiSrcRes,
      poiWardCatRes,
      compIndRes,
      compSrcRes,
      topCompWardsRes,
      demoRes,
      bldgStatsRes,
      connSummaryRes,
      landUseRes,
      climateRes,
      growthTotalsRes,
      worldCoverRes,
      ntlSummaryRes,
      cellCarrierRes,
      cellRadioRes,
    ] = await Promise.all([
      pool.query(`
        SELECT
          osm_id, name, unit_type, population, area_km2, population_density,
          poi_count, overture_poi_count, company_count, road_count,
          rwi_mean, rwi_min, rwi_max, rwi_count,
          pop_men, pop_women, pop_children_0_5, pop_youth_15_24, pop_elderly_60p, pop_women_15_49,
          mobile_dl_mbps, mobile_ul_mbps, mobile_lat_ms, mobile_tests,
          fixed_dl_mbps, fixed_ul_mbps, fixed_lat_ms, fixed_tests, digital_score,
          wp_pop_2020, wp_pop_2025, wp_pop_2030, pop_growth_20_25_pct, pop_growth_25_30_pct,
          industrial_area_ha, commercial_area_ha, industrial_zone_count,
          lc_built_pct, lc_crop_pct, lc_tree_pct, lc_water_pct, lc_grass_pct, lc_wetland_pct,
          ntl_mean_2022, ntl_mean_2025, ntl_sum_2025, ntl_max_2025, ntl_growth_22_25_pct,
          cell_tower_count, cell_lte_count, cell_samples,
          CASE WHEN population > 0 THEN ROUND((poi_count::numeric / population) * 10000, 1)::double precision ELSE 0 END AS poi_per_10k,
          CASE WHEN population > 0 THEN ROUND((company_count::numeric / population) * 10000, 1)::double precision ELSE 0 END AS company_per_10k,
          CASE WHEN area_km2 > 0 THEN ROUND((road_count::numeric / area_km2::numeric), 1)::double precision ELSE 0 END AS road_per_km2
        FROM v_wards_full
        ORDER BY population DESC NULLS LAST
      `),
      pool.query(`
        WITH bins AS (
          SELECT
            FLOOR(rwi / 0.2) * 0.2 AS bin_start,
            COUNT(*)::int AS count
          FROM rwi_grid
          GROUP BY 1
          ORDER BY 1
        )
        SELECT
          ROUND(bin_start::numeric, 1)::double precision AS bin_start,
          ROUND((bin_start + 0.2)::numeric, 1)::double precision AS bin_end,
          count
        FROM bins
      `),
      pool.query(`
        SELECT road_class, COUNT(*)::int AS count
        FROM roads
        GROUP BY road_class
        ORDER BY count DESC
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE name IS NOT NULL AND name <> '')::int AS with_name,
          COUNT(*) FILTER (WHERE surface IS NOT NULL AND surface <> '')::int AS with_surface,
          COUNT(*) FILTER (WHERE maxspeed IS NOT NULL)::int AS with_maxspeed,
          COUNT(*) FILTER (WHERE lanes IS NOT NULL)::int AS with_lanes
        FROM roads
      `),
      pool.query(`
        SELECT
          unit_type,
          COUNT(*)::int AS ward_count,
          COALESCE(SUM(population), 0)::bigint AS population,
          ROUND(COALESCE(SUM(area_km2), 0)::numeric, 1)::double precision AS area_km2,
          COALESCE(SUM(poi_count), 0)::int AS poi_count,
          COALESCE(SUM(company_count), 0)::int AS company_count,
          COALESCE(SUM(road_count), 0)::int AS road_count,
          ROUND(AVG(rwi_mean)::numeric, 3)::double precision AS avg_rwi
        FROM v_wards_full
        GROUP BY unit_type
        ORDER BY population DESC
      `),
      pool.query(`
        SELECT category, COUNT(*)::int AS count
        FROM pois
        GROUP BY category
        ORDER BY count DESC
      `),
      pool.query(`
        SELECT source, COUNT(*)::int AS count
        FROM pois
        GROUP BY source
        ORDER BY count DESC
      `),
      pool.query(`
        SELECT ward_osm_id, category, COUNT(*)::int AS count
        FROM pois
        WHERE ward_osm_id IS NOT NULL
        GROUP BY ward_osm_id, category
      `),
      pool.query(`
        SELECT industry, COUNT(*)::int AS count
        FROM companies
        GROUP BY industry
        ORDER BY count DESC
      `),
      pool.query(`
        SELECT source, COUNT(*)::int AS count
        FROM companies
        GROUP BY source
        ORDER BY count DESC
      `),
      pool.query(`
        SELECT osm_id, name, unit_type, population, company_count, poi_count, rwi_mean
        FROM v_wards_full
        ORDER BY company_count DESC, poi_count DESC
        LIMIT 10
      `),
      pool.query(`
        SELECT
          COALESCE(SUM(population), 0)::bigint AS total,
          COALESCE(SUM(pop_men), 0)::bigint AS men,
          COALESCE(SUM(pop_women), 0)::bigint AS women,
          COALESCE(SUM(pop_children_0_5), 0)::bigint AS children_0_5,
          COALESCE(SUM(pop_youth_15_24), 0)::bigint AS youth_15_24,
          COALESCE(SUM(pop_elderly_60p), 0)::bigint AS elderly_60p,
          COALESCE(SUM(pop_women_15_49), 0)::bigint AS women_15_49
        FROM v_wards_full
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE height_src = 'google_2.5d')::int AS google_25d,
          ROUND(AVG(height)::numeric, 2)::double precision AS avg_height
        FROM buildings
      `),
      pool.query(`
        SELECT
          service_type,
          COUNT(*)::int AS tiles,
          SUM(tests)::int AS total_tests,
          SUM(devices)::int AS total_devices,
          ROUND((SUM(avg_d_kbps::double precision * GREATEST(tests, 1)) / SUM(GREATEST(tests, 1)) / 1000.0)::numeric, 1)::double precision AS weighted_dl_mbps,
          ROUND((SUM(avg_u_kbps::double precision * GREATEST(tests, 1)) / SUM(GREATEST(tests, 1)) / 1000.0)::numeric, 1)::double precision AS weighted_ul_mbps,
          ROUND((AVG(avg_lat_ms))::numeric, 1)::double precision AS avg_lat_ms
        FROM connectivity_tiles
        GROUP BY service_type
        ORDER BY service_type
      `),
      pool.query(`
        SELECT
          COALESCE(class, subtype) AS zone_class,
          subtype,
          COUNT(*)::int AS count,
          ROUND(COALESCE(SUM(area_ha), 0)::numeric, 1)::double precision AS total_ha
        FROM land_use_zones
        GROUP BY COALESCE(class, subtype), subtype
        ORDER BY total_ha DESC
      `),
      pool.query(`
        SELECT hub_name, year, month, temp_avg_c, temp_max_c, precip_mm, rainy_days, wind_max_kmh
        FROM v_climate_monthly
        ORDER BY hub_name, month
      `),
      pool.query(`
        SELECT
          COALESCE(SUM(wp_pop_2020), 0)::bigint AS pop_2020,
          COALESCE(SUM(wp_pop_2025), 0)::bigint AS pop_2025,
          COALESCE(SUM(wp_pop_2030), 0)::bigint AS pop_2030
        FROM v_wards_full
      `),
      pool.query(`
        SELECT
          ROUND(AVG(lc_built_pct)::numeric, 1)::double precision AS built_pct,
          ROUND(AVG(lc_crop_pct)::numeric, 1)::double precision AS crop_pct,
          ROUND(AVG(lc_tree_pct)::numeric, 1)::double precision AS tree_pct,
          ROUND(AVG(lc_water_pct)::numeric, 1)::double precision AS water_pct,
          ROUND(AVG(lc_grass_pct)::numeric, 1)::double precision AS grass_pct,
          ROUND(AVG(lc_wetland_pct)::numeric, 1)::double precision AS wetland_pct
        FROM v_wards_full
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS grid_cells,
          ROUND(AVG(rad_2022)::numeric, 2)::double precision AS avg_2022,
          ROUND(AVG(rad_2025)::numeric, 2)::double precision AS avg_2025,
          ROUND(SUM(rad_2022)::numeric, 1)::double precision AS sum_2022,
          ROUND(SUM(rad_2025)::numeric, 1)::double precision AS sum_2025,
          ROUND(MAX(rad_2025)::numeric, 2)::double precision AS peak_2025,
          ROUND(((SUM(rad_2025) - SUM(rad_2022)) / NULLIF(SUM(rad_2022), 0) * 100)::numeric, 1)::double precision AS growth_pct
        FROM nightlights_grid
      `),
      pool.query(`
        SELECT carrier, COUNT(*)::int AS towers,
          COUNT(*) FILTER (WHERE radio IN ('LTE', 'NR'))::int AS lte_5g,
          COALESCE(SUM(samples), 0)::int AS samples
        FROM cell_towers
        GROUP BY carrier
        ORDER BY towers DESC
      `),
      pool.query(`
        SELECT radio, COUNT(*)::int AS towers
        FROM cell_towers
        GROUP BY radio
        ORDER BY towers DESC
      `),
    ]);

    res.json({
      wards: wardsRes.rows,
      rwi_histogram: rwiHistRes.rows,
      road_classes: roadClassRes.rows,
      road_quality: roadQualRes.rows[0],
      urban_rural: urbanRuralRes.rows,
      poi_categories: poiCatRes.rows,
      poi_sources: poiSrcRes.rows,
      poi_by_ward_category: poiWardCatRes.rows,
      company_industries: compIndRes.rows,
      company_sources: compSrcRes.rows,
      top_company_wards: topCompWardsRes.rows,
      demographics: demoRes.rows[0],
      buildings: bldgStatsRes.rows[0],
      connectivity_summary: connSummaryRes.rows,
      land_use_summary: landUseRes.rows,
      climate_monthly: climateRes.rows,
      worldpop_growth_totals: growthTotalsRes.rows[0],
      worldcover_avg: worldCoverRes.rows[0],
      nightlights_summary: ntlSummaryRes.rows[0],
      cell_summary: {
        by_carrier: cellCarrierRes.rows,
        by_radio: cellRadioRes.rows,
        total_towers: cellCarrierRes.rows.reduce((s, r) => s + r.towers, 0),
        total_samples: cellCarrierRes.rows.reduce((s, r) => s + r.samples, 0),
      },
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
      pool.query(`SELECT osm_id, name, unit_type, population, area_km2, population_density, poi_count, overture_poi_count, company_count, road_count, rwi_mean, rwi_min, rwi_max, rwi_count, pop_men, pop_women, pop_children_0_5, pop_youth_15_24, pop_elderly_60p, pop_women_15_49, demo_source, mobile_dl_mbps, mobile_ul_mbps, mobile_lat_ms, mobile_tests, fixed_dl_mbps, fixed_ul_mbps, fixed_lat_ms, fixed_tests, digital_score, wp_pop_2020, wp_pop_2025, wp_pop_2030, pop_growth_20_25_pct, pop_growth_25_30_pct, industrial_area_ha, commercial_area_ha, industrial_zone_count, lc_built_pct, lc_crop_pct, lc_tree_pct, lc_water_pct, ntl_mean_2022, ntl_mean_2025, ntl_sum_2025, ntl_max_2025, ntl_growth_22_25_pct, cell_tower_count, cell_lte_count, cell_samples FROM v_wards_full WHERE osm_id = $1`, [osmId]),
      pool.query(`SELECT category, COUNT(*)::int AS count FROM pois WHERE ward_osm_id = $1 GROUP BY category ORDER BY count DESC`, [osmId]),
      pool.query(`SELECT industry, COUNT(*)::int AS count FROM companies WHERE ward_osm_id = $1 GROUP BY industry ORDER BY count DESC`, [osmId]),
      pool.query(`SELECT id, tax_code, name, address, industry, industry_detail, phone, website, source FROM companies WHERE ward_osm_id = $1 ORDER BY confidence DESC NULLS LAST, id LIMIT 15`, [osmId]),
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

// Marketing Research AI Copilot
app.get('/api/chat/status', (_req, res) => {
  res.json(getLlmStatus());
});

app.post('/api/chat', async (req, res) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const mapState = req.body?.mapState || null;
    if (messages.length === 0) {
      return res.status(400).json({ error: 'Thiếu nội dung hội thoại (messages).' });
    }
    const result = await handleChat({
      messages,
      mapState,
      pool,
      isInternalAuthed: Boolean(getInternalUserFromReq(req)),
    });
    res.json(result);
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: err.message || 'Lỗi xử lý chatbot.' });
  }
});

await initAuth(pool).catch((err) => {
  console.error('[auth] initAuth failed:', err.message);
});

app.listen(PORT, () => {
  console.log(`Ninh Binh Market Research API listening on http://localhost:${PORT}`);
});
