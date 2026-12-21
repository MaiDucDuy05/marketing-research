import fs from 'node:fs';
import path from 'node:path';
import through2 from 'through2';
import parseOSM from 'osm-pbf-parser';

const pbfPath = path.resolve('..', 'vietnam-261214.osm.pbf');
const osm = parseOSM();

let counts = { node: 0, way: 0, relation: 0 };
const adminRelations = [];

fs.createReadStream(pbfPath)
  .pipe(osm)
  .pipe(
    through2.obj(function (items, enc, next) {
      for (const item of items) {
        counts[item.type] = (counts[item.type] || 0) + 1;
        if (item.type === 'relation' && item.tags?.boundary === 'administrative') {
          const level = item.tags.admin_level;
          const name = item.tags.name || item.tags['name:vi'] || '';
          if (level === '4' || name.includes('Ninh Bình') || name.includes('Hà Nam') || name.includes('Nam Định')) {
            adminRelations.push({
              id: item.id,
              level,
              name,
              name_en: item.tags['name:en'] || '',
              wikidata: item.tags.wikidata || '',
              membersCount: item.members?.length || 0,
            });
          }
        }
      }
      next();
    })
  )
  .on('finish', () => {
    console.log('Counts:', counts);
    console.log('Matching admin relations:', JSON.stringify(adminRelations, null, 2));
  });
