/**
 * 游戏数据里存在、但不应进入规划器公开材料与计算目录的元素。
 *
 * 这里保留原始 dump 作为审计证据，只在规范化入口统一排除，避免元素菜单、
 * 相变目录、建造材料分类和旧图清洗各自维护一份不一致的隐藏名单。
 */
export const EXCLUDED_PUBLIC_MATERIAL_IDS = Object.freeze([
  'Bitumen',
  'Propane',
  'LiquidPropane',
  'SolidPropane',
  'Unobtanium',
] as const);

const excludedPublicMaterialIds = new Set<string>(EXCLUDED_PUBLIC_MATERIAL_IDS);

export function isPublicMaterialId(materialId: string): boolean {
  return !excludedPublicMaterialIds.has(materialId);
}

