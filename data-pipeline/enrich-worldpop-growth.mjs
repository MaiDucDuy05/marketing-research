import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { fromArrayBuffer } from 'geotiff';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';
const BBOX = [105.53, 19.86, 106.59, 20.71];
const dir = path.resolve('..', 'data', 'raw', 'worldpop_r2025a');
const YEARS = [2020, 2025, 2030];

function rasterizeWardMask(wards, width, height, minX, minY, maxX, maxY) {
  const mask = new Int16Array(width * height);
  mask.fill(-1);
  const dx = (maxX - minX) / width;
  const dy = (maxY - minY) / height;

  for (let wi = 0; wi < wards.length; wi++) {
    const geom = wards[wi].geom;
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
    for (const poly of polys) {
      let pMinY = Infinity, pMaxY = -Infinity;
      for (const [, lat] of poly[0]) {
        if (lat < pMinY) pMinY = lat;
        if (lat > pMaxY) pMaxY = lat;
      }
      const rowStart = Math.max(0, Math.floor((maxY - pMaxY) / dy));
      const rowEnd = Math.min(height - 1, Math.ceil((maxY - pMinY) / dy));
      for (let row = rowStart; row <= rowEnd; row++) {
        const py = maxY - (row + 0.5) * dy;
        const xIntersects = [];
        for (const ring of poly) {
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [xi, yi] = ring[i];
            const [xj, yj] = ring[j];
            if ((yi > py) !== (yj > py)) {
              xIntersects.push(xi + ((py - yi) * (xj - xi)) / (yj - yi));
            }
          }
        }
        if (xIntersects.length < 2) continue;
        xIntersects.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xIntersects.length; k += 2) {
          const c0 = Math.max(0, Math.ceil((xIntersects[k] - minX) / dx - 0.5));
          const c1 = Math.min(width - 1, Math.floor((xIntersects[k + 1] - minX) / dx - 0.5));
          const baseIdx = row * width;
          for (let col = c0; col <= c1; col++) mask[baseIdx + col] = wi;
        }
      }
    }
  }
  return mask;
}

const pool = new pg.Pool({ connectionString: DATABASE_URL });

async function main() {
  const client = await pool.connect();
  try {
    await client.query(`
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS wp_pop_2020 INTEGER;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS wp_pop_2025 INTEGER;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS wp_pop_2030 INTEGER;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS pop_growth_20_25_pct DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS pop_growth_25_30_pct DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS wp_growth_source TEXT;
    `);

    const wards = (
      await client.query(`SELECT osm_id, name, ST_AsGeoJSON(geom)::jsonb AS geom FROM wards ORDER BY osm_id;`)
    ).rows;
    console.log(`Loaded ${wards.length} wards.`);

    let mask = null;
    let win = null;
    const sumsByYear = {};

    for (const yr of YEARS) {
      const fpath = path.join(dir, `vnm_pop_${yr}_CN_100m_R2025A_v1.tif`);
      const buf = fs.readFileSync(fpath);
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const tiff = await fromArrayBuffer(ab);
      const img = await tiff.getImage();
      const [ox, oy] = img.getOrigin();
      const [rx, ry] = img.getResolution();
      const imgW = img.getWidth();
      const imgH = img.getHeight();
      const x0 = Math.max(0, Math.floor((BBOX[0] - ox) / rx));
      const x1 = Math.min(imgW, Math.ceil((BBOX[2] - ox) / rx));
      const y0 = Math.max(0, Math.floor((BBOX[3] - oy) / ry));
      const y1 = Math.min(imgH, Math.ceil((BBOX[1] - oy) / ry));
      const w = x1 - x0;
      const h = y1 - y0;

      if (!mask || !win || win.w !== w || win.h !== h) {
        win = { x0, y0, x1, y1, w, h };
        mask = rasterizeWardMask(wards, w, h, ox + x0 * rx, oy + y1 * ry, ox + x1 * rx, oy + y0 * ry);
        console.log(`Built mask for ${w}x${h} window.`);
      }

      const [raster] = await img.readRasters({ window: [x0, y0, x1, y1] });
      const nodata = img.getGDALNoData();
      const sums = new Float64Array(wards.length);
      for (let i = 0; i < raster.length; i++) {
        const wi = mask[i];
        if (wi < 0) continue;
        const v = raster[i];
        if (!Number.isFinite(v) || v <= 0) continue;
        if (nodata !== null && v === nodata) continue;
        sums[wi] += v;
      }
      sumsByYear[yr] = sums;
      const total = sums.reduce((a, b) => a + b, 0);
      console.log(`WorldPop R2025A ${yr}: total=${Math.round(total).toLocaleString('vi-VN')}`);
    }

    for (let i = 0; i < wards.length; i++) {
      const p20 = Math.round(sumsByYear[2020][i]);
      const p25 = Math.round(sumsByYear[2025][i]);
      const p30 = Math.round(sumsByYear[2030][i]);
      const g2025 = p20 > 0 ? Number((((p25 - p20) / p20) * 100).toFixed(2)) : 0;
      const g2530 = p25 > 0 ? Number((((p30 - p25) / p25) * 100).toFixed(2)) : 0;
      await client.query(
        `
        UPDATE wards SET
          wp_pop_2020 = $1,
          wp_pop_2025 = $2,
          wp_pop_2030 = $3,
          pop_growth_20_25_pct = $4,
          pop_growth_25_30_pct = $5,
          wp_growth_source = 'WorldPop R2025A Constrained 100m (2020-2030)'
        WHERE osm_id = $6;
        `,
        [p20, p25, p30, g2025, g2530, wards[i].osm_id]
      );
    }

    const top = await client.query(`
      SELECT name, wp_pop_2020, wp_pop_2025, wp_pop_2030, pop_growth_20_25_pct, pop_growth_25_30_pct
      FROM wards ORDER BY pop_growth_25_30_pct DESC LIMIT 5;
    `);
    console.log('Top 5 fastest-growing wards (2025->2030):', top.rows);
    const bot = await client.query(`
      SELECT name, wp_pop_2020, wp_pop_2025, wp_pop_2030, pop_growth_20_25_pct, pop_growth_25_30_pct
      FROM wards ORDER BY pop_growth_25_30_pct ASC LIMIT 5;
    `);
    console.log('Slowest 5 wards (2025->2030):', bot.rows);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
