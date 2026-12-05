// 跑：node --import tsx src/calculation/providers/sapTree.check.ts
import { foods as gameFoods } from '../../data/database';
import { processById } from '../../data/processes';
import {
  SAP_TREE_PROCESS_ID,
  sapTreePorts,
} from '../../data/sapTreeModel';
import type { SapTreeConfig } from '../../types';
import {
  CalculationProviderRegistry,
  type ExplainedPort,
  type ProcessCalculationBundle,
} from '../runtime';
import { catalogProviderConfig, processIdentity } from './processConfig';
import {
  SAP_TREE_CALCULATION_PROVIDER_ID,
  SAP_TREE_CALCULATION_PROVIDER_VERSION,
  currentSapTreeCalculation,
  normalizeSapTreeProviderConfig,
  sapTreeCalculationProvider,
} from './sapTree';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

function valueOf(port: ExplainedPort): number | undefined {
  return port.solverCoefficient.exact.kind === 'quantity'
    ? port.solverCoefficient.exact.value
    : undefined;
}

function evaluate(config: SapTreeConfig): ProcessCalculationBundle {
  const process = processById.get(SAP_TREE_PROCESS_ID);
  if (!process) throw new Error('Missing Sap Tree catalog process');
  return registry.evaluate(SAP_TREE_CALCULATION_PROVIDER_ID, {
    identity: processIdentity(process),
    config: { sapTree: config },
    gameDataVersion: 'builtin-test',
    activeRecipeIds: [process.id],
  });
}

function parityIssues(config: SapTreeConfig, bundle: ProcessCalculationBundle): readonly string[] {
  const expected = sapTreePorts(config);
  const ports = [
    ...expected.inputs.map((port) => ({ ...port, direction: 'input' as const })),
    ...expected.outputs.map((port) => ({ ...port, direction: 'output' as const })),
  ];
  const issues: string[] = [];
  if (ports.length !== bundle.visiblePorts.length) {
    issues.push(`port-count:${bundle.visiblePorts.length}!=${ports.length}`);
  }
  ports.forEach((expectedPort, index) => {
    const actual = bundle.visiblePorts[index];
    if (!actual) {
      issues.push(`missing:${expectedPort.direction}/${expectedPort.materialId}`);
      return;
    }
    if (actual.direction !== expectedPort.direction || actual.materialId !== expectedPort.materialId) {
      issues.push(`identity:${actual.direction}/${actual.materialId}!=${expectedPort.direction}/${expectedPort.materialId}`);
    }
    const value = valueOf(actual);
    if (value == null || !near(value, expectedPort.rate)) issues.push(`rate:${value}!=${expectedPort.rate}`);
    if (actual.display.mode !== 'coefficient') issues.push(`display:${actual.display.mode}`);
    if (actual.display.unitId !== `player-flow/${actual.materialId}/cycle/${encodeURIComponent('棵')}`) {
      issues.push(`player-unit:${actual.display.unitId}`);
    }
    if (actual.playerValue.evidenceKey === actual.solverCoefficient.evidenceKey) {
      issues.push(`missing-player-projection:${actual.materialId}`);
    }
    const solverEvidence = bundle.evidence.evidence(actual.solverCoefficient.evidenceKey);
    const playerEvidence = bundle.evidence.evidence(actual.playerValue.evidenceKey);
    if (solverEvidence.kind !== 'formula') issues.push(`solver-evidence:${solverEvidence.kind}`);
    if (playerEvidence.kind !== 'formula') issues.push(`player-evidence:${playerEvidence.kind}`);
    if (solverEvidence.coverage.level !== 'full' || solverEvidence.coverage.mode !== 'native') {
      issues.push(`coverage:${solverEvidence.coverage.level}/${solverEvidence.coverage.mode}`);
    }
    const document = bundle.evidence.projectFormula(actual.solverCoefficient.evidenceKey);
    if (!document || document.coverage.level !== 'full' || document.coverage.mode !== 'native') {
      issues.push(`document:${actual.materialId}`);
    }
  });

  if (bundle.recipes.length !== expected.meta.foodPorts.length) {
    issues.push(`recipe-count:${bundle.recipes.length}!=${expected.meta.foodPorts.length}`);
  }
  expected.meta.foodPorts.forEach((food) => {
    const recipeKey = `sap-tree/food/${food.foodId}`;
    const recipe = bundle.recipes.find((candidate) => candidate.recipeKey === recipeKey);
    const input = recipe?.ports.find((port) => port.direction === 'input' && port.materialId === food.foodId);
    const output = recipe?.ports.find((port) => port.direction === 'output' && port.materialId === 'Resin');
    if (!recipe) issues.push(`missing-recipe:${food.foodId}`);
    if (!input || valueOf(input) == null || !near(valueOf(input)!, food.foodRate)) {
      issues.push(`recipe-input:${food.foodId}`);
    }
    if (!output || valueOf(output) == null || !near(valueOf(output)!, food.resinRate)) {
      issues.push(`recipe-output:${food.foodId}`);
    }
  });
  const visibleResin = bundle.visiblePorts.find((port) => port.direction === 'output' && port.materialId === 'Resin');
  if (visibleResin?.contributors.length !== expected.meta.foodPorts.length) {
    issues.push(`resin-contributors:${visibleResin?.contributors.length}!=${expected.meta.foodPorts.length}`);
  }
  expected.meta.foodPorts.forEach((food) => {
    const contribution = visibleResin?.contributors.find((candidate) => candidate.recipeKey === `sap-tree/food/${food.foodId}`);
    const value = contribution?.solverCoefficient.exact.kind === 'quantity'
      ? contribution.solverCoefficient.exact.value
      : undefined;
    if (value == null || !near(value, food.resinRate)) issues.push(`resin-contribution:${food.foodId}`);
  });
  return issues;
}

check('Provider ID、版本与原生证据策略稳定',
  sapTreeCalculationProvider.id === SAP_TREE_CALCULATION_PROVIDER_ID
  && sapTreeCalculationProvider.version === SAP_TREE_CALCULATION_PROVIDER_VERSION
  && SAP_TREE_CALCULATION_PROVIDER_VERSION >= 1
  && sapTreeCalculationProvider.manifest.maturity === 'native'
  && sapTreeCalculationProvider.manifest.evidencePolicy.mode === 'native-only');

const catalogProcess = processById.get(SAP_TREE_PROCESS_ID);
if (!catalogProcess) throw new Error('Missing Sap Tree catalog process');
check('目录中只有一个独立试验体52B过程',
  [...processById.values()].filter((candidate) => candidate.calculation.providerId === SAP_TREE_CALCULATION_PROVIDER_ID).length === 1
  && catalogProcess.entityId === 'SapTree'
  && catalogProcess.unitLabel === '棵');

const catalogNormalized = normalizeSapTreeProviderConfig(catalogProviderConfig(catalogProcess));
check('目录快照缺省到冰霜汉堡',
  catalogNormalized.sapTree.foodIds.length === 1
  && catalogNormalized.sapTree.foodIds[0] === 'Burger',
  catalogNormalized);

const normalized = normalizeSapTreeProviderConfig({
  sapTree: {
    foodIds: ['Burger', 'invalid-food', 'BasicPlantFood', 'Burger'],
  },
});
check('归一化去重、剔除非食物并保持数组优先顺序',
  normalized.sapTree.foodIds.join(',') === 'Burger,BasicPlantFood',
  normalized);
const fallback = normalizeSapTreeProviderConfig({ sapTree: { foodIds: ['invalid-food'] } });
check('无效食物稳定回退到冰霜汉堡', fallback.sapTree.foodIds.join(',') === 'Burger', fallback);

const frozenRecord = currentSapTreeCalculation(normalized.sapTree);
check('权威计算记录为深层不可变快照',
  Object.isFrozen(frozenRecord)
  && Object.isFrozen(frozenRecord.inputs)
  && Object.isFrozen(frozenRecord.outputs)
  && Object.isFrozen(frozenRecord.foodPorts)
  && frozenRecord.foodPorts.every(Object.isFrozen));

const registry = new CalculationProviderRegistry();
registry.register(sapTreeCalculationProvider);
const orderedFoods = (gameFoods as { id: string; calories: number }[])
  .filter((food) => food.calories > 0)
  .slice(0, 10)
  .map((food) => food.id);
const orderedBundle = evaluate({ foodIds: orderedFoods });
check('超过九种食物时仍保持完整严格顺序',
  orderedBundle.recipes.length === orderedFoods.length
  && orderedBundle.recipes.every((recipe, index) => recipe.priority === 9 - index)
  && new Set(orderedBundle.recipes.map((recipe) => recipe.priority)).size === orderedFoods.length,
  orderedBundle.recipes.map((recipe) => recipe.priority));
const scenarios = sapTreeCalculationProvider.scenarios(processIdentity(catalogProcess), catalogProviderConfig(catalogProcess));
const issues: string[] = [];
let actualPorts = 0;
let formulaEvidence = 0;
let directEvidence = 0;
let unexplainedEvidence = 0;
for (const scenario of scenarios) {
  const domainConfig: SapTreeConfig = {
    foodIds: [...scenario.config.sapTree.foodIds],
  };
  const bundle = evaluate(domainConfig);
  issues.push(...parityIssues(domainConfig, bundle).map((issue) => `${scenario.scenarioId}/${issue}`));
  actualPorts += bundle.visiblePorts.length;
  for (const evidence of bundle.evidence.allEvidence()) {
    if (evidence.kind === 'formula') formulaEvidence += 1;
    if (evidence.kind === 'direct') directEvidence += 1;
    if (evidence.kind === 'unexplained') unexplainedEvidence += 1;
  }
}

check('主要单食物、多食物与优先级场景全部逐端口对拍',
  scenarios.length === 5 && issues.length === 0,
  { scenarios: scenarios.map((scenario) => scenario.scenarioId), actualPorts, issues });
check('所有实际端口与玩家单位投影都是可重放公式', formulaEvidence > 0 && issues.every((issue) => !issue.includes('evidence')), {
  formulaEvidence,
  directEvidence,
});
check('多食物共享树液边保留每条求解配方的真实系数',
  issues.every((issue) => !issue.includes('recipe-') && !issue.includes('contribution')),
  issues.filter((issue) => issue.includes('recipe') || issue.includes('contribution')));
check('本 Provider 零未解释债务', unexplainedEvidence === 0, { unexplainedEvidence });

console.log(JSON.stringify({
  provider: SAP_TREE_CALCULATION_PROVIDER_ID,
  catalogProcesses: 1,
  scenarios: scenarios.length,
  actualPorts,
  formulaEvidence,
  directEvidence,
  explicitUnexplainedEvidence: unexplainedEvidence,
}, null, 2));

if (failures > 0) process.exit(1);
console.log('\n试验体52B Provider 专项检查全部通过 ✅');
