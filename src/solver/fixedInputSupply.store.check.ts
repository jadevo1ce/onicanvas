// 固定输入从画布模型到求解/诊断的端到端回归。
import { presentDiagnostic } from '../diagnostics/presentDiagnostic';
import { useStore } from '../store';
import type { MaterialNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';

const state = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const materialNode = (materialId: string) => state().nodes.find((node) =>
  node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === materialId);

state().resetCanvas();
const waterOnly = state().addMaterialNode('Water', { x: 0, y: 0 });
state().setExternalPort(waterOnly, { mode: 'pin', value: -1000 });
const bridgeBoundary = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true }).graph.boundaries
  .find((boundary) => boundary.material === waterOnly);
check('画布固定输入映射为显式 maxImport + maximizeImport + 只进不出',
  bridgeBoundary?.maxImport === 1000
  && bridgeBoundary.maximizeImport === true
  && bridgeBoundary.importOnly === true
  && bridgeBoundary.fixedValue == null,
  bridgeBoundary);
check('没有消费者时不伪造额外流程，也不制造阻塞冲突', state().conflict == null);
const unusedDiagnostic = state().diagnostics.find((diagnostic) => diagnostic.code === 'solver.input-underutilized');
check('无法消费的固定输入不再静默修正为 0，但只保留非阻塞信息',
  unusedDiagnostic?.blocking === false
  && unusedDiagnostic.severity === 'info'
  && unusedDiagnostic.evidence.some((evidence) => evidence.kind === 'supply-utilization'
    && evidence.target === 1000 && Math.abs(evidence.actual) < 1e-6),
  unusedDiagnostic);
const unusedPresentation = unusedDiagnostic ? presentDiagnostic(unusedDiagnostic, state().nodes) : undefined;
check('利用不足文案同时说明可用量、最大使用量与约束原因',
  !!unusedPresentation
  && unusedPresentation.title.includes('未能用满')
  && unusedPresentation.detail.includes('最多使用')
  && unusedPresentation.detail.includes('物料平衡'),
  unusedPresentation);

// 电解器没有固定输出需求，旧主目标会选择 0；新固定输入目标必须主动拉起过程并用满水。
state().resetCanvas();
const oxygen = state().addMaterialNode('Oxygen', { x: 600, y: 0 });
state().addSourceProcess(oxygen, 'b:Electrolyzer#0');
const water = materialNode('Water');
check('电解器自动建立水输入节点', !!water);
if (water) state().setExternalPort(water.id, { mode: 'pin', value: -1000 });
const electrolyzer = state().nodes.find((node) => node.data.kind === 'process');
const count = electrolyzer?.data.kind === 'process' ? electrolyzer.data.count : undefined;
check('没有输出需求时，固定水输入仍主动拉起电解器', (count ?? 0) > 0, count);
check('可完全消费时不产生利用不足诊断',
  !state().diagnostics.some((diagnostic) => diagnostic.code === 'solver.input-underutilized'),
  state().diagnostics);
check('固定输入不会转化成求解冲突', state().conflict == null, state().conflict);

console.log(failures === 0 ? '\n固定输入端到端回归全部通过 ✅' : `\n固定输入端到端回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
