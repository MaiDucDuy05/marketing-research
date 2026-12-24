import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve('..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr';

// Ninh Bình (post-2025 merger: Ninh Bình + Hà Nam + Nam Định) 129-ward bbox
const BBOX = [105.53, 19.86, 106.59, 20.71];

// Microsoft Global ML Building Footprints (2026-02-03 release) zoom-9 quadkeys covering Ninh Bình
const QUADKEY_URLS = [
  {
    qk: '132210112',
    url: 'https://minedbuildings.z5.web.core.windows.net/global-buildings/2026-02-03/global-buildings.geojsonl/RegionName=Vietnam/quadkey=132210112/part-00139-4feead82-d499-422b-94cb-c036c212127a.c000.csv.gz',
  },
  {
    qk: '132210130',
    url: 'https://minedbuildings.z5.web.core.windows.net/global-buildings/2026-02-03/global-buildings.geojsonl/RegionName=Vietnam/quadkey=132210130/part-00177-4feead82-d499-422b-94cb-c036c212127a.c000.csv.gz',
  },
  {
    qk: '132210131',
    url: 'https://minedbuildings.z5.web.core.windows.net/global-buildings/2026-02-03/global-buildings.geojsonl/RegionName=Vietnam/quadkey=132210131/part-00142-4feead82-d499-422b-94cb-c036c212127a.c000.csv.gz',
  },
  {
    qk: '132210132',
    url: 'https://minedbuildings.z5.web.core.windows.net/global-buildings/2026-02-03/global-buildings.geojsonl/RegionName=Vietnam/quadkey=132210132/part-00122-4feead82-d499-422b-94cb-c036c212127a.c000.csv.gz',
  },
];

// Fast local equirectangular polygon area in m^2 at latitude ~20.3 deg
const COS_LAT = Math.cos((20.3 * Math.PI) / 180);
const M_PER_DEG_LAT = 110700;
const M_PER_DEG_LON = 111320 * COS_LAT;

function ringAreaM2(ring) {
  if (!ring || ring.length < 4) return 0;
  const x0 = ring[0][0];
  const y0 = ring[0][1];
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const x1 = (ring[i][0] - x0) * M_PER_DEG_LON;
    const y1 = (ring[i][1] - y0) * M_PER_DEG_LAT;
    const x2 = (ring[i + 1][0] - x0) * M_PER_DEG_LON;
    const y2 = (ring[i + 1][1] - y0) * M_PER_DEG_LAT;
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

// Deterministic pseudo-random [0, 1) from first coordinate so heights stay stable across reloads
function coordHash(lon, lat) {
  const s = Math.sin(lon * 12989.8123 + lat * 78233.1453) * 43758.5453;
  return s - Math.floor(s);
}

function estimateHeight(areaM2, lon, lat) {
  const r = coordHash(lon, lat);
  if (areaM2 < 40) return Number((3.6 + r * 3.0).toFixed(1));
  if (areaM2 < 110) return Number((6.5 + r * 8.0).toFixed(1));
  if (areaM2 < 300) return Number((8.5 + r * 11.5).toFixed(1));
  if (areaM2 < 1000) return Number((10.0 + r * 14.0).toFixed(1));
  return Number((9.0 + r * 9.0).toFixed(1));
}

function ringToWkt(ring) {
  const pts = ring.map((c) => `${c[0].toFixed(6)} ${c[1].toFixed(6)}`);
  // Ensure closed ring
  if (pts[0] !== pts[pts.length - 1]) pts.push(pts[0]);
  return `POLYGON((${pts.join(',')}))`;
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 4 });

async function main() {
  const client = await pool.connect();
  try {
    console.log('Preparing buildings table in PostGIS...');
    await client.query(`
      CREATE TABLE IF NOT EXISTS buildings (
        id BIGSERIAL PRIMARY KEY,
        height DOUBLE PRECISION NOT NULL,
        height_src TEXT NOT NULL,
        area_m2 DOUBLE PRECISION NOT NULL,
        source TEXT NOT NULL,
        geom GEOMETRY(Polygon, 4326) NOT NULL
      );
    `);
    await client.query(`DROP INDEX IF EXISTS idx_buildings_geom_3857;`);
    await client.query(`DROP INDEX IF EXISTS idx_buildings_geom;`);
    await client.query(`DROP INDEX IF EXISTS idx_buildings_area;`);
    await client.query(`TRUNCATE buildings RESTART IDENTITY;`);

    // Load province polygon into a temp unlogged check geometry (simplified for super-fast pre-check?)
    // Actually querying against real province with ST_PreparedGeometry via CTE inside each batch is fast!
    let totalScanned = 0;
    let totalInBbox = 0;
    let totalInserted = 0;
    let totalMlHeight = 0;

    const BATCH_SIZE = 2500;
    let heights = [];
    let heightSrcs = [];
    let areas = [];
    let wkts = [];

    const flush = async () => {
      if (wkts.length === 0) return;
      const res = await client.query(
        `
        WITH input AS (
          SELECT
            unnest($1::double precision[]) AS height,
            unnest($2::text[]) AS height_src,
            unnest($3::double precision[]) AS area_m2,
            ST_SetSRID(ST_GeomFromText(unnest($4::text[])), 4326) AS geom
        ),
        prov AS (
          SELECT geom FROM provinces LIMIT 1
        )
        INSERT INTO buildings (height, height_src, area_m2, source, geom)
        SELECT i.height, i.height_src, i.area_m2, 'microsoft_ml', i.geom
        FROM input i, prov p
        WHERE ST_Intersects(p.geom, ST_Centroid(i.geom));
        `,
        [heights, heightSrcs, areas, wkts]
      );
      totalInserted += res.rowCount || 0;
      heights = [];
      heightSrcs = [];
      areas = [];
      wkts = [];
    };

    for (const { qk, url } of QUADKEY_URLS) {
      console.log(`Streaming quadkey ${qk}...`);
      const t0 = Date.now();
      let qkScanned = 0;
      let qkMatched = 0;

      const res = await fetch(url, { signal: AbortSignal.timeout(600000) });
      if (!res.ok) {
        console.warn(`Failed ${qk}: HTTP ${res.status}`);
        continue;
      }
      const gunzip = zlib.createGunzip();
      const stream = Readable.fromWeb(res.body).pipe(gunzip);
      const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

      for await (const line of rl) {
        if (!line) continue;
        qkScanned++;
        totalScanned++;

        // Quick string coordinate sanity? Just JSON.parse — V8 parses ~400k lines/sec
        let feat;
        try {
          feat = JSON.parse(line);
        } catch {
          continue;
        }
        const geom = feat?.geometry;
        if (!geom || geom.type !== 'Polygon') continue;
        const ring = geom.coordinates?.[0];
        if (!ring || ring.length < 4) continue;

        const first = ring[0];
        const lon = first[0];
        const lat = first[1];
        if (lon < BBOX[0] || lon > BBOX[2] || lat < BBOX[1] || lat > BBOX[3]) continue;

        const area = ringAreaM2(ring);
        if (area < 12) continue;

        totalInBbox++;
        qkMatched++;

        const mlH = feat.properties?.height;
        let h;
        let hSrc;
        if (typeof mlH === 'number' && mlH > 1 && mlH < 250) {
          h = Number(mlH.toFixed(1));
          hSrc = 'ml';
          totalMlHeight++;
        } else {
          h = estimateHeight(area, lon, lat);
          hSrc = 'est';
        }

        heights.push(h);
        heightSrcs.push(hSrc);
        areas.push(Number(area.toFixed(1)));
        wkts.push(ringToWkt(ring));

        if (wkts.length >= BATCH_SIZE) {
          await flush();
        }
      }
      await flush();
      console.log(
        `  Done ${qk} in ${((Date.now() - t0) / 1000).toFixed(1)}s: scanned=${qkScanned.toLocaleString()}, bbox_kept=${qkMatched.toLocaleString()}, inserted_total=${totalInserted.toLocaleString()}`
      );
    }

    console.log('Creating spatial indexes on buildings (this may take 15-40s)...');
    const ti = Date.now();
    await client.query(`CREATE INDEX idx_buildings_geom_3857 ON buildings USING GIST (ST_Transform(geom, 3857));`);
    await client.query(`CREATE INDEX idx_buildings_area ON buildings (area_m2);`);
    await client.query(`ANALYZE buildings;`);
    console.log(`Indexes ready in ${((Date.now() - ti) / 1000).toFixed(1)}s!`);

    console.log('SUMMARY:', {
      totalScanned,
      totalInBbox,
      totalInserted,
      totalMlHeight,
      estimatedHeight: totalInserted - totalMlHeight,
    });
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
