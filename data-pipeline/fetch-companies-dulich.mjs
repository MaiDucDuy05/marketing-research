import fs from 'node:fs';
import path from 'node:path';

const rawDir = path.resolve('..', 'data', 'raw');
fs.mkdirSync(rawDir, { recursive: true });

const CATEGORIES = [
  { cat: '1503', industry: 'Du lịch / Lữ hành', company_type: 'Doanh nghiệp lữ hành' },
  { cat: '1501', industry: 'Thương mại / Dịch vụ', company_type: 'Khách sạn / Lưu trú' },
  { cat: '1502', industry: 'Thương mại / Dịch vụ', company_type: 'Nhà hàng / Ẩm thực' },
  { cat: '1504', industry: 'Logistics / Vận tải / Cảng', company_type: 'Doanh nghiệp vận tải' },
  { cat: '1505', industry: 'Thương mại / Dịch vụ', company_type: 'Vui chơi / Giải trí' },
  { cat: '1506', industry: 'Thương mại / Dịch vụ', company_type: 'Làm đẹp / Spa' },
  { cat: '1507', industry: 'Thương mại / Dịch vụ', company_type: 'Cơ sở sản xuất / Mua sắm' },
];

const ENTITY_MAP = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ',
  '&agrave;': 'à', '&aacute;': 'á', '&acirc;': 'â', '&atilde;': 'ã',
  '&egrave;': 'è', '&eacute;': 'é', '&ecirc;': 'ê',
  '&igrave;': 'ì', '&iacute;': 'í',
  '&ograve;': 'ò', '&oacute;': 'ó', '&ocirc;': 'ô', '&otilde;': 'õ',
  '&ugrave;': 'ù', '&uacute;': 'ú', '&yacute;': 'ý',
  '&Agrave;': 'À', '&Aacute;': 'Á', '&Acirc;': 'Â', '&Atilde;': 'Ã',
  '&Egrave;': 'È', '&Eacute;': 'É', '&Ecirc;': 'Ê',
  '&Igrave;': 'Ì', '&Iacute;': 'Í',
  '&Ograve;': 'Ò', '&Oacute;': 'Ó', '&Ocirc;': 'Ô', '&Otilde;': 'Õ',
  '&Ugrave;': 'Ù', '&Uacute;': 'Ú', '&Yacute;': 'Ý',
  '&ndash;': '–', '&mdash;': '—', '&ldquo;': '"', '&rdquo;': '"',
  '&lsquo;': "'", '&rsquo;': "'",
};

function decodeHtml(s) {
  return (s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&[a-zA-Z]+;/g, (e) => ENTITY_MAP[e] ?? ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function stripTags(s) {
  return decodeHtml((s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, ' '));
}

function parseFields(text) {
  const clean = text.replace(/\r/g, '\n');
  const addrM = clean.match(/(?:Địa chỉ|Đ\/c|Trụ sở)\s*[:\-]\s*([^\n]+?)(?=(?:\s*(?:Điện thoại|ĐT|SĐT|Tel|Hotline|Email|Website|Giấy phép|Mã số thuế|GPKD|MST|Số GP)\s*[:\-])|\n|$)/i);
  const phoneM = clean.match(/(?:Điện thoại|ĐT|SĐT|Tel|Hotline)\s*[:\-]\s*([0-9.\-\s/+()]{7,40})/i);
  const emailM = clean.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const taxM = clean.match(/(?:Mã số thuế|MST|đăng ký kinh doanh|GPKD)\s*[:\-]?\s*([0-9\-]{10,14})/i);
  const webM = clean.match(/(?:Website|Web)\s*[:\-]\s*(https?:\/\/[^\s,;]+|(?:www\.)?[a-zA-Z0-9.-]+\.[a-z]{2,})/i);
  return {
    address: addrM ? addrM[1].replace(/[.;,\s]+$/, '').trim() : null,
    phone: phoneM ? phoneM[1].replace(/[.;,\s]+$/, '').trim() : null,
    email: emailM ? emailM[0].trim() : null,
    tax_code: taxM ? taxM[1].trim() : null,
    website: webM ? webM[1].trim() : null,
  };
}

function parseCards(html) {
  const items = [];
  const cardRe = /<div class="card-body">([\s\S]*?)<\/div>/gi;
  let m;
  while ((m = cardRe.exec(html)) !== null) {
    const body = m[1];
    const linkM = body.match(/href="(https:\/\/dulichninhbinh\.com\.vn\/item\/\d+)"[^>]*>\s*<h4[^>]*>([\s\S]*?)<\/h4>/i);
    if (!linkM) continue;
    const url = linkM[1];
    const name = decodeHtml(linkM[2].replace(/<[^>]+>/g, ''));
    const textM = body.match(/<p class="card-text">([\s\S]*?)<\/p>/i);
    const summary = textM ? stripTags(textM[1]) : '';
    items.push({ url, name, summary });
  }
  return items;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (compatible; NinhBinhMarketResearch/1.0)';

const results = [];
const seenUrls = new Set();

for (const { cat, industry, company_type } of CATEGORIES) {
  const url = `https://dulichninhbinh.com.vn/cat/${cat}`;
  console.log(`Fetching category ${cat} (${company_type})...`);
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) {
    console.warn(`Failed ${url}: ${res.status}`);
    continue;
  }
  const html = await res.text();
  const cards = parseCards(html);
  console.log(`  Found ${cards.length} cards on ${url}`);

  const pageUrls = [...new Set([...html.matchAll(/href="(https:\/\/dulichninhbinh\.com\.vn\/(?:index\.php\/)?cat\/\d+[^"]+)"/gi)]
    .map((m) => m[1])
    .filter((u) => /\d+\/\d+|page=|p=/.test(u)))];
  for (const pu of pageUrls.slice(0, 8)) {
    try {
      const pr = await fetch(pu, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
      if (!pr.ok) continue;
      cards.push(...parseCards(await pr.text()));
      await sleep(200);
    } catch {}
  }

  for (const card of cards) {
    if (seenUrls.has(card.url)) continue;
    seenUrls.add(card.url);
    if (cat === '1504' && /^(Ga |Bến xe|Cầu |Cảng |Tuyến )/i.test(card.name)) continue;
    if (card.name.includes('–') && card.name.length > 55) continue;

    let fields = parseFields(card.summary);
    if (!fields.address) {
      try {
        const dr = await fetch(card.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) });
        if (dr.ok) {
          const dhtml = await dr.text();
          const contentM = dhtml.match(/<div[^>]*class="[^"]*(?:detail|article|item-content|news-content|post-content)[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
          const detailText = stripTags(contentM ? contentM[1] : dhtml.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, ''));
          const dfields = parseFields(detailText);
          fields = {
            address: fields.address || dfields.address,
            phone: fields.phone || dfields.phone,
            email: fields.email || dfields.email,
            tax_code: fields.tax_code || dfields.tax_code,
            website: fields.website || dfields.website,
          };
        }
        await sleep(180);
      } catch {}
    }

    if (!fields.address) continue;
    results.push({
      tax_code: fields.tax_code,
      name: card.name,
      address: fields.address,
      industry_raw: industry,
      company_type,
      phone: fields.phone,
      email: fields.email,
      website: fields.website,
      source: 'dulichninhbinh_gov',
      source_url: card.url,
    });
  }
}

const outPath = path.join(rawDir, 'ninhbinh_dulich_companies.json');
fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
console.log(`Saved ${results.length} verified records to ${outPath}`);
