// Run: node --import tsx src/calculation/integration/solverProjection.check.ts
import type { ProcessNodeData } from '../../types';
import { compareRational, rationalFromIntegers, type SourceRational } from '../../explain/core/rational';
import {
  applyProviderRecipeRates,
  projectProcessNodeProviderRecipes,
  type ProviderRecipeRateProjection,
} from './solverProjection';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

const nodeData: ProcessNodeData = {
  kind: 'process',
  processId: 'b:ElectrobankCharger#0',
  recipeIds: ['b:ElectrobankCharger#0'],
};
const nodes = new Map([
  ['input/EmptyElectrobank', 'empty-node'],
  ['output/Electrobank', 'full-node'],
]);
const providerRecipes = projectProcessNodeProviderRecipes(nodeData, (port) => (
  nodes.get(`${port.direction}/${port.materialId}`)
));
check('Provider recipe 可投影为求解器材料节点系数', providerRecipes.length === 1
  && providerRecipes[0].rates['empty-node']! < 0
  && providerRecipes[0].rates['full-node']! > 0);

type LegacyRecipe = {
  id?: string;
  rates: Record<string, number>;
  materialFlows?: Record<string, { input: number; output: number }>;
  exactRates?: Readonly<Record<string, SourceRational>>;
  priority?: number;
};
const legacyRecipes: LegacyRecipe[] = [{ id: 'wrong-old-model', rates: { 'empty-node': -1, 'full-node': 1 } }];
const replaced = applyProviderRecipeRates(legacyRecipes, providerRecipes);
check('同拓扑旧 recipe 会被 Bundle 系数替换', replaced === 1
  && legacyRecipes[0].rates['empty-node'] === -66.66666666666667
  && legacyRecipes[0].rates['full-node'] === 66.66666666666667);
check('替换净系数时同步原生双向流量', legacyRecipes[0].materialFlows?.['empty-node'].input === 66.66666666666667
  && legacyRecipes[0].materialFlows?.['empty-node'].output === 0
  && legacyRecipes[0].materialFlows?.['full-node'].input === 0
  && legacyRecipes[0].materialFlows?.['full-node'].output === 66.66666666666667);

const ambiguous = [providerRecipes[0], {
  ...providerRecipes[0],
  recipeKey: 'different-value',
  rates: { 'empty-node': -10, 'full-node': 10 },
  materialFlows: { 'empty-node': { input: 10, output: 0 }, 'full-node': { input: 0, output: 10 } },
}];
const preserved = [{ rates: { 'empty-node': -7, 'full-node': 7 } }];
check('同拓扑存在不同 Provider 系数时不会猜测', applyProviderRecipeRates(preserved, ambiguous) === 0
  && preserved[0].rates['empty-node'] === -7);

const pumpData: ProcessNodeData = {
  kind: 'process',
  processId: 'b:LiquidPump:flow:Water',
  recipeIds: ['b:LiquidPump:flow:Water'],
};
const sharedPump = projectProcessNodeProviderRecipes(pumpData, (port) => (
  port.materialId === 'Water' ? 'shared-water' : undefined
));
check('液泵同材同节点净零时仍保留 10000 输入与 10000 输出', sharedPump.length === 1
  && sharedPump[0].rates['shared-water'] === 0
  && sharedPump[0].materialFlows['shared-water']?.input === 10000
  && sharedPump[0].materialFlows['shared-water']?.output === 10000, sharedPump);
check('同材进出的源系数先按两侧重放，再精确相减成零',
  sharedPump[0].exactRates?.['shared-water'] != null
    && compareRational(sharedPump[0].exactRates['shared-water'], rationalFromIntegers(0n)!) === 0);
const splitPump = projectProcessNodeProviderRecipes(pumpData, (port) => (
  port.materialId === 'Water' ? `${port.direction}-water` : undefined
));
check('同材不同节点分别保留原始流量，不跨库存抵消', splitPump[0].rates['input-water'] === -10000
  && splitPump[0].rates['output-water'] === 10000
  && splitPump[0].materialFlows['input-water']?.output === 0
  && splitPump[0].materialFlows['output-water']?.input === 0);

const grossRecipe = (key: string, input: number, output: number): ProviderRecipeRateProjection => ({
  providerId: 'projection-check',
  providerVersion: 1,
  recipeKey: key,
  rates: { 'shared-water': output - input },
  materialFlows: { 'shared-water': { input, output } },
});
const fiveOutThreeIn = grossRecipe('five-out-three-in', 3, 5);
const tenOutEightIn = grossRecipe('ten-out-eight-in', 8, 10);
const singleGross: LegacyRecipe[] = [{ rates: { 'shared-water': -999 } }];
check('同材输出 5 输入 3 的原生覆盖保留两侧，净系数仅为 2',
  applyProviderRecipeRates(singleGross, [fiveOutThreeIn]) === 1
  && singleGross[0].rates['shared-water'] === 2
  && singleGross[0].materialFlows?.['shared-water'].input === 3
  && singleGross[0].materialFlows?.['shared-water'].output === 5);
const unknownGross: LegacyRecipe[] = [{ rates: { 'shared-water': 2 } }];
check('净额和优先级相同但双向流量不同，缺少原配方流量时保持歧义',
  applyProviderRecipeRates(unknownGross, [fiveOutThreeIn, tenOutEightIn]) === 0
  && unknownGross[0].materialFlows == null);
const selectedGross: LegacyRecipe[] = [fiveOutThreeIn, tenOutEightIn].map((recipe) => ({
  rates: { ...recipe.rates },
  materialFlows: Object.fromEntries(Object.entries(recipe.materialFlows)
    .map(([nodeId, flow]) => [nodeId, { ...flow }])),
}));
check('多配方覆盖按原始双向流量分别匹配，不能合成一个净额配方',
  applyProviderRecipeRates(selectedGross, [tenOutEightIn, fiveOutThreeIn]) === 2
  && selectedGross[0].materialFlows?.['shared-water'].input === 3
  && selectedGross[0].materialFlows?.['shared-water'].output === 5
  && selectedGross[1].materialFlows?.['shared-water'].input === 8
  && selectedGross[1].materialFlows?.['shared-water'].output === 10);
selectedGross[0].materialFlows!['shared-water'].input = 99;
check('覆盖后的方向系数不共享 Provider 或其他配方的可变对象',
  fiveOutThreeIn.materialFlows['shared-water'].input === 3
  && selectedGross[1].materialFlows?.['shared-water'].input === 8);

const netZeroVariants = [grossRecipe('small-loop', 3, 3), grossRecipe('large-loop', 5, 5)];
const unknownZero: LegacyRecipe[] = [{ rates: { 'shared-water': 0 } }];
const knownZero: LegacyRecipe[] = [{
  rates: { 'shared-water': 0 },
  materialFlows: { 'shared-water': { input: 5, output: 5 } },
}];
check('净零的双向配方也不可仅按空净拓扑合并',
  applyProviderRecipeRates(unknownZero, netZeroVariants) === 0
  && applyProviderRecipeRates(knownZero, netZeroVariants) === 1
  && knownZero[0].materialFlows?.['shared-water'].input === 5
  && knownZero[0].materialFlows?.['shared-water'].output === 5);

const exactGross = { ...fiveOutThreeIn, exactRates: { 'shared-water': rationalFromIntegers(2n)! } };
const copiedExact: LegacyRecipe[] = [{ rates: { 'shared-water': 2 } }];
check('配方覆盖同步源证明，不能保留旧系数证明或与提供者共享可变对象',
  applyProviderRecipeRates(copiedExact, [exactGross]) === 1
    && copiedExact[0].exactRates?.['shared-water']?.numerator === '2'
    && copiedExact[0].exactRates?.['shared-water'] !== exactGross.exactRates['shared-water']);
check('替换成无来源配方时清除旧证明，不能把原有 metadata 移植给新值',
  applyProviderRecipeRates(copiedExact, [fiveOutThreeIn]) === 1 && copiedExact[0].exactRates == null);
const microDifferentSource = {
  ...fiveOutThreeIn,
  exactRates: { 'shared-water': rationalFromIntegers((2n << 50n) + 1n, 1n << 50n)! },
};
const exactAmbiguity: LegacyRecipe[] = [{ rates: { 'shared-water': 7 } }];
check('浮点净额近似相同但源有理式不同的候选保持歧义',
  applyProviderRecipeRates(exactAmbiguity, [exactGross, microDifferentSource]) === 0
    && exactAmbiguity[0].rates['shared-water'] === 7);

if (failures > 0) process.exit(1);
console.log('\nProvider 求解器投影检查全部通过 ✅');
