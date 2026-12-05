// MaterialDetail 配置式驱动入口回归：pnpm exec tsx src/solver/materialDetail.configured-paths.check.ts
// 覆盖历史失败锚点与复用移动电源充放电入口，并验证首次配置幂等、锚点复用、完整端口、零 pending。
import { configureMaterialDetailDriver, materialDetailPlantConfig } from '../components/MaterialDetail';
import { edgeCalculationEvidenceRef, resolveGraphPortEvidence } from '../calculation/integration/graphEvidence';
import { CRITTERTRAP_PREY, FLYTRAP_PREY } from '../data/liveCritter';
import { plantPorts } from '../data/plantModel';
import {
  bionicPorts,
  DEFAULT_BIONIC_CONFIG,
  defaultCritterPortsForProcess,
  processById,
  type ProcPort,
} from '../data/processes';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
let failures = 0;

const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || !detail ? '' : `：${detail}`}`);
  if (!ok) failures++;
};

type Side = 'source' | 'dest';
type AnchorCase = { processId: string; materialId: string; side: Side };
type Port = { dir: 'in' | 'out'; materialId: string; rate: number; pending: boolean; link: boolean };

const cases: AnchorCase[] = [
  { processId: 'd:bionic', materialId: 'Oxygen', side: 'dest' },
  { processId: 'd:bionic', materialId: 'Electrobank', side: 'dest' },
  { processId: 'd:bionic', materialId: 'CrudeOil', side: 'dest' },
  { processId: 'd:bionic', materialId: 'EmptyElectrobank', side: 'source' },
  { processId: 'd:bionic', materialId: 'LiquidGunk', side: 'source' },
  { processId: 'b:ElectrobankCharger#0', materialId: 'Electrobank', side: 'source' },
  { processId: 'b:ElectrobankCharger#0', materialId: 'EmptyElectrobank', side: 'dest' },
  { processId: 'b:SmallElectrobankDischarger#0', materialId: 'Electrobank', side: 'dest' },
  { processId: 'b:SmallElectrobankDischarger#0', materialId: 'EmptyElectrobank', side: 'source' },
  { processId: 'b:LargeElectrobankDischarger#0', materialId: 'Electrobank', side: 'dest' },
  { processId: 'b:LargeElectrobankDischarger#0', materialId: 'EmptyElectrobank', side: 'source' },
  { processId: 'p:FlyTrapPlant', materialId: 'Amber', side: 'source' },
  { processId: 'p:CritterTrapPlant', materialId: 'DirtyWater', side: 'dest' },
  { processId: 'p:CritterTrapPlant', materialId: 'LiveBeeBaby', side: 'dest' },
  { processId: 'p:CritterTrapPlant', materialId: 'PlantMeat', side: 'source' },
  { processId: 'p:GardenFoodPlant', materialId: 'Peat', side: 'dest' },
  { processId: 'p:GardenFoodPlant', materialId: 'GardenFoodPlantFood', side: 'source' },
  { processId: 'p:TubeWorm', materialId: 'Brine', side: 'dest' },
  { processId: 'c:Pacu:Algae', materialId: 'FishMeat', side: 'source' },
  { processId: 'c:Hatch:Dirt', materialId: 'Meat', side: 'source' },
  { processId: 'c:Squirrel:ForestTree', materialId: 'EggShell', side: 'source' },
];

const materialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};

const snapshotPorts = (processNodeId: string): Port[] => st().edges
  .flatMap((edge): Port[] => {
    const dir = edge.target === processNodeId ? 'in' : edge.source === processNodeId ? 'out' : undefined;
    if (!dir) return [];
    const materialId = materialIdOf(dir === 'in' ? edge.source : edge.target);
    if (!materialId) return [];
    const data = edge.data as { rate?: number; pending?: boolean; link?: boolean } | undefined;
    return [{ dir, materialId, rate: data?.rate ?? 0, pending: !!data?.pending, link: !!data?.link }];
  })
  .sort((a, b) => `${a.dir}:${a.materialId}`.localeCompare(`${b.dir}:${b.materialId}`));

const expectedPorts = (inputs: ProcPort[], outputs: ProcPort[]): Port[] => [
  ...inputs.map((port) => ({ dir: 'in' as const, materialId: port.materialId, rate: port.rate, pending: false, link: !!('link' in port && port.link) })),
  ...outputs.map((port) => ({ dir: 'out' as const, materialId: port.materialId, rate: port.rate, pending: false, link: !!('link' in port && port.link) })),
].sort((a, b) => `${a.dir}:${a.materialId}`.localeCompare(`${b.dir}:${b.materialId}`));

const samePorts = (actual: Port[], expected: Port[]): boolean => actual.length === expected.length && actual.every((port, index) => {
  const want = expected[index];
  return port.dir === want.dir
    && port.materialId === want.materialId
    && Math.abs(port.rate - want.rate) < 1e-6
    && port.pending === want.pending
    && port.link === want.link;
});

for (const testCase of cases) {
  const proc = processById.get(testCase.processId);
  if (!proc) {
    check(`${testCase.processId} 已注册`, false);
    continue;
  }

  const desired = proc.id === 'd:bionic'
    ? bionicPorts(DEFAULT_BIONIC_CONFIG)
    : proc.kind === 'plant'
      ? plantPorts(proc.entityId, materialDetailPlantConfig(proc, testCase.materialId, testCase.side))
      : defaultCritterPortsForProcess(proc) ?? { inputs: proc.inputs, outputs: proc.outputs };
  const expected = expectedPorts(desired.inputs, desired.outputs);

  st().resetCanvas();
  const anchorNodeId = st().addMaterialNode(testCase.materialId, { x: 0, y: 0 });
  const processNodeId = st().addBareDriver(anchorNodeId, proc.id, testCase.side);
  if (!processNodeId) {
    check(`${proc.id} via ${testCase.materialId} 创建驱动`, false);
    continue;
  }

  configureMaterialDetailDriver(st(), processNodeId, proc, testCase.materialId, testCase.side);
  const actual = snapshotPorts(processNodeId);
  const anchorEdge = st().edges.find((edge) => testCase.side === 'dest'
    ? edge.source === anchorNodeId && edge.target === processNodeId
    : edge.source === processNodeId && edge.target === anchorNodeId);
  const duplicateKeys = actual.filter((port, index, all) => all.findIndex((candidate) => (
    candidate.dir === port.dir && candidate.materialId === port.materialId
  )) !== index);
  const label = `${proc.id} via ${testCase.materialId}`;

  check(`${label} 复用所点物质锚点`, !!anchorEdge && !(anchorEdge.data as { pending?: boolean } | undefined)?.pending);
  check(`${label} 生成完整配置端口`, samePorts(actual, expected), `actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`);
  check(`${label} 无 pending/重复端口`, !actual.some((port) => port.pending) && duplicateKeys.length === 0);

  const before = JSON.stringify(actual);
  const beforeNodeCount = st().nodes.length;
  const beforeEdgeCount = st().edges.length;
  configureMaterialDetailDriver(st(), processNodeId, proc, testCase.materialId, testCase.side);
  check(`${label} 重复首次配置保持幂等`,
    JSON.stringify(snapshotPorts(processNodeId)) === before
      && st().nodes.length === beforeNodeCount
      && st().edges.length === beforeEdgeCount);
}

// 动态猎物不在过程的静态 inputs 中。逐个从活体物质入口落子，守住
// “候选可发现 → 锚点复用 → 选中所点猎物 → 生成完整端口 → 原生证据”整条路径。
const carnivoreFailures: string[] = [];
for (const [processId, preyList] of [
  ['p:FlyTrapPlant', FLYTRAP_PREY],
  ['p:CritterTrapPlant', CRITTERTRAP_PREY],
] as const) {
  const proc = processById.get(processId);
  if (!proc) {
    carnivoreFailures.push(`${processId}: 未注册`);
    continue;
  }
  for (const prey of preyList) {
    st().resetCanvas();
    const anchorNodeId = st().addMaterialNode(prey.liveId, { x: 0, y: 0 });
    const processNodeId = st().addBareDriver(anchorNodeId, processId, 'dest');
    if (!processNodeId) {
      carnivoreFailures.push(`${processId} via ${prey.liveId}: 未创建驱动`);
      continue;
    }
    configureMaterialDetailDriver(st(), processNodeId, proc, prey.liveId, 'dest');
    const processNode = st().nodes.find((node) => node.id === processNodeId);
    const selectedPrey = processNode?.data.kind === 'process'
      ? (processNode.data as ProcessNodeData).plant?.prey
      : undefined;
    const anchorConnected = st().edges.some((edge) => (
      edge.source === anchorNodeId
      && edge.target === processNodeId
      && !(edge.data as { pending?: boolean } | undefined)?.pending
    ));
    const desired = plantPorts(proc.entityId, materialDetailPlantConfig(proc, prey.liveId, 'dest'));
    const ports = snapshotPorts(processNodeId);
    const materialEdges = st().edges.filter((edge) => (
      edge.source === processNodeId || edge.target === processNodeId
    ) && !(edge.data as { link?: boolean; pending?: boolean } | undefined)?.link
      && !(edge.data as { link?: boolean; pending?: boolean } | undefined)?.pending);
    const evidenceComplete = materialEdges.length > 0 && materialEdges.every((edge) => {
      const ref = edgeCalculationEvidenceRef(edge);
      const resolution = resolveGraphPortEvidence(st().nodes, edge);
      if (!ref || ref.providerId !== 'plant' || !resolution.ok) return false;
      const evidence = resolution.bundle.evidence.evidence(resolution.port.playerValue.evidenceKey);
      return evidence.kind === 'formula' || evidence.kind === 'direct';
    });
    if (selectedPrey !== prey.entityId
      || !anchorConnected
      || !samePorts(ports, expectedPorts(desired.inputs, desired.outputs))
      || ports.some((port) => port.pending)
      || !evidenceComplete) {
      carnivoreFailures.push(
        `${processId} via ${prey.liveId}: prey=${selectedPrey} anchor=${anchorConnected} evidence=${evidenceComplete} ports=${JSON.stringify(ports)}`,
      );
    }
  }
}
check('食肉植物全部动态猎物都能按所点活体完成配置并绑定原生公式',
  carnivoreFailures.length === 0,
  carnivoreFailures.slice(0, 20).join('\n'));

// 广度护栏：配置式非相变驱动以后增加静态端口时，会自动进入这里；不再只守住
// 本次 11 个历史案例。每个静态输入/输出锚点都必须被首次配置接通且不重复。
let configuredAnchorCount = 0;
const breadthFailures: string[] = [];
const configuredProcesses = [...processById.values()].filter((proc) => (
  proc.kind === 'critter' || proc.kind === 'plant' || proc.kind === 'duplicant'
));
for (const proc of configuredProcesses) {
  const anchors = [
    ...proc.inputs.map((port) => ({ materialId: port.materialId, side: 'dest' as const })),
    ...proc.outputs.map((port) => ({ materialId: port.materialId, side: 'source' as const })),
  ].filter((anchor, index, all) => all.findIndex((candidate) => (
    candidate.materialId === anchor.materialId && candidate.side === anchor.side
  )) === index);

  for (const anchor of anchors) {
    configuredAnchorCount++;
    st().resetCanvas();
    const anchorNodeId = st().addMaterialNode(anchor.materialId, { x: 0, y: 0 });
    const processNodeId = st().addBareDriver(anchorNodeId, proc.id, anchor.side);
    if (!processNodeId) {
      breadthFailures.push(`${proc.id} via ${anchor.materialId}: 未创建驱动`);
      continue;
    }
    configureMaterialDetailDriver(st(), processNodeId, proc, anchor.materialId, anchor.side);
    const ports = snapshotPorts(processNodeId);
    const anchorConnected = st().edges.some((edge) => anchor.side === 'dest'
      ? edge.source === anchorNodeId && edge.target === processNodeId && !(edge.data as { pending?: boolean } | undefined)?.pending
      : edge.source === processNodeId && edge.target === anchorNodeId && !(edge.data as { pending?: boolean } | undefined)?.pending);
    const uniquePortCount = new Set(ports.map((port) => `${port.dir}:${port.materialId}`)).size;
    if (!anchorConnected || ports.some((port) => port.pending) || uniquePortCount !== ports.length) {
      breadthFailures.push(`${proc.id} via ${anchor.materialId}: anchor=${anchorConnected} ports=${JSON.stringify(ports)}`);
    }
  }
}
check(`配置式非相变驱动广度扫描 ${configuredAnchorCount} 个锚点`, breadthFailures.length === 0, breadthFailures.slice(0, 20).join('\n'));

console.log(failures === 0
  ? `\nMaterialDetail 配置式入口：${cases.length} 个重点锚点全部通过 ✅`
  : `\nMaterialDetail 配置式入口：${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
