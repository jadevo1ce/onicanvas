// 活体小动物(活体X)：把蛋/成体/幼体拆成可流转的阶段物质。
//   蛋 ──孵化成年──▸ LiveX      ──┬─▸ 霸王鹦/颚鱼/食肉植物
//   蛋 ──孵化幼体──▸ LiveXBaby  ──┴─▸ 屠宰 / 转移外送
// 活体X 计件「只/条」：massKg = 每只显示/求解的计数质量。默认=掉肉量(肉当量 kg)；
//   颚鱼吃活鱼按游戏鱼体 200kg/条计数，但屠宰仍只掉 1kg 鱼肉。
import crittersRaw from './oni/critters.json';

/* eslint-disable @typescript-eslint/no-explicit-any */
const critters = crittersRaw as any[];

export type LiveStage = 'adult' | 'baby';

export interface LiveCritter {
  species: string;   // 成年物种 id (Hatch)
  entityId: string;  // 实体 id：成年=Hatch，幼体=HatchBaby
  stage: LiveStage;
  name: string;      // 阶段中文名
  liveId: string;    // 活体物质 id (LiveHatch / LiveHatchBaby)
  eggId: string;     // 蛋 id
  babyId: string;    // 幼体 id
  dropId: string;    // 屠宰/掉落肉 id
  dropKg: number;    // 每只屠宰/死亡掉肉(kg)
  massKg: number;    // 每只/条在活体流量中的计数质量(kg/count)
}

const extraAdults: Record<string, { name: string; eggId: string; babyId: string; babyName: string; dropId?: string; dropKg?: number; massKg?: number }> = {
  // 蚋虱(Mosquito) 是 code-merge 进 database 的(不在 raw json)，但有图标和蛋，活体链也应统一可孵化。
  Mosquito: { name: '蚋虱', eggId: 'MosquitoEgg', babyId: 'MosquitoBaby', babyName: '蚋虱幼虫', massKg: 1 },
};

const byId = new Map<string, any>(critters.map((c) => [c.id, c]));
const adultIds = [
  ...critters.filter((c) => !/Baby$/.test(c.id) && c.eggId).map((c) => c.id),
  ...Object.keys(extraAdults).filter((id) => !byId.has(id)),
];
const jawboFishSpecies = new Set(['Pacu', 'PacuCleaner', 'PacuTropical', 'ParrotFish', 'PufferFish']);
const JAWBO_FISH_MASS_KG = 200;

function adultOf(id: string): any | undefined {
  return byId.get(id) ?? extraAdults[id];
}

function babyOf(adultId: string): any | undefined {
  const extra = extraAdults[adultId];
  return byId.get(extra?.babyId ?? `${adultId}Baby`);
}

function dropOf(adultId: string, stage: LiveStage): { id: string; kg: number } {
  const adult = adultOf(adultId);
  const baby = stage === 'baby' ? babyOf(adultId) : undefined;
  const drop = ((baby?.drops ?? adult?.drops) || []).find((d: any) => d?.id && d.amount > 0);
  const extra = extraAdults[adultId];
  return { id: drop?.id ?? extra?.dropId ?? '', kg: drop?.amount ?? extra?.dropKg ?? 0 };
}

function massOf(adultId: string, stage: LiveStage, dropKg: number): number {
  const extra = extraAdults[adultId]?.massKg;
  if (extra) return extra;
  if (jawboFishSpecies.has(adultId)) return JAWBO_FISH_MASS_KG;
  return dropKg > 0 ? dropKg : 1;
}

function buildLive(adultId: string, stage: LiveStage): LiveCritter | undefined {
  const adult = adultOf(adultId);
  if (!adult?.eggId) return undefined;
  const extra = extraAdults[adultId];
  const babyId = extra?.babyId ?? `${adultId}Baby`;
  const baby = babyOf(adultId);
  const entityId = stage === 'adult' ? adultId : babyId;
  const drop = dropOf(adultId, stage);
  const name = stage === 'adult' ? adult.name : baby?.name ?? extra?.babyName ?? `${adult.name}幼体`;
  return {
    species: adultId,
    entityId,
    stage,
    name,
    liveId: `Live${entityId}`,
    eggId: adult.eggId,
    babyId,
    dropId: drop.id,
    dropKg: drop.kg,
    massKg: massOf(adultId, stage, drop.kg),
  };
}

export const EGG_LIVE: LiveCritter[] = adultIds
  .flatMap((id) => [buildLive(id, 'adult'), buildLive(id, 'baby')])
  .filter((x): x is LiveCritter => !!x);

const _eggLiveByEntity = new Map(EGG_LIVE.map((p) => [p.entityId, p]));

const raptor = critters.find((c) => c.id === 'Raptor');
const preyConsumes: string[] = raptor?.diet?.find((d: any) => (d.consumes || []).includes('Hatch'))?.consumes ?? [];
export const RAPTOR_PREY: LiveCritter[] = preyConsumes
  .map((id) => _eggLiveByEntity.get(id))
  .filter((x): x is LiveCritter => !!x);

export const JAWBO_PREY: LiveCritter[] = ['Pacu', 'PacuCleaner', 'PacuTropical', 'ParrotFish', 'PufferFish']
  .map((id) => _eggLiveByEntity.get(id))
  .filter((x): x is LiveCritter => !!x);

// 海牛(释气海牛 Moo / 魁梧海牛 DieselMoo)：无蛋、无幼崽，只保留陨石繁殖过剩的成年活体。
const MOO_LIVE_SPECIES = ['Moo', 'DieselMoo'];
export const MOO_LIVE: LiveCritter[] = [];
for (const id of MOO_LIVE_SPECIES) {
  const c = byId.get(id);
  if (!c) continue;
  const drop = (c.drops || []).find((d: any) => /Meat$/.test(d.id) && d.amount > 0);
  MOO_LIVE.push({
    species: id, entityId: id, stage: 'adult', name: c.name, liveId: `Live${id}`, eggId: '', babyId: id,
    dropId: drop?.id ?? 'Meat', dropKg: drop?.amount ?? 10, massKg: drop?.amount ?? 10,
  });
}

// 辐射蜂(Beeta)：无蛋；蜂巢直接生成幼虫，幼虫约 2 周期后变成成蜂。活体按真实 5kg 质量计数。
export const BEETA_LIVE: LiveCritter[] = [
  {
    species: 'Bee', entityId: 'Bee', stage: 'adult', name: '辐射蜂', liveId: 'LiveBee', eggId: '', babyId: 'BeeBaby',
    dropId: 'NuclearWaste', dropKg: 1, massKg: 5,
  },
  {
    species: 'Bee', entityId: 'BeeBaby', stage: 'baby', name: '辐射蜂幼虫', liveId: 'LiveBeeBaby', eggId: '', babyId: 'BeeBaby',
    dropId: 'NuclearWaste', dropKg: 1, massKg: 5,
  },
];

// 辐射蜂巢本身也是可被摧毁的生物实体。Prefab 质量为 100kg，死亡掉落 5kg 核废料；
// 单独登记成计件活体，只承载这条离散死亡路线，不把死亡摊入蜂巢的稳态产出。
export const BEETA_HIVE_LIVE: LiveCritter = {
  species: 'BeeHive', entityId: 'BeeHive', stage: 'adult', name: '辐射蜂巢', liveId: 'LiveBeeHive', eggId: '', babyId: 'BeeHive',
  dropId: 'NuclearWaste', dropKg: 5, massKg: 100,
};

// 疫病章鱼没有蛋/繁殖稳态，但死亡时会一次性释放 3kg 污染氧。用真实 25kg/只
// 的活体计件物质承载这条离散死亡路线，避免把它错误摊进 6kg/周期的简化喷气端口。
export const GLOM_LIVE: LiveCritter = {
  species: 'Glom', entityId: 'Glom', stage: 'adult', name: '疫病章鱼', liveId: 'LiveGlom', eggId: '', babyId: 'Glom',
  dropId: 'ContaminatedOxygen', dropKg: 3, massKg: 25,
};

// 拟芽可直接输出拟蛾。它不是蛋孵化链的一部分，但在计算图里仍是
// 一只可流转的小型飞行猎物；沿用既有 Butterfly 物质 id，避免制造
// 两个无法互通的平行库存。
export const MIMIKA_LIVE: LiveCritter = {
  species: 'Butterfly',
  entityId: 'Butterfly',
  stage: 'adult',
  name: '拟蛾',
  liveId: 'Butterfly',
  eggId: '',
  babyId: 'Butterfly',
  dropId: 'ButterflyPlantSeed',
  dropKg: 1,
  massKg: 1,
};

// ── 食肉植物猎物（一对一活体名单，反编译 Flyer / Walker+Hoverer 标签 + 小型<3格 + wiki 校准）──
//  露饵花(flytrap)=小型飞行类；土星动物捕草(crittertrap)=小型陆地类。植物吃活体X→产琥珀/植物肉。
const _carnivoreLiveByEntity = new Map([...EGG_LIVE, ...BEETA_LIVE, GLOM_LIVE, MIMIKA_LIVE].map((p) => [p.entityId, p]));
const FLYTRAP_PREY_IDS = ['Butterfly', 'Bee', 'Mosquito', 'LightBug', 'LightBugPurple', 'LightBugPink', 'LightBugOrange', 'LightBugCrystal', 'LightBugBlue', 'LightBugBlack', 'Puft', 'PuftBleachstone', 'PuftOxylite', 'PuftAlpha'];
// release 744825 的 CritterTrapPlant.IsEntityEdible：Walker/Hoverer + Trappable + 占格 < 3。
// 下列物种的成体和幼体均满足；狐鹿/蟹成体占 2 格也可吃。
// 霸王鹦、尖块兽/叶块兽、绒犸兔/皇犸兔的幼体仍占 2×2 格，不能按“幼体”一概纳入。
const CRITTERTRAP_PREY_SPECIES = [
  'Hatch', 'HatchHard', 'HatchVeggie', 'HatchMetal',
  'Squirrel', 'SquirrelHug', 'Drecko', 'DreckoPlastic',
  'Crab', 'CrabWood', 'CrabFreshWater',
  'Oilfloater', 'OilfloaterDecor', 'OilfloaterHighTemp',
  'Mole', 'MoleDelicacy', 'Staterpillar', 'StaterpillarGas', 'StaterpillarLiquid',
  'DivergentBeetle', 'DivergentWorm', 'Seal',
  'Chameleon', 'WoodDeer', 'GlassDeer', 'Snail', 'SnailIron',
];
const CRITTERTRAP_PREY_IDS = [
  'BeeBaby',
  ...CRITTERTRAP_PREY_SPECIES.flatMap((id) => [id, `${id}Baby`]),
  'Glom',
];
export const FLYTRAP_PREY: LiveCritter[] = FLYTRAP_PREY_IDS.map((id) => _carnivoreLiveByEntity.get(id)).filter((x): x is LiveCritter => !!x);
export const CRITTERTRAP_PREY: LiveCritter[] = CRITTERTRAP_PREY_IDS.map((id) => _carnivoreLiveByEntity.get(id)).filter((x): x is LiveCritter => !!x);

/** 某食肉植物(carnivore 类型)可吃的成体/幼体名单。flytrap=飞行类 / crittertrap=陆地类。 */
export function carnivorePreyFor(carnivore?: string): LiveCritter[] {
  return carnivore === 'flytrap' ? FLYTRAP_PREY : carnivore === 'crittertrap' ? CRITTERTRAP_PREY : [];
}

/** 按当前活体实体 id 解析某类食肉植物的合法猎物。 */
export function carnivorePreyByEntity(carnivore: string | undefined, entityId: string | undefined): LiveCritter | undefined {
  return entityId ? carnivorePreyFor(carnivore).find((prey) => prey.entityId === entityId) : undefined;
}

/** 全部活体小动物 = 所有蛋可孵化的成年/幼体活体 + 海牛族过剩成年活体 + 辐射蜂/蜂巢 + 疫病章鱼死亡计件。 */
export const ALL_LIVE: LiveCritter[] = (() => {
  const out: LiveCritter[] = []; const seen = new Set<string>();
  for (const p of [...EGG_LIVE, ...MOO_LIVE, ...BEETA_LIVE, BEETA_HIVE_LIVE, GLOM_LIVE, MIMIKA_LIVE]) {
    if (seen.has(p.liveId)) continue;
    seen.add(p.liveId); out.push(p);
  }
  return out;
})();

const _byLiveId = new Map(ALL_LIVE.map((p) => [p.liveId, p]));
const _adultBySpecies = new Map(ALL_LIVE.filter((p) => p.stage === 'adult').map((p) => [p.species, p]));
const _byEntity = new Map(ALL_LIVE.map((p) => [p.entityId, p]));
const _byEggStage = new Map(EGG_LIVE.map((p) => [`${p.eggId}:${p.stage}`, p]));
const _raptorEntities = new Set(RAPTOR_PREY.map((p) => p.entityId));
const _jawboSpecies = new Set(JAWBO_PREY.map((p) => p.species));
const _harvestableSpecies = new Set(EGG_LIVE.filter((p) => p.stage === 'adult' && p.dropId && p.dropKg > 0).map((p) => p.species));

export const isLiveCritter = (id?: string): boolean => !!id && _byLiveId.has(id);
export const liveBySpecies = (species: string): LiveCritter | undefined => _adultBySpecies.get(species);
export const liveByEntity = (entityId: string): LiveCritter | undefined => _byEntity.get(entityId);
export const liveByEgg = (eggId: string, stage: LiveStage = 'adult'): LiveCritter | undefined => (eggId ? _byEggStage.get(`${eggId}:${stage}`) : undefined);
export const liveById = (liveId: string): LiveCritter | undefined => _byLiveId.get(liveId);
export const liveMassOf = (liveId: string): number => _byLiveId.get(liveId)?.massKg ?? 1;
export const liveUnitWordOf = (liveId: string): '只' | '条' => {
  const live = _byLiveId.get(liveId);
  return live && _jawboSpecies.has(live.species) ? '条' : '只';
};
/** 该实体是否霸王鹦可吃（可传成年或幼体 id）。 */
export const isRaptorEdible = (entityId: string): boolean => _raptorEntities.has(entityId);
/** 该成年物种是否可在牧场中选择“死亡产物=活体”。 */
export const isLiveHarvestable = (species: string): boolean => _harvestableSpecies.has(species);
