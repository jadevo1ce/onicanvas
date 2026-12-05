// 生成丰富的 ONI 数据库 Excel（多 sheet + 嵌入图标）→ ONI-数据库.xlsx
import ExcelJS from 'exceljs';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const ICONS = join(ROOT, 'public/oni-icons');

const materials = read('src/data/oni/materials.json');
const recipeData = read('src/data/oni/recipes.json');
const recipes = recipeData.recipes;
const matName = Object.fromEntries(materials.map((m) => [m.id, m.name]));
const extraName = Object.fromEntries((recipeData.extraMaterials || []).map((m) => [m.id, m.name]));
const nameOf = (id) => matName[id] || extraName[id] || (id === 'Power' ? '电力' : id);
const critters = read('src/data/oni/critters.json');
const plants = read('src/data/oni/plants.json');
const wikiRates = existsSync(join(ROOT, 'src/data/oni/wiki/creature-rates.json'))
  ? read('src/data/oni/wiki/creature-rates.json') : {};
const wikiStats = existsSync(join(ROOT, 'src/data/oni/wiki/creature-plant-stats.json'))
  ? read('src/data/oni/wiki/creature-plant-stats.json') : {};
const buildDump = read('src/data/oni/dump/buildings.json');
const buildById = Object.fromEntries(buildDump.map((b) => [b.id, b]));

// 转换关系图：某元素的生产者 / 消费者（建筑🏭 + 小动物🐾 + 植物🌿）
function producersOf(el) {
  const out = [];
  for (const r of recipes) if (r.outputs.some((p) => p.materialId === el)) out.push('🏭' + r.name);
  for (const c of critters) if ((c.diet || []).some((d) => d.producedElement === el)) out.push('🐾' + c.name);
  for (const p of plants) if (p.produces && p.produces.cropId === el) out.push('🌿' + p.name);
  return [...new Set(out)];
}
function consumersOf(el) {
  const out = [];
  for (const r of recipes) if (r.inputs.some((p) => p.materialId === el)) out.push('🏭' + r.name);
  for (const p of plants) if ((p.irrigation || []).some((x) => x.element === el) || (p.fertilization || []).some((x) => x.element === el)) out.push('🌿' + p.name);
  return [...new Set(out)];
}

const K = (kelvin) => (kelvin == null ? null : Math.round((kelvin - 273.15) * 100) / 100); // K→°C
const gsToKgCycle = (gs) => (gs == null ? null : Math.round(gs * 0.6 * 100) / 100); // g/s → kg/周期
const port = (arr) => (arr || []).map((p) => `${nameOf(p.materialId ?? p.element)} ${p.rate ?? p.rate_g_s}`).join('; ');

const wb = new ExcelJS.Workbook();
wb.creator = 'ONI-Canvas';

function sheet(name, columns, rows, iconId) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns.map((c) => ({ header: c.h, key: c.k, width: c.w || 14 }));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6B2C5F' } };
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).height = 22;
  rows.forEach((r, i) => {
    const row = ws.addRow(r.data);
    row.height = 30;
    row.alignment = { vertical: 'middle', wrapText: true };
    const id = iconId(r.src);
    const file = join(ICONS, `${id}.png`);
    if (id && existsSync(file)) {
      try {
        const imgId = wb.addImage({ filename: file, extension: 'png' });
        ws.addImage(imgId, { tl: { col: 0.15, row: i + 1.1 }, ext: { width: 34, height: 34 } });
      } catch { /* ignore */ }
    }
  });
  return ws;
}

// ---- 物质/元素 ----
sheet('物质', [
  { h: '图标', k: 'icon', w: 7 }, { h: 'ID', k: 'id', w: 18 }, { h: '中文名', k: 'zh', w: 14 },
  { h: '英文名', k: 'en', w: 18 }, { h: '相态', k: 'state', w: 8 }, { h: '分类', k: 'cat', w: 12 },
  { h: '比热容', k: 'shc', w: 9 }, { h: '热导率', k: 'tc', w: 9 }, { h: '摩尔质量', k: 'mm', w: 10 },
  { h: '毒性', k: 'tox', w: 8 }, { h: '光吸收', k: 'light', w: 8 }, { h: '辐射吸收', k: 'rad', w: 9 },
  { h: '低温相变°C', k: 'lt', w: 11 }, { h: '低温→', k: 'ltt', w: 12 },
  { h: '高温相变°C', k: 'ht', w: 11 }, { h: '高温→', k: 'htt', w: 12 },
  { h: '默认温度°C', k: 'dt', w: 11 }, { h: '满格kg', k: 'mass', w: 9 },
  { h: '转换为(谁产出)', k: 'prod', w: 40 }, { h: '用于(谁消耗)', k: 'cons', w: 40 },
  { h: '描述', k: 'desc', w: 40 },
], materials.map((m) => ({
  src: m,
  data: {
    id: m.id, zh: m.name, en: m.nameEn, state: m.state, cat: m.materialCategory || m.category,
    shc: m.specificHeatCapacity, tc: m.thermalConductivity, mm: m.molarMass, tox: m.toxicity,
    light: m.lightAbsorptionFactor, rad: m.radiationAbsorptionFactor,
    lt: K(m.lowTemp), ltt: m.lowTempTransitionTarget && nameOf(m.lowTempTransitionTarget),
    ht: K(m.highTemp), htt: m.highTempTransitionTarget && nameOf(m.highTempTransitionTarget),
    dt: K(m.defaultTemperature), mass: m.maxMass,
    prod: producersOf(m.id).join('  '), cons: consumersOf(m.id).join('  '),
    desc: m.desc,
  },
})), (m) => m.id);

// ---- 建筑 ----
sheet('建筑', [
  { h: '图标', k: 'icon', w: 7 }, { h: 'ID', k: 'id', w: 22 }, { h: '中文名', k: 'zh', w: 16 },
  { h: '耗电W', k: 'pc', w: 9 }, { h: '发电W', k: 'pg', w: 9 },
  { h: '输入(元素 速率g/s)', k: 'in', w: 32 }, { h: '输出(元素 速率g/s)', k: 'out', w: 32 },
  { h: '建造成本', k: 'cost', w: 18 }, { h: '建造时间s', k: 'ct', w: 9 },
  { h: '效果(游戏数据库)', k: 'eff', w: 50 },
  { h: '自热kW', k: 'sh', w: 9 }, { h: '排热kW', k: 'eh', w: 9 },
], recipes.map((r) => {
  const d = buildById[r.id] || {};
  return {
    src: r,
    data: {
      id: r.id, zh: r.name,
      pc: r.inputs.find((p) => p.materialId === 'Power')?.rate || 0,
      pg: r.outputs.find((p) => p.materialId === 'Power')?.rate || 0,
      in: port(r.inputs.filter((p) => p.materialId !== 'Power')),
      out: port(r.outputs.filter((p) => p.materialId !== 'Power')),
      cost: (d.cost || []).map((c) => `${c.material} ${c.massKg}kg`).join('; '),
      ct: d.constructionTime_s,
      eff: (d.descriptors || []).map((x) => x.text).join(' | '),
      sh: d.selfHeat_kW, eh: d.exhaustHeat_kW,
    },
  };
}), (r) => r.id);

// ---- 小动物 ----
function critterWiki(id) {
  const rows = wikiRates[id]?.rows || [];
  const mass = rows.find((x) => x.foodUnit === 'g/cycle');
  if (!mass) return {};
  return { eat: mass.foodVal ? Math.round(mass.foodVal / 100) / 10 : null, food: mass.food,
    prod: mass.product, prodKg: mass.productVal ? Math.round(mass.productVal / 100) / 10 : null };
}
sheet('小动物', [
  { h: '图标', k: 'icon', w: 7 }, { h: 'ID', k: 'id', w: 16 }, { h: '中文名', k: 'zh', w: 14 },
  { h: '英文名', k: 'en', w: 15 },
  { h: '吃/周期(wiki)', k: 'eat', w: 26 }, { h: '产/周期(wiki)', k: 'prod', w: 22 },
  { h: '产物(游戏)', k: 'gprod', w: 11 }, { h: '转化率', k: 'conv', w: 7 },
  { h: '卡路里/周期', k: 'cal', w: 11 }, { h: '寿命周期', k: 'life', w: 9 },
  { h: '宜居温度℃', k: 'temp', w: 12 }, { h: '繁殖', k: 'repro', w: 30 },
  { h: '装饰', k: 'decor', w: 14 }, { h: '占地', k: 'space', w: 7 },
  { h: '可吃种类', k: 'nfood', w: 8 }, { h: '描述', k: 'desc', w: 42 },
], critters.map((c) => {
  const d0 = c.diet?.[0];
  const w = wikiStats[c.id] || {};
  const allFoods = new Set();
  (c.diet || []).forEach((d) => (d.consumes || []).forEach((f) => allFoods.add(f)));
  return {
    src: c,
    data: {
      id: c.id, zh: c.name, en: c.nameEn,
      eat: w.eatPerCycle, prod: w.producesPerCycle,
      gprod: d0?.producedElement && nameOf(d0.producedElement), conv: d0?.producedConversionRate,
      cal: c.calorieLossPerSec ? Math.round((-c.calorieLossPerSec * 600) / 1000) : w.caloriesPerCycle,
      life: w.lifespanCycles, temp: w.tempLivableC,
      repro: w.reproduction, decor: w.decor, space: w.spaceTiles,
      nfood: allFoods.size, desc: c.desc,
    },
  };
}), (c) => c.id);

// ---- 小动物食谱(物质转化表) = 游戏数据库「食物」段 ----
// 吃kg/周期 = 卡路里/周期(kcal,来自wiki) ×1000 ÷ 卡路里/kg(游戏)；产kg = 吃kg × 转化率
const foodRows = [];
for (const c of critters) {
  const loss = c.calorieLossPerSec; // 游戏代谢值(每秒卡路里损耗,负)
  if (!loss) continue;
  let first = true;
  for (const d of c.diet || []) {
    for (const food of d.consumes || []) {
      if (!d.caloriesPerKg) continue;
      const eatKg = Math.round((-loss / d.caloriesPerKg) * 600 * 100) / 100; // 游戏公式
      const prodKg = Math.round(eatKg * (d.producedConversionRate || 0) * 100) / 100;
      foodRows.push({
        src: first ? c : {},
        data: {
          zh: c.name, food: nameOf(food), eat: eatKg,
          prod: d.producedElement && nameOf(d.producedElement), prodkg: prodKg, calkg: d.caloriesPerKg,
        },
      });
      first = false;
    }
  }
}
sheet('小动物食谱', [
  { h: '图标', k: 'icon', w: 7 }, { h: '小动物', k: 'zh', w: 14 }, { h: '食物', k: 'food', w: 16 },
  { h: '吃kg/周期', k: 'eat', w: 10 }, { h: '产物', k: 'prod', w: 12 }, { h: '产kg/周期', k: 'prodkg', w: 10 },
  { h: '卡路里/kg', k: 'calkg', w: 10 },
], foodRows, (c) => c.id);

// ---- 植物 ----
const cycleProduce = (p) => (p?.produces && p.produces.cropDuration_s ? Math.round(p.produces.numProduced / (p.produces.cropDuration_s / 600) * 100) / 100 : null);
sheet('植物', [
  { h: '图标', k: 'icon', w: 7 }, { h: 'ID', k: 'id', w: 18 }, { h: '中文名', k: 'zh', w: 14 },
  { h: '英文名', k: 'en', w: 16 },
  { h: '浇水kg/周期(游戏)', k: 'water', w: 18 }, { h: '施肥kg/周期(游戏)', k: 'fert', w: 18 },
  { h: '浇水(wiki)', k: 'wwater', w: 18 }, { h: '产出作物', k: 'crop', w: 13 }, { h: '产量kg/周期', k: 'cropkg', w: 11 },
  { h: '生长周期(wiki)', k: 'grow', w: 12 }, { h: '宜居温度℃', k: 'temp', w: 14 },
  { h: '光照', k: 'light', w: 9 }, { h: '大气需求', k: 'atmo', w: 22 }, { h: '描述', k: 'desc', w: 42 },
], plants.map((p) => {
  const w = wikiStats[p.id] || {};
  return {
    src: p,
    data: {
      id: p.id, zh: p.name, en: p.nameEn,
      water: (p.irrigation || []).map((x) => `${nameOf(x.element)} ${gsToKgCycle(x.rate_g_s)}`).join('; '),
      fert: (p.fertilization || []).map((x) => `${nameOf(x.element)} ${gsToKgCycle(x.rate_g_s)}`).join('; '),
      wwater: w.waterPerCycle, crop: p.produces && nameOf(p.produces.cropId), cropkg: cycleProduce(p),
      grow: w.growthTimeCycles, temp: w.tempLivableC, light: w.lightNeeded, atmo: w.atmosphere,
      desc: p.desc,
    },
  };
}), (p) => p.id);

const out = join(ROOT, 'ONI-数据库.xlsx');
await wb.xlsx.writeFile(out);
console.log(`✅ 生成: ${out}`);
console.log(`  物质 ${materials.length} | 建筑 ${recipes.length} | 小动物 ${critters.length} | 植物 ${plants.length}`);
console.log(`  小动物有wiki速率: ${critters.filter((c) => critterWiki(c.id).eat).length}`);
