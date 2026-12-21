CREATE EXTENSION IF NOT EXISTS postgis;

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
    name TEXT NOT NULL,
    name_en TEXT,
    unit_type TEXT,
    population INTEGER,
    area_km2 DOUBLE PRECISION,
    population_density INTEGER,
    pop_source TEXT,
    poi_count INTEGER DEFAULT 0,
    company_count INTEGER DEFAULT 0,
    road_count INTEGER DEFAULT 0,
    geom GEOMETRY(MultiPolygon, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS roads (
    id BIGSERIAL PRIMARY KEY,
    osm_id BIGINT,
    name TEXT,
    highway TEXT,
    road_class TEXT,
    oneway TEXT,
    surface TEXT,
    lanes INTEGER,
    geom GEOMETRY(LineString, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS pois (
    id BIGSERIAL PRIMARY KEY,
    osm_id BIGINT,
    osm_type TEXT,
    name TEXT,
    category TEXT,
    subcategory TEXT,
    phone TEXT,
    website TEXT,
    address TEXT,
    ward_osm_id BIGINT,
    geom GEOMETRY(Point, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
    id SERIAL PRIMARY KEY,
    tax_code TEXT,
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
    ward_osm_id BIGINT,
    ward_name TEXT,
    geocode_precision TEXT,
    source TEXT,
    geom GEOMETRY(Point, 4326) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_provinces_geom ON provinces USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_wards_geom ON wards USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_roads_geom ON roads USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_roads_geom_3857 ON roads USING GIST (ST_Transform(geom, 3857));
CREATE INDEX IF NOT EXISTS idx_roads_class ON roads (road_class);
CREATE INDEX IF NOT EXISTS idx_pois_geom ON pois USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_pois_geom_3857 ON pois USING GIST (ST_Transform(geom, 3857));
CREATE INDEX IF NOT EXISTS idx_pois_category ON pois (category);
CREATE INDEX IF NOT EXISTS idx_pois_ward ON pois (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_companies_geom ON companies USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_companies_industry ON companies (industry);
CREATE INDEX IF NOT EXISTS idx_companies_ward ON companies (ward_osm_id);
