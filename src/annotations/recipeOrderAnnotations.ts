import type { ProcessNodeData } from '../types';
import { processById, processes, recipeOrderOf, recipeVariantLabel, recipeVariantMaterialId, type Process } from '../data/processes';
import { runtimeT } from '../i18n/runtime';
import { materialIcon, orderAnnotation } from './helpers';
import type { GraphAnnotation } from './types';

export function recipeOrderAnnotations(data: ProcessNodeData, proc: Process): GraphAnnotation[] {
  const entityRecipes = processes.filter((item) => item.entityId === proc.entityId);
  const items = recipeOrderOf(data)
    .map((id) => processById.get(id))
    .filter((item): item is Process => !!item)
    .flatMap((recipe) => {
      const materialId = recipeVariantMaterialId(recipe, entityRecipes);
      return materialId ? [{
        id: recipe.id,
        icon: materialIcon(materialId),
        label: recipeVariantLabel(recipe, entityRecipes),
      }] : [];
    });
  if (items.length < 2) return [];
  return [orderAnnotation({
    id: 'process.recipe-order',
    label: runtimeT('annotations', 'common.recipePriority', '配方优先级'),
    title: runtimeT('annotations', 'common.recipePriorityTitle', '配方优先级：从左到右依次满足'),
    items,
    order: 200,
  })];
}
