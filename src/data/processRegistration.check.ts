// 过程注册边界回归：pnpm exec tsx src/data/processRegistration.check.ts
import { complexRecipes } from './database';
import {
  DISABLED_COMPLEX_RECIPE_FABRICATORS,
  processById,
  processesConsuming,
  processesProducing,
} from './processes';
import { CRITTERTRAP_PREY, FLYTRAP_PREY } from './liveCritter';

let fails = 0;
const check = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
};

const deprecatedFabricator = 'AdvancedApothecary';
const deprecatedRecipes = complexRecipes.filter((recipe) => recipe.fabricator === deprecatedFabricator);
const deprecatedProcessIds = deprecatedRecipes.map((recipe) => `cr:${recipe.id}`);

check('源数据仍包含弃用配方，回归实际验证注册过滤', deprecatedRecipes.length > 0);
check('AdvancedApothecary 明确列入禁用工作站', DISABLED_COMPLEX_RECIPE_FABRICATORS.has(deprecatedFabricator));
check('弃用配方不进入过程库', deprecatedProcessIds.every((id) => !processById.has(id)), deprecatedProcessIds.join(','));
check('过程库没有 AdvancedApothecary 实体', [...processById.values()].every((process) => process.entityId !== deprecatedFabricator));

for (const recipe of deprecatedRecipes) {
  const processId = `cr:${recipe.id}`;
  for (const ingredient of recipe.ingredients ?? []) {
    check(`${ingredient.materialId} 的去处不暴露弃用配方`,
      !processesConsuming(ingredient.materialId).some((process) => process.id === processId));
  }
  for (const result of recipe.results ?? []) {
    check(`${result.materialId} 的来源不暴露弃用配方`,
      !processesProducing(result.materialId).some((process) => process.id === processId));
  }
}

for (const [processId, prey] of [
  ['p:FlyTrapPlant', FLYTRAP_PREY],
  ['p:CritterTrapPlant', CRITTERTRAP_PREY],
] as const) {
  const missing = prey
    .filter((candidate) => !processesConsuming(candidate.liveId).some((process) => process.id === processId))
    .map((candidate) => candidate.liveId);
  check(`${processId} 的全部动态猎物都能从活体物质反查`, missing.length === 0, missing.join(','));
}
check('土星动物捕草能从动态氢气产物反查来源',
  processesProducing('Hydrogen').some((process) => process.id === 'p:CritterTrapPlant'));

console.log(fails === 0 ? '\n过程注册边界 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
