// Marketing Tools API: Trade Area Catchment, Ward Compare, B2B Lead Directory & CSV Export,
// and Geo-Targeting Campaign Budget Planner. All queries are parameterized PostGIS SQL.

function csvEscape(val) {
  const s = String(val ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function parseBool(v) {
  return v === 'true' || v === '1' || v === true;
}

export function registerMarketingToolsRoutes(app, pool) {
  // 1. Interactive Trade Area Catchment (click anywhere on map + radius slider)
  app.post('/api/tools/catchment', async (req, res) => {
    try {
      const lng = Number(req.body?.lng);
      const lat = Number(req.body?.lat);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
        return res.status(400).json({ error: 'Tọa độ lng/lat không hợp lệ.' });
      }
      const radiusKm = Math.min(15, Math.max(0.5, Number(req.body?.radius_km) || 3));
      const radiusM = radiusKm * 1000;
      const poiCat = req.body?.poi_category && req.body.poi_category !== 'all'
        ? String(req.body.poi_category).trim()
        : null;

      const [bufRes, popRes, bldgRes, poiRes, compRes, infraRes] = await Promise.all([
        pool.query(
          `SELECT ST_AsGeoJSON(ST_Buffer(ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)::geometry)::jsonb AS geom;`,
          [lng, lat, radiusM]
        ),
        pool.query(
          `
          WITH buf AS (
            SELECT ST_Buffer(ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)::geometry AS g
          ),
          ov AS (
            SELECT
              v.osm_id, v.name, v.population,
              v.pop_children_0_5, v.pop_youth_15_24, v.pop_elderly_60p, v.pop_women_15_49,
              v.rwi_mean, v.digital_score, v.ntl_mean_2025,
              ST_Area(ST_Intersection(v.geom, buf.g)::geography) / NULLIF(ST_Area(v.geom::geography), 0) AS share
            FROM v_wards_full v, buf
            WHERE ST_Intersects(v.geom, buf.g)
          )
          SELECT
            COUNT(*)::int AS wards_touched,
            COALESCE(ROUND(SUM(population * share))::bigint, 0) AS est_pop,
            COALESCE(ROUND(SUM(COALESCE(pop_children_0_5,0) * share))::bigint, 0) AS children_0_4,
            COALESCE(ROUND(SUM(COALESCE(pop_youth_15_24,0) * share))::bigint, 0) AS youth_15_24,
            COALESCE(ROUND(SUM(COALESCE(pop_elderly_60p,0) * share))::bigint, 0) AS elderly_60p,
            COALESCE(ROUND(SUM(COALESCE(pop_women_15_49,0) * share))::bigint, 0) AS women_15_49,
            ROUND((SUM(COALESCE(rwi_mean,0) * share) / NULLIF(SUM(share),0))::numeric, 3)::double precision AS avg_rwi,
            ROUND((SUM(COALESCE(digital_score,0) * share) / NULLIF(SUM(share),0))::numeric, 1)::double precision AS avg_digital,
            ROUND((SUM(COALESCE(ntl_mean_2025,0) * share) / NULLIF(SUM(share),0))::numeric, 2)::double precision AS avg_ntl_2025,
            COALESCE(jsonb_agg(jsonb_build_object(
              'osm_id', osm_id,
              'name', name,
              'share_pct', ROUND((share*100)::numeric,1),
              'est_pop', ROUND(population*share)
            ) ORDER BY (population*share) DESC), '[]'::jsonb) AS top_wards
          FROM ov;
          `,
          [lng, lat, radiusM]
        ),
        pool.query(
          `
          WITH buf AS (
            SELECT ST_Buffer(ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)::geometry AS g
          )
          SELECT COUNT(*)::int AS buildings_in_zone,
                 ROUND(COALESCE(SUM(area_m2),0)::numeric, 0)::double precision AS total_footprint_m2
          FROM buildings b, buf
          WHERE $3 <= 5000 AND ST_Transform(b.geom, 3857) && ST_Transform(buf.g, 3857) AND ST_Intersects(b.geom, buf.g);
          `,
          [lng, lat, radiusM]
        ),
        pool.query(
          `
          WITH buf AS (SELECT ST_Buffer(ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)::geometry AS g)
          SELECT
            COUNT(*)::int AS total_pois,
            COUNT(*) FILTER (WHERE $4::text IS NOT NULL AND category = $4)::int AS competitor_pois,
            COUNT(*) FILTER (WHERE phone IS NOT NULL AND phone <> '')::int AS pois_with_phone,
            (SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) FROM (
              SELECT category, COUNT(*)::int AS count
              FROM pois p2, buf WHERE ST_Intersects(p2.geom, buf.g)
              GROUP BY category ORDER BY count DESC LIMIT 6
            ) t) AS top_categories
          FROM pois p, buf WHERE ST_Intersects(p.geom, buf.g);
          `,
          [lng, lat, radiusM, poiCat]
        ),
        pool.query(
          `
          WITH buf AS (SELECT ST_Buffer(ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)::geometry AS g)
          SELECT COUNT(*)::int AS total_companies FROM companies c, buf WHERE ST_Intersects(c.geom, buf.g);
          `,
          [lng, lat, radiusM]
        ),
        pool.query(
          `
          WITH buf AS (SELECT ST_Buffer(ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)::geometry AS g)
          SELECT
            (SELECT COUNT(*)::int FROM cell_towers ct, buf WHERE ST_Intersects(ct.geom, buf.g)) AS cell_towers,
            (SELECT COUNT(*)::int FROM land_use_zones lu, buf WHERE class IN ('industrial','works') AND ST_Intersects(lu.geom, buf.g)) AS industrial_zones,
            (SELECT ROUND((AVG(avg_d_kbps)/1000.0)::numeric,1)::double precision FROM connectivity_tiles cn, buf WHERE service_type='mobile' AND ST_Intersects(cn.centroid, buf.g)) AS mobile_dl_mbps,
            (SELECT ROUND((AVG(avg_d_kbps)/1000.0)::numeric,1)::double precision FROM connectivity_tiles cn, buf WHERE service_type='fixed' AND ST_Intersects(cn.centroid, buf.g)) AS fixed_dl_mbps
          `,
          [lng, lat, radiusM]
        ),
      ]);

      const p = popRes.rows[0];
      const estPop = Number(p.est_pop || 0);
      const checkedCount = poiCat ? Number(poiRes.rows[0].competitor_pois || 0) : Number(poiRes.rows[0].total_pois || 0);
      const saturationPer10k = estPop > 0 ? Number(((checkedCount / estPop) * 10000).toFixed(1)) : 0;

      res.json({
        center: { lng, lat },
        radius_km: radiusKm,
        poi_category: poiCat || 'all',
        geometry: bufRes.rows[0].geom,
        wards_touched: p.wards_touched,
        population_estimate: estPop,
        demographics: {
          children_0_4: Number(p.children_0_4 || 0),
          youth_15_24: Number(p.youth_15_24 || 0),
          elderly_60p: Number(p.elderly_60p || 0),
          women_15_49: Number(p.women_15_49 || 0),
        },
        top_wards: (p.top_wards || []).slice(0, 6),
        buildings: radiusM <= 5000 ? bldgRes.rows[0] : null,
        pois: poiRes.rows[0],
        companies: compRes.rows[0].total_companies,
        infrastructure: infraRes.rows[0],
        avg_rwi: p.avg_rwi,
        avg_digital: p.avg_digital,
        avg_ntl_2025: p.avg_ntl_2025,
        saturation_per_10k: saturationPer10k,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 2. Side-by-side Ward Comparison (2-4 wards)
  app.post('/api/tools/compare-wards', async (req, res) => {
    try {
      const rawIds = Array.isArray(req.body?.osm_ids) ? req.body.osm_ids : [];
      const osmIds = Array.from(new Set(rawIds.map(Number).filter(Number.isFinite))).slice(0, 4);
      if (osmIds.length === 0) {
        return res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 xã/phường.' });
      }

      const [wardsRes, poiCatRes] = await Promise.all([
        pool.query(
          `
          SELECT
            osm_id, name, unit_type, population, area_km2, population_density,
            poi_count, company_count, road_count, rwi_mean, digital_score,
            mobile_dl_mbps, fixed_dl_mbps, pop_growth_25_30_pct,
            pop_children_0_5, pop_youth_15_24, pop_elderly_60p, pop_women_15_49,
            lc_built_pct, lc_crop_pct, industrial_area_ha, industrial_zone_count,
            ntl_mean_2022, ntl_mean_2025, ntl_growth_22_25_pct,
            cell_tower_count, cell_lte_count,
            CASE WHEN population > 0 THEN ROUND((poi_count::numeric / population) * 10000, 1)::double precision ELSE 0 END AS poi_per_10k,
            CASE WHEN population > 0 THEN ROUND((company_count::numeric / population) * 10000, 1)::double precision ELSE 0 END AS company_per_10k
          FROM v_wards_full
          WHERE osm_id = ANY($1::bigint[])
          ORDER BY array_position($1::bigint[], osm_id);
          `,
          [osmIds]
        ),
        pool.query(
          `
          SELECT ward_osm_id, category, COUNT(*)::int AS count
          FROM pois
          WHERE ward_osm_id = ANY($1::bigint[])
          GROUP BY ward_osm_id, category
          ORDER BY ward_osm_id, count DESC;
          `,
          [osmIds]
        ),
      ]);

      const catByWard = new Map();
      for (const r of poiCatRes.rows) {
        const key = String(r.ward_osm_id);
        if (!catByWard.has(key)) catByWard.set(key, []);
        if (catByWard.get(key).length < 5) catByWard.get(key).push({ category: r.category, count: r.count });
      }

      res.json({
        wards: wardsRes.rows.map((w) => ({
          ...w,
          top_poi_categories: catByWard.get(String(w.osm_id)) || [],
        })),
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. B2B Lead / Competitor Directory (PoIs & Companies with phone/website filters)
  async function queryLeads(q, limitCap, forExport = false) {
    const target = q.target === 'companies' ? 'companies' : 'pois';
    const wardOsmId = q.ward_osm_id && q.ward_osm_id !== 'all' ? Number(q.ward_osm_id) : null;
    const category = q.category && q.category !== 'all' ? String(q.category).trim() : null;
    const search = q.search ? `%${String(q.search).trim()}%` : null;
    const hasPhone = parseBool(q.has_phone);
    const hasWebsite = parseBool(q.has_website);
    const limit = Math.min(limitCap, Math.max(1, Number(q.limit) || (forExport ? 5000 : 50)));
    const offset = Math.max(0, Number(q.offset) || 0);

    if (target === 'companies') {
      const where = `
        WHERE ($1::bigint IS NULL OR c.ward_osm_id = $1)
          AND ($2::text IS NULL OR c.industry = $2)
          AND ($3::text IS NULL OR c.name ILIKE $3 OR COALESCE(c.address,'') ILIKE $3 OR COALESCE(c.phone,'') ILIKE $3)
          AND (NOT $4::boolean OR (c.phone IS NOT NULL AND c.phone <> ''))
          AND (NOT $5::boolean OR (c.website IS NOT NULL AND c.website <> ''))
      `;
      const params = [Number.isFinite(wardOsmId) ? wardOsmId : null, category, search, hasPhone, hasWebsite];
      const [listRes, countRes, catRes] = await Promise.all([
        pool.query(
          `
          SELECT c.id, c.name, c.industry AS category, c.industry_detail AS subcategory,
                 c.address, c.phone, c.website, c.source, c.confidence,
                 c.ward_osm_id, COALESCE(w.name, c.ward_name) AS ward_name,
                 ROUND(ST_X(c.geom)::numeric, 5)::double precision AS lng,
                 ROUND(ST_Y(c.geom)::numeric, 5)::double precision AS lat
          FROM companies c
          LEFT JOIN wards w ON w.osm_id = c.ward_osm_id
          ${where}
          ORDER BY (c.phone IS NOT NULL AND c.phone <> '') DESC, c.confidence DESC NULLS LAST, c.id
          LIMIT $6 OFFSET $7;
          `,
          [...params, limit, offset]
        ),
        forExport
          ? Promise.resolve({ rows: [{ total: 0 }] })
          : pool.query(`SELECT COUNT(*)::int AS total FROM companies c ${where}`, params),
        forExport
          ? Promise.resolve({ rows: [] })
          : pool.query(`SELECT industry AS name, COUNT(*)::int AS count FROM companies GROUP BY industry ORDER BY count DESC`),
      ]);
      return { target, total: countRes.rows[0].total, items: listRes.rows, categories: catRes.rows };
    }

    const where = `
      WHERE ($1::bigint IS NULL OR p.ward_osm_id = $1)
        AND ($2::text IS NULL OR p.category = $2)
        AND ($3::text IS NULL OR p.name ILIKE $3 OR COALESCE(p.address,'') ILIKE $3 OR COALESCE(p.subcategory,'') ILIKE $3 OR COALESCE(p.phone,'') ILIKE $3)
        AND (NOT $4::boolean OR (p.phone IS NOT NULL AND p.phone <> ''))
        AND (NOT $5::boolean OR (p.website IS NOT NULL AND p.website <> ''))
    `;
    const params = [Number.isFinite(wardOsmId) ? wardOsmId : null, category, search, hasPhone, hasWebsite];
    const [listRes, countRes, catRes] = await Promise.all([
      pool.query(
        `
        SELECT p.id, p.name, p.category, p.subcategory, p.brand,
               p.address, p.phone, p.website, p.source, p.confidence,
               p.ward_osm_id, w.name AS ward_name,
               ROUND(ST_X(p.geom)::numeric, 5)::double precision AS lng,
               ROUND(ST_Y(p.geom)::numeric, 5)::double precision AS lat
        FROM pois p
        LEFT JOIN wards w ON w.osm_id = p.ward_osm_id
        ${where}
        ORDER BY (p.phone IS NOT NULL AND p.phone <> '') DESC, p.confidence DESC NULLS LAST, p.id
        LIMIT $6 OFFSET $7;
        `,
        [...params, limit, offset]
      ),
      forExport
        ? Promise.resolve({ rows: [{ total: 0 }] })
        : pool.query(`SELECT COUNT(*)::int AS total FROM pois p ${where}`, params),
      forExport
        ? Promise.resolve({ rows: [] })
        : pool.query(`SELECT category AS name, COUNT(*)::int AS count FROM pois GROUP BY category ORDER BY count DESC`),
    ]);
    return { target, total: countRes.rows[0].total, items: listRes.rows, categories: catRes.rows };
  }

  app.get('/api/tools/leads', async (req, res) => {
    try {
      res.json(await queryLeads(req.query || {}, 100, false));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/tools/leads/export', async (req, res) => {
    try {
      const data = await queryLeads({ ...(req.query || {}), offset: 0, limit: 5000 }, 5000, true);
      const headers = ['Tên', 'Nhóm/Ngành', 'Phân loại chi tiết', 'Xã/Phường', 'Địa chỉ', 'Điện thoại', 'Website', 'Kinh độ', 'Vĩ độ', 'Nguồn'];
      const rows = data.items.map((r) => [
        r.name,
        r.category,
        r.subcategory,
        r.ward_name,
        r.address,
        r.phone,
        r.website,
        r.lng,
        r.lat,
        r.source,
      ]);
      const csv = '\uFEFF' + [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="leads_${data.target}_ninh_binh.csv"`);
      res.send(csv);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Geo-Targeting Campaign & Budget Allocation Planner
  app.post('/api/tools/campaign-plan', async (req, res) => {
    try {
      const rawIds = Array.isArray(req.body?.osm_ids) ? req.body.osm_ids : [];
      const osmIds = Array.from(new Set(rawIds.map(Number).filter(Number.isFinite))).slice(0, 30);
      const budgetVnd = Math.max(1_000_000, Number(req.body?.budget_vnd) || 50_000_000);
      const cpmVnd = Math.max(5_000, Number(req.body?.cpm_vnd) || 45_000);
      const ctrPct = Math.min(15, Math.max(0.1, Number(req.body?.ctr_pct) || 1.4));
      const freq = Math.min(10, Math.max(1, Number(req.body?.frequency) || 2.5));
      const radiusKm = Math.min(10, Math.max(1, Number(req.body?.radius_km) || 2.5));

      let rows;
      if (osmIds.length > 0) {
        const r = await pool.query(
          `
          SELECT osm_id, name, unit_type, population, area_km2, poi_count, company_count,
                 COALESCE(rwi_mean, 0) AS rwi_mean,
                 COALESCE(digital_score, 50) AS digital_score,
                 COALESCE(pop_youth_15_24, 0) AS pop_youth_15_24,
                 COALESCE(pop_women_15_49, 0) AS pop_women_15_49,
                 ROUND(ST_X(ST_PointOnSurface(geom))::numeric, 5)::double precision AS lng,
                 ROUND(ST_Y(ST_PointOnSurface(geom))::numeric, 5)::double precision AS lat
          FROM v_wards_full
          WHERE osm_id = ANY($1::bigint[])
          ORDER BY population DESC;
          `,
          [osmIds]
        );
        rows = r.rows;
      } else {
        const r = await pool.query(
          `
          SELECT osm_id, name, unit_type, population, area_km2, poi_count, company_count,
                 COALESCE(rwi_mean, 0) AS rwi_mean,
                 COALESCE(digital_score, 50) AS digital_score,
                 COALESCE(pop_youth_15_24, 0) AS pop_youth_15_24,
                 COALESCE(pop_women_15_49, 0) AS pop_women_15_49,
                 ROUND(ST_X(ST_PointOnSurface(geom))::numeric, 5)::double precision AS lng,
                 ROUND(ST_Y(ST_PointOnSurface(geom))::numeric, 5)::double precision AS lat
          FROM v_wards_full
          WHERE rwi_mean IS NOT NULL
          ORDER BY (population * GREATEST(0.3, 1 + COALESCE(rwi_mean,0)) * GREATEST(0.5, COALESCE(digital_score,50)/60.0)) DESC
          LIMIT 6;
          `
        );
        rows = r.rows;
      }

      const withWeight = rows.map((w) => {
        const weight =
          Number(w.population || 0) *
          Math.max(0.3, 1 + Number(w.rwi_mean || 0)) *
          Math.max(0.5, Number(w.digital_score || 50) / 60);
        return { ...w, weight };
      });
      const totalWeight = withWeight.reduce((s, w) => s + w.weight, 0) || 1;

      const allocations = withWeight
        .map((w) => {
          const share = w.weight / totalWeight;
          const budget = Math.round((budgetVnd * share) / 1000) * 1000;
          const impressions = Math.round((budget / cpmVnd) * 1000);
          const estReach = Math.min(Math.round(Number(w.population || 0) * 0.72), Math.round(impressions / freq));
          const estClicks = Math.round(impressions * (ctrPct / 100));
          return {
            osm_id: Number(w.osm_id),
            name: w.name,
            unit_type: w.unit_type,
            population: Number(w.population || 0),
            rwi_mean: Number(w.rwi_mean || 0),
            digital_score: Number(w.digital_score || 0),
            poi_count: Number(w.poi_count || 0),
            lng: w.lng,
            lat: w.lat,
            suggested_radius_km: radiusKm,
            share_pct: Number((share * 100).toFixed(1)),
            budget_vnd: budget,
            impressions,
            est_reach: estReach,
            est_clicks: estClicks,
            est_cpc_vnd: estClicks > 0 ? Math.round(budget / estClicks) : 0,
          };
        })
        .sort((a, b) => b.budget_vnd - a.budget_vnd);

      const totals = {
        wards: allocations.length,
        budget_vnd: budgetVnd,
        cpm_vnd: cpmVnd,
        ctr_pct: ctrPct,
        frequency: freq,
        total_population: allocations.reduce((s, a) => s + a.population, 0),
        total_impressions: allocations.reduce((s, a) => s + a.impressions, 0),
        total_reach: allocations.reduce((s, a) => s + a.est_reach, 0),
        total_clicks: allocations.reduce((s, a) => s + a.est_clicks, 0),
      };

      res.json({ totals, allocations });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}
