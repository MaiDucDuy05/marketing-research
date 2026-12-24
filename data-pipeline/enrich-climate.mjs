import path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';

const HUBS = [
  { name: 'Phủ Lý (Bắc)', lat: 20.545, lng: 105.913 },
  { name: 'Hoa Lư (Trung tâm)', lat: 20.253, lng: 105.975 },
  { name: 'Nam Định (Đông)', lat: 20.427, lng: 106.168 },
  { name: 'Giao Thủy (Ven biển)', lat: 20.245, lng: 106.453 },
];

const pool = new pg.Pool({ connectionString: DATABASE_URL });

async function main() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS climate_monthly (
        id SERIAL PRIMARY KEY,
        hub_name TEXT NOT NULL,
        year INTEGER NOT NULL,
        month INTEGER NOT NULL,
        temp_avg_c DOUBLE PRECISION,
        temp_max_c DOUBLE PRECISION,
        precip_mm DOUBLE PRECISION,
        rainy_days INTEGER,
        wind_max_kmh DOUBLE PRECISION,
        lat DOUBLE PRECISION,
        lng DOUBLE PRECISION,
        source TEXT DEFAULT 'Open-Meteo Historical Archive (ERA5)'
      );
      TRUNCATE climate_monthly RESTART IDENTITY;
    `);

    for (const hub of HUBS) {
      const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${hub.lat}&longitude=${hub.lng}&start_date=2025-01-01&end_date=2025-12-31&daily=temperature_2m_mean,temperature_2m_max,precipitation_sum,wind_speed_10m_max&timezone=Asia%2FBangkok`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Open-Meteo ${hub.name}: HTTP ${res.status}`);
      const json = await res.json();
      const d = json.daily;
      const buckets = Array.from({ length: 12 }, () => ({
        tSum: 0, tCnt: 0, tMax: -999, pSum: 0, rainy: 0, wMax: 0,
      }));
      for (let i = 0; i < d.time.length; i++) {
        const m = Number(d.time[i].slice(5, 7)) - 1;
        const b = buckets[m];
        const tMean = d.temperature_2m_mean[i];
        const tMax = d.temperature_2m_max[i];
        const p = d.precipitation_sum[i] ?? 0;
        const w = d.wind_speed_10m_max[i] ?? 0;
        if (tMean != null) { b.tSum += tMean; b.tCnt++; }
        if (tMax != null && tMax > b.tMax) b.tMax = tMax;
        b.pSum += p;
        if (p >= 1.0) b.rainy++;
        if (w > b.wMax) b.wMax = w;
      }
      for (let m = 0; m < 12; m++) {
        const b = buckets[m];
        await client.query(
          `
          INSERT INTO climate_monthly
            (hub_name, year, month, temp_avg_c, temp_max_c, precip_mm, rainy_days, wind_max_kmh, lat, lng)
          VALUES ($1, 2025, $2, $3, $4, $5, $6, $7, $8, $9);
          `,
          [
            hub.name,
            m + 1,
            b.tCnt ? Number((b.tSum / b.tCnt).toFixed(1)) : null,
            b.tMax > -900 ? Number(b.tMax.toFixed(1)) : null,
            Number(b.pSum.toFixed(1)),
            b.rainy,
            Number(b.wMax.toFixed(1)),
            hub.lat,
            hub.lng,
          ]
        );
      }
      const totalRain = buckets.reduce((s, b) => s + b.pSum, 0);
      console.log(`Loaded 12 months for ${hub.name}: total rain ${totalRain.toFixed(0)} mm`);
    }
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
