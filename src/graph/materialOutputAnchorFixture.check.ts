// 真实蛋壳画布回归：pnpm exec tsx src/graph/materialOutputAnchorFixture.check.ts
// 闭合拓扑并不意味着没有外部盈余：固定动物/建筑数量仍可让普通中间物质显示右侧输出。
import { readFileSync } from 'node:fs';
import { library } from '../data/library';
import { processById } from '../data/processes';
import { activeExternalFlowDirection } from '../materialInterfaces';
import { useStore } from '../store';
import { materialExternalPortPresentation } from '../utils/materialExternalPortPresentation';
import { closedMaterialLedgerNodeIds, isRealMaterialLedgerEdge } from './materialLedgerTopology';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
};
const near = (actual: number | undefined, expected: number) => (
  actual != null && Math.abs(actual - expected) < 1e-8
);
const state = () => useStore.getState();

// 使用正式导入入口触发无 DOM 环境下的同步求解，不手工注入 balance 或改写求解图。
state().resetCanvas();
state().importCanvas(readFileSync(
  new URL('../../docs/audit/fixtures/material-output-anchor-v7.json', import.meta.url),
  'utf8',
));
// With default stock, surplus eggs can remain uncracked. The geometry case
// explicitly requires consuming them so the downstream eggshell pool has surplus.
check('默认允许蛋留在原处，不再为了处理蛋的余量多产蛋壳',
  Math.abs(state().balance.find((entry) => entry.nodeId === 'eggshell-auto-surplus')?.surplus ?? 0) < 1e-8);
state().setMaterialSurplusPolicy('hatch-surplus-eggs', 'all');
const solved = state();
const nodeById = new Map(solved.nodes.map((node) => [node.id, node]));
const balanceById = new Map(solved.balance.map((entry) => [entry.nodeId, entry]));
const materialData = (id: string) => {
  const node = nodeById.get(id);
  return node?.data.kind === 'material' ? node.data : undefined;
};

check('正式导入保留真实画布的 9 个节点和 9 条边',
  solved.nodes.length === 9 && solved.edges.length === 9,
  { nodes: solved.nodes.length, edges: solved.edges.length });
check('夹具仅使用已注册的普通物质和游戏驱动，没有测试类型',
  solved.nodes.every((node) => node.data.kind === 'material'
    ? !!library.materials[node.data.materialId] && node.data.testMaterial == null
    : node.data.kind === 'process'
      && !!processById.get(node.data.processId) && node.data.testDriver == null));
check('导入后求解完整、无冲突、无欠定',
  solved.conflict == null && solved.undetermined.length === 0
  && solved.solveIncomplete == null && !solved.solveDirty,
  { conflict: solved.conflict, undetermined: solved.undetermined, incomplete: solved.solveIncomplete });

const hatch = nodeById.get('hatch-fixed-six');
const crusher = nodeById.get('crusher-fixed-throughput');
check('固定 6 只哈奇与 0.005 台满载碎石机形成真实固定量盈余',
  hatch?.data.kind === 'process' && hatch.data.processId === 'c:Hatch:Dirt'
  && hatch.data.pinned === true && hatch.data.count === 6
  && crusher?.data.kind === 'process'
  && crusher.data.processId === 'cr:RockCrusher_I_EggShell_O_Lime'
  && crusher.data.pinned === true && crusher.data.count === 0.005 && crusher.data.mode === undefined);

const automaticId = 'eggshell-auto-surplus';
const explicitId = 'eggshell-explicit-output';
const automatic = materialData(automaticId);
const explicit = materialData(explicitId);
const automaticBalance = balanceById.get(automaticId);
const explicitBalance = balanceById.get(explicitId);
check('自动盈余蛋壳没有显式 externalPort 或折叠接口字段',
  automatic?.materialId === 'EggShell'
  && !Object.hasOwn(automatic, 'externalPort') && automatic.foldPortDirection == null,
  automatic);

const realEdges = solved.edges.filter(isRealMaterialLedgerEdge);
const incoming = realEdges.filter((edge) => edge.target === automaticId);
const outgoing = realEdges.filter((edge) => edge.source === automaticId);
check('自动盈余蛋壳保留真实来源和去处，不是单侧端点或折叠视觉线',
  incoming.length === 1 && outgoing.length === 1
  && incoming[0].id === 'cull-eggs-to-auto-eggshell'
  && incoming[0].source === 'hatch-surplus-eggs'
  && materialData(incoming[0].source)?.materialId === 'HatchEgg'
  && outgoing[0].id === 'auto-eggshell-to-crusher'
  && outgoing[0].target === 'crusher-fixed-throughput',
  { incoming, outgoing });
check('有真实双向边且无显式口的自动盈余蛋壳仍被分类为闭合账本',
  closedMaterialLedgerNodeIds(solved.nodes, solved.edges).has(automaticId));
check('闭合蛋壳的求解净额确实为正：产出 3.05263158、消耗 1.875 g/s',
  automaticBalance != null && automaticBalance.net > 0
  && near(automaticBalance.flow, 3.0526315789473686)
  && near(automaticBalance.flow - automaticBalance.net, 1.875)
  && near(automaticBalance.net, 1.1776315789473686),
  automaticBalance);
check('同类蛋壳的显式输出对照保留 balance/out，且产出非零',
  explicit?.materialId === 'EggShell'
  && explicit.externalPort?.mode === 'balance' && explicit.externalPort.dir === 'out'
  && near(explicitBalance?.net, 0.10526315789473684),
  { data: explicit, balance: explicitBalance });

for (const [label, id] of [['自动盈余', automaticId], ['显式输出', explicitId]] as const) {
  const data = materialData(id);
  const entry = balanceById.get(id);
  const displayedValue = data?.externalPort?.mode === 'pin' ? data.externalPort.value : entry?.net ?? 0;
  const presentation = materialExternalPortPresentation({
    externalPort: data?.externalPort,
    actualDirection: activeExternalFlowDirection(data?.externalPort, displayedValue),
    storagePhase: 'solid',
  });
  check(`${label}沿用现有展示选择器，明确显示右侧输出附属标记`,
    data != null && entry != null && presentation.visible && !presentation.idle
    && presentation.actualDirection === 'out' && presentation.placementDirection === 'out'
    && presentation.state === 'output',
    presentation);
}

check('两条对比入线都从蛋壳右下方连入，覆盖输出标记后方的锚点回归',
  ['cull-eggs-to-auto-eggshell', 'hatch-to-explicit-eggshell'].every((id) => {
    const edge = realEdges.find((candidate) => candidate.id === id);
    const source = edge ? nodeById.get(edge.source) : undefined;
    const target = edge ? nodeById.get(edge.target) : undefined;
    return source != null && target != null
      && source.position.x > target.position.x && source.position.y > target.position.y;
  }));

console.log(failures === 0
  ? '\n真实蛋壳自动/显式输出夹具回归全部通过 ✅'
  : `\n真实蛋壳输出夹具回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
