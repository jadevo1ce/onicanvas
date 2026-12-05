import { useLegacySettlementForSolverCheck } from './fixtures/legacySettlementForCheck';
// 互不相连的线性分量必须独立优化与回填；一个坏分量不能清空健康分量。
import { readFileSync } from 'node:fs';
import { solveGraph, useStore } from '../store';
import type { ProcessNodeData } from '../types';
import { POWER_STATION_TOOLS_MATERIAL_ID } from '../data/generatorTuneModel';

const state = () => useStore.getState();
let failures = 0;
const near = (actual: number | undefined, expected: number, tolerance = 1e-8) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `\n   ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const processData = (nodeId: string) => {
  const node = state().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'process' ? node.data as ProcessNodeData : undefined;
};
const processNode = (processId: string, excluded = new Set<string>()) => state().nodes.find((node) => (
  !excluded.has(node.id)
    && node.data.kind === 'process'
    && (node.data as ProcessNodeData).processId === processId
));
const materialIdOf = (nodeId: string): string | undefined => {
  const node = state().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};
const edgeOf = (processNodeId: string, materialId: string, direction: 'in' | 'out') => state().edges.find((edge) => (
  direction === 'in'
    ? edge.target === processNodeId && materialIdOf(edge.source) === materialId
    : edge.source === processNodeId && materialIdOf(edge.target) === materialId
));
const fixture = (name: string) => readFileSync(
  new URL(`./fixtures/${name}`, import.meta.url),
  'utf8',
);

// 图一：健康电解器和比例冲突电解器完全没有连接。
state().resetCanvas();
state().importCanvas(fixture('multi-component-isolated-conflict.canvas.json'));
const blockingSubjects = new Set(state().diagnostics
  .filter((diagnostic) => diagnostic.blocking)
  .flatMap((diagnostic) => diagnostic.subjects.map((subject) => subject.nodeId)));
check('独立冲突分量不清空健康电解器，仍回填 1000/888 台',
  near(processData('healthy-electrolyzer')?.count, 1000 / 888)
    && near(state().solveTrace.processes['healthy-electrolyzer']?.actualScale, 1000 / 888)
    && state().solveTrace.processes['healthy-electrolyzer']?.determined === true,
  {
    count: processData('healthy-electrolyzer')?.count,
    trace: state().solveTrace.processes['healthy-electrolyzer'],
  });
check('坏分量保持待求，不发布电解器台数或配方流量',
  processData('bad-electrolyzer')?.count == null
    && state().solveTrace.processes['bad-electrolyzer']?.actualScale == null
    && state().solveTrace.processes['bad-electrolyzer']?.recipes.length === 0,
  {
    count: processData('bad-electrolyzer')?.count,
    trace: state().solveTrace.processes['bad-electrolyzer'],
  });
check('部分成功结果标为欠定，阻断诊断只定位坏分量',
  state().solveTrace.status === 'underdetermined'
    && state().diagnostics.some((diagnostic) => diagnostic.blocking)
    && !blockingSubjects.has('healthy-water')
    && !blockingSubjects.has('healthy-electrolyzer')
    && !blockingSubjects.has('healthy-oxygen')
    && !blockingSubjects.has('healthy-hydrogen'),
  { status: state().solveTrace.status, diagnostics: state().diagnostics });
check('失败分量不生成伪 balance，健康分量仍保留实际物料账',
  !state().balance.some((entry) => entry.nodeId.startsWith('bad-'))
    && state().balance.some((entry) => entry.nodeId === 'healthy-oxygen'),
  state().balance);

// 图二：A 的 50% 供给利用率不能改变不相连的 B 分量路线选择。
state().resetCanvas();
state().setAutoSolve(false);
state().importCanvas(fixture('multi-component-objective-pollution.canvas.json'));
// Retained legacy source-utilization objectives are tested explicitly here.
useLegacySettlementForSolverCheck();
state().setAutoSolve(true);
state().calculateNow();
check('独立分量各自执行供给公平目标，B 选择 60%/60% 的均衡路线',
  near(processData('b-fair')?.count, 1)
    && near(processData('b-skew')?.count, 0)
    && near(state().solveTrace.processes['b-fair']?.actualScale, 1)
    && near(state().solveTrace.processes['b-skew']?.actualScale, 0),
  {
    fair: processData('b-fair')?.count,
    skew: processData('b-skew')?.count,
    trace: state().solveTrace.processes,
  });
check('A 分量仍保持自己固定的 50% 运行条件',
  near(processData('a-driver')?.count, 1)
    && state().solveTrace.processes['a-driver']?.determined === true,
  state().solveTrace.processes['a-driver']);

// 失败温变的单位热系数不能在部分成功模式中被当成实际 Heat；先制造一个有效旧值，
// 再把该独立温变改成质量不守恒，验证旧 Heat 和侧车都被清掉。
state().resetCanvas();
const thermalMainOxygen = state().addMaterialNode('Oxygen', { x: 0, y: 0 });
state().addSourceProcess(thermalMainOxygen, 'b:Electrolyzer#0');
state().addDestProcess(thermalMainOxygen, 'd:standard');
const thermalMainElectrolyzer = processNode('b:Electrolyzer#0')!;
const thermalMainDuplicant = processNode('d:standard')!;
state().setProcessCount(thermalMainDuplicant.id, 10);

const temperatureInput = state().addMaterialNode('Water', { x: 0, y: 1000 });
const temperatureProcess = state().addBareDriver(
  temperatureInput,
  'custom:TemperatureChange#heat',
  'dest',
)!;
state().setTemperatureChangeConfig(temperatureProcess, { materialId: 'Water', fromC: 95, toC: 25 });
const temperatureOutput = edgeOf(temperatureProcess, 'Water', 'out')!;
const temperatureHeat = edgeOf(temperatureProcess, 'Heat', 'out')!;
state().setExternalPort(temperatureInput, { mode: 'pin', value: -1000 });
state().setExternalPort(temperatureOutput.target, { mode: 'pin', value: 1000 });
const heatWasSolved = state().balance.some((entry) => entry.nodeId === temperatureHeat.target && entry.flow > 292);
state().setExternalPort(temperatureOutput.target, { mode: 'pin', value: 1100 });

check('温变冲突前确实产生过实际 Heat，覆盖旧热量清理路径', heatWasSolved);
check('独立温变冲突后健康电解器仍正常回填',
  near(processData(thermalMainElectrolyzer.id)?.count, 1000 / 888),
  processData(thermalMainElectrolyzer.id)?.count);
check('失败温变不保留台数、trace 或伪 Heat balance',
  processData(temperatureProcess)?.count == null
    && state().solveTrace.processes[temperatureProcess]?.actualScale == null
    && state().solveTrace.processes[temperatureProcess]?.recipes.length === 0
    && !state().balance.some((entry) => entry.nodeId === temperatureHeat.target),
  {
    process: processData(temperatureProcess),
    trace: state().solveTrace.processes[temperatureProcess],
    balance: state().balance,
  });

// 有向运输经过同频道虚拟池连接；没有可见连线的模块也不能误拆。
state().resetCanvas();
const railChannel = '#58a65c';
const depositOxygen = state().addMaterialNode('Oxygen', { x: 0, y: 0 });
state().addSourceProcess(depositOxygen, 'b:Electrolyzer#0');
const railElectrolyzer = processNode('b:Electrolyzer#0')!;
state().setMaterialTransport(depositOxygen, { channel: railChannel, role: 'deposit' });
const withdrawOxygen = state().addMaterialNode('Oxygen', { x: 1200, y: 0 });
state().addDestProcess(withdrawOxygen, 'd:standard');
const railDuplicant = processNode('d:standard')!;
state().setProcessCount(railDuplicant.id, 8.88);
state().setMaterialTransport(withdrawOxygen, { channel: railChannel, role: 'withdraw' });
const depositPort = state().balance.find((entry) => entry.nodeId === depositOxygen);
const withdrawPort = state().balance.find((entry) => entry.nodeId === withdrawOxygen);
check('共享同频道的视觉孤立模块仍合并求解',
  near(processData(railElectrolyzer.id)?.count, 1)
    && near(depositPort?.flow, 888)
    && near(withdrawPort?.flow, 888)
    && near(depositPort?.net, 0)
    && near(withdrawPort?.net, 0)
    && state().poolPorts.length === 2
    && state().poolBalance.length === 1 && near(state().poolBalance[0].net, 0)
    && state().diagnostics.length === 0,
  { count: processData(railElectrolyzer.id)?.count, depositPort, withdrawPort });

// 拆分后仍只有一份整数节点预算，不能让每个独立分量各获得完整额度。
state().resetCanvas();
const budgetPalmA = state().addProcessNode('p:DewPalm', { x: 0, y: 0 });
state().setPlantConfig(budgetPalmA, { wild: false, mutation: null });
const budgetPalmWoodA = edgeOf(budgetPalmA, 'PalmWood', 'out')!.target;
state().setExternalPort(budgetPalmWoodA, { mode: 'pin', value: 200 });
const budgetPalmB = state().addProcessNode('p:DewPalm', { x: 1200, y: 0 });
state().setPlantConfig(budgetPalmB, { wild: false, mutation: null });
const budgetPalmWoodB = edgeOf(budgetPalmB, 'PalmWood', 'out')!.target;
state().setExternalPort(budgetPalmWoodB, { mode: 'pin', value: 200 });
const sharedBudgetResult = solveGraph(state().nodes, state().edges, { maxIntegerSearchNodes: 3 });
const sharedBudgetCounts = [budgetPalmA, budgetPalmB].map((nodeId) => {
  const node = sharedBudgetResult.nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'process' ? node.data.count : undefined;
});
check('两个独立整数分量共享 3 个搜索节点，耗尽时整图保持待求',
  sharedBudgetResult.solveIncomplete?.reason === 'integer-node-budget'
    && sharedBudgetResult.solveIncomplete.exploredNodes === 3
    && sharedBudgetResult.solveIncomplete.nodeBudget === 3
    && sharedBudgetCounts.every((count) => count == null)
    && sharedBudgetResult.balance.length === 0
    && Object.keys(sharedBudgetResult.solveTrace.processes).length === 0,
  {
    solveIncomplete: sharedBudgetResult.solveIncomplete,
    counts: sharedBudgetCounts,
    balance: sharedBudgetResult.balance,
  });

// cap 调校把主发电倍率和独立的安装数维护 Driver 投影到同一可见节点。两者
// 可以各自优化，但芯片维护失败时不能继续发布“已享受 Buff”的主发电结果。
state().resetCanvas();
const tunedGenerator = state().addProcessNode('b:HydrogenGenerator#0', { x: 0, y: 0 });
if ((processData(tunedGenerator)?.recipeIds?.length ?? 0) === 0) {
  state().addRecipeToProcess(tunedGenerator, 'b:HydrogenGenerator#0');
}
state().setProcessCount(tunedGenerator, 3);
state().setGeneratorTuneConfig(tunedGenerator, { enabled: true, tunerMachinery: 0 });
const tunedFuelEdge = edgeOf(tunedGenerator, 'Hydrogen', 'in')!;
const tunedFuelRate = (tunedFuelEdge.data as { rate?: number } | undefined)?.rate ?? 0;
state().setExternalPort(tunedFuelEdge.source, { mode: 'pin', value: -tunedFuelRate });
const tuneMaintenanceEdge = state().edges.find((edge) => (
  edge.target === tunedGenerator
    && materialIdOf(edge.source) === POWER_STATION_TOOLS_MATERIAL_ID
    && (edge.data as { generatorTuneMaintenance?: boolean } | undefined)?.generatorTuneMaintenance
))!;
const tuneMaintenanceRate = (tuneMaintenanceEdge.data as { rate?: number } | undefined)?.rate ?? 0;
state().setExternalPort(tuneMaintenanceEdge.source, { mode: 'pin', value: -tuneMaintenanceRate });
check('调校维护分量冲突时，同一发电机的 Buff 主配方也保持待求',
  tuneMaintenanceRate > 0
    && tunedFuelRate > 0
    && state().diagnostics.some((diagnostic) => diagnostic.blocking
      && diagnostic.subjects.some((subject) => subject.nodeId === tunedGenerator))
    && state().solveTrace.processes[tunedGenerator]?.actualScale == null
    && state().solveTrace.edges[tunedFuelEdge.id]?.value == null
    && state().solveTrace.edges[tuneMaintenanceEdge.id]?.value == null,
  {
    process: state().solveTrace.processes[tunedGenerator],
    fuel: state().solveTrace.edges[tunedFuelEdge.id],
    maintenance: state().solveTrace.edges[tuneMaintenanceEdge.id],
    diagnostics: state().diagnostics,
  });

console.log(failures === 0
  ? '\n多分量独立求解回归全部通过 ✅'
  : `\n多分量独立求解回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
