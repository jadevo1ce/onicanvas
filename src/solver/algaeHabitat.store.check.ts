// 藻类箱专项回归：单一并发过程、动态光照/CO₂、五个 MaterialDetail 入口与旧图迁移。
import { processAnnotations } from '../annotations/processAnnotations';
import { configureMaterialDetailDriver } from '../components/MaterialDetail';
import { driverKindOf } from '../components/detail/driverRegistry';
import {
  ALGAE_HABITAT_ALGAE_G_S,
  ALGAE_HABITAT_CARBON_DIOXIDE_G_S,
  ALGAE_HABITAT_DIRTY_WATER_G_S,
  ALGAE_HABITAT_ID,
  ALGAE_HABITAT_OXYGEN_G_S,
  ALGAE_HABITAT_PROCESS_ID,
  ALGAE_HABITAT_WATER_G_S,
  DEFAULT_ALGAE_HABITAT_CONFIG,
  algaeHabitatPorts,
} from '../data/algaeHabitatModel';
import { buildingCards, recipes as databaseRecipes } from '../data/database';
import { processById, processes } from '../data/processes';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
let failures = 0;
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || !detail ? '' : `：${detail}`}`);
  if (!ok) failures++;
};
const approx = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);

type GraphPort = { dir: 'in' | 'out'; materialId: string; rate: number; pending: boolean; nodeId: string; edgeId: string };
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
    edgeId: edge.id,
  }];
}).sort((a, b) => `${a.dir}:${a.materialId}`.localeCompare(`${b.dir}:${b.materialId}`));
const port = (ports: GraphPort[], materialId: string, dir: 'in' | 'out') => ports.find((item) => item.materialId === materialId && item.dir === dir);

// 1) 纯模型：光照只改氧气，环境 CO₂ 只增一条非门控输入。
const base = algaeHabitatPorts(DEFAULT_ALGAE_HABITAT_CONFIG);
const lit = algaeHabitatPorts({ lit: true, ambientCO2: false });
const withCO2 = algaeHabitatPorts({ lit: false, ambientCO2: true });
check('默认输入为藻类 30 + 水 300 g/s',
  approx(base.inputs.find((p) => p.materialId === 'Algae')?.rate, ALGAE_HABITAT_ALGAE_G_S)
  && approx(base.inputs.find((p) => p.materialId === 'Water')?.rate, ALGAE_HABITAT_WATER_G_S));
check('默认同步输出氧气 40 + 污染水 290.33336 g/s',
  approx(base.outputs.find((p) => p.materialId === 'Oxygen')?.rate, ALGAE_HABITAT_OXYGEN_G_S)
  && approx(base.outputs.find((p) => p.materialId === 'DirtyWater')?.rate, ALGAE_HABITAT_DIRTY_WATER_G_S));
check('有光只把氧气改为 44 g/s',
  approx(lit.outputs.find((p) => p.materialId === 'Oxygen')?.rate, 44)
  && approx(lit.outputs.find((p) => p.materialId === 'DirtyWater')?.rate, ALGAE_HABITAT_DIRTY_WATER_G_S)
  && JSON.stringify(lit.inputs) === JSON.stringify(base.inputs));
check('环境 CO₂ 只新增 0.3333333 g/s 输入',
  withCO2.inputs.length === base.inputs.length + 1
  && approx(withCO2.inputs.find((p) => p.materialId === 'CarbonDioxide')?.rate, ALGAE_HABITAT_CARBON_DIOXIDE_G_S)
  && JSON.stringify(withCO2.outputs) === JSON.stringify(base.outputs));

// 2) 目录、面板路由、注解与资料库都只能暴露一个完整过程。
const algaeProcesses = processes.filter((process) => process.entityId === ALGAE_HABITAT_ID);
const algaeProcess = processById.get(ALGAE_HABITAT_PROCESS_ID);
check('过程目录仅注册一个藻类箱', algaeProcesses.length === 1 && algaeProcesses[0]?.id === ALGAE_HABITAT_PROCESS_ID, algaeProcesses.map((p) => p.id).join(','));
check('旧 #1/#2 不再进入过程目录', !processById.has('b:AlgaeHabitat#1') && !processById.has('b:AlgaeHabitat#2'));
check('藻类箱进入专用节点面板', !!algaeProcess && driverKindOf(algaeProcess) === 'algaeHabitat');
if (algaeProcess) {
  const annotations = processAnnotations({
    kind: 'process', processId: algaeProcess.id, recipeIds: [algaeProcess.id], algaeHabitat: { lit: true, ambientCO2: true },
  }, algaeProcess);
  check('静态图明确显示光照与环境 CO₂ 设置',
    annotations.statuses.some((item) => item.label === '有光')
    && annotations.statuses.some((item) => item.label === '吸收环境二氧化碳'));
}
const algaeRecord = databaseRecipes.find((recipe) => recipe.id === ALGAE_HABITAT_ID);
const cards = algaeRecord ? buildingCards(algaeRecord) : [];
check('资料库只显示一张完整组合卡', cards.length === 1
  && cards[0].inputs.some((item) => item.id === 'Algae')
  && cards[0].inputs.some((item) => item.id === 'Water')
  && cards[0].inputs.some((item) => item.id === 'CarbonDioxide')
  && cards[0].outputs.some((item) => item.id === 'Oxygen')
  && cards[0].outputs.some((item) => item.id === 'DirtyWater'));

// 3) 新节点立即生成完整同步端口；同一台数驱动全部质量流。
st().resetCanvas();
const processNodeId = st().addProcessNode(ALGAE_HABITAT_PROCESS_ID, { x: 0, y: 0 });
let ports = graphPorts(processNodeId);
check('新节点无需选三条配方，立即生成四个基础端口',
  ports.length === 4
  && !!port(ports, 'Algae', 'in')
  && !!port(ports, 'Water', 'in')
  && !!port(ports, 'Oxygen', 'out')
  && !!port(ports, 'DirtyWater', 'out')
  && !port(ports, 'CarbonDioxide', 'in'));
st().setProcessCount(processNodeId, 2);
check('固定两台时主转换与副产共用同一台数',
  approx(st().balance.find((item) => item.materialId === 'Algae')?.net, -2 * ALGAE_HABITAT_ALGAE_G_S)
  && approx(st().balance.find((item) => item.materialId === 'Water')?.net, -2 * ALGAE_HABITAT_WATER_G_S)
  && approx(st().balance.find((item) => item.materialId === 'Oxygen')?.net, 2 * ALGAE_HABITAT_OXYGEN_G_S)
  && approx(st().balance.find((item) => item.materialId === 'DirtyWater')?.net, 2 * ALGAE_HABITAT_DIRTY_WATER_G_S));
st().setAlgaeHabitatConfig(processNodeId, { lit: true, ambientCO2: true });
ports = graphPorts(processNodeId);
check('切有光只刷新氧气边为 44 g/s', approx(port(ports, 'Oxygen', 'out')?.rate, 44)
  && approx(port(ports, 'DirtyWater', 'out')?.rate, ALGAE_HABITAT_DIRTY_WATER_G_S));
check('开启环境 CO₂ 添加唯一精确输入且不改变主端口',
  ports.filter((item) => item.materialId === 'CarbonDioxide' && item.dir === 'in').length === 1
  && approx(port(ports, 'CarbonDioxide', 'in')?.rate, ALGAE_HABITAT_CARBON_DIOXIDE_G_S)
  && approx(port(ports, 'Algae', 'in')?.rate, ALGAE_HABITAT_ALGAE_G_S)
  && approx(port(ports, 'Water', 'in')?.rate, ALGAE_HABITAT_WATER_G_S));
check('两台有光+CO₂仍由同一台数同步缩放',
  approx(st().balance.find((item) => item.materialId === 'Oxygen')?.net, 88)
  && approx(st().balance.find((item) => item.materialId === 'CarbonDioxide')?.net, -2 * ALGAE_HABITAT_CARBON_DIOXIDE_G_S));
st().setAlgaeHabitatConfig(processNodeId, { lit: true, ambientCO2: false });
ports = graphPorts(processNodeId);
check('关闭环境 CO₂ 只移除该端口', !port(ports, 'CarbonDioxide', 'in') && ports.length === 4 && approx(port(ports, 'Oxygen', 'out')?.rate, 44));

// 4) 五个 MaterialDetail 真实锚点都生成同一个完整节点；CO₂ 入口自动开启环境吸收。
const anchors = [
  { materialId: 'Algae', side: 'dest' as const },
  { materialId: 'Water', side: 'dest' as const },
  { materialId: 'CarbonDioxide', side: 'dest' as const },
  { materialId: 'Oxygen', side: 'source' as const },
  { materialId: 'DirtyWater', side: 'source' as const },
];
for (const anchor of anchors) {
  st().resetCanvas();
  const anchorNodeId = st().addMaterialNode(anchor.materialId, { x: 0, y: 0 });
  const id = st().addBareDriver(anchorNodeId, ALGAE_HABITAT_PROCESS_ID, anchor.side);
  if (!id || !algaeProcess) {
    check(`MaterialDetail ${anchor.materialId} 创建藻类箱`, false);
    continue;
  }
  configureMaterialDetailDriver(st(), id, algaeProcess, anchor.materialId, anchor.side);
  const actual = graphPorts(id);
  const data = st().nodes.find((node) => node.id === id)?.data as ProcessNodeData | undefined;
  const anchorConnected = actual.some((item) => item.nodeId === anchorNodeId && item.materialId === anchor.materialId && !item.pending);
  const expectedCount = anchor.materialId === 'CarbonDioxide' ? 5 : 4;
  check(`MaterialDetail ${anchor.materialId} 复用锚点并生成完整并发端口`,
    anchorConnected && actual.length === expectedCount && !actual.some((item) => item.pending)
    && new Set(actual.map((item) => `${item.dir}:${item.materialId}`)).size === actual.length,
    JSON.stringify(actual));
  check(`MaterialDetail ${anchor.materialId} 使用正确 CO₂ 默认`,
    data?.algaeHabitat?.ambientCO2 === (anchor.materialId === 'CarbonDioxide'));
}

st().resetCanvas();
console.log(failures === 0 ? '\n藻类箱专项回归全部通过 ✅' : `\n藻类箱专项回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
