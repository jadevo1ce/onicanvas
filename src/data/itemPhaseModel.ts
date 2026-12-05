import rawMaterials from './oni/materials.json';
import recipeData from './oni/recipes.json';
import type { ItemMaterialBinding } from '../types';
import {
  POWER_CONTROL_STATION_REFINED_METAL_IDS,
  POWER_STATION_TOOLS_MATERIAL_ID,
  powerControlStationProcessId,
} from './generatorTuneModel';
import { FARM_STATION_TOOLS_MATERIAL_ID } from './specialMaterials';

/**
 * Loose UnitMass prefabs can exchange heat and phase-change even though they are
 * not elements themselves. The simulation uses the prefab's PrimaryElement and
 * converts the whole PrimaryElement.Mass; it does not reconstruct recipe inputs.
 */
export type ItemPrimaryElementSpec = {
  itemId: string;
  primaryElementId: string;
  source: 'prefab' | 'recipe-inherited' | 'state-inherited';
  recipeId?: string;
  /** Stored child prefab released when the package shell is destroyed by melting. */
  releasedContent?: { materialId: string; massKg: number };
};

const FIXED_ITEM_PRIMARY_ELEMENTS = [
  // FarmStationToolsConfig 明确使用 SimHashes.Creature（遗传生物软泥），不是制作原料 Fertilizer。
  // Creature 的 10000K 高温目标仍是自身，不是有效物质变化，因此数据库会过滤这条 no-op。
  { itemId: FARM_STATION_TOOLS_MATERIAL_ID, primaryElementId: 'Creature', source: 'prefab' },
  { itemId: 'Electrobank', primaryElementId: 'Katairite', source: 'prefab' },
  { itemId: 'EmptyElectrobank', primaryElementId: 'Katairite', source: 'prefab' },
  { itemId: 'GarbageElectrobank', primaryElementId: 'Katairite', source: 'prefab' },
  { itemId: 'SelfChargingElectrobank', primaryElementId: 'EnrichedUranium', source: 'prefab' },
  { itemId: 'LubricationStick', primaryElementId: 'LiquidGunk', source: 'prefab' },
  { itemId: 'TallowLubricationStick', primaryElementId: 'Tallow', source: 'prefab' },
  { itemId: 'Atmo_Suit', primaryElementId: 'Dirt', source: 'prefab' },
  { itemId: 'Lead_Suit', primaryElementId: 'Dirt', source: 'prefab' },
  { itemId: 'Worn_Lead_Suit', primaryElementId: 'Dirt', source: 'state-inherited' },
  { itemId: 'Oxygen_Mask', primaryElementId: 'Dirt', source: 'prefab' },
  { itemId: 'Worn_Oxygen_Mask', primaryElementId: 'Dirt', source: 'state-inherited' },
  { itemId: 'CustomClothing', primaryElementId: 'Carbon', source: 'prefab' },
  { itemId: 'DrySuit', primaryElementId: 'Carbon', source: 'prefab' },
  { itemId: 'Funky_Vest', primaryElementId: 'Carbon', source: 'prefab' },
  { itemId: 'Warm_Vest', primaryElementId: 'Carbon', source: 'prefab' },
  { itemId: 'GoldBellyCrown', primaryElementId: 'GoldAmalgam', source: 'prefab' },
  { itemId: 'Jet_Suit', primaryElementId: 'Steel', source: 'prefab' },
  { itemId: 'Worn_Jet_Suit', primaryElementId: 'Steel', source: 'state-inherited' },
  { itemId: 'MissileBasic', primaryElementId: 'Iron', source: 'prefab' },
  { itemId: 'MissileLongRange', primaryElementId: 'Iron', source: 'prefab' },
  { itemId: 'RubberBoots', primaryElementId: 'Rubber', source: 'prefab' },
  // BionicMicrochipMonitor 直接生成 prefab 时没有精炼金属输入，保持
  // PowerStationToolsConfig 的默认 Creature PrimaryElement。电控站制作的
  // 15 种继承元素分支在下方另行登记。
  { itemId: 'PowerStationTools', primaryElementId: 'Creature', source: 'prefab' },
  // TableSalt is a stackable loose material (kg), not a count item, but it still
  // owns a PrimaryElement and therefore follows Salt's phase transition.
  { itemId: 'TableSalt', primaryElementId: 'Salt', source: 'prefab' },
  // Caviar is a stackable non-edible garnish prefab. It carries Creature as
  // its PrimaryElement and is consumed by dining-table storage by mass.
  { itemId: 'Caviar', primaryElementId: 'Creature', source: 'prefab' },
  // FoodDehydrator creates six 1 kg polypropylene shells. When a shell melts,
  // its stored food prefab is dropped in addition to the 1 kg shell becoming
  // naphtha. These masses come from DehydratedFoodPackageConfig subclasses in
  // build 740622; recipe JSON rounds several batch totals to three decimals.
  { itemId: 'DehydratedSalsa', primaryElementId: 'Polypropylene', source: 'prefab', releasedContent: { materialId: 'Salsa', massKg: 0.227272728 } },
  { itemId: 'DehydratedMushroomWrap', primaryElementId: 'Polypropylene', source: 'prefab', releasedContent: { materialId: 'MushroomWrap', massKg: 0.208333333 } },
  { itemId: 'DehydratedSurfAndTurf', primaryElementId: 'Polypropylene', source: 'prefab', releasedContent: { materialId: 'SurfAndTurf', massKg: 0.166666667 } },
  { itemId: 'DehydratedSpiceBread', primaryElementId: 'Polypropylene', source: 'prefab', releasedContent: { materialId: 'SpiceBread', massKg: 0.25 } },
  { itemId: 'DehydratedQuiche', primaryElementId: 'Polypropylene', source: 'prefab', releasedContent: { materialId: 'Quiche', massKg: 0.15625 } },
  { itemId: 'DehydratedCurry', primaryElementId: 'Polypropylene', source: 'prefab', releasedContent: { materialId: 'Curry', massKg: 0.2 } },
  { itemId: 'DehydratedSpicyTofu', primaryElementId: 'Polypropylene', source: 'prefab', releasedContent: { materialId: 'SpicyTofu', massKg: 0.25 } },
  { itemId: 'DehydratedFoodPackage', primaryElementId: 'Polypropylene', source: 'prefab', releasedContent: { materialId: 'Burger', massKg: 0.166666667 } },
  { itemId: 'DehydratedBerryPie', primaryElementId: 'Polypropylene', source: 'prefab', releasedContent: { materialId: 'BerryPie', massKg: 0.238095243 } },
] as const satisfies readonly ItemPrimaryElementSpec[];

type ComplexRecipeRow = {
  id?: string;
  ingredients?: Array<{ materialId?: string }>;
  results?: Array<{ materialId?: string }>;
};

const INHERITED_ELEMENT_ITEMS = new Set([
  'DisposableElectrobank_RawMetal',
  'DisposableElectrobank_UraniumOre',
  'Atmo_Suit',
]);
const knownElementIds = new Set((rawMaterials as Array<{ id: string }>).map((material) => material.id));

// TinkerStation.OnCompleteWork copies the consumed refined metal's ElementID
// and temperature to the 5kg PowerStationTools prefab. Unlike ordinary
// ComplexRecipe entries this process is registered by hand, so derive its
// inherited PrimaryElement variants from the same U59 RefinedMetal set.
const powerStationToolInheritedSpecs: ItemPrimaryElementSpec[] = POWER_CONTROL_STATION_REFINED_METAL_IDS
  .filter((primaryElementId) => knownElementIds.has(primaryElementId))
  .map((primaryElementId) => ({
    itemId: POWER_STATION_TOOLS_MATERIAL_ID,
    primaryElementId,
    source: 'recipe-inherited',
    recipeId: powerControlStationProcessId(primaryElementId),
  }));

// CraftingTable battery recipes and SuitFabricator atmo-suit recipes mark their
// material ingredient inheritElement=true. The extracted recipe table is
// already expanded to current concrete materials, so derive those variants.
const inheritedSpecs: ItemPrimaryElementSpec[] = ((recipeData as { complexRecipes?: ComplexRecipeRow[] }).complexRecipes ?? [])
  .flatMap((recipe) => {
    const itemId = recipe.results?.[0]?.materialId;
    const primaryElementId = recipe.ingredients?.[0]?.materialId;
    if (!itemId || !INHERITED_ELEMENT_ITEMS.has(itemId) || !primaryElementId || !knownElementIds.has(primaryElementId)) return [];
    return [{ itemId, primaryElementId, source: 'recipe-inherited' as const, recipeId: recipe.id }];
  });

const recipeInheritedSpecs: readonly ItemPrimaryElementSpec[] = [
  ...inheritedSpecs,
  ...powerStationToolInheritedSpecs,
];

// Durability.ConvertToWornObject copies the intact item's live PrimaryElement
// into the worn prefab. A crafted atmo suit may therefore carry any supported
// refined metal, while an intact prefab that kept Dirt also wears into Dirt.
const wornAtmoSpecs: ItemPrimaryElementSpec[] = Array.from(new Set([
  'Dirt',
  ...inheritedSpecs.filter((spec) => spec.itemId === 'Atmo_Suit').map((spec) => spec.primaryElementId),
])).map((primaryElementId) => ({
  itemId: 'Worn_Atmo_Suit',
  primaryElementId,
  source: 'state-inherited' as const,
}));

const seen = new Set<string>();
export const ITEM_PRIMARY_ELEMENT_SPECS: readonly ItemPrimaryElementSpec[] = [
  ...FIXED_ITEM_PRIMARY_ELEMENTS,
  ...inheritedSpecs,
  ...powerStationToolInheritedSpecs,
  ...wornAtmoSpecs,
].filter((spec) => {
  const key = `${spec.itemId}|${spec.primaryElementId}`;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});

export const ITEM_PHASE_ITEM_IDS: readonly string[] = Array.from(new Set(ITEM_PRIMARY_ELEMENT_SPECS.map((spec) => spec.itemId)));

export function itemPrimaryElementSpecs(materialId: string): readonly ItemPrimaryElementSpec[] {
  return ITEM_PRIMARY_ELEMENT_SPECS.filter((spec) => spec.itemId === materialId);
}

export function itemPrimaryElementIds(materialId: string): readonly string[] {
  return Array.from(new Set(itemPrimaryElementSpecs(materialId).map((spec) => spec.primaryElementId)));
}

export function isMultiPrimaryElementItem(materialId: string): boolean {
  return itemPrimaryElementIds(materialId).length > 1;
}

export function itemMaterialSourceOfSpec(source: ItemPrimaryElementSpec['source']): ItemMaterialBinding['source'] {
  if (source === 'recipe-inherited') return 'recipe';
  if (source === 'state-inherited') return 'state';
  return 'prefab';
}

/**
 * 配方输出继承的主要元素。这里使用未去重的配方明细，因此气压服的
 * 基础纤维/羽绒纤维两套配方都能正确映射到同一种金属。
 */
export function recipeItemMaterialBinding(recipeId: string, itemId: string): ItemMaterialBinding | undefined {
  const spec = recipeInheritedSpecs.find((candidate) => candidate.recipeId === recipeId && candidate.itemId === itemId);
  return spec ? { primaryElementId: spec.primaryElementId, source: 'recipe' } : undefined;
}

export function fixedItemMaterialBinding(materialId: string): ItemMaterialBinding | undefined {
  const specs = itemPrimaryElementSpecs(materialId);
  const primaryIds = Array.from(new Set(specs.map((spec) => spec.primaryElementId)));
  if (primaryIds.length !== 1) return undefined;
  const spec = specs.find((candidate) => candidate.primaryElementId === primaryIds[0]);
  return spec ? { primaryElementId: primaryIds[0], source: itemMaterialSourceOfSpec(spec.source) } : undefined;
}

export function effectiveItemMaterialBinding(
  materialId: string,
  binding: ItemMaterialBinding | undefined,
): ItemMaterialBinding | undefined {
  if (binding && itemPrimaryElementSpecs(materialId).some((spec) => spec.primaryElementId === binding.primaryElementId)) return binding;
  return fixedItemMaterialBinding(materialId);
}

export function itemMaterialIdentityKey(materialId: string, binding?: ItemMaterialBinding): string {
  const effective = effectiveItemMaterialBinding(materialId, binding);
  return effective ? `${materialId}@${effective.primaryElementId}` : materialId;
}

/** A stable prefab element can safely back the generic temperature UI. */
export function fixedItemPrimaryElementId(materialId: string): string | undefined {
  return fixedItemMaterialBinding(materialId)?.primaryElementId;
}

export function isItemPhaseMaterial(materialId: string): boolean {
  return ITEM_PHASE_ITEM_IDS.includes(materialId);
}
