// 全固体挖掘驱动边回归：node --import tsx src/solver/mining-driver.store.check.ts
import { materials } from '../data/database';
import {
  DIGGING_YIELD_RATIO,
  DRIVER_TRANSFORMS,
  SOLID_MATERIAL_IDS,
  driverTransformsConsuming,
  driverTransformsProducing,
} from '../data/processes';
import { useStore } from '../store';

const st = () => useStore.getState();
let failures = 0;
const check = (name: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}${condition || detail == null ? '' : ` — ${JSON.stringify(detail)}`}`);
};
const near = (actual: number | undefined, expected: number) => (
  actual != null && Math.abs(actual - expected) < 1e-6
);
const materialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};
const driverTransformIdOf = (edge: ReturnType<typeof st>['edges'][number]) => (
  (edge.data as { driver?: { transformId?: string } } | undefined)?.driver?.transformId
);

const publicSolidIds = [...SOLID_MATERIAL_IDS].sort();
const miningTransforms = DRIVER_TRANSFORMS
  .filter((transform) => transform.id.startsWith('dig:'))
  .sort((left, right) => left.source.localeCompare(right.source));

check('每一种公开固态物质都恰有一条挖掘转换',
  miningTransforms.length === publicSolidIds.length
  && publicSolidIds.every((materialId) => (
    miningTransforms.filter((transform) => transform.id === `dig:${materialId}`).length === 1
  )),
{ solids: publicSolidIds.length, transforms: miningTransforms.length });
check('挖掘转换不会错误加入气体、液体或虚拟资源',
  miningTransforms.every((transform) => (
    materials.find((material) => material.id === transform.source)?.category === 'solid'
  )));
check('胶合板、木材和粘胶木材等非天然矿层固体也有挖掘转换',
  ['FabricatedWood', 'WoodLog', 'PalmWood'].every((materialId) => (
    miningTransforms.some((transform) => transform.source === materialId)
  )));
check('精炼铜方格具有挖掘转换',
  miningTransforms.some((transform) => transform.id === 'dig:Copper'));
check('全部挖掘转换保持同种物质并只保留一半质量',
  miningTransforms.every((transform) => (
    transform.source === transform.target
    && transform.ratio === DIGGING_YIELD_RATIO
    && transform.short === '挖掘'
  )));
const dirtMining = driverTransformsConsuming('Dirt')
  .find((transform) => transform.id === 'dig:Dirt');
check('泥土去处可以发现挖掘驱动', !!dirtMining);
check('泥土来源也可以发现同一挖掘驱动',
  driverTransformsProducing('Dirt').some((transform) => transform.id === 'dig:Dirt'));

st().resetCanvas();
const naturalDirtId = st().addMaterialNode('Dirt', { x: 0, y: 0 });
if (dirtMining) st().addDriverEdge(naturalDirtId, dirtMining, 'dest');
const minedFromInput = st().edges.find((edge) => driverTransformIdOf(edge) === 'dig:Dirt');
const minedDirtId = minedFromInput?.target;
check('从去处添加挖掘会创建两个独立的同名泥土节点',
  minedFromInput?.source === naturalDirtId
  && minedDirtId != null
  && minedDirtId !== naturalDirtId
  && materialIdOf(minedDirtId) === 'Dirt',
minedFromInput);
check('挖掘使用简单驱动边而不创建伪过程节点',
  st().nodes.every((node) => node.data.kind !== 'process')
  && (minedFromInput?.data as { driver?: { ratio?: number } } | undefined)?.driver?.ratio === 0.5);

st().setExternalPort(naturalDirtId, { mode: 'pin', value: -100 });
if (minedDirtId) st().setExternalPort(minedDirtId, { mode: 'pin', value: 50 });
const naturalBalance = st().balance.find((entry) => entry.nodeId === naturalDirtId);
const minedBalance = st().balance.find((entry) => entry.nodeId === minedDirtId);
check('100 kg 原始泥土经挖掘只得到 50 kg',
  st().solveTrace.status === 'determined'
  && near(naturalBalance?.flow, 100)
  && near(minedBalance?.flow, 50),
{ status: st().solveTrace.status, naturalBalance, minedBalance });

if (minedDirtId) st().mergeMaterialNodes(naturalDirtId, minedDirtId);
check('挖掘前后的同名节点不能被拖拽合并成无效自环',
  st().nodes.some((node) => node.id === naturalDirtId)
  && st().nodes.some((node) => node.id === minedDirtId)
  && st().edges.some((edge) => edge.id === minedFromInput?.id));

if (dirtMining) st().addDriverEdge(naturalDirtId, dirtMining, 'dest');
check('同一原料节点重复添加不会生成第二条挖掘边',
  st().edges.filter((edge) => (
    edge.source === naturalDirtId && driverTransformIdOf(edge) === 'dig:Dirt'
  )).length === 1);

st().resetCanvas();
const minedAnchorId = st().addMaterialNode('Dirt', { x: 340, y: 0 });
if (dirtMining) st().addDriverEdge(minedAnchorId, dirtMining, 'source');
const minedFromOutput = st().edges.find((edge) => driverTransformIdOf(edge) === 'dig:Dirt');
check('从来源添加时当前节点作为挖掘产物并在左侧创建原始固体',
  minedFromOutput?.target === minedAnchorId
  && minedFromOutput.source !== minedAnchorId
  && materialIdOf(minedFromOutput.source) === 'Dirt',
minedFromOutput);

st().resetCanvas();
console.log(failures === 0
  ? '\n全固体挖掘驱动边全部通过 ✅'
  : `\n全固体挖掘驱动边 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
