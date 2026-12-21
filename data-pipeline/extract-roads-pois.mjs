import fs from 'node:fs';
import path from 'node:path';
import through2 from 'through2';
import parseOSM from 'osm-pbf-parser';
import bbox from '@turf/bbox';

const pbfPath = path.resolve('..', 'vietnam-261214.osm.pbf');
const rawDir = path.resolve('..', 'data', 'raw');

const nbProvince = JSON.parse(
  fs.readFileSync(path.join(rawDir, 'ninhbinh_province.geojson'), 'utf8')
);
const [minLon, minLat, maxLon, maxLat] = bbox(nbProvince);
// Small padding for boundary-crossing ways
const pad = 0.01;
const BBOX = [minLon - pad, minLat - pad, maxLon + pad, maxLat + pad];
console.log('Ninh Binh BBOX:', BBOX);

const POI_KEYS = [
  'amenity',
  'shop',
  'healthcare',
  'tourism',
  'leisure',
  'sport',
  'historic',
  'man_made',
  'aeroway',
  'railway',
  'public_transport',
  'industrial',
  'office',
  'craft',
];

function classifyPoi(tags) {
  if (tags.office || tags.industrial === 'factory' || tags.company) {
    return { category: 'Doanh nghiệp / Văn phòng', sub: tags.office || tags.industrial || 'company' };
  }
  if (tags.amenity) {
    const a = tags.amenity;
    if (['school', 'university', 'college', 'kindergarten', 'language_school'].includes(a))
      return { category: 'Giáo dục', sub: a };
    if (['hospital', 'clinic', 'doctors', 'dentist', 'pharmacy'].includes(a))
      return { category: 'Y tế', sub: a };
    if (['bank', 'atm', 'bureau_de_change'].includes(a))
      return { category: 'Tài chính / Ngân hàng', sub: a };
    if (['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'food_court', 'ice_cream', 'biergarten'].includes(a))
      return { category: 'Ẩm thực / F&B', sub: a };
    if (['marketplace', 'fuel', 'charging_station', 'car_wash', 'parking'].includes(a))
      return { category: 'Thương mại / Dịch vụ', sub: a };
    if (['police', 'townhall', 'courthouse', 'post_office', 'fire_station', 'community_centre', 'social_facility'].includes(a))
      return { category: 'Hành chính / Công cộng', sub: a };
    if (['place_of_worship'].includes(a))
      return { category: 'Văn hóa / Tôn giáo', sub: a };
    return { category: 'Tiện ích khác', sub: a };
  }
  if (tags.shop) return { category: 'Bán lẻ / Cửa hàng', sub: tags.shop };
  if (tags.healthcare) return { category: 'Y tế', sub: tags.healthcare };
  if (tags.tourism) return { category: 'Du lịch / Lưu trú', sub: tags.tourism };
  if (tags.leisure || tags.sport) return { category: 'Giải trí / Thể thao', sub: tags.leisure || tags.sport };
  if (tags.public_transport || tags.railway || tags.aeroway)
    return { category: 'Giao thông / Vận tải', sub: tags.public_transport || tags.railway || tags.aeroway };
  return { category: 'Khác', sub: tags.historic || tags.man_made || tags.craft || 'other' };
}

function classifyRoad(highway) {
  if (['motorway', 'motorway_link', 'trunk', 'trunk_link'].includes(highway)) return 'arterial_major';
  if (['primary', 'primary_link', 'secondary', 'secondary_link'].includes(highway)) return 'arterial';
  if (['tertiary', 'tertiary_link'].includes(highway)) return 'collector';
  if (['residential', 'living_street', 'unclassified'].includes(highway)) return 'street';
  if (['service', 'alley', 'footway', 'path', 'pedestrian', 'track', 'cycleway'].includes(highway)) return 'alley';
  return 'other';
}

const nodeCoords = new Map();
const roadsStream = fs.createWriteStream(path.join(rawDir, 'ninhbinh_roads.ndjson'));
const poisStream = fs.createWriteStream(path.join(rawDir, 'ninhbinh_pois.ndjson'));

let nodeCount = 0;
let roadCount = 0;
let poiNodeCount = 0;
let poiWayCount = 0;
let sawWay = false;
let nodesAfterWay = 0;

const osm = parseOSM();
fs.createReadStream(pbfPath)
  .pipe(osm)
  .pipe(
    through2.obj(function (items, enc, next) {
      for (const item of items) {
        if (item.type === 'node') {
          if (sawWay) nodesAfterWay++;
          const { lon, lat, tags } = item;
          if (lon >= BBOX[0] && lon <= BBOX[2] && lat >= BBOX[1] && lat <= BBOX[3]) {
            nodeCoords.set(item.id, [lon, lat]);
            nodeCount++;
            if (tags && POI_KEYS.some((k) => tags[k])) {
              const cls = classifyPoi(tags);
              const feat = {
                type: 'Feature',
                properties: {
                  osm_id: item.id,
                  osm_type: 'node',
                  name: tags.name || tags['name:vi'] || '',
                  category: cls.category,
                  subcategory: cls.sub,
                  phone: tags.phone || tags['contact:phone'] || null,
                  website: tags.website || tags['contact:website'] || null,
                  address: tags['addr:full'] || [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ') || null,
                  tags,
                },
                geometry: { type: 'Point', coordinates: [lon, lat] },
              };
              poisStream.write(JSON.stringify(feat) + '\n');
              poiNodeCount++;
            }
          }
        } else if (item.type === 'way') {
          sawWay = true;
          const tags = item.tags || {};
          if (tags.highway) {
            const coords = [];
            for (const nid of item.refs) {
              const c = nodeCoords.get(nid);
              if (c) coords.push(c);
            }
            if (coords.length >= 2) {
              const feat = {
                type: 'Feature',
                properties: {
                  osm_id: item.id,
                  name: tags.name || tags['name:vi'] || '',
                  highway: tags.highway,
                  road_class: classifyRoad(tags.highway),
                  oneway: tags.oneway || null,
                  surface: tags.surface || null,
                  lanes: tags.lanes ? Number(tags.lanes) || null : null,
                },
                geometry: { type: 'LineString', coordinates: coords },
              };
              roadsStream.write(JSON.stringify(feat) + '\n');
              roadCount++;
            }
          } else if (POI_KEYS.some((k) => tags[k])) {
            const coords = [];
            for (const nid of item.refs) {
              const c = nodeCoords.get(nid);
              if (c) coords.push(c);
            }
            if (coords.length >= 1) {
              const cx = coords.reduce((s, c) => s + c[0], 0) / coords.length;
              const cy = coords.reduce((s, c) => s + c[1], 0) / coords.length;
              const cls = classifyPoi(tags);
              const feat = {
                type: 'Feature',
                properties: {
                  osm_id: item.id,
                  osm_type: 'way',
                  name: tags.name || tags['name:vi'] || '',
                  category: cls.category,
                  subcategory: cls.sub,
                  phone: tags.phone || tags['contact:phone'] || null,
                  website: tags.website || tags['contact:website'] || null,
                  address: tags['addr:full'] || [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ') || null,
                  tags,
                },
                geometry: { type: 'Point', coordinates: [cx, cy] },
              };
              poisStream.write(JSON.stringify(feat) + '\n');
              poiWayCount++;
            }
          }
        }
      }
      next();
    })
  )
  .on('finish', () => {
    roadsStream.end();
    poisStream.end();
    console.log({
      nbNodesInBbox: nodeCount,
      nodesAfterWay,
      roadCount,
      poiNodeCount,
      poiWayCount,
    });
  });
