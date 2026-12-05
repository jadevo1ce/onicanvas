// 把 dump 的 critters/plants 清理成数据库就绪格式 → src/data/oni/critters.json, plants.json
// 剥离名字标记、加英文名(po反查)、描述(链接目标→DESC key)、物种 key。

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
const linkOf = (s) => (s || '').match(/<link="([^"]+)">/)?.[1] ?? null;

// 找描述：试若干 DESC key
function descOf(target) {
  if (!target) return { zh: '', en: '' };
  for (const k of [
    `STRINGS.CREATURES.SPECIES.${target}.DESC`,
    `STRINGS.CREATURES.SPECIES.${target}.FOOD.DESC`,
    `STRINGS.UI.GAMEOBJECTEFFECTS.CROPS.${target}.DESC`,
  ]) {
    const e = po.get(k);
    if (e) return { zh: e.zh, en: e.en };
  }
  return { zh: '', en: '' };
}

const wikiStats = JSON.parse(
  readFileSync(join(ROOT, 'src/data/oni/wiki/creature-plant-stats.json'), 'utf8'),
);

// 下蛋权重表（变异机制）：eggId → [{egg, weight}]，已归一化。来自反编译 EGG_CHANCES_*（见记忆 oni-critter-mechanics）。
// 第一项=本体蛋以外的项=变种蛋；养殖节点按此拆分产蛋（本体补种群、变种作副产）。
const eggChances = JSON.parse(
  readFileSync(join(ROOT, 'src/data/oni/egg-chances.json'), 'utf8'),
);

// 剪毛数据：critterId → {item, dropMassKg, growthCycles, initialPct, system, atmosphere?}。来自反编译 ScaleGrowthMonitor/WellFedShearable。
// 连续剪毛速率 = dropMassKg/growthCycles kg/周期；scale 型(毛鳞)需 targetAtmosphere、wellfed 型需喂食才长。
const shearData = JSON.parse(
  readFileSync(join(ROOT, 'src/data/oni/shear.json'), 'utf8'),
);

// Codex YAML 里有一批历史/大小写不同的 id；运行时 prefab id 才是画布、图标、配方使用的稳定 id。
// 这里把 codex id 作为别名写入数据，后续补 codex-only 植物时不会把已收录植物误判为缺失。
const PLANT_CODEX_ALIAS = {
  ForestTree: ['Forest_Tree'],
  Dinofern: ['DinoFern'],
  BeanPlant: ['Bean_Plant'],
  SpiceVine: ['Spice_Vine'],
  CarrotPlant: ['Carrotplant'],
  SuperWormPlant: ['SuperWormplant'],
  WormPlant: ['Wormplant'],
  TubeWorm: ['Tubeworm'],
};

const PLANT_MECHANICS = {
  FlyTrapPlant: { seedOnHarvest: true, carnivore: 'flytrap' },
  FilterPlant: { seedOnHarvest: true },
  Dinofern: { seedOnHarvest: false },
  DewDripperPlant: { seedOnHarvest: true, plantFiberKg: 2, allowFarmStation: false },
  // Decompiled CritterTrapPlantConfig destroys MutantPlant immediately after basic-plant setup.
  CritterTrapPlant: { seedOnHarvest: false, allowMutation: false, carnivore: 'crittertrap' },
  ColdWheat: { seedOnHarvest: false },
  DewPalm: { seedOnHarvest: true },
  Clam: { seedOnHarvest: true },
  ForestTreeBranch: { seedOnHarvest: false },
  KelpPlant: { seedOnHarvest: true },
  HardSkinBerryPlant: { seedOnHarvest: true, plantFiberKg: 12 },
  ForestTree: { seedOnHarvest: false },
  GasGrass: { seedOnHarvest: false },
  GardenFoodPlant: { seedOnHarvest: true },
  CarrotPlant: { seedOnHarvest: true },
  // Decompiled ButterflyPlantConfig destroys MutantPlant immediately after basic-plant setup.
  ButterflyPlant: { seedOnHarvest: false, allowMutation: false },
  BlueGrass: { seedOnHarvest: true },
  BeanPlant: { seedOnHarvest: false, plantFiberKg: 42 },
  BasicSingleHarvestPlant: { seedOnHarvest: true, plantFiberKg: 12, allowFarmStation: false },
  BasicFabricPlant: { seedOnHarvest: true },
  MushroomPlant: { seedOnHarvest: true },
  // Decompiled SaltySticksPlantConfig: ExtendEntityToBasicPlant(... can_tinker: false).
  SaltySticksPlant: { seedOnHarvest: true, plantFiberKg: 2, allowFarmStation: false },
  SpiceVine: { seedOnHarvest: true, plantFiberKg: 16 },
  SeaLettuce: { seedOnHarvest: true },
  PrickleFlower: { seedOnHarvest: true, plantFiberKg: 48 },
  PlanktonCoral: { seedOnHarvest: true },
  SuperWormPlant: { seedOnHarvest: true, plantFiberKg: 16 },
  SpaceTree: { seedOnHarvest: true },
  WormPlant: { seedOnHarvest: true, plantFiberKg: 8 },
  SaltPlant: { seedOnHarvest: true },
  UrchinPlant: { seedOnHarvest: true },
  // Decompiled TubeWormConfig: ExtendEntityToBasicPlant(... can_tinker: false).
  TubeWorm: { seedOnHarvest: true, allowFarmStation: false },
  SwampLily: { seedOnHarvest: true, plantFiberKg: 24 },
  SwampHarvestPlant: { seedOnHarvest: true },
  SeaTree: { seedOnHarvest: true, maxBranches: 8, allowMutation: false, special: 'seaTree' },
};

const PLANT_OVERRIDES = {
  // Arbor Tree branch is a generated crop-bearing child prefab, not a separately plantable crop.
  // Keep it addressable for old data/debugging, but hide it from database/process candidates.
  ForestTreeBranch: {
    name: '乔木树枝',
    nameEn: 'Arbor Tree Branch',
    desc: '乔木树的可收获分枝。',
    descEn: 'A harvestable branch grown by an Arbor Tree.',
    hidden: true,
    variantOf: 'ForestTree',
  },
  SeaTree: {
    name: '塔藻',
    nameEn: 'Tower Kelp',
    desc: '塔藻是一种水生植物，会在枝杈上长出藻蝌蚪。\n\n成熟的藻蝌蚪可以被收获，或在一段时间后自行释放。',
    descEn: 'Tower Kelps are aquatic plants that grow Kelpoles on their branches.\n\nMature Kelpoles can be harvested or will release themselves after a delay.',
    tempLivableC: '-25 to 125',
    decor: '+15 at range 2',
    growthTimeCycles: 3,
    atmosphere: 'Water, Polluted Water, Salt Water or Brine; 0.15 kg pressure',
  },
};

function clean(arr, extra) {
  return arr.map((x) => {
    const target = linkOf(x.nameZh);
    const d = descOf(target);
    const w = wikiStats[x.id] || {};
    return {
      id: x.id,
      name: strip(x.nameZh),
      nameEn: zh2en.get(strip(x.nameZh)) ?? x.id,
      species: target,
      desc: d.zh,
      descEn: d.en,
      animName: x.animName,
      // wiki 软属性（prefab 上没有的：寿命/温度/繁殖/装饰/占地/生长/光照）
      lifespanCycles: w.lifespanCycles ?? null,
      tempLivableC: w.tempLivableC ?? null,
      reproduction: w.reproduction ?? null,
      decor: w.decor ?? null,
      spaceTiles: w.spaceTiles ?? null,
      growthTimeCycles: w.growthTimeCycles ?? null,
      lightNeeded: w.lightNeeded ?? null,
      atmosphere: w.atmosphere ?? null,
      ...extra(x),
    };
  });
}

const critters = clean(JSON.parse(readFileSync(join(ROOT, 'src/data/oni/dump/critters.json'), 'utf8')), (c) => ({
  maxPoopKG: c.maxPoopKG,
  minCaloriesBeforePooping: c.minCaloriesBeforePooping,
  calorieLossPerSec: c.calorieLossPerSec ?? null,
  caloriesPerCycle: c.calorieLossPerSec ? Math.round(-c.calorieLossPerSec * 600 / 1000 * 100) / 100 : null,
  // 卡路里存量上限(胃容量, kcal)；孵化初始 = 0.9×它。不喂死亡时间见下 unfed*。
  maxCaloriesKcal: c.maxCalories ? Math.round(c.maxCalories / 1000) : null,
  // 不喂存活：胃能撑几周期 = 存量/(每周期燃烧)；从90%耗尽 = 0.9×它；驯化再 +10 周期(饿死计时)，野生不饿死。
  unfedDepleteCycles: c.maxCalories && c.calorieLossPerSec ? Math.round(0.9 * c.maxCalories / (-c.calorieLossPerSec * 600) * 10) / 10 : null,
  unfedSurvivalTameCycles: c.maxCalories && c.calorieLossPerSec ? Math.round((0.9 * c.maxCalories / (-c.calorieLossPerSec * 600) + 10) * 10) / 10 : null,
  // 游戏原版软属性（中文/数值，取代 wiki 英文）
  decorVal: c.decor ?? null,
  decorRange: c.decorRange ?? null,
  eggId: c.eggId ?? null,
  // 下蛋权重表（变异）：本体蛋 + 各变种蛋的归一化概率；非变异物种 = 单项 [{egg, weight:1}]。
  eggChances: c.eggId ? (eggChances[c.eggId] ?? [{ egg: c.eggId, weight: 1 }]) : null,
  // 剪毛（可剪毛物种才有）：物品/单次掉落/生长周期/初始成长度/系统类型。
  shear: shearData[c.id] ?? null,
  fertileCycles: c.fertileCycles != null ? Math.round(c.fertileCycles) : null,
  // 牧场机制（v2 小动物节点）：蛋质量(kg)/蛋壳比(→石灰 Lime=质量×比)/孵化周期/幼体生长期 G
  eggMassKg: c.eggMassKg ?? null,
  eggShellRatio: c.eggShellRatio != null ? Math.round(c.eggShellRatio * 1000) / 1000 : null,
  incubationCycles: c.incubationCycles != null ? Math.round(c.incubationCycles * 10) / 10 : null,
  babyGrowthCycles: c.babyGrowthCycles ?? null,
  // 成年期 A = 寿命 − 幼体生长期（用户灯喙鱼公式的分子/补充刚成年的分母）
  adultCycles: (c.maxAgeCycles != null && c.babyGrowthCycles != null) ? Math.round(c.maxAgeCycles - c.babyGrowthCycles) : null,
  // 游戏 prefab 权威数据（codex 用的），取代 wiki：温度理想/致死、寿命、所需空间、掉落物
  tempComfortC: c.tempComfortLowK != null ? [Math.round((c.tempComfortLowK - 273.15) * 10) / 10, Math.round((c.tempComfortHighK - 273.15) * 10) / 10] : null,
  tempLethalC: c.tempLethalLowK != null ? [Math.round((c.tempLethalLowK - 273.15) * 10) / 10, Math.round((c.tempLethalHighK - 273.15) * 10) / 10] : null,
  maxAgeCycles: c.maxAgeCycles != null ? Math.round(c.maxAgeCycles) : null,
  spaceRequired: c.spaceRequired ?? null,
  drops: (c.drops || []).map((d) => ({ id: d.id, amount: Math.round(d.amount * 100) / 100 })),
  output: c.output ?? null,
  diet: c.diet,
}));
const plants = clean(JSON.parse(readFileSync(join(ROOT, 'src/data/oni/dump/plants.json'), 'utf8')), (p) => ({
  ...(PLANT_CODEX_ALIAS[p.id] ? { codexId: PLANT_CODEX_ALIAS[p.id][0], aliases: PLANT_CODEX_ALIAS[p.id] } : {}),
  seedId: p.seedId ?? null, // 成长自
  irrigation: p.irrigation ?? [],
  fertilization: p.fertilization ?? [],
  gasConsumption: p.gasConsumption ?? null,
  produces: p.produces ?? null,
  ...(PLANT_MECHANICS[p.id] ?? {}),
  ...(PLANT_OVERRIDES[p.id] ?? {}),
}));

writeFileSync(join(ROOT, 'src/data/oni/critters.json'), JSON.stringify(critters, null, 2) + '\n');
writeFileSync(join(ROOT, 'src/data/oni/plants.json'), JSON.stringify(plants, null, '\t') + '\n');
console.log(`小动物: ${critters.length} (有描述 ${critters.filter((c) => c.desc).length})`);
console.log(`植物: ${plants.length} (有描述 ${plants.filter((p) => p.desc).length})`);
console.log('样例:', JSON.stringify(critters[0], null, 0).slice(0, 200));
