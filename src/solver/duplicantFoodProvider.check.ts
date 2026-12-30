// Standard duplicant food parity across Provider -> canvas edge -> linear solver:
// node --import tsx src/solver/duplicantFoodProvider.check.ts
import type { Edge } from '@xyflow/react';
import { resolveGraphPortEvidence } from '../calculation/integration/graphEvidence';
import { DUPLICANT_CALCULATION_PROVIDER_VERSION } from '../calculation/providers/duplicant';
import { foodCaloriesPerKgOf } from '../data/database';
import { DEFAULT_DUPLICANT_FOOD_ID, foodRateGs, processById } from '../data/processes';
import { useStore } from '../store';
import type { MaterialNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';

const state = () => useStore.getState();
let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number | undefined, right: number): boolean {
  if (left == null) return false;
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

function materialId(nodeId: string): string | undefined {
  const node = state().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
}

function inputEdge(processNodeId: string, wantedMaterialId: string): Edge | undefined {
  return state().edges.find((edge) => edge.target === processNodeId && materialId(edge.source) === wantedMaterialId);
}

function inputMaterials(processNodeId: string): string[] {
  return state().edges
    .filter((edge) => edge.target === processNodeId)
    .map((edge) => materialId(edge.source))
    .filter((value): value is string => value != null)
    .sort();
}

function linearInputRate(processNodeId: string, wantedMaterialId: string): number | undefined {
  const materialNodeId = state().nodes.find((node) => (
    node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === wantedMaterialId
    && state().edges.some((edge) => edge.source === node.id && edge.target === processNodeId)
  ))?.id;
  if (!materialNodeId) return undefined;
  const linear = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
  const driver = linear.graph.drivers.find((candidate) => candidate.id === processNodeId);
  const recipe = driver?.recipes.find((candidate) => candidate.id === `${processNodeId}:duplicant`);
  const signed = recipe?.rates[materialNodeId];
  return signed == null ? undefined : -signed;
}

const duplicantProcess = processById.get('d:standard');
if (!duplicantProcess) throw new Error('Missing standard duplicant process');
const quicheDensity = foodCaloriesPerKgOf('Quiche') ?? 0;
const defaultFoodDensity = foodCaloriesPerKgOf(DEFAULT_DUPLICANT_FOOD_ID) ?? 0;
const defaultFoodRate = foodRateGs(1000, defaultFoodDensity);
const defaultQuicheRate = foodRateGs(1000, quicheDensity);
const bottomlessQuicheRate = foodRateGs(2000, quicheDensity);

state().resetCanvas();
const duplicantId = state().addProcessNode(duplicantProcess.id, { x: 0, y: 0 });
check('新复制人默认直接使用冰霜汉堡且不生成抽象 Food',
  near((inputEdge(duplicantId, DEFAULT_DUPLICANT_FOOD_ID)?.data as { rate?: number } | undefined)?.rate, defaultFoodRate)
  && !inputMaterials(duplicantId).includes('Food')
  && !state().nodes.some((node) => node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === 'Food'),
  inputMaterials(duplicantId));

state().setProcessFood(duplicantId, 'Quiche');
let quicheEdge = inputEdge(duplicantId, 'Quiche');
check('选择蘑菇乳蛋饼后画布用所选食物替换默认汉堡', !!quicheEdge
  && !inputEdge(duplicantId, 'Food')
  && !inputEdge(duplicantId, DEFAULT_DUPLICANT_FOOD_ID)
  && inputMaterials(duplicantId).filter((id) => id === 'Quiche').length === 1, inputMaterials(duplicantId));
check('默认难度实际食物边来自 1000÷6400 质量流',
  near((quicheEdge?.data as { rate?: number } | undefined)?.rate, defaultQuicheRate), quicheEdge?.data);
check('只有一种食物时不添加 max 替代语义',
  (quicheEdge?.data as { maxAlternative?: boolean } | undefined)?.maxAlternative === false,
  quicheEdge?.data);

state().setDuplicantCalories(duplicantId, 'bottomless');
quicheEdge = inputEdge(duplicantId, 'Quiche');
const quicheResolution = quicheEdge
  ? resolveGraphPortEvidence(state().nodes, quicheEdge)
  : undefined;
check('无底胃会直接更新实际食物边而非隐藏的 Food 边', !!quicheEdge
  && !inputEdge(duplicantId, 'Food')
  && near((quicheEdge.data as { rate?: number } | undefined)?.rate, bottomlessQuicheRate), quicheEdge?.data);
check(`实际食物边绑定 duplicant@${DUPLICANT_CALCULATION_PROVIDER_VERSION} 的 full/native 公式`, !!quicheResolution?.ok
  && quicheResolution.bundle.providerId === 'duplicant'
  && quicheResolution.bundle.providerVersion === DUPLICANT_CALCULATION_PROVIDER_VERSION
  && quicheResolution.port.materialId === 'Quiche'
  && quicheResolution.port.solverCoefficient.exact.kind === 'quantity'
  && near(quicheResolution.port.solverCoefficient.exact.value, bottomlessQuicheRate)
  && quicheResolution.port.playerValue.display.kind === 'quantity'
  && near(quicheResolution.port.playerValue.display.value, 2000), quicheResolution);
check('solver 消费同一 Bundle 的 Quiche 系数且没有二次倍率',
  near(linearInputRate(duplicantId, 'Quiche'), bottomlessQuicheRate), {
    expected: bottomlessQuicheRate,
    actual: linearInputRate(duplicantId, 'Quiche'),
  });

state().setDuplicantConfig(duplicantId, { wasteMode: 'pee' });
check('修改卫生配置不会把实际食物退回默认汉堡或抽象 Food',
  near((inputEdge(duplicantId, 'Quiche')?.data as { rate?: number } | undefined)?.rate, bottomlessQuicheRate)
  && !inputEdge(duplicantId, DEFAULT_DUPLICANT_FOOD_ID)
  && !inputEdge(duplicantId, 'Food'), inputMaterials(duplicantId));

state().setProcessFood(duplicantId, undefined);
let linear = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
let driver = linear.graph.drivers.find((candidate) => candidate.id === duplicantId);
check('移除最后一种食物后保留空列表并移除食物孤立节点',
  !inputEdge(duplicantId, DEFAULT_DUPLICANT_FOOD_ID)
  && !inputEdge(duplicantId, 'Quiche')
  && !inputEdge(duplicantId, 'Food')
  && inputMaterials(duplicantId).includes('Oxygen')
  && !state().nodes.some((node) => node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === 'Quiche'), {
    inputs: inputMaterials(duplicantId),
    foodIds: (state().nodes.find((node) => node.id === duplicantId)?.data as { foodIds?: string[] } | undefined)?.foodIds,
  });
check('无食物时仍保留一条不含食物的复制人公共需求配方',
  driver?.recipes.length === 1
  && driver.recipes[0]?.id === `${duplicantId}:duplicant`
  && linearInputRate(duplicantId, DEFAULT_DUPLICANT_FOOD_ID) == null,
  driver?.recipes);

state().setProcessFoods(duplicantId, ['Quiche', 'CookedMeat']);
linear = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
driver = linear.graph.drivers.find((candidate) => candidate.id === duplicantId);
check('多选食物直接替换默认食物，且不产生重复输入',
  inputMaterials(duplicantId).filter((id) => id === 'Quiche').length === 1
  && inputMaterials(duplicantId).filter((id) => id === 'CookedMeat').length === 1
  && !inputEdge(duplicantId, DEFAULT_DUPLICANT_FOOD_ID)
  && !inputEdge(duplicantId, 'Food'), inputMaterials(duplicantId));
check('多种食物的每条输入边都标记为 max 替代上限',
  ['Quiche', 'CookedMeat'].every((foodId) => (
    (inputEdge(duplicantId, foodId)?.data as { maxAlternative?: boolean } | undefined)?.maxAlternative === true
  )), state().edges.filter((edge) => edge.target === duplicantId).map((edge) => edge.data));
check('每种食物投影为一条替代配方，选择顺序即严格递减优先级',
  driver?.recipes.length === 2
  && driver.recipes[0]?.id.endsWith('/Quiche')
  && driver.recipes[1]?.id.endsWith('/CookedMeat')
  && driver.recipes[0]?.priority === 9
  && driver.recipes[1]?.priority === 8,
  driver?.recipes.map((recipe) => ({ id: recipe.id, priority: recipe.priority })));
const oxygenNodeId = state().nodes.find((node) => (
  node.data.kind === 'material'
  && (node.data as MaterialNodeData).materialId === 'Oxygen'
  && state().edges.some((edge) => edge.source === node.id && edge.target === duplicantId)
))?.id;
check('氧气等公共需求进入每条食物配方，总人数按 Σscale 统一计算',
  (!!oxygenNodeId && driver?.recipes.every((recipe) => (recipe.rates[oxygenNodeId] ?? 0) < 0)) === true,
  driver?.recipes.map((recipe) => recipe.rates[oxygenNodeId ?? '']));

state().setProcessFoods(duplicantId, ['CookedMeat', 'Quiche']);
linear = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
driver = linear.graph.drivers.find((candidate) => candidate.id === duplicantId);
check('重排后 solver 优先级与面板顺序同步',
  driver?.recipes[0]?.id.endsWith('/CookedMeat') === true
  && driver.recipes[0]?.priority === 9
  && driver.recipes[1]?.id.endsWith('/Quiche')
  && driver.recipes[1]?.priority === 8,
  driver?.recipes.map((recipe) => ({ id: recipe.id, priority: recipe.priority })));

state().resetCanvas();
console.log(failures === 0
  ? '\n复制人食物 Provider → 画布 → solver 一致性检查全部通过 ✅'
  : `\n${failures} 项失败 ❌`);
if (failures > 0) process.exit(1);
