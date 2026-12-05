// 气液泵专项回归：材料覆盖、等质量双端口、上限求解、电力折算与原生证据。
import { evaluateProcessCalculation } from '../calculation/providers/registry';
import { configureMaterialDetailDriver } from '../components/MaterialDetail';
import {
  FLUID_PUMP_PROCESS_SPECS,
  PUMPABLE_GAS_IDS,
  PUMPABLE_LIQUID_IDS,
  fluidPumpProcessId,
} from '../data/fluidPumpModel';
import { powerSummaryForNodes } from '../data/powerModel';
import { processById, processesConsuming, processesProducing } from '../data/processes';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const state = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);

check('普通泵与小型泵均覆盖 29 种气体和 49 种液体',
  PUMPABLE_GAS_IDS.length === 29
  && PUMPABLE_LIQUID_IDS.length === 49
  && FLUID_PUMP_PROCESS_SPECS.length === 156,
  { gas: PUMPABLE_GAS_IDS.length, liquid: PUMPABLE_LIQUID_IDS.length });

const oxygenPumpId = fluidPumpProcessId('GasPump', 'Oxygen');
const oxygenMiniPumpId = fluidPumpProcessId('GasMiniPump', 'Oxygen');
const waterPumpId = fluidPumpProcessId('LiquidPump', 'Water');
const waterMiniPumpId = fluidPumpProcessId('LiquidMiniPump', 'Water');
const oxygenPump = processById.get(oxygenPumpId);
const oxygenMiniPump = processById.get(oxygenMiniPumpId);
const waterPump = processById.get(waterPumpId);
const waterMiniPump = processById.get(waterMiniPumpId);
check('气泵按 500g/s 等质量搬运氧气并记录 240W', !!oxygenPump
  && oxygenPump.inputs.length === 1
  && oxygenPump.outputs.length === 1
  && oxygenPump.inputs[0].materialId === 'Oxygen'
  && oxygenPump.outputs[0].materialId === 'Oxygen'
  && oxygenPump.inputs[0].rate === 500
  && oxygenPump.outputs[0].rate === 500
  && oxygenPump.powerConsumed === 240);
check('液泵按 10kg/s 等质量搬运水并记录 240W', !!waterPump
  && waterPump.inputs[0]?.materialId === 'Water'
  && waterPump.outputs[0]?.materialId === 'Water'
  && waterPump.inputs[0].rate === 10_000
  && waterPump.outputs[0].rate === 10_000
  && waterPump.powerConsumed === 240);
check('小型气泵按 50g/s 等质量搬运氧气并记录 60W', !!oxygenMiniPump
  && oxygenMiniPump.inputs[0]?.materialId === 'Oxygen'
  && oxygenMiniPump.outputs[0]?.materialId === 'Oxygen'
  && oxygenMiniPump.inputs[0].rate === 50
  && oxygenMiniPump.outputs[0].rate === 50
  && oxygenMiniPump.powerConsumed === 60);
check('小型液泵按 1kg/s 等质量搬运水并记录 60W', !!waterMiniPump
  && waterMiniPump.inputs[0]?.materialId === 'Water'
  && waterMiniPump.outputs[0]?.materialId === 'Water'
  && waterMiniPump.inputs[0].rate === 1_000
  && waterMiniPump.outputs[0].rate === 1_000
  && waterMiniPump.powerConsumed === 60);
check('同一种流体的来源与去处都能发现对应泵',
  processesProducing('Oxygen').some((process) => process.id === oxygenPumpId)
  && processesProducing('Oxygen').some((process) => process.id === oxygenMiniPumpId)
  && processesConsuming('Oxygen').some((process) => process.id === oxygenPumpId)
  && processesConsuming('Oxygen').some((process) => process.id === oxygenMiniPumpId)
  && processesProducing('Water').some((process) => process.id === waterPumpId)
  && processesProducing('Water').some((process) => process.id === waterMiniPumpId)
  && processesConsuming('Water').some((process) => process.id === waterPumpId)
  && processesConsuming('Water').some((process) => process.id === waterMiniPumpId));

if (oxygenPump) {
  const bundle = evaluateProcessCalculation(oxygenPump);
  const input = bundle.visiblePorts.find((port) => port.direction === 'input');
  const output = bundle.visiblePorts.find((port) => port.direction === 'output');
  check('泵 Provider 同时给输入、输出和铭牌功率提供原生证据',
    bundle.providerId === 'fluid-pump'
    && input?.materialId === 'Oxygen'
    && output?.materialId === 'Oxygen'
    && input.solverCoefficient.exact.kind === 'quantity'
    && input.solverCoefficient.exact.value === 500
    && output.solverCoefficient.exact.kind === 'quantity'
    && output.solverCoefficient.exact.value === 500
    && bundle.metrics['fluid-pump.nameplate-power']?.exact.kind === 'quantity'
    && bundle.metrics['fluid-pump.nameplate-power'].exact.value === 240
    && bundle.evidence.allEvidence().every((evidence) => evidence.coverage.mode === 'native'));
}

if (oxygenMiniPump) {
  const bundle = evaluateProcessCalculation(oxygenMiniPump);
  const input = bundle.visiblePorts.find((port) => port.direction === 'input');
  const output = bundle.visiblePorts.find((port) => port.direction === 'output');
  check('小型泵复用原生解释 Provider，并使用自己的流量与铭牌功率',
    bundle.providerId === 'fluid-pump'
    && input?.solverCoefficient.exact.kind === 'quantity'
    && input.solverCoefficient.exact.value === 50
    && output?.solverCoefficient.exact.kind === 'quantity'
    && output.solverCoefficient.exact.value === 50
    && bundle.metrics['fluid-pump.nameplate-power']?.exact.kind === 'quantity'
    && bundle.metrics['fluid-pump.nameplate-power'].exact.value === 60
    && bundle.evidence.allEvidence().every((evidence) => evidence.coverage.mode === 'native'));
}

function graphMaterialPorts(processNodeId: string) {
  return state().edges.flatMap((edge) => {
    const direction = edge.target === processNodeId ? 'input' : edge.source === processNodeId ? 'output' : undefined;
    if (!direction) return [];
    const nodeId = direction === 'input' ? edge.source : edge.target;
    const node = state().nodes.find((candidate) => candidate.id === nodeId);
    if (node?.data.kind !== 'material') return [];
    return [{
      direction,
      nodeId,
      materialId: (node.data as MaterialNodeData).materialId,
      rate: Number((edge.data as { rate?: number } | undefined)?.rate),
    }];
  });
}

for (const side of ['source', 'dest'] as const) {
  state().resetCanvas();
  const anchorId = state().addMaterialNode('Oxygen', { x: 0, y: 0 });
  const processNodeId = state().addBareDriver(anchorId, oxygenPumpId, side);
  if (processNodeId && oxygenPump) {
    configureMaterialDetailDriver(state(), processNodeId, oxygenPump, 'Oxygen', side);
  }
  const processNode = state().nodes.find((node) => node.id === processNodeId && node.data.kind === 'process');
  const ports = processNode ? graphMaterialPorts(processNode.id) : [];
  const input = ports.find((port) => port.direction === 'input');
  const output = ports.find((port) => port.direction === 'output');
  const data = processNode?.data as ProcessNodeData | undefined;
  check(`从${side === 'source' ? '来源' : '去处'}添加气泵会拆出泵前/泵后两个氧气节点并复用锚点`,
    !!processNode
    && ports.length === 2
    && input?.materialId === 'Oxygen'
    && output?.materialId === 'Oxygen'
    && input.nodeId !== output.nodeId
    && (side === 'source' ? output.nodeId === anchorId : input.nodeId === anchorId)
    && input.rate === 500
    && output.rate === 500
    && data?.mode === undefined,
    { anchorId, ports, data });
}

// 250g/s 的下游需求只占半台标准气泵；清空数量后按需求计算实际耗电规模。
state().resetCanvas();
const outputAnchorId = state().addMaterialNode('Oxygen', { x: 0, y: 0 });
const pumpNodeId = state().addBareDriver(outputAnchorId, oxygenPumpId, 'source');
if (pumpNodeId && oxygenPump) {
  configureMaterialDetailDriver(state(), pumpNodeId, oxygenPump, 'Oxygen', 'source');
}
const pumpNode = state().nodes.find((node) => node.id === pumpNodeId && node.data.kind === 'process');
if (pumpNode) {
  state().setProcessCount(pumpNode.id, 2);
  state().setProcessCount(pumpNode.id, undefined);
  state().setExternalPort(outputAnchorId, { mode: 'pin', value: 250 });
  state().solve();
  const trace = state().solveTrace.processes[pumpNode.id];
  const power = powerSummaryForNodes(state().nodes, state().solveTrace.processes);
  check('250g/s 需求自动求得实际 0.5 台',
    state().conflict == null && near(trace?.actualScale, 0.5),
    { conflict: state().conflict, trace });
  check('电力按实际 0.5 台折算为平均 120W、72kJ/周期',
    near(power.consumedW, 120) && near(power.consumedKJPerCycle, 72), power);
} else {
  check('自动数量测试成功创建气泵节点', false);
}

// 25g/s 的下游需求占半台小型气泵，用于防止其错误复用标准泵铭牌数据。
state().resetCanvas();
const miniOutputAnchorId = state().addMaterialNode('Oxygen', { x: 0, y: 0 });
const miniPumpNodeId = state().addBareDriver(miniOutputAnchorId, oxygenMiniPumpId, 'source');
if (miniPumpNodeId && oxygenMiniPump) {
  configureMaterialDetailDriver(state(), miniPumpNodeId, oxygenMiniPump, 'Oxygen', 'source');
}
const miniPumpNode = state().nodes.find((node) => node.id === miniPumpNodeId && node.data.kind === 'process');
if (miniPumpNode) {
  state().setProcessCount(miniPumpNode.id, 2);
  state().setProcessCount(miniPumpNode.id, undefined);
  state().setExternalPort(miniOutputAnchorId, { mode: 'pin', value: 25 });
  state().solve();
  const trace = state().solveTrace.processes[miniPumpNode.id];
  const power = powerSummaryForNodes(state().nodes, state().solveTrace.processes);
  check('25g/s 需求自动求得实际 0.5 台',
    state().conflict == null && near(trace?.actualScale, 0.5),
    { conflict: state().conflict, trace });
  check('小型气泵电力按实际 0.5 台折算为平均 30W、18kJ/周期',
    near(power.consumedW, 30) && near(power.consumedKJPerCycle, 18), power);
} else {
  check('自动数量测试成功创建小型气泵节点', false);
}

state().resetCanvas();
console.log(failures === 0 ? '\n气液泵专项回归全部通过 ✅' : `\n气液泵专项回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
