import fs from 'node:fs';
import path from 'node:path';

const rawDir = path.resolve('..', 'data', 'raw');
const outDir = path.resolve('..', 'data', 'processed');
fs.mkdirSync(outDir, { recursive: true });

const wardsFC = JSON.parse(
  fs.readFileSync(path.join(rawDir, 'ninhbinh_wards_osm.geojson'), 'utf8')
);

const UA = 'NinhBinhMarketResearchBot/1.0 (student-project)';

// Approximate geodesic area in km2 using spherical excess
function ringAreaKm2(ring) {
  const R = 6371.0088;
  const toRad = (d) => (d * Math.PI) / 180;
  let area = 0;
  if (ring.length < 3) return 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[i + 1];
    area += toRad(lon2 - lon1) * (2 + Math.sin(toRad(lat1)) + Math.sin(toRad(lat2)));
  }
  return Math.abs((area * R * R) / 2);
}

function geomAreaKm2(geom) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  let total = 0;
  for (const poly of polys) {
    total += ringAreaKm2(poly[0]);
    for (let i = 1; i < poly.length; i++) total -= ringAreaKm2(poly[i]);
  }
  return Number(total.toFixed(2));
}

function parseVnNumber(str) {
  if (!str) return null;
  // Clean wiki refs/templates
  const clean = str
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/\{\{[^}]+\}\}/g, '')
    .trim();
  const m = clean.match(/([\d.,]+)/);
  if (!m) return null;
  let numStr = m[1];
  // Vietnamese integer format uses dots as thousand separators: 161.051
  if (/^\d{1,3}(\.\d{3})+$/.test(numStr)) {
    return Number(numStr.replace(/\./g, ''));
  }
  // Decimal with comma: 3,07
  if (/^\d+,\d+$/.test(numStr) && !numStr.includes('.')) {
    return Number(numStr.replace(',', '.'));
  }
  return Number(numStr.replace(/[.,]/g, (ch, idx, s) => (s.length - idx === 4 ? '' : '.')));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cachePath = path.join(rawDir, 'ninhbinh_wiki_pop_cache.json');
let wikiCache = fs.existsSync(cachePath)
  ? JSON.parse(fs.readFileSync(cachePath, 'utf8'))
  : {};

async function fetchWikiBatch(titles, attempt = 1) {
  const url =
    'https://vi.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&redirects=1&titles=' +
    encodeURIComponent(titles.join('|'));
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (res.status === 429 && attempt <= 4) {
    const wait = attempt * 3000;
    console.log(`429 rate-limited, waiting ${wait}ms...`);
    await sleep(wait);
    return fetchWikiBatch(titles, attempt + 1);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const results = new Map();
  const redirects = new Map();
  for (const r of data.query?.redirects || []) redirects.set(r.from, r.to);
  for (const n of data.query?.normalized || []) redirects.set(n.from, n.to);

  const byTitle = new Map();
  for (const p of Object.values(data.query?.pages || {})) {
    if (p.missing) continue;
    const content = p.revisions?.[0]?.slots?.main?.['*'] || '';
    if (!content) continue;
    const popM = content.match(/\|\s*dân số\s*=\s*([^\n]+)/i);
    const areaM = content.match(/\|\s*diện tích\s*=\s*([^\n]+)/i);
    const pop = parseVnNumber(popM?.[1]);
    const area = parseVnNumber(areaM?.[1]);
    if (pop || area) {
      byTitle.set(p.title, { pop, area, title: p.title });
    }
  }
  for (const t of titles) {
    const resolved = redirects.get(t) || t;
    if (byTitle.has(resolved)) results.set(t, byTitle.get(resolved));
  }
  return results;
}

function candidateTitlesFor(name) {
  if (name.startsWith('Xã ')) {
    const base = name.slice(3).trim();
    return [`${base} (xã), Ninh Bình`, `${base}, Ninh Bình`, `${base} (xã)`, base];
  }
  if (name.startsWith('Phường ')) {
    const base = name.slice(7).trim();
    return [`${base} (phường), Ninh Bình`, `${base}, Ninh Bình`, `${base} (phường)`, base];
  }
  if (name.startsWith('Đặc khu ')) {
    const base = name.slice(8).trim();
    return [base, `${base} (đặc khu)`];
  }
  return [name];
}

// Fetch Wikipedia only for wards missing population_osm
const allCandidates = new Set();
for (const f of wardsFC.features) {
  if (f.properties.population_osm) continue;
  for (const t of candidateTitlesFor(f.properties.name)) {
    if (!(t in wikiCache)) allCandidates.add(t);
  }
}

const candidateList = [...allCandidates];
console.log(`Fetching ${candidateList.length} candidate Wikipedia titles...`);
for (let i = 0; i < candidateList.length; i += 40) {
  const batch = candidateList.slice(i, i + 40);
  const res = await fetchWikiBatch(batch);
  for (const t of batch) {
    wikiCache[t] = res.get(t) || null;
  }
  fs.writeFileSync(cachePath, JSON.stringify(wikiCache, null, 2));
  if (i + 40 < candidateList.length) await sleep(1500);
}

const wikiMap = new Map(Object.entries(wikiCache).filter(([, v]) => v));

let missingPop = [];
for (const f of wardsFC.features) {
  const name = f.properties.name;
  const geomArea = geomAreaKm2(f.geometry);
  let wikiInfo = null;
  for (const t of candidateTitlesFor(name)) {
    if (wikiMap.has(t)) {
      wikiInfo = wikiMap.get(t);
      break;
    }
  }
  const pop = f.properties.population_osm || wikiInfo?.pop || null;
  const area = wikiInfo?.area || geomArea;
  const unitType = name.startsWith('Phường ')
    ? 'Phường'
    : name.startsWith('Đặc khu ')
    ? 'Đặc khu'
    : 'Xã';

  f.properties = {
    osm_id: f.properties.osm_id,
    name,
    name_en: f.properties.name_en,
    unit_type: unitType,
    population: pop,
    area_km2: area,
    population_density: pop && area ? Math.round(pop / area) : null,
    pop_source: f.properties.population_osm
      ? 'osm'
      : wikiInfo?.pop
      ? `wikipedia:${wikiInfo.title}`
      : 'missing',
  };
  if (!pop) missingPop.push(name);
}

console.log('Total wards:', wardsFC.features.length);
console.log('With population:', wardsFC.features.length - missingPop.length);
console.log('Missing population:', missingPop.length, missingPop);

fs.writeFileSync(
  path.join(outDir, 'ninhbinh_wards.geojson'),
  JSON.stringify(wardsFC)
);
