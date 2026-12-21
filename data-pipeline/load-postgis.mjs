import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';

const rawDir = path.resolve('..', 'data', 'raw');
const processedDir = path.resolve('..', 'data', 'processed');

const pool = new pg.Pool({ connectionString: DATABASE_URL });

async function main() {
  const client = await pool.connect();
  try {
    console.log('Connected to PostGIS. Truncating existing tables...');
    await client.query('TRUNCATE provinces, wards, roads, pois, companies RESTART IDENTITY;');

    // 1. Province
    const prov = JSON.parse(fs.readFileSync(path.join(rawDir, 'ninhbinh_province.geojson'), 'utf8'));
    await client.query(
      `INSERT INTO provinces (osm_id, name, name_en, geom)
       VALUES ($1, $2, $3, ST_Multi(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($4), 4326))))`,
      [prov.properties.osm_id, prov.properties.name, prov.properties.name_en, JSON.stringify(prov.geometry)]
    );
    console.log('Loaded province:', prov.properties.name);

    // 2. Wards
    const wardsFC = JSON.parse(fs.readFileSync(path.join(processedDir, 'ninhbinh_wards.geojson'), 'utf8'));
    for (const f of wardsFC.features) {
      const p = f.properties;
      await client.query(
        `INSERT INTO wards (osm_id, name, name_en, unit_type, population, area_km2, population_density, pop_source, geom)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, ST_Multi(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($9), 4326))))`,
        [
          p.osm_id,
          p.name,
          p.name_en,
          p.unit_type,
          p.population,
          p.area_km2,
          p.population_density,
          p.pop_source,
          JSON.stringify(f.geometry),
        ]
      );
    }
    console.log(`Loaded ${wardsFC.features.length} wards.`);

    // 3. Roads (batch insert from NDJSON)
    console.log('Loading roads...');
    let roadBatch = [];
    let roadTotal = 0;
    const flushRoads = async () => {
      if (roadBatch.length === 0) return;
      const values = [];
      const params = [];
      let idx = 1;
      for (const r of roadBatch) {
        values.push(
          `($${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, ST_SetSRID(ST_GeomFromGeoJSON($${idx++}), 4326))`
        );
        params.push(
          r.properties.osm_id,
          r.properties.name,
          r.properties.highway,
          r.properties.road_class,
          r.properties.oneway,
          r.properties.surface,
          r.properties.lanes != null ? Math.round(Number(r.properties.lanes)) || null : null,
          JSON.stringify(r.geometry)
        );
      }
      await client.query(
        `INSERT INTO roads (osm_id, name, highway, road_class, oneway, surface, lanes, geom) VALUES ${values.join(',')}`,
        params
      );
      roadTotal += roadBatch.length;
      roadBatch = [];
    };

    const roadRL = readline.createInterface({
      input: fs.createReadStream(path.join(rawDir, 'ninhbinh_roads.ndjson')),
      crlfDelay: Infinity,
    });
    for await (const line of roadRL) {
      if (!line.trim()) continue;
      roadBatch.push(JSON.parse(line));
      if (roadBatch.length >= 2000) await flushRoads();
    }
    await flushRoads();
    const delRoads = await client.query(
      `DELETE FROM roads WHERE NOT ST_Intersects(geom, (SELECT geom FROM provinces LIMIT 1));`
    );
    console.log(`Loaded ${roadTotal} roads; pruned ${delRoads.rowCount} outside province.`);

    // 4. PoIs (batch insert from NDJSON)
    console.log('Loading PoIs...');
    let poiBatch = [];
    let poiTotal = 0;
    const flushPois = async () => {
      if (poiBatch.length === 0) return;
      const values = [];
      const params = [];
      let idx = 1;
      for (const p of poiBatch) {
        values.push(
          `($${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, ST_SetSRID(ST_GeomFromGeoJSON($${idx++}), 4326))`
        );
        params.push(
          p.properties.osm_id,
          p.properties.osm_type,
          p.properties.name,
          p.properties.category,
          p.properties.subcategory,
          p.properties.phone,
          p.properties.website,
          p.properties.address,
          JSON.stringify(p.geometry)
        );
      }
      await client.query(
        `INSERT INTO pois (osm_id, osm_type, name, category, subcategory, phone, website, address, geom) VALUES ${values.join(',')}`,
        params
      );
      poiTotal += poiBatch.length;
      poiBatch = [];
    };

    const poiRL = readline.createInterface({
      input: fs.createReadStream(path.join(rawDir, 'ninhbinh_pois.ndjson')),
      crlfDelay: Infinity,
    });
    for await (const line of poiRL) {
      if (!line.trim()) continue;
      poiBatch.push(JSON.parse(line));
      if (poiBatch.length >= 2000) await flushPois();
    }
    await flushPois();
    const delPois = await client.query(
      `DELETE FROM pois WHERE NOT ST_Intersects(geom, (SELECT geom FROM provinces LIMIT 1));`
    );
    console.log(`Loaded ${poiTotal} PoIs; pruned ${delPois.rowCount} outside province.`);

    // Spatial join ward_osm_id onto PoIs
    await client.query(
      `UPDATE pois p SET ward_osm_id = w.osm_id
       FROM wards w WHERE ST_Intersects(p.geom, w.geom);`
    );

    // 5. Companies
    const compFC = JSON.parse(fs.readFileSync(path.join(processedDir, 'ninhbinh_companies.geojson'), 'utf8'));
    for (const f of compFC.features) {
      const p = f.properties;
      await client.query(
        `INSERT INTO companies (tax_code, name, name_en, address, industry, industry_detail, company_type, founded_year, employees, capital_usd, phone, email, website, ward_osm_id, ward_name, geocode_precision, source, geom)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, ST_SetSRID(ST_GeomFromGeoJSON($18), 4326))`,
        [
          p.tax_code,
          p.name,
          p.name_en,
          p.address,
          p.industry,
          p.industry_detail,
          p.company_type,
          p.founded_year,
          p.employees,
          p.capital_usd,
          p.phone,
          p.email,
          p.website,
          p.ward_osm_id,
          p.ward_name,
          p.geocode_precision,
          p.source,
          JSON.stringify(f.geometry),
        ]
      );
    }
    await client.query(
      `UPDATE companies c SET ward_osm_id = w.osm_id, ward_name = w.name
       FROM wards w WHERE c.ward_osm_id IS NULL AND ST_Intersects(c.geom, w.geom);`
    );
    console.log(`Loaded ${compFC.features.length} companies.`);

    // 6. Update aggregated ward stats
    await client.query(`
      UPDATE wards w SET
        poi_count = COALESCE((SELECT COUNT(*) FROM pois p WHERE p.ward_osm_id = w.osm_id), 0),
        company_count = COALESCE((SELECT COUNT(*) FROM companies c WHERE c.ward_osm_id = w.osm_id), 0),
        road_count = COALESCE((SELECT COUNT(*) FROM roads r WHERE ST_Intersects(r.geom, w.geom)), 0);
    `);
    await client.query('ANALYZE;');
    console.log('Updated ward spatial aggregates and ANALYZE complete!');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
