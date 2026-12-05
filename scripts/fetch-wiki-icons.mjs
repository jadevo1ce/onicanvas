// 从 oxygennotincluded.wiki.gg 按英文名(nameEn)拉元素图标 → public/oni-icons/<id>.png。
// 可续传：成功的记到 _wiki-done.json，重跑只补未完成的。对 wiki 友好：1.2s 间隔 + 429 退避重试。

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'oni-icons');
mkdirSync(OUT, { recursive: true });
const DONE_FILE = join(OUT, '_wiki-done.json');
// 个别元素的英文显示名与 Wiki 文件名不同；不能直接用 nameEn，否则固态汞会误下载 Mercury.png。
const WIKI_FILE_NAMES = {
  SolidMercury: 'Solid Mercury',
};

const materials = [
  ...JSON.parse(readFileSync(join(ROOT, 'src/data/oni/materials.json'), 'utf8')),
  // Stackable prefab material used by dining tables; it is intentionally not
  // part of the positive-calorie foods export or the element catalog.
  { id: 'Caviar', nameEn: 'Caviar' },
];
const done = new Set(existsSync(DONE_FILE) ? JSON.parse(readFileSync(DONE_FILE, 'utf8')) : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchIcon(nameEn) {
  const url = `https://oxygennotincluded.wiki.gg/wiki/Special:FilePath/${encodeURIComponent(nameEn)}.png`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'ONI-Canvas/0.1 (personal calculator)' } });
    if (res.status === 429) {
      const wait = 5000 * (attempt + 1);
      console.log(`  429, 等 ${wait / 1000}s 重试...`);
      await sleep(wait);
      continue;
    }
    if (!res.ok) return { status: res.status };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 500 || buf.toString('ascii', 1, 4) !== 'PNG') return { bad: buf.length };
    return { buf };
  }
  return { status: 429 };
}

const todo = materials.filter((m) => m.nameEn && !done.has(m.id));
console.log(`待补: ${todo.length} (已完成 ${done.size})`);

const fail = [];
let n = 0;
for (const m of todo) {
  try {
    const r = await fetchIcon(WIKI_FILE_NAMES[m.id] ?? m.nameEn);
    if (r.buf) {
      await sharp(r.buf).resize({ width: 128, height: 128, fit: 'inside', withoutEnlargement: true }).png().toFile(join(OUT, `${m.id}.png`));
      done.add(m.id);
    } else {
      fail.push(`${m.id}(${m.nameEn}):${r.status || 'bad' + r.bad}`);
    }
  } catch (e) {
    fail.push(`${m.id}:${e.message}`);
  }
  if (++n % 10 === 0) { writeFileSync(DONE_FILE, JSON.stringify([...done])); console.log(`  进度 ${n}/${todo.length}`); }
  await sleep(1200);
}

writeFileSync(DONE_FILE, JSON.stringify([...done]));
writeFileSync(join(OUT, '_wiki-fails.json'), JSON.stringify(fail, null, 2));
console.log(`\n完成: 已下载 ${done.size}/${materials.length}, 本轮失败 ${fail.length}`);
if (fail.length) console.log('失败:', fail.slice(0, 40).join(' | '));
