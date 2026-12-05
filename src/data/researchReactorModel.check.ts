// Run: node --import tsx src/data/researchReactorModel.check.ts
import { readFileSync } from 'node:fs';
import { evaluateProcessCalculation } from '../calculation/providers/registry';
import { driverKindOf } from '../components/detail/driverRegistry';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import { processById } from './processes';
import {
  RESEARCH_REACTOR_DIRECT_HEAT_KDTU_S,
  RESEARCH_REACTOR_FUEL_RATE_G_S,
  RESEARCH_REACTOR_PROCESS_ID,
  RESEARCH_REACTOR_WASTE_RATE_G_S,
  RESEARCH_REACTOR_WATER_MAX_TEMP_C,
  normalizeResearchReactorNodeConfig,
  researchReactorNodePorts,
} from './researchReactorModel';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
};
const near = (actual: number, expected: number, tolerance = 1e-6) =>
  Math.abs(actual - expected) <= tolerance;

const direct = researchReactorNodePorts();
const reactorIcon = readFileSync(new URL('../../public/oni-icons/NuclearReactor.png', import.meta.url));
check('研究性反应堆图标资源存在且为 PNG',
  reactorIcon.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
check('默认使用直接热量模式', direct.meta.config.mode === 'heat');
check('满负荷燃料为 10 kg/周期', near(RESEARCH_REACTOR_FUEL_RATE_G_S * 600 / 1000, 10));
check('废料质量倍率为 100，输出 1000 kg/周期', near(RESEARCH_REACTOR_WASTE_RATE_G_S * 600 / 1000, 1000));
check('60 kg 满堆芯输出 6000 kDTU/s 直接热量', direct.outputs.some((port) =>
  port.materialId === 'Heat' && port.rate === RESEARCH_REACTOR_DIRECT_HEAT_KDTU_S));
check('直接热量模式不生成水或蒸汽端口', [...direct.inputs, ...direct.outputs]
  .every((port) => port.materialId !== 'Water' && port.materialId !== 'Steam'));

const coolant = researchReactorNodePorts({ mode: 'coolant', coolantInputTempC: 25 });
const water = coolant.inputs.find((port) => port.materialId === 'Water');
const steam = coolant.outputs.find((port) => port.materialId === 'Steam');
check('25°C 水冷模式按 6000 kDTU/s 反推约 3.829 kg/s', near((water?.rate ?? 0) / 1000, 3.8287, 0.0001), water);
check('水冷模式质量守恒并输出 400°C 蒸汽', !!water && !!steam
  && near(water.rate, steam.rate)
  && steam.temperatureC === 400);
check('水冷模式不再重复输出 Heat', !coolant.outputs.some((port) => port.materialId === 'Heat'));

const clamped = normalizeResearchReactorNodeConfig({ mode: 'coolant', coolantInputTempC: 500 });
check('入口水温限制在液态稳定上限', clamped.coolantInputTempC === RESEARCH_REACTOR_WATER_MAX_TEMP_C);

const reactorProcess = processById.get(RESEARCH_REACTOR_PROCESS_ID);
if (!reactorProcess) throw new Error('Missing Research Reactor process');
check('研究性反应堆绑定独立 Provider', reactorProcess.calculation.providerId === 'research-reactor');
check('研究性反应堆进入专用驱动面板', driverKindOf(reactorProcess) === 'researchReactor');
for (const config of [
  { mode: 'heat' as const, coolantInputTempC: 25 },
  { mode: 'coolant' as const, coolantInputTempC: 25 },
]) {
  const expected = researchReactorNodePorts(config);
  const bundle = evaluateProcessCalculation(reactorProcess, { researchReactor: config });
  const expectedPorts = [
    ...expected.inputs.map((port) => `input:${port.materialId}:${port.rate}`),
    ...expected.outputs.map((port) => `output:${port.materialId}:${port.rate}`),
  ].sort();
  const actualPorts = bundle.visiblePorts.map((port) => {
    if (port.solverCoefficient.exact.kind !== 'quantity') return `${port.direction}:${port.materialId}:?`;
    return `${port.direction}:${port.materialId}:${port.solverCoefficient.exact.value}`;
  }).sort();
  check(`${config.mode} Provider 与节点端口精确一致`, JSON.stringify(actualPorts) === JSON.stringify(expectedPorts), {
    expectedPorts,
    actualPorts,
  });
  check(`${config.mode} Provider 没有兼容债务`,
    bundle.evidence.allEvidence().every((item) => item.kind !== 'unexplained'));
}

const state = () => useStore.getState();
state().resetCanvas();
const nodeId = state().addProcessNode(RESEARCH_REACTOR_PROCESS_ID, { x: 0, y: 0 });
const nodeData = () => state().nodes.find((node) => node.id === nodeId)?.data as ProcessNodeData | undefined;
const connectedMaterials = () => state().edges.flatMap((edge) => {
  const materialNodeId = edge.source === nodeId ? edge.target : edge.target === nodeId ? edge.source : undefined;
  const materialNode = state().nodes.find((node) => node.id === materialNodeId && node.data.kind === 'material');
  return materialNode ? [(materialNode.data as MaterialNodeData).materialId] : [];
}).sort();
check('落子默认激活直接热量模式', nodeData()?.researchReactor?.mode === 'heat'
  && JSON.stringify(connectedMaterials()) === JSON.stringify(['EnrichedUranium', 'Heat', 'NuclearWaste']));

state().setResearchReactorConfig(nodeId, { mode: 'coolant', coolantInputTempC: 25 });
check('切换水冷模式原子替换 Heat 为 Water/Steam 端口', nodeData()?.researchReactor?.mode === 'coolant'
  && JSON.stringify(connectedMaterials()) === JSON.stringify(['EnrichedUranium', 'NuclearWaste', 'Steam', 'Water']));
const steamEdge = state().edges.find((edge) => edge.source === nodeId
  && state().nodes.find((node) => node.id === edge.target)?.data.kind === 'material'
  && (state().nodes.find((node) => node.id === edge.target)?.data as MaterialNodeData).materialId === 'Steam');
check('画布蒸汽输出锁定 400°C', (steamEdge?.data as { temperatureC?: number; fixedProducerTemperature?: boolean } | undefined)?.temperatureC === 400
  && (steamEdge?.data as { fixedProducerTemperature?: boolean } | undefined)?.fixedProducerTemperature === true);

if (failures > 0) process.exit(1);
console.log('\n研究性反应堆模型检查全部通过 ✅');
