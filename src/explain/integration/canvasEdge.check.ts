import { useStore } from '../../store';
import { DEFAULT_CRITTER_CONFIG } from '../../data/critterModel';
import { flowDisplayValue } from '../../data/database';
import { buildCanvasEdgeCoverageReport, explainCanvasEdge } from './canvasEdge';

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}

function resetCanvas() {
  useStore.setState({
    nodes: [], edges: [], moduleLabels: {}, balance: [], poolBalance: [], poolPorts: [],
    conflict: null, undetermined: [], notice: null, historyPast: [], historyFuture: [],
  });
}

const materialIdOf = (nodeId: string): string | undefined => {
  const node = useStore.getState().nodes.find((item) => item.id === nodeId);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};

resetCanvas();
const critterId = useStore.getState().addProcessNode('c:SquirrelHug:ForestTree', { x: 0, y: 0 });
useStore.getState().setCritterConfig(critterId, { ...DEFAULT_CRITTER_CONFIG });
let state = useStore.getState();
let meatEdge = state.edges.find((edge) => (
  edge.source === critterId
  && materialIdOf(edge.target) === 'Meat'
));
if (!meatEdge) throw new Error('Expected a real critter meat edge');
let meatExplanation = explainCanvasEdge(state.nodes, meatEdge, state.edges);
const meatRate = (meatEdge.data as { rate?: number })?.rate ?? 0;
check('真实肉边得到完整原生公式', meatExplanation.coverage.level === 'full'
  && meatExplanation.coverage.mode === 'native' && meatExplanation.evidenceKind === 'formula');
check('公式展示值与画布边标签一致', meatExplanation.valueLabel === `${flowDisplayValue('Meat', meatRate)} kcal/周期·只`
  && meatExplanation.valueLabel === (meatEdge.data as { label?: string })?.label);
check('肉边完整链路来自当前生命周期', meatExplanation.document?.steps.map((step) => step.title).join('|')
  === '实际占栏周期|死亡周转率|肉质量产出|肉产出量');
check('玩家文档不泄露内部指标和公式 ID', !!meatExplanation.markdown
  && !meatExplanation.markdown.includes('critter.') && !meatExplanation.markdown.includes('formula.'));

useStore.getState().setCritterConfig(critterId, { ...DEFAULT_CRITTER_CONFIG, replenish: 'baby' });
state = useStore.getState();
meatEdge = state.edges.find((edge) => (
  edge.source === critterId
  && materialIdOf(edge.target) === 'Meat'
));
if (!meatEdge) throw new Error('Expected the updated critter meat edge');
meatExplanation = explainCanvasEdge(state.nodes, meatEdge, state.edges);
check('修改补充方式后公式随真实模型更新', meatExplanation.document?.steps[0]?.exactResult.kind === 'quantity'
  && meatExplanation.document.steps[0].exactResult.value === 100
  && meatExplanation.valueLabel === (meatEdge.data as { label?: string })?.label);

resetCanvas();
const electrolyzerId = useStore.getState().addProcessNode('b:Electrolyzer#0', { x: 0, y: 0 });
useStore.getState().addRecipeToProcess(electrolyzerId, 'b:Electrolyzer#0');
state = useStore.getState();
const oxygenEdge = state.edges.find((edge) => (
  edge.source === electrolyzerId
  && materialIdOf(edge.target) === 'Oxygen'
));
if (!oxygenEdge) throw new Error('Expected a real electrolyzer oxygen edge');
const oxygenExplanation = explainCanvasEdge(state.nodes, oxygenEdge, state.edges);
check('未迁移的普通端口如实标为适配器部分证据', oxygenExplanation.coverage.level === 'partial'
  && oxygenExplanation.coverage.mode === 'adapter' && oxygenExplanation.evidenceKind === 'adapter');
check('普通端口保留画布当前标签', oxygenExplanation.valueLabel === (oxygenEdge.data as { label?: string })?.label);
check('普通端口明确列出缺失的上游推导', oxygenExplanation.missingMetricLabels.includes('端口数值的上游推导'));

const coverage = buildCanvasEdgeCoverageReport(state.nodes, state.edges);
check('真实画布的每条边都进入覆盖率目录', coverage.total === state.edges.length);
check('真实画布目录把现有适配边计入部分覆盖', coverage.byLevel.partial === state.edges.length);
check('真实画布目录没有手写边 ID 清单', coverage.entries.every((entry) => state.edges.some((edge) => edge.id === entry.edgeId)));

resetCanvas();
const oxygenMaterial = useStore.getState().addMaterialNode('Oxygen', { x: 0, y: 0 });
useStore.getState().addBareDriver(oxygenMaterial, 'b:Electrolyzer#0', 'source');
state = useStore.getState();
const pendingEdge = state.edges.find((edge) => (edge.data as { pending?: boolean })?.pending);
if (!pendingEdge) throw new Error('Expected a pending edge');
const pendingExplanation = explainCanvasEdge(state.nodes, pendingEdge, state.edges);
check('待配置边仍可查看但不会伪造公式', pendingExplanation.coverage.level === 'missing'
  && pendingExplanation.evidenceKind === 'none'
  && pendingExplanation.missingMetricLabels.includes('过程尚未配置'));

resetCanvas();
const testDriverId = useStore.getState().addTestDriverNode({ x: 240, y: 0 });
state = useStore.getState();
let testInputEdge = state.edges.find((edge) => edge.target === testDriverId
  && typeof (edge.data as { testPort?: { id?: unknown } } | undefined)?.testPort?.id === 'string');
if (!testInputEdge) throw new Error('Expected a real test-driver input edge');
const testMaterialNodeId = testInputEdge.source;
const testPortId = (testInputEdge.data as { testPort: { id: string } }).testPort.id;
useStore.getState().setTestMaterialName(testMaterialNodeId, '原料 A');
useStore.getState().setTestDriverName(testDriverId, '路线 A');
useStore.getState().setTestDriverPortAmount(testDriverId, testPortId, 2);
useStore.getState().setProcessCount(testDriverId, 3);
state = useStore.getState();
testInputEdge = state.edges.find((edge) => edge.target === testDriverId
  && (edge.data as { testPort?: { id?: string } } | undefined)?.testPort?.id === testPortId);
if (!testInputEdge) throw new Error('Expected the updated test-driver input edge');
const testExplanation = explainCanvasEdge(state.nodes, testInputEdge, state.edges);
check('测试边展示物质与驱动的自定义名称',
  testExplanation.presentation.routeLabel === '原料 A → 路线 A'
  && testExplanation.presentation.materialName === '原料 A');
check('测试驱动真实端口数量得到完整原生证据',
  testExplanation.coverage.level === 'full'
  && testExplanation.coverage.mode === 'native'
  && testExplanation.evidenceKind === 'formula'
  && testExplanation.valueLabel === (testInputEdge.data as { label?: string }).label
  && testExplanation.document?.title.includes('原料 A输入量') === true);

const staleTestEdge: typeof testInputEdge = {
  ...testInputEdge,
  id: `${testInputEdge.id}:stale`,
  data: { ...(testInputEdge.data as object), testPort: { id: 'missing-port' } },
};
const staleTestExplanation = explainCanvasEdge(state.nodes, staleTestEdge, [...state.edges, staleTestEdge]);
check('失效测试端口引用不会被提升为原生公式证据',
  staleTestExplanation.evidenceKind !== 'formula'
  && staleTestExplanation.coverage.mode === 'adapter');

if (failures > 0) process.exit(1);
console.log('\n真实画布边解释适配检查全部通过 ✅');
