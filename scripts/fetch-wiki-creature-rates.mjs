// 从 wiki 抓小动物食谱「绝对速率」(kg/周期) → src/data/oni/wiki/creature-rates.json
// 解析 {{CreatureDietRow|foodUnits={{Unit|140000|masspercycle}}|foodLabel=...|poopUnits=...|poopLabel=...}}
// 慢速 + 429 退避 + 可续传。

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUTDIR = join(ROOT, 'src/data/oni/wiki');
mkdirSync(OUTDIR, { recursive: true });
const OUT = join(OUTDIR, 'creature-rates.json');

const critters = JSON.parse(readFileSync(join(ROOT, 'src/data/oni/critters.json'), 'utf8'));
const existing = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function candidates(en) {
  if (!en) return [];
  const s = [en];
  if (/ies$/.test(en)) s.push(en.replace(/ies$/, 'y'));
  if (/ses$/.test(en)) s.push(en.replace(/es$/, ''));
  if (/s$/.test(en)) s.push(en.replace(/s$/, ''));
  return [...new Set(s)];
}

async function wikitext(page) {
  const u = `https://oxygennotincluded.wiki.gg/api.php?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json&redirects=1`;
  for (let a = 0; a < 4; a++) {
    const res = await fetch(u, { headers: { 'User-Agent': 'ONI-Canvas/0.1' } });
    if (res.status === 429) { await sleep(5000 * (a + 1)); continue; }
    if (!res.ok) return null;
    const j = await res.json();
    if (j?.error) return null;
    return j?.parse?.wikitext?.['*'] ?? '';
  }
  return null;
}

const unitVal = (s) => { const m = (s || '').match(/\{\{Unit\|([\d.]+)\|/); return m ? Number(m[1]) : null; };
const labelElem = (s) => {
  if (!s) return null;
  const m = s.match(/\{\{ElementTooltip\|([^}|]+)/) || s.match(/\{\{Pic\|\d+\|([^}|]+)/) || s.match(/\[\[([^\]|]+)/);
  return m ? m[1].trim() : null;
};
function param(tpl, name) {
  const i = tpl.indexOf(name + '=');
  if (i < 0) return '';
  let depth = 0, out = '';
  for (const ch of tpl.slice(i + name.length + 1)) {
    if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') depth--;
    else if (ch === '|' && depth <= 0) break;
    out += ch;
  }
  return out;
}
function parseRows(w) {
  return [...w.matchAll(/\{\{CreatureDietRow\|((?:[^{}]|\{\{[^{}]*\}\}|\{\{[^{}]*\{\{[^{}]*\}\}[^{}]*\}\})*)\}\}/g)]
    .map((m) => {
      const r = m[1];
      const fu = param(r, 'foodUnits'), pu = param(r, 'poopUnits');
      return {
        food: labelElem(param(r, 'foodLabel')),
        foodVal: unitVal(fu),
        foodUnit: /kcal/.test(fu) ? 'kcal/cycle' : /masspercycle/.test(fu) ? 'g/cycle' : (fu.match(/\|(\w+)\}\}/)?.[1] || ''),
        product: labelElem(param(r, 'poopLabel')),
        productVal: unitVal(pu),
      };
    })
    .filter((x) => x.food || x.product);
}

const todo = critters.filter((c) => c.nameEn && !existing[c.id]);
console.log(`待抓: ${todo.length} (已有 ${Object.keys(existing).length})`);
let n = 0, withRows = 0;
for (const c of todo) {
  let rows = null, page = null;
  for (const cand of candidates(c.nameEn)) {
    const w = await wikitext(cand);
    if (w && /CreatureDietRow/.test(w)) { rows = parseRows(w); page = cand; break; }
    if (w !== null) page = page || cand;
    await sleep(500);
  }
  existing[c.id] = { wikiPage: page, rows: rows || [] };
  if (rows && rows.length) withRows++;
  if (++n % 10 === 0) { writeFileSync(OUT, JSON.stringify(existing, null, 2)); console.log(`  ${n}/${todo.length} (有速率 ${withRows})`); }
  await sleep(900);
}
writeFileSync(OUT, JSON.stringify(existing, null, 2));
const total = Object.values(existing).filter((x) => x.rows && x.rows.length).length;
console.log(`\n完成: ${Object.keys(existing).length} 抓取, 其中 ${total} 个有绝对速率`);
