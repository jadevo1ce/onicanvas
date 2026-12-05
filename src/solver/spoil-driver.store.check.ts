// 食物腐烂驱动边展示回归：node --import tsx src/solver/spoil-driver.store.check.ts
import { driverTransformsConsuming } from '../data/processes';
import { useStore } from '../store';

const st = () => useStore.getState();
let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
};

type SpoilDriverData = {
  short?: string;
  nameOnly?: boolean;
  icon?: string;
  note?: string;
  sub?: string;
  transformId?: string;
};
const materialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};

const transform = driverTransformsConsuming('Carrot')
  .find((candidate) => candidate.id === 'spoil:Carrot');
check('羽叶果薯可选食物腐烂驱动', !!transform);
const dinosaurMeatTransform = driverTransformsConsuming('DinosaurMeat')
  .find((candidate) => candidate.id === 'spoil:DinosaurMeat');
check('硬肉可选食物腐烂驱动',
  dinosaurMeatTransform?.target === 'RotPile'
  && dinosaurMeatTransform.note?.includes('4 周期') === true,
  JSON.stringify(dinosaurMeatTransform));
const mimilletTransform = driverTransformsConsuming('ButterflyPlantSeed')
  .find((candidate) => candidate.id === 'spoil:ButterflyPlantSeed');
check('拟种可选食物腐烂驱动',
  mimilletTransform?.target === 'RotPile'
  && mimilletTransform.note?.includes('8 周期') === true,
  JSON.stringify(mimilletTransform));

st().resetCanvas();
const foodNodeId = st().addMaterialNode('Carrot', { x: 0, y: 0 });
if (transform) st().addDriverEdge(foodNodeId, transform);
const spoilEdge = st().edges.find((edge) => (
  (edge.data as { driver?: SpoilDriverData } | undefined)?.driver?.transformId === 'spoil:Carrot'
));
const driver = (spoilEdge?.data as { driver?: SpoilDriverData } | undefined)?.driver;
check('食物腐烂边只显示统一短名',
  (spoilEdge?.data as { label?: string } | undefined)?.label === '食物腐烂'
  && driver?.short === '食物腐烂'
  && driver.nameOnly === true,
  JSON.stringify(spoilEdge?.data));
check('食物腐烂边不再显示图标和大段说明',
  driver?.icon == null,
  JSON.stringify(spoilEdge?.data));
check('食物腐烂的 1:1 质量转化显示 100%', driver?.sub === '100%', JSON.stringify(spoilEdge?.data));

if (spoilEdge) {
  const saved = JSON.parse(st().exportCanvas());
  const savedEdge = saved.edges.find((edge: { id: string }) => edge.id === spoilEdge.id);
  savedEdge.data.label = '腐烂';
  savedEdge.data.driver.short = '腐烂';
  savedEdge.data.driver.nameOnly = false;
  savedEdge.data.driver.icon = '/oni-icons/RotPile.png';
  st().importCanvas(JSON.stringify(saved));
  const restoredEdge = st().edges.find((edge) => edge.id === spoilEdge.id);
  const restoredDriver = (restoredEdge?.data as { driver?: SpoilDriverData } | undefined)?.driver;
  check('旧画布恢复时自动升级为简洁展示',
    (restoredEdge?.data as { label?: string } | undefined)?.label === '食物腐烂'
    && restoredDriver?.short === '食物腐烂'
    && restoredDriver.nameOnly === true
    && restoredDriver.icon == null,
    JSON.stringify(restoredEdge?.data));
}

const decayTransform = driverTransformsConsuming('RotPile')
  .find((candidate) => candidate.id === 'decay:RotPile');
check('腐烂物可选自然分解驱动', !!decayTransform);

st().resetCanvas();
const rotPileNodeId = st().addMaterialNode('RotPile', { x: 0, y: 0 });
if (decayTransform) st().addDriverEdge(rotPileNodeId, decayTransform);
const decayEdge = st().edges.find((edge) => (
  (edge.data as { driver?: SpoilDriverData } | undefined)?.driver?.transformId === 'decay:RotPile'
));
const decayDriver = (decayEdge?.data as { driver?: SpoilDriverData } | undefined)?.driver;
check('自然分解边连接腐烂物与污染土',
  decayEdge?.source === rotPileNodeId
  && materialIdOf(decayEdge.target) === 'ToxicSand'
  && st().nodes.every((node) => node.data.kind !== 'process'),
  JSON.stringify(decayEdge));
check('自然分解边只显示统一短名',
  (decayEdge?.data as { label?: string } | undefined)?.label === '自然分解'
  && decayDriver?.short === '自然分解'
  && decayDriver.nameOnly === true
  && decayDriver.icon == null,
  JSON.stringify(decayEdge?.data));
check('自然分解的 1:1 质量转化显示 100%', decayDriver?.sub === '100%', JSON.stringify(decayEdge?.data));

st().setExternalPort(rotPileNodeId, { mode: 'pin', value: -100 });
const pollutedDirtNodeId = decayEdge?.target;
if (pollutedDirtNodeId) st().setExternalPort(pollutedDirtNodeId, { mode: 'pin', value: 100 });
const rotPileBalance = st().balance.find((entry) => entry.nodeId === rotPileNodeId);
const pollutedDirtBalance = st().balance.find((entry) => entry.nodeId === pollutedDirtNodeId);
check('自然分解按质量 1:1 传递腐烂物流量',
  st().solveTrace.status === 'determined'
  && Math.abs((rotPileBalance?.flow ?? 0) - 100) < 1e-6
  && Math.abs((pollutedDirtBalance?.flow ?? 0) - 100) < 1e-6,
  JSON.stringify({ status: st().solveTrace.status, rotPileBalance, pollutedDirtBalance }));

st().resetCanvas();
console.log(failures === 0
  ? '\n腐烂驱动边展示全部通过 ✅'
  : `\n腐烂驱动边展示 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
