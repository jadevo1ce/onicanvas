import type { Material } from '../types';
import { foods } from './database';
import { isVirtualResource } from './virtualResources';

const foodIds = new Set((foods as { id: string }[]).map((food) => food.id));

// These are solver/category abstractions or non-material element sentinels, not
// game-backed resources that should be offered in the item palette.
const hiddenItemIds = new Set([
  'BuildingWood',
  'COMPOSITION',
  'CombustibleLiquid',
  'Compostable',
  'Filter',
  'PlastifiableLiquid',
  'SpaceTreeNectarFeed',
  'Vacuum',
  'Void',
]);

/**
 * Palette visibility for game-backed, non-element resources.
 *
 * This deliberately stays separate from Material.category: `other` is used by
 * the solver for both real resources and canvas-only accounting units. Virtual
 * facility/action resources stay usable by the solver, but never become item
 * tiles; food remains in its dedicated category.
 */
export function isPaletteItem(material: Material): boolean {
  if (foodIds.has(material.id) || hiddenItemIds.has(material.id) || isVirtualResource(material.id)) return false;
  if (material.id.startsWith('Live')) return false;
  if (material.category === 'critter') return material.id.endsWith('Egg');
  // 胶合板、木材、粘胶木材在底层仍是可相变的 Solid 元素，但游戏把它们
  // 作为松散工业产物使用，不是可直接放置的自然固体地形。
  if (material.category === 'solid' && material.tags?.includes('IndustrialIngredient')) return true;
  return material.category === 'other';
}

export function isPaletteSolid(material: Material): boolean {
  return material.category === 'solid' && !isPaletteItem(material);
}
