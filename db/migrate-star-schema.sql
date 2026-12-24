-- Atomic migration: Refactor ninhbinh_mr into a textbook Spatial Star Schema
-- Zero data loss: splits enriched columns off wards into 5 1-1 domain tables,
-- normalizes climate_stations + climate_monthly, adds formal FOREIGN KEYs,
-- ensures all GIST/B-tree indexes, creates v_wards_full & v_climate_monthly views,
-- and adds Vietnamese COMMENT metadata for DBeaver ERD inspection.

BEGIN;

-- 1. Link wards -> provinces via province_osm_id
ALTER TABLE wards ADD COLUMN IF NOT EXISTS province_osm_id BIGINT;
UPDATE wards SET province_osm_id = (SELECT osm_id FROM provinces ORDER BY id LIMIT 1)
WHERE province_osm_id IS NULL;
ALTER TABLE wards ALTER COLUMN province_osm_id SET NOT NULL;

-- 2. Create 5 clean 1-to-1 domain extension tables linked to wards(osm_id)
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

-- 3. Populate domain tables from existing wards columns (idempotent)
INSERT INTO ward_demographics (
    ward_osm_id, rwi_mean, rwi_min, rwi_max, rwi_count,
    pop_children_0_5, pop_youth_15_24, pop_elderly_60p, pop_men, pop_women, pop_women_15_49, demo_source,
    wp_pop_2020, wp_pop_2025, wp_pop_2030, pop_growth_20_25_pct, pop_growth_25_30_pct, wp_growth_source
)
SELECT
    osm_id, rwi_mean, rwi_min, rwi_max, rwi_count,
    pop_children_0_5, pop_youth_15_24, pop_elderly_60p, pop_men, pop_women, pop_women_15_49, demo_source,
    wp_pop_2020, wp_pop_2025, wp_pop_2030, pop_growth_20_25_pct, pop_growth_25_30_pct, wp_growth_source
FROM wards
ON CONFLICT (ward_osm_id) DO NOTHING;

INSERT INTO ward_connectivity (
    ward_osm_id, mobile_dl_mbps, mobile_ul_mbps, mobile_lat_ms, mobile_tests,
    fixed_dl_mbps, fixed_ul_mbps, fixed_lat_ms, fixed_tests, digital_score, connectivity_source
)
SELECT
    osm_id, mobile_dl_mbps, mobile_ul_mbps, mobile_lat_ms, mobile_tests,
    fixed_dl_mbps, fixed_ul_mbps, fixed_lat_ms, fixed_tests, digital_score, connectivity_source
FROM wards
ON CONFLICT (ward_osm_id) DO NOTHING;

INSERT INTO ward_land_metrics (
    ward_osm_id, industrial_area_ha, commercial_area_ha, industrial_zone_count,
    lc_built_pct, lc_crop_pct, lc_tree_pct, lc_water_pct, lc_grass_pct, lc_wetland_pct, landcover_source
)
SELECT
    osm_id, industrial_area_ha, commercial_area_ha, industrial_zone_count,
    lc_built_pct, lc_crop_pct, lc_tree_pct, lc_water_pct, lc_grass_pct, lc_wetland_pct, landcover_source
FROM wards
ON CONFLICT (ward_osm_id) DO NOTHING;

INSERT INTO ward_nightlights (
    ward_osm_id, ntl_mean_2022, ntl_mean_2025, ntl_sum_2025, ntl_max_2025, ntl_growth_22_25_pct, ntl_source
)
SELECT
    osm_id, ntl_mean_2022, ntl_mean_2025, ntl_sum_2025, ntl_max_2025, ntl_growth_22_25_pct, ntl_source
FROM wards
ON CONFLICT (ward_osm_id) DO NOTHING;

INSERT INTO ward_telecom (
    ward_osm_id, cell_tower_count, cell_lte_count, cell_samples, cell_source
)
SELECT
    osm_id, cell_tower_count, cell_lte_count, cell_samples, cell_source
FROM wards
ON CONFLICT (ward_osm_id) DO NOTHING;

-- 4. Normalize climate_stations + climate_monthly
CREATE TABLE IF NOT EXISTS climate_stations (
    id SERIAL PRIMARY KEY,
    hub_name TEXT UNIQUE NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    geom GEOMETRY(Point, 4326) NOT NULL
);

INSERT INTO climate_stations (hub_name, lat, lng, ward_osm_id, geom)
SELECT DISTINCT
    cm.hub_name,
    cm.lat,
    cm.lng,
    (SELECT w.osm_id FROM wards w ORDER BY ST_Intersects(w.geom, ST_SetSRID(ST_MakePoint(cm.lng, cm.lat), 4326)) DESC, w.geom <-> ST_SetSRID(ST_MakePoint(cm.lng, cm.lat), 4326) LIMIT 1),
    ST_SetSRID(ST_MakePoint(cm.lng, cm.lat), 4326)
FROM climate_monthly cm
ON CONFLICT (hub_name) DO NOTHING;

ALTER TABLE climate_monthly ADD COLUMN IF NOT EXISTS station_id INTEGER REFERENCES climate_stations(id) ON DELETE CASCADE;
UPDATE climate_monthly cm SET station_id = cs.id
FROM climate_stations cs
WHERE cm.hub_name = cs.hub_name AND cm.station_id IS NULL;
ALTER TABLE climate_monthly ALTER COLUMN station_id SET NOT NULL;

ALTER TABLE climate_monthly
    DROP COLUMN IF EXISTS hub_name,
    DROP COLUMN IF EXISTS lat,
    DROP COLUMN IF EXISTS lng;

ALTER TABLE climate_monthly DROP CONSTRAINT IF EXISTS uq_climate_station_month;
ALTER TABLE climate_monthly ADD CONSTRAINT uq_climate_station_month UNIQUE (station_id, year, month);

-- 5. Trim migrated enrichment columns off core wards table (leaving 15 crisp columns)
ALTER TABLE wards
    DROP COLUMN IF EXISTS rwi_mean,
    DROP COLUMN IF EXISTS rwi_min,
    DROP COLUMN IF EXISTS rwi_max,
    DROP COLUMN IF EXISTS rwi_count,
    DROP COLUMN IF EXISTS pop_children_0_5,
    DROP COLUMN IF EXISTS pop_youth_15_24,
    DROP COLUMN IF EXISTS pop_elderly_60p,
    DROP COLUMN IF EXISTS pop_men,
    DROP COLUMN IF EXISTS pop_women,
    DROP COLUMN IF EXISTS pop_women_15_49,
    DROP COLUMN IF EXISTS demo_source,
    DROP COLUMN IF EXISTS wp_pop_2020,
    DROP COLUMN IF EXISTS wp_pop_2025,
    DROP COLUMN IF EXISTS wp_pop_2030,
    DROP COLUMN IF EXISTS pop_growth_20_25_pct,
    DROP COLUMN IF EXISTS pop_growth_25_30_pct,
    DROP COLUMN IF EXISTS wp_growth_source,
    DROP COLUMN IF EXISTS mobile_dl_mbps,
    DROP COLUMN IF EXISTS mobile_ul_mbps,
    DROP COLUMN IF EXISTS mobile_lat_ms,
    DROP COLUMN IF EXISTS mobile_tests,
    DROP COLUMN IF EXISTS fixed_dl_mbps,
    DROP COLUMN IF EXISTS fixed_ul_mbps,
    DROP COLUMN IF EXISTS fixed_lat_ms,
    DROP COLUMN IF EXISTS fixed_tests,
    DROP COLUMN IF EXISTS digital_score,
    DROP COLUMN IF EXISTS connectivity_source,
    DROP COLUMN IF EXISTS industrial_area_ha,
    DROP COLUMN IF EXISTS commercial_area_ha,
    DROP COLUMN IF EXISTS industrial_zone_count,
    DROP COLUMN IF EXISTS lc_built_pct,
    DROP COLUMN IF EXISTS lc_crop_pct,
    DROP COLUMN IF EXISTS lc_tree_pct,
    DROP COLUMN IF EXISTS lc_water_pct,
    DROP COLUMN IF EXISTS lc_grass_pct,
    DROP COLUMN IF EXISTS lc_wetland_pct,
    DROP COLUMN IF EXISTS landcover_source,
    DROP COLUMN IF EXISTS ntl_mean_2022,
    DROP COLUMN IF EXISTS ntl_mean_2025,
    DROP COLUMN IF EXISTS ntl_sum_2025,
    DROP COLUMN IF EXISTS ntl_max_2025,
    DROP COLUMN IF EXISTS ntl_growth_22_25_pct,
    DROP COLUMN IF EXISTS ntl_source,
    DROP COLUMN IF EXISTS cell_tower_count,
    DROP COLUMN IF EXISTS cell_lte_count,
    DROP COLUMN IF EXISTS cell_samples,
    DROP COLUMN IF EXISTS cell_source;

-- 6. Add formal FOREIGN KEY constraints for referential integrity & DBeaver ER Diagram
ALTER TABLE wards DROP CONSTRAINT IF EXISTS fk_wards_province;
ALTER TABLE wards ADD CONSTRAINT fk_wards_province
    FOREIGN KEY (province_osm_id) REFERENCES provinces(osm_id) ON DELETE RESTRICT;

ALTER TABLE pois DROP CONSTRAINT IF EXISTS fk_pois_ward;
ALTER TABLE pois ADD CONSTRAINT fk_pois_ward
    FOREIGN KEY (ward_osm_id) REFERENCES wards(osm_id) ON DELETE SET NULL;

ALTER TABLE companies DROP CONSTRAINT IF EXISTS fk_companies_ward;
ALTER TABLE companies ADD CONSTRAINT fk_companies_ward
    FOREIGN KEY (ward_osm_id) REFERENCES wards(osm_id) ON DELETE SET NULL;

ALTER TABLE rwi_grid DROP CONSTRAINT IF EXISTS fk_rwi_grid_ward;
ALTER TABLE rwi_grid ADD CONSTRAINT fk_rwi_grid_ward
    FOREIGN KEY (ward_osm_id) REFERENCES wards(osm_id) ON DELETE SET NULL;

ALTER TABLE connectivity_tiles DROP CONSTRAINT IF EXISTS fk_connectivity_ward;
ALTER TABLE connectivity_tiles ADD CONSTRAINT fk_connectivity_ward
    FOREIGN KEY (ward_osm_id) REFERENCES wards(osm_id) ON DELETE SET NULL;

ALTER TABLE land_use_zones DROP CONSTRAINT IF EXISTS fk_landuse_ward;
ALTER TABLE land_use_zones ADD CONSTRAINT fk_landuse_ward
    FOREIGN KEY (ward_osm_id) REFERENCES wards(osm_id) ON DELETE SET NULL;

ALTER TABLE nightlights_grid DROP CONSTRAINT IF EXISTS fk_nightlights_ward;
ALTER TABLE nightlights_grid ADD CONSTRAINT fk_nightlights_ward
    FOREIGN KEY (ward_osm_id) REFERENCES wards(osm_id) ON DELETE SET NULL;

ALTER TABLE cell_towers DROP CONSTRAINT IF EXISTS fk_cell_towers_ward;
ALTER TABLE cell_towers ADD CONSTRAINT fk_cell_towers_ward
    FOREIGN KEY (ward_osm_id) REFERENCES wards(osm_id) ON DELETE SET NULL;

-- 7. Ensure all spatial & relational indexes exist
CREATE INDEX IF NOT EXISTS idx_wards_province ON wards (province_osm_id);
CREATE INDEX IF NOT EXISTS idx_conn_ward ON connectivity_tiles (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_landuse_ward ON land_use_zones (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_ntl_ward ON nightlights_grid (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_cell_ward ON cell_towers (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_climate_stations_geom ON climate_stations USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_climate_stations_ward ON climate_stations (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_climate_monthly_station ON climate_monthly (station_id);

-- 8. Unified analytical views for fast backend queries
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

-- 9. Vietnamese metadata comments visible in DBeaver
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

COMMIT;
