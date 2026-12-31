// Run: node --import tsx src/data/geothermalHeatPumpModel.check.ts
import { readFileSync } from 'node:fs';
import { geothermalAnnotations } from '../annotations/geothermalAnnotations';
import { evaluateProcessCalculation } from '../calculation/providers/registry';
import { driverKindOf } from '../components/detail/driverRegistry';
import { useStore } from '../store';
import { storeToLinear } from '../calculation/integration/store-bridge';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import {
  GEOTHERMAL_HEAT_PUMP_PROCESS_ID,
  geothermalHeatPumpNodeModel,
  geothermalInputTemperatureBounds,
  geothermalOutputTemperatureC,
} from './geothermalHeatPumpModel';
import { processById } from './processes';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
};
const near = (actual: number, expected: number, tolerance = 1e-6) =>
  Math.abs(actual - expected) <= tolerance;
const outputMass = (model: ReturnType<typeof geothermalHeatPumpNodeModel>, materialId: string) =>
  model.outputs.find((output) => output.materialId === materialId)?.massKg ?? 0;

for (const filename of ['GeothermalControllerEntity.png', 'GeothermalVentEntity.png']) {
  const icon = readFileSync(new URL(`../../public/oni-icons/${filename}`, import.meta.url));
  check(`${filename} 官方图标存在且为 PNG`,
    icon.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
}

const defaultModel = geothermalHeatPumpNodeModel();
check('默认 95°C 水经热泵输出 245°C', defaultModel.meta.inputTemperatureC === 95
  && defaultModel.meta.outputTemperatureC === 245);
check('默认 3 个排气口受 416 秒最短周期限制',
  defaultModel.meta.batchPeriodSeconds === 416
  && near(defaultModel.meta.inputRateKgS, 12_000 / 416));
check('95°C 水批次产生 11733.6 kg 蒸汽', near(outputMass(defaultModel, 'Steam'), 11_733.6));
check('95°C 水批次盐水与污染水按最终温度递归相变',
  near(outputMass(defaultModel, 'Salt'), 22.4)
  && near(outputMass(defaultModel, 'Dirt'), 4));
check('95°C 水批次保留三种基础岩石并加入铁锈',
  near(outputMass(defaultModel, 'IgneousRock'), 50)
  && near(outputMass(defaultModel, 'Granite'), 50)
  && near(outputMass(defaultModel, 'Obsidian'), 50)
  && near(outputMass(defaultModel, 'Rust'), 125));

const mixed = geothermalHeatPumpNodeModel({
  inputMode: 'mixture',
  inputs: [
    { materialId: 'MoltenGlass', share: 1, temperatureC: 1900 },
    { materialId: 'Water', share: 1, temperatureC: 20 },
  ],
});
check('混合入口温度按质量×比热容加权', near(
  mixed.meta.inputTemperatureC,
  (0.2 * 1900 + 4.179 * 20) / (0.2 + 4.179),
));
check('输出温度在中间区钳制到 1376.85°C',
  geothermalOutputTemperatureC(1300) === 1376.85);
check('超高温入口降温 150°C',
  geothermalOutputTemperatureC(1800) === 1650);

const crudeOilBounds = geothermalInputTemperatureBounds('CrudeOil');
check('地热热泵原油入口稳定范围包含±3°C相变缓冲',
  near(crudeOilBounds.min, -43.15)
  && near(crudeOilBounds.max, 402.85), crudeOilBounds);
const warmCrudeOil = geothermalHeatPumpNodeModel({
  inputs: [{ materialId: 'CrudeOil', share: 1, temperatureC: 251.9 }],
});
check('地热热泵401.9°C产物仍保持原油',
  warmCrudeOil.meta.outputTemperatureC === 401.9
  && outputMass(warmCrudeOil, 'CrudeOil') > 11_000
  && outputMass(warmCrudeOil, 'Petroleum') === 0);
const crackedCrudeOil = geothermalHeatPumpNodeModel({
  inputs: [{ materialId: 'CrudeOil', share: 1, temperatureC: 252.86 }],
});
check('地热热泵严格越过402.85°C后才把原油转为石油',
  near(crackedCrudeOil.meta.outputTemperatureC, 402.86)
  && outputMass(crackedCrudeOil, 'CrudeOil') === 0
  && outputMass(crackedCrudeOil, 'Petroleum') > 11_000);

const magmaThreshold = geothermalHeatPumpNodeModel({
  inputs: [{ materialId: 'Magma', share: 1, temperatureC: 1526.85 }],
});
const magmaStable = geothermalHeatPumpNodeModel({
  inputs: [{ materialId: 'Magma', share: 1, temperatureC: 1559.85 }],
});
check('1526.85°C 档位边界的岩浆在 1376.85°C 输出下凝固',
  outputMass(magmaThreshold, 'Magma') === 0);
check('1559.85°C 入口使输出高于1406.85°C低温触发线，岩浆保持液态',
  outputMass(magmaStable, 'Magma') > 11_000);
const magmaInsideHysteresis = geothermalHeatPumpNodeModel({
  inputs: [{ materialId: 'Magma', share: 1, temperatureC: 1558 }],
});
const magmaBelowTrigger = geothermalHeatPumpNodeModel({
  inputs: [{ materialId: 'Magma', share: 1, temperatureC: 1556.8 }],
});
check('地热热泵降温相变同样使用lowTemp-3°C触发线',
  magmaInsideHysteresis.meta.outputTemperatureC === 1408
  && outputMass(magmaInsideHysteresis, 'Magma') > 11_000
  && near(magmaBelowTrigger.meta.outputTemperatureC, 1406.8)
  && outputMass(magmaBelowTrigger, 'Magma') === 0);

const ironFrozen = geothermalHeatPumpNodeModel({
  inputs: [{ materialId: 'Magma', share: 1, temperatureC: 1626.85 }],
});
const ironMolten = geothermalHeatPumpNodeModel({
  inputs: [{ materialId: 'Magma', share: 1, temperatureC: 1684.85 }],
});
check('1626.85°C 档位边界的 250 kg 熔融铁实际凝固为铁',
  near(outputMass(ironFrozen, 'Iron'), 250)
  && outputMass(ironFrozen, 'MoltenIron') === 0);
check('1684.85°C 入口使输出高于1531.85°C低温触发线，熔融铁保持液态',
  outputMass(ironMolten, 'MoltenIron') >= 250);

const rare = geothermalHeatPumpNodeModel({
  inputs: [{ materialId: 'MoltenGlass', share: 1, temperatureC: 2226.85 }],
});
check('最高档包含 3 kg 富勒烯和 5 kg 铌',
  near(outputMass(rare, 'Fullerene'), 3)
  && near(outputMass(rare, 'Niobium'), 5));

const ventRates = ([1, 2, 3] as const).map((ventCount) =>
  geothermalHeatPumpNodeModel({ ventCount }).meta.inputRateKgS);
check('增加排气口不会降低长期吞吐，3 口达到 30 kg/s 入口的周期上限',
  ventRates[0] < ventRates[1] && ventRates[1] < ventRates[2]
  && near(ventRates[2], 12_000 / 416),
  ventRates);

const geothermalProcess = processById.get(GEOTHERMAL_HEAT_PUMP_PROCESS_ID);
if (!geothermalProcess) throw new Error('Missing Geothermal Heat Pump process');
check('地热热泵绑定独立 Provider',
  geothermalProcess.calculation.providerId === 'geothermal-heat-pump');
check('地热热泵进入专用驱动面板',
  driverKindOf(geothermalProcess) === 'geothermalHeatPump');
const bundle = evaluateProcessCalculation(geothermalProcess, {
  geothermalHeatPump: {
    ventCount: 3,
    inputMode: 'single',
    inputs: [{ materialId: 'Water', share: 1, temperatureC: 95 }],
  },
});
const expectedPorts = [
  ...defaultModel.inputs.map((port) => `input:${port.materialId}:${port.rate}`),
  ...defaultModel.outputs.map((port) => `output:${port.materialId}:${port.rate}`),
].sort();
const actualPorts = bundle.visiblePorts.map((port) => {
  if (port.solverCoefficient.exact.kind !== 'quantity') return `${port.direction}:${port.materialId}:?`;
  return `${port.direction}:${port.materialId}:${port.solverCoefficient.exact.value}`;
}).sort();
check('Provider 与批次模型端口精确一致',
  JSON.stringify(actualPorts) === JSON.stringify(expectedPorts),
  { expectedPorts, actualPorts });
check('Provider 没有兼容债务',
  bundle.evidence.allEvidence().every((item) => item.kind !== 'unexplained'));

const annotations = geothermalAnnotations({
  entityId: 'GeothermalControllerEntity',
  config: { ventCount: 3 },
});
check('节点下方显示地热排气口 ×3',
  annotations.some((annotation) =>
    annotation.kind === 'icon'
    && annotation.icon.kind === 'entity'
    && annotation.icon.id === 'GeothermalVentEntity'
    && annotation.value === '×3'));

const state = () => useStore.getState();
state().resetCanvas();
const nodeId = state().addProcessNode(GEOTHERMAL_HEAT_PUMP_PROCESS_ID, { x: 0, y: 0 });
const nodeData = () =>
  state().nodes.find((node) => node.id === nodeId)?.data as ProcessNodeData | undefined;
const connectedMaterials = () => state().edges.flatMap((edge) => {
  const materialNodeId = edge.source === nodeId
    ? edge.target
    : edge.target === nodeId ? edge.source : undefined;
  const materialNode = state().nodes.find((node) =>
    node.id === materialNodeId && node.data.kind === 'material');
  return materialNode ? [(materialNode.data as MaterialNodeData).materialId] : [];
}).sort();
check('落子后固定为唯一 1 座并激活默认端口',
  nodeData()?.count === 1
  && nodeData()?.pinned === true
  && nodeData()?.mode === undefined
  && nodeData()?.geothermalHeatPump?.ventCount === 3
  && JSON.stringify(connectedMaterials()) === JSON.stringify(
    ['Dirt', 'Granite', 'IgneousRock', 'Obsidian', 'Rust', 'Salt', 'Steam', 'Water'].sort(),
  ),
  connectedMaterials());
check('地热热泵不再保存运行模式', nodeData()?.mode === undefined, nodeData()?.mode);
const steamEdge = state().edges.find((edge) =>
  edge.source === nodeId
  && state().nodes.find((node) => node.id === edge.target)?.data.kind === 'material'
  && (state().nodes.find((node) => node.id === edge.target)?.data as MaterialNodeData).materialId === 'Steam');
check('所有输出边携带统一固定排放温度',
  (steamEdge?.data as { temperatureC?: number; fixedProducerTemperature?: boolean } | undefined)
    ?.temperatureC === 245
  && (steamEdge?.data as { fixedProducerTemperature?: boolean } | undefined)
    ?.fixedProducerTemperature === true);

state().setGeothermalHeatPumpConfig(nodeId, {
  ventCount: 1,
  inputMode: 'single',
  inputs: [{ materialId: 'MoltenGlass', share: 1, temperatureC: 2226.85 }],
});
check('切换入口和档位会原子替换动态端口',
  nodeData()?.geothermalHeatPump?.ventCount === 1
  && nodeData()?.mode === undefined
  && connectedMaterials().includes('Fullerene')
  && connectedMaterials().includes('Niobium')
  && connectedMaterials().includes('MoltenGlass')
  && !connectedMaterials().includes('Water'));

// #4：单排气口连续处理 12 t/794 s。上游仅供 1.58 kg/s 时，差额应记为缺口。
state().setGeothermalHeatPumpConfig(nodeId, {
  ventCount: 1,
  inputMode: 'single',
  inputs: [{ materialId: 'Brine', share: 1, temperatureC: -10 }],
});
const inlet = state().edges.find((edge) => edge.target === nodeId)!.source;
const source = state().addTestDriverNode({ x: -500, y: 0 });
const ports = (state().nodes.find((node) => node.id === source)!.data as ProcessNodeData).testDriver!.ports;
const outlet = ports.find((port) => port.direction === 'output')!;
state().removeTestDriverPort(source, ports.find((port) => port.direction === 'input')!.id);
state().setTestDriverPortMaterial(source, outlet.id, inlet);
state().setTestDriverPortAmount(source, outlet.id, 1.58 * 600); // kg/周期
state().setProcessCount(source, 1);
state().calculateNow();
const brine = state().balance.find((entry) => entry.nodeId === inlet);
const demandGs = 12_000_000 / 794;
const feed = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true }).graph
  .drivers.find(driver => driver.id === nodeId)?.recipes[0]?.rates[inlet];
check('单排气口的动态入口按当前浓盐水配方进入内核守恒式', feed != null && near(feed, -demandGs), feed);
check('单排气口供给不足时保留整批需求，并显示浓盐水缺口',
  state().conflict == null && nodeData()?.count === 1 && nodeData()?.pinned === true
  && brine?.materialId === 'Brine' && near(brine.flow, demandGs)
  && near(brine.net, 1580 - demandGs), brine);

const { nodes: batchNodes, edges: batchEdges } = state();
const projection = (nodes = batchNodes, edges = batchEdges) =>
  storeToLinear(nodes, edges, { autoSlackOpenEnds: true }).graph;
const inletRule = (graph: ReturnType<typeof projection>) => graph.boundaries.find(row => row.material === inlet);
check('地热批次专用入口的已核验缺口只计一次',
  state().solveTrace.verification?.complete === true && inletRule(projection())?.minimizeImport === true);
const limited = structuredClone(batchNodes);
const limit = limited.find(n => n.id === inlet)!.data as MaterialNodeData;
limit.externalPort = { mode: 'pin', value: -25 };
check('专用入口的显式上限不能被缺口规则绕过', inletRule(projection(limited))?.maxImport === 25);
const closed = structuredClone(batchNodes);
(closed.find(n => n.id === inlet)!.data as MaterialNodeData).settlement = 'all';
check('专用入口选择全部处理仍然闭合', !inletRule(projection(closed))
  && projection(closed).strictClosedMaterials?.includes(inlet) === true);
const second = { ...batchNodes.find(n => n.id === nodeId)!, id: 'another-pump' };
const feedEdge = batchEdges.find(e => e.source === inlet && e.target === nodeId)!;
const shared = projection([...batchNodes, second], [...batchEdges, { ...feedEdge, id: 'second-feed', target: second.id }]);
check('共享的中间节点不会因地热批次而开放外补',
  shared.drivers.filter(d => d.recipes.some(r => r.rates[inlet] < 0)).length === 2 && !inletRule(shared));

if (failures > 0) process.exit(1);
console.log('\n地热热泵模型检查全部通过 ✅');
