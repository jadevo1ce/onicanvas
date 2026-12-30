// 制冰机接线与实际求解回归：node --import tsx src/solver/iceMachine.store.check.ts
import { materialPlacementIntents } from '../calculation/capabilities/materialCapabilities';
import { edgeCalculationEvidenceRef } from '../calculation/integration/graphEvidence';
import { driverKindOf } from '../components/detail/driverRegistry';
import {
  DEFAULT_ICE_MACHINE_NODE_CONFIG,
  ICE_MACHINE_ENVIRONMENT_HEAT_KDTU_S,
  ICE_MACHINE_PROCESS_ID,
  ICE_MACHINE_TARGET_TEMPERATURE_C,
  iceMachineNodePorts,
} from '../data/iceMachineModel';
import { powerSummaryForNodes } from '../data/powerModel';
import { processById } from '../data/processes';
import { useStore } from '../store';
import { compileSystemGraph, type SystemSourceGraph } from '../systems/systemGraph';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import { solveIntMinMax } from '@engine-test/linsolve';
import { storeToLinear } from '../calculation/integration/store-bridge';

const state = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
};
const near = (left: number | undefined, right: number) => (
  left != null && Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(left), Math.abs(right))
);
type GraphPort = Readonly<{
  nodeId: string;
  direction: 'input' | 'output';
  materialId: string;
  rate: number;
  temperatureC?: number;
  fixedProducerTemperature?: boolean;
}>;
const graphPorts = (processNodeId: string): readonly GraphPort[] => state().edges.flatMap((edge): GraphPort[] => {
  const direction = edge.target === processNodeId
    ? 'input' as const
    : edge.source === processNodeId
      ? 'output' as const
      : undefined;
  if (!direction) return [];
  const materialNodeId = direction === 'input' ? edge.source : edge.target;
  const node = state().nodes.find((candidate) => candidate.id === materialNodeId);
  if (node?.data.kind !== 'material') return [];
  const data = edge.data as { rate?: number; temperatureC?: number; fixedProducerTemperature?: boolean } | undefined;
  return [{
    nodeId: materialNodeId,
    direction,
    materialId: (node.data as MaterialNodeData).materialId,
    rate: data?.rate ?? 0,
    temperatureC: data?.temperatureC,
    fixedProducerTemperature: data?.fixedProducerTemperature,
  }];
});
const port = (ports: readonly GraphPort[], materialId: string, direction: GraphPort['direction']) => (
  ports.find((candidate) => candidate.materialId === materialId && candidate.direction === direction)
);
const requiredPort = (processNodeId: string, materialId: string, direction: GraphPort['direction']) => {
  const found = port(graphPorts(processNodeId), materialId, direction);
  if (!found) throw new Error(`缺少 ${processNodeId} 的 ${materialId} ${direction} 端口`);
  return found;
};

const catalogProcess = processById.get(ICE_MACHINE_PROCESS_ID);
check('制冰机过程进入专用驱动面板', !!catalogProcess && driverKindOf(catalogProcess) === 'iceMachine');

state().resetCanvas();
state().setAutoSolve(false);
const processNodeId = state().addProcessNode(ICE_MACHINE_PROCESS_ID, { x: 0, y: 0 });
let ports = graphPorts(processNodeId);
let data = state().nodes.find((node) => node.id === processNodeId)?.data as ProcessNodeData | undefined;
const defaultModel = iceMachineNodePorts(DEFAULT_ICE_MACHINE_NODE_CONFIG);
check('放置后只消耗水，产出冰并向环境排热',
  data?.recipeIds?.includes(ICE_MACHINE_PROCESS_ID) === true
  && data.iceMachine?.inputTemperatureC === 20
  && data.iceMachine.outputMaterialId === 'Ice'
  && ports.length === 3
  && near(port(ports, 'Water', 'input')?.rate, defaultModel.meta.throughputGs)
  && near(port(ports, 'Ice', 'output')?.rate, defaultModel.meta.throughputGs)
  && near(port(ports, 'Heat', 'output')?.rate, 16)
  && !port(ports, 'Heat', 'input')
  && port(ports, 'Heat', 'output')?.temperatureC == null
  && !port(ports, 'Heat', 'output')?.fixedProducerTemperature,
  ports);
check('入口水与固体产物边保留温度语义',
  port(ports, 'Water', 'input')?.temperatureC === 20
  && port(ports, 'Ice', 'output')?.temperatureC === ICE_MACHINE_TARGET_TEMPERATURE_C
  && port(ports, 'Ice', 'output')?.fixedProducerTemperature === true,
  ports);

state().setIceMachineConfig(processNodeId, { inputTemperatureC: 40, outputMaterialId: 'Snow' });
ports = graphPorts(processNodeId);
data = state().nodes.find((node) => node.id === processNodeId)?.data as ProcessNodeData | undefined;
const snowModel = iceMachineNodePorts({ inputTemperatureC: 40, outputMaterialId: 'Snow' });
check('切换到 40°C 制雪会原子替换产物并重算质量吞吐',
  data?.iceMachine?.inputTemperatureC === 40
  && data.iceMachine.outputMaterialId === 'Snow'
  && !port(ports, 'Ice', 'output')
  && near(port(ports, 'Water', 'input')?.rate, snowModel.meta.throughputGs)
  && near(port(ports, 'Snow', 'output')?.rate, snowModel.meta.throughputGs)
  && port(ports, 'Water', 'input')?.temperatureC === 40
  && port(ports, 'Snow', 'output')?.temperatureC === ICE_MACHINE_TARGET_TEMPERATURE_C,
  ports);
check('切换产物和水温仍只保留向环境排热的输出',
  ports.filter((candidate) => candidate.materialId === 'Heat').length === 1
  && near(port(ports, 'Heat', 'output')?.rate, ICE_MACHINE_ENVIRONMENT_HEAT_KDTU_S)
  && !port(ports, 'Heat', 'input'),
  ports);

// 画布端口正确还不够：实际 LP 配方必须包含 Snow，并采用当前水温的系数。
const snowOutput = requiredPort(processNodeId, 'Snow', 'output');
const waterInput = requiredPort(processNodeId, 'Water', 'input');
const heatOutput = requiredPort(processNodeId, 'Heat', 'output');
const { graph: snowGraph } = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
const snowRecipe = snowGraph.drivers.find((driver) => driver.id === processNodeId)?.recipes[0];
check('40°C 制雪进入求解器时保留水雪守恒与原生精确系数',
  near(snowRecipe?.rates[waterInput.nodeId], -snowModel.meta.throughputGs)
  && near(snowRecipe?.rates[snowOutput.nodeId], snowModel.meta.throughputGs)
  && near(snowRecipe?.rates[heatOutput.nodeId], 16)
  && snowRecipe?.exactRates?.[heatOutput.nodeId] != null
  && snowRecipe?.exactRates?.[waterInput.nodeId] != null
  && snowRecipe.exactRates[snowOutput.nodeId] != null,
  snowRecipe);

// 数量留空，按 60 kg/周期的需求运行；改变水温只改变运行数量、功率与热量。
state().setProcessCount(processNodeId, undefined);
state().setExternalPort(snowOutput.nodeId, { mode: 'pin', value: 100 });
for (const inputTemperatureC of [40, 20, 95]) {
  state().setIceMachineConfig(processNodeId, { inputTemperatureC, outputMaterialId: 'Snow' });
  const { graph } = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
  const solved = solveIntMinMax(graph);
  const solvedFlow = (materialNodeId: string) => solved.edges.find((edge) => (
    edge.driver === processNodeId && edge.material === materialNodeId
  ));
  const throughput = iceMachineNodePorts({ inputTemperatureC, outputMaterialId: 'Snow' }).meta.throughputGs;
  const actualScale = 100 / throughput;
  check(`${inputTemperatureC}°C 水制雪满足 100g/s 需求，水、雪和环境排热同步缩放`,
    solved.status === 'determined'
    && solvedFlow(waterInput.nodeId)?.determined === true
    && solvedFlow(snowOutput.nodeId)?.determined === true
    && near(solvedFlow(waterInput.nodeId)?.value, 100)
    && near(solvedFlow(snowOutput.nodeId)?.value, 100)
    && near(solvedFlow(heatOutput.nodeId)?.value, ICE_MACHINE_ENVIRONMENT_HEAT_KDTU_S * actualScale),
    solved);

  state().calculateNow();
  const trace = state().solveTrace.processes[processNodeId];
  const power = powerSummaryForNodes(state().nodes, state().solveTrace.processes);
  const nodeData = state().nodes.find((node) => node.id === processNodeId)?.data as ProcessNodeData | undefined;
  check(`${inputTemperatureC}°C 制雪结果回填自动计算的数量与功率`,
    state().conflict == null
    && trace?.determined === true
    && near(trace.actualScale, actualScale)
    && near(nodeData?.count, actualScale) && nodeData?.pinned === false
    && near(power.consumedW, 240 * actualScale)
    && near(state().balance.find((row) => row.nodeId === heatOutput.nodeId)?.net, 16 * actualScale)
    && near(state().balance.find((row) => row.nodeId === waterInput.nodeId)?.net, -100)
    && near(state().balance.find((row) => row.nodeId === snowOutput.nodeId)?.net, 0),
    { conflict: state().conflict, trace, power, nodeData });
}
state().setExternalPort(snowOutput.nodeId, { mode: 'pin', value: 1000 });
state().calculateNow();
check('自动数量可随需求增加到超过一台',
  state().conflict == null && (state().solveTrace.processes[processNodeId]?.actualScale ?? 0) > 1,
  state().solveTrace);
state().setProcessCount(processNodeId, 1);
state().calculateNow();
check('明确填写一台后，无法满足的雪需求仍报告冲突',
  state().conflict != null, state().solveTrace);

// 满载运行与来回切换产物同样不能被默认 20°C 配方覆盖。
state().resetCanvas();
const fullLoadId = state().addProcessNode(ICE_MACHINE_PROCESS_ID, { x: 0, y: 0 });
state().setProcessCount(fullLoadId, 1);
for (const outputMaterialId of ['Ice', 'Snow', 'Ice'] as const) {
  state().setIceMachineConfig(fullLoadId, { inputTemperatureC: 40, outputMaterialId });
  state().calculateNow();
  const currentPorts = graphPorts(fullLoadId);
  const water = requiredPort(fullLoadId, 'Water', 'input');
  const solid = requiredPort(fullLoadId, outputMaterialId, 'output');
  check(`40°C 满载切换到 ${outputMaterialId} 后，质量流、温度与功率保持一致`,
    state().conflict == null
    && currentPorts.length === 3
    && near(water.rate, snowModel.meta.throughputGs)
    && near(solid.rate, snowModel.meta.throughputGs)
    && water.temperatureC === 40
    && solid.temperatureC === ICE_MACHINE_TARGET_TEMPERATURE_C
    && solid.fixedProducerTemperature === true
    && near(state().balance.find((row) => row.materialId === 'Heat')?.net, 16)
    && near(state().balance.find((row) => row.nodeId === water.nodeId)?.net, -snowModel.meta.throughputGs)
    && near(state().balance.find((row) => row.nodeId === solid.nodeId)?.flow, snowModel.meta.throughputGs)
    && near(powerSummaryForNodes(state().nodes, state().solveTrace.processes).consumedW, 240),
    { ports: currentPorts, balance: state().balance });
}

// 旧文件以反向的 64 kDTU/s 热量输入表示净删热。恢复时不能新建独立热量节点，
// 也不能让折叠卡的旧输入方向或旧版端口证据覆盖真实排热。
const room = requiredPort(fullLoadId, 'Heat', 'output').nodeId;
const water = requiredPort(fullLoadId, 'Water', 'input').nodeId;
for (const folded of [false, true]) {
  if (folded) {
    useStore.setState({ nodes: state().nodes.map(node => ({
      ...node, selected: node.id === fullLoadId || node.id === water,
    })) });
    state().foldSelection('制冰');
  }
  const legacy: SystemSourceGraph = JSON.parse(state().exportCanvas());
  const group = legacy.nodes.find(node => node.data.kind === 'system')?.data;
  const scope = group?.kind === 'system' ? group.implementation : legacy;
  if (group?.kind === 'system') {
    group.implementation.ports.find(binding => binding.materialNodeId === room)!.direction = 'input';
  }
  const old = scope.edges.find(edge => edge.source === fullLoadId && edge.target === room)!;
  old.source = room;
  old.target = fullLoadId;
  old.data = { rate: 64, continuous: true, calculationEvidence: {
    schemaVersion: 1, nodeId: fullLoadId, providerId: 'ice-machine', providerVersion: 1,
    portKey: 'ice-machine/input/Heat/1',
  } };
  state().importCanvas(JSON.stringify(legacy));
  for (let round = 0; round < 2; round++) {
    if (round) state().importCanvas(state().exportCanvas());
    state().calculateNow();
    const heat = compileSystemGraph(state().sourceGraph).edges.filter(edge => edge.target === room || edge.source === room);
    const ref = heat.length === 1 ? edgeCalculationEvidenceRef(heat[0]) : undefined;
    check(`${folded ? '折叠' : '普通'}旧存档第 ${round + 1} 次导入仅向原热量节点排热`,
      heat.length === 1 && heat[0].id === old.id && heat[0].source === fullLoadId && heat[0].target === room
      && ref?.providerVersion === 2 && ref.portKey === 'ice-machine/output/Heat/1'
      && state().edges.some(edge => edge.target === room)
      && near(state().balance.find(row => row.nodeId === room)?.net, 16), heat);
  }
}

// 从糖心树的耗雪端添加制冰机，覆盖玩家的实际物质目录入口。
const snowIntent = materialPlacementIntents('Snow', 'output')
  .find((intent) => intent.process.id === ICE_MACHINE_PROCESS_ID);
check('雪的来源目录提供制冰机配置', snowIntent != null);
const treeScenarios = [
  { mode: 'nectar', outputId: 'SugarWater', demandKg: 40, trees: 1, outputKg: 80 },
  { mode: 'nectar', outputId: 'SugarWater', demandKg: 100, trees: 2, outputKg: 160 },
  { mode: 'seal', outputId: 'SpaceTreeNectarFeed', demandKg: 40, trees: 1, outputKg: 80 },
  { mode: 'wood', outputId: 'WoodLog', demandKg: 50, trees: 1, outputKg: 5 * 75 / 4.5 },
] as const;
for (const scenario of treeScenarios) {
  state().resetCanvas();
  const treeId = state().addProcessNode('p:SpaceTree', { x: 640, y: 0 });
  state().setPlantConfig(treeId, {
    wild: false, spaceTreeMode: scenario.mode, spaceTreeBranches: 5, spaceTreeLux: 10000,
  });
  const snowInput = requiredPort(treeId, 'Snow', 'input');
  const makerId = snowIntent && state().addMaterialPlacementIntent(snowInput.nodeId, snowIntent);
  if (!makerId) {
    check('从糖心树耗雪端成功添加制冰机', false);
    continue;
  }
  state().setIceMachineConfig(makerId, { inputTemperatureC: 40, outputMaterialId: 'Snow' });
  const output = requiredPort(treeId, scenario.outputId, 'output');
  state().setExternalPort(output.nodeId, { mode: 'pin', value: scenario.demandKg * 1000 / 600 });
  const { graph } = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
  check(`${scenario.mode} 模式共享耗雪库存，内部雪节点不自动挂图外供给`,
    requiredPort(makerId, 'Snow', 'output').nodeId === snowInput.nodeId
    && !graph.boundaries.some((boundary) => boundary.material === snowInput.nodeId),
    graph.boundaries);

  const snowDemandGs = scenario.trees * 100000 / 600;
  const actualScale = snowDemandGs / snowModel.meta.throughputGs;
  // 再算一次也不能把回填株数变成固定值，或丢失制冰机的动态配方。
  for (let repeat = 0; repeat < 2; repeat++) {
    state().calculateNow();
    const treeData = state().nodes.find((node) => node.id === treeId)?.data as ProcessNodeData | undefined;
    const makerTrace = state().solveTrace.processes[makerId];
    const treeTrace = state().solveTrace.processes[treeId];
    const waterNodeId = requiredPort(makerId, 'Water', 'input').nodeId;
    check(`${scenario.mode} 需求 ${scenario.demandKg}kg/周期，第${repeat + 1}次求解由制冰机供应全部雪`,
      state().conflict == null
      && makerTrace?.determined === true && near(makerTrace.actualScale, actualScale)
      && treeTrace?.determined === true && near(treeTrace.actualScale, scenario.trees)
      && treeData?.count === scenario.trees && !treeData.pinned
      && near(state().balance.find((row) => row.nodeId === snowInput.nodeId)?.net, 0)
      && near(state().balance.find((row) => row.nodeId === waterNodeId)?.net, -snowDemandGs)
      && near(state().balance.find((row) => row.nodeId === output.nodeId)?.flow, scenario.outputKg * 1000 / 600),
      { conflict: state().conflict, makerTrace, treeTrace, balance: state().balance });
  }
}

state().resetCanvas();
console.log(failures === 0
  ? '\n制冰机接线与求解检查通过 ✅'
  : `\n制冰机接线与求解：${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
