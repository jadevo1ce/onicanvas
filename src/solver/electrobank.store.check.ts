import { configureMaterialDetailDriver } from '../components/MaterialDetail';
import {
  ELECTROBANK_PROCESS_SPECS,
  ELECTROBANK_EXPLOSION_PROCESS_SPECS,
  electrobankProcessOutputs,
} from '../data/electrobankModel';
import {
  driverTransformOutputs,
  driverTransformsConsuming,
  processById,
} from '../data/processes';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';

const st = () => useStore.getState();
let failures = 0;
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || !detail ? '' : `：${detail}`}`);
  if (!ok) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);

type GraphPort = { dir: 'in' | 'out'; materialId: string; rate: number; pending: boolean; nodeId: string };
type ExplosionDriverData = {
  ratio: number;
  transformId?: string;
  group?: string;
  nameOnly?: boolean;
  sub?: string;
};
const graphPorts = (processNodeId: string): GraphPort[] => st().edges.flatMap((edge): GraphPort[] => {
  const dir = edge.target === processNodeId ? 'in' : edge.source === processNodeId ? 'out' : undefined;
  if (!dir) return [];
  const nodeId = dir === 'in' ? edge.source : edge.target;
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  if (node?.data.kind !== 'material') return [];
  const data = edge.data as { rate?: number; pending?: boolean } | undefined;
  return [{
    dir,
    materialId: (node.data as MaterialNodeData).materialId,
    rate: data?.rate ?? 0,
    pending: !!data?.pending,
    nodeId,
  }];
});
const explosionEdges = (transformId: string) => st().edges.filter((edge) => (
  (edge.data as { driver?: ExplosionDriverData } | undefined)?.driver?.transformId === transformId
));
const materialIdOf = (nodeId: string) => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};

for (const spec of ELECTROBANK_PROCESS_SPECS) {
  const process = processById.get(spec.processId);
  if (!process) {
    check(`${spec.name} 已注册`, false);
    continue;
  }

  const expectedOutputs = electrobankProcessOutputs(spec);
  for (const anchor of [
    { materialId: spec.inputMaterialId, side: 'dest' as const },
    ...expectedOutputs.map((output) => ({ materialId: output.materialId, side: 'source' as const })),
  ]) {
    st().resetCanvas();
    const anchorNodeId = st().addMaterialNode(anchor.materialId, { x: 0, y: 0 });
    const processNodeId = st().addBareDriver(anchorNodeId, spec.processId, anchor.side);
    if (!processNodeId) {
      check(`${spec.name} 可从${anchor.materialId}入口创建`, false);
      continue;
    }
    configureMaterialDetailDriver(st(), processNodeId, process, anchor.materialId, anchor.side);
    const ports = graphPorts(processNodeId);
    const input = ports.find((port) => port.dir === 'in' && port.materialId === spec.inputMaterialId);
    check(`${spec.name} 从${anchor.materialId}入口复用锚点并补齐完整端口`,
      ports.length === 1 + expectedOutputs.length
      && near(input?.rate, spec.inputRateGs)
      && expectedOutputs.every((output) => ports.some((port) => (
        port.dir === 'out' && port.materialId === output.materialId && near(port.rate, output.rate)
      )))
      && !ports.some((port) => port.pending)
      && ports.some((port) => port.nodeId === anchorNodeId),
      JSON.stringify(ports));

    st().setProcessCount(processNodeId, 2);
    const driver = storeToLinear(st().nodes, st().edges).graph.drivers.find((candidate) => candidate.id === processNodeId);
    check(`${spec.name} 固定2台按同一规模驱动输入输出`, driver?.fixedCount === 2
      && near(st().balance.find((item) => item.materialId === spec.inputMaterialId)?.net, -2 * spec.inputRateGs)
      && expectedOutputs.every((output) => near(
        st().balance.find((item) => item.materialId === output.materialId)?.net,
        2 * output.rate,
      )),
      JSON.stringify({ driver, balance: st().balance }));

    const saved = st().exportCanvas();
    st().importCanvas(saved);
    const restored = st().nodes.find((node) => node.id === processNodeId)?.data as ProcessNodeData | undefined;
    check(`${spec.name} 保存恢复保留过程、台数与完整端口`,
      restored?.processId === spec.processId
      && restored.count === 2
      && restored.pinned === true
      && graphPorts(processNodeId).length === 1 + expectedOutputs.length
      && !graphPorts(processNodeId).some((port) => port.pending));
  }
}

st().resetCanvas();
const atomicDischarger = processById.get('b:LargeElectrobankDischarger#atomic');
const atomicInputId = st().addMaterialNode('SelfChargingElectrobank', { x: 0, y: 0 });
const atomicProcessId = st().addBareDriver(atomicInputId, 'b:LargeElectrobankDischarger#atomic', 'dest');
if (atomicDischarger && atomicProcessId) {
  configureMaterialDetailDriver(st(), atomicProcessId, atomicDischarger, 'SelfChargingElectrobank', 'dest');
  const ports = graphPorts(atomicProcessId);
  const heatEdge = st().edges.find((edge) => edge.source === atomicProcessId
    && materialIdOf(edge.target) === 'Heat');
  check('大型原子能放电画布为输入、热量、核尘埃三个独立端口',
    ports.length === 3
    && ports.some((port) => port.dir === 'out' && port.materialId === 'Heat')
    && ports.some((port) => port.dir === 'out' && port.materialId === 'Fallout'));
  check('大型原子能放电热量边显示绝对热流，不显示跨维度比例',
    !String((heatEdge?.data as { label?: string } | undefined)?.label ?? '').includes('0.01')
    && !String((heatEdge?.data as { label?: string } | undefined)?.label ?? '').includes('%'),
    JSON.stringify(heatEdge?.data));
} else {
  check('大型原子能放电过程可落到画布', false);
}

for (const spec of ELECTROBANK_EXPLOSION_PROCESS_SPECS) {
  const process = processById.get(spec.processId);
  const transform = driverTransformsConsuming(spec.inputMaterialId)
    .find((candidate) => candidate.id === spec.processId);
  if (!process || !transform) {
    check(`${spec.name} 过程与驱动变换均已注册`, false);
    continue;
  }
  const outputs = driverTransformOutputs(transform);
  const expectedHeatPerEvent = spec.entityId === 'SelfChargingElectrobank' ? 120 : 120_000;
  const anchors = [
    { materialId: spec.inputMaterialId, side: 'dest' as const },
    ...outputs.map((output) => ({ materialId: output.target, side: 'source' as const })),
  ];
  for (const anchor of anchors) {
    st().resetCanvas();
    const anchorNodeId = st().addMaterialNode(anchor.materialId, { x: 0, y: 0 });
    const processNodeId = st().addBareDriver(anchorNodeId, spec.processId, anchor.side);
    const edges = explosionEdges(spec.processId);
    const sourceNodeIds = new Set(edges.map((edge) => edge.source));
    const targets = new Map(edges.map((edge) => [materialIdOf(edge.target), edge] as const));
    check(`${spec.name} 从${anchor.materialId}入口落为驱动边且不创建过程节点`,
      processNodeId == null
      && !st().nodes.some((node) => node.data.kind === 'process'
        && (node.data as ProcessNodeData).processId === spec.processId)
      && edges.length === outputs.length
      && sourceNodeIds.size === 1
      && materialIdOf([...sourceNodeIds][0]) === spec.inputMaterialId
      && (anchor.materialId === spec.inputMaterialId
        ? sourceNodeIds.has(anchorNodeId)
        : targets.get(anchor.materialId)?.target === anchorNodeId),
      JSON.stringify({ nodes: st().nodes, edges }));
    check(`${spec.name} 从${anchor.materialId}入口补齐全部爆炸产物与事件标签`,
      outputs.every((output) => {
        const edge = targets.get(output.target);
        const driver = (edge?.data as { driver?: ExplosionDriverData } | undefined)?.driver;
        return !!edge
          && near(driver?.ratio, output.ratio)
          && driver?.nameOnly === true
          && driver.sub === output.sub
          && (edge.data as { label?: string } | undefined)?.label === '爆炸';
      })
      && edges.every((edge) => {
        const label = String((edge.data as { label?: string } | undefined)?.label ?? '');
        return !label.includes('0.01') && !label.includes('0.99');
      }),
      JSON.stringify(edges.map((edge) => edge.data)));

    const sourceNodeId = [...sourceNodeIds][0];
    const heatDriver = targets.get('Heat')?.data as { driver?: ExplosionDriverData } | undefined;
    check(`${spec.name}一个/周期正确投影为${expectedHeatPerEvent / 600}kDTU/s`,
      near((heatDriver?.driver?.ratio ?? 0) * spec.inputRateGs, expectedHeatPerEvent / 600));
    const linear = storeToLinear(st().nodes, st().edges).graph;
    const hidden = linear.drivers.find((candidate) => candidate.recipes.some((recipe) => (
      near(recipe.rates[sourceNodeId], -1)
      && outputs.every((output) => {
        const targetNodeId = targets.get(output.target)?.target;
        return targetNodeId != null && near(recipe.rates[targetNodeId], output.ratio);
      })
    )));
    check(`${spec.name} 多产物共享一个隐藏事件，只消耗一次移动电源`,
      !!hidden && hidden.recipes.length === 1,
      JSON.stringify(hidden));

    const saved = st().exportCanvas();
    st().importCanvas(saved);
    check(`${spec.name} 保存恢复保留驱动边拓扑且仍无过程节点`,
      explosionEdges(spec.processId).length === outputs.length
      && !st().nodes.some((node) => node.data.kind === 'process'
        && (node.data as ProcessNodeData).processId === spec.processId));
  }
}

// 模拟修复前保存的 120kDTU/个驱动边：首次载入的求解和展示都必须更新。
st().resetCanvas();
const legacyMetalSource = st().addMaterialNode('DisposableElectrobank_RawMetal', { x: 0, y: 0 });
st().addBareDriver(legacyMetalSource, 'explode:DisposableElectrobank_RawMetal', 'dest');
// setExternalPort 使用内部 g/s；一个金属电源为20kg。
st().setExternalPort(legacyMetalSource, { mode: 'pin', value: -20_000 / 600 });
const legacyCanvas = JSON.parse(st().exportCanvas());
for (const edge of legacyCanvas.edges) {
  if (edge.data?.driver?.transformId === 'explode:DisposableElectrobank_RawMetal') {
    edge.data.driver.ratio = 0.006;
    edge.data.driver.sub = '120 kDTU/个';
  }
}
st().importCanvas(JSON.stringify(legacyCanvas));
const heatDemand = explosionEdges('explode:DisposableElectrobank_RawMetal')[0]?.target;
if (heatDemand) st().setExternalPort(heatDemand, { mode: 'pin', value: 200 });
const restoredHeatEdge = explosionEdges('explode:DisposableElectrobank_RawMetal')[0];
check('旧金属电源画布首次载入按1个/周期产出200kDTU/s求解',
  near(st().balance.find((entry) => entry.nodeId === restoredHeatEdge?.target)?.flow, 200),
  JSON.stringify(st().balance));
const restoredHeatDriver = (restoredHeatEdge?.data as { driver?: ExplosionDriverData } | undefined)?.driver;
check('旧金属电源驱动边同步修正比例和120000kDTU/个说明',
  near(restoredHeatDriver?.ratio, 6) && restoredHeatDriver?.sub === '120000 kDTU/个',
  JSON.stringify(restoredHeatDriver));

st().resetCanvas();
const falloutNodeId = st().addMaterialNode('Fallout', { x: 0, y: 0 });
st().addBareDriver(falloutNodeId, 'explode:SelfChargingElectrobank', 'source');
const atomicEdges = explosionEdges('explode:SelfChargingElectrobank');
check('原子能爆炸画布输出 Heat 与 Fallout，不创建 NuclearWaste 节点',
  atomicEdges.some((edge) => materialIdOf(edge.target) === 'Heat')
  && atomicEdges.some((edge) => materialIdOf(edge.target) === 'Fallout')
  && !st().nodes.some((node) => node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === 'NuclearWaste'),
  JSON.stringify(atomicEdges));

st().resetCanvas();
console.log(failures === 0
  ? '\n移动电源充放电与爆炸 store/求解全部通过 ✅'
  : `\n移动电源充放电与爆炸 store/求解 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
