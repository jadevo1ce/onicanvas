// 从本地 ONI 提取「物质(元素)」完整数据 + 官方中文名/描述 → src/data/oni/materials.json
// 数据源（纯明文，免解包工具）：
//   - StreamingAssets/elements/{gas,liquid,solid,special}.yaml  元素全部物理属性
//   - StreamingAssets/strings/strings_preinstalled_zh_klei.po    官方中文 NAME + DESC
//
// 用法: node scripts/extract-oni-data.mjs   (ONI_SA=... 覆盖路径)

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..');
const DEFAULT_SA = join(
  homedir(),
  'Library/Application Support/Steam/steamapps/common/OxygenNotIncluded/OxygenNotIncluded.app/Contents/Resources/Data/StreamingAssets',
);
const SA = process.env.ONI_SA || DEFAULT_SA;
if (!existsSync(SA)) { console.error(`找不到 StreamingAssets：${SA}`); process.exit(1); }

function yamlFilesUnder(root) {
  if (!existsSync(root)) return [];
  const files = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...yamlFilesUnder(path));
    else if (/\.ya?ml$/i.test(entry.name)) files.push(path);
  }
  return files;
}

function collectContentIds(value, target) {
  if (Array.isArray(value)) {
    for (const item of value) collectContentIds(item, target);
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (key === 'content' && typeof child === 'string' && child.trim()) target.add(child.trim());
    collectContentIds(child, target);
  }
}

// “Solid 元素”只描述物态，不代表它会作为世界地形方格出现。挖掘来源必须
// 以 worldgen biome 的 content 为准，避免把胶合板、木材等松散产物当作天然矿层。
const biomeRoots = [
  join(SA, 'worldgen', 'biomes'),
  ...(
    existsSync(join(SA, 'dlc'))
      ? readdirSync(join(SA, 'dlc'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(SA, 'dlc', entry.name, 'worldgen', 'biomes'))
      : []
  ),
].filter(existsSync);
const naturalTerrainElementIds = new Set();
for (const root of biomeRoots) {
  for (const file of yamlFilesUnder(root)) {
    collectContentIds(yaml.load(readFileSync(file, 'utf8')), naturalTerrainElementIds);
  }
}

// ---- 解析 .po → key: { en, zh } ----
function parseQuoted(line) {
  const a = line.indexOf('"'), b = line.lastIndexOf('"');
  if (a < 0 || b <= a) return '';
  return line.slice(a + 1, b).replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
}
const stripTags = (s) => (s || '').replace(/<[^>]*>/g, '').trim();
function parsePo(text) {
  const map = new Map();
  for (const block of text.split(/\r?\n\r?\n/)) {
    let field = null, ctxt = '', id = '', str = '';
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('#')) continue;
      if (line.startsWith('msgctxt')) { field = 'c'; ctxt += parseQuoted(line); }
      else if (line.startsWith('msgid')) { field = 'i'; id += parseQuoted(line); }
      else if (line.startsWith('msgstr')) { field = 's'; str += parseQuoted(line); }
      else if (line.trimStart().startsWith('"')) {
        const v = parseQuoted(line);
        if (field === 'c') ctxt += v; else if (field === 'i') id += v; else if (field === 's') str += v;
      }
    }
    if (ctxt) map.set(ctxt, { en: stripTags(id), zh: stripTags(str) });
  }
  return map;
}
const po = parsePo(readFileSync(join(SA, 'strings', 'strings_preinstalled_zh_klei.po'), 'utf8'));
console.log(`译名条目：${po.size}`);

const STATE_TO_CATEGORY = { Gas: 'gas', Liquid: 'liquid', Solid: 'solid' };
const ELEMENT_FILES = ['gas.yaml', 'liquid.yaml', 'solid.yaml', 'special.yaml'];
const materials = [];

for (const file of ELEMENT_FILES) {
  const doc = yaml.load(readFileSync(join(SA, 'elements', file), 'utf8'));
  for (const el of doc?.elements ?? []) {
    if (el.isDisabled === true) continue;
    const locId = el.localizationID || `STRINGS.ELEMENTS.${String(el.elementId).toUpperCase()}.NAME`;
    const nameEntry = po.get(locId);
    const descEntry = po.get(locId.replace(/\.NAME$/, '.DESC'));

    materials.push({
      id: el.elementId,
      name: nameEntry?.zh || nameEntry?.en || el.elementId,
      nameEn: nameEntry?.en || el.elementId,
      desc: descEntry?.zh || '',
      descEn: descEntry?.en || '',
      category: STATE_TO_CATEGORY[el.state] ?? 'other',
      unit: 'g/s',
      state: el.state ?? 'Unknown',
      materialCategory: el.materialCategory ?? null,
      tags: el.tags ?? [],
      // 物理属性
      specificHeatCapacity: el.specificHeatCapacity ?? null,
      thermalConductivity: el.thermalConductivity ?? null,
      molarMass: el.molarMass ?? null,
      toxicity: el.toxicity ?? null,
      lightAbsorptionFactor: el.lightAbsorptionFactor ?? null,
      radiationAbsorptionFactor: el.radiationAbsorptionFactor ?? null,
      // 相变（含副产物：盐水→浓盐水 + 冰0.77）
      lowTemp: el.lowTemp ?? null,
      lowTempTransitionTarget: el.lowTempTransitionTarget ?? null,
      lowTempTransitionOreId: el.lowTempTransitionOreId ?? null,
      lowTempTransitionOreMassConversion: el.lowTempTransitionOreMassConversion ?? null,
      highTemp: el.highTemp ?? null,
      highTempTransitionTarget: el.highTempTransitionTarget ?? null,
      highTempTransitionOreId: el.highTempTransitionOreId ?? null,
      highTempTransitionOreMassConversion: el.highTempTransitionOreMassConversion ?? null,
      defaultTemperature: el.defaultTemperature ?? null,
      // 流动 / 质量
      maxMass: el.maxMass ?? null,
      defaultMass: el.defaultMass ?? null,
      minHorizontalFlow: el.minHorizontalFlow ?? null,
      minVerticalFlow: el.minVerticalFlow ?? null,
      flow: el.flow ?? null,
      // 升华 / 排气
      sublimateId: el.sublimateId ?? null,
      ...(el.sublimateRate != null ? { sublimateRate: el.sublimateRate } : {}),
      ...(el.sublimateEfficiency != null ? { sublimateEfficiency: el.sublimateEfficiency } : {}),
      ...(el.sublimateProbability != null ? { sublimateProbability: el.sublimateProbability } : {}),
      offGasPercentage: el.offGasPercentage ?? null,
      dlcId: el.dlcId ?? '',
    });
  }
}

materials.sort((a, b) => a.id.localeCompare(b.id));
mkdirSync(join(PROJECT_ROOT, 'src', 'data', 'oni'), { recursive: true });
writeFileSync(join(PROJECT_ROOT, 'src/data/oni/materials.json'), JSON.stringify(materials, null, 2) + '\n');
const naturalSolidMaterialIds = materials
  .filter((material) => material.category === 'solid' && naturalTerrainElementIds.has(material.id))
  .map((material) => material.id)
  .sort((a, b) => a.localeCompare(b));
writeFileSync(
  join(PROJECT_ROOT, 'src/data/oni/natural-solid-materials.json'),
  JSON.stringify(naturalSolidMaterialIds, null, 2) + '\n',
);

const withDesc = materials.filter((m) => m.desc).length;
const withPhase = materials.filter((m) => m.lowTempTransitionTarget || m.highTempTransitionTarget).length;
console.log(`自然地形固体：${naturalSolidMaterialIds.length}`);
console.log(`物质：${materials.length} | 有中文描述：${withDesc} | 有相变：${withPhase}`);
console.log('示例 Water:', JSON.stringify(materials.find((m) => m.id === 'Water'), null, 1).slice(0, 600));
