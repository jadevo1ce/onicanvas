import crittersRaw from './oni/critters.json';
import { FARM_STATION_TOOLS_MASS_KG, FARM_STATION_TOOLS_MATERIAL_ID } from './specialMaterials';

/**
 * 游戏中以“个”参与配方、但同时具有真实物理质量的 UnitMass 物品。
 *
 * 计算图内部仍统一保存物理质量流（g/s）；界面通过这里的单件质量换算为个/周期。
 * ComplexRecipe 导出的 amount 字段对这类物品表示件数，不能直接误读为 kg。
 */
export const COUNTED_ITEM_MASS_KG = {
  // 农业站一次制作/施加一份微肥；Prefab UnitMass=5kg。
  [FARM_STATION_TOOLS_MATERIAL_ID]: FARM_STATION_TOOLS_MASS_KG,
  // 仿生强化组件：ComplexRecipe 的 amount=件数，不是 kg。
  PowerStationTools: 5,
  Booster_Dig1: 25,
  Booster_Construct1: 25,
  Booster_Carry1: 25,
  Booster_Research1: 25,
  Booster_Medicine1: 25,
  Booster_Dig2: 25,
  Booster_Farm1: 25,
  Booster_Ranch1: 25,
  Booster_Cook1: 25,
  Booster_Art1: 25,
  Booster_Research2: 25,
  Booster_Research3: 25,
  Booster_Pilot1: 25,
  Booster_Suits1: 25,
  Booster_Tidy1: 25,
  Booster_Op1: 25,
  Booster_Op2: 25,
  Booster_Mod_Swim: 25,

  // 飞寻机成品同样以“台/个”参与配方；Prefab MassPerUnit=200kg。
  FetchDrone: 200,

  // 药品/密封件/数据磁盘/鱼粮：MassPerUnit 恰为 1kg，数值虽与旧 kg 回退相同，
  // 但配方 amount 和 UI 语义仍是不可分割的件数。
  BasicBooster: 1,
  IntermediateBooster: 1,
  BasicCure: 1,
  IntermediateCure: 1,
  AdvancedCure: 1,
  Antihistamine: 1,
  BasicRadPill: 1,
  IntermediateRadPill: 1,
  PlasticGasket: 1,
  RubberGasket: 1,
  ResearchDatabank: 1,
  OrbitalResearchDatabank: 1,
  FishFood: 1,
  DreamJournal: 1,

  Electrobank: 20,
  EmptyElectrobank: 20,
  DisposableElectrobank_RawMetal: 20,
  DisposableElectrobank_UraniumOre: 10,
  GarbageElectrobank: 20,
  SelfChargingElectrobank: 20,
  LubricationStick: 80,
  TallowLubricationStick: 80,
  Atmo_Suit: 200,
  Worn_Atmo_Suit: 200,
  Lead_Suit: 200,
  Worn_Lead_Suit: 200,
  Oxygen_Mask: 15,
  Worn_Oxygen_Mask: 15,
  CustomClothing: 7,
  DrySuit: 100,
  Funky_Vest: 4,
  Warm_Vest: 4,
  GoldBellyCrown: 250,
  Jet_Suit: 200,
  Worn_Jet_Suit: 200,
  MissileBasic: 10,
  MissileLongRange: 200,
  RubberBoots: 30,
  DehydratedSalsa: 1,
  DehydratedMushroomWrap: 1,
  DehydratedSurfAndTurf: 1,
  DehydratedSpiceBread: 1,
  DehydratedQuiche: 1,
  DehydratedCurry: 1,
  DehydratedSpicyTofu: 1,
  DehydratedFoodPackage: 1,
  DehydratedBerryPie: 1,
  SeaFairy: 5,
  Urchin: 100,
} as const satisfies Record<string, number>;

type EggMassSource = { eggId?: string | null; eggMassKg?: number | null };

/**
 * 蛋在 ComplexRecipe 中同样以“枚数”记录 amount，但计算图内部必须流转真实质量。
 * 游戏导出的 critter Prefab 是权威来源；Mosquito 是当前导出漏掉、由 database 手补的 DLC5 实体。
 */
export const EGG_MASS_KG: Readonly<Record<string, number>> = Object.freeze({
  ...Object.fromEntries(
    (crittersRaw as EggMassSource[])
      .filter((critter) => !!critter.eggId && (critter.eggMassKg ?? 0) > 0)
      .map((critter) => [critter.eggId!, critter.eggMassKg!]),
  ),
  MosquitoEgg: 1,
});

export function countedItemMassKg(materialId?: string): number | undefined {
  if (!materialId) return undefined;
  return COUNTED_ITEM_MASS_KG[materialId as keyof typeof COUNTED_ITEM_MASS_KG];
}

/** 单枚蛋的真实质量（kg）；非蛋返回 undefined。 */
export function eggMassKg(materialId?: string): number | undefined {
  if (!materialId) return undefined;
  return EGG_MASS_KG[materialId];
}

/** ComplexRecipe 中按“个/枚”记录 amount 的物品，其单件真实质量（kg）。 */
export function catalogCountedItemMassKg(materialId?: string): number | undefined {
  return countedItemMassKg(materialId) ?? eggMassKg(materialId);
}

/** 配方/植物表中的“数量”换算为计算图内部使用的真实 kg。 */
export function physicalKgForCatalogAmount(materialId: string, amount: number): number {
  return amount * (catalogCountedItemMassKg(materialId) ?? 1);
}
