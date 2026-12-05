// 从 po 提取综合「id→中文名」表(食物/物品/标签/元素/建筑) → src/data/oni/names.json
// key 为规范化 id(大写去非字母数字)，app 里任何 id 都能查中文。

import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SA = process.env.ONI_SA ||
  join(homedir(), 'Library/Application Support/Steam/steamapps/common/OxygenNotIncluded/OxygenNotIncluded.app/Contents/Resources/Data/StreamingAssets');

function parsePo(text) {
  const q = (l) => { const a = l.indexOf('"'), b = l.lastIndexOf('"'); return a < 0 || b <= a ? '' : l.slice(a + 1, b).replace(/\\"/g, '"'); };
  const map = new Map();
  for (const blk of text.split(/\r?\n\r?\n/)) {
    let f = null, c = '', s = '';
    for (const ln of blk.split(/\r?\n/)) {
      if (ln.startsWith('#')) continue;
      if (ln.startsWith('msgctxt')) { f = 'c'; c += q(ln); }
      else if (ln.startsWith('msgid')) { f = 'i'; }
      else if (ln.startsWith('msgstr')) { f = 's'; s += q(ln); }
      else if (ln.trimStart().startsWith('"')) { const v = q(ln); if (f === 'c') c += v; else if (f === 's') s += v; }
    }
    if (c) map.set(c, s.replace(/<[^>]*>/g, '').trim());
  }
  return map;
}
const po = parsePo(readFileSync(join(SA, 'strings/strings_preinstalled_zh_klei.po'), 'utf8'));

const norm = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
// 提取 id 的 key 模式（优先级从高到低，先到先得）
const patterns = [
  /^STRINGS\.ELEMENTS\.([A-Z0-9_]+)\.NAME$/,
  /^STRINGS\.ITEMS\.FOOD\.([A-Z0-9_]+)\.NAME$/,
  /^STRINGS\.ITEMS\.INDUSTRIAL_PRODUCTS\.([A-Z0-9_]+)\.NAME$/,
  /^STRINGS\.ITEMS\.[A-Z_]+\.([A-Z0-9_]+)\.NAME$/,
  /^STRINGS\.BUILDINGS\.PREFABS\.([A-Z0-9_]+)\.NAME$/,
  /^STRINGS\.CREATURES\.SPECIES\.([A-Z0-9_.]+)\.NAME$/,
  /^STRINGS\.MISC\.TAGS\.([A-Z0-9_]+)$/,
];

const names = {};
const eggRe = /^STRINGS\.CREATURES\.SPECIES\.([A-Z0-9_]+)\.EGG_NAME$/;
// 种子名：SEEDS.<物种>.NAME → 规范化(物种)+SEED（对上种子 prefab id 如 BeanPlantSeed/MushroomSeed）
const seedRe = /^STRINGS\.CREATURES\.SPECIES\.SEEDS\.([A-Z0-9_]+)\.NAME$/;
// 幼体名：SPECIES.<物种>.BABY.NAME / .VARIANT_<变种>.BABY.NAME → id+BABY（对上 SnailBaby/SnailIronBaby）
const babyVariantRe = /^STRINGS\.CREATURES\.SPECIES\.([A-Z0-9_]+)\.VARIANT_([A-Z0-9_]+)\.BABY\.NAME$/;
const babyRe = /^STRINGS\.CREATURES\.SPECIES\.([A-Z0-9_]+)\.BABY\.NAME$/;
for (const [key, zh] of po) {
  if (!zh) continue;
  const seedM = key.match(seedRe);
  if (seedM) { const id = norm(seedM[1]) + 'SEED'; if (!names[id]) names[id] = zh; continue; }
  const bvM = key.match(babyVariantRe);
  if (bvM) { const id = norm(bvM[1]) + norm(bvM[2]) + 'BABY'; if (!names[id]) names[id] = zh; continue; }
  const bM = key.match(babyRe);
  if (bM) { const id = norm(bM[1]) + 'BABY'; if (!names[id]) names[id] = zh; continue; }
  // 蛋名：按 规范化(物种)+EGG 作 key（对上蛋 tag 如 HatchEgg）
  const eggM = key.match(eggRe);
  if (eggM) { const id = norm(eggM[1]) + 'EGG'; if (!names[id]) names[id] = zh; continue; }
  for (const re of patterns) {
    const m = key.match(re);
    if (m) {
      const id = norm(m[1].split('.').pop());
      if (!names[id]) names[id] = zh;
      break;
    }
  }
}

// 权威覆盖：游戏 dump 的全 prefab 显示名（GetProperName），key 用规范化 id，优先级最高
import { existsSync as _exists } from 'node:fs';
const prefabNamesPath = join(ROOT, 'src/data/oni/dump/prefab-names.json');
if (_exists(prefabNamesPath)) {
  const pn = JSON.parse(readFileSync(prefabNamesPath, 'utf8'));
  let merged = 0;
  for (const [id, nm] of Object.entries(pn)) {
    const zh = String(nm).replace(/<[^>]*>/g, '').trim();
    if (zh) { names[norm(id)] = zh; merged++; }
  }
  console.log(`权威 prefab 名覆盖: ${merged} 条`);
}

writeFileSync(join(ROOT, 'src/data/oni/names.json'), JSON.stringify(names, null, 0) + '\n');
console.log(`综合名称表: ${Object.keys(names).length} 条`);
const t = norm;
console.log('抽查:', ['FieldRation', 'MushBar', 'Meat', 'Lettuce', 'VineFruit', 'BasicForagePlant', 'Metal', 'BuildableRaw'].map((x) => `${x}=${names[t(x)] || '?'}`).join('  '));
