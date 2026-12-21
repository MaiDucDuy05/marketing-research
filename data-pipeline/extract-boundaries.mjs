import fs from 'node:fs';
import path from 'node:path';
import through2 from 'through2';
import parseOSM from 'osm-pbf-parser';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import bbox from '@turf/bbox';
import { point } from '@turf/helpers';

const PROVINCE_REL_ID = 1900963; // Tỉnh Ninh Bình (post-2025 merger: Ninh Bình + Hà Nam + Nam Định)
const pbfPath = path.resolve('..', 'vietnam-261214.osm.pbf');
const outDir = path.resolve('..', 'data', 'raw');
fs.mkdirSync(outDir, { recursive: true });

function streamPBF(onItems) {
  return new Promise((resolve, reject) => {
    const osm = parseOSM();
    fs.createReadStream(pbfPath)
      .pipe(osm)
      .pipe(
        through2.obj(function (items, enc, next) {
          onItems(items);
          next();
        })
      )
      .on('finish', resolve)
      .on('error', reject);
  });
}

// Stitch OSM way node-id arrays into closed polygon rings
function stitchWays(wayNodeLists) {
  const remaining = wayNodeLists
    .filter((pts) => pts.length >= 2)
    .map((pts) => [...pts]);
  const rings = [];

  while (remaining.length > 0) {
    let current = remaining.shift();
    let changed = true;
    while (changed && current[0] !== current[current.length - 1]) {
      changed = false;
      const head = current[0];
      const tail = current[current.length - 1];
      for (let i = 0; i < remaining.length; i++) {
        const w = remaining[i];
        const wHead = w[0];
        const wTail = w[w.length - 1];
        if (tail === wHead) {
          current.push(...w.slice(1));
          remaining.splice(i, 1);
          changed = true;
          break;
        } else if (tail === wTail) {
          current.push(...w.slice(0, -1).reverse());
          remaining.splice(i, 1);
          changed = true;
          break;
        } else if (head === wTail) {
          current = [...w.slice(0, -1), ...current];
          remaining.splice(i, 1);
          changed = true;
          break;
        } else if (head === wHead) {
          current = [...w.slice(1).reverse(), ...current];
          remaining.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    if (current[0] === current[current.length - 1] && current.length >= 4) {
      rings.push(current);
    }
  }
  return rings;
}

function buildGeometry(rel, wayMap, nodeMap) {
  const outerWayNodes = [];
  const innerWayNodes = [];
  for (const m of rel.members || []) {
    if (m.type !== 'way') continue;
    const refs = wayMap.get(m.id);
    if (!refs) continue;
    if (m.role === 'inner') innerWayNodes.push(refs);
    else if (m.role === 'outer' || m.role === '') outerWayNodes.push(refs);
  }
  const outerRingsIds = stitchWays(outerWayNodes);
  const innerRingsIds = stitchWays(innerWayNodes);
  if (outerRingsIds.length === 0) return null;

  const toCoords = (ring) =>
    ring
      .map((nid) => nodeMap.get(nid))
      .filter(Boolean);

  const outerRings = outerRingsIds.map(toCoords).filter((r) => r.length >= 4);
  const innerRings = innerRingsIds.map(toCoords).filter((r) => r.length >= 4);
  if (outerRings.length === 0) return null;

  if (outerRings.length === 1) {
    return {
      type: 'Polygon',
      coordinates: [outerRings[0], ...innerRings],
    };
  }

  // Assign inner rings to containing outer rings (or first outer ring fallback)
  const polygons = outerRings.map((o) => [o]);
  for (const inner of innerRings) {
    const testPt = point(inner[0]);
    let assigned = false;
    for (let i = 0; i < outerRings.length; i++) {
      if (booleanPointInPolygon(testPt, { type: 'Polygon', coordinates: [outerRings[i]] })) {
        polygons[i].push(inner);
        assigned = true;
        break;
      }
    }
    if (!assigned) polygons[0].push(inner);
  }

  return {
    type: 'MultiPolygon',
    coordinates: polygons,
  };
}

console.log('Pass 1: Scanning relations...');
let provinceRel = null;
const candidateWardRels = [];
await streamPBF((items) => {
  for (const item of items) {
    if (item.type !== 'relation') continue;
    if (item.id === PROVINCE_REL_ID) {
      provinceRel = item;
    } else if (
      item.tags?.boundary === 'administrative' &&
      (item.tags.admin_level === '6' || item.tags.admin_level === '8')
    ) {
      candidateWardRels.push(item);
    }
  }
});

if (!provinceRel) {
  throw new Error(`Ninh Binh relation ${PROVINCE_REL_ID} not found`);
}

console.log(
  'Ninh Binh subarea/members roles:',
  [...new Set((provinceRel.members || []).map((m) => `${m.type}:${m.role}`))]
);

const neededWays = new Set();
for (const m of provinceRel.members || []) {
  if (m.type === 'way') neededWays.add(m.id);
}
for (const rel of candidateWardRels) {
  for (const m of rel.members || []) {
    if (m.type === 'way') neededWays.add(m.id);
  }
}

console.log(`Pass 2: Loading ${neededWays.size} ways from ${candidateWardRels.length} candidate relations...`);
const wayMap = new Map();
const neededNodes = new Set();
await streamPBF((items) => {
  for (const item of items) {
    if (item.type === 'way' && neededWays.has(item.id)) {
      wayMap.set(item.id, item.refs);
      for (const nid of item.refs) neededNodes.add(nid);
    }
  }
});

console.log(`Pass 3: Loading ${neededNodes.size} nodes...`);
const nodeMap = new Map();
await streamPBF((items) => {
  for (const item of items) {
    if (item.type === 'node' && neededNodes.has(item.id)) {
      nodeMap.set(item.id, [item.lon, item.lat]);
    }
  }
});

const nbGeom = buildGeometry(provinceRel, wayMap, nodeMap);
if (!nbGeom) throw new Error('Failed to build Ninh Binh geometry');

const nbFeature = {
  type: 'Feature',
  properties: {
    osm_id: provinceRel.id,
    name: provinceRel.tags.name || 'Tỉnh Ninh Bình',
    name_en: provinceRel.tags['name:en'] || 'Ninh Bình Province',
    admin_level: provinceRel.tags.admin_level,
    wikidata: provinceRel.tags.wikidata || '',
  },
  geometry: nbGeom,
};

fs.writeFileSync(
  path.join(outDir, 'ninhbinh_province.geojson'),
  JSON.stringify(nbFeature)
);
const [minLon, minLat, maxLon, maxLat] = bbox(nbFeature);
console.log('Saved ninhbinh_province.geojson, bbox:', [minLon, minLat, maxLon, maxLat]);

const pad = 0.05;
const wardsByLevel = { '6': [], '8': [] };
for (const rel of candidateWardRels) {
  const geom = buildGeometry(rel, wayMap, nodeMap);
  if (!geom) continue;
  const sampleCoord =
    geom.type === 'Polygon' ? geom.coordinates[0][0] : geom.coordinates[0][0][0];
  if (
    sampleCoord[0] < minLon - pad ||
    sampleCoord[0] > maxLon + pad ||
    sampleCoord[1] < minLat - pad ||
    sampleCoord[1] > maxLat + pad
  ) {
    continue;
  }
  const ring = geom.type === 'Polygon' ? geom.coordinates[0] : geom.coordinates[0][0];
  const avgLon = ring.reduce((s, c) => s + c[0], 0) / ring.length;
  const avgLat = ring.reduce((s, c) => s + c[1], 0) / ring.length;
  if (booleanPointInPolygon(point([avgLon, avgLat]), nbFeature)) {
    wardsByLevel[rel.tags.admin_level].push({
      type: 'Feature',
      properties: {
        osm_id: rel.id,
        name: rel.tags.name || rel.tags['name:vi'] || '',
        name_en: rel.tags['name:en'] || '',
        admin_level: rel.tags.admin_level,
        population_osm: rel.tags.population ? Number(rel.tags.population) : null,
      },
      geometry: geom,
    });
  }
}

console.log('Wards inside Ninh Binh by admin_level:', {
  level_6: wardsByLevel['6'].length,
  level_8: wardsByLevel['8'].length,
});

const bestLevel = wardsByLevel['6'].length >= wardsByLevel['8'].length ? '6' : '8';
const wardFC = {
  type: 'FeatureCollection',
  features: wardsByLevel[bestLevel],
};
fs.writeFileSync(
  path.join(outDir, 'ninhbinh_wards_osm.geojson'),
  JSON.stringify(wardFC)
);
console.log(`Saved ${wardFC.features.length} level-${bestLevel} wards to ninhbinh_wards_osm.geojson`);
console.log('Sample names:', wardFC.features.slice(0, 15).map((f) => f.properties.name));
