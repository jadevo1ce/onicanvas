// Unified edge explanation contract: node --import tsx src/explain/runtime/edgeExplanation.check.ts
import type { Edge } from '@xyflow/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EdgeInspectorPanel } from '../../components/detail/EdgeInspectorPanel';
import { DEFAULT_CRITTER_CONFIG } from '../../data/critterModel';
import { i18n, initializeI18n } from '../../i18n';
import type { MaterialNodeData } from '../../types';
import { useStore, type AppNode } from '../../store';
import { resolveEdgeExplanation } from './resolveEdgeExplanation';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown) {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
}

const state = () => useStore.getState();
const materialIdOf = (nodeId: string): string | undefined => {
  const node = state().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const edgeFor = (processNodeId: string, materialId: string, direction: 'input' | 'output'): Edge => {
  const edge = state().edges.find((candidate) => direction === 'input'
    ? candidate.target === processNodeId && materialIdOf(candidate.source) === materialId
    : candidate.source === processNodeId && materialIdOf(candidate.target) === materialId);
  if (!edge) throw new Error(`Missing ${direction} edge ${materialId}`);
  return edge;
};
const resolve = (edgeId: string) => resolveEdgeExplanation({
  nodes: state().nodes,
  edges: state().edges,
  solveTrace: state().solveTrace,
  ref: { edgeId },
});

await initializeI18n();
await i18n.changeLanguage('zh-CN');

state().resetCanvas();
const critterId = state().addProcessNode('c:Squirrel:ForestTree', { x: 0, y: 0 });
state().setCritterConfig(critterId, { ...DEFAULT_CRITTER_CONFIG, happiness: 5 });
const eggEdge = edgeFor(critterId, 'SquirrelEgg', 'output');
useStore.setState({
  nodes: state().nodes.map((node) => node.id === critterId ? { ...node, selected: true } : node),
});
state().inspectEdge({ edgeId: eggEdge.id });
check('选中边会取消节点选中',
  state().inspectedEdge?.edgeId === eggEdge.id && state().nodes.every((node) => !node.selected));
state().onNodesChange([{ id: critterId, type: 'select', selected: true }]);
check('重新选中节点会取消边选中',
  state().inspectedEdge == null && state().nodes.some((node) => node.id === critterId && node.selected));
const egg = resolve(eggEdge.id);
check('树鼠蛋命中 Provider 原生公式', egg.status === 'resolved'
  && egg.coverage.level === 'full'
  && egg.coverage.mode === 'native'
  && egg.evidence.kind === 'formula'
  && egg.evidence.document.title === '树鼠蛋产出率', egg);
check('树鼠蛋使用玩家单位而不是内部质量系数', egg.evidence.kind === 'formula'
  && egg.evidence.valueLabel.includes('个/周期·只'), egg.evidence);
const squirrelMeat = resolve(edgeFor(critterId, 'Meat', 'output').id);
check('树鼠肉产出由换代与掉落量的原生公式解释',
  squirrelMeat.status === 'resolved'
  && squirrelMeat.coverage.level === 'full'
  && squirrelMeat.coverage.mode === 'native'
  && squirrelMeat.evidence.kind === 'formula'
  && squirrelMeat.evidence.document.title === '肉产出量'
  && squirrelMeat.evidence.document.steps.some((step) => step.title.includes('肉产出每秒质量流'))
  && squirrelMeat.evidence.document.facts.some((fact) => fact.label === '每只小动物的死亡掉落量')
  && squirrelMeat.evidence.document.facts.some((fact) => fact.label === '实际完整换代周期'),
  squirrelMeat);
check('统一结果保留边的展示信息', egg.presentation.route.includes('→')
  && egg.presentation.sourceIcon.length > 0
  && egg.presentation.targetIcon.length > 0, egg.presentation);
const eggEvidenceRef = (eggEdge.data as { calculationEvidence?: { providerVersion: number } } | undefined)?.calculationEvidence;
if (!eggEvidenceRef) throw new Error('Missing stored egg evidence ref');
const staleEggEdge: Edge = {
  ...eggEdge,
  data: {
    ...(eggEdge.data as object),
    calculationEvidence: { ...eggEvidenceRef, providerVersion: eggEvidenceRef.providerVersion + 1 },
  },
};
const staleFormula = resolveEdgeExplanation({
  nodes: state().nodes,
  edges: state().edges.map((candidate) => candidate.id === staleEggEdge.id ? staleEggEdge : candidate),
  ref: { edgeId: staleEggEdge.id },
});
check('持久化 Provider 版本不匹配时明确显示公式引用 stale', staleFormula.status === 'stale'
  && staleFormula.evidence.kind === 'unavailable'
  && staleFormula.evidence.title === '公式引用已失效'
  && !staleFormula.evidence.summary.includes(String(eggEvidenceRef.providerVersion)), staleFormula);
const foldedCritter: AppNode = {
  id: 'provider-check-fold',
  type: 'foldnode',
  position: { x: 0, y: 0 },
  data: {
    kind: 'group',
    name: '树鼠模块',
    subgraph: { nodes: state().nodes, edges: state().edges, boundaryNodeIds: [] },
  },
};
const foldedEgg = resolveEdgeExplanation({
  nodes: [foldedCritter],
  edges: [],
  ref: { edgeId: eggEdge.id, groupPath: [foldedCritter.id] },
});
check('折叠图使用定位后的节点求值 Provider', foldedEgg.evidence.kind === 'formula'
  && foldedEgg.coverage.mode === 'native', foldedEgg);

state().resetCanvas();
const testDriverId = state().addTestDriverNode({ x: 240, y: 0 });
const testDriverNode = state().nodes.find((node) => node.id === testDriverId);
const testInputPort = testDriverNode?.data.kind === 'process'
  ? testDriverNode.data.testDriver?.ports.find((port) => port.direction === 'input')
  : undefined;
if (!testInputPort) throw new Error('Missing test-driver input port');
let testInputEdge = state().edges.find((edge) => edge.target === testDriverId
  && (edge.data as { testPort?: { id?: string } } | undefined)?.testPort?.id === testInputPort.id);
if (!testInputEdge) throw new Error('Missing test-driver input edge');
state().setTestMaterialName(testInputEdge.source, 'A');
state().setTestDriverName(testDriverId, '2 A → 3 B');
state().setTestDriverPortAmount(testDriverId, testInputPort.id, 2);
testInputEdge = state().edges.find((edge) => edge.target === testDriverId
  && (edge.data as { testPort?: { id?: string } } | undefined)?.testPort?.id === testInputPort.id);
if (!testInputEdge) throw new Error('Missing updated test-driver input edge');
const testInput = resolve(testInputEdge.id);
check('测试驱动边即使没有静态 Provider 也优先使用端口原生公式',
  testInput.status === 'resolved'
  && testInput.coverage.level === 'full'
  && testInput.coverage.mode === 'native'
  && testInput.presentation.route === 'A → 2 A → 3 B'
  && testInput.evidence.kind === 'formula'
  && testInput.evidence.provenance === 'native'
  && testInput.evidence.document.title.includes('A输入量')
  && testInput.evidence.document.facts.some((item) => item.sourceLabel === '测试驱动端口设置'),
  testInput);
const missingTestPortEdge: Edge = {
  ...testInputEdge,
  id: `${testInputEdge.id}:missing-test-port`,
  data: { ...(testInputEdge.data as object), testPort: { id: 'missing-test-port' } },
};
const missingTestPort = resolveEdgeExplanation({
  nodes: state().nodes,
  edges: [...state().edges, missingTestPortEdge],
  ref: { edgeId: missingTestPortEdge.id },
});
check('失效测试端口引用不会被原生公式门禁误提升',
  missingTestPort.coverage.mode !== 'native'
  && missingTestPort.evidence.provenance !== 'native',
  missingTestPort);

state().resetCanvas();
const electrolyzerId = state().addProcessNode('b:Electrolyzer#0', { x: 0, y: 0 });
state().addRecipeToProcess(electrolyzerId, 'b:Electrolyzer#0');
const oxygen = resolve(edgeFor(electrolyzerId, 'Oxygen', 'output').id);
check('固定配方通过单位投影公式返回', oxygen.evidence.kind === 'formula'
  && oxygen.evidence.provenance === 'native'
  && oxygen.coverage.level === 'full'
  && oxygen.coverage.mode === 'native'
  && oxygen.status === 'resolved', oxygen);
check('边上展示玩家单位且链路保留游戏原始事实', oxygen.evidence.kind === 'formula'
  && oxygen.evidence.valueLabel.includes('kg/周期·台')
  && oxygen.evidence.document.facts.some((item) => item.sourceLabel === '游戏数据'), oxygen.evidence);
const directMarkup = renderToStaticMarkup(createElement(EdgeInspectorPanel, {
  explanation: oxygen,
  onClose() {},
}));
check('固定配方 UI 展示完整换算链和游戏数据', directMarkup.includes('氧气每周期输出量')
  && directMarkup.includes('氧气基础输出速率')
  && directMarkup.includes('游戏数据')
  && directMarkup.includes('kg/周期·台'), directMarkup);

state().resetCanvas();
const thermalTransitionId = state().addProcessNode('t:Water>Steam', { x: 0, y: 0 });
state().setTransitionConfig(thermalTransitionId, { heatMode: 'normal' });
const thermalPendingEdge = state().edges.find((edge) => (
  (edge.data as { thermalPending?: boolean } | undefined)?.thermalPending === true
));
if (!thermalPendingEdge) throw new Error('Missing pending thermal edge');
const thermalPending = resolve(thermalPendingEdge.id);
check('待求热量边保留原生公式，不把占位 0 当作固定配方',
  thermalPending.status === 'partial'
  && thermalPending.coverage.level === 'partial'
  && thermalPending.coverage.mode === 'native'
  && thermalPending.evidence.kind === 'formula'
  && thermalPending.evidence.valueLabel.includes('待求')
  && thermalPending.evidence.document.steps.some((step) => step.title.includes('相变所需热量')),
  thermalPending);

state().resetCanvas();
const generatorId = state().addProcessNode('b:HydrogenGenerator#0', { x: 0, y: 0 });
state().setGeneratorTuneConfig(generatorId, {
  enabled: true,
  tunerMachinery: 4,
  installerLit: true,
});
const tuneEdge = edgeFor(generatorId, 'PowerStationTools', 'input');
const tune = resolve(tuneEdge.id);
check('发电机动态维护边由统一 Provider 公式解释，不能绕过门禁',
  tune.status === 'resolved'
  && tune.coverage.level === 'full'
  && tune.coverage.mode === 'native'
  && tune.evidence.kind === 'formula'
  && tune.evidence.provenance === 'native'
  && tune.evidence.document.title === '微芯片每周期维护消耗'
  && tune.evidence.document.steps.some((step) => step.title === '两次芯片安装的间隔')
  && tune.evidence.document.facts.some((item) => item.label === '每枚微芯片质量'),
  tune);

state().resetCanvas();
const puftId = state().addProcessNode('c:Puft:ContaminatedOxygen', { x: 0, y: 0 });
state().setCritterConfig(puftId, { ...DEFAULT_CRITTER_CONFIG });
const puftEgg = resolve(edgeFor(puftId, 'PuftEgg', 'input').id);
check('飞鱼贵族邻接蛋路由已进入统一 Provider 原生公式', puftEgg.evidence.kind === 'formula'
  && puftEgg.evidence.provenance === 'native'
  && puftEgg.coverage.level === 'full'
  && puftEgg.coverage.mode === 'native', puftEgg);

state().resetCanvas();
const oxygenId = state().addMaterialNode('Oxygen', { x: 0, y: 0 });
state().addBareDriver(oxygenId, 'b:Electrolyzer#0', 'source');
const pendingEdge = state().edges.find((edge) => (edge.data as { pending?: boolean } | undefined)?.pending);
if (!pendingEdge) throw new Error('Missing pending edge');
const pending = resolve(pendingEdge.id);
check('缺少配置被客观标为 missing', pending.status === 'missing'
  && pending.coverage.level === 'missing'
  && pending.coverage.mode === 'adapter', pending);

state().resetCanvas();
const stale = resolveEdgeExplanation({
  nodes: state().nodes,
  edges: state().edges,
  solveTrace: state().solveTrace,
  ref: { edgeId: 'edge-that-no-longer-exists' },
});
check('失效引用作为 stale 值返回', stale.status === 'stale'
  && stale.evidence.kind === 'unavailable'
  && stale.evidence.state === 'stale'
  && stale.coverage.mode === 'none', stale);
check('失效文案不泄露内部边 ID', stale.evidence.kind === 'unavailable'
  && !stale.evidence.summary.includes('edge-that-no-longer-exists'), stale.evidence);

await i18n.changeLanguage('en');
const englishStale = resolveEdgeExplanation({
  nodes: state().nodes,
  edges: state().edges,
  solveTrace: state().solveTrace,
  ref: { edgeId: 'edge-that-no-longer-exists' },
});
check('英文模式本地化失效引用的标题、摘要与路由', englishStale.evidence.kind === 'unavailable'
  && englishStale.evidence.title === 'Connection No Longer Available'
  && englishStale.evidence.summary === 'This connection no longer exists.'
  && englishStale.presentation.route === 'Original Connection → No Longer Available', englishStale);
await i18n.changeLanguage('zh-CN');

state().resetCanvas();
if (failures > 0) process.exit(1);
console.log('\n统一边解释入口检查全部通过 ✅');
