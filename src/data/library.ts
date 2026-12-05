import type { Library, Material, MaterialCategory, Recipe, Unit } from '../types';
import rawMaterials from './oni/materials.json';
import recipeData from './oni/recipes.json';
import critterData from './oni/critters.json';
import { nameOf, critters as mergedCritters, foods as mergedFoods, plants as mergedPlants } from './database';
import { ALL_LIVE } from './liveCritter';
import {
  FARM_STATION_TOOLS_MATERIAL_ID,
  FARM_STATION_TOOLS_MATERIAL_NAME,
  SPACE_TREE_NECTAR_FEED_ID,
  SPACE_TREE_NECTAR_FEED_NAME,
} from './specialMaterials';
import { HIGH_ENERGY_PARTICLE_ID, HIGH_ENERGY_PARTICLE_NAME } from './radboltModel';
import { compostInputMaterials } from './compostModel';
import { COUNTED_ITEM_MASS_KG } from './itemUnitModel';
import {
  RESEARCH_FACILITIES,
  RESEARCH_POINT_MATERIALS,
  isResearchFacilityEntityId,
} from './researchModel';
import { EXCLUDED_PUBLIC_MATERIAL_IDS, isPublicMaterialId } from './materialAvailability';
import { VIRTUAL_RESOURCE_SPECS } from './virtualResources';
import { ROCKET_TRAVEL_MATERIALS } from './rocketTravelMaterials.mjs';
import { GARNISH_MATERIALS } from './minionGarnishModel';

type RawMaterial = {
  id: string;
  name: string;
  nameEn: string;
  category: string;
  unit: string;
  tags?: string[];
};

// 合成资源/实体补遗（未进入基础元素导出，但生产链需要）。
// 复制人现在直接消费真实食物，不再向公共物质库注册抽象 Food 代理节点。
const syntheticMaterials: Material[] = [
  ...GARNISH_MATERIALS,
  ...ROCKET_TRAVEL_MATERIALS,
  { id: 'Heat', name: '热量', nameEn: 'Heat', category: 'heat', unit: 'MDTU/cycle' },
  { id: 'Butterfly', name: '拟蛾', nameEn: 'Mimika', category: 'critter', unit: 'count' },
  { id: FARM_STATION_TOOLS_MATERIAL_ID, name: FARM_STATION_TOOLS_MATERIAL_NAME, nameEn: 'Micronutrient Fertilizer', category: 'other', unit: 'count' },
  { id: 'Electrobank', name: '复用移动电源', nameEn: 'Electrobank', category: 'other', unit: 'count' },
  { id: 'EmptyElectrobank', name: '空的复用移动电源', nameEn: 'Empty Electrobank', category: 'other', unit: 'count' },
  { id: 'DisposableElectrobank_RawMetal', name: '金属移动电源', nameEn: 'Disposable Electrobank (Metal)', category: 'other', unit: 'count' },
  { id: 'DisposableElectrobank_UraniumOre', name: '铀矿移动电源', nameEn: 'Disposable Electrobank (Uranium)', category: 'other', unit: 'count' },
  { id: 'LubricationStick', name: '齿轮膏', nameEn: 'Lubrication Stick', category: 'other', unit: 'count' },
  { id: 'TallowLubricationStick', name: '动物油脂齿轮膏', nameEn: 'Tallow Lubrication Stick', category: 'other', unit: 'count' },
  { id: HIGH_ENERGY_PARTICLE_ID, name: HIGH_ENERGY_PARTICLE_NAME, nameEn: 'Radbolt', category: 'other', unit: 'count' },
  ...RESEARCH_POINT_MATERIALS,
  ...VIRTUAL_RESOURCE_SPECS.map(({ id, name, nameEn }) => ({
    id,
    name,
    nameEn,
    category: 'other' as const,
    unit: 'count' as const,
  })),
];

const materials: Record<string, Material> = {};
for (const m of syntheticMaterials) materials[m.id] = m;

// 本地 ONI 提取的 196 种物质（含官方中文名）
for (const m of rawMaterials as RawMaterial[]) {
  if (!isPublicMaterialId(m.id)) continue;
  materials[m.id] = {
    id: m.id,
    name: m.name,
    nameEn: m.nameEn,
    category: m.category as MaterialCategory,
    unit: m.unit as Unit,
    ...(m.tags ? { tags: [...m.tags] } : {}),
  };
}

// 配方中引用到的类别标签（可燃液体、过滤介质等）作为合成材料补入
for (const m of recipeData.extraMaterials as RawMaterial[]) {
  if (isPublicMaterialId(m.id) && !materials[m.id]) {
    materials[m.id] = {
      id: m.id,
      name: m.name,
      nameEn: m.nameEn,
      category: m.category as MaterialCategory,
      unit: m.unit as Unit,
    };
  }
}

// UnitMass 物品在配方表里的 amount 表示件数；计算图内部按真实质量流转，界面按单件质量换算为“个”。
for (const itemId of Object.keys(COUNTED_ITEM_MASS_KG)) {
  const existing = materials[itemId];
  if (!existing) continue;
  materials[itemId] = { ...existing, unit: 'count' };
}

// 食物目录是可食用物的权威集合；采集食物和部分不可制作食物不会出现在配方 extraMaterials 中。
// 全部按质量流注册，其 kcal 展示由 database.flowUnitOf/flowDisplayValue 换算。
for (const f of mergedFoods as { id: string; name: string; nameEn?: string }[]) {
  const existing = materials[f.id];
  materials[f.id] = {
    id: f.id,
    name: f.name || existing?.name || nameOf(f.id),
    nameEn: f.nameEn || existing?.nameEn || f.id,
    category: 'food',
    unit: 'g/s',
  };
}

// 堆肥堆可处理的真实物品不一定出现在元素/配方导出中；补齐原物品目录。
// Compost<X> 仅是游戏运行时的“已标记堆肥”Prefab，不作为计算图物质注册。
for (const m of compostInputMaterials) {
  if (!materials[m.id]) materials[m.id] = m;
}

// 植物种子统一按「个」建模。部分可食用种子会从 recipe extraMaterials 进来并默认成 g/s，
// 但在种植/掉种/帕库食用链路里它们是不可分割物品，UI 应显示 个/周期。
for (const seedId of new Set((mergedPlants as { seedId?: string | null }[]).map((p) => p.seedId).filter(Boolean) as string[])) {
  const existing = materials[seedId];
  materials[seedId] = {
    id: seedId,
    name: existing?.name && existing.name !== seedId ? existing.name : nameOf(seedId),
    nameEn: existing?.nameEn ?? seedId,
    category: existing?.category ?? 'other',
    unit: 'count',
  };
}

// 植物「生长度」模式会把 plantId 本身作为可被小动物食用的成熟度流。
// 这些不是基础元素，但必须登记进材料库，否则存档导入清洗会丢掉 ForestTree 等生长度物质节点。
for (const p of mergedPlants as { id?: string | null; produces?: unknown }[]) {
  if (!p.id || !p.produces || materials[p.id]) continue;
  materials[p.id] = {
    id: p.id,
    name: nameOf(p.id),
    nameEn: p.id,
    category: 'food',
    unit: 'g/s',
  };
}

// 小动物牧场伪物质：蛋(每种 eggId)、肉/蛋壳(drops)。非游戏元素，但小动物节点要产出它们。
// 图标已在 public/oni-icons/{id}.png（蛋/肉 dump）。category 用 'critter'/'food' → 不混进固/液/气物料菜单。
/* eslint-disable @typescript-eslint/no-explicit-any */
for (const c of mergedCritters as any[]) {  // 用合并后的 critters(含手补的 Mosquito) → 注册 MosquitoEgg 等
  if (c.eggId && !materials[c.eggId]) {
    materials[c.eggId] = { id: c.eggId, name: nameOf(c.eggId), nameEn: c.eggId, category: 'critter', unit: 'g/s' };
  }
  for (const d of c.drops || []) {
    if (d?.id && !materials[d.id]) {
      materials[d.id] = { id: d.id, name: nameOf(d.id), nameEn: d.id, category: 'food', unit: 'g/s' };
    }
  }
  // 剪毛产物（芦苇纤维/羽毛织物/金肚皮冠等）；多为元素已存在，缺的登记成 'other' 伪物质。
  if (c.shear?.item && !materials[c.shear.item]) {
    materials[c.shear.item] = { id: c.shear.item, name: nameOf(c.shear.item), nameEn: c.shear.item, category: 'other', unit: 'g/s' };
  }
}
// 剪毛伪物质显式中文名（po 查不到的）
const SHEAR_NAMES: Record<string, string> = { BasicFabric: '芦苇纤维', FeatherFabric: '羽毛织物', GoldBellyCrown: '金肚皮冠' };
for (const [id, name] of Object.entries(SHEAR_NAMES)) {
  if (materials[id] && (materials[id].name === id || !materials[id].name)) materials[id].name = name;
}
// 蛋的下游产物（敲蛋桌：蛋 → 生蛋 + 蛋壳；生蛋可下锅，蛋壳→石灰）也登记成伪物质
for (const [id, cat] of [['RawEgg', 'food'], ['EggShell', 'other']] as [string, MaterialCategory][]) {
  if (!materials[id]) materials[id] = { id, name: nameOf(id), nameEn: id, category: cat, unit: 'g/s' };
}

// 缓螺蜕壳产物（缓螺壳/金螺壳，固体物品；Mucus 本就是液体元素）登记成伪物质（图标已在 public/oni-icons）
for (const id of ['SnailShell', 'SnailIronShell']) {
  if (!materials[id]) materials[id] = { id, name: nameOf(id), nameEn: id, category: 'other', unit: 'g/s' };
}
// 食肉植物产物：植物肉(PlantMeat,土星动物捕草收获;Amber 琥珀本就是元素)。食物伪物质,图标 public/oni-icons/PlantMeat.png。
if (!materials['PlantMeat']) materials['PlantMeat'] = { id: 'PlantMeat', name: '植物肉', nameEn: 'Plant Meat', category: 'food', unit: 'g/s' };
// 塔藻链：藻蝌蚪按 5kg/只计件，塔藻种子按种子计件；两者不是基础元素，需要登记为伪物质。
if (!materials['SeaFairy']) materials['SeaFairy'] = { id: 'SeaFairy', name: nameOf('SeaFairy'), nameEn: 'Kelpole', category: 'critter', unit: 'count' };
if (!materials['SeaTreeSeed']) materials['SeaTreeSeed'] = { id: 'SeaTreeSeed', name: nameOf('SeaTreeSeed'), nameEn: 'Tower Kelp Seed', category: 'other', unit: 'count' };
// 糖心树直饮：海豹直接从糖心树内部花蜜储量吸食的容量，不是真实掉落材料。
if (!materials[SPACE_TREE_NECTAR_FEED_ID]) {
  materials[SPACE_TREE_NECTAR_FEED_ID] = {
    id: SPACE_TREE_NECTAR_FEED_ID,
    name: SPACE_TREE_NECTAR_FEED_NAME,
    nameEn: 'Bonbon Tree Nectar Feed',
    category: 'other',
    unit: 'g/s',
  };
}
// 活体小动物（霸王鹦/颚鱼/食肉植物猎物 + 海牛族陨石过剩）：屠宰为肉 / 喂食肉生物 / 转移外送。计件「只/条」，图标 Live<物种>.png。
for (const p of ALL_LIVE) {
  if (!materials[p.liveId]) materials[p.liveId] = { id: p.liveId, name: `活体${p.name}`, nameEn: p.liveId, category: 'critter', unit: 'count' };
}

// 运行时 dump 的真实建筑配方。★ 每个转化器 = 一条独立配方（脱盐器→3条），
// 求解器对每条单独乘台数。多转化器建筑的 id 加 #idx 后缀。
/* eslint-disable @typescript-eslint/no-explicit-any */
const recipes: Record<string, Recipe> = {};
for (const r of recipeData.recipes as any[]) {
  if (isResearchFacilityEntityId(r.id)) continue;
  const convs: any[] = r.converters || [];
  const withoutPower = (ports: any[], i: any[], o: any[]) => {
    const inputs = ports ? ports.filter((p: any) => p.materialId !== 'Power').map((p: any) => ({ materialId: p.materialId, rate: p.rate })) : [];
    const outputs: any[] = [];
    return { inputs: [...inputs, ...i], outputs: [...outputs, ...o] };
  };
  convs.forEach((conv, idx) => {
    const id = convs.length > 1 ? `${r.id}#${idx}` : r.id;
    const io = withoutPower(
      conv.inputs,
      [],
      (conv.outputs || []).filter((p: any) => p.materialId !== 'Power').map((p: any) => ({
        materialId: p.materialId,
        rate: p.rate,
        ...(Number.isFinite(p.temperatureC) ? { temperatureC: Number(p.temperatureC) } : {}),
      })),
    );
    if (!io.inputs.length && !io.outputs.length) return;
    recipes[id] = { id, name: convs.length > 1 ? `${r.name} ${idx + 1}` : r.name, kind: 'building', inputs: io.inputs, outputs: io.outputs };
  });
}

// 研究点不是 ElementConverter 元素，原始导出只有投入、没有逻辑研究点产出；
// 旧配方索引也登记完整的 100% Workable 基准端口，避免审计/兼容调用读到半配方。
for (const facility of RESEARCH_FACILITIES) {
  recipes[facility.entityId] = {
    id: facility.entityId,
    name: facility.name,
    kind: 'building',
    inputs: [{
      materialId: facility.inputMaterialId,
      rate: facility.inputAmountPerPoint * 1000 / facility.baseSecondsPerPoint,
    }],
    outputs: [{
      materialId: facility.outputPointId,
      rate: 1000 / facility.baseSecondsPerPoint,
    }],
    note: '研究工作 100% 基准端口；实际吞吐由科学、光照、实验室和设施固有加成动态计算。',
  };
}

// 防御性收口：后续补遗或外部数据同步也不能把排除元素重新注册进公开材料库。
for (const materialId of EXCLUDED_PUBLIC_MATERIAL_IDS) delete materials[materialId];

export const library: Library = {
  materials,
  recipes,
};
