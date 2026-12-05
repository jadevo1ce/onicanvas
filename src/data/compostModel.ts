import type { Material, MaterialCategory } from '../types';
import prefabNamesRaw from './oni/dump/prefab-names.json';

const COMPOST_PREFIX = 'Compost';
const RESERVED_COMPOST_PREFABS = new Set(['Compost', 'CompostUnderConstruction', 'CompostPreview']);

export const COMPOST_BUILDING_ID = 'Compost';
export const COMPOST_INPUT_RATE_GS = 100;
export const COMPOST_OUTPUT_RATE_GS = 100;
export const COMPOST_OUTPUT_TEMP_C = 75;
/** 材料持续供应时，每次翻堆可维持 600 秒转换，即活动期最多转化 60 kg。 */
export const COMPOST_ACTIVE_SECONDS = 600;
export const COMPOST_FLIP_BASE_SECONDS = 20;
export const COMPOST_ACTIVE_MASS_KG = COMPOST_INPUT_RATE_GS * COMPOST_ACTIVE_SECONDS / 1000;

export type CompostSteadyStats = {
  efficiencyMultiplier: number;
  flipSeconds: number;
  intervalSeconds: number;
  productionDuty: number;
  laborSecondsPerCycle: number;
  inputRateGs: number;
  outputRateGs: number;
};

/** 理想稳态：持续供料、翻堆任务出现后立即开始工作，不计寻路、排队和搬运。 */
export function compostSteadyStats(efficiencyMultiplier: number): CompostSteadyStats {
  const efficiency = Number.isFinite(efficiencyMultiplier) && efficiencyMultiplier > 0
    ? efficiencyMultiplier
    : 1;
  const flipSeconds = COMPOST_FLIP_BASE_SECONDS / efficiency;
  const intervalSeconds = COMPOST_ACTIVE_SECONDS + flipSeconds;
  const productionDuty = COMPOST_ACTIVE_SECONDS / intervalSeconds;
  return {
    efficiencyMultiplier: efficiency,
    flipSeconds,
    intervalSeconds,
    productionDuty,
    laborSecondsPerCycle: 600 * flipSeconds / intervalSeconds,
    inputRateGs: COMPOST_INPUT_RATE_GS * productionDuty,
    outputRateGs: COMPOST_OUTPUT_RATE_GS * productionDuty,
  };
}

export type CompostCategoryId = 'waste' | 'seed' | 'food' | 'shell' | 'other';

export const compostCategories: Array<{ id: CompostCategoryId; label: string; defaultOpen?: boolean }> = [
  { id: 'waste', label: '废弃物', defaultOpen: true },
  { id: 'seed', label: '种子' },
  { id: 'food', label: '食物' },
  { id: 'shell', label: '外壳' },
  { id: 'other', label: '其他' },
];

const WASTE_IDS = new Set(['ToxicSand', 'RotPile']);
const OTHER_IDS = new Set(['SwampLilyFlower']);

export function compostCategoryOfSource(sourceMaterialId: string): CompostCategoryId {
  if (WASTE_IDS.has(sourceMaterialId)) return 'waste';
  if (sourceMaterialId.endsWith('Seed')) return 'seed';
  if (sourceMaterialId === 'PlantFiber' || sourceMaterialId.endsWith('Shell')) return 'shell';
  if (OTHER_IDS.has(sourceMaterialId)) return 'other';
  return 'food';
}

export type CompostInput = {
  /** The original game item used directly by the calculator recipe. */
  materialId: string;
  /** Source item encoded by the generated Compost-prefab name. */
  sourceMaterialId: string;
  name: string;
  category: MaterialCategory;
  recipeCategory: CompostCategoryId;
  compostPrefabId?: string;
  manual?: boolean;
};

const stripTags = (s: string): string => s.replace(/<[^>]*>/g, '').trim();

const compostPrefabInputs: CompostInput[] = Object.entries(prefabNamesRaw as Record<string, string>)
  .filter(([id]) => id.startsWith(COMPOST_PREFIX) && !RESERVED_COMPOST_PREFABS.has(id))
  .map(([id, rawName]) => {
    const sourceMaterialId = id.slice(COMPOST_PREFIX.length);
    return {
      materialId: sourceMaterialId,
      sourceMaterialId,
      name: stripTags(rawName),
      category: 'other' as MaterialCategory,
      recipeCategory: compostCategoryOfSource(sourceMaterialId),
      compostPrefabId: id,
    };
  });

export const compostInputs: CompostInput[] = [
  { materialId: 'ToxicSand', sourceMaterialId: 'ToxicSand', name: '污染土', category: 'solid' as MaterialCategory, recipeCategory: 'waste' as CompostCategoryId, manual: true },
  { materialId: 'RotPile', sourceMaterialId: 'RotPile', name: '腐烂物', category: 'food' as MaterialCategory, recipeCategory: 'waste' as CompostCategoryId, manual: true },
  ...compostPrefabInputs,
].sort((a, b) => a.name.localeCompare(b.name, 'zh') || a.materialId.localeCompare(b.materialId));

export const compostInputMaterials: Material[] = compostInputs.map((m) => ({
  id: m.materialId,
  name: m.name,
  nameEn: m.sourceMaterialId,
  category: m.category,
  unit: m.materialId.endsWith('Seed') ? 'count' : 'g/s',
}));

const compostSourceByPrefabId = new Map(
  compostInputs.flatMap((m) => m.compostPrefabId ? [[m.compostPrefabId, m.sourceMaterialId] as const] : []),
);
const compostCategoryByInputId = new Map(compostInputs.map((m) => [m.materialId, m.recipeCategory]));

export const compostSourceMaterialId = (id: string): string => compostSourceByPrefabId.get(id) ?? id;
export const compostCategoryOfMaterialId = (id: string): CompostCategoryId | undefined => compostCategoryByInputId.get(id);
