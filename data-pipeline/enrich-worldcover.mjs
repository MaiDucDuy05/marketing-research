import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { fromArrayBuffer } from 'geotiff';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';
const BBOX = [105.53, 19.86, 106.59, 20.71];
const tifPath = path.resolve('..', 'data', 'raw', 'worldcover', 'ESA_WorldCover_10m_2021_v200_N18E105_Map.tif');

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
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS lc_built_pct DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS lc_crop_pct DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS lc_tree_pct DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS lc_water_pct DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS lc_grass_pct DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS lc_wetland_pct DOUBLE PRECISION;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS landcover_source TEXT;
    `);

    const wards = (
      await client.query(`SELECT osm_id, name, ST_AsGeoJSON(geom)::jsonb AS geom FROM wards ORDER BY osm_id;`)
    ).rows;

    const buf = fs.readFileSync(tifPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const tiff = await fromArrayBuffer(ab);
    const imgCount = await tiff.getImageCount();
    const baseImg = await tiff.getImage(0);
    const baseBBox = baseImg.getBoundingBox(); // [minX, minY, maxX, maxY]

    // Pick ~40m overview level (index 2 if available) for exact fast zonal stats (<100MB RAM)
    const levelIdx = Math.min(2, imgCount - 1);
    const img = await tiff.getImage(levelIdx);
    const imgW = img.getWidth();
    const imgH = img.getHeight();
    const [bMinX, bMinY, bMaxX, bMaxY] = baseBBox;
    const rx = (bMaxX - bMinX) / imgW;
    const ry = -(bMaxY - bMinY) / imgH;

    const x0 = Math.max(0, Math.floor((BBOX[0] - bMinX) / rx));
    const x1 = Math.min(imgW, Math.ceil((BBOX[2] - bMinX) / rx));
    const y0 = Math.max(0, Math.floor((BBOX[3] - bMaxY) / ry));
    const y1 = Math.min(imgH, Math.ceil((BBOX[1] - bMaxY) / ry));
    const w = x1 - x0;
    const h = y1 - y0;
    console.log(`ESA WorldCover overview #${levelIdx} (${imgCount} levels): ${imgW}x${imgH}, window ${w}x${h}`);

    const mask = rasterizeWardMask(
      wards,
      w,
      h,
      bMinX + x0 * rx,
      bMaxY + y1 * ry,
      bMinX + x1 * rx,
      bMaxY + y0 * ry
    );

    const [raster] = await img.readRasters({ window: [x0, y0, x1, y1] });

    const counts = wards.map(() => ({ total: 0, built: 0, crop: 0, tree: 0, water: 0, grass: 0, wetland: 0 }));
    for (let i = 0; i < raster.length; i++) {
      const wi = mask[i];
      if (wi < 0) continue;
      const cls = raster[i];
      if (cls === 0) continue;
      const c = counts[wi];
      c.total++;
      if (cls === 50) c.built++;
      else if (cls === 40) c.crop++;
      else if (cls === 10 || cls === 20) c.tree++;
      else if (cls === 80) c.water++;
      else if (cls === 30 || cls === 60) c.grass++;
      else if (cls === 90 || cls === 95) c.wetland++;
    }

    for (let i = 0; i < wards.length; i++) {
      const c = counts[i];
      if (!c.total) continue;
      const pct = (v) => Number(((v / c.total) * 100).toFixed(1));
      await client.query(
        `
        UPDATE wards SET
          lc_built_pct = $1,
          lc_crop_pct = $2,
          lc_tree_pct = $3,
          lc_water_pct = $4,
          lc_grass_pct = $5,
          lc_wetland_pct = $6,
          landcover_source = 'ESA WorldCover 10m 2021 v200'
        WHERE osm_id = $7;
        `,
        [pct(c.built), pct(c.crop), pct(c.tree), pct(c.water), pct(c.grass), pct(c.wetland), wards[i].osm_id]
      );
    }

    const summary = await client.query(`
      SELECT
        ROUND(AVG(lc_built_pct)::numeric, 1) AS avg_built,
        ROUND(AVG(lc_crop_pct)::numeric, 1) AS avg_crop,
        ROUND(AVG(lc_tree_pct)::numeric, 1) AS avg_tree,
        ROUND(AVG(lc_water_pct)::numeric, 1) AS avg_water,
        COUNT(*) FILTER (WHERE lc_built_pct IS NOT NULL)::int AS covered
      FROM wards;
    `);
    console.log('WorldCover summary:', summary.rows[0]);
    const topBuilt = await client.query(`
      SELECT name, unit_type, lc_built_pct, lc_crop_pct, lc_tree_pct FROM wards ORDER BY lc_built_pct DESC LIMIT 5;
    `);
    console.log('Top 5 built-up wards:', topBuilt.rows);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
