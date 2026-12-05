// Run: node --import tsx src/calculation/providers/critterRecipeProjection.check.ts
import type { CritterConfig, ProcessNodeData } from '../../types';
import { critterFoods, critterPorts, DEFAULT_CRITTER_CONFIG } from '../../data/critterModel';
import { processById } from '../../data/processes';
import {
  applyProviderRecipeRates,
  projectProcessNodeProviderRecipes,
} from '../integration/solverProjection';
import { evaluateProcessNodeCalculations } from './registry';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

const hatch = [...processById.values()].find((process) => process.kind === 'critter' && process.entityId === 'Hatch');
if (!hatch) throw new Error('Missing Hatch process');
const foodIds = critterFoods('Hatch').slice(0, 2).map((food) => food.id);
if (foodIds.length !== 2) throw new Error('Hatch needs two foods for projection check');
const critter: CritterConfig = {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 8,
  foodIds,
};
const nodeData: ProcessNodeData = {
  kind: 'process',
  processId: hatch.id,
  recipeIds: [hatch.id],
  critter,
};
const materialNodes = new Map<string, string>();
const nodeFor = (direction: 'input' | 'output', materialId: string) => {
  const key = `${direction}/${materialId}`;
  const existing = materialNodes.get(key);
  if (existing) return existing;
  const created = `${direction}-node-${materialId}`;
  materialNodes.set(key, created);
  return created;
};

const evaluated = evaluateProcessNodeCalculations(nodeData);
const bundle = evaluated.find((entry) => entry.bundle.providerId === 'critter')?.bundle;
check('多食物 Bundle 声明逐食物 recipe', bundle?.recipes.length === 2, bundle?.recipes.map((recipe) => recipe.recipeKey));
check('逐食物 recipe 直接从 foodIds 顺序派生严格递减优先级', bundle?.recipes.every((recipe, index) => (
  recipe.priority === 9 - index
)) === true);
const visibleKeys = bundle?.visiblePorts.map((port) => `${port.direction}/${port.materialId}/${port.role}`) ?? [];
check('多食物可见边保持单一语义端口', new Set(visibleKeys).size === visibleKeys.length, visibleKeys);
const coal = bundle?.visiblePorts.find((port) => port.direction === 'output' && port.materialId === 'Carbon');
check('共享产物边记录每条食物 recipe 的独立贡献', coal?.contributors.length === 2, coal?.contributors);

const projected = projectProcessNodeProviderRecipes(nodeData, (port) => nodeFor(port.direction, port.materialId));
check('两条 Provider recipe 均可投影到 solver', projected.length === 2, projected.map((recipe) => recipe.recipeKey));
const oldRecipes = projected.map((recipe) => ({
  id: `legacy:${recipe.recipeKey}`,
  rates: Object.fromEntries(Object.entries(recipe.rates).map(([nodeId, rate]) => [nodeId, Math.sign(rate) * 9999])),
  priority: -100,
}));
const replaced = applyProviderRecipeRates(oldRecipes, projected);
check('故意篡改的两条旧系数均被 Provider 修正', replaced === 2
  && oldRecipes.every((recipe, index) => (
    Object.entries(projected[index].rates).every(([nodeId, rate]) => recipe.rates[nodeId] === rate)
  )));
check('Provider 同时修正旧 recipe 的优先级', oldRecipes.every((recipe, index) => (
  recipe.priority === projected[index].priority
)));

const legacy = critterPorts('Hatch', critter);
for (const food of legacy.meta.foodPorts) {
  const recipe = projected.find((candidate) => candidate.recipeKey === `critter/food/${food.foodId}`);
  const inputNode = nodeFor('input', food.inPort.materialId);
  check(`${food.foodId} 分支使用自己的进食系数`, recipe?.rates[inputNode] === -food.inPort.rate,
    { projected: recipe?.rates[inputNode], expected: -food.inPort.rate });
  if (food.outPort) {
    const outputNode = nodeFor('output', food.outPort.materialId);
    const sharedSameMaterial = legacy.meta.sharedOutputs
      .filter((port) => port.materialId === food.outPort?.materialId)
      .reduce((sum, port) => sum + port.rate, 0);
    check(`${food.foodId} 分支使用自己的产物系数`, recipe?.rates[outputNode] === food.outPort.rate + sharedSameMaterial,
      { projected: recipe?.rates[outputNode], expected: food.outPort.rate + sharedSameMaterial });
  }
}

if (failures > 0) process.exit(1);
console.log('\n小动物逐食物 Provider recipe 投影检查全部通过 ✅');
