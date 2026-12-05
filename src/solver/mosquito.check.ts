// 蚋虱叮咬普通资源回归：node --import tsx src/solver/mosquito.check.ts
// 验证叮咬由 MosquitoBite 物质端口表达，不再依赖 process→process 联系边。
import { useStore } from '../store';
import { critterPorts, DEFAULT_CRITTER_CONFIG, computeHappiness } from '../data/critterModel';
import { DEFAULT_DUPLICANT_CONFIG } from '../data/processes';

const st = () => useStore.getState();
let fails = 0;
function check(name: string, cond: boolean, extra = '') {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
}

const materialIdOfNode = (id: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === id);
  return node?.data.kind === 'material'
    ? (node.data as { materialId: string }).materialId
    : undefined;
};

const resourceEdge = (processNodeId: string, materialId: string, dir: 'in' | 'out') => (
  st().edges.find((edge) => (
    dir === 'in'
      ? edge.target === processNodeId && materialIdOfNode(edge.source) === materialId
      : edge.source === processNodeId && materialIdOfNode(edge.target) === materialId
  ))
);

const visitsPerCycle = (edge: ReturnType<typeof resourceEdge>): number => {
  const rate = Number((edge?.data as { rate?: number } | undefined)?.rate ?? 0);
  return rate * 600 / 1000;
};

const isOrdinaryResourceEdge = (edge: ReturnType<typeof resourceEdge>): boolean => {
  if (!edge) return false;
  const data = edge.data as { biteLink?: boolean } | undefined;
  return data?.biteLink !== true
    && (materialIdOfNode(edge.source) === 'MosquitoBite'
      || materialIdOfNode(edge.target) === 'MosquitoBite');
};

// 1. 领域模型：两个开关直接决定普通资源端口和完整效果。
{
  const mosquitoBase = critterPorts('Mosquito', {
    ...DEFAULT_CRITTER_CONFIG,
    tame: false,
    fed: false,
    happiness: 0,
  });
  const mosquitoProviding = critterPorts('Mosquito', {
    ...DEFAULT_CRITTER_CONFIG,
    tame: false,
    fed: false,
    happiness: 0,
    provideBites: true,
  });
  const bittenHatch = critterPorts('Hatch', {
    ...DEFAULT_CRITTER_CONFIG,
    tame: true,
    fed: true,
    happiness: 3,
    receiveBites: true,
  });

  const provided = mosquitoProviding.outputs.find((port) => port.materialId === 'MosquitoBite');
  const received = bittenHatch.inputs.find((port) => port.materialId === 'MosquitoBite');
  check('蚋虱开启提供叮咬后输出 1 次/周期·只',
    Math.abs((provided?.rate ?? 0) * 600 / 1000 - 1) < 1e-9);
  check('小动物开启接受叮咬后输入 2 次/周期·只',
    Math.abs((received?.rate ?? 0) * 600 / 1000 - 2) < 1e-9);
  check('未开启时没有 MosquitoBite 输出',
    !mosquitoBase.outputs.some((port) => port.materialId === 'MosquitoBite'));
  check('提供叮咬是完整繁殖效果 R×2.25',
    Math.abs(mosquitoProviding.meta.breedMul - 2.25) < 1e-9);

  const normalHappiness = computeHappiness({
    ...DEFAULT_CRITTER_CONFIG,
    tame: true,
    happyMods: { groomed: true },
    receiveBites: false,
  }, 'Hatch');
  const bittenHappiness = computeHappiness({
    ...DEFAULT_CRITTER_CONFIG,
    tame: true,
    happyMods: { groomed: true },
    receiveBites: true,
  }, 'Hatch');
  check('接受叮咬固定造成 −1 幸福',
    Math.abs(bittenHappiness - (normalHappiness - 1)) < 1e-9);
}

// 2. store 对账：小动物两端和标准复制人都生成 MosquitoBite 普通物质边。
{
  useStore.setState({ nodes: [], edges: [] });

  const mosquitoConfig = {
    ...DEFAULT_CRITTER_CONFIG,
    tame: false,
    fed: false,
    happiness: 0,
    provideBites: true,
  };
  const hatchConfig = {
    ...DEFAULT_CRITTER_CONFIG,
    tame: true,
    fed: true,
    happiness: 3,
    foodIds: ['Dirt'],
    receiveBites: true,
  };

  const mosquitoId = st().addProcessNode('c:Mosquito', { x: 0, y: 0 });
  st().setCritterConfig(mosquitoId, mosquitoConfig);
  const hatchId = st().addProcessNode('c:Hatch:Dirt', { x: 500, y: 0 });
  st().setCritterConfig(hatchId, hatchConfig);
  const duplicantId = st().addProcessNode('d:standard', { x: 1000, y: 0 });
  st().setDuplicantConfig(duplicantId, {
    ...DEFAULT_DUPLICANT_CONFIG,
    services: { receiveBites: true },
  });

  const mosquitoOut = resourceEdge(mosquitoId, 'MosquitoBite', 'out');
  const hatchIn = resourceEdge(hatchId, 'MosquitoBite', 'in');
  const duplicantIn = resourceEdge(duplicantId, 'MosquitoBite', 'in');

  check('蚋虱输出是 MosquitoBite 普通物质边',
    isOrdinaryResourceEdge(mosquitoOut) && Math.abs(visitsPerCycle(mosquitoOut) - 1) < 1e-9);
  check('小动物输入是 MosquitoBite 普通物质边',
    isOrdinaryResourceEdge(hatchIn) && Math.abs(visitsPerCycle(hatchIn) - 2) < 1e-9);
  check('标准复制人输入是 MosquitoBite 普通物质边',
    isOrdinaryResourceEdge(duplicantIn) && Math.abs(visitsPerCycle(duplicantIn) - 1) < 1e-9);

  const biteMaterials = st().nodes.filter((node) => (
    node.data.kind === 'material'
    && (node.data as { materialId: string }).materialId === 'MosquitoBite'
  ));
  check('叮咬物质节点与普通资源一样不自动添加平衡断点',
    biteMaterials.length === 3
    && biteMaterials.every((node) => (
      (node.data as { externalPort?: unknown }).externalPort == null
    )), `nodes=${biteMaterials.length}`);
  check('新图中不存在 biteLink 联系边',
    !st().edges.some((edge) => (edge.data as { biteLink?: boolean } | undefined)?.biteLink));

  const mosquitoStored = st().nodes.find((node) => node.id === mosquitoId)?.data;
  const hatchStored = st().nodes.find((node) => node.id === hatchId)?.data;
  check('store 保存提供/接受开关且不写旧瞬态占比',
    mosquitoStored?.kind === 'process'
    && hatchStored?.kind === 'process'
    && mosquitoStored.critter?.provideBites === true
    && mosquitoStored.critter?.biteBreedBoost == null
    && hatchStored.critter?.receiveBites === true
    && hatchStored.critter?.biteHappyDelta == null);

  // 关闭开关必须由同一通用端口对账删除边，而不是删除某条特殊联系边。
  st().setCritterConfig(mosquitoId, { ...mosquitoConfig, provideBites: false });
  st().setCritterConfig(hatchId, { ...hatchConfig, receiveBites: false });
  st().setDuplicantConfig(duplicantId, {
    ...DEFAULT_DUPLICANT_CONFIG,
    services: { receiveBites: false },
  });
  check('关闭三个开关后 MosquitoBite 端口边全部移除',
    !resourceEdge(mosquitoId, 'MosquitoBite', 'out')
    && !resourceEdge(hatchId, 'MosquitoBite', 'in')
    && !resourceEdge(duplicantId, 'MosquitoBite', 'in'));
}

console.log(fails === 0 ? '\n蚋虱叮咬普通资源 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
