// 结构化诊断端到端回归：
// ① 无平衡口的泥土→米虱木→腐烂物→堆肥闭环，给出经验证的循环断点；
// ② 泥土断点只允许输出且堆肥固定满载时，定位腐烂物供给不足并明确建议外部补入；
// ③ 固定边界比例冲突仍保留为固定供需目标不兼容。
import { useStore } from '../store';
import { processById } from '../data/processes';
import { presentDiagnostic } from '../diagnostics/presentDiagnostic';
import type { MaterialNodeData } from '../types';

const state = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const materialNode = (materialId: string) => state().nodes.find((node) =>
  node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === materialId);
const materialIdOf = (nodeId: string) => {
  const node = state().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const mergeMaterialCopies = (materialId: string) => {
  const copies = state().nodes.filter((node) =>
    node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === materialId);
  if (copies.length > 1) state().mergeMaterialNodes(copies[0].id, copies[1].id);
};

console.log('\n诊断① 无平衡口的闭环 → 精确循环断点');
state().resetCanvas();
const mealwoodProcess = [...processById.values()].find((process) =>
  process.kind === 'plant' && process.entityId === 'BasicSingleHarvestPlant')!;
const mealwoodId = state().addProcessNode(mealwoodProcess.id, { x: 0, y: 240 });
state().setPlantConfig(mealwoodId, { wild: false, mutation: 'rottenHeaps' });
state().setProcessCount(mealwoodId, 1);
const compostId = state().addProcessNode('b:Compost:RotPile', { x: 420, y: 0 });
state().addRecipeToProcess(compostId, 'b:Compost:RotPile');
mergeMaterialCopies('Dirt');
mergeMaterialCopies('RotPile');

const cycleDiagnostic = state().diagnostics[0];
const cycleRemedyMaterials = cycleDiagnostic?.remedies
  .filter((remedy) => remedy.action.kind === 'set-material-balance')
  .map((remedy) => materialIdOf((remedy.action as { materialNodeId: string }).materialNodeId))
  .sort();
check('闭合循环缺少平衡断点', cycleDiagnostic?.code === 'solver.cycle-needs-balance', cycleDiagnostic);
check('只建议泥土与腐烂物两个可行断点',
  JSON.stringify(cycleRemedyMaterials) === JSON.stringify(['Dirt', 'RotPile'].sort()),
  cycleRemedyMaterials);
check('所有循环断点均经过重新求解验证',
  cycleDiagnostic?.remedies.every((remedy) => remedy.verification === 'resolves') === true,
  cycleDiagnostic?.remedies);
const cyclePresentation = presentDiagnostic(cycleDiagnostic, state().nodes);
check('循环文案说明原因和操作',
  cyclePresentation.title === '循环无法自行平衡'
  && cyclePresentation.detail.includes('在循环中的产量和用量不匹配')
  && cyclePresentation.detail.includes('请选择一个外部补入点')
  && ['泥土', '腐烂物'].every((name) => cyclePresentation.detail.includes(name)
    && cyclePresentation.remedies.some((remedy) => remedy.label.includes(name) && remedy.label.includes('图外补入'))),
  cyclePresentation);

console.log('\n诊断② 已有泥土平衡 + 两台堆肥满载 → 腐烂物供给不足');
state().setExternalPort(materialNode('Dirt')!.id, { mode: 'balance' });
state().setProcessCount(compostId, 2);
const shortageDiagnostic = state().diagnostics[0];
const balanceEvidence = shortageDiagnostic?.evidence.find((evidence) => evidence.kind === 'material-balance');
const shortageRemedies = shortageDiagnostic?.remedies.map((remedy) => remedy.action);
check('不再误报循环，分类为物料供给不足',
  shortageDiagnostic?.code === 'solver.material-shortage',
  shortageDiagnostic);
check('失衡物质精确定位为腐烂物',
  balanceEvidence?.kind === 'material-balance'
  && materialIdOf(balanceEvidence.materialNodeId) === 'RotPile'
  && balanceEvidence.supply < balanceEvidence.demand
  && balanceEvidence.externalFlow > 0,
  balanceEvidence);
check('第一建议明确允许腐烂物外部补入',
  shortageRemedies?.[0]?.kind === 'set-material-balance'
  && shortageRemedies[0].direction === 'input'
  && materialIdOf(shortageRemedies[0].materialNodeId) === 'RotPile',
  shortageRemedies);
check('只建议腐烂物设平衡，不重复建议已平衡的泥土',
  shortageRemedies?.some((action) => action.kind === 'set-material-balance' && materialIdOf(action.materialNodeId) === 'RotPile') === true
  && shortageRemedies?.some((action) => action.kind === 'set-material-balance' && materialIdOf(action.materialNodeId) === 'Dirt') === false,
  shortageRemedies);
const shortagePresentation = presentDiagnostic(shortageDiagnostic, state().nodes);
check('供给不足文案展示供给、需求和明确补入方案',
  shortagePresentation.title.includes('腐烂物供给不足')
  && shortagePresentation.detail.includes('供给')
  && shortagePresentation.detail.includes('需求')
  && shortagePresentation.remedies[0]?.label.includes('图外补入'),
  shortagePresentation);
check('解决方案按钮不提前展示计算数值',
  shortagePresentation.remedies.every((remedy) =>
    !remedy.label.includes('实际负载')
    && !remedy.label.includes('预计')
    && !remedy.label.includes('至少')),
  shortagePresentation.remedies);

const rotPileBalanceRemedy = shortageDiagnostic?.remedies.find((remedy) =>
  remedy.action.kind === 'set-material-balance'
  && materialIdOf(remedy.action.materialNodeId) === 'RotPile');
const historyBeforeRemedy = state().historyPast.length;
const remedyApplied = rotPileBalanceRemedy
  ? state().applyDiagnosticRemedy(shortageDiagnostic.id, rotPileBalanceRemedy.id)
  : false;
check('一键解决方案成功应用', remedyApplied === true);
check('一键方案作为单次操作进入撤销历史', state().historyPast.length === historyBeforeRemedy + 1);
check('应用建议后冲突消失', state().diagnostics.length === 0 && state().conflict == null, state().diagnostics);

console.log('\n诊断③ 两个固定边界比例不容 → 固定供需目标不兼容');
state().resetCanvas();
const oxygenId = state().addMaterialNode('Oxygen', { x: 0, y: 0 });
state().addSourceProcess(oxygenId, 'b:Electrolyzer#0');
state().setExternalPort(materialNode('Water')!.id, { mode: 'pin', value: -1000 });
state().setExternalPort(materialNode('Oxygen')!.id, { mode: 'pin', value: 1000 });
const targetDiagnostic = state().diagnostics[0];
const targetPresentation = presentDiagnostic(targetDiagnostic, state().nodes);
check('分类为固定供需目标不兼容',
  targetDiagnostic?.code === 'solver.fixed-targets-incompatible',
  targetDiagnostic);
check('供需文案分别标注供给量和需求量，不使用“松开其中一个”',
  targetPresentation.title === '供需条件无法同时满足'
  && targetPresentation.detail.includes('水供给量')
  && targetPresentation.detail.includes('氧气需求量')
  && !`${targetPresentation.title}${targetPresentation.detail}`.includes('松开'),
  targetPresentation);
check('两个边界各有一个已验证释放方案',
  targetDiagnostic?.remedies.length === 2
  && targetDiagnostic.remedies.every((remedy) => remedy.verification === 'resolves'),
  targetDiagnostic?.remedies);
const releaseTargetRemedy = targetDiagnostic?.remedies[0];
check('固定目标的一键取消方案可执行',
  !!releaseTargetRemedy
  && state().applyDiagnosticRemedy(targetDiagnostic.id, releaseTargetRemedy.id)
  && state().diagnostics.length === 0,
  state().diagnostics);

console.log(failures === 0 ? '\n结构化诊断回归全部通过 ✅' : `\n结构化诊断回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
