// 把运行时 dump 的 buildings.json 转成计算器用的配方库 → src/data/oni/recipes.json
//   - 合并每个建筑的所有转化器(ElementConverter + EnergyGenerator)输入/输出
//   - 电力作为材料 Power（耗电=输入，发电=输出）
//   - 剥离建筑名的 TextMesh 标记
//   - 为不在 materials.json 的「类别标签」生成合成材料

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const readOpt = (p) => (existsSync(join(ROOT, p)) ? read(p) : null);

const buildings = read('src/data/oni/dump/buildings.json');
// ComplexRecipe（精炼/食物机等），可能尚未 dump。IceMachine 当前由状态机按
// 80 kDTU/s 动态冷却，不注册 ComplexRecipe；它在 iceMachineModel.ts 中单独建模。
const complexDump = readOpt('src/data/oni/dump/complex-recipes.json');
const materials = read('src/data/oni/materials.json');
const knownIds = new Set(materials.map((m) => m.id));
const buildingNameById = new Map(buildings.map((b) => [b.id, (b.name || '').replace(/<[^>]*>/g, '').trim()]));

const stripTags = (s) => (s || '').replace(/<[^>]*>/g, '').trim();
const round = (n) => Math.round(n * 1000) / 1000;

// 综合中文名表（种子/食物/物品…），合成材料用它取名，避免英文 id 覆盖 names.json
const namesTable = readOpt('src/data/oni/names.json') || {};
const norm = (s) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// build 菜单分类 id → 中文（STRINGS.UI.BUILDCATEGORIES.<X>.NAME）
const BUILD_CAT_NAMES = {
  AUTOMATION: '信号', BASE: '基地', CONVEYANCE: '运输', EQUIPMENT: '站台', FOOD: '食物',
  FURNITURE: '家具', HEP: '辐射', RADIATION: '辐射', HVAC: '通风', MEDICAL: '医疗',
  MISC: '装饰', DECOR: '装饰', OXYGEN: '氧气', PLUMBING: '水管', POWER: '电力',
  REFINING: '精炼', ROCKETRY: '火箭', UTILITIES: '实用',
};
const buildCatName = (raw) => (raw ? BUILD_CAT_NAMES[String(raw).toUpperCase()] || raw : null);

// 类别标签 → 中文名（dump 里作为消耗项出现，但不是具体元素）
const TAG_NAMES = {
  CombustibleLiquid: '可燃液体',
  PlastifiableLiquid: '可塑液体',
  BuildingWood: '木材',
  Compostable: '可堆肥物',
  Filter: '过滤介质',
  DreamJournal: '梦境日志',
  OrbitalResearchDatabank: '轨道研究数据库',
};

const extraMaterials = new Map();
function ensureMaterial(id) {
  if (knownIds.has(id) || extraMaterials.has(id)) return;
  const zh = TAG_NAMES[id] ?? namesTable[norm(id)] ?? id;
  extraMaterials.set(id, {
    id,
    name: zh,
    nameEn: id,
    category: 'other',
    unit: 'g/s',
    isTag: true,
  });
}

function mergePorts(target, element, rate) {
  if (!rate) return;
  ensureMaterial(element);
  target.set(element, round((target.get(element) ?? 0) + rate));
}

// 把单个转化器的 ports 合并（同一转化器内偶有重复元素），返回 {materialId,rate}[]
function convPorts(arr) {
  const m = new Map();
  for (const p of arr || []) mergePorts(m, p.element, p.rate_g_s);
  return [...m].map(([materialId, rate]) => ({ materialId, rate }));
}

const recipes = [];
for (const b of buildings) {
  // ★ 游戏铁律：每个 ElementConverter 单独成一条转化（绝不跨转化器合并求和）
  const converters = (b.converters || [])
    .map((conv) => ({
      source: conv.source, // ElementConverter / EnergyGenerator / FlushToilet / HandSanitizer / ElementConsumer
      continuous: conv.continuous !== false,
      inputs: convPorts(conv.inputs),
      outputs: convPorts(conv.outputs),
    }))
    .filter((c) => c.inputs.length || c.outputs.length);

  // BuildingElementEmitter 不在旧 dumper 的 ElementConverter 清单中。
  // U59 FertilizerMakerConfig 明确让它与唯一主转换同步启停：0.01kg/s Methane @349.15K。
  // 必须并入 #0，而不能伪造可独立分配台数的第二条配方。未来重跑提取也要保留该补遗。
  if (b.id === 'FertilizerMaker' && converters.length === 1
    && !converters[0].outputs.some((port) => port.materialId === 'Methane')) {
    ensureMaterial('Methane');
    converters[0].outputs.push({ materialId: 'Methane', rate: 10, temperatureC: 76 });
  }

  // U59 RubberMakerConfig uses a BuildingElementEmitter while the automatic
  // 100kg Latex -> 100kg Rubber recipe is active: 0.05kg/s CO2 @349.15K.
  // Keep it as an active converter here; process registration attaches it to
  // the real ComplexRecipe instead of exposing an independently runnable card.
  if (b.id === 'RubberMaker' && converters.length === 0) {
    ensureMaterial('CarbonDioxide');
    converters.push({
      source: 'BuildingElementEmitter',
      continuous: true,
      inputs: [],
      outputs: [{ materialId: 'CarbonDioxide', rate: 50, temperatureC: 76 }],
    });
  }

  // OilWellCap 的天然气来自 OilWellCap.AddGasPressure，而非 ElementConverter，旧 dumper
  // 同样看不到。它与采油 active 状态同步以 1/30kg/s 生成，并在泄压时以 300°C 排出。
  // 原油的 90°C 是最低温度（输入水更热时会继承），不能写成固定 temperatureC。
  if (b.id === 'OilWellCap' && converters.length === 1
    && !converters[0].outputs.some((port) => port.materialId === 'Methane')) {
    ensureMaterial('Methane');
    converters[0].outputs.push({ materialId: 'Methane', rate: round(1000 / 30), temperatureC: 300 });
  }

  // U59 MilkFatSeparator produces Caviar through MilkSeparator's
  // IConverterByproduct state machine rather than an ElementConverter, so the
  // runtime building dumper cannot see it. It is synchronized with the
  // FishMilk converter at 0.09kg/s and belongs on that same recipe branch.
  if (b.id === 'MilkFatSeparator') {
    const fishMilkConverter = converters.find((converter) => (
      converter.inputs.some((port) => port.materialId === 'FishMilk')
    ));
    if (fishMilkConverter && !fishMilkConverter.outputs.some((port) => port.materialId === 'Caviar')) {
      ensureMaterial('Caviar');
      fishMilkConverter.outputs.push({ materialId: 'Caviar', rate: 90 });
    }
  }

  const effects = (b.descriptors || []).map((d) => d.text).filter(Boolean);
  if (b.id === 'MilkFatSeparator' && !effects.some((text) => String(text).includes('鱼子酱'))) {
    const mucusIndex = effects.findIndex((text) => String(text).startsWith('粘蛋白：'));
    effects.splice(mucusIndex >= 0 ? mucusIndex + 1 : effects.length, 0, '鱼子酱：90克/秒');
  }
  if (b.id === 'OilWellCap' && !effects.some((text) => String(text).includes('天然气'))) {
    const crudeOilIndex = effects.findIndex((text) => String(text).startsWith('原油：'));
    effects.splice(crudeOilIndex >= 0 ? crudeOilIndex + 1 : effects.length, 0, '天然气：33.33克/秒');
  }

  // 全部建筑都收录（与游戏 codex 一致）：无转化的家具/门/瓷砖只显示成本/效果/装饰

  recipes.push({
    id: b.id,
    name: stripTags(b.name) || b.id,
    kind: 'building',
    // build 子分类(精炼/氧气/电力…)；火箭引擎走 SideScreen 不在 PLANORDER，归火箭
    buildCategory: buildCatName(b.buildCategory) || (/引擎|蛞蝓|太阳能舱|集装箱/.test(stripTags(b.name)) ? '火箭' : '其他'),
    converters, // ← per-converter，电力单列在 powerConsumed/Generated
    powerConsumed: b.powerConsumed_W || 0,
    powerGenerated: b.powerGenerated_W || 0,
    selfHeat_kW: b.selfHeat_kW ?? null,
    exhaustHeat_kW: b.exhaustHeat_kW ?? null,
    constructionTime_s: b.constructionTime_s ?? null,
    cost: (b.cost || []).map((c) => ({ material: c.material, massKg: c.massKg })),
    effects,
  });
}

recipes.sort((a, b) => a.name.localeCompare(b.name, 'zh'));

// ComplexRecipe（玩家选配方）→ 每条一卡，挂在制造它的建筑下（amount 是每次制造的 kg，带制造时长）
const complexRecipes = [];
for (const r of complexDump || []) {
  const fab = (r.fabricators || [])[0] || null;
  const port = (arr) => (arr || []).map((p) => {
    ensureMaterial(p.material);
    return { materialId: p.material, amountKg: round(p.amount) };
  });
  complexRecipes.push({
    id: r.id,
    fabricator: fab,
    // 只在建筑 dump 里有名字时填；否则留空，交给前端 nameOf（含 names.json 兜底）解析
    fabricatorName: (fab && buildingNameById.get(fab)) || null,
    time_s: r.time_s ?? null,
    ingredients: port(r.ingredients),
    results: port(r.results),
  });
}

const out = {
  recipes,
  complexRecipes,
  extraMaterials: [...extraMaterials.values()],
};
writeFileSync(
  join(ROOT, 'src/data/oni/recipes.json'),
  JSON.stringify(out, null, 2) + '\n',
  'utf8',
);

console.log(`配方: ${recipes.length} 条, ComplexRecipe: ${complexRecipes.length} 条, 合成材料(标签): ${extraMaterials.size}`);
const ng = recipes.find((r) => r.id === 'MethaneGenerator');
console.log('天然气发电机:', JSON.stringify(ng));
