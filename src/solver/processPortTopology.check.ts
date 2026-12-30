// 普通过程重复端口拓扑回归：node --import tsx src/solver/processPortTopology.check.ts
//
// 修复前基线：同一台电解器的两条 Water 输入边采用 last-write-wins；仅反转
// JSON edges 数组就会从 conflict 变成 determined，并把 600 kg/周期记到不同库存。
// 修复后契约：两种顺序都允许导入和编辑，但整轮求解被结构化诊断阻断，且不发布数值。
import { readFileSync } from 'node:fs';
import type { Edge } from '@xyflow/react';
import { presentDiagnostic } from '../diagnostics/presentDiagnostic';
import { fluidPumpProcessId } from '../data/fluidPumpModel';
import { solveGraph, useStore, type AppNode } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import {
  ambiguousProcessPortDiagnostics,
  findAmbiguousProcessPorts,
  type AmbiguousProcessPortIssue,
} from '../diagnostics/analyzeTopology';
import { storeToLinear } from '../calculation/integration/store-bridge';

const state = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
};
const sorted = (values: readonly string[]) => [...values].sort();
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);

type FixtureOrder = 'forward' | 'reversed';
const fixtureText = (order: FixtureOrder) => readFileSync(new URL(
  `./fixtures/invalid/duplicate-water-input-${order}.canvas.json`,
  import.meta.url,
), 'utf8');

const sourceSnapshot = () => ({
  nodes: sorted(state().nodes.map((node) => `${node.id}:${node.data.kind}`)),
  edges: sorted(state().edges.map((edge) => `${edge.id}:${edge.source}>${edge.target}`)),
  pins: state().nodes.flatMap((node) => {
    if (node.data.kind !== 'material') return [];
    const port = (node.data as MaterialNodeData).externalPort;
    return port?.mode === 'pin' ? [`${node.id}:${port.value}`] : [];
  }).sort(),
  processes: state().nodes.flatMap((node) => {
    if (node.data.kind !== 'process') return [];
    const data = node.data as ProcessNodeData;
    return [`${node.id}:${data.processId}:${data.pinned === true}:${data.count ?? ''}`];
  }).sort(),
});

const topologyStructureSnapshot = (nodes: readonly AppNode[], edges: readonly Edge[]) => ({
  nodeIds: sorted(nodes.map((node) => node.id)),
  edges: sorted(edges.map((edge) => `${edge.id}:${edge.source}>${edge.target}`)),
});

const issueSnapshot = (issue: AmbiguousProcessPortIssue) => ({
  kind: issue.kind,
  reason: issue.reason,
  processNodeId: issue.processNodeId,
  processNodeIds: issue.processNodeIds && sorted(issue.processNodeIds),
  direction: issue.direction,
  materialId: issue.materialId,
  identityKey: issue.identityKey,
  materialNodeIds: sorted(issue.materialNodeIds),
  edgeIds: sorted(issue.edgeIds),
  testPortId: issue.testPortId,
  logicalIdentityKeys: issue.logicalIdentityKeys && sorted(issue.logicalIdentityKeys),
});

const solvedSnapshot = () => {
  const topologyDiagnostics = state().diagnostics.filter((diagnostic) => (
    diagnostic.code === 'topology.ambiguous-process-port'
  ));
  return {
    source: sourceSnapshot(),
    solveStatus: state().solveStatus,
    solveDirty: state().solveDirty,
    solveIncomplete: state().solveIncomplete,
    traceStatus: state().solveTrace.status,
    traceProcesses: state().solveTrace.processes,
    traceEdges: state().solveTrace.edges,
    balance: state().balance,
    poolBalance: state().poolBalance,
    undetermined: sorted(state().undetermined),
    diagnostics: topologyDiagnostics.map((diagnostic) => ({
      id: diagnostic.id,
      code: diagnostic.code,
      source: diagnostic.source,
      severity: diagnostic.severity,
      blocking: diagnostic.blocking,
      subjects: diagnostic.subjects
        .map((subject) => `${subject.nodeId}:${subject.role}`)
        .sort(),
      evidence: diagnostic.evidence.flatMap((evidence) => (
        evidence.kind === 'ambiguous-process-port'
          ? [{
              kind: evidence.kind,
              reason: evidence.reason,
              processNodeId: evidence.processNodeId,
              processNodeIds: evidence.processNodeIds && sorted(evidence.processNodeIds),
              direction: evidence.direction,
              materialId: evidence.materialId,
              identityKey: evidence.identityKey,
              materialNodeIds: sorted(evidence.materialNodeIds),
              edgeIds: sorted(evidence.edgeIds),
              testPortId: evidence.testPortId,
              logicalIdentityKeys: evidence.logicalIdentityKeys && sorted(evidence.logicalIdentityKeys),
            }]
          : []
      )),
      remedies: diagnostic.remedies.map((remedy) => remedy.id).sort(),
    })).sort((left, right) => left.id.localeCompare(right.id)),
    conflictNodeIds: sorted(state().conflict?.nodeIds ?? []),
  };
};

const runInvalidFixture = (order: FixtureOrder) => {
  state().resetCanvas();
  state().setAutoSolve(false);
  let importError: unknown;
  try {
    state().importCanvas(fixtureText(order));
  } catch (error) {
    importError = error;
  }
  check(`${order} 问题画布仍可导入并由用户修复`, importError == null, importError);
  check(`${order} 导入完整保留 5 节点和 4 条边`,
    state().nodes.length === 5
    && state().edges.length === 4
    && state().edges.some((edge) => edge.id === 'water-a-to-electrolyzer')
    && state().edges.some((edge) => edge.id === 'water-b-to-electrolyzer'));
  check(`${order} 手动计算前保持待求且没有旧诊断`,
    state().solveDirty
    && state().diagnostics.length === 0
    && state().conflict == null
    && state().balance.length === 0);

  const importedSource = sourceSnapshot();
  const projection = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
  check(`${order} bridge 在构造 driver 前报告唯一重复 Water 输入`,
    projection.topologyIssues.length === 1
    && projection.graph.drivers.length === 0
    && projection.graph.boundaries.length === 0,
    projection);

  state().calculateNow(); // Node 回归环境无 Worker，结果同步提交。
  const solved = solvedSnapshot();
  check(`${order} 计算进入阻断态并保持数值待求`,
    solved.solveStatus === 'idle'
    && solved.solveDirty === true
    && solved.solveIncomplete == null
    && solved.traceStatus === 'conflict'
    && solved.diagnostics.length === 1,
    solved);
  check(`${order} 阻断后不发布 Balance、过程 scale 或边流量`,
    solved.balance.length === 0
    && solved.poolBalance.length === 0
    && Object.keys(solved.traceProcesses).length === 0
    && Object.keys(solved.traceEdges).length === 0
    && solved.undetermined.length === 0,
    solved);
  check(`${order} 阻断诊断不修改用户源拓扑`,
    JSON.stringify(solved.source) === JSON.stringify(importedSource),
    { importedSource, solvedSource: solved.source });
  return {
    projectionIssue: issueSnapshot(projection.topologyIssues[0]),
    solved,
  };
};

const forward = runInvalidFixture('forward');
const reversed = runInvalidFixture('reversed');
check('正序与逆序得到完全相同的投影问题和求解语义',
  JSON.stringify(forward) === JSON.stringify(reversed),
  { forward, reversed });

check('诊断精确指出电解器的两个 Water 输入节点和连线',
  forward.projectionIssue.processNodeId === 'electrolyzer'
  && forward.projectionIssue.reason === 'duplicate-material-connection'
  && forward.projectionIssue.direction === 'input'
  && forward.projectionIssue.materialId === 'Water'
  && forward.projectionIssue.identityKey === 'Water'
  && JSON.stringify(forward.projectionIssue.materialNodeIds) === JSON.stringify(['water-a', 'water-b'])
  && JSON.stringify(forward.projectionIssue.edgeIds) === JSON.stringify([
    'water-a-to-electrolyzer',
    'water-b-to-electrolyzer',
  ]),
  forward.projectionIssue);
check('冲突状态环覆盖过程与两个歧义物质节点',
  JSON.stringify(forward.solved.conflictNodeIds) === JSON.stringify([
    'electrolyzer',
    'water-a',
    'water-b',
  ]),
  forward.solved.conflictNodeIds);

// 拓扑错误必须在端口同步前停止。即使同一画布还有缺少动态端口的相变节点，
// 这次计算也只能清除旧结果，不能趁机为相变补节点或连线。
const thermalGateDocument = JSON.parse(fixtureText('forward')) as { nodes: AppNode[]; edges: Edge[] };
const thermalGateNodes: AppNode[] = [
  ...thermalGateDocument.nodes,
  {
    id: 'orphan-ice-transition',
    type: 'process',
    position: { x: 800, y: 300 },
    data: {
      kind: 'process',
      processId: 't:Ice>Water',
      recipeIds: ['t:Ice>Water'],
    },
  },
];
const thermalGateSource = topologyStructureSnapshot(thermalGateNodes, thermalGateDocument.edges);
const thermalGateFirst = solveGraph(thermalGateNodes, thermalGateDocument.edges);
const thermalGateSecond = solveGraph(thermalGateFirst.nodes, thermalGateFirst.edges);
check('拓扑阻断不会为同图中的相变过程自动补节点或连线',
  JSON.stringify(topologyStructureSnapshot(thermalGateFirst.nodes, thermalGateFirst.edges))
    === JSON.stringify(thermalGateSource)
  && JSON.stringify(topologyStructureSnapshot(thermalGateSecond.nodes, thermalGateSecond.edges))
    === JSON.stringify(thermalGateSource)
  && thermalGateFirst.nodes.length === 6
  && thermalGateFirst.edges.length === 4
  && thermalGateFirst.solveTrace.status === 'conflict'
  && thermalGateSecond.solveTrace.status === 'conflict',
  {
    source: thermalGateSource,
    first: topologyStructureSnapshot(thermalGateFirst.nodes, thermalGateFirst.edges),
    second: topologyStructureSnapshot(thermalGateSecond.nodes, thermalGateSecond.edges),
  });

const diagnostic = state().diagnostics.find((entry) => entry.code === 'topology.ambiguous-process-port');
const presentation = diagnostic ? presentDiagnostic(diagnostic, state().nodes) : undefined;
check('用户文案点名电解器、水输入和画布可执行的合并/重建方向',
  !!presentation
  && presentation.title.includes('电解器')
  && presentation.title.includes('水输入端口重复连接')
  && presentation.detail.includes('重新添加该过程')
  && presentation.detail.includes('拖动合并')
  && presentation.detail.includes('先保留或取消其中一个'),
  presentation);

// 两边的全画布结算不同，第一次合并必须拒绝；用户保留一个结算后再拖动，
// 重复边去重并恢复求解，不能为了修拓扑静默挑选 -1000 或 0。
state().resetCanvas();
state().importCanvas(fixtureText('forward'));
state().mergeMaterialNodes('water-a', 'water-b');
check('结算不同的重复 Water 节点不会在合并时静默挑选固定值',
  state().nodes.some((node) => node.id === 'water-a')
  && state().nodes.some((node) => node.id === 'water-b')
  && !!state().notice);
state().setExternalPort('water-b', null);
state().mergeMaterialNodes('water-a', 'water-b');
state().calculateNow();
check('保留一个结算后拖动合并 Water 节点恢复正常求解',
  !state().diagnostics.some((entry) => entry.source === 'topology')
  && state().conflict == null
  && state().solveTrace.status === 'determined'
  && state().solveDirty === false
  && state().nodes.filter((node) => node.id === 'water-a' || node.id === 'water-b').length === 1
  && state().edges.filter((edge) => edge.target === 'electrolyzer' && edge.source === 'water-a').length === 1
  && near(state().solveTrace.processes.electrolyzer?.actualScale, 1)
  && Object.values(state().solveTrace.edges).some((edge) => near(edge.value, 1000)),
  state().solveTrace);

// 同一材料一进一出是搬运/温度变化等过程的合法拓扑，方向必须属于端口身份。
const oxygenPumpId = fluidPumpProcessId('GasPump', 'Oxygen');
const pumpNodes: AppNode[] = [
  { id: 'oxygen-in', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Oxygen' } },
  { id: 'pump', type: 'process', position: { x: 200, y: 0 }, data: { kind: 'process', processId: oxygenPumpId, recipeIds: [oxygenPumpId] } },
  { id: 'oxygen-out', type: 'material', position: { x: 400, y: 0 }, data: { kind: 'material', materialId: 'Oxygen' } },
];
const pumpEdges: Edge[] = [
  { id: 'oxygen-in-edge', source: 'oxygen-in', target: 'pump' },
  { id: 'oxygen-out-edge', source: 'pump', target: 'oxygen-out' },
];
const pumpProjection = storeToLinear(pumpNodes, pumpEdges);
const pumpDriver = pumpProjection.graph.drivers.find((driver) => driver.id === 'pump');
check('同一 Oxygen 一进一出不误报且分别投影到两个物质池',
  pumpProjection.topologyIssues.length === 0
  && pumpDriver?.recipes[0]?.rates['oxygen-in'] === -500
  && pumpDriver.recipes[0].rates['oxygen-out'] === 500,
  pumpProjection);

// 活动配方明确声明不同主要元素时，同一物品 id 的两个输出是两个合法逻辑端口。
const nickelSuitRecipeId = 'cr:SuitFabricator_I_Nickel_BasicFabric_O_Atmo_Suit';
const copperSuitRecipeId = 'cr:SuitFabricator_I_Copper_BasicFabric_O_Atmo_Suit';
const distinctItemNodes: AppNode[] = [
  {
    id: 'suit-fabricator',
    type: 'process',
    position: { x: 0, y: 0 },
    data: {
      kind: 'process',
      processId: nickelSuitRecipeId,
      recipeIds: [nickelSuitRecipeId, copperSuitRecipeId],
    },
  },
  { id: 'nickel-suit', type: 'material', position: { x: 200, y: -50 }, data: { kind: 'material', materialId: 'Atmo_Suit', itemMaterial: { primaryElementId: 'Nickel', source: 'recipe' } } },
  { id: 'copper-suit', type: 'material', position: { x: 200, y: 50 }, data: { kind: 'material', materialId: 'Atmo_Suit', itemMaterial: { primaryElementId: 'Copper', source: 'recipe' } } },
];
const distinctItemEdges: Edge[] = [
  { id: 'nickel-suit-edge', source: 'suit-fabricator', target: 'nickel-suit' },
  { id: 'copper-suit-edge', source: 'suit-fabricator', target: 'copper-suit' },
];
const distinctItemProjection = storeToLinear(distinctItemNodes, distinctItemEdges);
const distinctItemDriver = distinctItemProjection.graph.drivers.find((driver) => driver.id === 'suit-fabricator');
const nickelSuitRecipe = distinctItemDriver?.recipes.find((recipe) => recipe.id === nickelSuitRecipeId);
const copperSuitRecipe = distinctItemDriver?.recipes.find((recipe) => recipe.id === copperSuitRecipeId);
check('配方明确主要元素时，同物品的两个同向端口分别投影且不误报',
  distinctItemProjection.topologyIssues.length === 0
  && (nickelSuitRecipe?.rates['nickel-suit'] ?? 0) > 0
  && nickelSuitRecipe?.rates['copper-suit'] == null
  && (copperSuitRecipe?.rates['copper-suit'] ?? 0) > 0
  && copperSuitRecipe?.rates['nickel-suit'] == null,
  distinctItemProjection);

const boundAndUnboundSuitNodes: AppNode[] = [
  distinctItemNodes[0],
  distinctItemNodes[1],
  {
    id: 'unbound-copper-suit',
    type: 'material',
    position: { x: 200, y: 50 },
    data: { kind: 'material', materialId: 'Atmo_Suit' },
  },
];
const boundAndUnboundSuitEdges: Edge[] = [
  distinctItemEdges[0],
  { id: 'unbound-copper-suit-edge', source: 'suit-fabricator', target: 'unbound-copper-suit' },
];
const boundAndUnboundForward = storeToLinear(boundAndUnboundSuitNodes, boundAndUnboundSuitEdges);
const boundAndUnboundReversed = storeToLinear(
  [...boundAndUnboundSuitNodes].reverse(),
  [...boundAndUnboundSuitEdges].reverse(),
);
const boundAndUnboundDriver = boundAndUnboundForward.graph.drivers.find((driver) => (
  driver.id === 'suit-fabricator'
));
const boundAndUnboundNickelRecipe = boundAndUnboundDriver?.recipes.find((recipe) => (
  recipe.id === nickelSuitRecipeId
));
const boundAndUnboundCopperRecipe = boundAndUnboundDriver?.recipes.find((recipe) => (
  recipe.id === copperSuitRecipeId
));
check('显式配方优先使用精确库存，并让另一配方认领唯一未绑定旧库存',
  boundAndUnboundForward.topologyIssues.length === 0
  && (boundAndUnboundNickelRecipe?.rates['nickel-suit'] ?? 0) > 0
  && boundAndUnboundNickelRecipe?.rates['unbound-copper-suit'] == null
  && (boundAndUnboundCopperRecipe?.rates['unbound-copper-suit'] ?? 0) > 0
  && boundAndUnboundCopperRecipe?.rates['nickel-suit'] == null,
  boundAndUnboundForward);
check('精确库存加唯一未绑定库存的合法投影不受节点和边顺序影响',
  boundAndUnboundReversed.topologyIssues.length === 0
  && JSON.stringify(boundAndUnboundForward.graph)
    === JSON.stringify(boundAndUnboundReversed.graph),
  { forward: boundAndUnboundForward, reversed: boundAndUnboundReversed });
const boundAndUnboundSolved = solveGraph(boundAndUnboundSuitNodes, boundAndUnboundSuitEdges);
check('正式求解不会把精确库存加唯一未绑定库存误判为拓扑冲突',
  !boundAndUnboundSolved.diagnostics.some((entry) => (
    entry.code === 'topology.ambiguous-process-port'
  )),
  boundAndUnboundSolved.diagnostics);

const copperOnlySuitProcess: AppNode = {
  ...distinctItemNodes[0],
  data: {
    ...(distinctItemNodes[0].data as ProcessNodeData),
    processId: copperSuitRecipeId,
    recipeIds: [copperSuitRecipeId],
  },
};
const exactAndWrongSuitNodes: AppNode[] = [
  copperOnlySuitProcess,
  distinctItemNodes[1],
  distinctItemNodes[2],
];
const exactAndWrongSuitEdges: Edge[] = [distinctItemEdges[0], distinctItemEdges[1]];
const exactAndWrongForward = storeToLinear(exactAndWrongSuitNodes, exactAndWrongSuitEdges);
const exactAndWrongReversed = storeToLinear(
  [...exactAndWrongSuitNodes].reverse(),
  [...exactAndWrongSuitEdges].reverse(),
);
check('找到精确 Copper 库存后仍会阻断旁边未被活动端口使用的 Nickel 连线',
  exactAndWrongForward.topologyIssues.length === 1
  && exactAndWrongForward.topologyIssues[0].reason === 'unmatched-material-connection'
  && JSON.stringify(exactAndWrongForward.topologyIssues[0].materialNodeIds)
    === JSON.stringify(['nickel-suit'])
  && JSON.stringify(exactAndWrongForward.topologyIssues[0].edgeIds)
    === JSON.stringify(['nickel-suit-edge'])
  && exactAndWrongForward.graph.drivers.length === 0
  && JSON.stringify(issueSnapshot(exactAndWrongForward.topologyIssues[0]))
    === JSON.stringify(issueSnapshot(exactAndWrongReversed.topologyIssues[0])),
  { forward: exactAndWrongForward, reversed: exactAndWrongReversed });
const exactAndWrongSource = topologyStructureSnapshot(exactAndWrongSuitNodes, exactAndWrongSuitEdges);
const exactAndWrongSolved = solveGraph(exactAndWrongSuitNodes, exactAndWrongSuitEdges);
check('正式求解不会静默删除精确库存旁边的错误主要元素边',
  exactAndWrongSolved.solveTrace.status === 'conflict'
  && JSON.stringify(topologyStructureSnapshot(exactAndWrongSolved.nodes, exactAndWrongSolved.edges))
    === JSON.stringify(exactAndWrongSource)
  && exactAndWrongSolved.diagnostics.some((entry) => (
    entry.code === 'topology.ambiguous-process-port'
  )),
  exactAndWrongSolved);

const unboundAndWrongSuitNodes: AppNode[] = [
  copperOnlySuitProcess,
  distinctItemNodes[1],
  boundAndUnboundSuitNodes[2],
];
const unboundAndWrongSuitEdges: Edge[] = [
  distinctItemEdges[0],
  boundAndUnboundSuitEdges[1],
];
const unboundAndWrongProjection = storeToLinear(
  unboundAndWrongSuitNodes,
  unboundAndWrongSuitEdges,
);
check('唯一未绑定库存被 Copper 认领后仍会阻断多余 Nickel 连线',
  unboundAndWrongProjection.topologyIssues.length === 1
  && unboundAndWrongProjection.topologyIssues[0].reason === 'unmatched-material-connection'
  && JSON.stringify(unboundAndWrongProjection.topologyIssues[0].materialNodeIds)
    === JSON.stringify(['nickel-suit'])
  && unboundAndWrongProjection.graph.drivers.length === 0,
  unboundAndWrongProjection);
const unmatchedPresentation = presentDiagnostic(
  ambiguousProcessPortDiagnostics(unboundAndWrongProjection.topologyIssues)[0],
  unboundAndWrongSuitNodes,
);
check('多余连接诊断明确说明连线未对应活动端口且不会被静默忽略',
  unmatchedPresentation.title.includes('存在多余连接')
  && unmatchedPresentation.detail.includes('当前启用的配方端口')
  && unmatchedPresentation.detail.includes('不能静默忽略'),
  unmatchedPresentation);

const oppositeExtraSuitEdge: Edge = {
  id: 'copper-suit-reverse-extra',
  source: 'copper-suit',
  target: 'suit-fabricator',
};
const oppositeExtraSuitProjection = storeToLinear(
  [copperOnlySuitProcess, distinctItemNodes[2]],
  [distinctItemEdges[1], oppositeExtraSuitEdge],
);
check('同一库存的正确输出边不能遮住相反方向的多余输入边',
  oppositeExtraSuitProjection.topologyIssues.length === 1
  && oppositeExtraSuitProjection.topologyIssues[0].reason === 'unmatched-material-connection'
  && oppositeExtraSuitProjection.topologyIssues[0].direction === 'input'
  && JSON.stringify(oppositeExtraSuitProjection.topologyIssues[0].edgeIds)
    === JSON.stringify(['copper-suit-reverse-extra'])
  && oppositeExtraSuitProjection.graph.drivers.length === 0,
  oppositeExtraSuitProjection);

const sharedUnboundSuitNodes: AppNode[] = [
  distinctItemNodes[0],
  { id: 'unbound-suit', type: 'material', position: { x: 200, y: 0 }, data: { kind: 'material', materialId: 'Atmo_Suit' } },
];
const sharedUnboundSuitProjection = storeToLinear(sharedUnboundSuitNodes, [
  { id: 'unbound-suit-edge', source: 'suit-fabricator', target: 'unbound-suit' },
]);
check('一个未绑定气压服库存不能同时承接 Nickel/Copper 两个明确配方端口',
  sharedUnboundSuitProjection.topologyIssues.length === 1
  && sharedUnboundSuitProjection.topologyIssues[0].reason === 'shared-material-variant-node'
  && JSON.stringify(sharedUnboundSuitProjection.topologyIssues[0].materialNodeIds) === JSON.stringify(['unbound-suit'])
  && JSON.stringify(sharedUnboundSuitProjection.topologyIssues[0].logicalIdentityKeys)
    === JSON.stringify(['Atmo_Suit@Copper', 'Atmo_Suit@Nickel'])
  && sharedUnboundSuitProjection.graph.drivers.length === 0,
  sharedUnboundSuitProjection);
const sharedUnboundSuitSolved = solveGraph(sharedUnboundSuitNodes, [
  { id: 'unbound-suit-edge', source: 'suit-fabricator', target: 'unbound-suit' },
]);
check('旧图归一化后仍会在正式求解入口阻断共享主要元素库存',
  sharedUnboundSuitSolved.solveTrace.status === 'conflict'
  && sharedUnboundSuitSolved.balance.length === 0
  && sharedUnboundSuitSolved.diagnostics.some((entry) => (
    entry.code === 'topology.ambiguous-process-port'
    && entry.blocking
  )),
  sharedUnboundSuitSolved.diagnostics);
const sharedUnboundSuitSolvedAgain = solveGraph(
  sharedUnboundSuitSolved.nodes,
  sharedUnboundSuitSolved.edges,
);
const sharedUnboundEvidence = (result: ReturnType<typeof solveGraph>) => result.diagnostics.flatMap((entry) => (
  entry.evidence.filter((evidence) => evidence.kind === 'ambiguous-process-port')
))[0];
check('拓扑阻断不会自行绑定/补端口，连续计算保持同一问题图和诊断',
  JSON.stringify(sharedUnboundSuitSolved.nodes) === JSON.stringify(sharedUnboundSuitSolvedAgain.nodes)
  && JSON.stringify(sharedUnboundSuitSolved.edges) === JSON.stringify(sharedUnboundSuitSolvedAgain.edges)
  && JSON.stringify(sharedUnboundEvidence(sharedUnboundSuitSolved))
    === JSON.stringify(sharedUnboundEvidence(sharedUnboundSuitSolvedAgain))
  && sharedUnboundSuitSolvedAgain.nodes.length === 2
  && sharedUnboundSuitSolvedAgain.edges.length === 1
  && (sharedUnboundSuitSolvedAgain.nodes.find((node) => node.id === 'unbound-suit')?.data as MaterialNodeData | undefined)?.itemMaterial == null,
  {
    first: sharedUnboundSuitSolved.diagnostics,
    second: sharedUnboundSuitSolvedAgain.diagnostics,
  });

// 主要元素身份属于物质库存本身，不只属于单个过程。一个旧图未绑定库存若由
// Nickel 配方生产、又被 Copper 相变消费，也必须跨过程识别为同一拓扑冲突。
const copperSuitTransitionId = 't:Atmo_Suit>MoltenCopper';
const crossProcessVariantNodes: AppNode[] = [
  {
    id: 'suit-fabricator',
    type: 'process',
    position: { x: 0, y: 0 },
    data: {
      kind: 'process',
      processId: nickelSuitRecipeId,
      recipeIds: [nickelSuitRecipeId],
    },
  },
  { id: 'shared-suit', type: 'material', position: { x: 200, y: 0 }, data: { kind: 'material', materialId: 'Atmo_Suit' } },
  {
    id: 'copper-transition',
    type: 'process',
    position: { x: 400, y: 0 },
    data: {
      kind: 'process',
      processId: copperSuitTransitionId,
      recipeIds: [copperSuitTransitionId],
    },
  },
];
const crossProcessVariantEdges: Edge[] = [
  { id: 'nickel-suit-output', source: 'suit-fabricator', target: 'shared-suit' },
  { id: 'copper-suit-input', source: 'shared-suit', target: 'copper-transition' },
];
const crossProcessForward = storeToLinear(crossProcessVariantNodes, crossProcessVariantEdges);
const crossProcessReversed = storeToLinear(
  [...crossProcessVariantNodes].reverse(),
  [...crossProcessVariantEdges].reverse(),
);
const crossProcessIssue = crossProcessForward.topologyIssues[0];
check('同一未绑定物品库存被上下游按不同主要元素解释时跨过程阻断',
  crossProcessForward.topologyIssues.length === 1
  && crossProcessIssue.reason === 'shared-material-variant-node'
  && JSON.stringify(crossProcessIssue.processNodeIds)
    === JSON.stringify(['copper-transition', 'suit-fabricator'])
  && JSON.stringify(crossProcessIssue.materialNodeIds) === JSON.stringify(['shared-suit'])
  && JSON.stringify(crossProcessIssue.edgeIds)
    === JSON.stringify(['copper-suit-input', 'nickel-suit-output'])
  && JSON.stringify(crossProcessIssue.logicalIdentityKeys)
    === JSON.stringify(['Atmo_Suit@Copper', 'Atmo_Suit@Nickel'])
  && crossProcessForward.graph.drivers.length === 0,
  crossProcessForward);
check('跨过程主要元素冲突不受节点和边数组顺序影响',
  JSON.stringify(issueSnapshot(crossProcessIssue))
    === JSON.stringify(issueSnapshot(crossProcessReversed.topologyIssues[0])),
  { forward: crossProcessForward, reversed: crossProcessReversed });
const crossProcessSolved = solveGraph(crossProcessVariantNodes, crossProcessVariantEdges);
const crossProcessDiagnostic = crossProcessSolved.diagnostics.find((entry) => (
  entry.code === 'topology.ambiguous-process-port'
));
const crossProcessPresentation = crossProcessDiagnostic
  ? presentDiagnostic(crossProcessDiagnostic, crossProcessVariantNodes)
  : undefined;
check('正式求解与用户诊断同时覆盖两个过程和共享库存',
  crossProcessSolved.solveTrace.status === 'conflict'
  && JSON.stringify(sorted(crossProcessSolved.conflict?.nodeIds ?? []))
    === JSON.stringify(['copper-transition', 'shared-suit', 'suit-fabricator'])
  && !!crossProcessPresentation
  && crossProcessPresentation.title.includes('主要元素对应冲突')
  && crossProcessPresentation.detail.includes('多个过程'),
  { result: crossProcessSolved, presentation: crossProcessPresentation });

const sameIdentityCrossProcessNodes: AppNode[] = crossProcessVariantNodes.map((node) => (
  node.id !== 'suit-fabricator'
    ? node
    : {
        ...node,
        data: {
          ...(node.data as ProcessNodeData),
          processId: copperSuitRecipeId,
          recipeIds: [copperSuitRecipeId],
        },
      }
));
const sameIdentityCrossProcess = storeToLinear(
  sameIdentityCrossProcessNodes,
  crossProcessVariantEdges,
);
check('上下游要求相同主要元素时可合法共享旧图未绑定库存',
  sameIdentityCrossProcess.topologyIssues.length === 0
  && sameIdentityCrossProcess.graph.drivers.some((driver) => driver.id === 'suit-fabricator')
  && sameIdentityCrossProcess.graph.drivers.some((driver) => driver.id === 'copper-transition'),
  sameIdentityCrossProcess);

const mismatchedSuitNodes: AppNode[] = [distinctItemNodes[0], distinctItemNodes[2]];
const mismatchedSuitProjection = storeToLinear(mismatchedSuitNodes, [distinctItemEdges[1]]);
check('明确 Copper 库存不能被 Nickel 配方端口按唯一同名候选错误复用',
  mismatchedSuitProjection.topologyIssues.length === 1
  && mismatchedSuitProjection.topologyIssues[0].reason === 'mismatched-material-variant'
  && mismatchedSuitProjection.topologyIssues[0].identityKey === 'Atmo_Suit@Nickel'
  && JSON.stringify(mismatchedSuitProjection.topologyIssues[0].materialNodeIds) === JSON.stringify(['copper-suit'])
  && mismatchedSuitProjection.graph.drivers.length === 0,
  mismatchedSuitProjection);
const mismatchedSuitPresentation = presentDiagnostic(
  ambiguousProcessPortDiagnostics(mismatchedSuitProjection.topologyIssues)[0],
  mismatchedSuitNodes,
);
check('主要元素不匹配诊断明确阻止错误库存并给出重建路径',
  mismatchedSuitPresentation.title.includes('主要元素不匹配')
  && mismatchedSuitPresentation.detail.includes('重新添加该过程'),
  mismatchedSuitPresentation);

// 发电机调校只声明泛型“微芯片”；同时连接不同主要元素库存时，旧实现会静默丢掉
// 芯片维护系数。现在在返回任何 driver 前阻断，并且不受边数组顺序影响。
const genericVariantNodes: AppNode[] = [
  { id: 'hydrogen', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Hydrogen' } },
  { id: 'iron-chip', type: 'material', position: { x: 0, y: 100 }, data: { kind: 'material', materialId: 'PowerStationTools', itemMaterial: { primaryElementId: 'Iron', source: 'manual' } } },
  { id: 'gold-chip', type: 'material', position: { x: 0, y: 200 }, data: { kind: 'material', materialId: 'PowerStationTools', itemMaterial: { primaryElementId: 'Gold', source: 'manual' } } },
  {
    id: 'tuned-generator',
    type: 'process',
    position: { x: 300, y: 100 },
    data: {
      kind: 'process',
      processId: 'b:HydrogenGenerator#0',
      recipeIds: ['b:HydrogenGenerator#0'],
      count: 1,
      pinned: true,
      generatorTune: { enabled: true, tunerMachinery: 0, installerLit: false },
    },
  },
];
const genericVariantEdges: Edge[] = [
  { id: 'hydrogen-edge', source: 'hydrogen', target: 'tuned-generator' },
  { id: 'iron-chip-edge', source: 'iron-chip', target: 'tuned-generator' },
  { id: 'gold-chip-edge', source: 'gold-chip', target: 'tuned-generator' },
];
const genericVariantForward = storeToLinear(genericVariantNodes, genericVariantEdges);
const genericVariantReversed = storeToLinear(genericVariantNodes, [...genericVariantEdges].reverse());
const genericVariantIssue = genericVariantForward.topologyIssues[0];
check('泛型微芯片端口面对两个主要元素库存时阻断且不泄漏部分 driver',
  findAmbiguousProcessPorts(genericVariantNodes, genericVariantEdges).length === 0
  && genericVariantForward.topologyIssues.length === 1
  && genericVariantIssue.reason === 'ambiguous-material-variant'
  && genericVariantIssue.identityKey === 'PowerStationTools'
  && JSON.stringify(genericVariantIssue.materialNodeIds) === JSON.stringify(['gold-chip', 'iron-chip'])
  && genericVariantForward.graph.drivers.length === 0
  && genericVariantForward.graph.boundaries.length === 0,
  genericVariantForward);
check('泛型主要元素歧义不受边数组顺序影响',
  JSON.stringify(issueSnapshot(genericVariantForward.topologyIssues[0]))
    === JSON.stringify(issueSnapshot(genericVariantReversed.topologyIssues[0])),
  { forward: genericVariantForward, reversed: genericVariantReversed });
const genericVariantDiagnostic = ambiguousProcessPortDiagnostics([genericVariantIssue])[0];
const genericVariantPresentation = presentDiagnostic(genericVariantDiagnostic, genericVariantNodes);
check('泛型主要元素诊断解释原因并给出真实可执行的重建/拆分路径',
  genericVariantPresentation.title.includes('无法对应到唯一库存')
  && genericVariantPresentation.detail.includes('不同主要元素')
  && genericVariantPresentation.detail.includes('重新添加该过程')
  && genericVariantPresentation.detail.includes('拆成多个过程节点'),
  genericVariantPresentation);

const genericChipNode: AppNode = {
  id: 'generic-chip',
  type: 'material',
  position: { x: 0, y: 300 },
  data: { kind: 'material', materialId: 'PowerStationTools' },
};
const unboundAndBoundProjection = storeToLinear(
  [...genericVariantNodes.filter((node) => node.id !== 'gold-chip'), genericChipNode],
  [
    genericVariantEdges[0],
    genericVariantEdges[1],
    { id: 'generic-chip-input-edge', source: 'generic-chip', target: 'tuned-generator' },
  ],
);
check('泛型端口不会让未绑定库存的 exact key 遮住已绑定库存',
  unboundAndBoundProjection.topologyIssues.length === 1
  && unboundAndBoundProjection.topologyIssues[0].reason === 'ambiguous-material-variant'
  && JSON.stringify(unboundAndBoundProjection.topologyIssues[0].materialNodeIds)
    === JSON.stringify(['generic-chip', 'iron-chip'])
  && unboundAndBoundProjection.graph.drivers.length === 0,
  unboundAndBoundProjection);

const oppositeFallbackProjection = storeToLinear(
  [...genericVariantNodes, genericChipNode],
  [
    ...genericVariantEdges,
    { id: 'generic-chip-output-edge', source: 'tuned-generator', target: 'generic-chip' },
  ],
);
check('相反方向的泛型 exact 节点不会遮住本方向的两个库存',
  oppositeFallbackProjection.topologyIssues.length === 1
  && oppositeFallbackProjection.topologyIssues[0].direction === 'input'
  && JSON.stringify(oppositeFallbackProjection.topologyIssues[0].materialNodeIds)
    === JSON.stringify(['gold-chip', 'iron-chip'])
  && oppositeFallbackProjection.graph.drivers.length === 0,
  oppositeFallbackProjection);

const directionFirstProjection = storeToLinear(
  [...genericVariantNodes.filter((node) => node.id !== 'gold-chip'), genericChipNode],
  [
    genericVariantEdges[0],
    genericVariantEdges[1],
    { id: 'generic-chip-output-edge', source: 'tuned-generator', target: 'generic-chip' },
  ],
);
const directionFirstDriver = directionFirstProjection.graph.drivers.find((driver) => driver.id === 'tuned-generator');
check('本方向只有一个库存时优先使用它，不会误落到相反方向同名节点',
  directionFirstProjection.topologyIssues.length === 0
  && !!directionFirstDriver
  && directionFirstDriver.recipes.some((recipe) => (recipe.rates['iron-chip'] ?? 0) < 0)
  && directionFirstDriver.recipes.every((recipe) => recipe.rates['generic-chip'] == null),
  directionFirstProjection);

// 两条平行边即使落到同一个物质节点，也会造成视觉倍数歧义，必须阻断。
const parallelIssues = findAmbiguousProcessPorts(pumpNodes, [
  pumpEdges[0],
  { id: 'oxygen-in-edge-copy', source: 'oxygen-in', target: 'pump' },
  pumpEdges[1],
]);
check('同一端点的平行过程边同样被阻断',
  parallelIssues.length === 1
  && parallelIssues[0].materialNodeIds.length === 1
  && parallelIssues[0].edgeIds.length === 2,
  parallelIssues);

// pending/fold/thermalPending/boundary 是占位或视觉边，不属于有效物质端口。
check('待配占位边不参与重复端口判断',
  findAmbiguousProcessPorts(pumpNodes, [
    pumpEdges[0],
    { id: 'pending-copy', source: 'oxygen-in', target: 'pump', data: { pending: true } },
    pumpEdges[1],
  ]).length === 0);

// 隐藏测试驱动用稳定 testPort.id 区分显式端口，允许同物质同方向的多端口。
const testDriverNodes: AppNode[] = [
  { id: 'test-water-a', type: 'material', position: { x: 0, y: -50 }, data: { kind: 'material', materialId: 'Water' } },
  { id: 'test-water-b', type: 'material', position: { x: 0, y: 50 }, data: { kind: 'material', materialId: 'Water' } },
  {
    id: 'test-driver',
    type: 'process',
    position: { x: 200, y: 0 },
    data: {
      kind: 'process',
      processId: 'test:custom-driver',
      testDriver: {
        schemaVersion: 1,
        name: '测试驱动',
        discrete: false,
        ports: [
          { id: 'port-a', direction: 'input', amount: 1 },
          { id: 'port-b', direction: 'input', amount: 2 },
        ],
      },
    },
  },
];
const testDriverEdges: Edge[] = [
  { id: 'test-edge-a', source: 'test-water-a', target: 'test-driver', data: { testPort: { id: 'port-a' } } },
  { id: 'test-edge-b', source: 'test-water-b', target: 'test-driver', data: { testPort: { id: 'port-b' } } },
];
const testDriverProjection = storeToLinear(testDriverNodes, testDriverEdges);
check('隐藏测试驱动的显式同物质多端口保持合法',
  testDriverProjection.topologyIssues.length === 0
  && testDriverProjection.graph.drivers.some((driver) => driver.id === 'test-driver'),
  testDriverProjection);

const duplicateTestPortEdges: Edge[] = [
  testDriverEdges[0],
  { id: 'test-edge-a-copy', source: 'test-water-b', target: 'test-driver', data: { testPort: { id: 'port-a' } } },
];
const duplicateTestPortForward = storeToLinear(testDriverNodes, duplicateTestPortEdges);
const duplicateTestPortReversed = storeToLinear(testDriverNodes, [...duplicateTestPortEdges].reverse());
check('隐藏测试驱动的同一显式端口重复连线也会阻断',
  duplicateTestPortForward.topologyIssues.length === 1
  && duplicateTestPortForward.topologyIssues[0].reason === 'duplicate-test-port-connection'
  && duplicateTestPortForward.topologyIssues[0].testPortId === 'port-a'
  && duplicateTestPortForward.graph.drivers.length === 0
  && JSON.stringify(issueSnapshot(duplicateTestPortForward.topologyIssues[0]))
    === JSON.stringify(issueSnapshot(duplicateTestPortReversed.topologyIssues[0])),
  { forward: duplicateTestPortForward, reversed: duplicateTestPortReversed });

// 折叠子图展开后同样经过门禁；诊断展示还能递归找到真实节点名称。
const invalidDocument = JSON.parse(fixtureText('forward')) as { nodes: AppNode[]; edges: Edge[] };
const foldedNode: AppNode = {
  id: 'invalid-group',
  type: 'group',
  position: { x: 0, y: 0 },
  data: {
    kind: 'group',
    name: '重复端口示例',
    subgraph: {
      nodes: invalidDocument.nodes,
      edges: invalidDocument.edges,
      boundaryNodeIds: [],
    },
  },
};
const foldedResult = solveGraph([foldedNode], []);
const foldedDiagnostic = foldedResult.diagnostics.find((entry) => entry.code === 'topology.ambiguous-process-port');
const foldedPresentation = foldedDiagnostic
  ? presentDiagnostic(foldedDiagnostic, foldedResult.nodes)
  : undefined;
check('折叠子图中的重复端口也会阻断且展示真实名称',
  foldedResult.solveTrace.status === 'conflict'
  && foldedResult.balance.length === 0
  && !!foldedPresentation
  && foldedPresentation.title.includes('电解器')
  && foldedPresentation.title.includes('水输入'),
  { diagnostic: foldedDiagnostic, presentation: foldedPresentation });

console.log(failures === 0
  ? '\n过程端口拓扑回归全部通过 ✅'
  : `\n过程端口拓扑回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
