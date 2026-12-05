import { CANVAS_PERSIST_KEY } from '../persistence/canvasStorageKey';
// 材料库闭包 + 导入/持久化回归：pnpm exec tsx src/solver/materialClosure.check.ts
//
// 原审计的 10 个未注册 ID 中，Propane 现已作为未正式开放元素从公开材料库排除；
// 抽象 Food 代理也已退出公开材料库。其余 8 个补遗材料仍需通过导入与持久化闭包。

import { flowDisplayValue, flowUnitOf } from '../data/database';
import { library } from '../data/library';
import { DRIVER_TRANSFORMS, processes } from '../data/processes';
import { CANVAS_FILE_VERSION, CANVAS_FILE_PREVIOUS_VERSION } from '../persistence/canvasDocument';

const auditedMissingIds = [
  'BasicForagePlant',
  'Butterfly',
  'FieldRation',
  'ForestForagePlant',
  'GardenForagePlant',
  'IceCavesForagePlant',
  'MusselTongue',
  'SwampForagePlant',
] as const;
const auditedMissing = new Set<string>(auditedMissingIds);

const removedInvalidRotTransforms = [
  'spoil:BasicForagePlant',
  'spoil:FieldRation',
  'spoil:ForestForagePlant',
  'spoil:GardenForagePlant',
  'spoil:IceCavesForagePlant',
  'spoil:MusselTongue',
  'spoil:SwampForagePlant',
] as const;

let fails = 0;
const check = (name: string, condition: boolean, extra?: unknown) => {
  if (!condition) fails++;
  console.log(`${condition ? '✅' : '❌'} ${name}${extra === undefined ? '' : ` ${JSON.stringify(extra)}`}`);
};

const materialIdsOfProcess = (process: (typeof processes)[number]) =>
  [...process.inputs, ...process.outputs].map((port) => port.materialId);
const materialIdsOfTransform = (transform: (typeof DRIVER_TRANSFORMS)[number]) =>
  [transform.source, transform.target, transform.secondary?.target].filter((id): id is string => !!id);

const expectedMaterialShape = {
  BasicForagePlant: ['food', 'g/s'],
  Butterfly: ['critter', 'count'],
  FieldRation: ['food', 'g/s'],
  ForestForagePlant: ['food', 'g/s'],
  GardenForagePlant: ['food', 'g/s'],
  IceCavesForagePlant: ['food', 'g/s'],
  MusselTongue: ['food', 'g/s'],
  SwampForagePlant: ['food', 'g/s'],
} as const;

for (const id of auditedMissingIds) {
  const material = library.materials[id];
  const [category, unit] = expectedMaterialShape[id];
  check(`${id} 已按正确语义注册`, material?.category === category && material?.unit === unit, material);
}
check('抽象 Food 代理不再进入公开材料库', library.materials.Food == null);
check('Butterfly 按只计数而非质量展示', flowUnitOf('Butterfly') === 'count' && flowDisplayValue('Butterfly', 1000 / 600) === 1);

const allReferencedIds = new Set([
  ...processes.flatMap(materialIdsOfProcess),
  ...DRIVER_TRANSFORMS.flatMap(materialIdsOfTransform),
]);
const stillMissing = [...allReferencedIds].filter((id) => !library.materials[id]).sort();
check('全部显式过程和隐藏转换的材料引用闭合', stillMissing.length === 0, stillMissing);

const affectedProcesses = processes.filter((process) => materialIdsOfProcess(process).some((id) => auditedMissing.has(id)));
const affectedTransforms = DRIVER_TRANSFORMS.filter((transform) => materialIdsOfTransform(transform).some((id) => auditedMissing.has(id)));
const currentTransformIds = new Set(DRIVER_TRANSFORMS.map((transform) => transform.id));
check('当前补遗材料波及 15 个显式过程', affectedProcesses.length === 15, affectedProcesses.map((process) => process.id));
check('补遗材料只保留拟蛾死亡与植物掉落两条合法隐藏转换',
  affectedTransforms.length === 2
  && affectedTransforms.every((transform) => ['death:Butterfly', 'drop:ButterflyPlant'].includes(transform.id)),
  affectedTransforms.map((transform) => transform.id));
check('7 条 CanRot=false 腐烂边未被闭包回归误加回', removedInvalidRotTransforms.every((id) => !currentTransformIds.has(id)), removedInvalidRotTransforms.filter((id) => currentTransformIds.has(id)));
check('旧供给食物代理转换未被闭包回归误加回',
  DRIVER_TRANSFORMS.every((transform) => !transform.id.startsWith('food:')));

// 带着受影响的过程节点和当前合法隐藏转换边做真实 import -> persist -> rehydrate 往返。
// 如果任一端材料未注册，sanitizeGraphBundle 会删节点，并级联删掉连边。
const storage = new Map<string, string>();
const localStorageShim = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); },
  clear: () => storage.clear(),
  key: (index: number) => [...storage.keys()][index] ?? null,
  get length() { return storage.size; },
};
(globalThis as { window?: unknown }).window = { localStorage: localStorageShim };
(globalThis as { localStorage?: unknown }).localStorage = localStorageShim;

const { useStore } = await import('../store');
const state = () => useStore.getState();

const graphMaterialIds = new Set<string>(auditedMissingIds);
for (const process of affectedProcesses) materialIdsOfProcess(process).forEach((id) => graphMaterialIds.add(id));
for (const transform of affectedTransforms) materialIdsOfTransform(transform).forEach((id) => graphMaterialIds.add(id));

const materialNodeId = new Map<string, string>();
const graphNodes: Record<string, unknown>[] = [];
[...graphMaterialIds].sort().forEach((materialId, index) => {
  const id = `closure_mat_${index}`;
  materialNodeId.set(materialId, id);
  graphNodes.push({
    id,
    type: 'material',
    position: { x: (index % 12) * 180, y: Math.floor(index / 12) * 120 },
    data: { kind: 'material', materialId },
  });
});

affectedProcesses.forEach((process, index) => {
  graphNodes.push({
    id: `closure_proc_${index}`,
    type: 'process',
    position: { x: (index % 8) * 220, y: 1200 + Math.floor(index / 8) * 150 },
    data: { kind: 'process', processId: process.id, recipeIds: [] },
  });
});

const graphEdges: Record<string, unknown>[] = affectedTransforms.map((transform, index) => ({
  id: `closure_driver_${index}`,
  source: materialNodeId.get(transform.source)!,
  target: materialNodeId.get(transform.target)!,
  type: 'rate',
  animated: false,
  data: {
    driver: { ratio: transform.ratio, short: transform.short, note: transform.note },
    label: transform.short,
    continuous: true,
  },
}));

// 每个显式过程至少连上一个当初缺失的端口，确保端口节点丢失会被回归捕获。
affectedProcesses.forEach((process, index) => {
  const input = process.inputs.find((port) => auditedMissing.has(port.materialId));
  const output = process.outputs.find((port) => auditedMissing.has(port.materialId));
  const port = input ?? output;
  if (!port) return;
  graphEdges.push({
    id: `closure_process_edge_${index}`,
    source: input ? materialNodeId.get(port.materialId)! : `closure_proc_${index}`,
    target: input ? `closure_proc_${index}` : materialNodeId.get(port.materialId)!,
    type: 'rate',
    animated: false,
    data: { rate: port.rate, continuous: process.continuous },
  });
});

const document = JSON.stringify({ format: 'oni-canvas', version: CANVAS_FILE_VERSION, nodes: graphNodes, edges: graphEdges, moduleLabels: {} });
state().importCanvas(document);

const processIdsInState = () => new Set(state().nodes
  .filter((node) => node.data.kind === 'process')
  .map((node) => node.data.kind === 'process' ? node.data.processId : ''));
const materialIdsInState = () => new Set(state().nodes
  .filter((node) => node.data.kind === 'material')
  .map((node) => node.data.kind === 'material' ? node.data.materialId : ''));
const expectedDriverEdgeIds = new Set(affectedTransforms.map((_, index) => `closure_driver_${index}`));
const retainedDriverEdgeCount = () => state().edges.filter((edge) => expectedDriverEdgeIds.has(edge.id)).length;

check('导入保留 8 个补遗材料节点', auditedMissingIds.every((id) => materialIdsInState().has(id)));
check('导入保留全部 15 个受影响过程节点', affectedProcesses.every((process) => processIdsInState().has(process.id)));
check('导入保留全部 2 条当前合法隐藏转换边', retainedDriverEdgeCount() === affectedTransforms.length, retainedDriverEdgeCount());

const persisted = storage.get(CANVAS_PERSIST_KEY);
check('导入后已写入持久化存储', !!persisted);
useStore.setState({ nodes: [], edges: [], balance: [], poolBalance: [], poolPorts: [], conflict: null, undetermined: [] });
if (persisted) storage.set(CANVAS_PERSIST_KEY, persisted);
await useStore.persist.rehydrate();

check('恢复保留 8 个补遗材料节点', auditedMissingIds.every((id) => materialIdsInState().has(id)));
check('恢复保留全部 15 个受影响过程节点', affectedProcesses.every((process) => processIdsInState().has(process.id)));
check('恢复保留全部 2 条当前合法隐藏转换边', retainedDriverEdgeCount() === affectedTransforms.length, retainedDriverEdgeCount());

// 上一版旧画布可能保存 Food → 标准复制人。导入时应删掉代理节点，并用默认真实食物补回同一需求。
state().importCanvas(JSON.stringify({
  format: 'oni-canvas',
  version: CANVAS_FILE_PREVIOUS_VERSION,
  nodes: [
    { id: 'legacy_food', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Food' } },
    { id: 'legacy_duplicant', type: 'process', position: { x: 240, y: 0 }, data: { kind: 'process', processId: 'd:standard', recipeIds: [] } },
  ],
  edges: [
    { id: 'legacy_food_edge', source: 'legacy_food', target: 'legacy_duplicant', type: 'rate', data: { rate: 1000 / 600 } },
  ],
  moduleLabels: {},
}));
const migratedDuplicant = state().nodes.find((node) => node.id === 'legacy_duplicant');
const migratedBurger = state().nodes.find((node) => (
  node.data.kind === 'material' && node.data.materialId === 'Burger'
));
check('旧画布的 Food 代理自动迁移为冰霜汉堡直连',
  !state().nodes.some((node) => node.data.kind === 'material' && node.data.materialId === 'Food')
  && migratedDuplicant?.data.kind === 'process'
  && migratedDuplicant.data.foodIds?.join(',') === 'Burger'
  && !!migratedBurger
  && state().edges.some((edge) => edge.source === migratedBurger.id && edge.target === 'legacy_duplicant'),
  {
    materials: [...materialIdsInState()],
    duplicant: migratedDuplicant?.data,
  });

console.log(fails === 0 ? '\n材料库闭包与持久化回归全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
