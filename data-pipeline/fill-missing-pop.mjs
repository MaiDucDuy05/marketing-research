import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('..', 'data', 'processed');
const rawDir = path.resolve('..', 'data', 'raw');
const wardsPath = path.join(outDir, 'ninhbinh_wards.geojson');
const wardsFC = JSON.parse(fs.readFileSync(wardsPath, 'utf8'));

const UA = 'NinhBinhMarketResearchBot/1.0 (student-project)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseVnNumber(str) {
  if (!str) return null;
  const clean = str
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/\{\{[^}]+\}\}/g, '')
    .trim();
  const m = clean.match(/([\d.,]+)/);
  if (!m) return null;
  let numStr = m[1];
  if (/^\d{1,3}(\.\d{3})+$/.test(numStr)) return Number(numStr.replace(/\./g, ''));
  if (/^\d+,\d+$/.test(numStr) && !numStr.includes('.')) return Number(numStr.replace(',', '.'));
  return Number(numStr.replace(/[.,]/g, (ch, idx, s) => (s.length - idx === 4 ? '' : '.')));
}

async function searchWikiTitle(name) {
  const base = name.replace(/^(Xã|Phường|Đặc khu)\s+/, '');
  const q = `"${base}" "Ninh Bình" "Nghị quyết 1674"`;
  const url = `https://vi.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=5&format=json`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  const data = await res.json();
  return (data.query?.search || []).map((s) => s.title);
}

const missing = wardsFC.features.filter((f) => !f.properties.population);
console.log('Missing count:', missing.length);

const titleMap = new Map();
for (const f of missing) {
  const candidates = await searchWikiTitle(f.properties.name);
  const base = f.properties.name.replace(/^(Xã|Phường|Đặc khu)\s+/, '').toLowerCase();
  const pick = candidates.find((t) => t.toLowerCase().includes(base)) || candidates[0];
  console.log(f.properties.name, '->', candidates.slice(0, 3), 'PICK:', pick);
  if (pick) titleMap.set(f.properties.name, pick);
  await sleep(600);
}

// Fetch content of picked titles
const uniqueTitles = [...new Set(titleMap.values())];
const contentByTitle = new Map();
for (let i = 0; i < uniqueTitles.length; i += 20) {
  const batch = uniqueTitles.slice(i, i + 20);
  const url =
    'https://vi.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&redirects=1&titles=' +
    encodeURIComponent(batch.join('|'));
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  const data = await res.json();
  for (const p of Object.values(data.query?.pages || {})) {
    if (p.missing) continue;
    const c = p.revisions?.[0]?.slots?.main?.['*'] || '';
    const popM = c.match(/\|\s*dân số\s*=\s*([^\n]+)/i);
    const areaM = c.match(/\|\s*diện tích\s*=\s*([^\n]+)/i);
    contentByTitle.set(p.title, {
      pop: parseVnNumber(popM?.[1]),
      area: parseVnNumber(areaM?.[1]),
      title: p.title,
    });
  }
  await sleep(1000);
}

let stillMissing = [];
for (const f of missing) {
  const picked = titleMap.get(f.properties.name);
  const info = picked ? contentByTitle.get(picked) : null;
  if (info?.pop) {
    f.properties.population = info.pop;
    if (info.area) f.properties.area_km2 = info.area;
    f.properties.population_density = Math.round(info.pop / f.properties.area_km2);
    f.properties.pop_source = `wikipedia:${info.title}`;
  } else {
    stillMissing.push(f.properties.name);
  }
}

fs.writeFileSync(wardsPath, JSON.stringify(wardsFC));
console.log('Updated ninhbinh_wards.geojson. Still missing:', stillMissing.length, stillMissing);
