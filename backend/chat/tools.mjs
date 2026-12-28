// Parameterized PostGIS tools for the Marketing Research AI Copilot.
// No arbitrary raw SQL is exposed to the LLM.

const VALID_METRICS = [
  'population',
  'population_density',
  'rwi_mean',
  'digital_score',
  'pop_growth_25_30_pct',
  'lc_built_pct',
  'ntl_mean_2025',
  'ntl_growth_22_25_pct',
];

const VALID_LAYERS = [
  'province',
  'wards',
  'population',
  'rwiPoints',
  'roads',
  'pois',
  'companies',
  'landUse',
  'connectivity',
  'nightlights',
  'cellTowers',
];

const VALID_BASEMAPS = ['osm-bright', 'carto', 'tomtom-night', 'satellite'];
const VALID_PRESETS = ['province', 'hoalu', 'namdinh', 'phuly', 'trangan'];
const VALID_CHART_TYPES = [
  'bar',
  'horizontal_bar',
  'line',
  'area',
  'pie',
  'scatter',
  'composed',
  'radar',
];

export const TOOL_DECLARATIONS = [
  {
    name: 'get_province_overview',
    description:
      'Lấy số liệu tổng quan toàn Tỉnh Ninh Bình (dân số, sức mua RWI, mạng Ookla, tăng trưởng WorldPop R2025A, phủ đất ESA 10m, KCN, ánh sáng đêm NASA, thị phần BTS, khí hậu 2025).',
    parameters: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          enum: ['all', 'demographics', 'digital', 'landuse', 'nightlights', 'telecom', 'climate'],
          description: 'Chủ đề cần lấy chi tiết.',
        },
        climate_hub: {
          type: 'string',
          description: 'Cụm khí hậu (Phủ Lý, Hoa Lư, Nam Định, Giao Thủy) nếu topic=climate.',
        },
      },
    },
  },
  {
    name: 'get_ward_profile',
    description:
      'Lấy hồ sơ chi tiết của 1 xã/phường cụ thể (toàn bộ chỉ số trong v_wards_full, phân rã PoI, ngành nghề doanh nghiệp & vài DN mẫu).',
    parameters: {
      type: 'object',
      properties: {
        ward_query: {
          type: 'string',
          description: 'Tên xã/phường (vd "Phường Hoa Lư", "Nam Định", "Đồng Văn", "Xã Ý Yên").',
        },
      },
      required: ['ward_query'],
    },
  },
  {
    name: 'compare_wards',
    description:
      'So sánh trực tiếp 2 đến 5 xã/phường trên tất cả chỉ số Marketing Research chính (dân số, RWI, PoI/10k, DN, Digital Score, tăng dân 25-30, đất XD, KCN, ánh sáng đêm NASA, BTS).',
    parameters: {
      type: 'object',
      properties: {
        wards: {
          type: 'array',
          items: { type: 'string' },
          description: 'Danh sách tên 2-5 xã/phường cần so sánh.',
        },
      },
      required: ['wards'],
    },
  },
  {
    name: 'rank_potential_wards',
    description:
      'Chấm điểm MPI và xếp hạng Top xã/phường tiềm năng nhất cho một bài toán Marketing Research cụ thể (vd: mở trà sữa/F&B, nhà thuốc, siêu thị, kho logistics, B2B KCN, thời trang nữ).',
    parameters: {
      type: 'object',
      properties: {
        goal: {
          type: 'string',
          description: 'Mục tiêu kinh doanh ngắn gọn để giải thích trọng số.',
        },
        poi_category: {
          type: 'string',
          description:
            'Nhóm ngành PoI đối thủ cần xét mức bão hòa (vd "Ẩm thực / F&B", "Y tế", "Bán lẻ / Cửa hàng", "Giáo dục", "Du lịch / Lưu trú", "Tài chính / Ngân hàng").',
        },
        unit_type: {
          type: 'string',
          enum: ['all', 'Phường', 'Xã'],
        },
        focus: {
          type: 'string',
          enum: ['balanced', 'youth_fb', 'wealth_retail', 'industrial_b2b', 'digital_ecom', 'night_economy'],
          description: 'Bộ trọng số chuyên biệt theo mục tiêu kinh doanh.',
        },
        limit: {
          type: 'integer',
          description: 'Số lượng địa bàn trả về (1-15, mặc định 7).',
        },
      },
    },
  },
  {
    name: 'find_pois_and_companies',
    description:
      'Tìm kiếm điểm PoI đối thủ, địa danh, ngân hàng, trường học, bệnh viện hoặc doanh nghiệp trong tỉnh.',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['pois', 'companies'] },
        query: { type: 'string', description: 'Từ khóa tìm theo tên hoặc địa chỉ.' },
        ward_name: { type: 'string', description: 'Lọc theo tên xã/phường.' },
        category: { type: 'string', description: 'Nhóm PoI (nếu target=pois) hoặc ngành DN (nếu target=companies).' },
        limit: { type: 'integer', description: 'Tối đa 20 kết quả.' },
      },
      required: ['target'],
    },
  },
  {
    name: 'resolve_place',
    description:
      'Chuyển tên xã/phường, KCN, địa danh/PoI thành tọa độ [lng, lat] chính xác (dùng dữ liệu nội bộ PostGIS trước, fallback WeMap Geocoding v2).',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Tên địa điểm cần định vị.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'measure_distance',
    description:
      'Đo khoảng cách đường chim bay và ước tính đường bộ/thời gian di chuyển giữa 2 địa điểm, đồng thời vẽ đường nối lên bản đồ WeMap.',
    parameters: {
      type: 'object',
      properties: {
        origin: { type: 'string', description: 'Điểm xuất phát.' },
        destination: { type: 'string', description: 'Điểm đích.' },
      },
      required: ['origin', 'destination'],
    },
  },
  {
    name: 'analyze_catchment',
    description:
      'Phân tích vùng phục vụ theo bán kính (0.5 đến 15 km) quanh một điểm: ước lượng dân số tiềm năng (có hiệu chỉnh theo diện tích tòa nhà Microsoft ML đối với bán kính <= 5km), cơ cấu tuổi/giới, đối thủ PoI, DN, KCN, trạm BTS, tốc độ Ookla, ánh sáng đêm NASA và RWI. Tự vẽ vòng tròn lên bản đồ WeMap.',
    parameters: {
      type: 'object',
      properties: {
        center: { type: 'string', description: 'Tên địa điểm tâm vùng (xã/phường, KCN, địa danh).' },
        radius_km: { type: 'number', description: 'Bán kính tính bằng km (0.5 đến 15).' },
        poi_category: {
          type: 'string',
          description: 'Nhóm PoI đối thủ cần đếm riêng (vd "Ẩm thực / F&B", "Y tế", "Bán lẻ / Cửa hàng").',
        },
      },
      required: ['center', 'radius_km'],
    },
  },
  {
    name: 'control_map',
    description:
      'Thao tác trực tiếp trên bản đồ WeMap: bay tới địa bàn/preset, bật/tắt lớp dữ liệu, đổi chỉ số tô màu/cột 3D, lọc PoI/DN, bật/tắt 3D/DEM, đổi nền bản đồ, xóa vùng vẽ AI.',
    parameters: {
      type: 'object',
      properties: {
        fly_to_ward: { type: 'string', description: 'Tên xã/phường cần bay tới và tô viền đỏ.' },
        fly_to_preset: { type: 'string', enum: VALID_PRESETS },
        set_layers: {
          type: 'object',
          description: 'Object { layerKey: boolean } với các key: province, wards, population, rwiPoints, roads, pois, companies, landUse, connectivity, nightlights, cellTowers.',
        },
        set_metric: { type: 'string', enum: VALID_METRICS },
        set_poi_category: { type: 'string', description: 'all hoặc tên nhóm PoI tiếng Việt.' },
        set_company_industry: { type: 'string' },
        set_3d: {
          type: 'object',
          description: '{ enabled?, buildings?, populationExtrusion?, terrain?, pitch? }',
        },
        set_basemap: { type: 'string', enum: VALID_BASEMAPS },
        clear_overlays: { type: 'boolean' },
      },
    },
  },
  {
    name: 'render_chart',
    description:
      'Vẽ một biểu đồ/đồ thị tương tác bằng Recharts ngay trong khung chat để minh họa số liệu Marketing Research đã truy vấn.',
    parameters: {
      type: 'object',
      properties: {
        chart_type: { type: 'string', enum: VALID_CHART_TYPES },
        title: { type: 'string' },
        subtitle: { type: 'string' },
        x_key: { type: 'string', description: 'Tên field trục X / nhãn danh mục.' },
        unit: { type: 'string' },
        series: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              key: { type: 'string' },
              label: { type: 'string' },
              color: { type: 'string' },
              kind: { type: 'string', enum: ['bar', 'line', 'area'] },
            },
            required: ['key', 'label'],
          },
        },
        data: {
          type: 'array',
          items: { type: 'object' },
          description: 'Mảng các dòng dữ liệu JSON thật từ tool trước đó.',
        },
        insight: { type: 'string', description: '1 câu nhận xét ngắn gọn.' },
      },
      required: ['chart_type', 'title', 'x_key', 'series', 'data'],
    },
  },
  {
    name: 'get_internal_records',
    description:
      'Đọc dữ liệu nội bộ doanh nghiệp (Kotler MIS Internal Databases): cửa hàng, doanh thu/giá vốn/chi phí marketing/lợi nhuận, tồn kho & đứt hàng, phân khúc CRM ẩn danh và bảng so sánh nội bộ vs thị trường ngoài (v_internal_vs_market). Luôn ghi rõ nếu dữ liệu có cờ is_demo=true.',
    parameters: {
      type: 'object',
      properties: {
        scope: {
          type: 'string',
          enum: ['overview', 'monthly', 'by_ward', 'crm', 'inventory', 'untapped_high_rwi'],
          description: 'Góc phân tích dữ liệu nội bộ cần lấy.',
        },
        ward_query: {
          type: 'string',
          description: 'Tên xã/phường cần lọc (tùy chọn).',
        },
        limit: { type: 'integer', description: 'Số dòng tối đa (mặc định 10).' },
      },
    },
  },
];

function stripPrefix(s) {
  return String(s || '')
    .trim()
    .replace(/^(phường|xã|thị trấn|tp\.?|thành phố|tỉnh)\s+/i, '')
    .trim();
}

export async function resolvePlaceInternal(pool, query) {
  const q = String(query || '').trim();
  if (!q) return null;
  const qCore = stripPrefix(q);

  // 1. Exact or fuzzy match in wards
  const wRes = await pool.query(
    `
    SELECT osm_id, name, unit_type, population,
      ST_X(ST_PointOnSurface(geom)) AS lng,
      ST_Y(ST_PointOnSurface(geom)) AS lat
    FROM wards
    WHERE name ILIKE $1 OR name_en ILIKE $1 OR name ILIKE $2 OR name ILIKE $3
    ORDER BY
      CASE
        WHEN LOWER(name) = LOWER($4) THEN 0
        WHEN LOWER(name) LIKE '%' || LOWER($5) THEN 1
        ELSE 2
      END,
      population DESC NULLS LAST
    LIMIT 1;
    `,
    [q, `%${q}%`, `%${qCore}%`, q, qCore]
  );
  if (wRes.rows.length > 0) {
    const r = wRes.rows[0];
    return {
      source: 'wards',
      type: r.unit_type || 'ward',
      name: r.name,
      ward_osm_id: Number(r.osm_id),
      lng: Number(r.lng),
      lat: Number(r.lat),
    };
  }

  // 2. Named Land Use zone (KCN, university, hospital, national park)
  const luRes = await pool.query(
    `
    SELECT name, class, ward_osm_id,
      ST_X(ST_PointOnSurface(geom)) AS lng,
      ST_Y(ST_PointOnSurface(geom)) AS lat
    FROM land_use_zones
    WHERE name IS NOT NULL AND name ILIKE $1
    ORDER BY area_ha DESC NULLS LAST
    LIMIT 1;
    `,
    [`%${qCore || q}%`]
  );
  if (luRes.rows.length > 0) {
    const r = luRes.rows[0];
    return {
      source: 'land_use_zones',
      type: r.class,
      name: r.name,
      ward_osm_id: r.ward_osm_id ? Number(r.ward_osm_id) : null,
      lng: Number(r.lng),
      lat: Number(r.lat),
    };
  }

  // 3. PoIs
  const pRes = await pool.query(
    `
    SELECT name, category, ward_osm_id, ST_X(geom) AS lng, ST_Y(geom) AS lat
    FROM pois
    WHERE name IS NOT NULL AND name ILIKE $1
    ORDER BY confidence DESC NULLS LAST
    LIMIT 1;
    `,
    [`%${qCore || q}%`]
  );
  if (pRes.rows.length > 0) {
    const r = pRes.rows[0];
    return {
      source: 'pois',
      type: r.category,
      name: r.name,
      ward_osm_id: r.ward_osm_id ? Number(r.ward_osm_id) : null,
      lng: Number(r.lng),
      lat: Number(r.lat),
    };
  }

  // 4. Fallback WeMap Geocoding v2
  const token = process.env.WEMAP_TOKEN || process.env.VITE_WEMAP_TOKEN;
  if (token && token !== 'YOUR_WEMAP_ACCESS_TOKEN') {
    try {
      const geoUrl = `https://apis.wemap.asia/v2/geocode-2/search?q=${encodeURIComponent(
        `${q}, Ninh Bình`
      )}&key=${encodeURIComponent(token)}&limit=1`;
      const resp = await fetch(geoUrl, { signal: AbortSignal.timeout(5000) });
      if (resp.ok) {
        const j = await resp.json();
        const feat = j.features?.[0];
        if (feat?.geometry?.coordinates?.length === 2) {
          return {
            source: 'wemap_geocode',
            type: 'geocode',
            name: feat.properties?.name || feat.properties?.label || q,
            ward_osm_id: null,
            lng: Number(feat.geometry.coordinates[0]),
            lat: Number(feat.geometry.coordinates[1]),
          };
        }
      }
    } catch {
      // Ignore fallback geocode error
    }
  }

  return null;
}

const FOCUS_WEIGHTS = {
  balanced: { pop: 0.25, rwi: 0.25, gap: 0.2, digital: 0.1, ntl: 0.1, growth: 0.1 },
  youth_fb: { pop: 0.2, rwi: 0.2, gap: 0.25, digital: 0.15, ntl: 0.1, growth: 0.1 },
  wealth_retail: { pop: 0.18, rwi: 0.35, gap: 0.2, digital: 0.12, ntl: 0.1, growth: 0.05 },
  industrial_b2b: { pop: 0.1, rwi: 0.1, gap: 0.05, digital: 0.1, ntl: 0.25, growth: 0.1, ind: 0.3 },
  digital_ecom: { pop: 0.2, rwi: 0.2, gap: 0.1, digital: 0.35, ntl: 0.05, growth: 0.1 },
  night_economy: { pop: 0.15, rwi: 0.2, gap: 0.1, digital: 0.1, ntl: 0.35, growth: 0.1 },
};

export async function executeTool(name, args, ctx) {
  const { pool, mapActions, overlays, charts } = ctx;

  if (name === 'get_province_overview') {
    const topic = args?.topic || 'all';
    const [totRes, connRes, ntlRes, cellRes, luRes, climRes] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS wards,
          COUNT(*) FILTER (WHERE unit_type = 'Phường')::int AS phuong,
          COUNT(*) FILTER (WHERE unit_type = 'Xã')::int AS xa,
          SUM(population)::bigint AS population,
          ROUND(SUM(area_km2)::numeric, 2) AS area_km2,
          SUM(poi_count)::int AS pois,
          SUM(company_count)::int AS companies,
          SUM(road_count)::int AS roads,
          ROUND(AVG(rwi_mean)::numeric, 3) AS avg_rwi,
          ROUND(AVG(digital_score)::numeric, 1) AS avg_digital_score,
          ROUND(AVG(lc_built_pct)::numeric, 1) AS avg_built_pct,
          ROUND(AVG(lc_crop_pct)::numeric, 1) AS avg_crop_pct,
          ROUND(AVG(lc_tree_pct)::numeric, 1) AS avg_tree_pct,
          ROUND(AVG(lc_water_pct)::numeric, 1) AS avg_water_pct,
          SUM(wp_pop_2020)::bigint AS wp_pop_2020,
          SUM(wp_pop_2025)::bigint AS wp_pop_2025,
          SUM(wp_pop_2030)::bigint AS wp_pop_2030,
          SUM(pop_men)::bigint AS pop_men,
          SUM(pop_women)::bigint AS pop_women,
          SUM(pop_children_0_5)::bigint AS pop_children_0_5,
          SUM(pop_youth_15_24)::bigint AS pop_youth_15_24,
          SUM(pop_elderly_60p)::bigint AS pop_elderly_60p,
          SUM(pop_women_15_49)::bigint AS pop_women_15_49
        FROM v_wards_full;
      `),
      pool.query(`
        SELECT service_type, COUNT(*)::int AS tiles, SUM(tests)::int AS tests,
          ROUND((SUM(avg_d_kbps::double precision * GREATEST(tests,1))/SUM(GREATEST(tests,1))/1000.0)::numeric,1) AS dl_mbps,
          ROUND(AVG(avg_lat_ms)::numeric, 1) AS lat_ms
        FROM connectivity_tiles GROUP BY service_type ORDER BY service_type;
      `),
      pool.query(`
        SELECT COUNT(*)::int AS cells,
          ROUND(AVG(rad_2022)::numeric, 2) AS avg_2022,
          ROUND(AVG(rad_2025)::numeric, 2) AS avg_2025,
          ROUND(MAX(rad_2025)::numeric, 2) AS peak_2025,
          ROUND(((SUM(rad_2025)-SUM(rad_2022))/NULLIF(SUM(rad_2022),0)*100)::numeric, 1) AS growth_pct
        FROM nightlights_grid;
      `),
      pool.query(`
        SELECT carrier, COUNT(*)::int AS towers,
          COUNT(*) FILTER (WHERE radio IN ('LTE','NR'))::int AS lte_5g
        FROM cell_towers GROUP BY carrier ORDER BY towers DESC;
      `),
      pool.query(`
        SELECT COUNT(*) FILTER (WHERE class IN ('industrial','works'))::int AS industrial_zones,
          ROUND(COALESCE(SUM(area_ha) FILTER (WHERE class IN ('industrial','works')),0)::numeric,1) AS industrial_ha,
          COUNT(*) FILTER (WHERE class IN ('commercial','retail'))::int AS commercial_zones
        FROM land_use_zones;
      `),
      pool.query(
        `
        SELECT hub_name, month, temp_avg_c, precip_mm, rainy_days
        FROM v_climate_monthly
        WHERE ($1::text IS NULL OR hub_name ILIKE '%' || $1 || '%')
        ORDER BY hub_name, month;
        `,
        [args?.climate_hub || null]
      ),
    ]);
    return {
      topic,
      totals: totRes.rows[0],
      connectivity: connRes.rows,
      nightlights: ntlRes.rows[0],
      telecom_carriers: cellRes.rows,
      land_use: luRes.rows[0],
      climate_monthly: topic === 'climate' || args?.climate_hub ? climRes.rows : undefined,
      note_tax_code: 'Hiện 0 doanh nghiệp có mã số thuế (tax_code) trong DB.',
    };
  }

  if (name === 'get_ward_profile') {
    const place = await resolvePlaceInternal(pool, args?.ward_query);
    if (!place?.ward_osm_id) {
      return { error: `Không tìm thấy xã/phường phù hợp với "${args?.ward_query}".` };
    }
    const [wRes, pRes, cRes, scRes] = await Promise.all([
      pool.query(
        `SELECT osm_id, name, unit_type, population, area_km2, population_density,
          poi_count, company_count, road_count, rwi_mean, rwi_min, rwi_max,
          pop_men, pop_women, pop_children_0_5, pop_youth_15_24, pop_elderly_60p, pop_women_15_49,
          wp_pop_2020, wp_pop_2025, wp_pop_2030, pop_growth_20_25_pct, pop_growth_25_30_pct,
          mobile_dl_mbps, fixed_dl_mbps, digital_score,
          industrial_area_ha, commercial_area_ha, industrial_zone_count,
          lc_built_pct, lc_crop_pct, lc_tree_pct, lc_water_pct,
          ntl_mean_2022, ntl_mean_2025, ntl_max_2025, ntl_growth_22_25_pct,
          cell_tower_count, cell_lte_count, cell_samples
         FROM v_wards_full WHERE osm_id = $1`,
        [place.ward_osm_id]
      ),
      pool.query(
        `SELECT category, COUNT(*)::int AS count FROM pois WHERE ward_osm_id = $1 GROUP BY category ORDER BY count DESC LIMIT 8`,
        [place.ward_osm_id]
      ),
      pool.query(
        `SELECT industry, COUNT(*)::int AS count FROM companies WHERE ward_osm_id = $1 GROUP BY industry ORDER BY count DESC LIMIT 6`,
        [place.ward_osm_id]
      ),
      pool.query(
        `SELECT name, industry, address, phone FROM companies WHERE ward_osm_id = $1 ORDER BY confidence DESC NULLS LAST LIMIT 5`,
        [place.ward_osm_id]
      ),
    ]);
    return {
      ward: wRes.rows[0],
      poi_per_10k:
        wRes.rows[0].population > 0
          ? Number(((wRes.rows[0].poi_count / wRes.rows[0].population) * 10000).toFixed(1))
          : 0,
      top_poi_categories: pRes.rows,
      top_company_industries: cRes.rows,
      sample_companies: scRes.rows,
    };
  }

  if (name === 'compare_wards') {
    const names = Array.isArray(args?.wards) ? args.wards.slice(0, 5) : [];
    const results = [];
    for (const q of names) {
      const place = await resolvePlaceInternal(pool, q);
      if (!place?.ward_osm_id) continue;
      const r = await pool.query(
        `SELECT osm_id, name, unit_type, population, area_km2, population_density,
          poi_count, company_count, road_count, rwi_mean, digital_score,
          mobile_dl_mbps, fixed_dl_mbps, pop_growth_25_30_pct,
          lc_built_pct, industrial_area_ha, ntl_mean_2025, ntl_growth_22_25_pct,
          cell_tower_count, pop_youth_15_24, pop_women_15_49,
          CASE WHEN population > 0 THEN ROUND((poi_count::numeric/population)*10000,1)::double precision ELSE 0 END AS poi_per_10k
         FROM v_wards_full WHERE osm_id = $1`,
        [place.ward_osm_id]
      );
      if (r.rows[0] && !results.some((x) => x.osm_id === r.rows[0].osm_id)) {
        results.push(r.rows[0]);
      }
    }
    return { wards: results };
  }

  if (name === 'rank_potential_wards') {
    const focus = FOCUS_WEIGHTS[args?.focus] ? args.focus : 'balanced';
    const w = FOCUS_WEIGHTS[focus];
    const limit = Math.min(15, Math.max(1, Number(args?.limit) || 7));
    const unitType = args?.unit_type === 'Phường' || args?.unit_type === 'Xã' ? args.unit_type : null;
    const poiCat = args?.poi_category && args.poi_category !== 'all' ? String(args.poi_category) : null;

    const { rows } = await pool.query(
      `
      SELECT
        v.osm_id, v.name, v.unit_type, v.population, v.area_km2, v.population_density,
        v.poi_count, v.company_count, v.road_count,
        COALESCE(v.rwi_mean, 0) AS rwi_mean,
        COALESCE(v.digital_score, 0) AS digital_score,
        COALESCE(v.pop_growth_25_30_pct, 0) AS pop_growth_25_30_pct,
        COALESCE(v.industrial_area_ha, 0) AS industrial_area_ha,
        COALESCE(v.ntl_mean_2025, 0) AS ntl_mean_2025,
        COALESCE(v.ntl_growth_22_25_pct, 0) AS ntl_growth_22_25_pct,
        COALESCE(v.lc_built_pct, 0) AS lc_built_pct,
        COALESCE(v.cell_tower_count, 0) AS cell_tower_count,
        COALESCE(v.pop_youth_15_24, 0) AS pop_youth_15_24,
        COALESCE(v.pop_women_15_49, 0) AS pop_women_15_49,
        COALESCE(pc.cat_cnt, 0)::int AS cat_poi_count
      FROM v_wards_full v
      LEFT JOIN (
        SELECT ward_osm_id, COUNT(*)::int AS cat_cnt
        FROM pois WHERE ($1::text IS NOT NULL AND category = $1)
        GROUP BY ward_osm_id
      ) pc ON pc.ward_osm_id = v.osm_id
      WHERE ($2::text IS NULL OR v.unit_type = $2);
      `,
      [poiCat, unitType]
    );

    const maxPop = Math.max(1, ...rows.map((r) => r.population || 0));
    const maxRwi = Math.max(0.01, ...rows.map((r) => r.rwi_mean || 0));
    const maxDig = Math.max(1, ...rows.map((r) => r.digital_score || 0));
    const maxNtl = Math.max(1, ...rows.map((r) => r.ntl_mean_2025 || 0));
    const maxInd = Math.max(1, ...rows.map((r) => r.industrial_area_ha || 0));
    const minG = Math.min(...rows.map((r) => r.pop_growth_25_30_pct || 0));
    const spanG = Math.max(0.01, Math.max(...rows.map((r) => r.pop_growth_25_30_pct || 0)) - minG);

    const withSat = rows.map((r) => {
      const cnt = poiCat ? r.cat_poi_count : r.poi_count;
      const sat = r.population > 0 ? (cnt / r.population) * 10000 : 0;
      return { ...r, sat: Number(sat.toFixed(1)), competitor_count: cnt };
    });
    const maxSat = Math.max(1, ...withSat.map((r) => r.sat));

    const scored = withSat
      .map((r) => {
        const popN = (r.population || 0) / maxPop;
        const rwiN = (r.rwi_mean || 0) / maxRwi;
        const gapN = 1 - Math.min(1, r.sat / maxSat);
        const digN = (r.digital_score || 0) / maxDig;
        const ntlN = (r.ntl_mean_2025 || 0) / maxNtl;
        const grN = ((r.pop_growth_25_30_pct || 0) - minG) / spanG;
        const indN = (r.industrial_area_ha || 0) / maxInd;
        const score =
          (popN * (w.pop || 0) +
            rwiN * (w.rwi || 0) +
            gapN * (w.gap || 0) +
            digN * (w.digital || 0) +
            ntlN * (w.ntl || 0) +
            grN * (w.growth || 0) +
            indN * (w.ind || 0)) *
          100;
        return {
          osm_id: Number(r.osm_id),
          name: r.name,
          unit_type: r.unit_type,
          score: Number(score.toFixed(1)),
          population: r.population,
          rwi_mean: r.rwi_mean,
          digital_score: r.digital_score,
          competitor_count: r.competitor_count,
          poi_per_10k: r.sat,
          industrial_area_ha: r.industrial_area_ha,
          ntl_mean_2025: r.ntl_mean_2025,
          ntl_growth_22_25_pct: r.ntl_growth_22_25_pct,
          pop_growth_25_30_pct: r.pop_growth_25_30_pct,
          youth_15_24: r.pop_youth_15_24,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    return { goal: args?.goal || focus, focus, poi_category: poiCat || 'Tất cả PoI', weights: w, top_wards: scored };
  }

  if (name === 'find_pois_and_companies') {
    const limit = Math.min(20, Math.max(1, Number(args?.limit) || 10));
    let wardOsmId = null;
    if (args?.ward_name) {
      const p = await resolvePlaceInternal(pool, args.ward_name);
      if (p?.ward_osm_id) wardOsmId = p.ward_osm_id;
    }
    const q = args?.query ? `%${args.query.trim()}%` : null;
    const cat = args?.category && args.category !== 'all' ? args.category : null;

    if (args?.target === 'companies') {
      const res = await pool.query(
        `
        SELECT id, name, industry, address, phone, website, ward_name,
          ROUND(ST_X(geom)::numeric, 5) AS lng, ROUND(ST_Y(geom)::numeric, 5) AS lat
        FROM companies
        WHERE ($1::bigint IS NULL OR ward_osm_id = $1)
          AND ($2::text IS NULL OR industry ILIKE '%' || $2 || '%')
          AND ($3::text IS NULL OR name ILIKE $3 OR address ILIKE $3)
        ORDER BY confidence DESC NULLS LAST, id
        LIMIT $4;
        `,
        [wardOsmId, cat, q, limit]
      );
      return { target: 'companies', count: res.rows.length, items: res.rows };
    }
    const res = await pool.query(
      `
      SELECT p.id, p.name, p.category, p.subcategory, p.address, p.phone, w.name AS ward_name,
        ROUND(ST_X(p.geom)::numeric, 5) AS lng, ROUND(ST_Y(p.geom)::numeric, 5) AS lat
      FROM pois p LEFT JOIN wards w ON w.osm_id = p.ward_osm_id
      WHERE ($1::bigint IS NULL OR p.ward_osm_id = $1)
        AND ($2::text IS NULL OR p.category = $2)
        AND ($3::text IS NULL OR p.name ILIKE $3 OR p.address ILIKE $3 OR p.subcategory ILIKE $3)
      ORDER BY p.confidence DESC NULLS LAST, p.id
      LIMIT $4;
      `,
      [wardOsmId, cat, q, limit]
    );
    return { target: 'pois', count: res.rows.length, items: res.rows };
  }

  if (name === 'resolve_place') {
    const place = await resolvePlaceInternal(pool, args?.query);
    return place || { error: `Không định vị được "${args?.query}" trong Ninh Bình.` };
  }

  if (name === 'measure_distance') {
    const a = await resolvePlaceInternal(pool, args?.origin);
    const b = await resolvePlaceInternal(pool, args?.destination);
    if (!a || !b) {
      return { error: `Không tìm thấy ${!a ? args?.origin : args?.destination} trong tỉnh Ninh Bình.` };
    }
    const dRes = await pool.query(
      `SELECT ROUND((ST_DistanceSphere(ST_MakePoint($1,$2), ST_MakePoint($3,$4)) / 1000.0)::numeric, 2)::double precision AS km;`,
      [a.lng, a.lat, b.lng, b.lat]
    );
    const straightKm = dRes.rows[0].km;
    const roadKmEst = Number((straightKm * 1.28).toFixed(2));
    const motoMin = Math.round((roadKmEst / 35) * 60);
    const carMin = Math.round((roadKmEst / 50) * 60);

    overlays.push({
      kind: 'distance',
      label: `${straightKm} km (đường bộ ~${roadKmEst} km)`,
      origin: { name: a.name, lng: a.lng, lat: a.lat },
      destination: { name: b.name, lng: b.lng, lat: b.lat },
      geometry: {
        type: 'LineString',
        coordinates: [
          [a.lng, a.lat],
          [b.lng, b.lat],
        ],
      },
    });
    mapActions.push({
      type: 'fit_bounds',
      bounds: [
        [Math.min(a.lng, b.lng), Math.min(a.lat, b.lat)],
        [Math.max(a.lng, b.lng), Math.max(a.lat, b.lat)],
      ],
    });

    return {
      origin: a,
      destination: b,
      straight_line_km: straightKm,
      estimated_road_km: roadKmEst,
      estimated_motorbike_minutes: motoMin,
      estimated_car_minutes: carMin,
      methodology: 'Đường chim bay tính bằng ST_DistanceSphere (PostGIS); đường bộ ước lượng ×1,28 hệ số uốn lượn.',
    };
  }

  if (name === 'analyze_catchment') {
    const center = await resolvePlaceInternal(pool, args?.center);
    if (!center) {
      return { error: `Không tìm thấy địa điểm tâm "${args?.center}".` };
    }
    const radiusKm = Math.min(15, Math.max(0.5, Number(args?.radius_km) || 3));
    const radiusM = radiusKm * 1000;
    const poiCat = args?.poi_category && args.poi_category !== 'all' ? String(args.poi_category) : null;

    // 1. Buffer geometry + area-weighted population & demographics
    const [bufRes, popRes, bldgPopRes, poiRes, compRes, infraRes] = await Promise.all([
      pool.query(
        `SELECT ST_AsGeoJSON(ST_Buffer(ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)::geometry)::jsonb AS geom;`,
        [center.lng, center.lat, radiusM]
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
          ROUND(SUM(population * share))::bigint AS est_pop_area,
          ROUND(SUM(COALESCE(pop_children_0_5,0) * share))::bigint AS children_0_4,
          ROUND(SUM(COALESCE(pop_youth_15_24,0) * share))::bigint AS youth_15_24,
          ROUND(SUM(COALESCE(pop_elderly_60p,0) * share))::bigint AS elderly_60p,
          ROUND(SUM(COALESCE(pop_women_15_49,0) * share))::bigint AS women_15_49,
          ROUND((SUM(COALESCE(rwi_mean,0) * share) / NULLIF(SUM(share),0))::numeric, 3)::double precision AS avg_rwi,
          ROUND((SUM(COALESCE(digital_score,0) * share) / NULLIF(SUM(share),0))::numeric, 1)::double precision AS avg_digital,
          ROUND((SUM(COALESCE(ntl_mean_2025,0) * share) / NULLIF(SUM(share),0))::numeric, 2)::double precision AS avg_ntl_2025,
          jsonb_agg(jsonb_build_object('name', name, 'share_pct', ROUND((share*100)::numeric,1), 'est_pop', ROUND(population*share)) ORDER BY (population*share) DESC) AS top_wards
        FROM ov;
        `,
        [center.lng, center.lat, radiusM]
      ),
      // Building count inside circle (fast GIST query on buildings)
      pool.query(
        `
        WITH buf AS (
          SELECT ST_Buffer(ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)::geometry AS g
        )
        SELECT COUNT(*)::int AS buildings_in_zone, ROUND(COALESCE(SUM(area_m2),0)::numeric,0) AS total_footprint_m2
        FROM buildings b, buf
        WHERE $3 <= 5000 AND ST_Transform(b.geom, 3857) && ST_Transform(buf.g, 3857) AND ST_Intersects(b.geom, buf.g);
        `,
        [center.lng, center.lat, radiusM]
      ),
      pool.query(
        `
        WITH buf AS (SELECT ST_Buffer(ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)::geometry AS g)
        SELECT
          COUNT(*)::int AS total_pois,
          COUNT(*) FILTER (WHERE $4::text IS NOT NULL AND category = $4)::int AS competitor_pois,
          (SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) FROM (
            SELECT category, COUNT(*)::int AS count
            FROM pois p2, buf WHERE ST_Intersects(p2.geom, buf.g)
            GROUP BY category ORDER BY count DESC LIMIT 6
          ) t) AS top_categories
        FROM pois p, buf WHERE ST_Intersects(p.geom, buf.g);
        `,
        [center.lng, center.lat, radiusM, poiCat]
      ),
      pool.query(
        `
        WITH buf AS (SELECT ST_Buffer(ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)::geometry AS g)
        SELECT COUNT(*)::int AS total_companies FROM companies c, buf WHERE ST_Intersects(c.geom, buf.g);
        `,
        [center.lng, center.lat, radiusM]
      ),
      pool.query(
        `
        WITH buf AS (SELECT ST_Buffer(ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)::geometry AS g)
        SELECT
          (SELECT COUNT(*)::int FROM cell_towers ct, buf WHERE ST_Intersects(ct.geom, buf.g)) AS cell_towers,
          (SELECT COUNT(*)::int FROM land_use_zones lu, buf WHERE class IN ('industrial','works') AND ST_Intersects(lu.geom, buf.g)) AS industrial_zones,
          (SELECT ROUND((AVG(avg_d_kbps)/1000.0)::numeric,1)::double precision FROM connectivity_tiles cn, buf WHERE service_type='mobile' AND ST_Intersects(cn.centroid, buf.g)) AS mobile_dl_mbps,
          (SELECT ROUND((AVG(avg_d_kbps)/1000.0)::numeric,1)::double precision FROM connectivity_tiles cn, buf WHERE service_type='fixed' AND ST_Intersects(cn.centroid, buf.g)) AS fixed_dl_mbps,
          (SELECT ROUND(AVG(rad_2025)::numeric,2)::double precision FROM nightlights_grid ng, buf WHERE ST_Intersects(ng.centroid, buf.g)) AS ntl_2025
        `,
        [center.lng, center.lat, radiusM]
      ),
    ]);

    overlays.push({
      kind: 'catchment',
      label: `${center.name} • Bán kính ${radiusKm} km`,
      center: { name: center.name, lng: center.lng, lat: center.lat },
      radius_km: radiusKm,
      geometry: bufRes.rows[0].geom,
    });
    mapActions.push({
      type: 'fly_to',
      lng: center.lng,
      lat: center.lat,
      zoom: radiusKm <= 1.5 ? 13.8 : radiusKm <= 3.5 ? 12.6 : radiusKm <= 7 ? 11.4 : 10.4,
      ward_osm_id: center.ward_osm_id || undefined,
    });

    const pRow = popRes.rows[0];
    return {
      center,
      radius_km: radiusKm,
      population_estimate: Number(pRow.est_pop_area || 0),
      demographics: {
        children_0_4: Number(pRow.children_0_4 || 0),
        youth_15_24: Number(pRow.youth_15_24 || 0),
        elderly_60p: Number(pRow.elderly_60p || 0),
        women_15_49: Number(pRow.women_15_49 || 0),
      },
      wards_touched: pRow.wards_touched,
      top_wards: (pRow.top_wards || []).slice(0, 6),
      buildings: radiusM <= 5000 ? bldgPopRes.rows[0] : { note: 'Bỏ qua đếm polygon tòa nhà ở bán kính > 5km để phản hồi nhanh.' },
      pois: poiRes.rows[0],
      poi_category_checked: poiCat || null,
      companies: compRes.rows[0].total_companies,
      infrastructure: infraRes.rows[0],
      avg_rwi: pRow.avg_rwi,
      avg_digital: pRow.avg_digital,
      avg_ntl_2025: pRow.avg_ntl_2025,
      methodology:
        'Dân số ước tính theo tỷ lệ giao diện tích polygon xã/phường (ST_Area ST_Intersection). Sai số có thể tăng khi vòng tròn nhỏ nằm lệch về lõi đô thị hoặc vùng ruộng.',
    };
  }

  if (name === 'control_map') {
    const action = {};
    if (args?.clear_overlays) mapActions.push({ type: 'clear_overlays' });
    if (args?.set_basemap && VALID_BASEMAPS.includes(args.set_basemap)) {
      mapActions.push({ type: 'set_basemap', basemap: args.set_basemap });
    }
    if (args?.set_metric && VALID_METRICS.includes(args.set_metric)) {
      mapActions.push({ type: 'set_metric', metric: args.set_metric });
    }
    if (args?.set_layers && typeof args.set_layers === 'object') {
      const cleanLayers = {};
      for (const k of VALID_LAYERS) {
        if (typeof args.set_layers[k] === 'boolean') cleanLayers[k] = args.set_layers[k];
      }
      if (Object.keys(cleanLayers).length) mapActions.push({ type: 'set_layers', layers: cleanLayers });
    }
    if (args?.set_poi_category) {
      mapActions.push({ type: 'set_poi_category', category: String(args.set_poi_category) });
    }
    if (args?.set_company_industry) {
      mapActions.push({ type: 'set_company_industry', industry: String(args.set_company_industry) });
    }
    if (args?.set_3d && typeof args.set_3d === 'object') {
      mapActions.push({ type: 'set_3d', settings: args.set_3d });
    }
    if (args?.fly_to_preset && VALID_PRESETS.includes(args.fly_to_preset)) {
      mapActions.push({ type: 'fly_to_preset', preset: args.fly_to_preset });
      action.flew_to = args.fly_to_preset;
    } else if (args?.fly_to_ward) {
      const place = await resolvePlaceInternal(pool, args.fly_to_ward);
      if (place) {
        mapActions.push({
          type: 'fly_to',
          lng: place.lng,
          lat: place.lat,
          zoom: args?.set_3d?.enabled ? 14.5 : 12.6,
          ward_osm_id: place.ward_osm_id || undefined,
        });
        action.flew_to = place.name;
      }
    }
    return { applied: true, action_count: mapActions.length, ...action };
  }

  if (name === 'render_chart') {
    const chartType = VALID_CHART_TYPES.includes(args?.chart_type) ? args.chart_type : 'bar';
    const spec = {
      id: `chart_${Date.now()}_${charts.length}`,
      chart_type: chartType,
      title: String(args?.title || 'Biểu đồ Marketing Research'),
      subtitle: args?.subtitle ? String(args.subtitle) : undefined,
      x_key: String(args?.x_key || 'name'),
      unit: args?.unit ? String(args.unit) : undefined,
      series: Array.isArray(args?.series) ? args.series : [],
      data: Array.isArray(args?.data) ? args.data.slice(0, 30) : [],
      insight: args?.insight ? String(args.insight) : undefined,
    };
    charts.push(spec);
    return { rendered: true, chart_id: spec.id, chart_type: chartType, points: spec.data.length };
  }

  if (name === 'get_internal_records') {
    if (!ctx.isInternalAuthed) {
      return {
        locked: true,
        has_data: false,
        message: 'Dữ liệu nội bộ được bảo vệ bằng mật khẩu. Vui lòng đăng nhập tại Cổng Dữ liệu nội bộ (/internal) để xem hoặc phân tích.',
      };
    }
    const scope = String(args?.scope || 'overview');
    const lim = Math.max(1, Math.min(20, Number(args?.limit) || 10));
    const demoRes = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM internal_stores) AS stores,
        (SELECT COUNT(*)::int FROM internal_sales_monthly) AS sales_rows,
        (SELECT COUNT(*)::int FROM internal_inventory_monthly) AS inv_rows,
        (SELECT COUNT(*)::int FROM internal_customers) AS customers,
        (SELECT COALESCE(BOOL_OR(is_demo), false) FROM internal_import_batches) AS is_demo_included
    `);
    const meta = demoRes.rows[0];
    if (meta.stores === 0 && meta.sales_rows === 0 && meta.inv_rows === 0 && meta.customers === 0) {
      return { has_data: false, message: 'Chưa có dữ liệu nội bộ nào được import vào hệ thống.' };
    }

    if (scope === 'monthly') {
      const { rows } = await pool.query(`
        SELECT TO_CHAR(period_month, 'YYYY-MM') AS month,
               SUM(orders_count)::int AS orders,
               ROUND(SUM(revenue)::numeric, 0)::double precision AS revenue,
               ROUND(SUM(revenue - cogs)::numeric, 0)::double precision AS gross_profit,
               ROUND(SUM(marketing_cost)::numeric, 0)::double precision AS marketing_cost,
               ROUND(SUM(revenue - cogs - marketing_cost - operating_cost)::numeric, 0)::double precision AS net_profit
        FROM internal_sales_monthly
        GROUP BY period_month ORDER BY period_month
      `);
      return { ...meta, has_data: true, scope, monthly: rows };
    }
    if (scope === 'crm') {
      const { rows } = await pool.query(`
        SELECT COALESCE(segment, 'Khác') AS segment, COUNT(*)::int AS customers,
               SUM(total_orders)::int AS orders,
               ROUND(SUM(total_spend)::numeric, 0)::double precision AS spend,
               ROUND(AVG(total_spend)::numeric, 0)::double precision AS avg_ltv
        FROM internal_customers GROUP BY 1 ORDER BY spend DESC
      `);
      return { ...meta, has_data: true, scope, segments: rows };
    }
    if (scope === 'inventory') {
      const { rows } = await pool.query(`
        SELECT COALESCE(s.name, i.store_code) AS store_name, TO_CHAR(i.period_month, 'YYYY-MM') AS month,
               i.product_category, i.stock_qty, i.stockout_days, w.name AS ward_name
        FROM internal_inventory_monthly i
        LEFT JOIN internal_stores s ON s.id = i.store_id
        LEFT JOIN wards w ON w.osm_id = i.ward_osm_id
        WHERE i.stockout_days > 0
        ORDER BY i.stockout_days DESC LIMIT $1
      `, [lim]);
      return { ...meta, has_data: true, scope, stockout_alerts: rows };
    }
    if (scope === 'untapped_high_rwi') {
      const { rows } = await pool.query(`
        SELECT name, unit_type, population, poi_count, rwi_mean, digital_score, ntl_growth_22_25_pct
        FROM v_internal_vs_market
        WHERE store_count = 0 AND revenue = 0 AND rwi_mean IS NOT NULL
        ORDER BY rwi_mean DESC, population DESC LIMIT $1
      `, [lim]);
      return { ...meta, has_data: true, scope, untapped_high_rwi_wards: rows };
    }
    if (scope === 'by_ward') {
      const q = args?.ward_query ? `%${stripPrefix(args.ward_query)}%` : null;
      const { rows } = q
        ? await pool.query(`
            SELECT name, population, rwi_mean, poi_count, store_count, orders_count, revenue,
                   gross_profit, net_profit, gross_margin_pct, roas, revenue_per_10k_pop, stockout_days, customer_count, avg_ltv
            FROM v_internal_vs_market WHERE name ILIKE $1 ORDER BY revenue DESC LIMIT $2
          `, [q, lim])
        : await pool.query(`
            SELECT name, population, rwi_mean, poi_count, store_count, orders_count, revenue,
                   gross_profit, net_profit, gross_margin_pct, roas, revenue_per_10k_pop, stockout_days, customer_count, avg_ltv
            FROM v_internal_vs_market WHERE revenue > 0 OR store_count > 0 ORDER BY revenue DESC LIMIT $1
          `, [lim]);
      return { ...meta, has_data: true, scope, wards: rows };
    }
    const { rows } = await pool.query(`
      SELECT COALESCE(SUM(orders_count),0)::int AS total_orders,
             ROUND(COALESCE(SUM(revenue),0)::numeric,0)::double precision AS total_revenue,
             ROUND(COALESCE(SUM(revenue - cogs),0)::numeric,0)::double precision AS gross_profit,
             ROUND(COALESCE(SUM(marketing_cost),0)::numeric,0)::double precision AS marketing_cost,
             ROUND(COALESCE(SUM(revenue - cogs - marketing_cost - operating_cost),0)::numeric,0)::double precision AS net_profit,
             CASE WHEN SUM(marketing_cost) > 0 THEN ROUND((SUM(revenue)/SUM(marketing_cost))::numeric, 2)::double precision ELSE 0 END AS roas
      FROM internal_sales_monthly
    `);
    return { ...meta, has_data: true, scope: 'overview', summary: rows[0] };
  }

  return { error: `Unknown tool: ${name}` };
}
