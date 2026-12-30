// 类别输入展开回归：node --import tsx src/solver/materialCategoryInputs.check.ts
//
// 游戏建筑可以声明 BuildingWood / CombustibleLiquid / Filter / PlastifiableLiquid
// 这类标签输入；计算图必须把它们展开为真实物质。
import { configureMaterialDetailDriver } from '../components/MaterialDetail';
import { buildingCards, recipes as databaseRecipes } from '../data/database';
import {
  ABSTRACT_CATEGORY_INPUT_ID_SET,
  CATEGORY_INPUT_MEMBERS,
  type AbstractCategoryInputId,
} from '../data/materialCategoryModel';
import {
  processById,
  processes,
  type ProcPort,
  type Process,
} from '../data/processes';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import { solveIntMinMax } from '@engine-test/linsolve';
import { storeToLinear } from '../calculation/integration/store-bridge';

const st = () => useStore.getState();
const EPS = 1e-6;
let failures = 0;

function check(label: string, condition: boolean, detail = ''): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || !detail ? '' : `：${detail}`}`);
  if (!condition) failures++;
}

type TruthPort = { materialId: string; rate: number };
type CategoryEntityTruth = {
  entityId: string;
  baseProcessId: string;
  categoryId: AbstractCategoryInputId;
  members: readonly string[];
  inputs: readonly TruthPort[];
  outputs: readonly TruthPort[];
  powerConsumed: number;
  powerGenerated: number;
};

// U59 反编译 recipes.json 的七个真实转换器真值。这里有意写成独立常量，
// 避免测试再从被测展开函数推导期望值，导致同源错误自证正确。
const CATEGORY_ENTITIES: readonly CategoryEntityTruth[] = [
  {
    entityId: 'Campfire', baseProcessId: 'b:Campfire#0', categoryId: 'BuildingWood',
    members: ['WoodLog', 'PalmWood', 'FabricatedWood'],
    inputs: [{ materialId: 'BuildingWood', rate: 25 }],
    outputs: [{ materialId: 'CarbonDioxide', rate: 4 }],
    powerConsumed: 0, powerGenerated: 0,
  },
  {
    entityId: 'WaterPurifier', baseProcessId: 'b:WaterPurifier#0', categoryId: 'Filter',
    members: ['Sand', 'Regolith'],
    inputs: [{ materialId: 'Filter', rate: 1000 }, { materialId: 'DirtyWater', rate: 5000 }],
    outputs: [{ materialId: 'Water', rate: 5000 }, { materialId: 'ToxicSand', rate: 200 }],
    powerConsumed: 120, powerGenerated: 0,
  },
  {
    entityId: 'Polymerizer', baseProcessId: 'b:Polymerizer#0', categoryId: 'PlastifiableLiquid',
    members: ['Petroleum', 'NaturalResin', 'SugarWater'],
    inputs: [{ materialId: 'PlastifiableLiquid', rate: 833.333 }],
    outputs: [
      { materialId: 'Polypropylene', rate: 500 },
      { materialId: 'Steam', rate: 8.333 },
      { materialId: 'CarbonDioxide', rate: 8.333 },
    ],
    powerConsumed: 240, powerGenerated: 0,
  },
  {
    entityId: 'AirFilter', baseProcessId: 'b:AirFilter#0', categoryId: 'Filter',
    members: ['Sand', 'Regolith'],
    inputs: [{ materialId: 'Filter', rate: 133.333 }, { materialId: 'ContaminatedOxygen', rate: 100 }],
    outputs: [{ materialId: 'Clay', rate: 143.333 }, { materialId: 'Oxygen', rate: 90 }],
    powerConsumed: 5, powerGenerated: 0,
  },
  {
    entityId: 'WoodGasGenerator', baseProcessId: 'b:WoodGasGenerator#0', categoryId: 'BuildingWood',
    members: ['WoodLog', 'PalmWood', 'FabricatedWood'],
    inputs: [{ materialId: 'BuildingWood', rate: 1200 }],
    outputs: [{ materialId: 'CarbonDioxide', rate: 170 }],
    powerConsumed: 0, powerGenerated: 300,
  },
  {
    entityId: 'PetroleumGenerator', baseProcessId: 'b:PetroleumGenerator#0', categoryId: 'CombustibleLiquid',
    members: ['Petroleum', 'Ethanol', 'RefinedLipid'],
    inputs: [{ materialId: 'CombustibleLiquid', rate: 2000 }],
    outputs: [{ materialId: 'CarbonDioxide', rate: 500 }, { materialId: 'DirtyWater', rate: 750 }],
    powerConsumed: 0, powerGenerated: 2000,
  },
  {
    entityId: 'EthanolDistillery', baseProcessId: 'b:EthanolDistillery#0', categoryId: 'BuildingWood',
    members: ['WoodLog', 'PalmWood', 'FabricatedWood'],
    inputs: [{ materialId: 'BuildingWood', rate: 1000 }],
    outputs: [
      { materialId: 'Ethanol', rate: 500 },
      { materialId: 'ToxicSand', rate: 333.333 },
      { materialId: 'CarbonDioxide', rate: 166.667 },
    ],
    powerConsumed: 240, powerGenerated: 0,
  },
] as const;

const concreteInputs = (truth: CategoryEntityTruth, materialId: string): TruthPort[] => truth.inputs.map((port) => ({
  ...port,
  materialId: port.materialId === truth.categoryId ? materialId : port.materialId,
}));

const variantId = (truth: CategoryEntityTruth, materialId: string): string => `${truth.baseProcessId}:${materialId}`;
const expectedVariantIds = CATEGORY_ENTITIES.flatMap((truth) => truth.members.map((member) => variantId(truth, member)));

const normalizedPorts = (ports: readonly TruthPort[]): string[] => ports
  .map((port) => `${port.materialId}:${port.rate}`)
  .sort();

const samePorts = (actual: readonly TruthPort[], expected: readonly TruthPort[]): boolean => {
  const a = normalizedPorts(actual);
  const b = normalizedPorts(expected);
  return a.length === b.length && a.every((value, index) => value === b[index]);
};

const kgPerCycleLabel = (rateGs: number): string => `${Math.round(rateGs * 0.6 * 100) / 100}千克/周期`;

// ---------------------------------------------------------------------------
// 1) 七实体、十九变体、数据卡片与功率真值
// ---------------------------------------------------------------------------

check('类别输入实体恰好 7 个', CATEGORY_ENTITIES.length === 7);
check('具体输入变体恰好 19 条', expectedVariantIds.length === 19 && new Set(expectedVariantIds).size === 19);

for (const categoryId of ['BuildingWood', 'CombustibleLiquid', 'Filter', 'PlastifiableLiquid'] as const) {
  const expected = CATEGORY_ENTITIES.find((truth) => truth.categoryId === categoryId)?.members ?? [];
  check(
    `${categoryId} 成员集与真值一致`,
    normalizedPorts(CATEGORY_INPUT_MEMBERS[categoryId].map((materialId) => ({ materialId, rate: 1 })))
      .join('|') === normalizedPorts(expected.map((materialId) => ({ materialId, rate: 1 }))).join('|'),
    `actual=${CATEGORY_INPUT_MEMBERS[categoryId].join(',')}`,
  );
}

const truthFailures: string[] = [];
let cardVariantCount = 0;
for (const truth of CATEGORY_ENTITIES) {
  const sourceRecipe = databaseRecipes.find((recipe) => recipe.id === truth.entityId);
  const cards = sourceRecipe ? buildingCards(sourceRecipe) : [];
  cardVariantCount += cards.length;
  if (!sourceRecipe) truthFailures.push(`${truth.entityId}: database recipe 缺失`);
  if (cards.length !== truth.members.length) truthFailures.push(`${truth.entityId}: cards=${cards.length}`);

  for (const member of truth.members) {
    const id = variantId(truth, member);
    const proc = processById.get(id);
    const wantInputs = concreteInputs(truth, member);
    if (!proc) {
      truthFailures.push(`${id}: process 缺失`);
      continue;
    }
    if (!samePorts(proc.inputs, wantInputs)) truthFailures.push(`${id}: inputs=${normalizedPorts(proc.inputs).join(',')}`);
    if (!samePorts(proc.outputs, truth.outputs)) truthFailures.push(`${id}: outputs=${normalizedPorts(proc.outputs).join(',')}`);
    if ((proc.powerConsumed ?? 0) !== truth.powerConsumed) truthFailures.push(`${id}: consume=${proc.powerConsumed ?? 0}`);
    if ((proc.powerGenerated ?? 0) !== truth.powerGenerated) truthFailures.push(`${id}: generate=${proc.powerGenerated ?? 0}`);

    const card = cards.find((candidate) => candidate.inputs.some((input) => input.id === member));
    if (!card) {
      truthFailures.push(`${id}: database card 缺失`);
      continue;
    }
    const wantCardInputs = wantInputs.map((port) => `${port.materialId}:${kgPerCycleLabel(port.rate)}`).sort();
    const gotCardInputs = card.inputs.map((port) => `${port.id}:${port.text}`).sort();
    const wantCardOutputs = truth.outputs.map((port) => `${port.materialId}:${kgPerCycleLabel(port.rate)}`).sort();
    const gotCardOutputs = card.outputs.map((port) => `${port.id}:${port.text}`).sort();
    if (gotCardInputs.join('|') !== wantCardInputs.join('|')) truthFailures.push(`${id}: card inputs=${gotCardInputs.join(',')}`);
    if (gotCardOutputs.join('|') !== wantCardOutputs.join('|')) truthFailures.push(`${id}: card outputs=${gotCardOutputs.join(',')}`);
    if ((card.power ?? 0) !== truth.powerConsumed) truthFailures.push(`${id}: card consume=${card.power ?? 0}`);
    if ((card.powerGenerated ?? 0) !== truth.powerGenerated) truthFailures.push(`${id}: card generate=${card.powerGenerated ?? 0}`);
  }
}
check('19 变体的速率/输出/功率与独立真值一致', truthFailures.length === 0, truthFailures.slice(0, 30).join('\n'));
check('database building cards 恰好展开为 19 张', cardVariantCount === 19, `actual=${cardVariantCount}`);

const abstractProcessPorts = processes.flatMap((proc) => [...proc.inputs, ...proc.outputs]
  .filter((port) => ABSTRACT_CATEGORY_INPUT_ID_SET.has(port.materialId))
  .map((port) => `${proc.id}:${port.materialId}`));
const abstractCardPorts = databaseRecipes.flatMap((recipe) => buildingCards(recipe).flatMap((card) => [...card.inputs, ...card.outputs]
  .filter((port) => ABSTRACT_CATEGORY_INPUT_ID_SET.has(port.id))
  .map((port) => `${recipe.id}:${card.name}:${port.id}`)));
check('processes 中四种抽象端口数为 0', abstractProcessPorts.length === 0, abstractProcessPorts.slice(0, 20).join('\n'));
check('database cards 中四种抽象端口数为 0', abstractCardPorts.length === 0, abstractCardPorts.slice(0, 20).join('\n'));

// ---------------------------------------------------------------------------
// 2) 十九变体的全部 MaterialDetail 真实锚点
// ---------------------------------------------------------------------------

type ActualPort = TruthPort & { dir: 'in' | 'out'; pending: boolean };

function materialIdOfNode(nodeId: string): string | undefined {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
}

function actualPorts(processNodeId: string): ActualPort[] {
  return st().edges.flatMap((edge): ActualPort[] => {
    const dir = edge.target === processNodeId ? 'in' : edge.source === processNodeId ? 'out' : undefined;
    if (!dir) return [];
    const materialId = materialIdOfNode(dir === 'in' ? edge.source : edge.target);
    if (!materialId) return [];
    return [{
      dir,
      materialId,
      rate: Number((edge.data as { rate?: number } | undefined)?.rate ?? 0),
      pending: !!(edge.data as { pending?: boolean } | undefined)?.pending,
    }];
  });
}

function expectedPorts(proc: Process): ActualPort[] {
  return [
    ...proc.inputs.map((port) => ({ ...port, dir: 'in' as const, pending: false })),
    ...proc.outputs.map((port) => ({ ...port, dir: 'out' as const, pending: false })),
  ];
}

const detailFailures: string[] = [];
let detailEntryCount = 0;
for (const processId of expectedVariantIds) {
  const proc = processById.get(processId);
  if (!proc) continue;
  const anchors = [
    ...proc.inputs.map((port) => ({ materialId: port.materialId, side: 'dest' as const })),
    ...proc.outputs.map((port) => ({ materialId: port.materialId, side: 'source' as const })),
  ].filter((anchor, index, all) => all.findIndex((candidate) => (
    candidate.side === anchor.side && candidate.materialId === anchor.materialId
  )) === index);

  for (const anchor of anchors) {
    detailEntryCount++;
    st().resetCanvas();
    const anchorNodeId = st().addMaterialNode(anchor.materialId, { x: 20, y: 30 });
    const processNodeId = st().addBareDriver(anchorNodeId, proc.id, anchor.side);
    if (!processNodeId) {
      detailFailures.push(`${proc.id} via ${anchor.side}:${anchor.materialId}: 未创建`);
      continue;
    }
    configureMaterialDetailDriver(st(), processNodeId, proc, anchor.materialId, anchor.side);
    const ports = actualPorts(processNodeId);
    const want = expectedPorts(proc);
    const actualKeys = ports.map((port) => `${port.dir}:${port.materialId}`);
    const noDuplicates = new Set(actualKeys).size === actualKeys.length;
    const complete = want.length === ports.length && want.every((expected) => ports.some((actual) => (
      actual.dir === expected.dir
      && actual.materialId === expected.materialId
      && Math.abs(actual.rate - expected.rate) < EPS
      && !actual.pending
    )));
    const anchorReused = st().edges.some((edge) => anchor.side === 'dest'
      ? edge.source === anchorNodeId && edge.target === processNodeId
      : edge.source === processNodeId && edge.target === anchorNodeId);
    if (!complete || ports.some((port) => port.pending) || !noDuplicates || !anchorReused) {
      detailFailures.push(`${proc.id} via ${anchor.side}:${anchor.materialId}: anchor=${anchorReused} ports=${JSON.stringify(ports)}`);
    }
  }
}
check(
  `19 变体的 MaterialDetail ${detailEntryCount} 个真实入口均完整`,
  detailEntryCount > 19 && detailFailures.length === 0,
  detailFailures.slice(0, 30).join('\n'),
);

// ---------------------------------------------------------------------------
// 3) 石油发电机三燃料共享一个节点的固定运行数量
// ---------------------------------------------------------------------------

st().resetCanvas();
const petroleumRecipeIds = ['Petroleum', 'Ethanol', 'RefinedLipid'].map((materialId) => `b:PetroleumGenerator#0:${materialId}`);
const petroleumNodeId = st().addProcessNode(petroleumRecipeIds[0], { x: 300, y: 200 });
for (const processId of petroleumRecipeIds) st().addRecipeToProcess(petroleumNodeId, processId);
st().setProcessCount(petroleumNodeId, undefined);
st().setProcessCount(petroleumNodeId, 1);

for (const materialId of ['Petroleum', 'Ethanol', 'RefinedLipid']) {
  const node = st().nodes.find((candidate) => candidate.data.kind === 'material'
    && (candidate.data as MaterialNodeData).materialId === materialId);
  if (node) st().setExternalPort(node.id, { mode: 'pin', value: -800 });
}
for (const materialId of ['CarbonDioxide', 'DirtyWater']) {
  const node = st().nodes.find((candidate) => candidate.data.kind === 'material'
    && (candidate.data as MaterialNodeData).materialId === materialId);
  if (node) st().setExternalPort(node.id, { mode: 'balance', dir: 'out' });
}

const petroleumData = st().nodes.find((node) => node.id === petroleumNodeId)?.data as ProcessNodeData | undefined;
const petroleumGraph = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph;
const petroleumDriver = petroleumGraph.drivers.find((driver) => driver.id === petroleumNodeId);
const petroleumResult = solveIntMinMax(petroleumGraph);
const petroleumScales = petroleumResult.scales.filter((scale) => scale.driver === petroleumNodeId);
const petroleumScaleSum = petroleumScales.reduce((sum, scale) => sum + scale.value, 0);
check('石油发电机三燃料仅用一个过程节点', st().nodes.filter((node) => node.data.kind === 'process').length === 1);
check('三燃料配方共享固定总量 1，没有隐藏上限模式',
  petroleumData?.count === 1 && petroleumData.pinned === true && petroleumData.mode === undefined
    && petroleumDriver?.fixedCount === 1 && petroleumDriver.capCount == null && petroleumDriver.recipes.length === 3);
check('三种燃料供给上限内共享配方，Σscale 等于 1',
  petroleumResult.status !== 'conflict'
    && petroleumScales.length === 3
    && petroleumScales.every((scale) => scale.value >= -EPS)
    && Math.abs(petroleumScaleSum - 1) < EPS
    && petroleumScales.every((scale) => scale.value <= 0.4 + EPS),
  `status=${petroleumResult.status} scales=${petroleumScales.map((scale) => `${scale.recipe}=${scale.value}`).join(',')} sum=${petroleumScaleSum}`,
);

// ---------------------------------------------------------------------------
// 4) 真实物质端到端链
// ---------------------------------------------------------------------------

const chainCases = [
  { name: '木材→乙醇', processId: 'b:EthanolDistillery#0:WoodLog', input: 'WoodLog', output: 'Ethanol' },
  { name: '石油→发电副产物', processId: 'b:PetroleumGenerator#0:Petroleum', input: 'Petroleum', output: 'DirtyWater' },
  { name: '乙醇→发电副产物', processId: 'b:PetroleumGenerator#0:Ethanol', input: 'Ethanol', output: 'DirtyWater' },
  { name: '沙子+污染水→水', processId: 'b:WaterPurifier#0:Sand', input: 'Sand', output: 'Water' },
  { name: '树脂→塑料', processId: 'b:Polymerizer#0:NaturalResin', input: 'NaturalResin', output: 'Polypropylene' },
  { name: '花蜜→塑料', processId: 'b:Polymerizer#0:SugarWater', input: 'SugarWater', output: 'Polypropylene' },
] as const;
const chainFailures: string[] = [];
for (const chain of chainCases) {
  st().resetCanvas();
  const proc = processById.get(chain.processId);
  if (!proc) {
    chainFailures.push(`${chain.name}: 配方缺失`);
    continue;
  }
  const processNodeId = st().addProcessNode(proc.id, { x: 300, y: 200 });
  st().addRecipeToProcess(processNodeId, proc.id);
  st().setProcessCount(processNodeId, 1);

  for (const node of st().nodes.filter((candidate) => candidate.data.kind === 'material')) {
    const hasInputEdge = st().edges.some((edge) => edge.source === node.id && edge.target === processNodeId);
    const hasOutputEdge = st().edges.some((edge) => edge.source === processNodeId && edge.target === node.id);
    st().setExternalPort(node.id, {
      mode: 'balance',
      ...(hasInputEdge !== hasOutputEdge ? { dir: hasInputEdge ? 'in' as const : 'out' as const } : {}),
    });
  }

  const graph = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph;
  const result = solveIntMinMax(graph);
  const scales = result.scales.filter((scale) => scale.driver === processNodeId);
  const materialIds = st().nodes.filter((node) => node.data.kind === 'material')
    .map((node) => (node.data as MaterialNodeData).materialId);
  const inFound = materialIds.includes(chain.input);
  const outFound = materialIds.includes(chain.output);
  const noAbstract = materialIds.every((id) => !ABSTRACT_CATEGORY_INPUT_ID_SET.has(id));
  const scale = scales.reduce((sum, item) => sum + item.value, 0);
  if (result.status === 'conflict' || !inFound || !outFound || !noAbstract || Math.abs(scale - 1) > EPS) {
    chainFailures.push(`${chain.name}: status=${result.status} scale=${scale} mats=${materialIds.join(',')}`);
  }
}
check(`${chainCases.length} 条真实端到端链可解且无抽象物质节点`, chainFailures.length === 0, chainFailures.join('\n'));

// ---------------------------------------------------------------------------
// 5) 新图：七实体/十九配方导出导入
// ---------------------------------------------------------------------------

st().resetCanvas();
const newGraphProcessNodeIds: string[] = [];
for (const [index, truth] of CATEGORY_ENTITIES.entries()) {
  const ids = truth.members.map((member) => variantId(truth, member));
  const processNodeId = st().addProcessNode(ids[0], { x: index * 420, y: (index % 2) * 520 });
  newGraphProcessNodeIds.push(processNodeId);
  for (const id of ids) st().addRecipeToProcess(processNodeId, id);
}

const newGraphBefore = new Map(newGraphProcessNodeIds.map((nodeId) => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId)!;
  const data = node.data as ProcessNodeData;
  return [nodeId, {
    processId: data.processId,
    recipeIds: [...(data.recipeIds ?? [])].sort(),
    position: { ...node.position },
  }] as const;
}));
const exported = st().exportCanvas();
st().resetCanvas();
st().importCanvas(exported);
const newGraphAfter = new Map(newGraphProcessNodeIds.map((nodeId) => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  const data = node?.data as ProcessNodeData | undefined;
  return [nodeId, node && data ? {
    processId: data.processId,
    recipeIds: [...(data.recipeIds ?? [])].sort(),
    position: { ...node.position },
  } : undefined] as const;
}));
const newGraphRecipeCount = [...newGraphAfter.values()].reduce((sum, row) => sum + (row?.recipeIds.length ?? 0), 0);
const newGraphNoAbstract = st().nodes.every((node) => node.data.kind !== 'material'
  || !ABSTRACT_CATEGORY_INPUT_ID_SET.has((node.data as MaterialNodeData).materialId));
check('新图导入后保留 7 个实体节点 / 19 条具体配方',
  newGraphAfter.size === 7 && newGraphRecipeCount === 19 && newGraphNoAbstract);
check('新图导出导入保留 processId / recipeIds / 位置',
  [...newGraphBefore].every(([nodeId, before]) => JSON.stringify(newGraphAfter.get(nodeId)) === JSON.stringify(before)));

console.log(failures === 0
  ? '\n类别输入展开、求解与当前存档回归全部通过 ✅'
  : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
