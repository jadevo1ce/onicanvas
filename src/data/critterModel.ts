import { critterEggChancesEnabled, normalizedCritterEggOverrides, resolveCritterEggChances } from './critterEggChances';
// ============================================================================
// 小动物牧场模型 —— 把一只小动物的配置（野生/驯化·喂食·幸福度·收获·补充方式）
// 算成「每只的各端口速率」(g/s)，供画布节点 ×count 后喂给线性求解器。
//
// 机制全部来自反编译游戏源码 + mod dump 校准（见记忆 oni-critter-mechanics）：
//   · 代谢(吃/产) = 基准 × (Metabolism/100)；Metabolism 基值 100，野生 −75、郁闷/痛苦 驯化−80/野生−15。
//   · 繁殖倍率 R = 驯化且幸福>0 → 1+2.25·幸福；野生或幸福≤0 → 1；痛苦(≤−10) → 0(停)。
//     基础繁殖间隔 = fertileCycles(=0.6×寿命)；间隔 = fertileCycles / R。
//   · 一辈子下蛋 E = ⌊成年期A / 间隔⌋，A = 寿命 − 幼体生长期(vanilla 全 5)。
//   · 稳态每栏：按补充方式计入蛋、幼崽和成年驻留；蛋期零消耗/零产出；自然死亡 1 只/完整换代周期 → 掉肉；
//     维持种群留 1 蛋/占栏 → 余蛋 =(E−1)/占栏。
// 校验：6 驯化哈奇吃土→700 g/s 煤(游戏经典值)；详见 critter.check.ts。
// ============================================================================
import { critters, critterFoodTable, nameOf } from './database';
import { isLiveHarvestable, liveByEntity, liveBySpecies } from './liveCritter';
import { SPACE_TREE_NECTAR_FEED_ID } from './specialMaterials';
import {
  GRUBGRUB_TENDING_ID,
  MOSQUITO_BITE_ID,
  SWEETLE_TENDING_ID,
} from './virtualResources';
import { eggMassKg } from './itemUnitModel';
import type { CritterConfig } from '../types';
import { DEFAULT_WORKER_ATTRIBUTE_LEVEL } from './attributeDefaults';
import {
  averageHappiness,
  averageHappinessEffect,
  happinessTimeFraction,
  normalizedHappinessSegments,
} from './critterHappinessCycle';
import {
  calculateBreedMultiplier,
  calculateCritterReproduction,
  type CritterReproductionSpecialCase,
} from '../calculation/providers/critterReproduction';

export type { CritterConfig };

const KG_CYCLE_TO_GS = 1000 / 600; // kg/周期 → g/s
export const DIVERGENT_TENDING_VISITS_PER_CYCLE = 8;
export const MOSQUITO_BITE_VISITS_PROVIDED_PER_CYCLE = 1;
export const MOSQUITO_BITE_VISITS_REQUIRED_PER_CYCLE = 2;
export const MOSQUITO_ID = 'Mosquito';
export const isSeal = (critterId: string): boolean => critterId === 'Seal' || critterId === 'SealBaby';
const sealFoodId = (critterId: string, foodId: string): string => (
  isSeal(critterId) && foodId === 'SpaceTree'
    ? SPACE_TREE_NECTAR_FEED_ID
    : foodId
);
export const SEAL_TREE_SEED_ID = 'SpaceTreeSeed';
export const SEAL_POOP_KG = 10;
export const SEAL_SEED_PROBABILITY_ON_POOP = 0.2;
export const SEAL_ETHANOL_KG_PER_CYCLE = 40;
export const SEAL_TREE_SEEDS_PER_CYCLE = (SEAL_ETHANOL_KG_PER_CYCLE / SEAL_POOP_KG) * SEAL_SEED_PROBABILITY_ON_POOP;
export const BEE_HIVE_ID = 'BeeHive';
export type BeeHiveMode = 'uranium' | 'live';
export type BeeHiveOutput = 'baby' | 'adult';
export const BEE_HIVE_URANIUM_KG_PER_CYCLE = 10;
export const BEE_HIVE_ENRICHED_KG_PER_CYCLE = 9;
export const BEE_HIVE_LIVE_PER_CYCLE = 1;
export const BEE_HIVE_OUTPUT_OPTIONS: { id: BeeHiveOutput; entityId: string; label: string }[] = [
  { id: 'baby', entityId: 'BeeBaby', label: '辐射蜂幼虫' },
  { id: 'adult', entityId: 'Bee', label: '辐射蜂' },
];
export const isBeeHive = (critterId?: string): boolean => critterId === BEE_HIVE_ID;
export const GLOM_ID = 'Glom';
export const GLOM_POLLUTED_OXYGEN_KG_PER_CYCLE = 6;
export const GLOM_DEATH_POLLUTED_OXYGEN_KG = 3;
export const isGlom = (critterId?: string): boolean => critterId === GLOM_ID;
export const CHAMELEON_ID = 'Chameleon';
export const CHAMELEON_CHLORINE_KG_PER_CYCLE = 10;
export const isChameleon = (critterId?: string): boolean => critterId === CHAMELEON_ID;
export const PACU_CLEANER_ID = 'PacuCleaner';
export const PACU_CLEANER_PURIFICATION_GS = 200;
export const PACU_CLEANER_PURIFICATION_KG_PER_CYCLE = PACU_CLEANER_PURIFICATION_GS * 600 / 1000;
export const isPacuCleaner = (critterId?: string): boolean => critterId === PACU_CLEANER_ID;
const PACU_TREAT_CRITTER_IDS = new Set([
  'Pacu', 'PacuBaby',
  'PacuCleaner', 'PacuCleanerBaby',
  'PacuTropical', 'PacuTropicalBaby',
]);
export type CritterFoodHappinessBonus = Readonly<{
  foodId: 'FishFood' | 'CookedFish';
  label: string;
  statusName: string;
  gameKey: 'CREATURES.MODIFIERS.FISHFOOD' | 'CREATURES.MODIFIERS.JAWBOFOOD';
  value: 2;
}>;
const PACU_TREAT_HAPPINESS_BONUS: CritterFoodHappinessBonus = Object.freeze({
  foodId: 'FishFood',
  label: '帕库鱼食',
  statusName: '吃了鱼食',
  gameKey: 'CREATURES.MODIFIERS.FISHFOOD',
  value: 2,
});
const JAWBO_COOKED_SEAFOOD_HAPPINESS_BONUS: CritterFoodHappinessBonus = Object.freeze({
  foodId: 'CookedFish',
  label: '烤海鲜',
  statusName: '吃了烤海鲜',
  gameKey: 'CREATURES.MODIFIERS.JAWBOFOOD',
  value: 2,
});

/** 反编译食物效果：帕库鱼食/颚鱼烤海鲜均在实际进食后提供 +2 幸福，持续 600 秒。 */
export function critterFoodHappinessBonus(critterId?: string): CritterFoodHappinessBonus | undefined {
  if (!critterId) return undefined;
  if (PACU_TREAT_CRITTER_IDS.has(critterId)) return PACU_TREAT_HAPPINESS_BONUS;
  if (critterId === 'PrehistoricPacu' || critterId === 'PrehistoricPacuBaby') {
    return JAWBO_COOKED_SEAFOOD_HAPPINESS_BONUS;
  }
  return undefined;
}

/** 当前稳态喂养是否持续触发物种专属食物幸福效果。 */
export function critterFoodHappinessBonusActive(config: CritterConfig, critterId?: string): boolean {
  if (!config.fed || !critterId) return false;
  const bonus = critterFoodHappinessBonus(critterId);
  if (!bonus) return false;
  const selectedFoodIds = config.foodIds === undefined
    ? critterFoods(critterId).slice(0, 1).map((food) => food.id)
    : critterFoodIds(config);
  return selectedFoodIds.includes(bonus.foodId);
}
export const PLUG_SLUG_ID = 'Staterpillar';
export const PLUG_SLUG_NIGHT_SECONDS = 75;
export const PLUG_SLUG_CYCLE_SECONDS = 600;
export const PLUG_SLUG_NIGHT_FRACTION = PLUG_SLUG_NIGHT_SECONDS / PLUG_SLUG_CYCLE_SECONDS;
export const isPlugSlug = (critterId?: string): boolean => critterId === PLUG_SLUG_ID;
// 小动物直饮器(MilkFeeder)：每只每次喝 5kg，效果/冷却 600s=1 周期 → 5 kg/周期/只。咸乳=Milk、鱿鱼墨汁=Ink。
export const MILK_FEEDER_KG_PER_CYCLE = 5;
export const FEEDER_MATERIAL: Record<'milk' | 'ink', string> = { milk: 'Milk', ink: 'Ink' };
// 灯喙鱼浮到水面呼吸：3 kg/s × 6s，每 600s 最多一次，故稳态为 18 kg 氧气/周期/只。
export const PARROT_FISH_FRESH_AIR_OXYGEN_KG_PER_CYCLE = 18;

// 可挤奶物种(反编译 MilkProductionMonitor / FertilityShearable + MooTuning/SquidTuning)：
//  · calorie 型(海牛/鱿)：进食效果在线时填充 100%/(4周期)、满了一次性挤走 capacity；
//      长期覆盖=min(1,成人代谢μ/0.9)。满速 Moo 200→咸乳50、DieselMoo 800→生物柴油200、Squid 200→墨汁50 kg/周期。
//  · fertility 型(海马)：榨「繁殖力」(与下蛋同一池)：每次挤 dropMass=100kg 卵浆、耗 50% 满繁殖力 → 1 蛋当量(100%)=2 次挤=200kg。
//      门控:驯化+快乐(幸福≥1)+繁殖力≥75%+非老年(age>90%寿命停)。保留 1 蛋维持种群,余下繁殖力转卵浆(见 critterPorts)。
export const MILKABLE: Record<string, { element: string; mode: 'calorie' | 'fertility'; perCycleKg?: number; dropMassKg?: number; fertilityPerMilking?: number }> = {
  Moo:       { element: 'Milk',         mode: 'calorie',   perCycleKg: 50 },
  DieselMoo: { element: 'RefinedLipid', mode: 'calorie',   perCycleKg: 200 },
  Squid:     { element: 'Ink',          mode: 'calorie',   perCycleKg: 50 },
  SeaHorse:  { element: 'FishMilk',     mode: 'fertility', dropMassKg: 100, fertilityPerMilking: 0.5 },
};
export const ELDERLY_AGE_FRACTION = 0.9; // 反编译 AgeMonitor.ELDERLY_THRESHOLD：age > 90% maxAge = 老年(海马挤奶停)
export const isMilkable = (critterId: string) => critterId in MILKABLE;

// ── 海牛(释气海牛 Moo / 魁梧海牛 DieselMoo) 陨石繁殖（反编译 BeckoningMonitor/MooTuning/GassyMooCometConfig + wiki 校准）──
// 海牛**不下蛋、无孵化、无幼崽**：吃饱获「吃饱(Welcoming Moo'd)」buff，buff 在线时累积「Accu-moo-lation」6.25%/周期(=100/(600×16))。
//  满 100% **且暴露于太空**(ExposedToSunlight>0，**不是陨石雨**！海牛自己向太空发射陨石) → 鸣叫发射陨石，落地直接生成
//  一只**野生成体**海牛(craterPrefabs=["Moo"])。陨石带来的是野生个体，wiki 原文「they do not technically reproduce」。
//  buff 在线占比 = min(1, 吃料卡路里 / WELLFED 180000)；吃饱时卡路里 = μ×STANDARD 200000 → 占比 = min(1, μ×10/9)。
//  ⇒ **幸福度不直接影响繁殖**(无 FertilityMonitor/Happiness 乘数)，只经**代谢 μ** 间接影响吃料→累积速度：
//     常态(μ=1) → 每 16 周期召唤 1 只、一辈子 4 次(BECKONS_PER_LIFESPAN)；拥挤压幸福→μ0.2→繁殖近停(种群自限)；野生 μ0.25 慢约 3.6×。
export const MOO_BECKON_CYCLES = 16;     // 填满 Accu-moo-lation 的周期(吃饱·满代谢)；= floor((STANDARD_LIFESPAN 75 − BECKON_FUDGE 11)/BECKONS_PER_LIFESPAN 4)
export const MOO_WELLFED_CAL = 180000;   // WELLFED_CALORIES_PER_CYCLE = STANDARD 200000 × 0.9（buff 累积分母）
export const MOO_STANDARD_CAL = 200000;  // STANDARD_CALORIES_PER_CYCLE（吃饱时卡路里 = μ × 此值）
// 召唤陨石的物种（初始 song chance，反编译 MooTuning.Base/DieselSongChances 归一化）：98% 同种 / 2% 变种。
//  饲料动态修正(吃释气草→海牛 +0.05/周期；Plant Husk(PlantFiber)→魁梧 +0.05；指数收敛近 100%) → 稳态用初始值(同蛋变异基础权重)。
export const MOO_SONG_CHANCES: Record<string, { species: string; weight: number }[]> = {
  Moo:       [{ species: 'Moo', weight: 0.98 }, { species: 'DieselMoo', weight: 0.02 }],
  DieselMoo: [{ species: 'Moo', weight: 1 / 3 }, { species: 'DieselMoo', weight: 2 / 3 }],
};
/** 是否海牛族（陨石繁殖：无蛋、过剩作活体X）。 */
export const isMooRepro = (critterId: string) => critterId in MOO_SONG_CHANCES;

// ── 飞鱼（Puft 浮空鱼家族）贵族邻近繁殖（反编译 PuftTuning/FertilityModifier `PuftAlphaBalance` + wiki 校准）──
// 飞鱼繁殖是「贵族(PuftAlpha)邻近」**双稳态**，不是静态权重（基础权重只是种子，动态 τ≈6.7 周期就盖过它）：
//   · 房间**没活贵族** → 贵族蛋概率冲向 ~100% → 飞鱼狂下贵族蛋（补一只贵族）。
//   · 房间**有活贵族** → 贵族蛋抽干、变种蛋慢爬 → 飞鱼**纯繁殖自己**。
//   · 贵族(PuftAlpha)自己 98% 下普通蛋、**不能自繁殖**，只能靠空窗期别的飞鱼补贵族蛋。判定按**房间活体(成体+幼体)**、不算蛋。
// 计算图建模「分养」复杂模块（单房间的时间叠加态建不了，见讨论）：节点上的“邻近贵族”开关切换繁殖模式——
//   开启(有贵族)→纯繁殖自己；关闭(空窗)→产贵族蛋 + 补自己蛋。贵族节点产普通蛋 + 补贵族蛋。靠既有蛋经济边互喂、求解器平衡。
export const PUFT_SPECIES = new Set(['Puft', 'PuftOxylite', 'PuftBleachstone', 'PuftAlpha']);
export const PUFT_PRINCE = 'PuftAlpha';        // 贵族飞鱼（催化剂）
export const PUFT_PRINCE_EGG = 'PuftAlphaEgg'; // 贵族飞鱼蛋
export const PUFT_PRINCE_SELF_WEIGHT = 0.02;   // 贵族自身下蛋:98% 普通蛋 + 2% 贵族蛋（EGG_CHANCES_ALPHA 归一化）
export const isPuft = (critterId: string) => PUFT_SPECIES.has(critterId);
export const isPuftPrince = (critterId: string) => critterId === PUFT_PRINCE;

// 缓螺(反编译 BaseSnailConfig/SnailTuning/MoltDropperMonitor/MoistureMonitor，仅成体)：
//  ① 蜕壳 molt(MoltDropperMonitor)：**快乐(幸福≥1) 且 喂食(不饿)** → 固定 10kg 壳/周期(600s冷却)。不快乐/饿肚=0。
//  ② 粘蛋白 Mucus(液,MoistureMonitor)：基础 15kg/周期(MUCUS_PER_CYCLE) + **干地 +15(→30)**；乘数 不快乐(幸福≤−1)×0.5、野生×0.25；不受代谢μ。
export const SNAIL_MOLT: Record<string, { shell: string; kgPerCycle: number }> = {
  Snail:     { shell: 'SnailShell',     kgPerCycle: 10 },
  SnailIron: { shell: 'SnailIronShell', kgPerCycle: 10 },
};
export const MUCUS_KG_PER_CYCLE = 15;     // 粘蛋白基础(成体,泡液)
export const MUCUS_DRY_LAND_BONUS = 15;   // 干地额外(→30，但会脱水需补水)
export const isSnail = (critterId: string) => critterId in SNAIL_MOLT;

// 蟹类脱壳（反编译 CrabConfig/CrabWoodConfig/BabyCrabConfig/BabyCrabWoodConfig/CrabTuning）：
//  · 抛壳蟹：幼体成熟固定掉 30kg 蟹壳；成年体没有 MoltDropperMonitor，不会周期脱壳。
//  · 木壳蟹：幼体成熟固定掉 50kg 木蟹壳；成年体快乐、不饿且当前格非乙醇时，每 600s 掉 100kg。
//  · 两者死亡时还会掉同种壳；死亡、成熟与可选的周期脱壳必须聚合成唯一物质端口，避免互相覆盖。
export interface CrabMoltSpec {
  shellId: string;
  maturationKg: number;
  periodicKgPerCycle?: number;
}
export const CRAB_MOLT: Readonly<Record<string, CrabMoltSpec>> = {
  Crab: { shellId: 'CrabShell', maturationKg: 30 },
  CrabWood: { shellId: 'CrabWoodShell', maturationKg: 50, periodicKgPerCycle: 100 },
};
export const isMoltingCrab = (critterId: string): boolean => critterId in CRAB_MOLT;
export const CRAB_WOOD_SHELL_ID = 'CrabWoodShell';
export const CRAB_WOOD_MATURATION_MOLT_KG = 50;
export const CRAB_WOOD_PERIODIC_MOLT_KG_PER_CYCLE = 100;
export const isCrabWood = (critterId: string): boolean => critterId === 'CrabWood';

export interface CritterShearSpec {
  item: string;
  dropMassKg: number;
  growthCycles: number;
  initialPct: number;
  system: 'scale' | 'wellfed' | 'element';
  atmosphere?: string;
  requiredFood?: string;
  temperatureRangeC?: [number, number];
  stuntedGrowthMultiplier?: number;
}
export const critterShearSpec = (critterId: string): CritterShearSpec | undefined => (
  critters.find((critter) => critter.id === critterId)?.shear as CritterShearSpec | undefined
);
export const shearRequiredFoodSelected = (critterId: string, config: CritterConfig): boolean => {
  const requiredFood = critterShearSpec(critterId)?.requiredFood;
  return !requiredFood || critterFoodIds(config).includes(requiredFood);
};
/** 是否可牧养(建牧场/驯化/梳理)。数据缺省=可牧养;仅蚋虱等标 ranchable:false → 永远野生。 */
export const isRanchable = (critterId: string) => (critters.find((c) => c.id === critterId) as { ranchable?: boolean } | undefined)?.ranchable !== false;
/** 是否吃食(有食谱)。无食谱(如蚋虱:靠叮咬不进食)→ 面板隐藏「喂食」。 */
export const hasDiet = (critterId: string) => critterFoods(critterId).length > 0;
/** 缓螺粘蛋白乘数：野生×0.25、驯化不快乐(幸福≤−1)×0.5、否则×1。 */
export const mucusMul = (tame: boolean, happiness: number) => (!tame ? 0.25 : happiness <= -1 ? 0.5 : 1);

// 水生物种(反编译 canSwim=true / FishOvercrowdingMonitor:Pacu族/拟管/灯喙鱼/鼓气鱼/彩斑鱿/海马/矿甲龟)。
//  → 圈养设施用**水生版**图标:水生直饮器(aquatic_brackene_fountain)、水生挤奶站(milking_station_aquatic)。
export const AQUATIC = new Set(['Pacu', 'PacuTropical', 'PacuCleaner', 'PrehistoricPacu', 'ParrotFish', 'PufferFish', 'Squid', 'SeaHorse', 'SeaTurtle', 'SquirrelAquatic', 'SquirrelAquaticBaby']);
export const isAquatic = (critterId: string) => AQUATIC.has(critterId);

// 飞行物种(Flyer 移动 → 用「飞行小动物公寓」AirBorneCritterCondo):喷浮飞鱼(Puft)族 / 浮油生物(Oilfloater)族 / 发光虫(LightBug)族。
export const FLYING = new Set([
  'Puft', 'PuftAlpha', 'PuftBleachstone', 'PuftOxylite',
  'Oilfloater', 'OilfloaterHighTemp', 'OilfloaterDecor',
  'LightBug', 'LightBugBlack', 'LightBugBlue', 'LightBugCrystal', 'LightBugOrange', 'LightBugPink', 'LightBugPurple',
]);
export const isFlying = (critterId: string) => FLYING.has(critterId);

// 是否会过度拥挤：反编译 OvercrowdingMonitor.Def.spaceRequiredPerCreature。锹环田鼠(Mole)族 =0 → **永不拥挤**
//  (spaceTiles=0)，故无「拥挤」幸福项。其余物种 spaceTiles/spaceRequired 8/12/16。未知物种默认会拥挤。
export const canOvercrowd = (critterId?: string): boolean => {
  if (!critterId) return true;
  const c = critters.find((x) => x.id === critterId);
  return (c?.spaceTiles ?? c?.spaceRequired ?? 0) > 0;
};

export const INCUBATOR_INCUBATION_MULTIPLIER = 5;
/** 有正常蛋→幼崽孵化阶段；海牛/辐射蜂等特殊繁殖不适用。 */
export const hasEggStage = (critterId?: string): boolean => {
  if (!critterId) return false;
  const c = critters.find((x) => x.id === critterId);
  return !!c?.eggId && (c.incubationCycles ?? 0) > 0;
};

export const DEFAULT_CRITTER_CONFIG: CritterConfig = {
  happinessMode: 'fixed',
  tame: true,
  fed: true,
  happiness: 4, // = computeHappiness: 驯化−1 + 梳理+5（默认按已梳理的牧场算；面板会随构成重算）
  rancherHusbandry: DEFAULT_WORKER_ATTRIBUTE_LEVEL,
  replenish: 'adult',
  incubator: false,
  happyMods: { groomed: true },
};

/**
 * 特殊小动物开关的兼容归一。旧画布没有这些字段：逸蜥按“正常可排放”补 true，
 * 大嘴鱼按“未明确启用净化”补 false。其余物种不写入无关字段。
 */
export function normalizeCritterSpecialConfig(critterId: string, config: CritterConfig): CritterConfig {
  if (config.eggChanceOverrides !== undefined) {
    config = { ...config, eggChanceOverrides: normalizedCritterEggOverrides(critterId, config) };
  }
  if (isChameleon(critterId)) {
    return { ...config, chameleonChlorineEnabled: config.chameleonChlorineEnabled !== false };
  }
  if (isPacuCleaner(critterId)) {
    return { ...config, pacuCleanerPurificationEnabled: config.pacuCleanerPurificationEnabled === true };
  }
  if (isCrabWood(critterId)) {
    return {
      ...config,
      crabWoodMoltCell: config.crabWoodMoltCell === 'ethanol' ? 'ethanol' : 'nonEthanol',
    };
  }
  return config;
}

/** 幸福度构成项（二合一计算器：勾选→加总→happiness）。直饮器(+5/+3)和驯化(−1)来自其它配置，不在此列。
 *  `critters` 限定适用物种（缺省=全物种）：呼吸新鲜空气仅灯喙鱼(ParrotFish 浮出水面呼吸，反编译 SurfaceAirConsumerMonitor 只挂它)。
 *  梳理(RANCHED)全可牧养通用；公寓(CritterCondo)按劳务表，绝大多数物种可用 → 也作通用。 */
export const HAPPY_SOURCES: { key: 'groomed' | 'condo' | 'freshAir'; label: string; val: number; critters?: string[] }[] = [
  { key: 'groomed', label: '梳理站', val: 5 },
  { key: 'condo', label: '公寓', val: 1 },
  { key: 'freshAir', label: '新鲜空气', val: 2, critters: ['ParrotFish'] }, // 仅灯喙鱼
];

/** 该物种可用的幸福度来源（按 HAPPY_SOURCES.critters 过滤掉不适用的）。 */
export function happySourcesFor(critterId: string): typeof HAPPY_SOURCES {
  return HAPPY_SOURCES.filter((s) => !s.critters || s.critters.includes(critterId));
}
const happyApplies = (key: 'groomed' | 'condo' | 'freshAir', critterId?: string): boolean => {
  const src = HAPPY_SOURCES.find((s) => s.key === key);
  return !src?.critters || (critterId != null && src.critters.includes(critterId)); // 物种专属项缺 critterId 时不计入
};

/** 由配置算出幸福度（= 各加成 + 驯化−1 + 特制食物+2 + 直饮器+5/+3 − 拥挤超员 − 体温罚 + 手动）。
 *  传 critterId 时，物种专属来源(如呼吸新鲜空气仅灯喙鱼)只对适用物种计入。critterPorts 读 config.happiness，面板负责保持它=本函数结果。 */
export function computeHappiness(config: CritterConfig, critterId?: string): number {
  let h = 0;
  if (config.tame) h -= 1;                              // 驯化 −1
  const foodBonus = critterFoodHappinessBonus(critterId);
  if (foodBonus && critterFoodHappinessBonusActive(config, critterId)) h += foodBonus.value;
  if (config.feeder === 'milk') h += 5;                 // 咸乳补水
  else if (config.feeder === 'ink') h += 3;             // 墨汁补水
  const m = config.happyMods ?? {};
  if (m.groomed && config.tame && happyApplies('groomed', critterId)) h += 5; // 梳理会驯化 → 仅驯化群计入打扮
  if (m.condo && happyApplies('condo', critterId)) h += 1;
  if (m.freshAir && happyApplies('freshAir', critterId)) h += 2;  // 仅灯喙鱼
  if (m.crowdedOver && canOvercrowd(critterId)) h -= Math.max(0, m.crowdedOver);   // 拥挤：每超 1 只 −1（田鼠族永不拥挤）
  if (m.tempBad) h -= 1;
  if (m.tempDeadly) h -= 2;
  // 叮咬只支持完整服务：普通 MosquitoBite 输入开关开启时固定 −1。
  // biteHappyDelta 仅供 store 识别旧画布并迁移，不参与运行时计算。
  if (config.receiveBites === true) h -= 1;
  h += m.manual ?? 0;
  return Math.round(h * 10) / 10;
}

/** 代谢属性分解（base + 郁闷/痛苦惩罚 → 总值）。倍率与计算过程解释共用，确保一致。 */
export function metabolismParts(tame: boolean, happiness: number): { base: number; penalty: number; total: number } {
  const base = tame ? 100 : 25;                       // Metabolism：驯化100 / 野生25
  const penalty = happiness <= -1 ? (tame ? -80 : -15) : 0; // 郁闷/痛苦
  return { base, penalty, total: Math.max(0, base + penalty) };
}

/** 代谢倍率 μ：吃/产速率相对数据库基准值(=驯化满足态)的倍数。 */
export function metabolismMul(tame: boolean, happiness: number): number {
  return metabolismParts(tame, happiness).total / 100;
}

/** 固定/变化幸福度共用的平均代谢倍率；变化模式先逐段套阈值，再按时长积分。 */
export function critterMetabolismMul(config: CritterConfig): number {
  return averageHappinessEffect(config, (happiness) => metabolismMul(config.tame, happiness));
}

/** 繁殖倍率 R（相对基础繁殖速率）。 */
export function breedMul(tame: boolean, happiness: number): number {
  return calculateBreedMultiplier(tame, happiness);
}

/** 幸福度落在哪个档（展示用）。 */
export function happinessBracket(happiness: number): '快乐' | '满足' | '郁闷' | '痛苦' {
  if (happiness >= 1) return '快乐';
  if (happiness > -1) return '满足';
  if (happiness > -10) return '郁闷';
  return '痛苦';
}

// ── 养殖区块：圈养设施图标 + 状态标签（照搬游戏小动物状态面板，名/tooltip 取自游戏 po）──────
/** 圈养设施（已启用的→在节点上显建筑图标）。building = public/oni-icons/{building}.png。
 *  喂食器(−野性/60)、梳理站(−野性 11/120) **会驯化** → **野生不显**（野生靠地面投喂、不梳理，显了会误导）。
 *  直饮器/公寓只给幸福、不减野性 → 野生也可用。 */
export function critterFacilities(config: CritterConfig, critterId: string): { building: string; name: string }[] {
  const f: { building: string; name: string }[] = [];
  const aquatic = isAquatic(critterId); // 水生物种用水生版圈养设施图标(喂鱼器/水生直饮器/水生挤奶站/水生梳理站/水生修剪站)
  if (config.tame && config.fed) f.push(aquatic ? { building: 'FishFeeder', name: '喂鱼器' } : { building: 'CreatureFeeder', name: '喂食器' });
  if (config.feeder) f.push(aquatic ? { building: 'UnderwaterMilkFeeder', name: '水生小动物直饮器' } : { building: 'MilkFeeder', name: '小动物直饮器' });
  if (config.milked && isMilkable(critterId)) f.push(aquatic ? { building: 'UnderwaterMilkingStation', name: '水生挤奶站' } : { building: 'MilkingStation', name: '挤奶站' });
  if (config.tame && config.happyMods?.groomed && happyApplies('groomed', critterId)) f.push(aquatic ? { building: 'UnderwaterRanchStation', name: '水生梳理站' } : { building: 'RanchStation', name: '梳理站' });
  // 修剪站(ShearingStation)：可剪毛物种 + 开启剪毛 才显。鳞片型(毛鳞/滑鳞)在氢气自动长鳞、野生也能剪→不门控驯化；
  //  喂养型与元素温度型(珍馐田鼠)都要喂饱才生长→须 fed。与 critterPorts 出剪毛产物同一门控 `(scale || fed)`。
  const sh = critterShearSpec(critterId);
  if (sh && config.shear !== false && (sh.system === 'scale' || (config.fed && shearRequiredFoodSelected(critterId, config))))
    f.push(aquatic ? { building: 'UnderwaterShearingStation', name: '水生修剪站' } : { building: 'ShearingStation', name: '修剪站' });
  // 公寓按移动方式选图标:水生→水生公寓、飞行→飞行公寓、其余→普通小动物公寓。
  if (config.happyMods?.condo && happyApplies('condo', critterId))
    f.push(aquatic ? { building: 'UnderwaterCritterCondo', name: '水生小动物公寓' }
         : isFlying(critterId) ? { building: 'AirBorneCritterCondo', name: '飞行小动物公寓' }
         : { building: 'CritterCondo', name: '小动物公寓' });
  // 孵化器只在「补充蛋+摇篮曲」时出现；其 5× 孵化计入阶段库存，耗电/发热按约定忽略。
  if (config.replenish === 'egg' && config.incubator && hasEggStage(critterId))
    f.push({ building: 'EggIncubator', name: '孵化器' });
  return f;
}

export interface CritterTag { name: string; gameKey?: string; delta?: number; tooltip: string; tone: 'good' | 'bad' | 'neutral' }
/** 状态标签（·开头那种，照搬游戏面板）：驯化/心情/打扮/舒适/补水/呼吸新鲜空气/拥挤/体温。delta=对幸福度的影响。 */
export function critterStatusTags(config: CritterConfig, critterId: string): CritterTag[] {
  const tags: CritterTag[] = [];
  const m = config.happyMods ?? {};
  const fixedHappiness = config.happinessMode !== 'cycle';
  tags.push(config.tame
    ? { name: '温顺', gameKey: 'CREATURES.MODIFIERS.TAME', delta: -1, tooltip: '这只小动物已被驯化（幸福度 −1；代谢/繁殖正常，且不会再变回野生）', tone: 'neutral' }
    : { name: '野性', gameKey: 'CREATURES.MODIFIERS.WILD', tooltip: '这只小动物是野生的（代谢 ×0.25、繁殖 ×1；不会饿死，繁殖不受幸福度加成）', tone: 'neutral' });
  if (fixedHappiness) {
    const br = happinessBracket(config.happiness);
    const R = breedMul(config.tame, config.happiness);
    const moodKey = br === '快乐'
      ? `CREATURES.MODIFIERS.${config.tame ? 'HAPPY_TAME' : 'HAPPY_WILD'}`
      : `CREATURES.MODIFIERS.${br === '满足' ? 'NEUTRAL' : br === '郁闷' ? 'GLUM' : 'MISERABLE'}`;
    tags.push({ name: `心情：${br}`, gameKey: moodKey, tooltip: `幸福度 ${config.happiness}（${br}） → 繁殖 ×${Math.round(R * 100) / 100}、代谢 ×${Math.round(critterMetabolismMul(config) * 100) / 100}`, tone: br === '快乐' || br === '满足' ? 'good' : 'bad' });
  }
  if (fixedHappiness && m.groomed && config.tame && happyApplies('groomed', critterId)) tags.push({ name: '打扮', gameKey: 'CREATURES.MODIFIERS.RANCHED', delta: 5, tooltip: '这只小动物刚刚被照料了，感觉棒棒的（梳理站；梳理会驯化，故仅驯化群有此项）', tone: 'good' });
  if (fixedHappiness && m.condo && happyApplies('condo', critterId)) tags.push({ name: '舒适', gameKey: 'CREATURES.MODIFIERS.CRITTERCONDOINTERACTEFFECT', delta: 1, tooltip: '这只小动物最近拜访了小动物公寓，很愉快', tone: 'good' });
  if (fixedHappiness && config.feeder === 'milk') tags.push({ name: '补水：咸乳', gameKey: 'CREATURES.MODIFIERS.HADMILK', delta: 5, tooltip: '这只小动物刚从直饮器喝了咸乳', tone: 'good' });
  else if (fixedHappiness && config.feeder === 'ink') tags.push({ name: '补水：鱿鱼墨汁', gameKey: 'CREATURES.MODIFIERS.HADINK', delta: 3, tooltip: '这只小动物刚从直饮器喝了鱿鱼墨汁', tone: 'good' });
  const foodBonus = critterFoodHappinessBonus(critterId);
  if (fixedHappiness && foodBonus && critterFoodHappinessBonusActive(config, critterId)) {
    tags.push({
      name: foodBonus.statusName,
      gameKey: foodBonus.gameKey,
      delta: foodBonus.value,
      tooltip: `这只小动物最近吃过${foodBonus.label}（幸福度 +${foodBonus.value}）`,
      tone: 'good',
    });
  }
  if (fixedHappiness && m.freshAir && happyApplies('freshAir', critterId)) tags.push({ name: '呼吸新鲜空气', gameKey: 'CREATURES.MODIFIERS.SURFACEAIRCONSUMED', delta: 2, tooltip: '这只小动物浮出水面呼吸了新鲜空气（仅灯喙鱼）', tone: 'good' });
  if (fixedHappiness && m.crowdedOver && m.crowdedOver > 0 && canOvercrowd(critterId)) tags.push({ name: '拥挤', gameKey: 'CREATURES.MODIFIERS.OVERCROWDED.CROWDED', delta: -m.crowdedOver, tooltip: `房间里小动物超出容量 ${m.crowdedOver} 只 → 幸福度 −${m.crowdedOver}（每超 1 只 −1）`, tone: 'bad' });
  if (fixedHappiness && m.tempBad) tags.push({ name: '不适体温', gameKey: 'CREATURES.MODIFIERS.CRITTER_TEMPERATURE_UNCOMFORTABLE', delta: -1, tooltip: '这只小动物处于不适体温（幸福度 −1）', tone: 'bad' });
  return tags;
}

/** 反推：给定目标幸福度，其它项固定时，需要多少超额拥挤只数把幸福度压到目标（拥挤是唯一可调的连续负项）。 */
export function crowdedForHappiness(config: CritterConfig, critterId: string, targetHappiness: number): number {
  const withoutCrowd = computeHappiness({ ...config, happyMods: { ...config.happyMods, crowdedOver: 0 } }, critterId);
  return Math.max(0, Math.round((withoutCrowd - targetHappiness) * 10) / 10); // 超额只数 = 无拥挤幸福 − 目标
}

export interface CritterPort { materialId: string; rate: number } // g/s（每只）

/** 海马“产蛋 / 挤奶”共享繁殖力池的一次权威分配记录。 */
export interface CritterFertilityMilkingCalculation {
  active: boolean;
  entryAgeCycles: number;
  exitAgeCycles: number;
  elderlyThresholdCycles: number;
  elderlyWindowCycles: number;
  milkableWindowCycles: number;
  fertilityIntervalCycles: number;
  elderlyEggEquivalent: number;
  milkableEggEquivalent: number;
  reservedEggEquivalent: number;
  milkedFertilityEquivalent: number;
  laidEggEquivalent: number;
  milkKgPerEggEquivalent: number;
  milkKgPerCycle: number;
  laidEggsPerCycle: number;
  netEggsPerCycle: number;
}

export interface CritterPorts {
  inputs: CritterPort[];
  outputs: CritterPort[];
  /** 展示用派生量（每只 / 每周期），UI 直接显示，不参与求解 */
  meta: {
    metabolismMul: number;
    feedMul: number;               // 食物/产物有效代谢 = μ ×(成年占比 + 0.1×幼崽占比)；蛋阶段为 0
    babyFrac: number;              // 完整生命周期中的幼崽占比（补幼崽/蛋时>0；幼崽吃/产仅 10%）
    breedMul: number;
    breedIntervalCycles: number;   // 繁殖间隔（周期），Infinity=停
    eggsPerLife: number;           // 一辈子下蛋 E（floor；不喂=0）
    adultCycles: number;           // 成年期 A
    occupancyCycles: number;       // 自然占栏时长（喂食老死，补充方式决定）
    lifeCycles: number;            // 本节点完整换代周期：按补充方式包含蛋、幼体与成年阶段
    naturalLifeCycles: number;     // 未处死时的自然占栏周期
    adultLifeCycles: number;       // 本节点内实际成年阶段时长（不含幼体）
    naturalAdultLifeCycles: number;// 未处死时的成年阶段时长
    babyResidenceCycles: number;   // 补幼崽/蛋时本节点内的幼体阶段时长；补刚成年=0
    hasCalorieSystem: boolean;
    hasBabyStage: boolean;
    hasEggStage: boolean;
    baseIncubationCycles: number; // 自然孵化周期
    incubationMultiplier: number;// 自然×1 / 孵化器摇篮曲×5
    eggResidenceCycles: number;   // 仅补充蛋时的蛋阶段驻留；计入完整换代周期，期间消耗/产出为 0
    incubatorsPerCount: number;   // 每1个完整生命周期栏位所需的平均孵化器占用数（耗电忽略）
    birthCaloriesKcal: number;     // 出生时 90% 胃容量
    babyCaloriesBurnedKcal: number;// 不喂食时，独立/本地育婴阶段按 10% 代谢消耗
    adultEntryCaloriesKcal: number;// 成长继承后进入成年阶段的卡路里
    adultEntryCalorieFraction: number;
    adultDepleteCycles: number;    // 进入成年阶段后到卡路里归零的时间
    starveTimerCycles: number;     // 卡路里归零后的驯化饿死计时
    culled: boolean;               // 是否被处死年龄提前截断
    breedWindowCycles: number;     // 繁殖窗口（喂食/野生=成年期；驯化不喂=有粮期+饿肚期；处死会截断）
    breedWin1Cycles: number;       // 有粮期(常态)繁殖周期
    breedWin2Cycles: number;       // 饿肚期繁殖周期（驯化不喂；按 R2=breedMul(h−10) 积累）
    breedMul2: number;             // 饿肚期繁殖倍率 R2（OUT_OF_CALORIES 幸福−10 后）
    laidPerCycle: number;          // 下蛋率（每只·每周期，含所有变种）
    netEggsPerCycle: number;       // 本体蛋净额（每只·每周期）= 下蛋×本体率 − 补充：>0 余蛋出、<0 缺蛋入
    deathsPerCycle: number;        // 死亡率（每只·每周期）= 补充种群所需(用本体蛋孵化，内部)
    popAdultsPerCount: number;     // 种群分解：成年/N（卡片 ×N 为完整生命周期总数）
    popBabiesPerCount: number;     // 幼崽/N（补幼崽/蛋时 >0）
    popEggsPerCount: number;       // 蛋/N（仅补充蛋时 >0；三阶段之和为 1）
    shearItem?: string;            // 剪毛产物 id（可剪毛物种才有）
    shearsPerLife: number;         // 占栏内剪毛次数
    shearPerCycle: number;         // 剪毛产出（每只·每周期，kg）
    shearAtmosphere?: string;      // 剪毛所需气氛（scale 型：氢气）
    shearGrowthCycles?: number;    // 当前条件下从 0 长满的周期数
    shearGrowthMultiplier?: number;// 当前野性/心情/进食覆盖后的生长倍率
    shearRequiredFood?: string;    // 只有该食物分支获得剪毛生长效果
    shearRequiredFoodSelected?: boolean;
    shearTemperatureRangeC?: [number, number]; // element 型的最佳食物温度
    milkItem?: string;             // 挤奶产物 id（可挤物种 + milked 时才有：咸乳/生物柴油/墨汁/卵浆）
    milkPerCycleKg?: number;       // 挤奶产出（每只·每周期，kg）
    milkMode?: 'calorie' | 'fertility'; // 卡路里型(海牛/鱿) / 繁殖力型(海马，与蛋抢资源)
    fertilityMilking?: Readonly<CritterFertilityMilkingCalculation>;
    mucusItem?: string;            // 粘蛋白 id（缓螺，液体）
    mucusPerCycleKg?: number;      // 粘蛋白产出（每只·每周期，kg）
    shellItem?: string;            // 缓螺壳 id（蜕壳，快乐+喂食才有）
    shellPerCycleKg?: number;      // 缓螺壳产出（每只·每周期，kg）
    crabShellItem?: string;
    crabDeathShellPerCycleKg?: number;
    crabMaturationShellPerCycleKg?: number;
    crabPeriodicMoltEnabled?: boolean;
    crabPeriodicShellPerCycleKg?: number;
    crabTotalShellPerCycleKg?: number;
    // 多食物：每选中食物的①端口(吃料+产物)。store-bridge 用「shared + 每食物①」拆成 per-食物配方,求解器按供给分配各食物只数。
    foodPorts: { foodId: string; food: string; product?: string; inPort: CritterPort; outPort?: CritterPort; extraOutputs?: CritterPort[] }[];
    sharedInputs: CritterPort[];                     // 与食物无关的输入(直饮器)——每条 per-食物配方都含
    sharedOutputs: CritterPort[];                    // 与食物无关的输出(蛋/肉/奶/粘蛋白/壳)——每条 per-食物配方都含
    multiFood: boolean;                              // 选了≥2 种食物（节点按合并多配方处理,逐边流量由求解器定）
    eggId?: string;
    eggChances?: { egg: string; weight: number }[]; // 下蛋权重表（变异）：本体蛋 + 各变种蛋归一化概率
    morphSplit: boolean;                            // 本次是否拆出了变种蛋（考虑变异+驯化+确有变种）
    mooRepro: boolean;                              // 海牛族陨石繁殖（无蛋；过剩 → 活体X 输出）
    mooBeckonFactor: number;                        // Accu-moo-lation 在线填充率 = min(1, μ×10/9)（吃饱+太空才>0；0=不繁殖）
    puftRepro: boolean;                             // 飞鱼族（贵族邻近双稳态繁殖）
    puftPrince: boolean;                            // 是否贵族飞鱼（催化剂本体）
    beeHiveMode?: BeeHiveMode;                      // 辐射蜂巢专用
    beeHiveOutput?: BeeHiveOutput;                  // 辐射蜂巢活体输出阶段
    glom?: boolean;                                 // 疫病章鱼专用（固定排污氧）
    glomPollutedOxygenKgPerCycle?: number;
    glomDeathPollutedOxygenKg?: number;
    chameleonChlorineEnabled?: boolean;
    chameleonChlorineKgPerCycle?: number;
    pacuCleanerPurificationEnabled?: boolean;
    pacuCleanerPurificationKgPerCycle?: number;
  };
}

function emptyCritterMeta(overrides: Partial<CritterPorts['meta']> = {}): CritterPorts['meta'] {
  return {
    metabolismMul: 0,
    feedMul: 0,
    babyFrac: 0,
    breedMul: 0,
    breedIntervalCycles: Infinity,
    eggsPerLife: 0,
    adultCycles: 0,
    occupancyCycles: 0,
    lifeCycles: 0,
    naturalLifeCycles: 0,
    adultLifeCycles: 0,
    naturalAdultLifeCycles: 0,
    babyResidenceCycles: 0,
    hasCalorieSystem: false,
    hasBabyStage: false,
    hasEggStage: false,
    baseIncubationCycles: 0,
    incubationMultiplier: 1,
    eggResidenceCycles: 0,
    incubatorsPerCount: 0,
    birthCaloriesKcal: 0,
    babyCaloriesBurnedKcal: 0,
    adultEntryCaloriesKcal: 0,
    adultEntryCalorieFraction: 0,
    adultDepleteCycles: 0,
    starveTimerCycles: 0,
    culled: false,
    breedWindowCycles: 0,
    breedWin1Cycles: 0,
    breedWin2Cycles: 0,
    breedMul2: 0,
    laidPerCycle: 0,
    netEggsPerCycle: 0,
    deathsPerCycle: 0,
    popAdultsPerCount: 0,
    popBabiesPerCount: 0,
    popEggsPerCount: 0,
    shearsPerLife: 0,
    shearPerCycle: 0,
    foodPorts: [],
    sharedInputs: [],
    sharedOutputs: [],
    multiFood: false,
    morphSplit: false,
    mooRepro: false,
    mooBeckonFactor: 0,
    puftRepro: false,
    puftPrince: false,
    ...overrides,
  };
}

function glomPorts(): CritterPorts {
  const outputs: CritterPort[] = [{ materialId: 'ContaminatedOxygen', rate: GLOM_POLLUTED_OXYGEN_KG_PER_CYCLE * KG_CYCLE_TO_GS }];
  return {
    inputs: [],
    outputs,
    meta: emptyCritterMeta({
      glom: true,
      glomPollutedOxygenKgPerCycle: GLOM_POLLUTED_OXYGEN_KG_PER_CYCLE,
      glomDeathPollutedOxygenKg: GLOM_DEATH_POLLUTED_OXYGEN_KG,
      sharedOutputs: outputs,
    }),
  };
}

function beeHivePorts(config: CritterConfig): CritterPorts {
  const mode = config.beeHiveMode ?? 'uranium';
  const output = config.beeHiveOutput ?? 'baby';
  if (mode === 'live') {
    const entityId = BEE_HIVE_OUTPUT_OPTIONS.find((o) => o.id === output)?.entityId ?? 'BeeBaby';
    const live = liveByEntity(entityId);
    const outputs: CritterPort[] = live
      ? [{ materialId: live.liveId, rate: BEE_HIVE_LIVE_PER_CYCLE * live.massKg * KG_CYCLE_TO_GS }]
      : [];
    return {
      inputs: [],
      outputs,
      meta: emptyCritterMeta({
        beeHiveMode: mode,
        beeHiveOutput: output,
        laidPerCycle: BEE_HIVE_LIVE_PER_CYCLE,
        sharedOutputs: outputs,
      }),
    };
  }
  const inputs: CritterPort[] = [{ materialId: 'UraniumOre', rate: BEE_HIVE_URANIUM_KG_PER_CYCLE * KG_CYCLE_TO_GS }];
  const outputs: CritterPort[] = [{ materialId: 'EnrichedUranium', rate: BEE_HIVE_ENRICHED_KG_PER_CYCLE * KG_CYCLE_TO_GS }];
  return {
    inputs,
    outputs,
    meta: emptyCritterMeta({
      beeHiveMode: mode,
      beeHiveOutput: output,
      sharedInputs: inputs,
      sharedOutputs: outputs,
    }),
  };
}

/** 饲料触发变异表（反编译 FertilityModifier 的 CreateDietaryModifier）：基础物种吃了某主食 → 种群会逐渐变异成某变体。
 *  只列**可从主食判断**的（哈奇/毛鳞/树鼠/冰肚皮）；热带帕库等是温度触发、无法从食物推断，不在此。
 *  key=基础物种 id，food=触发主食 id，morph=会渐变成的变体物种 id。 */
export const MORPH_FOOD_TRIGGERS: Record<string, { food: string; morph: string }[]> = {
  Hatch: [
    { food: 'SedimentaryRock', morph: 'HatchHard' },   // 沉积岩 → 石壳哈奇
    { food: 'Dirt', morph: 'HatchVeggie' },            // 泥土 → 草质哈奇
  ],
  Drecko: [{ food: 'BasicSingleHarvestPlant', morph: 'DreckoPlastic' }], // 米虱木 → 滑鳞壁虎
  Squirrel: [{ food: 'BasicFabricPlant', morph: 'SquirrelHug' }],        // 芦苇 → 毛绒树鼠
  IceBelly: [{ food: 'FriesCarrot', morph: 'GoldBelly' }],              // 胡萝卜薯条 → 金肚皮
  Moo: [{ food: 'PlantFiber', morph: 'DieselMoo' }],                    // Plant Husk(植物外壳) → 渐召唤魁梧海牛(song chance 漂移)
};

/** 该(基础)物种吃这个主食会不会渐变成变体？返回变体物种 id（非稳态养殖），否则 null。 */
export function morphTrigger(critterId: string, foodId?: string): string | null {
  if (!foodId) return null;
  return MORPH_FOOD_TRIGGERS[critterId]?.find((t) => t.food === foodId)?.morph ?? null;
}

/** 取该小动物的食谱行（按 foodId，缺省首条）。 */
export function critterFoodRow(c: any, foodId?: string) {
  const table = critterFoodTable(c);
  if (!table.length) return undefined;
  const critterId = c?.id ?? '';
  return (foodId && table.find((r) => sealFoodId(critterId, r.food) === foodId)) || table[0];
}

/** 有效选中食物列表；数组顺序就是配方溢出优先级。 */
export function critterFoodIds(config: CritterConfig): string[] {
  const ids = config.foodIds ?? [];
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))];
}

/** 显式空食物列表无法维持“喂食”状态；未记录 foodIds 的旧画布继续沿用首条食物。 */
export function normalizeCritterFeeding(config: CritterConfig): CritterConfig {
  if (!config.fed || config.foodIds === undefined || critterFoodIds(config).length > 0) return config;
  return { ...config, fed: false };
}

export interface CritterCalorieLifecycle {
  maxAgeCycles: number;
  adultCycles: number;
  babyGrowthCycles: number;
  babyResidenceCycles: number;
  hasCalorieSystem: boolean;
  hasBabyStage: boolean;
  hasEggStage: boolean;
  baseIncubationCycles: number;
  incubationMultiplier: number;
  eggResidenceCycles: number;
  birthCaloriesKcal: number;
  babyCaloriesBurnedKcal: number;
  adultEntryCaloriesKcal: number;
  adultEntryCalorieFraction: number;
  adultDepleteCycles: number;
  starveTimerCycles: number;
  naturalAdultLifeCycles: number;
  adultLifeCycles: number;
  naturalLifeCycles: number;
  lifeCycles: number;
  culled: boolean;
}

export type CritterTurnoverCause = 'old-age' | 'starvation' | 'early-cull';

export interface CritterDeathDropCalculation {
  /** 游戏定义的死亡掉落；活取模式下仍保留，便于说明屠宰后会得到什么。 */
  dropMaterialId: string;
  /** 实际出现在计算图端口上的物质；活取模式下会是“活体…”物质。 */
  outputMaterialId: string;
  dropKgPerDeath: number;
  outputKgPerTurnover: number;
  outputKgPerCycle: number;
  asLive: boolean;
}

/**
 * 稳定种群中，每次活体换代都要孵化一枚本体蛋；若该蛋有真实蛋壳，孵化后蛋壳
 * 是与余蛋去向无关的固定副产。余蛋在下游敲蛋/孵化时产生的蛋壳仍由蛋转化过程负责。
 */
export interface CritterReplacementEggShellCalculation {
  eggId: string;
  eggMassKg: number;
  shellFraction: number;
  shellKgPerTurnover: number;
  outputKgPerCycle: number;
}

/**
 * 稳态换代与死亡掉落的同源计算记录。
 * critterPorts 用它生成真实端口，解释层也读取同一记录，避免“端口一套、说明一套”。
 */
export interface CritterTurnoverCalculation {
  lifecycle: CritterCalorieLifecycle;
  cause: CritterTurnoverCause;
  deathsPerCycle: number;
  drops: CritterDeathDropCalculation[];
  replacementEggShell?: CritterReplacementEggShellCalculation;
}

/**
 * 小动物阶段生命周期：幼体出生为 90% 胃容量、代谢为同配置成年体的 10%，成长时按比例继承卡路里。
 * 「补刚成年」只把幼体放在区外，不会重置卡路里；「补幼崽/蛋」把幼体期计入本节点换代周期。
 * 「补充蛋」还把孵化期计入完整换代周期；蛋阶段代谢、进食、产出与繁殖均为 0。
 * 目前配置只有一个幸福/代谢状态，因此区外育婴与本区统一沿用同一 μ，再乘幼体 10%。
 */
export function critterCalorieLifecycle(critterId: string, config: CritterConfig): CritterCalorieLifecycle {
  const c = critters.find((x) => x.id === critterId);
  const maxAgeCycles = c?.maxAgeCycles ?? c?.lifespanCycles ?? 0;
  const babyGrowthCycles = c?.babyGrowthCycles ?? 0;
  const baseIncubationCycles = Math.max(0, c?.incubationCycles ?? 0);
  const adultCycles = c?.adultCycles ?? (maxAgeCycles && c?.babyGrowthCycles != null ? maxAgeCycles - babyGrowthCycles : maxAgeCycles);
  const maxCaloriesKcal = Math.max(0, c?.maxCaloriesKcal ?? 0);
  const caloriesPerCycle = Math.max(0, c?.caloriesPerCycle ?? 0);
  const hasCalorieSystem = maxCaloriesKcal > 0 && caloriesPerCycle > 0;
  const hasEggStage = !!c?.eggId && baseIncubationCycles > 0;
  // 有蛋且有幼体成长时间即视为经历 BabyMonitor；缓螺幼体虽未进标准化 JSON，成人数据仍完整保留这两项。
  const hasBabyStage = !!c?.eggId && babyGrowthCycles > 0;
  const mu = critterMetabolismMul(config);
  const birthCaloriesKcal = hasCalorieSystem ? maxCaloriesKcal * 0.9 : 0;
  const babyCaloriesBurnedKcal = !config.fed && hasBabyStage
    ? caloriesPerCycle * mu * 0.1 * babyGrowthCycles
    : 0;
  const adultEntryCaloriesKcal = config.fed
    ? maxCaloriesKcal
    : Math.max(0, birthCaloriesKcal - babyCaloriesBurnedKcal);
  const adultEntryCalorieFraction = maxCaloriesKcal > 0 ? adultEntryCaloriesKcal / maxCaloriesKcal : 0;
  const rawDepleteCycles = c?.unfedDepleteCycles ?? (caloriesPerCycle > 0 ? birthCaloriesKcal / caloriesPerCycle : 0);
  const rawSurvivalCycles = c?.unfedSurvivalTameCycles ?? rawDepleteCycles;
  const starveTimerCycles = hasCalorieSystem ? Math.max(0, rawSurvivalCycles - rawDepleteCycles) : 0;
  const adultDepleteCycles = !config.fed && hasCalorieSystem && mu > 0
    ? adultEntryCaloriesKcal / (caloriesPerCycle * mu)
    : 0;
  const naturalAdultLifeCycles = config.fed || !config.tame || !hasCalorieSystem
    ? adultCycles
    : Math.min(adultCycles, adultDepleteCycles + starveTimerCycles);
  // 处死年龄定义为成年阶段上限；补幼崽/蛋时幼体期另加，不会被处死周期吞掉。
  const cullAt = config.cullAtCycles && config.cullAtCycles > 0 ? config.cullAtCycles : Infinity;
  const adultLifeCycles = Math.min(naturalAdultLifeCycles, cullAt);
  const includesBaby = config.replenish === 'baby' || config.replenish === 'egg';
  const babyResidenceCycles = includesBaby && hasBabyStage ? babyGrowthCycles : 0;
  const incubationMultiplier = config.replenish === 'egg' && config.incubator
    ? INCUBATOR_INCUBATION_MULTIPLIER
    : 1;
  const eggResidenceCycles = config.replenish === 'egg' && hasEggStage
    ? baseIncubationCycles / incubationMultiplier
    : 0;
  const naturalLifeCycles = eggResidenceCycles + babyResidenceCycles + naturalAdultLifeCycles;
  const lifeCycles = eggResidenceCycles + babyResidenceCycles + adultLifeCycles;

  return {
    maxAgeCycles,
    adultCycles,
    babyGrowthCycles,
    babyResidenceCycles,
    hasCalorieSystem,
    hasBabyStage,
    hasEggStage,
    baseIncubationCycles,
    incubationMultiplier,
    eggResidenceCycles,
    birthCaloriesKcal,
    babyCaloriesBurnedKcal,
    adultEntryCaloriesKcal,
    adultEntryCalorieFraction,
    adultDepleteCycles,
    starveTimerCycles,
    naturalAdultLifeCycles,
    adultLifeCycles,
    naturalLifeCycles,
    lifeCycles,
    culled: Number.isFinite(cullAt) && cullAt < naturalAdultLifeCycles,
  };
}

export function critterTurnoverCalculation(critterId: string, config: CritterConfig): CritterTurnoverCalculation {
  const c = critters.find((x) => x.id === critterId);
  const lifecycle = critterCalorieLifecycle(critterId, config);
  const deathsPerCycle = lifecycle.lifeCycles > 0 ? 1 / lifecycle.lifeCycles : 0;
  const starvesBeforeOldAge = !config.fed
    && config.tame
    && lifecycle.hasCalorieSystem
    && lifecycle.naturalAdultLifeCycles < lifecycle.adultCycles - 1e-9;
  const cause: CritterTurnoverCause = lifecycle.culled
    ? 'early-cull'
    : starvesBeforeOldAge
      ? 'starvation'
      : 'old-age';
  const live = config.deathProduct === 'live' && isLiveHarvestable(critterId)
    ? liveBySpecies(critterId)
    : undefined;
  const drops: CritterDeathDropCalculation[] = (c?.drops ?? []).map((drop: { id: string; amount: number }) => {
    const asLive = !!live && drop.id === live.dropId;
    const outputKgPerTurnover = asLive ? live!.massKg : drop.amount;
    return {
      dropMaterialId: drop.id,
      outputMaterialId: asLive ? live!.liveId : drop.id,
      dropKgPerDeath: drop.amount,
      outputKgPerTurnover,
      outputKgPerCycle: deathsPerCycle * outputKgPerTurnover,
      asLive,
    };
  });

  const eggMass = Number(c?.eggMassKg ?? 0);
  const shellFraction = Number(c?.eggShellRatio ?? 0);
  const replacementEggShell = c?.eggId && eggMass > 0 && shellFraction > 0
    ? {
        eggId: c.eggId,
        eggMassKg: eggMass,
        shellFraction,
        shellKgPerTurnover: eggMass * shellFraction,
        outputKgPerCycle: deathsPerCycle * eggMass * shellFraction,
      }
    : undefined;

  return { lifecycle, cause, deathsPerCycle, drops, replacementEggShell };
}

/**
 * Evidence-first 繁殖记录。允许 critterPorts 传入已经算好的 lifecycle，避免重复工作；
 * Provider 则直接调用二参形式，得到与旧端口完全相同的计算输入。
 */
export function critterReproductionCalculation(
  critterId: string,
  config: CritterConfig,
  lifecycle = critterCalorieLifecycle(critterId, config),
) {
  const c = critters.find((candidate) => candidate.id === critterId);
  const specialCase: CritterReproductionSpecialCase = isMooRepro(critterId)
    ? 'moo'
    : isPuft(critterId)
      ? 'puft'
      : config.milked && MILKABLE[critterId]?.mode === 'fertility'
        ? 'fertility-milking'
        : c?.eggId
          ? 'ordinary'
          : 'no-egg';
  return calculateCritterReproduction({
    critterId,
    config,
    fertileCycles: c?.fertileCycles ?? 0,
    eggId: c?.eggId ?? undefined,
    eggMassKg: c?.eggMassKg ?? undefined,
    eggChances: resolveCritterEggChances(critterId, config),
    lifecycle: {
      adultCycles: lifecycle.adultCycles,
      babyGrowthCycles: lifecycle.babyGrowthCycles,
      babyResidenceCycles: lifecycle.babyResidenceCycles,
      baseIncubationCycles: lifecycle.baseIncubationCycles,
      incubationMultiplier: lifecycle.incubationMultiplier,
      eggResidenceCycles: lifecycle.eggResidenceCycles,
      hasCalorieSystem: lifecycle.hasCalorieSystem,
      maxCaloriesKcal: Math.max(0, c?.maxCaloriesKcal ?? 0),
      caloriesPerCycleKcal: Math.max(0, c?.caloriesPerCycle ?? 0),
      birthCaloriesKcal: lifecycle.birthCaloriesKcal,
      babyCaloriesBurnedKcal: lifecycle.babyCaloriesBurnedKcal,
      adultEntryCaloriesKcal: lifecycle.adultEntryCaloriesKcal,
      adultDepleteCycles: lifecycle.adultDepleteCycles,
      starveTimerCycles: lifecycle.starveTimerCycles,
      naturalAdultLifeCycles: lifecycle.naturalAdultLifeCycles,
      adultLifeCycles: lifecycle.adultLifeCycles,
      lifeCycles: lifecycle.lifeCycles,
    },
    specialCase,
  });
}

/**
 * 海马挤奶与产蛋共享同一繁殖力池。旧端口和 Provider 都读取这份记录，
 * 因此老年强制产蛋、维持种群预留和剩余繁殖力转卵浆不会分叉实现。
 */
export function critterFertilityMilkingCalculation(
  critterId: string,
  config: CritterConfig,
  lifecycle = critterCalorieLifecycle(critterId, config),
  reproduction = critterReproductionCalculation(critterId, config, lifecycle),
): Readonly<CritterFertilityMilkingCalculation> | undefined {
  const milk = MILKABLE[critterId];
  if (milk?.mode !== 'fertility') return undefined;
  const active = !!config.milked
    && config.tame
    && happinessTimeFraction(config, (happiness) => happiness >= 1) > 0
    && reproduction.breedIntervalCycles > 0
    && Number.isFinite(reproduction.breedIntervalCycles);
  const entryAgeCycles = config.replenish === 'adult' ? lifecycle.babyGrowthCycles : 0;
  // 游戏年龄从孵化后开始；蛋期计入种群换代分母，但不能推进活体年龄与老年窗口。
  const postHatchLifeCycles = Math.max(0, lifecycle.lifeCycles - lifecycle.eggResidenceCycles);
  const exitAgeCycles = entryAgeCycles + postHatchLifeCycles;
  const elderlyThresholdCycles = ELDERLY_AGE_FRACTION * lifecycle.maxAgeCycles;
  const elderlyWindowCycles = active
    ? Math.max(0, Math.min(reproduction.breedWindowCycles, exitAgeCycles - elderlyThresholdCycles))
    : 0;
  const milkableWindowCycles = active
    ? Math.max(0, reproduction.breedWindowCycles - elderlyWindowCycles)
    : 0;
  const fertilityIntervalCycles = active ? reproduction.breedIntervalCycles : 0;
  const elderlyEggEquivalent = active ? elderlyWindowCycles / fertilityIntervalCycles : 0;
  const milkableEggEquivalent = active ? milkableWindowCycles / fertilityIntervalCycles : 0;
  const reservedEggEquivalent = active ? Math.max(0, 1 - elderlyEggEquivalent) : 0;
  const milkedFertilityEquivalent = active
    ? Math.max(0, milkableEggEquivalent - reservedEggEquivalent)
    : 0;
  const laidEggEquivalent = active
    ? elderlyEggEquivalent + Math.min(milkableEggEquivalent, reservedEggEquivalent)
    : 0;
  const milkKgPerEggEquivalent = (milk.dropMassKg ?? 0) / (milk.fertilityPerMilking ?? 1);
  const milkKgPerCycle = active && lifecycle.lifeCycles > 0
    ? milkedFertilityEquivalent * milkKgPerEggEquivalent / lifecycle.lifeCycles
    : 0;
  const laidEggsPerCycle = active && lifecycle.lifeCycles > 0
    ? laidEggEquivalent / lifecycle.lifeCycles
    : 0;
  const replacementEggsPerCycle = lifecycle.lifeCycles > 0 ? 1 / lifecycle.lifeCycles : 0;
  return Object.freeze({
    active,
    entryAgeCycles,
    exitAgeCycles,
    elderlyThresholdCycles,
    elderlyWindowCycles,
    milkableWindowCycles,
    fertilityIntervalCycles,
    elderlyEggEquivalent,
    milkableEggEquivalent,
    reservedEggEquivalent,
    milkedFertilityEquivalent,
    laidEggEquivalent,
    milkKgPerEggEquivalent,
    milkKgPerCycle,
    laidEggsPerCycle,
    netEggsPerCycle: laidEggsPerCycle - replacementEggsPerCycle,
  });
}

/** 核心：算一只小动物在给定配置下的全部端口速率（g/s，每只）+ 展示派生量。 */
function baseCritterPorts(critterId: string, config: CritterConfig): CritterPorts {
  config = normalizeCritterFeeding(config);
  if (isBeeHive(critterId)) return beeHivePorts(config);
  if (isGlom(critterId)) return glomPorts();
  // 蚋虱叮咬的幸福惩罚由配置面板通过 computeHappiness 并进 config.happiness；这里直接读最终值。
  const c = critters.find((x) => x.id === critterId);
  const inputs: CritterPort[] = [];
  const outputs: CritterPort[] = [];
  const mu = critterMetabolismMul(config);

  const turnover = critterTurnoverCalculation(critterId, config);
  const lifecycle = turnover.lifecycle;
  const A = lifecycle.adultCycles;
  const naturalLife = lifecycle.naturalLifeCycles;
  const lifeCycles = lifecycle.lifeCycles;
  const adultLife = lifecycle.adultLifeCycles;
  // 繁殖只计算一次：旧端口和统一 Calculation Provider 都从该不可变记录投影。
  const reproduction = critterReproductionCalculation(critterId, config, lifecycle);
  const R = reproduction.breedMultiplier;
  const R2 = reproduction.starvingBreedMultiplier;
  const interval = reproduction.breedIntervalCycles;
  const breedWin1 = reproduction.breedWindow1Cycles;
  const breedWin2 = reproduction.breedWindow2Cycles;
  const breedWindow = reproduction.breedWindowCycles;
  let eggsPerLife = reproduction.eggsPerLife;
  let laidPerCycle = reproduction.grossEggsPerCycle;
  const deathsPerCycle = turnover.deathsPerCycle; // =补充种群所需(用本体蛋孵化)；处死越早越大→肉越多

  // ★ 海牛陨石繁殖（无蛋）：覆盖 eggsPerLife/laidPerCycle 为「召唤次数」。Accu-moo-lation 累积 = breedWindow × buff在线占比 ÷ 16；
  //   占比 = min(1, μ×10/9)(吃饱+太空才>0)；⌊累积⌋ = 一辈子召唤次数。幸福只经 μ 间接影响、无 Fertility 乘数。
  const mooRepro = isMooRepro(critterId);
  let mooBeckonFactor = 0;
  if (mooRepro) {
    const spaceOK = config.spaceAccess !== false;
    mooBeckonFactor = config.fed && spaceOK
      ? averageHappinessEffect(config, (happiness) => Math.min(1, metabolismMul(config.tame, happiness) * (MOO_STANDARD_CAL / MOO_WELLFED_CAL)))
      : 0;
    const beckonProgress = MOO_BECKON_CYCLES > 0 ? (breedWindow * mooBeckonFactor) / MOO_BECKON_CYCLES : 0;
    eggsPerLife = Math.floor(beckonProgress);                                          // 一辈子召唤(=产崽)次数
    laidPerCycle = eggsPerLife > 0 && lifeCycles > 0 ? eggsPerLife / lifeCycles : 0;
  }
  // 种群分解：同一股换代流率 S(=死亡率) 依次过 蛋→幼崽→成年。
  // 卡片数量 N 表示完整生命周期中的总数，三个阶段按驻留时间分摊并合计为 N。
  const popAdultsPerCount = lifeCycles > 0 ? adultLife / lifeCycles : 0;
  const popBabiesPerCount = lifeCycles > 0 ? lifecycle.babyResidenceCycles / lifeCycles : 0;
  const popEggsPerCount = config.replenish === 'egg' && lifecycle.hasEggStage && lifeCycles > 0
    ? lifecycle.eggResidenceCycles / lifeCycles
    : 0;
  const incubatorsPerCount = config.replenish === 'egg' && config.incubator ? popEggsPerCount : 0;
  // 幼崽代谢 ×0.1（反编译 babyEffect：Metabolism 乘 0.1），蛋阶段代谢为 0。
  // 补「刚成年」(默认) = 幼崽在别处孵育、不占本栏；野生减代谢已含在 mu 里(base 25)。
  const babyFrac = popBabiesPerCount;
  const activeLifeFraction = popAdultsPerCount + popBabiesPerCount;
  const feedMu = mu * (popAdultsPerCount + 0.1 * popBabiesPerCount);
  // 下蛋权重表（变异）：本体蛋(=c.eggId) + 各变种蛋。非变异物种 = 单项 [{本体蛋,1}]。
  const eggChances = resolveCritterEggChances(critterId, config);
  const selfWeight = eggChances.find((e) => e.egg === c?.eggId)?.weight ?? 1; // 本体蛋占比
  // 只有「考虑变异 + 驯化 + 确有变种」才拆变种蛋：驯化盈余大、变种蛋是可收的副产。
  //  野生 break-even、混合稳态下每种净≈0，拆出来只会显示无意义的微亏 → 不拆，按单一净蛋(自持≈0)处理 + UI 标「混合」。
  //  飞鱼(Puft)繁殖由贵族邻近驱动、不走基础权重拆分 → 关掉通用变种拆分。
  const puft = isPuft(critterId);
  const splitMorphs = !puft && critterEggChancesEnabled(config) && config.tame && eggChances.length > 1;
  // 海牛变种拆分(用户选 2:做开关)：考虑变异 → 按 song chance 拆同种/魁梧。海牛繁殖与 tame 无关、变种作可收副产，沿用 considerMorphs。
  const mooSplit = mooRepro && !!config.considerMorphs;
  const mooSelfWeight = mooSplit ? (MOO_SONG_CHANCES[critterId].find((s) => s.species === critterId)?.weight ?? 1) : 1;
  // 飞鱼净蛋(供 fractional 判定/展示)：贵族=贵族蛋净(2%产−替换)；连边=自身蛋净(纯繁殖)；不连=不产自身蛋(=−替换,缺口靠贵族普通蛋补)。
  const puftPrinceNet = laidPerCycle * PUFT_PRINCE_SELF_WEIGHT - deathsPerCycle;
  const puftOwnNet = config.princeNearby ? laidPerCycle - deathsPerCycle : -deathsPerCycle;
  let netEggsPerCycle = mooRepro
    ? Math.max(0, laidPerCycle * mooSelfWeight - deathsPerCycle)                  // 海牛=同种活体过剩(≥0→自动整数·固定群);无蛋,不会缺口入
    : puft
    ? (isPuftPrince(critterId) ? puftPrinceNet : puftOwnNet)                      // 飞鱼:贵族=贵族蛋净;其余=自身蛋净(连边纯繁殖/不连缺口)
    : splitMorphs ? laidPerCycle * selfWeight - deathsPerCycle : laidPerCycle - deathsPerCycle; // 本体蛋净额(拆)/总净蛋(不拆)

  // ★ 挤奶(可挤物种 + milked)：算产物速率;海马(繁殖力型)还会**覆盖蛋经济**(繁殖力被卵浆抢走)。
  const milk = MILKABLE[critterId];
  let milkItem: string | undefined;
  let milkPerCycleKg = 0;
  let fertilityMilking: Readonly<CritterFertilityMilkingCalculation> | undefined;
  if (config.milked && milk) {
    if (milk.mode === 'calorie' && config.fed) {
      // 卡路里型(海牛/鱿):每次进食按 calories/(0.9×标准周期热量) 延长产奶效果；
      // 成人长期覆盖 = min(1, μ/0.9)。幼崽与蛋都不挤 → 再按成年占比摊销。
      const milkProductionFactor = averageHappinessEffect(
        config,
        (happiness) => Math.min(1, metabolismMul(config.tame, happiness) / 0.9),
      );
      milkItem = milk.element;
      milkPerCycleKg = (milk.perCycleKg ?? 0) * milkProductionFactor * popAdultsPerCount;
    } else if (milk.mode === 'fertility') {
      fertilityMilking = critterFertilityMilkingCalculation(critterId, config, lifecycle, reproduction);
      if (fertilityMilking?.active) {
        milkItem = milk.element;
        milkPerCycleKg = fertilityMilking.milkKgPerCycle;
        // 覆盖蛋经济:挤奶后一生下蛋 = eggsLaid(本体蛋),净额 = 下蛋 − 补充。
        eggsPerLife = Math.round(fertilityMilking.laidEggEquivalent * 100) / 100;
        laidPerCycle = fertilityMilking.laidEggsPerCycle;
        netEggsPerCycle = fertilityMilking.netEggsPerCycle;
      }
    }
  }

  // 统一产出：产物(喂食) + 奶/卵浆 + 蛋(净余出 / 缺口入) + 肉(死亡掉落)。蛋的去向由下游转化节点决定。
  // ① 喂食：吃料(输入) + 产物(输出)，按有效代谢 feedMu(= μ × 成年100% + 幼崽10% + 蛋0%)。
  //    多食物 → 每选中食物各一组①端口(foodPorts);聚合 inputs/outputs(产物去重)供 UI/对账,
  //    store-bridge 用 foodPorts+shared 拆成 per-食物配方,多选时按 UI 食物顺序生成溢出优先级(总台数=Σ)。
  const selectedFoodIds = critterFoodIds(config);
  // 仅旧画布缺省(未记录 foodIds)时取目录首条；显式 [] 表示没有食物。
  const iterFoods: (string | undefined)[] = config.foodIds === undefined ? [undefined] : selectedFoodIds;
  const foodPorts: { foodId: string; food: string; product?: string; inPort: CritterPort; outPort?: CritterPort; extraOutputs?: CritterPort[] }[] = [];
  if (config.fed) {
    const seenProduct = new Set<string>();
    const seenFood = new Set<string>();
    for (const fid of iterFoods) {
      const r = critterFoodRow(c, fid);
      if (!r || seenFood.has(r.food)) continue; // 同一食物去重(防重复选)
      seenFood.add(r.food);
      const foodId = sealFoodId(critterId, r.food);
      const inPort: CritterPort = { materialId: foodId, rate: r.eatKg * feedMu * KG_CYCLE_TO_GS };
      inputs.push(inPort);
      let outPort: CritterPort | undefined;
      if (r.product && r.produceKg > 0) {
        outPort = { materialId: r.product, rate: r.produceKg * feedMu * KG_CYCLE_TO_GS };
        if (!seenProduct.has(r.product)) { outputs.push(outPort); seenProduct.add(r.product); } // 同产物(多食物都→煤)聚合只一条;per-食物配方各自仍带
      }
      foodPorts.push({ foodId, food: foodId, product: outPort?.materialId, inPort, outPort });
    }
  }

  // 逸蜥的氯气是进食后的次级排放，不属于食谱的漂白石产物。游戏会在排放瞬间检查
  // 所在格压力；计算图用一个开关近似这个环境门控。开启时与实际代谢/幼崽占比同步缩放，
  // 满代谢为 2000kcal/周期 × 0.005kg/kcal = 10kg/周期；关闭时只停氯气，不影响漂白石。
  const chameleonChlorineEnabled = isChameleon(critterId) && config.chameleonChlorineEnabled !== false;
  const chameleonChlorineKgPerCycle = chameleonChlorineEnabled && config.fed
    ? CHAMELEON_CHLORINE_KG_PER_CYCLE * feedMu
    : 0;
  if (chameleonChlorineKgPerCycle > 1e-9) {
    outputs.push({ materialId: 'ChlorineGas', rate: chameleonChlorineKgPerCycle * KG_CYCLE_TO_GS });
  }

  // 大嘴鱼的净化器是独立于进食/代谢的 ElementConsumer+Converter：开关开启后每只固定
  // 0.2kg/s 污水 → 0.2kg/s 水。默认关闭，避免旧画布在未明确选择时凭空增加水路。
  const pacuCleanerPurificationEnabled = isPacuCleaner(critterId) && config.pacuCleanerPurificationEnabled === true;
  const pacuCleanerPurificationKgPerCycle = pacuCleanerPurificationEnabled
    ? PACU_CLEANER_PURIFICATION_KG_PER_CYCLE * activeLifeFraction
    : 0;
  if (pacuCleanerPurificationEnabled) {
    inputs.push({ materialId: 'DirtyWater', rate: pacuCleanerPurificationKgPerCycle * KG_CYCLE_TO_GS });
    outputs.push({ materialId: 'Water', rate: pacuCleanerPurificationKgPerCycle * KG_CYCLE_TO_GS });
  }

  // ①a 栓角海豹排泄掉落：每 10kg 食物当量触发一次排泄，20% 概率掉糖心树种子。
  // 满喂基准为 40kg 乙醇/周期 → 4 次排泄事件/周期 → 0.8 颗种子/周期/只；与糖心树直饮/蔗糖食物来源无关。
  if (config.fed && foodPorts.length && isSeal(critterId)) {
    outputs.push({ materialId: SEAL_TREE_SEED_ID, rate: SEAL_TREE_SEEDS_PER_CYCLE * feedMu * KG_CYCLE_TO_GS });
  }

  // ①b 灯喙鱼呼吸新鲜空气：3 kg/s × 6 秒，每周期一次。变化模式只由全局开关决定是否建立氧气流。
  if (config.happyMods?.freshAir && happyApplies('freshAir', critterId)) {
    inputs.push({ materialId: 'Oxygen', rate: PARROT_FISH_FRESH_AIR_OXYGEN_KG_PER_CYCLE * activeLifeFraction * KG_CYCLE_TO_GS });
  }

  // ①c 小动物直饮器：喝咸乳/鱿鱼墨汁(改善心情、缓解拥挤)，固定 5 kg/周期/只。变化模式下幸福度仍由各段实际值决定，此处只算消耗。
  if (config.feeder) {
    inputs.push({ materialId: FEEDER_MATERIAL[config.feeder], rate: MILK_FEEDER_KG_PER_CYCLE * activeLifeFraction * KG_CYCLE_TO_GS });
  }

  // ①d 挤奶产物输出(咸乳/生物柴油/墨汁/卵浆)。海马卵浆=繁殖力转化(蛋已在 ② 按覆盖后的净额出)。
  if (milkItem && milkPerCycleKg > 1e-9) {
    outputs.push({ materialId: milkItem, rate: milkPerCycleKg * KG_CYCLE_TO_GS });
  }

  // ② 蛋（可选变异）：
  //    · splitMorphs(考虑变异+驯化) → 按权重拆：本体蛋出净额(余/缺)、变种蛋纯副产(下蛋×变种权重，各按自身 eggMass)。
  //      下蛋随机抽一种蛋、概率=归一化权重；变异概率其实会被饲料/温度动态拉高(可近100%)，稳态用基础权重，专养变种=放该变体节点。
  //    · 否则(默认/野生) → 单一净蛋(下蛋−补充)记本体蛋上：余蛋流出、缺蛋流入。
  //    · 蛋自循环开关(eggSelfLoop)：默认 true=本体蛋只给**净额**(余蛋出/缺蛋入,避免自产自耗破坏开口判定)；
  //      false(不考虑自循环)=本体蛋**全产出(laid)+全补充(deaths)两条边**(模块化:蛋统一外送孵化/外部补回)。
  if (reproduction.specialCase === 'ordinary') {
    for (const flow of reproduction.eggFlows) {
      (flow.direction === 'output' ? outputs : inputs).push({
        materialId: flow.eggId,
        rate: flow.solverRateGsPerCritter,
      });
    }
  } else if (!puft && c?.eggId && c?.eggMassKg) {
    const gross = config.eggSelfLoop === false;
    const selfW = splitMorphs ? selfWeight : 1;
    const toGsSelf = (perCycle: number) => perCycle * c.eggMassKg * KG_CYCLE_TO_GS;
    // 本体蛋
    if (gross) {
      const laidSelf = laidPerCycle * selfW;
      if (laidSelf > 1e-9) outputs.push({ materialId: c.eggId, rate: toGsSelf(laidSelf) });         // 全产出
      if (deathsPerCycle > 1e-9) inputs.push({ materialId: c.eggId, rate: toGsSelf(deathsPerCycle) }); // 全补充
    } else {
      if (netEggsPerCycle > 1e-9) outputs.push({ materialId: c.eggId, rate: toGsSelf(netEggsPerCycle) });
      else if (netEggsPerCycle < -1e-9) inputs.push({ materialId: c.eggId, rate: toGsSelf(-netEggsPerCycle) });
    }
    // 变种蛋(splitMorphs)：纯副产，各按自身 eggMass，与自循环无关(本就全产出)
    if (splitMorphs) for (const ch of eggChances) if (ch.egg !== c.eggId) {
      const variantPerCycle = laidPerCycle * ch.weight;
      if (variantPerCycle > 1e-9) outputs.push({ materialId: ch.egg, rate: variantPerCycle * (eggMassKg(ch.egg) || c.eggMassKg) * KG_CYCLE_TO_GS });
    }
  }

  // ②p 飞鱼（Puft）贵族邻近繁殖（双稳态，反编译校准）：
  //    · 贵族(PuftAlpha)：98% 普通蛋(副产·全产出) + 2% 贵族蛋；自身按 1 只/寿命 补**贵族蛋**(=贵族蛋净 puftPrinceNet)。
  //    · 连贵族边(有贵族态)：纯繁殖自己 → 自身蛋净额(余出/缺入)。
  //    · 不连(空窗态)：狂下**贵族蛋**(全产出 laid) + 补**自身蛋**(替换种群，deaths) → 这就是「贵族繁殖间」。
  if (puft && c?.eggId && c?.eggMassKg) {
    const toGsEgg = (perCycle: number, eggId: string) => perCycle * (eggMassKg(eggId) || c.eggMassKg) * KG_CYCLE_TO_GS;
    if (isPuftPrince(critterId)) {
      const baseOut = laidPerCycle * (1 - PUFT_PRINCE_SELF_WEIGHT);                       // 98% 普通蛋副产
      if (baseOut > 1e-9) outputs.push({ materialId: 'PuftEgg', rate: toGsEgg(baseOut, 'PuftEgg') });
      if (puftPrinceNet > 1e-9) outputs.push({ materialId: c.eggId, rate: toGsEgg(puftPrinceNet, c.eggId) });
      else if (puftPrinceNet < -1e-9) inputs.push({ materialId: c.eggId, rate: toGsEgg(-puftPrinceNet, c.eggId) });
    } else if (config.princeNearby) {
      if (puftOwnNet > 1e-9) outputs.push({ materialId: c.eggId, rate: toGsEgg(puftOwnNet, c.eggId) });           // 余蛋出
      else if (puftOwnNet < -1e-9) inputs.push({ materialId: c.eggId, rate: toGsEgg(-puftOwnNet, c.eggId) });     // 缺蛋入
    } else {
      if (laidPerCycle > 1e-9) outputs.push({ materialId: PUFT_PRINCE_EGG, rate: toGsEgg(laidPerCycle, PUFT_PRINCE_EGG) }); // 空窗→全产贵族蛋
      if (deathsPerCycle > 1e-9) inputs.push({ materialId: c.eggId, rate: toGsEgg(deathsPerCycle, c.eggId) });             // 补自身蛋
    }
  }

  // ②' 海牛繁殖产出（无蛋，陨石召唤野生成体）：同种过剩 → 活体海牛；变种(魁梧海牛) → 活体魁梧海牛(考虑变异时)。
  //    过剩 = 召唤 − 维持(deaths)；用户路由活体X 下游(屠宰→肉 / 转移外送)。活体计件「只」，内部质量=掉肉kg(屠宰1:1守恒)。
  //    自然老死的那份(deaths)走 ③ 出肉；活体过剩是「在老死前移走的多余崽」，两者合计 = 召唤总数(守恒，不重复计)。
  if (mooRepro) {
    const chances = MOO_SONG_CHANCES[critterId];
    const liveToGs = (perCycle: number, dropKg: number) => perCycle * dropKg * KG_CYCLE_TO_GS; // 只/周期 → g/s(按肉当量)
    const selfLive = liveBySpecies(critterId);
    const selfSurplus = laidPerCycle * mooSelfWeight - deathsPerCycle;                  // 同种过剩(召唤同种 − 维持种群)
    if (selfLive && selfSurplus > 1e-9) outputs.push({ materialId: selfLive.liveId, rate: liveToGs(selfSurplus, selfLive.dropKg) });
    if (mooSplit) for (const ch of chances) if (ch.species !== critterId) {            // 变种纯过剩(全部产出)
      const v = liveBySpecies(ch.species);
      const vSurplus = laidPerCycle * ch.weight;
      if (v && vSurplus > 1e-9) outputs.push({ materialId: v.liveId, rate: liveToGs(vSurplus, v.dropKg) });
    }
  }

  // ③ 换代产物：死亡掉落 + 自补充蛋孵化后的蛋壳 + 蟹类幼体成熟壳。三者共用同一换代率；
  //    这里只计维持当前种群所保留的那枚本体蛋，余蛋下游转化产生的蛋壳不会在这里重复计算。
  //    死亡掉落（死亡率 × 掉落量；kg/周期 → g/s）。喂食=老死、不喂驯化=饿死，速率不同但每死一只一份肉。
  //    死亡产物开关(deathProduct='live')：活体食材物种 → 把死亡掉肉换成活体X(老死前活取,按活体计数质量输出)。
  //    同种蟹壳的死亡、成熟与周期脱壳先聚合为唯一端口，避免 store 按物质键覆盖。
  const crabMolt = CRAB_MOLT[critterId];
  const crabShellItem = crabMolt?.shellId;
  const crabDeathShellPerCycleKg = crabMolt
    ? turnover.drops.find((drop) => drop.outputMaterialId === crabMolt.shellId)?.outputKgPerCycle ?? 0
    : 0;
  const crabMaturationShellPerCycleKg = crabMolt
    ? deathsPerCycle * crabMolt.maturationKg
    : 0;
  const crabHappyFraction = config.fed && config.crabWoodMoltCell !== 'ethanol'
    ? happinessTimeFraction(config, (happiness) => happiness >= 1)
    : 0;
  const crabPeriodicMoltEnabled = !!crabMolt?.periodicKgPerCycle && crabHappyFraction > 0;
  const crabPeriodicShellPerCycleKg = crabPeriodicMoltEnabled
    ? (crabMolt?.periodicKgPerCycle ?? 0) * popAdultsPerCount * crabHappyFraction
    : 0;
  const crabTotalShellPerCycleKg = crabDeathShellPerCycleKg
    + crabMaturationShellPerCycleKg
    + crabPeriodicShellPerCycleKg;
  if (deathsPerCycle > 0) {
    for (const drop of turnover.drops) {
      if (crabMolt && drop.outputMaterialId === crabMolt.shellId) continue;
      outputs.push({ materialId: drop.outputMaterialId, rate: drop.outputKgPerCycle * KG_CYCLE_TO_GS });
    }
    if (turnover.replacementEggShell && turnover.replacementEggShell.outputKgPerCycle > 1e-9) {
      outputs.push({
        materialId: 'EggShell',
        rate: turnover.replacementEggShell.outputKgPerCycle * KG_CYCLE_TO_GS,
      });
    }
  }
  if (crabShellItem && crabTotalShellPerCycleKg > 1e-9) {
    outputs.push({
      materialId: crabShellItem,
      rate: crabTotalShellPerCycleKg * KG_CYCLE_TO_GS,
    });
  }

  // ④ 剪毛（可剪毛物种）：成体起从初始成长度长鳞，到 100% 剪一次掉 dropMass、归零再长。
  //    窗口内剪几次 = ⌊(成体占栏 − 首剪时间)/生长周期⌋+1（首剪 =(1−初始成长度)×生长周期，初始高=首剪便宜）。
  //    速率 = 次数 × dropMass ÷ 占栏（摊到每周期）。处死越早→次数越少但摊得越重(turnover 快)；正是「喂一口剪一次即杀」。
  //    ScaleGrowth 受野性(×0.25)和痛苦(×0)影响。wellfed 型还按成人代谢 μ 线性折算效果覆盖；
  //    GlassDeer/GoldBelly 只有指定食物分支获得生长效果。element 型只受饥饿与食物温度影响。
  const sh = critterShearSpec(critterId);
  const scaleGrowthMultiplier = averageHappinessEffect(
    config,
    (happiness) => happiness <= -10 ? 0 : config.tame ? 1 : 0.25,
  );
  const shearRequiredFoodSelectedNow = !!sh && shearRequiredFoodSelected(critterId, config);
  const shearGrowthMultiplier = !sh ? 0
    : sh.system === 'scale' ? scaleGrowthMultiplier
      : sh.system === 'wellfed'
        ? config.fed && shearRequiredFoodSelectedNow
          ? averageHappinessEffect(
              config,
              (happiness) => happiness <= -10 ? 0 : metabolismMul(config.tame, happiness) * (config.tame ? 1 : 0.25),
            )
          : 0
        : config.fed
          ? config.shearGrowth === 'stunted' ? (sh.stuntedGrowthMultiplier ?? 0.2) : 1
          : 0;
  const shearGrowthCycles = sh && shearGrowthMultiplier > 0
    ? sh.growthCycles / shearGrowthMultiplier
    : undefined;
  const shearOn = config.shear !== false;
  let shearsPerLife = 0;
  let shearPerCycle = 0;
  if (sh && shearGrowthCycles && shearOn && adultLife > 0 && shearGrowthCycles > 0) {
    if (critterId === 'SeaTurtle' && !lifecycle.culled) {
      // 矿甲龟鳞片由 WellFed 效果驱动：满喂后 10 周期长满 250kg 铁矿。
      // 幼体长成时的 50% 初始进度是开局/换代瞬态，稳定工厂速率按连续长鳞值建模。
      shearsPerLife = Math.floor(adultLife / shearGrowthCycles);
      shearPerCycle = (sh.dropMassKg / shearGrowthCycles) * popAdultsPerCount;
    } else {
      const firstAt = (1 - sh.initialPct) * shearGrowthCycles;
      shearsPerLife = adultLife >= firstAt ? Math.floor((adultLife - firstAt) / shearGrowthCycles) + 1 : 0;
      shearPerCycle = lifeCycles > 0 ? (shearsPerLife * sh.dropMassKg) / lifeCycles : 0;
    }
    if (shearPerCycle > 1e-9) {
      const shearPort = { materialId: sh.item, rate: shearPerCycle * KG_CYCLE_TO_GS };
      if (sh.requiredFood) {
        const matchingFoodPorts = foodPorts.filter((foodPort) => foodPort.foodId === sh.requiredFood);
        for (const foodPort of matchingFoodPorts) {
          (foodPort.extraOutputs ??= []).push(shearPort);
        }
        if (matchingFoodPorts.length > 0) outputs.push(shearPort);
      } else {
        outputs.push(shearPort);
      }
    }
  }

  // ⑤ 缓螺（成体）：粘蛋白(液,分泌) + 缓螺壳(蜕壳)。皆按成体占比摊到完整生命周期。
  //    粘蛋白 = (基础15 + 干地15) × 乘数(野生×0.25/不快乐×0.5)；不受食物/代谢门控。
  //    缓螺壳 = 快乐(幸福≥1) 且 喂食 → 10kg/周期，否则 0（蜕壳要 Happy+不饿）。
  const snailMolt = SNAIL_MOLT[critterId];
  let mucusItem: string | undefined;
  let mucusPerCycleKg = 0;
  let shellItem: string | undefined;
  let shellPerCycleKg = 0;
  if (snailMolt) {
    const adultFrac = popAdultsPerCount;
    mucusItem = 'Mucus';
    const averageMucusMultiplier = averageHappinessEffect(
      config,
      (happiness) => mucusMul(config.tame, happiness),
    );
    mucusPerCycleKg = (MUCUS_KG_PER_CYCLE + (config.habitat === 'dryland' ? MUCUS_DRY_LAND_BONUS : 0)) * averageMucusMultiplier * adultFrac;
    if (mucusPerCycleKg > 1e-9) outputs.push({ materialId: 'Mucus', rate: mucusPerCycleKg * KG_CYCLE_TO_GS });
    shellItem = snailMolt.shell;
    shellPerCycleKg = config.fed
      ? snailMolt.kgPerCycle * adultFrac * happinessTimeFraction(config, (happiness) => happiness >= 1)
      : 0; // 蜕壳只在快乐且喂食的区间推进
    if (shellPerCycleKg > 1e-9) outputs.push({ materialId: snailMolt.shell, rate: shellPerCycleKg * KG_CYCLE_TO_GS });
  }

  // 直饮器材料若**同时被本节点产出**(如彩斑鱿:挤奶产墨汁 + 直饮器喝墨汁)→ **内部净额、只留一条边**
  //  (用户偏好:内部消耗后只输出净额,不要双向重合边)。只净「直饮器材料」;食物=真外部需求,不动(肉食小动物吃肉+掉肉照旧双向)。
  if (config.feeder) {
    const fm = FEEDER_MATERIAL[config.feeder];
    const oi = outputs.findIndex((o) => o.materialId === fm);
    const ii = inputs.findIndex((i) => i.materialId === fm);
    if (oi >= 0 && ii >= 0) {
      const net = outputs[oi].rate - inputs[ii].rate; // 产出 − 直饮器消耗
      inputs.splice(ii, 1);
      if (net > 1e-9) outputs[oi].rate = net;
      else { outputs.splice(oi, 1); if (net < -1e-9) inputs.push({ materialId: fm, rate: -net }); }
    }
  }

  // 照料/叮咬统一作为按“次”计数的普通虚拟资源端口。它们进入 shared，
  // 因而多食物牧场无论由哪条食物配方承载，服务量都只按总动物数计算一次。
  if (config.provideTending === true) {
    const tendingMaterial = critterId === 'DivergentBeetle'
      ? SWEETLE_TENDING_ID
      : critterId === 'DivergentWorm'
        ? GRUBGRUB_TENDING_ID
        : undefined;
    if (tendingMaterial) {
      outputs.push({
        materialId: tendingMaterial,
        rate: DIVERGENT_TENDING_VISITS_PER_CYCLE * activeLifeFraction * KG_CYCLE_TO_GS,
      });
    }
  }
  if (critterId === MOSQUITO_ID && config.provideBites === true) {
    outputs.push({
      materialId: MOSQUITO_BITE_ID,
      rate: MOSQUITO_BITE_VISITS_PROVIDED_PER_CYCLE * activeLifeFraction * KG_CYCLE_TO_GS,
    });
  } else if (critterId !== MOSQUITO_ID && config.receiveBites === true) {
    inputs.push({
      materialId: MOSQUITO_BITE_ID,
      rate: MOSQUITO_BITE_VISITS_REQUIRED_PER_CYCLE * activeLifeFraction * KG_CYCLE_TO_GS,
    });
  }

  // 共享端口 = 全部端口去掉①食物端口(按对象引用剔除)。store-bridge 每条 per-食物配方 = shared + 该食物①端口 → Σscale=总台数、蛋/肉等共享端口正确按总台数计。
  const foodInSet = new Set<CritterPort>(foodPorts.map((f) => f.inPort));
  const foodOutSet = new Set<CritterPort>(foodPorts.flatMap((f) => [
    ...(f.outPort ? [f.outPort] : []),
    ...(f.extraOutputs ?? []),
  ]));
  const sharedInputs = inputs.filter((p) => !foodInSet.has(p));
  const sharedOutputs = outputs.filter((p) => !foodOutSet.has(p));

  return {
    inputs,
    outputs,
    meta: {
      metabolismMul: mu,
      feedMul: feedMu,
      babyFrac,
      breedMul: R,
      breedIntervalCycles: interval,
      eggsPerLife,
      adultCycles: A,
      occupancyCycles: naturalLife,
      lifeCycles,
      naturalLifeCycles: naturalLife,
      adultLifeCycles: lifecycle.adultLifeCycles,
      naturalAdultLifeCycles: lifecycle.naturalAdultLifeCycles,
      babyResidenceCycles: lifecycle.babyResidenceCycles,
      hasCalorieSystem: lifecycle.hasCalorieSystem,
      hasBabyStage: lifecycle.hasBabyStage,
      hasEggStage: lifecycle.hasEggStage,
      baseIncubationCycles: lifecycle.baseIncubationCycles,
      incubationMultiplier: lifecycle.incubationMultiplier,
      eggResidenceCycles: lifecycle.eggResidenceCycles,
      incubatorsPerCount,
      birthCaloriesKcal: lifecycle.birthCaloriesKcal,
      babyCaloriesBurnedKcal: lifecycle.babyCaloriesBurnedKcal,
      adultEntryCaloriesKcal: lifecycle.adultEntryCaloriesKcal,
      adultEntryCalorieFraction: lifecycle.adultEntryCalorieFraction,
      adultDepleteCycles: lifecycle.adultDepleteCycles,
      starveTimerCycles: lifecycle.starveTimerCycles,
      culled: lifecycle.culled,
      breedWindowCycles: breedWindow,
      breedWin1Cycles: breedWin1,
      breedWin2Cycles: breedWin2,
      breedMul2: R2,
      laidPerCycle,
      netEggsPerCycle,
      deathsPerCycle,
      popAdultsPerCount,
      popBabiesPerCount,
      popEggsPerCount,
      shearItem: sh?.item,
      shearsPerLife,
      shearPerCycle,
      shearAtmosphere: sh?.atmosphere,
      shearGrowthCycles,
      shearGrowthMultiplier,
      shearRequiredFood: sh?.requiredFood,
      shearRequiredFoodSelected: shearRequiredFoodSelectedNow,
      shearTemperatureRangeC: sh?.temperatureRangeC,
      milkItem,
      milkPerCycleKg,
      milkMode: milk?.mode,
      fertilityMilking,
      mucusItem,
      mucusPerCycleKg,
      shellItem,
      shellPerCycleKg,
      crabShellItem,
      crabDeathShellPerCycleKg,
      crabMaturationShellPerCycleKg,
      crabPeriodicMoltEnabled,
      crabPeriodicShellPerCycleKg,
      crabTotalShellPerCycleKg,
      foodPorts,
      sharedInputs,
      sharedOutputs,
      multiFood: foodPorts.length > 1,
      eggId: c?.eggId ?? undefined,
      eggChances: eggChances.length ? eggChances : undefined,
      morphSplit: splitMorphs,
      mooRepro,
      mooBeckonFactor,
      puftRepro: puft,
      puftPrince: isPuftPrince(critterId),
      chameleonChlorineEnabled: isChameleon(critterId) ? chameleonChlorineEnabled : undefined,
      chameleonChlorineKgPerCycle: isChameleon(critterId) ? chameleonChlorineKgPerCycle : undefined,
      pacuCleanerPurificationEnabled: isPacuCleaner(critterId) ? pacuCleanerPurificationEnabled : undefined,
      pacuCleanerPurificationKgPerCycle: isPacuCleaner(critterId) ? pacuCleanerPurificationKgPerCycle : undefined,
    },
  };
}

/**
 * Provider-facing immutable snapshot of one complete critter evaluation.
 * The graph solver continues to consume `critterPorts`; explanation code reads
 * this wrapper around the very same result plus the lifecycle/reproduction
 * records used to derive it. No display layer is allowed to synthesize rates.
 */
export interface CritterCalculationRecord {
  critterId: string;
  config: Readonly<CritterConfig>;
  ports: Readonly<CritterPorts>;
  turnover: Readonly<CritterTurnoverCalculation>;
  reproduction: Readonly<ReturnType<typeof critterReproductionCalculation>>;
}

export function critterPorts(critterId: string, config: CritterConfig): CritterPorts {
  return baseCritterPorts(critterId, config);
}

export function critterCalculationRecord(critterId: string, config: CritterConfig): CritterCalculationRecord {
  config = normalizeCritterFeeding(config);
  const ports = critterPorts(critterId, config);
  const frozenInputs = Object.freeze(ports.inputs.map((port) => Object.freeze(port)));
  const frozenOutputs = Object.freeze(ports.outputs.map((port) => Object.freeze(port)));
  const frozenFoodPorts = Object.freeze(ports.meta.foodPorts.map((entry) => Object.freeze({
    ...entry,
    ...(entry.extraOutputs ? { extraOutputs: Object.freeze([...entry.extraOutputs]) } : {}),
  })));
  const frozenMeta = Object.freeze({
    ...ports.meta,
    foodPorts: frozenFoodPorts,
    sharedInputs: Object.freeze([...ports.meta.sharedInputs]),
    sharedOutputs: Object.freeze([...ports.meta.sharedOutputs]),
    ...(ports.meta.eggChances ? { eggChances: Object.freeze(ports.meta.eggChances.map((chance) => Object.freeze({ ...chance }))) } : {}),
  });
  const frozenPorts = Object.freeze({ inputs: frozenInputs, outputs: frozenOutputs, meta: frozenMeta }) as unknown as CritterPorts;
  const turnover = critterTurnoverCalculation(critterId, config);
  const frozenTurnover = Object.freeze({
    ...turnover,
    lifecycle: Object.freeze({ ...turnover.lifecycle }),
    drops: Object.freeze(turnover.drops.map((drop) => Object.freeze({ ...drop }))),
    ...(turnover.replacementEggShell
      ? { replacementEggShell: Object.freeze({ ...turnover.replacementEggShell }) }
      : {}),
  }) as unknown as CritterTurnoverCalculation;
  const frozenConfig = Object.freeze({
    ...config,
    ...(config.foodIds ? { foodIds: Object.freeze([...config.foodIds]) as unknown as string[] } : {}),
    ...(config.happyMods ? { happyMods: Object.freeze({ ...config.happyMods }) } : {}),
  });
  return Object.freeze({
    critterId,
    config: frozenConfig,
    ports: frozenPorts,
    turnover: frozenTurnover,
    reproduction: critterReproductionCalculation(critterId, frozenConfig as CritterConfig, turnover.lifecycle),
  });
}

export interface PlugSlugPowerProfile {
  /** 当前卡片每 1 只计数的周期平均功率；已乘成年体占比。 */
  averageW: number;
  /** 成年体自身的周期平均功率，未乘混合种群中的成年体占比。 */
  averagePerAdultW: number;
  /** 刚进入本养殖区时的夜间瞬时功率，用于解释峰值。 */
  nightPeakW: number;
  adultFraction: number;
  lifeCycles: number;
  calorieDepleteCycles?: number;
  mode: 'fed' | 'lifecycle';
}

const plugSlugTierAverageW = (tame: boolean): readonly [number, number, number, number] => (
  // 反编译夜间档位：驯化 1600/1200/800/40W，野生 400/300/200/40W；这里乘夜晚占比 75/600。
  tame ? [200, 150, 100, 5] : [50, 37.5, 25, 5]
);
const intervalLength = (end: number, start: number, limit: number): number => Math.max(0, Math.min(limit, end) - start);

/**
 * 电弧蛞蝓发电（仅原种成年体）：
 * - 喂食：卡路里保持在最高档，直接用夜间功率 ×75/600。
 * - 不喂食：幼体先从出生时 90% 胃容量按 10% 代谢消耗，成年继承余额并跨 50%/30%/0% 档位，之后以 40W 夜间功率活到死亡/处死；
 *   对整个占栏生命周期积分，得到稳定换代种群的周期平均功率。
 * - 幸福度不直接改功率，只通过 μ 改变卡路里消耗速度。
 */
export function plugSlugPowerProfile(config: CritterConfig): PlugSlugPowerProfile {
  const meta = critterPorts(PLUG_SLUG_ID, config).meta;
  const critter = critters.find((c) => c.id === PLUG_SLUG_ID);
  const adultFraction = Math.max(0, Math.min(1, meta.popAdultsPerCount));
  const nightPeakW = config.tame ? 1600 : 400;
  const tiers = plugSlugTierAverageW(config.tame);

  if (config.fed) {
    return {
      averageW: tiers[0] * adultFraction,
      averagePerAdultW: tiers[0],
      nightPeakW,
      adultFraction,
      lifeCycles: meta.lifeCycles,
      mode: 'fed',
    };
  }

  const lifeCycles = Math.max(0, meta.lifeCycles);
  const adultLifeCycles = Math.max(0, meta.adultLifeCycles);
  const mu = Math.max(0, meta.metabolismMul);
  const maxCaloriesKcal = Math.max(0, critter?.maxCaloriesKcal ?? 0);
  const caloriesPerCycle = Math.max(0, critter?.caloriesPerCycle ?? 0);
  if (lifeCycles <= 0 || adultLifeCycles <= 0 || mu <= 0 || caloriesPerCycle <= 0 || maxCaloriesKcal <= 0 || adultFraction <= 0) {
    return { averageW: 0, averagePerAdultW: 0, nightPeakW, adultFraction, lifeCycles, mode: 'lifecycle' };
  }

  // 成年入场卡路里已经扣除了区外/区内幼体5周期×10%代谢；再按实际余额跨 50%/30%/0% 档积分。
  const burnPerCycle = caloriesPerCycle * mu;
  const fullUntil = Math.max(0, (meta.adultEntryCaloriesKcal - maxCaloriesKcal * 0.5) / burnPerCycle);
  const midUntil = Math.max(0, (meta.adultEntryCaloriesKcal - maxCaloriesKcal * 0.3) / burnPerCycle);
  const calorieDepleteCycles = meta.adultDepleteCycles;
  const weightedPowerCycles =
    tiers[0] * Math.min(adultLifeCycles, fullUntil)
    + tiers[1] * intervalLength(midUntil, fullUntil, adultLifeCycles)
    + tiers[2] * intervalLength(calorieDepleteCycles, midUntil, adultLifeCycles)
    + tiers[3] * Math.max(0, adultLifeCycles - calorieDepleteCycles);
  const averagePerAdultW = weightedPowerCycles / adultLifeCycles;

  return {
    averageW: weightedPowerCycles / lifeCycles,
    averagePerAdultW,
    nightPeakW,
    adultFraction,
    lifeCycles,
    calorieDepleteCycles,
    mode: 'lifecycle',
  };
}

/** 种群分解（展示用）：卡片 ×N → 蛋 / 幼崽 / 成年 / 活体(幼+成) / 总数。
 *  卡片 N 始终是完整生命周期总数：补蛋时蛋+幼崽+成年=N；补幼崽时幼崽+成年=N；补刚成年时成年=N。
 *  蛋不触发当前活体拥挤，但在同房间可能触发「局促」并停繁殖；模型默认蛋位于独立孵化区。 */
export function critterPopulation(critterId: string, config: CritterConfig, count: number): {
  adults: number;
  babies: number;
  eggs: number;
  live: number;
  total: number;
  mixed: boolean;
  effectiveIncubationCycles: number;
  incubators: number;
  incubatorBuildings: number;
} {
  const m = critterPorts(critterId, config).meta;
  const adults = count * m.popAdultsPerCount;
  const babies = count * m.popBabiesPerCount;
  const eggs = count * m.popEggsPerCount;
  const mixed = m.popBabiesPerCount > 1e-9 || m.popEggsPerCount > 1e-9;
  const incubators = count * m.incubatorsPerCount;
  return {
    adults,
    babies,
    eggs,
    live: adults + babies,
    total: adults + babies + eggs,
    mixed,
    effectiveIncubationCycles: m.eggResidenceCycles,
    incubators,
    incubatorBuildings: incubators > 1e-9 ? Math.ceil(incubators - 1e-9) : 0,
  };
}

/** 该小动物所有可吃食物（食谱行），供面板下拉选食物。 */
export function critterFoods(critterId: string): { id: string; name: string }[] {
  const c = critters.find((x) => x.id === critterId);
  if (!c) return [];
  return critterFoodTable(c).map((r) => {
    const id = sealFoodId(critterId, r.food);
    return { id, name: nameOf(id) };
  });
}

// ── 计算过程解释（透明化）──────────────────────────────────────────────
// 一行 = 一步推导：label(这步算什么) + formula(把当前数字代入的算式)。
// **复用 critterPorts/metabolismParts/breedMul 的同一套量** → 解释永远跟实际计算一致，不会脱节。
export interface ExplainStep { label: string; formula: string }
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** 生成某小动物在给定配置 + N 只下的逐步推导（仅公式，无来源标注）。 */
export function explainCritter(critterId: string, config: CritterConfig, count: number): ExplainStep[] {
  const c = critters.find((x) => x.id === critterId);
  if (!c) return [];
  const N = count || 0;
  const ports = critterPorts(critterId, config);
  const m = ports.meta;
  const steps: ExplainStep[] = [];

  // 代谢倍率 μ
  const displayHappiness = averageHappiness(config);
  const mp = metabolismParts(config.tame, displayHappiness);
  const mu = m.metabolismMul;
  steps.push({
    label: `代谢倍率 μ（${config.tame ? '驯化' : '野生'}${config.happinessMode === 'cycle' ? '·幸福度变化' : displayHappiness <= -1 ? happinessBracket(displayHappiness) : ''}）`,
    formula: config.happinessMode === 'cycle'
      ? `${normalizedHappinessSegments(config).map((segment) => `${r2(segment.weight * 100)}%×μ(${segment.happiness})`).join(' + ')} = ×${r2(mu)}`
      : mp.penalty ? `(${mp.base} − ${-mp.penalty}) ÷ 100 = ×${r2(mu)}` : `${mp.base} ÷ 100 = ×${r2(mu)}`,
  });

  // 吃料 / 产物（喂食才有）：成年100%、幼崽10%、蛋0%。
  const fmu = m.feedMul;
  const liveFraction = m.popAdultsPerCount + m.popBabiesPerCount;
  const stageNote = m.popAdultsPerCount < 1 - 1e-9
    ? `（阶段加权：μ ${r2(mu)} ×(成年 ${r2(m.popAdultsPerCount)} + 10%×幼崽 ${r2(m.popBabiesPerCount)} + 0%×蛋 ${r2(m.popEggsPerCount)})=${r2(fmu)}）`
    : '';
  if (config.fed && m.foodPorts.length) {
    if (m.multiFood) // 多食物：总进食量按卡片顺序溢出,逐项数值=「若全吃此项」上界。
      steps.push({ label: `多食物（${m.foodPorts.length} 种·顺序溢出）`, formula: `总台数 ${N} 只不变，按卡片顺序先吃满，剩余规模再给下一种；下列为各食物「若全吃此项」的上界` });
    for (const fp of m.foodPorts) {
      const r = critterFoodRow(c, fp.foodId);
      if (!r) continue;
      const note = m.multiFood ? '（若全吃此项）' : stageNote;
      steps.push({ label: `吃 ${nameOf(r.food)}`, formula: `${r2(r.eatKg)} 基准 × ${r2(fmu)} × ${N} 只 = ${r1(r.eatKg * fmu * N)} 千克/周期${note}` });
      if (r.product && r.produceKg > 0)
        steps.push({ label: `产 ${nameOf(r.product)}`, formula: `${r2(r.produceKg)} 基准 × ${r2(fmu)} × ${N} 只 = ${r1(r.produceKg * fmu * N)} 千克/周期${m.multiFood ? '（若全吃此项）' : ''}` });
    }
  } else if (!config.fed) {
    steps.push({ label: '未喂食', formula: '无吃料 / 无产物（靠存量存活）' });
  }
  if (config.feeder) {
    steps.push({ label: `直饮器 ${config.feeder === 'milk' ? '咸乳' : '鱿鱼墨汁'}`, formula: `5 × 活体占比 ${r2(liveFraction)} × ${N} = ${r1(MILK_FEEDER_KG_PER_CYCLE * liveFraction * N)} 千克/周期（蛋阶段不使用直饮器）` });
  }
  if (config.happyMods?.freshAir && happyApplies('freshAir', critterId)) {
    steps.push({ label: '呼吸新鲜空气', formula: `3 千克/秒 × 6 秒 × 活体占比 ${r2(liveFraction)} × ${N} = ${r1(PARROT_FISH_FRESH_AIR_OXYGEN_KG_PER_CYCLE * liveFraction * N)} 千克氧气/周期` });
  }
  if (isChameleon(critterId)) {
    const enabled = config.chameleonChlorineEnabled !== false;
    steps.push({
      label: '次级排放：氯气',
      formula: !enabled
        ? '排氯气关闭（所在格过压）→ 0 千克/周期；漂白石不受影响'
        : !config.fed
          ? '未喂食 → 没有本次进食对应的氯气排放'
          : `10 基准 × 有效代谢 ${r2(m.feedMul)} × ${N} 只 = ${r1((m.chameleonChlorineKgPerCycle ?? 0) * N)} 千克/周期`,
    });
  }
  if (isPacuCleaner(critterId)) {
    const enabled = config.pacuCleanerPurificationEnabled === true;
    steps.push({
      label: '污水净化（独立于进食）',
      formula: enabled
        ? `0.2 千克/秒 × 活体占比 ${r2(liveFraction)} × ${N} = ${r1(PACU_CLEANER_PURIFICATION_GS / 1000 * liveFraction * N)} 千克/秒（蛋阶段停，污水等量转为水）`
        : '净化关闭 → 不消耗污水、不产水',
    });
  }

  if (!config.fed && m.hasCalorieSystem) {
    const inherited = m.hasBabyStage
      ? `出生 ${r2(m.birthCaloriesKcal)} − 幼体 ${m.babyResidenceCycles || c.babyGrowthCycles || 0} 周期×10%代谢消耗 ${r2(m.babyCaloriesBurnedKcal)}`
      : `无幼体阶段，初始 ${r2(m.birthCaloriesKcal)}`;
    steps.push({
      label: '成年时卡路里（成长按比例继承）',
      formula: `${inherited} = ${r2(m.adultEntryCaloriesKcal)} 千卡（胃容量 ${r2(m.adultEntryCalorieFraction * 100)}%）`,
    });
    if (config.tame) steps.push({
      label: '成年后不喂存活',
      formula: `有卡路里 ${r2(m.adultDepleteCycles)} + 饿死计时 ${r2(m.starveTimerCycles)}，并受成年寿命 ${r2(m.adultCycles)} 封顶 → ${r2(m.naturalAdultLifeCycles)} 周期`,
    });
  }

  // 存活/死亡：喂食=老死；不喂驯化=卡路里耗尽后饿死；不喂野生=成年寿命；处死只截成年年龄。
  steps.push({
    label: '死亡率（=补充所需）',
    formula: m.culled
      ? `处死年龄 ${r2(config.cullAtCycles ?? 0)} 成年周期（< 自然成年 ${r2(m.naturalAdultLifeCycles)}）：1 ÷ 完整换代 ${r2(m.lifeCycles)} = ${r2(m.deathsPerCycle)} 只/周期·只`
      : config.fed
        ? `1 ÷ 完整换代 ${m.occupancyCycles} 周期 = ${r2(m.deathsPerCycle)} 只/周期·只`
        : config.tame
          ? `不喂饿死：1 ÷ 存活 ${r2(m.lifeCycles)} 周期 = ${r2(m.deathsPerCycle)} 只/周期·只`
          : `不喂(野生不饿死)：1 ÷ 寿命 ${m.lifeCycles} 周期 = ${r2(m.deathsPerCycle)} 只/周期·只`,
  });

  if (config.replenish === 'egg' && m.hasEggStage) {
    const eggCount = m.popEggsPerCount * N;
    steps.push({
      label: config.incubator ? '蛋阶段（孵化器摇篮曲）' : '蛋阶段（自然孵化）',
      formula: config.incubator
        ? `基础 ${r2(m.baseIncubationCycles)} ÷ 摇篮曲 ×${m.incubationMultiplier} = ${r2(m.eggResidenceCycles)} 周期（孵化器耗电/发热忽略）`
        : `基础孵化 ${r2(m.baseIncubationCycles)} 周期`,
    });
    steps.push({
      label: '孵化中的蛋库存',
      formula: `换代 ${r2(m.deathsPerCycle)} × ${N} 只 × 孵化 ${r2(m.eggResidenceCycles)} 周期 = ${r2(eggCount)} 颗`,
    });
    if (config.incubator) steps.push({
      label: '孵化器数量',
      formula: `平均占用 ${r2(eggCount)} 台 → 至少建 ${eggCount > 1e-9 ? Math.ceil(eggCount - 1e-9) : 0} 台（每台 1 颗；耗电忽略）`,
    });
  }

  // 繁殖。海牛族 = 陨石召唤(无蛋,Accu-moo-lation 累积、幸福只经 μ 间接影响)；其余 = 下蛋(喂食/野生单段×R；驯化不喂分段积累 Fertility)。
  if (m.mooRepro) {
    const f = m.mooBeckonFactor;
    const chances = MOO_SONG_CHANCES[critterId];
    steps.push({
      label: '陨石繁殖（吃饱 + 太空视野，无蛋/无孵化/无幼崽）',
      formula: !config.fed ? '未喂食 → 不累积 Accu-moo-lation → 不繁殖'
        : config.spaceAccess === false ? '无太空视野（Moo-ted）→ 满 100% 也无法召唤陨石 → 不繁殖'
          : `Accu-moo-lation 在线率 min(1, μ ${r2(mu)} × 10/9) = ${r2(f)} → 每 ${f > 0 ? r2(MOO_BECKON_CYCLES / f) : '∞'} 周期召唤 1 只`,
    });
    steps.push({ label: '一辈子召唤（=占栏内产崽次数）', formula: `⌊成体 ${r2(m.breedWindowCycles)} × ${r2(f)} ÷ ${MOO_BECKON_CYCLES}⌋ = ${m.eggsPerLife} 只` });
    const split = !!config.considerMorphs;
    const pSelf = split ? (chances.find((s) => s.species === critterId)?.weight ?? 1) : 1;
    const selfSurplus = Math.max(0, (m.laidPerCycle * pSelf - m.deathsPerCycle) * N);
    const selfLive = liveBySpecies(critterId);
    if (selfLive) steps.push({
      label: `活体${selfLive.name}（过剩 → 屠宰/外送）`,
      formula: `(召唤 ${r2(m.laidPerCycle)}${split ? ` × 本体率 ${r2(pSelf * 100)}%` : ''} − 维持 ${r2(m.deathsPerCycle)}) × ${N} 只 = ${r2(selfSurplus)} 只/周期`,
    });
    if (split) for (const ch of chances) if (ch.species !== critterId) {
      const v = liveBySpecies(ch.species);
      const per = m.laidPerCycle * ch.weight * N;
      if (v && per > 1e-9) steps.push({ label: `活体${v.name}（变种 ${r2(ch.weight * 100)}%）`, formula: `召唤 ${r2(m.laidPerCycle)} × ${r2(ch.weight * 100)}% × ${N} 只 = ${r2(per)} 只/周期` });
    }
  } else if (m.puftRepro) {
    // 飞鱼：下蛋率走 Fertility，下哪种蛋由「贵族邻近」双稳态决定。
    const R = m.breedMul;
    if (R > 0) steps.push({ label: '下蛋率（Fertility）', formula: `⌊成年期 ${r2(m.breedWindowCycles)} ÷ (${c.fertileCycles}÷${r2(R)})⌋ = ${m.eggsPerLife} 个/生 → ${r2(m.laidPerCycle)} 个/周期·只` });
    const pn = (perCycle: number) => r2(perCycle * N);
    if (m.puftPrince) {
      steps.push({ label: `普通蛋 ${nameOf('PuftEgg')}（副产 98%）`, formula: `${r2(m.laidPerCycle)} × 98% × ${N} 只 = ${pn(m.laidPerCycle * (1 - PUFT_PRINCE_SELF_WEIGHT))} 个/周期（贵族不能自繁殖、只下普通蛋）` });
      steps.push({ label: `贵族蛋 ${nameOf(m.eggId!)}（缺口·靠空窗期别的飞鱼补）`, formula: `(补充 ${r2(m.deathsPerCycle)} − 自产 2%×${r2(m.laidPerCycle)}) × ${N} 只 = ${pn(m.deathsPerCycle - PUFT_PRINCE_SELF_WEIGHT * m.laidPerCycle)} 个/周期` });
    } else if (config.princeNearby) {
      const net = (m.laidPerCycle - m.deathsPerCycle) * N;
      steps.push({ label: `邻近贵族 → 纯繁殖自身`, formula: `本体蛋净 =（下蛋 ${r2(m.laidPerCycle)} − 补充 ${r2(m.deathsPerCycle)}）× ${N} = ${r2(net)} 个/周期${net >= 0 ? '（余出）' : '（缺口）'}` });
    } else {
      steps.push({ label: `无贵族（空窗）→ 狂下贵族蛋`, formula: `贵族蛋 = 下蛋 ${r2(m.laidPerCycle)} × ${N} = ${pn(m.laidPerCycle)} 个/周期（全产出）；补自身蛋 ${r2(m.deathsPerCycle)} × ${N} = ${pn(m.deathsPerCycle)} 个/周期` });
    }
  } else {
    const R = m.breedMul;
    const segmented = !config.fed && config.tame && (c.fertileCycles ?? 0) > 0; // 驯化不喂 = 分段
    steps.push({
      label: segmented ? '繁殖倍率 R（有粮期）' : '繁殖倍率 R',
      formula: config.happinessMode === 'cycle'
        ? `${normalizedHappinessSegments(config).map((segment) => `${r2(segment.weight * 100)}%×R(${segment.happiness})`).join(' + ')} = ×${r2(R)}`
        : config.tame && config.happiness > 0 ? `1 + 2.25 × ${config.happiness} = ×${r2(R)}`
        : R === 0 ? '幸福 ≤ −10（痛苦）→ 停止繁殖' : '野生 / 幸福 ≤ 0 → 基础 ×1',
    });
    if (segmented) {
      const h2 = config.happiness - 10;
      steps.push({
        label: '繁殖倍率 R2（饿肚期，OUT_OF_CALORIES 幸福−10）',
        formula: config.happinessMode === 'cycle'
          ? `${normalizedHappinessSegments(config).map((segment) => `${r2(segment.weight * 100)}%×R(${segment.happiness}−10)`).join(' + ')} = ×${r2(m.breedMul2)}`
          : m.breedMul2 === 0 ? `幸福 ${config.happiness}−10=${h2} ≤ −10（痛苦）→ 停止繁殖`
          : h2 > 0 ? `幸福 ${config.happiness}−10=${h2}：1 + 2.25 × ${h2} = ×${r2(m.breedMul2)}`
          : `幸福 ${config.happiness}−10=${h2}（郁闷，繁殖不停）→ 基础 ×1`,
      });
      steps.push({
        label: '一辈子下蛋（分段积累 Fertility）',
        formula: `⌊(有粮 ${r2(m.breedWin1Cycles)}×${r2(R)} + 饿肚 ${r2(m.breedWin2Cycles)}×${r2(m.breedMul2)}) ÷ ${c.fertileCycles} 基础⌋ = ${m.eggsPerLife} 个`,
      });
    } else if (R > 0) {
      steps.push({ label: '繁殖间隔', formula: `${c.fertileCycles} 基础 ÷ ${r2(R)} = ${r2(m.breedIntervalCycles)} 周期` });
      steps.push({ label: '一辈子下蛋', formula: `⌊成年期 ${r2(m.breedWindowCycles)} ÷ 间隔 ${r2(m.breedIntervalCycles)}⌋ = ${m.eggsPerLife} 个` });
    }
  }

  // 蛋：本体蛋(净额 / 自循环关→全产+全补两行) + 变种蛋副产(下蛋×变种率)。飞鱼已在上面专段处理。
  if (!m.puftRepro && c.eggMassKg && m.eggId) {
    const gross = config.eggSelfLoop === false;
    const split = !!m.morphSplit && (m.eggChances?.length ?? 0) > 0;
    const pct = (w: number) => `${r2(w * 100)}%`;
    const selfId = m.eggId;
    const pSelf = split ? (m.eggChances!.find((e) => e.egg === selfId)?.weight ?? 1) : 1;
    if (gross) {
      const laidSelf = m.laidPerCycle * pSelf * N, repl = m.deathsPerCycle * N;
      if (laidSelf > 1e-9) steps.push({ label: `本体蛋 ${nameOf(selfId)}（产出·不自循环）`, formula: `下蛋 ${r2(m.laidPerCycle)}${split ? ` × 本体率 ${pct(pSelf)}` : ''} × ${N} 只 = ${r2(laidSelf)} 个/周期（全部产出）` });
      if (repl > 1e-9) steps.push({ label: `本体蛋 ${nameOf(selfId)}（补充·不自循环）`, formula: `补充 ${r2(m.deathsPerCycle)} × ${N} 只 = ${r2(repl)} 个/周期（外部供蛋补种群）` });
    } else {
      const net = m.netEggsPerCycle * N;
      const mixed = !config.tame && (m.eggChances?.length ?? 0) > 1;
      steps.push({
        label: net >= 0 ? `本体蛋 ${nameOf(selfId)}（余）` : `本体蛋 ${nameOf(selfId)}（缺）`,
        formula: `(下蛋 ${r2(m.laidPerCycle)}${split ? ` × 本体率 ${pct(pSelf)}` : ''} − 补充 ${r2(m.deathsPerCycle)}) × ${N} 只 = ${r2(net)} 个/周期${mixed ? '（野生混合·自持）' : net < 0 ? '（缺口，需别处供蛋）' : ''}`,
      });
    }
    if (split) for (const v of m.eggChances!.filter((e) => e.egg !== selfId)) {
      const per = m.laidPerCycle * v.weight * N;
      if (per > 1e-9) steps.push({ label: `变种蛋 ${nameOf(v.egg)}（${pct(v.weight)}）`, formula: `下蛋 ${r2(m.laidPerCycle)} × ${pct(v.weight)} × ${N} 只 = ${r2(per)} 个/周期` });
    }
  }

  // 肉/活体：死亡掉落(喂食=老死 / 不喂=饿死)；死亡产物=活体 则这份掉落换成活体X(活取)
  if (c.drops?.length) {
    const live = config.deathProduct === 'live' && isLiveHarvestable(critterId) ? liveBySpecies(critterId) : undefined;
    const deathWord = config.fed ? '老死' : config.tame ? '饿死' : '老死';
    for (const d of c.drops) {
      const toLive = !!live && d.id === live.dropId;
      steps.push(toLive
        ? { label: `活体 ${nameOf(live!.liveId)}（${deathWord}前活取）`, formula: `${r2(m.deathsPerCycle)} 周转 × ${N} 只 = ${r2(m.deathsPerCycle * N)} 只/周期（每只/条按 ${r2(live!.massKg)}kg 计数；屠宰得 ${d.amount}kg）` }
        : { label: `死亡掉落 ${nameOf(d.id)}（${deathWord}）`, formula: `${r2(m.deathsPerCycle)} 死亡率 × ${N} 只 × ${d.amount} = ${r2(m.deathsPerCycle * N * d.amount)} 千克/周期` });
    }
  }

  const crabMolt = CRAB_MOLT[critterId];
  if (crabMolt) {
    steps.push({
      label: `成熟脱壳 ${nameOf(crabMolt.shellId)}`,
      formula: `${r2(m.deathsPerCycle)} 换代率 × ${N} 只 × ${crabMolt.maturationKg}kg/幼体成熟 = ${r2((m.crabMaturationShellPerCycleKg ?? 0) * N)} 千克/周期`,
    });
    if (crabMolt.periodicKgPerCycle) {
      const nonEthanolCell = config.crabWoodMoltCell !== 'ethanol';
      steps.push({
        label: `成年周期脱壳 ${nameOf(crabMolt.shellId)}`,
        formula: m.crabPeriodicMoltEnabled
          ? `${crabMolt.periodicKgPerCycle}kg/周期·成年体 × 快乐占比 ${r2(happinessTimeFraction(config, (happiness) => happiness >= 1) * 100)}% × 成年占比 ${r2(m.popAdultsPerCount)} × ${N} 只 = ${r2((m.crabPeriodicShellPerCycleKg ?? 0) * N)} 千克/周期`
          : `需快乐(幸福≥1)、喂食且位于非乙醇格；当前${!config.fed ? '未喂食' : happinessTimeFraction(config, (happiness) => happiness >= 1) <= 0 ? '没有快乐区间' : !nonEthanolCell ? '位于乙醇格' : '条件不足'} → 0`,
      });
    }
  }

  // 剪毛：成体起从初始成长度长鳞，窗口内剪几次 × 单次掉落 ÷ 占栏
  if (m.shearItem && m.shearsPerLife > 0 && c.shear) {
    const s = c.shear;
    const growthCycles = m.shearGrowthCycles ?? s.growthCycles;
    const firstAt = r2((1 - s.initialPct) * growthCycles);
    const steadySeaTurtle = critterId === 'SeaTurtle' && !(config.cullAtCycles && config.cullAtCycles > 0);
    steps.push({
      label: `剪毛 ${nameOf(m.shearItem)}${m.shearAtmosphere ? '（需氢气）' : ''}${m.shearRequiredFood ? `（仅${nameOf(m.shearRequiredFood)}食物分支）` : ''}${m.shearTemperatureRangeC ? `（食物 ${m.shearTemperatureRangeC[0]}–${m.shearTemperatureRangeC[1]}°C）` : ''}`,
      formula: m.shearRequiredFood && m.multiFood
        ? `匹配食物分支：⌊(成体规模对应窗口 − 首剪 ${firstAt}) ÷ ${growthCycles}⌋+1；每次 ${s.dropMassKg}kg。实际总量由求解器按 ${nameOf(m.shearRequiredFood)} 分支规模计算。`
        : steadySeaTurtle
        ? `${s.dropMassKg}kg ÷ ${growthCycles} 周期 × 成年占比 ${r2(m.popAdultsPerCount)} × ${N} = ${r2(m.shearPerCycle * N)} 千克/周期（满喂稳定速率）`
        : `⌊(成体 ${r2(m.lifeCycles)} − 首剪 ${firstAt}[初始${Math.round(s.initialPct * 100)}%]) ÷ ${growthCycles}⌋+1 = ${m.shearsPerLife} 次 × ${s.dropMassKg}kg ÷ ${r2(m.lifeCycles)} × ${N} = ${r2(m.shearPerCycle * N)} 千克/周期`,
    });
  }

  // 缓螺：粘蛋白(分泌) + 缓螺壳(蜕壳)
  if (m.mucusPerCycleKg != null && m.mucusItem) {
    const mul = averageHappinessEffect(config, (happiness) => mucusMul(config.tame, happiness));
    const base = MUCUS_KG_PER_CYCLE + (config.habitat === 'dryland' ? MUCUS_DRY_LAND_BONUS : 0);
    steps.push({
      label: `粘蛋白 ${nameOf(m.mucusItem)}（${config.habitat === 'dryland' ? '干地' : '泡液'}）`,
      formula: `(${MUCUS_KG_PER_CYCLE}${config.habitat === 'dryland' ? `+${MUCUS_DRY_LAND_BONUS}干地` : ''}) × ${r2(mul)}${config.happinessMode === 'cycle' ? '(变化加权)' : !config.tame ? '(野生)' : config.happiness <= -1 ? '(不快乐)' : ''} × ${N} 只 = ${r2((m.mucusPerCycleKg ?? 0) * N)} 千克/周期`,
    });
  }
  if (m.shellItem) {
    steps.push({
      label: `缓螺壳 ${nameOf(m.shellItem)}（蜕壳）`,
      formula: happinessTimeFraction(config, (happiness) => happiness >= 1) > 0 && config.fed
        ? `快乐区间占比 ${r2(happinessTimeFraction(config, (happiness) => happiness >= 1) * 100)}% 且喂食 → ${r2((m.shellPerCycleKg ?? 0) * N)} 千克/周期`
        : `需快乐(幸福≥1)且喂食才蜕壳 → 0`,
    });
  }

  return steps;
}
