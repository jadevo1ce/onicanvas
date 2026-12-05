import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { DEFAULT_DUPLICANT_CONFIG, DRIVER_TRANSFORMS, processById } from '../data/processes';
import { DEFAULT_PLANT_CONFIG } from '../data/plantModel';
import { useStore } from '../store';
import type { MaterialNodeData } from '../types';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

const state = () => useStore.getState();
const materialIdOf = (nodeId: string): string | undefined => {
  const node = state().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const edgeLabel = (processId: string, materialId: string, direction: 'input' | 'output'): string | undefined => {
  const edge = state().edges.find((candidate) => direction === 'input'
    ? candidate.target === processId && materialIdOf(candidate.source) === materialId
    : candidate.source === processId && materialIdOf(candidate.target) === materialId);
  return (edge?.data as { label?: string } | undefined)?.label;
};

state().resetCanvas();
const electrolyzer = state().addProcessNode('b:Electrolyzer#0', { x: 0, y: 0 });
state().addRecipeToProcess(electrolyzer, 'b:Electrolyzer#0');
check('电解器输入显示单台真实流量', edgeLabel(electrolyzer, 'Water', 'input') === '600 kg/周期·台', {
  label: edgeLabel(electrolyzer, 'Water', 'input'),
});
check('电解器两个输出不再显示 0.89 / 0.11 裸比例',
  edgeLabel(electrolyzer, 'Oxygen', 'output') === '532.8 kg/周期·台'
  && edgeLabel(electrolyzer, 'Hydrogen', 'output') === '67.2 kg/周期·台', {
    oxygen: edgeLabel(electrolyzer, 'Oxygen', 'output'),
    hydrogen: edgeLabel(electrolyzer, 'Hydrogen', 'output'),
  });

state().resetCanvas();
const duplicant = state().addProcessNode('d:standard', { x: 0, y: 0 });
state().setDuplicantConfig(duplicant, { ...DEFAULT_DUPLICANT_CONFIG });
check('复制人端口沿用每人系数',
  edgeLabel(duplicant, 'Oxygen', 'input') === '60 kg/周期·人'
  && edgeLabel(duplicant, 'CarbonDioxide', 'output') === '1.2 kg/周期·人', {
    oxygen: edgeLabel(duplicant, 'Oxygen', 'input'),
    carbonDioxide: edgeLabel(duplicant, 'CarbonDioxide', 'output'),
  });

state().resetCanvas();
const critterProcessId = [...processById.values()].find((process) => process.kind === 'critter' && process.entityId === 'Squirrel')?.id;
if (critterProcessId) {
  const critter = state().addProcessNode(critterProcessId, { x: 0, y: 0 });
  state().setCritterConfig(critter, { ...DEFAULT_CRITTER_CONFIG });
  const labels = state().edges.filter((edge) => edge.source === critter || edge.target === critter)
    .map((edge) => String((edge.data as { label?: string } | undefined)?.label ?? ''));
  check('小动物所有端口沿用每只系数且无裸比例',
    labels.some((label) => label.includes('·只'))
    && labels.every((label) => label === '' || label.includes('/周期·只')), labels);
} else {
  check('存在树鼠养殖过程', false);
}

state().resetCanvas();
const reedProcessId = [...processById.values()].find((process) => process.kind === 'plant' && process.entityId === 'BasicFabricPlant')?.id;
if (reedProcessId) {
  const reed = state().addProcessNode(reedProcessId, { x: 0, y: 0 });
  state().setPlantConfig(reed, { ...DEFAULT_PLANT_CONFIG });
  const labels = state().edges.filter((edge) => edge.source === reed || edge.target === reed)
    .map((edge) => String((edge.data as { label?: string } | undefined)?.label ?? ''));
  check('植物所有端口沿用每株系数且无裸比例',
    labels.some((label) => label.includes('·株'))
    && labels.every((label) => label === '' || label.includes('/周期·株')), labels);
} else {
  check('存在顶针芦苇过程', false);
}

state().resetCanvas();
const transition = state().addProcessNode('t:SourGas>LiquidMethane', { x: 0, y: 0 });
const transitionLabels = state().edges.filter((edge) => edge.source === transition || edge.target === transition)
  .filter((edge) => materialIdOf(edge.source) !== 'Heat' && materialIdOf(edge.target) !== 'Heat')
  .map((edge) => [materialIdOf(edge.source) ?? materialIdOf(edge.target), String((edge.data as { label?: string } | undefined)?.label ?? '')] as const);
check('无数量相变以输入为 100% 显示百分比',
  transitionLabels.some(([, label]) => label === '100%')
  && transitionLabels.every(([, label]) => label.endsWith('%')), transitionLabels);

const nakedLabels: Array<{ processId: string; label: string }> = [];
const invalidCoefficientLabels: Array<{ processId: string; label: string }> = [];
const invalidUnitlessLabels: Array<{ processId: string; label: string }> = [];
for (const process of processById.values()) {
  if (process.canvasMode === 'driver') continue;
  state().resetCanvas();
  const processNodeId = state().addProcessNode(process.id, { x: 0, y: 0 });
  for (const edge of state().edges) {
    if (edge.source !== processNodeId && edge.target !== processNodeId) continue;
    const data = edge.data as { label?: string; pending?: boolean; thermalPending?: boolean } | undefined;
    const label = String(data?.label ?? '');
    if (/^\d+(?:\.\d+)?$/.test(label)) nakedLabels.push({ processId: process.id, label });
    if (!label || data?.pending || data?.thermalPending) continue;
    if (process.unitLabel) {
      const valid = process.scaleBasis === 'service-visits-per-cycle'
        ? label.includes('/人次')
        : label.includes(`·${process.unitLabel}`);
      if (!valid) invalidCoefficientLabels.push({ processId: process.id, label });
    } else if (!label.includes('%') && !label.includes('MDTU') && label !== '待求' && label !== '相变') {
      invalidUnitlessLabels.push({ processId: process.id, label });
    }
  }
}
check('全目录所有可落图过程不再产生裸比例数值', nakedLabels.length === 0, nakedLabels.slice(0, 20));
check('全目录有规模过程全部使用其权威单位系数', invalidCoefficientLabels.length === 0, invalidCoefficientLabels.slice(0, 20));
check('全目录无规模过程只显示百分比或热学专用单位', invalidUnitlessLabels.length === 0, invalidUnitlessLabels.slice(0, 20));

const invalidDriverLabels: Array<{ transformId: string; label: string; sub: string }> = [];
for (const transform of DRIVER_TRANSFORMS) {
  state().resetCanvas();
  const sourceNodeId = state().addMaterialNode(transform.source, { x: 0, y: 0 });
  state().addDriverEdge(sourceNodeId, transform);
  const transformEdges = state().edges.filter((edge) => (
    (edge.data as { driver?: { transformId?: string } } | undefined)?.driver?.transformId === transform.id
  ));
  for (const edge of transformEdges) {
    const data = edge.data as { label?: string; driver?: { sub?: string } } | undefined;
    const label = String(data?.label ?? '');
    const sub = String(data?.driver?.sub ?? '');
    if (!sub || /^\d+(?:\.\d+)?$/.test(label) || /^\d+(?:\.\d+)?$/.test(sub)) {
      invalidDriverLabels.push({ transformId: transform.id, label, sub });
    }
  }
}
check('全目录隐藏驱动边使用百分比或带单位关系，不再显示裸比例',
  invalidDriverLabels.length === 0, invalidDriverLabels.slice(0, 20));

state().resetCanvas();
if (failures > 0) process.exit(1);
console.log('\n全局边标签策略检查全部通过 ✅');
