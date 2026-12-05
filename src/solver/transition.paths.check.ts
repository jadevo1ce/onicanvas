// 相变节点全入口回归：pnpm exec tsx src/solver/transition.paths.check.ts
// 仍以过程节点呈现的相变，Canvas、源物质详情、每个产物详情都必须生成同一组完整端口。
// 元素自然挥发已经迁移为 DriverTransform，由 fullVolatilizationDriver.check.ts 覆盖。
import { processById } from '../data/processes';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';

const st = () => useStore.getState();
let fails = 0;

type PortSnapshot = {
  dir: 'in' | 'out';
  materialId: string;
  rate: number;
  pending: boolean;
  thermalPending: boolean;
  thermalSide: string;
};

const materialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as { materialId: string }).materialId : undefined;
};

const snapshotPorts = (processNodeId: string): PortSnapshot[] => st().edges
  .flatMap((edge): PortSnapshot[] => {
    const dir = edge.target === processNodeId ? 'in' : edge.source === processNodeId ? 'out' : undefined;
    if (!dir) return [];
    const materialId = materialIdOf(dir === 'in' ? edge.source : edge.target);
    if (!materialId) return [];
    const data = edge.data as {
      rate?: number;
      pending?: boolean;
      thermalPending?: boolean;
      thermalSide?: string;
    } | undefined;
    return [{
      dir,
      materialId,
      rate: data?.rate ?? 0,
      pending: !!data?.pending,
      thermalPending: !!data?.thermalPending,
      thermalSide: data?.thermalSide ?? '',
    }];
  })
  .sort((a, b) => `${a.dir}:${a.materialId}`.localeCompare(`${b.dir}:${b.materialId}`));

const signature = (ports: PortSnapshot[]) => JSON.stringify(ports);
const heatModeOf = (processNodeId: string): 'normal' | 'ignore' | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === processNodeId);
  return node?.data.kind === 'process' ? (node.data as ProcessNodeData).transition?.heatMode : undefined;
};
const failures: string[] = [];
let sourceCases = 0;
let productCases = 0;

const transitions = [...processById.values()].filter((process) => (
  process.kind === 'transition' && process.canvasMode !== 'driver'
));
for (const process of transitions) {
  st().resetCanvas();
  const canvasId = st().addProcessNode(process.id, { x: 0, y: 0 });
  const expected = snapshotPorts(canvasId);
  if (!canvasId || expected.length === 0) {
    failures.push(`${process.id}: Canvas 未生成端口`);
    continue;
  }
  if (heatModeOf(canvasId) !== 'ignore' || expected.some((port) => port.materialId === 'Heat')) {
    failures.push(`${process.id}: Canvas 新建相变未默认忽略热量`);
  }

  const sourcePort = process.inputs.find((port) => port.materialId !== 'Heat');
  const sourceMaterialId = sourcePort?.materialId;
  if (sourceMaterialId) {
    sourceCases++;
    st().resetCanvas();
    const materialId = st().addMaterialNode(sourceMaterialId, { x: 0, y: 0 });
    // 多材料物品在真实详情面板中必须先锁定主要材料，相变卡才会出现。
    if (sourcePort?.itemMaterial) st().setItemMaterial(materialId, sourcePort.itemMaterial.primaryElementId);
    const detailId = st().addBareDriver(materialId, process.id, 'dest');
    if (detailId) st().addRecipeToProcess(detailId, process.id); // 与 MaterialDetail.addDriver 的真实调用顺序一致
    const actual = detailId ? snapshotPorts(detailId) : [];
    if (detailId && heatModeOf(detailId) !== 'ignore') {
      failures.push(`${process.id}: 源详情新建相变未默认忽略热量`);
    }
    if (signature(actual) !== signature(expected)) {
      failures.push(`${process.id}: 源详情 ${signature(actual)} != Canvas ${signature(expected)}`);
    }
  }

  for (const output of process.outputs.filter((port) => port.materialId !== 'Heat')) {
    productCases++;
    st().resetCanvas();
    const materialId = st().addMaterialNode(output.materialId, { x: 0, y: 0 });
    const detailId = st().addBareDriver(materialId, process.id, 'source');
    if (detailId) st().addRecipeToProcess(detailId, process.id);
    const actual = detailId ? snapshotPorts(detailId) : [];
    if (detailId && heatModeOf(detailId) !== 'ignore') {
      failures.push(`${process.id} via ${output.materialId}: 产物详情新建相变未默认忽略热量`);
    }
    if (signature(actual) !== signature(expected)) {
      failures.push(`${process.id} via ${output.materialId}: 产物详情 ${signature(actual)} != Canvas ${signature(expected)}`);
    }
  }
}

fails += failures.length;
console.log(failures.length === 0
  ? `✅ ${transitions.length} 个相变：Canvas、${sourceCases} 个源详情、${productCases} 个产物详情端口完全一致`
  : `❌ 相变入口存在 ${failures.length} 个差异\n${failures.slice(0, 30).join('\n')}`);

console.log(fails === 0 ? '\n相变节点全入口回归 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
