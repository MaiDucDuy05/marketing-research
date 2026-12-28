CREATE EXTENSION IF NOT EXISTS postgis;

-- =====================================================================
-- 1. Core Administrative Hierarchy (Spatial Star Schema)
-- =====================================================================
CREATE TABLE IF NOT EXISTS provinces (
    id SERIAL PRIMARY KEY,
    osm_id BIGINT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    name_en TEXT,
    geom GEOMETRY(MultiPolygon, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS wards (
    id SERIAL PRIMARY KEY,
    osm_id BIGINT UNIQUE NOT NULL,
    province_osm_id BIGINT NOT NULL REFERENCES provinces(osm_id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    name_en TEXT,
    unit_type TEXT,
    population INTEGER,
    area_km2 DOUBLE PRECISION,
    population_density INTEGER,
    pop_source TEXT,
    poi_count INTEGER DEFAULT 0,
    overture_poi_count INTEGER DEFAULT 0,
    company_count INTEGER DEFAULT 0,
    road_count INTEGER DEFAULT 0,
    geom GEOMETRY(MultiPolygon, 4326) NOT NULL
);

-- =====================================================================
-- 2. 1-to-1 Domain Extension Tables (keeping core wards compact: 15 cols)
-- =====================================================================
CREATE TABLE IF NOT EXISTS ward_demographics (
    ward_osm_id BIGINT PRIMARY KEY REFERENCES wards(osm_id) ON DELETE CASCADE,
    rwi_mean DOUBLE PRECISION,
    rwi_min DOUBLE PRECISION,
    rwi_max DOUBLE PRECISION,
    rwi_count INTEGER DEFAULT 0,
    pop_children_0_5 INTEGER,
    pop_youth_15_24 INTEGER,
    pop_elderly_60p INTEGER,
    pop_men INTEGER,
    pop_women INTEGER,
    pop_women_15_49 INTEGER,
    demo_source TEXT,
    wp_pop_2020 INTEGER,
    wp_pop_2025 INTEGER,
    wp_pop_2030 INTEGER,
    pop_growth_20_25_pct DOUBLE PRECISION,
    pop_growth_25_30_pct DOUBLE PRECISION,
    wp_growth_source TEXT
);

CREATE TABLE IF NOT EXISTS ward_connectivity (
    ward_osm_id BIGINT PRIMARY KEY REFERENCES wards(osm_id) ON DELETE CASCADE,
    mobile_dl_mbps DOUBLE PRECISION,
    mobile_ul_mbps DOUBLE PRECISION,
    mobile_lat_ms DOUBLE PRECISION,
    mobile_tests INTEGER DEFAULT 0,
    fixed_dl_mbps DOUBLE PRECISION,
    fixed_ul_mbps DOUBLE PRECISION,
    fixed_lat_ms DOUBLE PRECISION,
    fixed_tests INTEGER DEFAULT 0,
    digital_score DOUBLE PRECISION,
    connectivity_source TEXT
);

CREATE TABLE IF NOT EXISTS ward_land_metrics (
    ward_osm_id BIGINT PRIMARY KEY REFERENCES wards(osm_id) ON DELETE CASCADE,
    industrial_area_ha DOUBLE PRECISION DEFAULT 0,
    commercial_area_ha DOUBLE PRECISION DEFAULT 0,
    industrial_zone_count INTEGER DEFAULT 0,
    lc_built_pct DOUBLE PRECISION,
    lc_crop_pct DOUBLE PRECISION,
    lc_tree_pct DOUBLE PRECISION,
    lc_water_pct DOUBLE PRECISION,
    lc_grass_pct DOUBLE PRECISION,
    lc_wetland_pct DOUBLE PRECISION,
    landcover_source TEXT
);

CREATE TABLE IF NOT EXISTS ward_nightlights (
    ward_osm_id BIGINT PRIMARY KEY REFERENCES wards(osm_id) ON DELETE CASCADE,
    ntl_mean_2022 DOUBLE PRECISION,
    ntl_mean_2025 DOUBLE PRECISION,
    ntl_sum_2025 DOUBLE PRECISION,
    ntl_max_2025 DOUBLE PRECISION,
    ntl_growth_22_25_pct DOUBLE PRECISION,
    ntl_source TEXT
);

CREATE TABLE IF NOT EXISTS ward_telecom (
    ward_osm_id BIGINT PRIMARY KEY REFERENCES wards(osm_id) ON DELETE CASCADE,
    cell_tower_count INTEGER DEFAULT 0,
    cell_lte_count INTEGER DEFAULT 0,
    cell_samples INTEGER DEFAULT 0,
    cell_source TEXT
);

-- =====================================================================
-- 3. Spatial Detail Fact Tables (FK -> wards.osm_id ON DELETE SET NULL)
-- =====================================================================
CREATE TABLE IF NOT EXISTS pois (
    id BIGSERIAL PRIMARY KEY,
    osm_id BIGINT,
    osm_type TEXT,
    external_id TEXT,
    source TEXT DEFAULT 'osm',
    name TEXT,
    category TEXT,
    subcategory TEXT,
    brand TEXT,
    phone TEXT,
    email TEXT,
    website TEXT,
    address TEXT,
    confidence DOUBLE PRECISION,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    geom GEOMETRY(Point, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
    id SERIAL PRIMARY KEY,
    tax_code TEXT,
    overture_id TEXT,
    name TEXT NOT NULL,
    name_en TEXT,
    address TEXT,
    industry TEXT,
    industry_detail TEXT,
    company_type TEXT,
    founded_year INTEGER,
    employees INTEGER,
    capital_usd DOUBLE PRECISION,
    phone TEXT,
    email TEXT,
    website TEXT,
    confidence DOUBLE PRECISION,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    ward_name TEXT,
    geocode_precision TEXT,
    source TEXT,
    geom GEOMETRY(Point, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS rwi_grid (
    id SERIAL PRIMARY KEY,
    rwi DOUBLE PRECISION NOT NULL,
    error DOUBLE PRECISION,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    geom GEOMETRY(Point, 4326) NOT NULL
);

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
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    period TEXT NOT NULL DEFAULT '2026-Q3',
    geom GEOMETRY(Polygon, 4326) NOT NULL,
    centroid GEOMETRY(Point, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS land_use_zones (
    id SERIAL PRIMARY KEY,
    overture_id TEXT,
    subtype TEXT NOT NULL,
    class TEXT,
    name TEXT,
    area_ha DOUBLE PRECISION,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    source TEXT DEFAULT 'Overture Maps 2026-12-16.0',
    geom GEOMETRY(MultiPolygon, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS nightlights_grid (
    id SERIAL PRIMARY KEY,
    rad_2022 DOUBLE PRECISION NOT NULL,
    rad_2025 DOUBLE PRECISION NOT NULL,
    rad_growth_pct DOUBLE PRECISION,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    geom GEOMETRY(Polygon, 4326) NOT NULL,
    centroid GEOMETRY(Point, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS cell_towers (
    id SERIAL PRIMARY KEY,
    radio TEXT NOT NULL,
    mcc INTEGER NOT NULL,
    mnc INTEGER NOT NULL,
    carrier TEXT NOT NULL,
    area INTEGER,
    cell_id BIGINT,
    range_m INTEGER,
    samples INTEGER,
    updated_at TIMESTAMPTZ,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    source TEXT DEFAULT 'OpenCelliD (MCC 452)',
    geom GEOMETRY(Point, 4326) NOT NULL
);

-- =====================================================================
-- 4. Normalized Climate Dimension & Monthly Fact
-- =====================================================================
CREATE TABLE IF NOT EXISTS climate_stations (
    id SERIAL PRIMARY KEY,
    hub_name TEXT UNIQUE NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    geom GEOMETRY(Point, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS climate_monthly (
    id SERIAL PRIMARY KEY,
    station_id INTEGER NOT NULL REFERENCES climate_stations(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    temp_avg_c DOUBLE PRECISION,
    temp_max_c DOUBLE PRECISION,
    precip_mm DOUBLE PRECISION,
    rainy_days INTEGER,
    wind_max_kmh DOUBLE PRECISION,
    source TEXT DEFAULT 'Open-Meteo Historical Archive (ERA5)',
    CONSTRAINT uq_climate_station_month UNIQUE (station_id, year, month)
);

-- =====================================================================
-- 5. Independent Large Spatial Layers (N-N / GIST spatial joins)
-- =====================================================================
CREATE TABLE IF NOT EXISTS roads (
    id BIGSERIAL PRIMARY KEY,
    osm_id BIGINT,
    name TEXT,
    highway TEXT,
    road_class TEXT,
    oneway TEXT,
    surface TEXT,
    lanes INTEGER,
    maxspeed INTEGER,
    geom GEOMETRY(LineString, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS buildings (
    id BIGSERIAL PRIMARY KEY,
    height DOUBLE PRECISION NOT NULL,
    height_src TEXT NOT NULL,
    area_m2 DOUBLE PRECISION NOT NULL,
    source TEXT NOT NULL,
    geom GEOMETRY(Polygon, 4326) NOT NULL
);

-- =====================================================================
-- 6. Spatial & Relational Indexes
-- =====================================================================
CREATE INDEX IF NOT EXISTS idx_provinces_geom ON provinces USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_wards_geom ON wards USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_wards_province ON wards (province_osm_id);

CREATE INDEX IF NOT EXISTS idx_roads_geom ON roads USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_roads_geom_3857 ON roads USING GIST (ST_Transform(geom, 3857));
CREATE INDEX IF NOT EXISTS idx_roads_class ON roads (road_class);

CREATE INDEX IF NOT EXISTS idx_pois_geom ON pois USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_pois_geom_3857 ON pois USING GIST (ST_Transform(geom, 3857));
CREATE INDEX IF NOT EXISTS idx_pois_category ON pois (category);
CREATE INDEX IF NOT EXISTS idx_pois_source ON pois (source);
CREATE INDEX IF NOT EXISTS idx_pois_ward ON pois (ward_osm_id);

CREATE INDEX IF NOT EXISTS idx_companies_geom ON companies USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_companies_industry ON companies (industry);
CREATE INDEX IF NOT EXISTS idx_companies_ward ON companies (ward_osm_id);

CREATE INDEX IF NOT EXISTS idx_rwi_grid_geom ON rwi_grid USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_rwi_grid_ward ON rwi_grid (ward_osm_id);

CREATE INDEX IF NOT EXISTS idx_conn_geom ON connectivity_tiles USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_conn_centroid ON connectivity_tiles USING GIST (centroid);
CREATE INDEX IF NOT EXISTS idx_conn_type ON connectivity_tiles (service_type);
CREATE INDEX IF NOT EXISTS idx_conn_ward ON connectivity_tiles (ward_osm_id);

CREATE INDEX IF NOT EXISTS idx_landuse_geom ON land_use_zones USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_landuse_geom_3857 ON land_use_zones USING GIST (ST_Transform(geom, 3857));
CREATE INDEX IF NOT EXISTS idx_landuse_subtype ON land_use_zones (subtype);
CREATE INDEX IF NOT EXISTS idx_landuse_ward ON land_use_zones (ward_osm_id);

CREATE INDEX IF NOT EXISTS idx_ntl_geom ON nightlights_grid USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_ntl_geom_3857 ON nightlights_grid USING GIST (ST_Transform(geom, 3857));
CREATE INDEX IF NOT EXISTS idx_ntl_centroid ON nightlights_grid USING GIST (centroid);
CREATE INDEX IF NOT EXISTS idx_ntl_ward ON nightlights_grid (ward_osm_id);

CREATE INDEX IF NOT EXISTS idx_cell_geom ON cell_towers USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_cell_carrier ON cell_towers (carrier);
CREATE INDEX IF NOT EXISTS idx_cell_radio ON cell_towers (radio);
CREATE INDEX IF NOT EXISTS idx_cell_ward ON cell_towers (ward_osm_id);

CREATE INDEX IF NOT EXISTS idx_climate_stations_geom ON climate_stations USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_climate_stations_ward ON climate_stations (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_climate_monthly_station ON climate_monthly (station_id);

CREATE INDEX IF NOT EXISTS idx_buildings_geom_3857 ON buildings USING GIST (ST_Transform(geom, 3857));
CREATE INDEX IF NOT EXISTS idx_buildings_area ON buildings (area_m2);

-- =====================================================================
-- 7. Analytical Views (61-col unified ward profile + climate view)
-- =====================================================================
CREATE OR REPLACE VIEW v_wards_full AS
SELECT
    w.id,
    w.osm_id,
    w.province_osm_id,
    w.name,
    w.name_en,
    w.unit_type,
    w.population,
    w.area_km2,
    w.population_density,
    w.pop_source,
    w.poi_count,
    w.overture_poi_count,
    w.company_count,
    w.road_count,
    d.rwi_mean,
    d.rwi_min,
    d.rwi_max,
    d.rwi_count,
    d.pop_children_0_5,
    d.pop_youth_15_24,
    d.pop_elderly_60p,
    d.pop_men,
    d.pop_women,
    d.pop_women_15_49,
    d.demo_source,
    d.wp_pop_2020,
    d.wp_pop_2025,
    d.wp_pop_2030,
    d.pop_growth_20_25_pct,
    d.pop_growth_25_30_pct,
    d.wp_growth_source,
    c.mobile_dl_mbps,
    c.mobile_ul_mbps,
    c.mobile_lat_ms,
    c.mobile_tests,
    c.fixed_dl_mbps,
    c.fixed_ul_mbps,
    c.fixed_lat_ms,
    c.fixed_tests,
    c.digital_score,
    c.connectivity_source,
    l.industrial_area_ha,
    l.commercial_area_ha,
    l.industrial_zone_count,
    l.lc_built_pct,
    l.lc_crop_pct,
    l.lc_tree_pct,
    l.lc_water_pct,
    l.lc_grass_pct,
    l.lc_wetland_pct,
    l.landcover_source,
    n.ntl_mean_2022,
    n.ntl_mean_2025,
    n.ntl_sum_2025,
    n.ntl_max_2025,
    n.ntl_growth_22_25_pct,
    n.ntl_source,
    t.cell_tower_count,
    t.cell_lte_count,
    t.cell_samples,
    t.cell_source,
    w.geom
FROM wards w
LEFT JOIN ward_demographics d ON d.ward_osm_id = w.osm_id
LEFT JOIN ward_connectivity c ON c.ward_osm_id = w.osm_id
LEFT JOIN ward_land_metrics l ON l.ward_osm_id = w.osm_id
LEFT JOIN ward_nightlights n ON n.ward_osm_id = w.osm_id
LEFT JOIN ward_telecom t ON t.ward_osm_id = w.osm_id;

CREATE OR REPLACE VIEW v_climate_monthly AS
SELECT
    cm.id,
    cm.station_id,
    cs.hub_name,
    cs.lat,
    cs.lng,
    cs.ward_osm_id,
    cm.year,
    cm.month,
    cm.temp_avg_c,
    cm.temp_max_c,
    cm.precip_mm,
    cm.rainy_days,
    cm.wind_max_kmh,
    cm.source
FROM climate_monthly cm
JOIN climate_stations cs ON cs.id = cm.station_id;

-- =====================================================================
-- 8. Vietnamese Metadata Comments (visible in DBeaver)
-- =====================================================================
COMMENT ON TABLE provinces IS 'Ranh giới hành chính cấp tỉnh (Tỉnh Ninh Bình sau sáp nhập 2025)';
COMMENT ON TABLE wards IS 'Bảng chiều lõi (Dimension): 129 xã/phường, thông tin hành chính, dân số chính thức & hình học';
COMMENT ON TABLE ward_demographics IS 'Quan hệ 1-1 với wards: nhân khẩu học WorldPop 100m, dự báo tăng trưởng R2025A (2020-2030) và sức mua Meta RWI';
COMMENT ON TABLE ward_connectivity IS 'Quan hệ 1-1 với wards: tốc độ mạng cố định/di động và chỉ số Digital Readiness (Ookla 2026-Q3)';
COMMENT ON TABLE ward_land_metrics IS 'Quan hệ 1-1 với wards: cơ cấu phủ đất ESA WorldCover 10m và diện tích KCN/thương mại Overture';
COMMENT ON TABLE ward_nightlights IS 'Quan hệ 1-1 với wards: bức xạ ánh sáng kinh tế đêm NASA VIIRS Black Marble (2022 vs 2025)';
COMMENT ON TABLE ward_telecom IS 'Quan hệ 1-1 với wards: mật độ trạm BTS, 4G/5G và lượt bắt sóng OpenCelliD (MCC 452)';
COMMENT ON TABLE pois IS 'Điểm tiện ích PoI (32.824 điểm từ OSM + Overture Maps 2026-12)';
COMMENT ON TABLE companies IS 'Doanh nghiệp có tọa độ và phân loại ngành nghề';
COMMENT ON TABLE rwi_grid IS 'Lưới điểm chỉ số giàu có tương đối Meta RWI (2,4 km)';
COMMENT ON TABLE connectivity_tiles IS 'Lưới ô tốc độ Internet Ookla Speedtest 2026-Q3 (~610m)';
COMMENT ON TABLE land_use_zones IS 'Vùng sử dụng đất Overture Maps 2026-12 (KCN, thương mại, giáo dục, y tế, công viên)';
COMMENT ON TABLE nightlights_grid IS 'Lưới bức xạ ánh sáng ban đêm NASA VIIRS VNP46A4 (~460m, 2022 & 2025)';
COMMENT ON TABLE cell_towers IS 'Vị trí trạm phát sóng di động OpenCelliD MCC 452 (Viettel, MobiFone, VinaPhone)';
COMMENT ON TABLE climate_stations IS 'Danh mục 4 cụm trạm thời tiết tham chiếu Open-Meteo ERA5';
COMMENT ON TABLE climate_monthly IS 'Chuỗi khí hậu theo tháng năm 2025 (nhiệt độ, lượng mưa, số ngày mưa, gió)';
COMMENT ON TABLE roads IS 'Mạng lưới đường phố & ngõ ngách (100.985 đoạn; giao không gian N-N với wards qua GIST)';
COMMENT ON TABLE buildings IS 'Dấu chân 1,39M tòa nhà 3D Microsoft ML + chiều cao vệ tinh Google 2.5D (giao không gian qua GIST)';
COMMENT ON VIEW v_wards_full IS 'View tổng hợp 61 cột (wards JOIN 5 bảng ward_*) phục vụ API & phân tích BI';
COMMENT ON VIEW v_climate_monthly IS 'View khí hậu đầy đủ (climate_monthly JOIN climate_stations)';
-- Internal Records extension (Kotler & Armstrong 17e, Chapter 4 â€” Internal Databases)
-- Connects company internal data (stores, sales/cost, inventory, CRM segments)
-- cleanly to the existing Ninh Binh Spatial Star Schema via wards(osm_id).
-- Privacy note: CRM stores only pseudonymized customer_code & segments (no raw phone/CCCD/email).
-- Idempotent migration: safe to run multiple times.

BEGIN;

CREATE TABLE IF NOT EXISTS internal_import_batches (
    id SERIAL PRIMARY KEY,
    dataset_type TEXT NOT NULL CHECK (dataset_type IN ('stores', 'sales', 'inventory', 'customers')),
    file_name TEXT,
    row_count INTEGER NOT NULL DEFAULT 0,
    matched_ward_count INTEGER NOT NULL DEFAULT 0,
    skipped_count INTEGER NOT NULL DEFAULT 0,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    notes TEXT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS internal_stores (
    id SERIAL PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES internal_import_batches(id) ON DELETE CASCADE,
    store_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    address TEXT,
    channel TEXT NOT NULL DEFAULT 'Cá»­a hÃ ng',
    area_m2 DOUBLE PRECISION,
    monthly_rent NUMERIC(15, 2) DEFAULT 0,
    opened_at DATE,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    ward_name_raw TEXT,
    geom GEOMETRY(Point, 4326)
);
CREATE INDEX IF NOT EXISTS idx_internal_stores_ward ON internal_stores (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_internal_stores_batch ON internal_stores (batch_id);
CREATE INDEX IF NOT EXISTS idx_internal_stores_geom ON internal_stores USING GIST (geom);

CREATE TABLE IF NOT EXISTS internal_sales_monthly (
    id SERIAL PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES internal_import_batches(id) ON DELETE CASCADE,
    store_id INTEGER REFERENCES internal_stores(id) ON DELETE SET NULL,
    store_code TEXT,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    ward_name_raw TEXT,
    period_month DATE NOT NULL,
    product_category TEXT NOT NULL DEFAULT 'Tá»•ng há»£p',
    orders_count INTEGER NOT NULL DEFAULT 0,
    revenue NUMERIC(16, 2) NOT NULL DEFAULT 0,
    cogs NUMERIC(16, 2) NOT NULL DEFAULT 0,
    marketing_cost NUMERIC(16, 2) NOT NULL DEFAULT 0,
    operating_cost NUMERIC(16, 2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_internal_sales_ward ON internal_sales_monthly (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_internal_sales_store ON internal_sales_monthly (store_id);
CREATE INDEX IF NOT EXISTS idx_internal_sales_period ON internal_sales_monthly (period_month);
CREATE INDEX IF NOT EXISTS idx_internal_sales_batch ON internal_sales_monthly (batch_id);

CREATE TABLE IF NOT EXISTS internal_inventory_monthly (
    id SERIAL PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES internal_import_batches(id) ON DELETE CASCADE,
    store_id INTEGER REFERENCES internal_stores(id) ON DELETE SET NULL,
    store_code TEXT,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    period_month DATE NOT NULL,
    product_category TEXT NOT NULL DEFAULT 'Tá»•ng há»£p',
    stock_qty INTEGER NOT NULL DEFAULT 0,
    stock_value NUMERIC(16, 2) NOT NULL DEFAULT 0,
    stockout_days INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_internal_inv_ward ON internal_inventory_monthly (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_internal_inv_store ON internal_inventory_monthly (store_id);
CREATE INDEX IF NOT EXISTS idx_internal_inv_period ON internal_inventory_monthly (period_month);
CREATE INDEX IF NOT EXISTS idx_internal_inv_batch ON internal_inventory_monthly (batch_id);

CREATE TABLE IF NOT EXISTS internal_customers (
    id SERIAL PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES internal_import_batches(id) ON DELETE CASCADE,
    customer_code TEXT NOT NULL UNIQUE,
    segment TEXT DEFAULT 'Phá»• thÃ´ng',
    acquired_channel TEXT DEFAULT 'Táº¡i cá»­a hÃ ng',
    first_order_at DATE,
    last_order_at DATE,
    total_orders INTEGER NOT NULL DEFAULT 0,
    total_spend NUMERIC(16, 2) NOT NULL DEFAULT 0,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    ward_name_raw TEXT
);
CREATE INDEX IF NOT EXISTS idx_internal_cust_ward ON internal_customers (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_internal_cust_batch ON internal_customers (batch_id);

-- View joining external market context (v_wards_full) with aggregated internal performance
CREATE OR REPLACE VIEW v_internal_vs_market AS
WITH st AS (
    SELECT ward_osm_id, COUNT(*)::int AS store_count,
           COALESCE(SUM(monthly_rent), 0)::double precision AS monthly_rent
    FROM internal_stores
    WHERE ward_osm_id IS NOT NULL
    GROUP BY ward_osm_id
),
sl AS (
    SELECT ward_osm_id,
           COALESCE(SUM(orders_count), 0)::int AS orders_count,
           COALESCE(SUM(revenue), 0)::double precision AS revenue,
           COALESCE(SUM(cogs), 0)::double precision AS cogs,
           COALESCE(SUM(marketing_cost), 0)::double precision AS marketing_cost,
           COALESCE(SUM(operating_cost), 0)::double precision AS operating_cost,
           COUNT(DISTINCT period_month)::int AS active_months
    FROM internal_sales_monthly
    WHERE ward_osm_id IS NOT NULL
    GROUP BY ward_osm_id
),
inv AS (
    SELECT ward_osm_id,
           COALESCE(SUM(stock_qty), 0)::int AS stock_qty,
           COALESCE(SUM(stock_value), 0)::double precision AS stock_value,
           COALESCE(SUM(stockout_days), 0)::int AS stockout_days
    FROM internal_inventory_monthly
    WHERE ward_osm_id IS NOT NULL
    GROUP BY ward_osm_id
),
cu AS (
    SELECT ward_osm_id,
           COUNT(*)::int AS customer_count,
           COALESCE(SUM(total_spend), 0)::double precision AS customer_spend,
           COALESCE(SUM(total_orders), 0)::int AS customer_orders
    FROM internal_customers
    WHERE ward_osm_id IS NOT NULL
    GROUP BY ward_osm_id
)
SELECT
    w.osm_id,
    w.name,
    w.unit_type,
    w.population,
    w.area_km2,
    w.poi_count,
    w.company_count,
    w.rwi_mean,
    w.digital_score,
    w.ntl_mean_2025,
    w.ntl_growth_22_25_pct,
    COALESCE(st.store_count, 0)::int AS store_count,
    COALESCE(st.monthly_rent, 0)::double precision AS monthly_rent,
    COALESCE(sl.orders_count, 0)::int AS orders_count,
    COALESCE(sl.revenue, 0)::double precision AS revenue,
    COALESCE(sl.cogs, 0)::double precision AS cogs,
    COALESCE(sl.marketing_cost, 0)::double precision AS marketing_cost,
    COALESCE(sl.operating_cost, 0)::double precision AS operating_cost,
    (COALESCE(sl.revenue, 0) - COALESCE(sl.cogs, 0))::double precision AS gross_profit,
    (COALESCE(sl.revenue, 0) - COALESCE(sl.cogs, 0) - COALESCE(sl.marketing_cost, 0) - COALESCE(sl.operating_cost, 0))::double precision AS net_profit,
    CASE WHEN COALESCE(sl.revenue, 0) > 0
         THEN ROUND(((sl.revenue - sl.cogs) / sl.revenue * 100)::numeric, 1)::double precision
         ELSE 0 END AS gross_margin_pct,
    CASE WHEN COALESCE(sl.marketing_cost, 0) > 0
         THEN ROUND((sl.revenue / sl.marketing_cost)::numeric, 2)::double precision
         ELSE 0 END AS roas,
    CASE WHEN w.population > 0
         THEN ROUND((COALESCE(sl.revenue, 0) / w.population * 10000)::numeric, 0)::double precision
         ELSE 0 END AS revenue_per_10k_pop,
    COALESCE(inv.stock_qty, 0)::int AS stock_qty,
    COALESCE(inv.stock_value, 0)::double precision AS stock_value,
    COALESCE(inv.stockout_days, 0)::int AS stockout_days,
    COALESCE(cu.customer_count, 0)::int AS customer_count,
    COALESCE(cu.customer_spend, 0)::double precision AS customer_spend,
    CASE WHEN COALESCE(cu.customer_count, 0) > 0
         THEN ROUND((cu.customer_spend / cu.customer_count)::numeric, 0)::double precision
         ELSE 0 END AS avg_ltv
FROM v_wards_full w
LEFT JOIN st ON st.ward_osm_id = w.osm_id
LEFT JOIN sl ON sl.ward_osm_id = w.osm_id
LEFT JOIN inv ON inv.ward_osm_id = w.osm_id
LEFT JOIN cu ON cu.ward_osm_id = w.osm_id;

COMMENT ON TABLE internal_import_batches IS 'Quáº£n lÃ½ cÃ¡c Ä‘á»£t import dá»¯ liá»‡u ná»™i bá»™ (há»— trá»£ gáº¯n cá» is_demo vÃ  rollback theo Ä‘á»£t)';
COMMENT ON TABLE internal_stores IS 'Danh sÃ¡ch cá»­a hÃ ng / Ä‘iá»ƒm bÃ¡n / kho ná»™i bá»™ doanh nghiá»‡p (FK wards)';
COMMENT ON TABLE internal_sales_monthly IS 'Doanh thu, Ä‘Æ¡n hÃ ng, giÃ¡ vá»‘n, chi phÃ­ marketing & váº­n hÃ nh theo thÃ¡ng (FK wards, stores)';
COMMENT ON TABLE internal_inventory_monthly IS 'Tá»“n kho vÃ  sá»‘ ngÃ y Ä‘á»©t hÃ ng theo thÃ¡ng & nhÃ³m sáº£n pháº©m (FK wards, stores)';
COMMENT ON TABLE internal_customers IS 'CRM khÃ¡ch hÃ ng áº©n danh (phÃ¢n khÃºc, kÃªnh thu hÃºt, sá»‘ Ä‘Æ¡n, tá»•ng chi tiÃªu; khÃ´ng lÆ°u SÄT/CCCD)';
COMMENT ON VIEW v_internal_vs_market IS 'So sÃ¡nh hiá»‡u quáº£ ná»™i bá»™ doanh nghiá»‡p vá»›i tiá»m nÄƒng thá»‹ trÆ°á»ng ngoÃ i trÃªn 129 xÃ£/phÆ°á»ng';

COMMIT;
