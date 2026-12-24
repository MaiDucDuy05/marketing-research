import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';
const csvPath = path.resolve('..', 'data', 'raw', 'opencellid', '452.csv');

const CARRIER_BY_MNC = {
  1: 'MobiFone',
  2: 'VinaPhone',
  4: 'Viettel',
  5: 'Vietnamobile',
  7: 'Gmobile',
  8: 'I-Telecom',
  9: 'Wintel',
};

const pool = new pg.Pool({ connectionString: DATABASE_URL });

async function main() {
  const client = await pool.connect();
  try {
    await client.query(`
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
        ward_osm_id BIGINT,
        source TEXT DEFAULT 'OpenCelliD (MCC 452)',
        geom GEOMETRY(Point, 4326) NOT NULL
      );
      TRUNCATE cell_towers RESTART IDENTITY;

      ALTER TABLE wards ADD COLUMN IF NOT EXISTS cell_tower_count INTEGER DEFAULT 0;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS cell_lte_count INTEGER DEFAULT 0;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS cell_samples INTEGER DEFAULT 0;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS cell_source TEXT;
    `);

    const lines = fs.readFileSync(csvPath, 'utf8').trim().split(/\r?\n/);
    const rows = [];
    for (const line of lines) {
      const p = line.split(',');
      if (p.length < 13) continue;
      const radio = p[0];
      if (!['GSM', 'UMTS', 'LTE', 'NR', 'CDMA'].includes(radio)) continue;
      const mcc = Number(p[1]);
      const mnc = Number(p[2]);
      const area = Number(p[3]) || null;
      const cellId = Number(p[4]) || null;
      const lon = Number(p[6]);
      const lat = Number(p[7]);
      const rangeM = Number(p[8]) || 0;
      const samples = Number(p[9]) || 0;
      const updatedEpoch = Number(p[12]) || 0;
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      if (lon < 105.53 || lon > 106.59 || lat < 19.86 || lat > 20.71) continue;
      rows.push({
        radio,
        mcc,
        mnc,
        carrier: CARRIER_BY_MNC[mnc] || `MNC ${mnc}`,
        area,
        cellId,
        rangeM,
        samples,
        updatedIso: updatedEpoch > 0 ? new Date(updatedEpoch * 1000).toISOString() : null,
        lon,
        lat,
      });
    }
    console.log(`Parsed ${rows.length} MCC 452 cell towers in Ninh Bình bbox.`);

    const res = await client.query(
      `
      WITH inp AS (
        SELECT
          unnest($1::text[]) AS radio,
          unnest($2::int[]) AS mcc,
          unnest($3::int[]) AS mnc,
          unnest($4::text[]) AS carrier,
          unnest($5::int[]) AS area,
          unnest($6::bigint[]) AS cell_id,
          unnest($7::int[]) AS range_m,
          unnest($8::int[]) AS samples,
          unnest($9::timestamptz[]) AS updated_at,
          ST_SetSRID(ST_MakePoint(unnest($10::double precision[]), unnest($11::double precision[])), 4326) AS geom
      ),
      prov AS (SELECT geom FROM provinces LIMIT 1)
      INSERT INTO cell_towers
        (radio, mcc, mnc, carrier, area, cell_id, range_m, samples, updated_at, geom)
      SELECT inp.radio, inp.mcc, inp.mnc, inp.carrier, inp.area, inp.cell_id, inp.range_m, inp.samples, inp.updated_at, inp.geom
      FROM inp, prov p
      WHERE ST_Intersects(p.geom, inp.geom);
      `,
      [
        rows.map((r) => r.radio),
        rows.map((r) => r.mcc),
        rows.map((r) => r.mnc),
        rows.map((r) => r.carrier),
        rows.map((r) => r.area),
        rows.map((r) => r.cellId),
        rows.map((r) => r.rangeM),
        rows.map((r) => r.samples),
        rows.map((r) => r.updatedIso),
        rows.map((r) => r.lon),
        rows.map((r) => r.lat),
      ]
    );

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_cell_geom ON cell_towers USING GIST (geom);
      CREATE INDEX IF NOT EXISTS idx_cell_carrier ON cell_towers (carrier);
      CREATE INDEX IF NOT EXISTS idx_cell_radio ON cell_towers (radio);

      UPDATE cell_towers c SET ward_osm_id = w.osm_id
      FROM wards w WHERE ST_Intersects(c.geom, w.geom);

      UPDATE wards SET
        cell_tower_count = 0, cell_lte_count = 0, cell_samples = 0,
        cell_source = 'OpenCelliD (MCC 452)';

      UPDATE wards w SET
        cell_tower_count = sub.total_cnt,
        cell_lte_count = sub.lte_cnt,
        cell_samples = sub.samples_sum
      FROM (
        SELECT ward_osm_id,
          COUNT(*)::int AS total_cnt,
          COUNT(*) FILTER (WHERE radio IN ('LTE', 'NR'))::int AS lte_cnt,
          COALESCE(SUM(samples), 0)::int AS samples_sum
        FROM cell_towers
        WHERE ward_osm_id IS NOT NULL
        GROUP BY ward_osm_id
      ) sub
      WHERE w.osm_id = sub.ward_osm_id;
    `);

    const byCarrier = await client.query(`
      SELECT carrier, COUNT(*)::int AS towers,
        COUNT(*) FILTER (WHERE radio IN ('LTE', 'NR'))::int AS lte_5g,
        COALESCE(SUM(samples), 0)::int AS samples
      FROM cell_towers GROUP BY carrier ORDER BY towers DESC;
    `);
    const byRadio = await client.query(`
      SELECT radio, COUNT(*)::int AS towers FROM cell_towers GROUP BY radio ORDER BY towers DESC;
    `);
    const topWards = await client.query(`
      SELECT name, unit_type, cell_tower_count, cell_lte_count, cell_samples
      FROM wards ORDER BY cell_tower_count DESC, cell_samples DESC LIMIT 6;
    `);
    console.log(`Inserted ${res.rowCount} cell towers inside Ninh Bình.`);
    console.log('By carrier:', byCarrier.rows);
    console.log('By radio:', byRadio.rows);
    console.log('Top 6 wards:', topWards.rows);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
