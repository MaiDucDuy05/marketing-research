import path from 'node:path';
import pg from 'pg';
import { fromArrayBuffer } from 'geotiff';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';

const BBOX = [105.53, 19.86, 106.59, 20.71]; // [minLon, minLat, maxLon, maxLat]
const BASE = 'https://data.worldpop.org/GIS/AgeSex_structures/Global_2000_2020_Constrained_UNadj/2020/VNM';
const AGES = [0, 1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80];
const SEXES = ['m', 'f'];

// Scanline rasterize a MultiPolygon (array of polygons, each [outerRing, ...holeRings]) into Int16Array mask
function rasterizeWardMask(wards, width, height, minX, minY, maxX, maxY) {
  const mask = new Int16Array(width * height);
  mask.fill(-1);
  const dx = (maxX - minX) / width;
  const dy = (maxY - minY) / height;

  for (let wi = 0; wi < wards.length; wi++) {
    const geom = wards[wi].geom;
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;

    for (const poly of polys) {
      // Quick bbox for outer ring
      let pMinY = Infinity, pMaxY = -Infinity;
      for (const ring of [poly[0]]) {
        for (const [, lat] of ring) {
          if (lat < pMinY) pMinY = lat;
          if (lat > pMaxY) pMaxY = lat;
        }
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
              const xHit = xi + ((py - yi) * (xj - xi)) / (yj - yi);
              xIntersects.push(xHit);
            }
          }
        }
        if (xIntersects.length < 2) continue;
        xIntersects.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xIntersects.length; k += 2) {
          const c0 = Math.max(0, Math.ceil((xIntersects[k] - minX) / dx - 0.5));
          const c1 = Math.min(width - 1, Math.floor((xIntersects[k + 1] - minX) / dx - 0.5));
          const baseIdx = row * width;
          for (let col = c0; col <= c1; col++) {
            mask[baseIdx + col] = wi;
          }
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
    console.log('Ensuring demographic columns on wards...');
    await client.query(`
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS pop_children_0_5 INTEGER;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS pop_youth_15_24 INTEGER;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS pop_elderly_60p INTEGER;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS pop_men INTEGER;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS pop_women INTEGER;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS pop_women_15_49 INTEGER;
      ALTER TABLE wards ADD COLUMN IF NOT EXISTS demo_source TEXT;
    `);

    const wardsRes = await client.query(`
      SELECT osm_id, name, ST_AsGeoJSON(geom)::jsonb AS geom
      FROM wards ORDER BY osm_id;
    `);
    const wards = wardsRes.rows;
    console.log(`Loaded ${wards.length} ward polygons.`);

    // Probe first band to build the exact pixel grid & ward mask
    const sampleUrl = `${BASE}/vnm_f_20_2020_constrained_UNadj.tif`;
    const sampleBuf = await (await fetch(sampleUrl)).arrayBuffer();
    const sampleTiff = await fromArrayBuffer(sampleBuf);
    const sampleImg = await sampleTiff.getImage();
    const [ox, oy] = sampleImg.getOrigin();
    const [rx, ry] = sampleImg.getResolution(); // ry is negative
    const imgW = sampleImg.getWidth();
    const imgH = sampleImg.getHeight();
    const winX0 = Math.max(0, Math.floor((BBOX[0] - ox) / rx));
    const winX1 = Math.min(imgW, Math.ceil((BBOX[2] - ox) / rx));
    const winY0 = Math.max(0, Math.floor((BBOX[3] - oy) / ry));
    const winY1 = Math.min(imgH, Math.ceil((BBOX[1] - oy) / ry));
    const winW = winX1 - winX0;
    const winH = winY1 - winY0;
    const actMinX = ox + winX0 * rx;
    const actMaxX = ox + winX1 * rx;
    const actMaxY = oy + winY0 * ry;
    const actMinY = oy + winY1 * ry;

    console.log('WorldPop 100m grid window:', {
      winW,
      winH,
      tileW: sampleImg.getTileWidth(),
      tileH: sampleImg.getTileHeight(),
      bounds: [actMinX.toFixed(4), actMinY.toFixed(4), actMaxX.toFixed(4), actMaxY.toFixed(4)],
    });

    const tMask = Date.now();
    const mask = rasterizeWardMask(wards, winW, winH, actMinX, actMinY, actMaxX, actMaxY);
    let maskedPixels = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i] >= 0) maskedPixels++;
    console.log(`Rasterized 129-ward mask in ${Date.now() - tMask}ms (${maskedPixels.toLocaleString()} land pixels inside Ninh Bình).`);

    // Accumulators per ward index
    const n = wards.length;
    const acc = {
      total: new Float64Array(n),
      men: new Float64Array(n),
      women: new Float64Array(n),
      children_0_5: new Float64Array(n),
      youth_15_24: new Float64Array(n),
      elderly_60p: new Float64Array(n),
      women_15_49: new Float64Array(n),
    };

    const tasks = [];
    for (const sex of SEXES) {
      for (const age of AGES) {
        tasks.push({ sex, age, url: `${BASE}/vnm_${sex}_${age}_2020_constrained_UNadj.tif` });
      }
    }

    const t0 = Date.now();
    const CONCURRENCY = 4;
    let done = 0;
    const worker = async () => {
      while (tasks.length > 0) {
        const task = tasks.shift();
        if (!task) break;
        let tiff;
        if (task.sex === 'f' && task.age === 20) {
          tiff = sampleTiff;
        } else {
          const buf = await (await fetch(task.url)).arrayBuffer();
          tiff = await fromArrayBuffer(buf);
        }
        const img = await tiff.getImage();
        const nodata = img.getGDALNoData() ?? -99999;
        const rasters = await img.readRasters({ window: [winX0, winY0, winX1, winY1], samples: [0] });
        const band = rasters[0];

        const isChild = task.age <= 1; // age 0 (<1) and age 1 (1-4) => 0-4 years old
        const isYouth = task.age === 15 || task.age === 20; // 15-24
        const isElderly = task.age >= 60;
        const isW15_49 = task.sex === 'f' && task.age >= 15 && task.age <= 45; // 15-49

        for (let i = 0; i < mask.length; i++) {
          const wi = mask[i];
          if (wi < 0) continue;
          const v = band[i];
          if (!Number.isFinite(v) || v <= 0 || v === nodata) continue;
          acc.total[wi] += v;
          if (task.sex === 'm') acc.men[wi] += v;
          else acc.women[wi] += v;
          if (isChild) acc.children_0_5[wi] += v;
          if (isYouth) acc.youth_15_24[wi] += v;
          if (isElderly) acc.elderly_60p[wi] += v;
          if (isW15_49) acc.women_15_49[wi] += v;
        }
        done++;
        if (done % 9 === 0 || done === 36) {
          console.log(`  Processed ${done}/36 bands (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
        }
      }
    };

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

    // Scale shares proportionally to each ward's official 2025 population so totals match 100% consistently
    const wardPopRes = await client.query(`SELECT osm_id, population FROM wards;`);
    const popByOsm = new Map(wardPopRes.rows.map((r) => [String(r.osm_id), Number(r.population || 0)]));

    let sumWp = 0;
    for (let wi = 0; wi < n; wi++) {
      const wpTotal = acc.total[wi];
      sumWp += wpTotal;
      const officialPop = popByOsm.get(String(wards[wi].osm_id)) || wpTotal;
      const scale = wpTotal > 0 ? officialPop / wpTotal : 0;

      await client.query(
        `UPDATE wards SET
          pop_children_0_5 = $1,
          pop_youth_15_24 = $2,
          pop_elderly_60p = $3,
          pop_men = $4,
          pop_women = $5,
          pop_women_15_49 = $6,
          demo_source = 'worldpop_100m_2020_scaled'
         WHERE osm_id = $7`,
        [
          Math.round(acc.children_0_5[wi] * scale),
          Math.round(acc.youth_15_24[wi] * scale),
          Math.round(acc.elderly_60p[wi] * scale),
          Math.round(acc.men[wi] * scale),
          Math.round(acc.women[wi] * scale),
          Math.round(acc.women_15_49[wi] * scale),
          wards[wi].osm_id,
        ]
      );
    }
    await client.query('ANALYZE wards;');

    const check = await client.query(`
      SELECT
        SUM(population)::bigint AS official_total,
        SUM(pop_men)::bigint AS men,
        SUM(pop_women)::bigint AS women,
        SUM(pop_children_0_5)::bigint AS children_0_5,
        SUM(pop_youth_15_24)::bigint AS youth_15_24,
        SUM(pop_elderly_60p)::bigint AS elderly_60p,
        SUM(pop_women_15_49)::bigint AS women_15_49
      FROM wards;
    `);
    console.log('DEMOGRAPHICS SUMMARY (raw WorldPop 2020 total =', Math.round(sumWp).toLocaleString(), '):', check.rows[0]);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
