// 从 oxygennotincluded.wiki.gg 拉小动物 + 植物图标 → public/oni-icons/<id>.png。
// 名字：dump 的 nameZh(中文) 反查 po 得英文，对复数生成候选名逐个试。
// 慢速(1.2s) + 429 退避 + 可续传(_wiki-creature-done.json)。

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'oni-icons');
mkdirSync(OUT, { recursive: true });
const DONE_FILE = join(OUT, '_wiki-creature-done.json');
const SA = process.env.ONI_SA ||
  join(homedir(), 'Library/Application Support/Steam/steamapps/common/OxygenNotIncluded/OxygenNotIncluded.app/Contents/Resources/Data/StreamingAssets');

// ---- po 反查 zh→en ----
function parsePo(text) {
  const q = (l) => { const a = l.indexOf('"'), b = l.lastIndexOf('"'); return a < 0 || b <= a ? '' : l.slice(a + 1, b).replace(/\\"/g, '"'); };
  const map = new Map();
  for (const blk of text.split(/\r?\n\r?\n/)) {
    let f = null, c = '', i = '', s = '';
    for (const ln of blk.split(/\r?\n/)) {
      if (ln.startsWith('#')) continue;
      if (ln.startsWith('msgctxt')) { f = 'c'; c += q(ln); }
      else if (ln.startsWith('msgid')) { f = 'i'; i += q(ln); }
      else if (ln.startsWith('msgstr')) { f = 's'; s += q(ln); }
      else if (ln.trimStart().startsWith('"')) { const v = q(ln); if (f === 'c') c += v; else if (f === 'i') i += v; else if (f === 's') s += v; }
    }
    if (c) map.set(c, { en: i.replace(/<[^>]*>/g, '').trim(), zh: s.replace(/<[^>]*>/g, '').trim() });
  }
  return map;
}
const po = parsePo(readFileSync(join(SA, 'strings/strings_preinstalled_zh_klei.po'), 'utf8'));
const zh2en = new Map();
for (const { en, zh } of po.values()) if (zh && en && !zh2en.has(zh)) zh2en.set(zh, en);
const strip = (s) => (s || '').replace(/<[^>]*>/g, '').trim();

// 候选英文名（处理复数）
function candidates(en) {
  if (!en) return [];
  const set = [en];
  if (/ies$/.test(en)) set.push(en.replace(/ies$/, 'y'));
  if (/es$/.test(en)) set.push(en.replace(/es$/, ''));
  if (/s$/.test(en)) set.push(en.replace(/s$/, ''));
  return [...new Set(set)];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fetchPng(name) {
  const url = `https://oxygennotincluded.wiki.gg/wiki/Special:FilePath/${encodeURIComponent(name)}.png`;
  for (let a = 0; a < 4; a++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'ONI-Canvas/0.1 (personal calculator)' } });
    if (res.status === 429) { await sleep(5000 * (a + 1)); continue; }
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 500 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
    return buf;
  }
  return null;
}

const critters = JSON.parse(readFileSync(join(ROOT, 'src/data/oni/dump/critters.json'), 'utf8'));
const plants = JSON.parse(readFileSync(join(ROOT, 'src/data/oni/dump/plants.json'), 'utf8'));
const items = [
  ...critters.map((c) => ({ id: c.id, en: zh2en.get(strip(c.nameZh)) })),
  ...plants.map((p) => ({ id: p.id, en: zh2en.get(strip(p.nameZh)) })),
];

const done = new Set(existsSync(DONE_FILE) ? JSON.parse(readFileSync(DONE_FILE, 'utf8')) : []);
const todo = items.filter((it) => it.en && !done.has(it.id));
console.log(`待下载: ${todo.length} (小动物${critters.length}+植物${plants.length}, 已完成 ${done.size})`);

const fail = [];
let n = 0;
for (const it of todo) {
  let buf = null, used = null;
  for (const cand of candidates(it.en)) {
    buf = await fetchPng(cand);
    if (buf) { used = cand; break; }
    await sleep(400);
  }
  if (buf) {
    await sharp(buf).resize({ width: 128, height: 128, fit: 'inside', withoutEnlargement: true }).png().toFile(join(OUT, `${it.id}.png`));
    done.add(it.id);
  } else {
    fail.push(`${it.id}(${it.en})`);
  }
  if (++n % 10 === 0) { writeFileSync(DONE_FILE, JSON.stringify([...done])); console.log(`  ${n}/${todo.length}`); }
  await sleep(1000);
}
writeFileSync(DONE_FILE, JSON.stringify([...done]));
console.log(`\n完成: ${done.size}/${items.filter((i) => i.en).length}, 失败 ${fail.length}`);
if (fail.length) console.log('失败:', fail.slice(0, 40).join(' | '));
