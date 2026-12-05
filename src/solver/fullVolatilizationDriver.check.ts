// 充分挥发驱动边回归：node --import tsx src/solver/fullVolatilizationDriver.check.ts
import { materials } from '../data/database';
import {
  DRIVER_TRANSFORMS,
  driverTransformsConsuming,
  driverTransformsProducing,
  processById,
} from '../data/processes';
import { FULL_VOLATILIZATION_SPECS } from '../data/volatilizationModel';
import { driverTransformCandidateOperation } from '../components/materialCandidateGrouping';
import { useStore } from '../store';

const st = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` — ${JSON.stringify(detail)}`}`);
};
const near = (actual: number | undefined, expected: number) => (
  actual != null && Math.abs(actual - expected) < 1e-6
);
const driverDataOf = (transformId: string) => st().edges
  .map((edge) => edge.data as { driver?: { transformId?: string; ratio?: number; sub?: string; note?: string } } | undefined)
  .find((data) => data?.driver?.transformId === transformId)?.driver;

const expected = [
  ['volatile:debris:BleachStone', 'BleachStone', 'ChlorineGas', 1],
  ['volatile:debris:SlimeMold', 'SlimeMold', 'ContaminatedOxygen', 1],
  ['volatile:any:DirtyWater', 'DirtyWater', 'ContaminatedOxygen', 1],
  ['volatile:debris:OxyRock', 'OxyRock', 'Oxygen', 1],
  ['volatile:cell:OxyRock', 'OxyRock', 'Oxygen', 0.5],
  ['volatile:debris:ToxicSand', 'ToxicSand', 'ContaminatedOxygen', 1],
  ['volatile:cell:ToxicSand', 'ToxicSand', 'ContaminatedOxygen', 0.2],
  ['volatile:cell:ToxicMud', 'ToxicMud', 'ContaminatedOxygen', 0.2],
  ['volatile:cell:Corium', 'Corium', 'NuclearWaste', 0.5],
] as const;

const transforms = DRIVER_TRANSFORMS.filter((transform) => transform.id.startsWith('volatile:'));
check('充分挥发清单恰好登记 9 个质量结算选项',
  FULL_VOLATILIZATION_SPECS.length === expected.length
  && transforms.length === expected.length,
{ specs: FULL_VOLATILIZATION_SPECS.length, transforms: transforms.length });
check('所有充分挥发来源和产物都是公开材料', expected.every(([, source, target]) => (
  materials.some((material) => material.id === source)
  && materials.some((material) => material.id === target)
)));
for (const [id, source, target, ratio] of expected) {
  const transform = transforms.find((candidate) => candidate.id === id);
  const expectedSub = id === 'volatile:debris:ToxicSand'
    ? '100% · 碎片极慢'
    : `${ratio * 100}%`;
  check(`${id} 的物质与质量比正确`,
    transform?.source === source
    && transform.target === target
    && transform.ratio === ratio
    && transform.short === '充分挥发'
    && transform.sub === expectedSub
    && transform.nameOnly === true,
  transform);
}

const pollutedDirtDebris = transforms.find((transform) => transform.id === 'volatile:debris:ToxicSand');
check('污染土碎片在选择前和落图后都携带极慢警告',
  pollutedDirtDebris?.warningLabel === '碎片极慢'
  && pollutedDirtDebris.sub === '100% · 碎片极慢'
  && pollutedDirtDebris.note?.includes('约 54 g/周期') === true
  && pollutedDirtDebris.note.includes('不建议作为稳定的污染氧生产方式'));

check('漂白石去处和氯气来源都能发现充分挥发',
  driverTransformsConsuming('BleachStone').some((transform) => transform.id === 'volatile:debris:BleachStone')
  && driverTransformsProducing('ChlorineGas').some((transform) => transform.id === 'volatile:debris:BleachStone'));
check('氧石同时暴露碎屑 100% 与自然方块 50% 两种选项',
  driverTransformsConsuming('OxyRock').filter((transform) => transform.id.startsWith('volatile:')).length === 2
  && driverTransformsConsuming('OxyRock').some((transform) => transform.id === 'volatile:debris:OxyRock' && transform.ratio === 1)
  && driverTransformsConsuming('OxyRock').some((transform) => transform.id === 'volatile:cell:OxyRock' && transform.ratio === 0.5));
check('污染氧的多个来源归属同一个“充分挥发”二级操作',
  new Set(driverTransformsProducing('ContaminatedOxygen')
    .filter((transform) => transform.id.startsWith('volatile:'))
    .map((transform) => driverTransformCandidateOperation(transform).id)).size === 1
  && driverTransformCandidateOperation(transforms[0]).id === 'driver:volatile:充分挥发');

for (const [processId, ratio] of [
  ['t:Corium>NuclearWaste', 0.5],
  ['t:DirtyWater>ContaminatedOxygen', 1],
  ['t:OxyRock>Oxygen', 0.5],
  ['t:ToxicMud>ContaminatedOxygen', 0.2],
  ['t:ToxicSand>ContaminatedOxygen', 0.2],
] as const) {
  const legacy = processById.get(processId);
  check(`${processId} 仅作旧画布兼容且不再按错误的 1:1 结算`,
    legacy?.canvasMode === 'driver'
    && legacy.outputs[0]?.rate === ratio,
  legacy);
}

const runSolverCase = (transformId: string) => {
  st().resetCanvas();
  const transform = transforms.find((candidate) => candidate.id === transformId);
  if (!transform) return undefined;
  const sourceNodeId = st().addMaterialNode(transform.source, { x: 0, y: 0 });
  st().addDriverEdge(sourceNodeId, transform, 'dest');
  const edge = st().edges.find((candidate) => (
    (candidate.data as { driver?: { transformId?: string } } | undefined)?.driver?.transformId === transformId
  ));
  st().setExternalPort(sourceNodeId, { mode: 'pin', value: -100 });
  if (edge) st().setExternalPort(edge.target, { mode: 'pin', value: 100 * transform.ratio });
  const sourceBalance = st().balance.find((entry) => entry.nodeId === sourceNodeId);
  const targetBalance = st().balance.find((entry) => entry.nodeId === edge?.target);
  return { sourceBalance, targetBalance, edge };
};

const bleach = runSolverCase('volatile:debris:BleachStone');
check('100 份漂白石充分挥发得到 100 份氯气',
  st().solveTrace.status === 'determined'
  && near(bleach?.sourceBalance?.flow, 100)
  && near(bleach?.targetBalance?.flow, 100),
bleach);
const bleachDriver = driverDataOf('volatile:debris:BleachStone');
check('驱动边持久化质量比、百分比与简化假设说明',
  bleachDriver?.ratio === 1
  && bleachDriver.sub === '100%'
  && bleachDriver.note?.includes('不模拟挥发速度') === true);

const naturalOxylite = runSolverCase('volatile:cell:OxyRock');
check('100 份自然方块氧石充分挥发得到 50 份氧气',
  st().solveTrace.status === 'determined'
  && near(naturalOxylite?.sourceBalance?.flow, 100)
  && near(naturalOxylite?.targetBalance?.flow, 50),
naturalOxylite);

check('液态核废料不生成无净变化的挥发自循环',
  transforms.every((transform) => transform.source !== 'NuclearWaste'));

st().resetCanvas();
console.log(failures === 0
  ? '\n充分挥发驱动边全部通过 ✅'
  : `\n充分挥发驱动边 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
