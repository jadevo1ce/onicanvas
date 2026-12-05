import type { ProcessNodeData } from '../../types';
import type { Process } from '../../data/processes';
import { processPowerProfile } from '../../data/powerModel';

/**
 * 详情配方卡的功率字段必须与节点徽标/顶部汇总共用动态功率模型。
 * 0W 转成 undefined，沿用 RecipeCard“不显示空功率标签”的约定。
 */
export function recipeCardPowerForProcess(proc: Process, data?: ProcessNodeData): {
  power?: number;
  powerGenerated?: number;
  powerBasis?: 'active' | 'cycle-average' | 'peak';
} {
  const profile = processPowerProfile(proc, data);
  return {
    power: profile.consumedW > 0 ? profile.consumedW : undefined,
    powerGenerated: profile.generatedW > 0 ? profile.generatedW : undefined,
    powerBasis: profile.basis,
  };
}
