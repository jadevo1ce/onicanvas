// 把 dump 的 foods/geysers/equipment/diseases 清理成数据库就绪格式 → src/data/oni/*.json
// 解析中文名、元素名、计算间歇泉平均产率、属性/效果中文化。dump 缺则跳过该类。

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SA = process.env.ONI_SA ||
  join(homedir(), 'Library/Application Support/Steam/steamapps/common/OxygenNotIncluded/OxygenNotIncluded.app/Contents/Resources/Data/StreamingAssets');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const dumpPath = (f) => join(ROOT, 'src/data/oni/dump', f);
const readDump = (f) => (existsSync(dumpPath(f)) ? readJson(dumpPath(f)) : null);
const outPath = (f) => join(ROOT, 'src/data/oni', f);

// po：取 msgctxt→中文 + 反查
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
const strip = (s) => (s || '').replace(/<[^>]*>/g, '').replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim();

// 元素中文名（materials + 综合名称表兜底）
const materials = readJson(outPath('materials.json'));
const names = readJson(outPath('names.json'));
const norm = (s) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const elName = new Map(materials.map((m) => [m.id, m.name]));
const nameOf = (id) => elName.get(id) || names[norm(id)] || id;

// 属性 id → 中文（STRINGS.DUPLICANTS.ATTRIBUTES.<X>.NAME）
function attrName(id) {
  const k = `STRINGS.DUPLICANTS.ATTRIBUTES.${id.toUpperCase()}.NAME`;
  return strip(po.get(k)) || id;
}
// 间歇泉 id → 中文（STRINGS.CREATURES.SPECIES.GEYSER.<ID>.NAME）
function geyserName(id) {
  const k = `STRINGS.CREATURES.SPECIES.GEYSER.${(id || '').toUpperCase()}.NAME`;
  return strip(po.get(k)) || id;
}
// 食物品质 int → 形容词（恶心/糟糕/低劣/标准/良好/优秀/杰出/极佳）
function foodQuality(q) {
  const key = q < 0 ? `MINUS_${-q}` : q === 0 ? 'ZERO' : `PLUS_${q}`;
  return strip(po.get(`STRINGS.DUPLICANTS.NEEDS.FOOD_QUALITY.ADJECTIVES.${key}`)) || `品质 ${q}`;
}

const summary = [];

// ---- 食物与会腐烂的食物物品 ----
// `Edible` 的 spoilTime 仍会为若干明确设置 CanRot=false 的食物保留；
// 仅凭 spoilTime 不能判断是否真的会腐烂。当前 Dumper 没有导出 CanRot，
// 因此把程序集审计确认的例外保留在生成器中，避免重跑提取后回归。
const nonRotFoodIds = new Set([
  'FieldRation',
  'BasicForagePlant',
  'ForestForagePlant',
  'SwampForagePlant',
  'IceCavesForagePlant',
  'GardenForagePlant',
  'Pemmican',
  'MusselTongue',
  'FruitCake',
]);
const foodsDump = readDump('foods.json');
if (foodsDump) {
  const foods = foodsDump
    // FoodInfo 还包含拟种、硬肉等 0 kcal 原料；只要有腐烂时间就必须保留，
    // 否则 processes 无法生成它们的「食物腐烂」驱动。实际可食用列表另按 calories > 0 筛选。
    .filter((f) => f.calories > 0 || f.spoilTime_s > 0)
    .map((f) => ({
      id: f.id,
      name: nameOf(f.id),
      nameEn: f.id,
      calories: Math.round(f.calories / 1000), // 游戏内部存 calories，显示 kcal = /1000
      quality: f.quality,
      qualityName: foodQuality(f.quality),
      spoilCycles: f.spoilTime_s ? Math.round((f.spoilTime_s / 600) * 10) / 10 : null,
      ...(nonRotFoodIds.has(f.id) ? { canRot: false } : {}),
      effects: (f.effects || []).map((e) => strip(po.get(`STRINGS.DUPLICANTS.MODIFIERS.${e.toUpperCase()}.NAME`)) || e),
    }))
    .sort((a, b) => b.calories - a.calories);
  writeFileSync(outPath('foods.json'), JSON.stringify(foods, null, 2) + '\n');
  summary.push(`食物: ${foods.length}`);
}

// ---- 间歇泉：平均产率 = 活跃期均值 × 年活跃占比；峰值 = 活跃期均值 ÷ 喷发占比 ----
const geysersDump = readDump('geysers.json');
if (geysersDump) {
  const avg = (a, b) => (a + b) / 2;
  const round = (n, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;
  let existingById = new Map();
  try {
    existingById = new Map(JSON.parse(readFileSync(outPath('geysers.json'), 'utf8')).map((g) => [g.id, g]));
  } catch {}
  const geysers = geysersDump.map((g) => {
    const activeAvg = avg(g.minRatePerCycle, g.maxRatePerCycle) * 1000 / 600; // 非休眠活跃期均值 g/s
    const iterPct = avg(g.minIterationPercent, g.maxIterationPercent); // 喷发/(喷发+空闲)
    const yearPct = avg(g.minYearPercent, g.maxYearPercent); // 活跃年/(活跃+休眠)
    const old = existingById.get(g.id) || {};
    return {
      id: g.id,
      name: g.name ? strip(g.name) : geyserName(g.id),
      element: g.element,
      elementName: nameOf(g.element),
      tempC: round(g.temperature - 273.15),
      avgRate: round(activeAvg * yearPct),
      avgMin: round(g.minRatePerCycle * 1000 / 600 * g.minYearPercent),
      avgMax: round(g.maxRatePerCycle * 1000 / 600 * g.maxYearPercent),
      activeAvg: round(activeAvg),
      peakRate: round(iterPct > 0 ? activeAvg / iterPct : 0),
      activePct: round(yearPct * 100),
      rateMin: round(g.minRatePerCycle),
      rateMax: round(g.maxRatePerCycle),
      iterLenMin: round(g.minIterationLength, 3),
      iterLenMax: round(g.maxIterationLength, 3),
      iterPctMin: round(g.minIterationPercent, 6),
      iterPctMax: round(g.maxIterationPercent, 6),
      yearLenMin: round(g.minYearLength, 3),
      yearLenMax: round(g.maxYearLength, 3),
      yearPctMin: round(g.minYearPercent, 6),
      yearPctMax: round(g.maxYearPercent, 6),
      ...(old.dlc ? { dlc: old.dlc } : {}),
      ...(old.tuneMat ? { tuneMat: old.tuneMat, tuneQtyKg: old.tuneQtyKg, tuneTempC: old.tuneTempC } : {}),
    };
  }).sort((a, b) => a.elementName.localeCompare(b.elementName, 'zh'));
  writeFileSync(outPath('geysers.json'), JSON.stringify(geysers, null, 2) + '\n');
  summary.push(`间歇泉: ${geysers.length}`);
}

// ---- 装备 ----
const equipDump = readDump('equipment.json');
if (equipDump) {
  const slotName = (s) => strip(po.get(`STRINGS.EQUIPMENT.SLOTS.${(s || '').toUpperCase()}.NAME`)) || s;
  const equipment = equipDump
    .filter((e) => e.name && !e.name.startsWith('MISSING'))
    .map((e) => ({
      id: e.id,
      name: strip(e.name),
      slot: slotName(e.slot),
      mass: e.mass,
      modifiers: (e.modifiers || []).map((m) => ({ attr: attrName(m.attr), value: m.value, text: strip(m.text) })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  writeFileSync(outPath('equipment.json'), JSON.stringify(equipment, null, 2) + '\n');
  summary.push(`装备: ${equipment.length}`);
}

// ---- 疾病 ----
const disDump = readDump('diseases.json');
if (disDump) {
  const diseases = disDump.map((d) => ({
    id: d.id,
    name: strip(d.name),
    desc: strip(d.desc),
    minTempC: d.minViableTemp != null ? Math.round((d.minViableTemp - 273.15) * 10) / 10 : null,
    maxTempC: d.maxViableTemp != null ? Math.round((d.maxViableTemp - 273.15) * 10) / 10 : null,
  })).sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  writeFileSync(outPath('diseases.json'), JSON.stringify(diseases, null, 2) + '\n');
  summary.push(`疾病: ${diseases.length}`);
}

// ---- 建造材料：类别 → 可用元素（MaterialSelector）----
const matClassDump = readDump('material-classes.json');
if (matClassDump) {
  const tagName = (id) => strip(po.get(`STRINGS.MISC.TAGS.${id.toUpperCase()}`)) || nameOf(id);
  const matClasses = matClassDump
    .map((c) => ({
      id: c.id,
      name: tagName(c.id),
      desc: strip(po.get(`STRINGS.MISC.TAGS.${c.id.toUpperCase()}_DESC`)) || '',
      materials: (c.validMaterials || []).map((m) => ({ id: m, name: nameOf(m) })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  writeFileSync(outPath('material-classes.json'), JSON.stringify(matClasses, null, 2) + '\n');
  summary.push(`建造材料: ${matClasses.length}`);
}

// ---- 房间：dump 的 RoomType.Id/Name 是字段(Traverse.Property 拿不到→null)，改从 po 的 ROOMS.TYPES.* 直接构建 ----
{
  const rooms = [];
  for (const [key, zh] of po) {
    const m = key.match(/^STRINGS\.ROOMS\.TYPES\.([A-Z0-9_]+)\.NAME$/);
    if (!m || !zh) continue;
    const id = m[1];
    rooms.push({
      id,
      name: strip(zh),
      effect: strip(po.get(`STRINGS.ROOMS.TYPES.${id}.EFFECT`)) || null,
      desc: strip(po.get(`STRINGS.ROOMS.TYPES.${id}.TOOLTIP`)) || strip(po.get(`STRINGS.ROOMS.TYPES.${id}.DESCRIPTION`)) || '',
    });
  }
  rooms.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  if (rooms.length) {
    writeFileSync(outPath('rooms.json'), JSON.stringify(rooms, null, 2) + '\n');
    summary.push(`房间: ${rooms.length}`);
  }
}

// ---- 复制人：单条「复制人」条目，含基础属性表（对齐 codex 的单一复制人页）----
const dupDump = readDump('duplicant-attributes.json');
if (dupDump) {
  const attrs = dupDump
    // 只留玩家可见的技能属性：去掉 MISSING、含英文(Maximum/Minimum 内部上下限等)的内部属性
    .filter((a) => a.name && !/[a-zA-Z]{3,}/.test(a.name))
    .map((a) => ({ id: a.id, name: strip(a.name), baseValue: a.baseValue, desc: strip(a.desc) }));
  const bio = readDump('duplicant-biology.json'); // codex 实际展示的生物学
  const duplicants = [{ id: 'MinionConfig', name: '复制人', biology: bio || null, attributes: attrs }];
  writeFileSync(outPath('duplicants.json'), JSON.stringify(duplicants, null, 2) + '\n');
  summary.push(`复制人属性: ${attrs.length}`);
}

console.log(summary.length ? summary.join(' | ') : '无 dump 数据（先重抓游戏）');
