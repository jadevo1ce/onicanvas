import type { ItemMaterialBinding, MaterialNodeData } from '../types';
import { isPlantGrowthMaterial, nameOf } from './database';
import { effectiveItemMaterialBinding, isMultiPrimaryElementItem } from './itemPhaseModel';
import { runtimeT } from '../i18n/runtime';

/**
 * 植物 id 作为成熟度流时显示为「植物名生长度」，与同 id 的种植过程区分。
 * 多主要材料物品必须把当前材料写进名称，避免画布上两个同名物品被误认为
 * 同一种可互换库存。固定主要材料物品仍沿用原名称，减少无意义的视觉噪音。
 */
export function itemMaterialDisplayName(
  materialId: string,
  itemMaterial?: ItemMaterialBinding,
): string {
  const base = isPlantGrowthMaterial(materialId)
    ? runtimeT('interaction', 'material.display.growthName', '{{name}}生长度', { name: nameOf(materialId) })
    : nameOf(materialId);
  if (!isMultiPrimaryElementItem(materialId)) return base;
  const binding = effectiveItemMaterialBinding(materialId, itemMaterial);
  return binding
    ? runtimeT('interaction', 'material.display.primaryElementName', '{{name}}（{{material}}）', {
      name: base,
      material: nameOf(binding.primaryElementId),
    })
    : base;
}

export function materialNodeDisplayName(data: MaterialNodeData): string {
  if (data.testMaterial) {
    return data.testMaterial.name.trim()
      || runtimeT('interaction', 'material.display.testMaterial', '测试物质');
  }
  return itemMaterialDisplayName(data.materialId, data.itemMaterial);
}
