import path from 'node:path';
import pg from 'pg';
import proj4 from 'proj4';
import { fromUrl } from 'geotiff';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';

const EPSG_32648 = '+proj=utm +zone=48 +datum=WGS84 +units=m +no_defs';
const WGS84 = 'EPSG:4326';
const toUtm = (lon, lat) => proj4(WGS84, EPSG_32648, [lon, lat]);

const MANIFEST_URL =
  'https://storage.googleapis.com/download/storage/v1/b/open-buildings-temporal-data/o/v1%2Fmanifests%2F31_EPSG_32648_2023_06_30.json?generation=1730367625268575&alt=media';

// Use overview level 12 (3125x3125 => 4.0 m/px — exact effective native resolution of Google 2.5D!)
const OVERVIEW_INDEX = 12;

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 4 });

async function main() {
  const client = await pool.connect();
  try {
    console.log('Fetching Google Open Buildings 2.5D Temporal 2023 manifest (EPSG:32648)...');
    const manifest = await (await fetch(MANIFEST_URL)).json();
    const tiles = [];
    const seenGrid = new Set();
    for (const ts of manifest.tilesets || []) {
      for (const s of ts.sources || []) {
        const { scaleX, translateX, scaleY, translateY } = s.affineTransform;
        const x1 = translateX;
        const x2 = translateX + s.dimensions.width * scaleX;
        const y1 = translateY + s.dimensions.height * scaleY;
        const y2 = translateY;
        if (x2 < 550000 || x1 > 670000 || y2 < 2195000 || y1 > 2295000) continue;
        // Deduplicate overlapping manifest entries by coarse tile center
        const gridKey = `${Math.round(x1 / 12500)}_${Math.round(y1 / 12500)}`;
        if (seenGrid.has(gridKey)) continue;
        seenGrid.add(gridKey);
        tiles.push({
          key: gridKey,
          url: (manifest.uriPrefix + s.uris[0]).replace('gs://', 'https://storage.googleapis.com/'),
          x1,
          x2,
          y1,
          y2,
        });
      }
    }
    console.log(`Found ${tiles.length} unique 12.5km COG tiles overlapping Ninh Bình.`);

    // Load building centroids in chunks or sort by UTM tile key
    console.log('Loading building centroids from PostGIS (1.39M rows)...');
    const { rows } = await client.query(`
      SELECT id, ST_X(ST_Centroid(geom)) AS lon, ST_Y(ST_Centroid(geom)) AS lat
      FROM buildings;
    `);
    console.log(`Loaded ${rows.length.toLocaleString()} building centroids.`);

    // Assign each building to its containing tile
    const tileBuckets = new Map();
    for (const t of tiles) tileBuckets.set(t.key, { tile: t, items: [] });

    for (const row of rows) {
      const [e, n] = toUtm(row.lon, row.lat);
      for (const t of tiles) {
        if (e >= t.x1 && e < t.x2 && n >= t.y1 && n < t.y2) {
          tileBuckets.get(t.key).items.push({ id: row.id, e, n });
          break;
        }
      }
    }

    // Sort buckets largest-first so dense urban/residential tiles finish first
    const activeBuckets = [...tileBuckets.values()]
      .filter((b) => b.items.length >= 200)
      .sort((a, b) => b.items.length - a.items.length);

    console.log(`Active tiles (>= 200 buildings): ${activeBuckets.length}`);

    let updatedTotal = 0;
    let processedTiles = 0;

    for (const { tile, items } of activeBuckets) {
      processedTiles++;
      const t0 = Date.now();
      let img;
      try {
        const tiff = await fromUrl(tile.url);
        img = await tiff.getImage(OVERVIEW_INDEX);
      } catch (err) {
        console.warn(`  Skip tile ${tile.key}: ${err.message}`);
        continue;
      }

      const w = img.getWidth();
      const h = img.getHeight();
      const resX = (tile.x2 - tile.x1) / w;
      const resY = (tile.y2 - tile.y1) / h;

      // Compute tight pixel bounding box for buildings inside this tile so we don't fetch empty sea/mountain areas!
      let minPx = w, maxPx = 0, minPy = h, maxPy = 0;
      for (const it of items) {
        const px = Math.floor((it.e - tile.x1) / resX);
        const py = Math.floor((tile.y2 - it.n) / resY);
        it.px = px;
        it.py = py;
        if (px < minPx) minPx = px;
        if (px > maxPx) maxPx = px;
        if (py < minPy) minPy = py;
        if (py > maxPy) maxPy = py;
      }
      const winX0 = Math.max(0, minPx - 2);
      const winY0 = Math.max(0, minPy - 2);
      const winX1 = Math.min(w, maxPx + 3);
      const winY1 = Math.min(h, maxPy + 3);
      const winW = winX1 - winX0;

      let heightBand;
      try {
        const res = await img.readRasters({ samples: [1], window: [winX0, winY0, winX1, winY1] });
        heightBand = res[0];
      } catch (err) {
        console.warn(`  Skip raster read ${tile.key}: ${err.message}`);
        continue;
      }

      const ids = [];
      const newHeights = [];
      for (const it of items) {
        const cx = it.px - winX0;
        const cy = it.py - winY0;
        // 3x3 neighborhood max/weighted check around centroid for stability on 4m pixels
        let best = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = cy + dy;
          if (yy < 0 || yy >= winY1 - winY0) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = cx + dx;
            if (xx < 0 || xx >= winW) continue;
            const v = heightBand[yy * winW + xx];
            if (Number.isFinite(v) && v > best) best = v;
          }
        }
        if (best >= 2.0) {
          const clamped = Number(Math.min(60.0, Math.max(3.0, best)).toFixed(1));
          ids.push(it.id);
          newHeights.push(clamped);
        }
      }

      // Batch update PostGIS
      for (let i = 0; i < ids.length; i += 5000) {
        const idSlice = ids.slice(i, i + 5000);
        const hSlice = newHeights.slice(i, i + 5000);
        await client.query(
          `
          UPDATE buildings b SET height = u.h, height_src = 'google_2.5d'
          FROM (SELECT unnest($1::bigint[]) AS id, unnest($2::double precision[]) AS h) u
          WHERE b.id = u.id;
          `,
          [idSlice, hSlice]
        );
      }
      updatedTotal += ids.length;
      console.log(
        `  [${processedTiles}/${activeBuckets.length}] tile ${tile.key}: ${items.length.toLocaleString()} bldgs, ${ids.length.toLocaleString()} updated (total=${updatedTotal.toLocaleString()}) in ${((Date.now() - t0) / 1000).toFixed(1)}s`
      );
    }

    await client.query('ANALYZE buildings;');
    const stats = await client.query(`
      SELECT height_src, COUNT(*)::int AS count, ROUND(AVG(height)::numeric, 2) AS avg_h, ROUND(MAX(height)::numeric, 1) AS max_h
      FROM buildings GROUP BY height_src ORDER BY count DESC;
    `);
    console.log('BUILDING HEIGHT STATS:', stats.rows);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
