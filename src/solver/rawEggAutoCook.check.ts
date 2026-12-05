// 生蛋高温自动煎蛋驱动边回归：node --import tsx src/solver/rawEggAutoCook.check.ts
import { driverTransformsConsuming, processesConsuming } from '../data/processes';
import { useStore } from '../store';

const st = () => useStore.getState();
let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const materialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};

const transform = driverTransformsConsuming('RawEgg')
  .find((candidate) => candidate.id === 'autocook:RawEgg');
check('生蛋可选“自动煎蛋”驱动', !!transform);
check('自动煎蛋为生蛋→煎蛋卷质量 1:1',
  transform?.source === 'RawEgg' && transform.target === 'CookedEgg' && transform.ratio === 1,
  JSON.stringify(transform));
check('自动煎蛋说明保留 71°C 触发条件', transform?.note?.includes('71°C') === true, transform?.note);
check('电动烤炉煎蛋卷配方仍然保留',
  processesConsuming('RawEgg').some((process) => process.id === 'cr:CookingStation_I_RawEgg_O_CookedEgg'));

st().resetCanvas();
const rawEggNodeId = st().addMaterialNode('RawEgg', { x: 0, y: 0 });
if (transform) st().addDriverEdge(rawEggNodeId, transform);
const driverEdges = st().edges.filter((edge) => (
  edge.source === rawEggNodeId
  && (edge.data as { driver?: { transformId?: string } } | undefined)?.driver?.transformId === 'autocook:RawEgg'
));
const cookedEggNodeId = driverEdges[0]?.target;
check('添加后只生成一条隐式驱动边', driverEdges.length === 1, `got ${driverEdges.length}`);
check('驱动边目标是煎蛋卷物质节点', !!cookedEggNodeId && materialIdOf(cookedEggNodeId) === 'CookedEgg');
check('驱动边不创建伪建筑节点', st().nodes.every((node) => node.data.kind !== 'process'));
check('无数量概念的 1:1 自动转化显示 100%',
  (driverEdges[0]?.data as { driver?: { sub?: string } } | undefined)?.driver?.sub === '100%');

st().setExternalPort(rawEggNodeId, { mode: 'pin', value: -100 });
if (cookedEggNodeId) st().setExternalPort(cookedEggNodeId, { mode: 'pin', value: 100 });
const rawEggBalance = st().balance.find((entry) => entry.nodeId === rawEggNodeId);
const cookedEggBalance = st().balance.find((entry) => entry.nodeId === cookedEggNodeId);
check('求解器按 1:1 传递全部生蛋流量',
  st().solveTrace.status === 'determined'
  && Math.abs((rawEggBalance?.flow ?? 0) - 100) < 1e-6
  && Math.abs((cookedEggBalance?.flow ?? 0) - 100) < 1e-6,
  JSON.stringify({ status: st().solveTrace.status, rawEggBalance, cookedEggBalance }));

if (transform) st().addDriverEdge(rawEggNodeId, transform);
const duplicateCount = st().edges.filter((edge) => (
  edge.source === rawEggNodeId
  && (edge.data as { driver?: { transformId?: string } } | undefined)?.driver?.transformId === 'autocook:RawEgg'
)).length;
check('重复添加不会生成重复驱动边', duplicateCount === 1, `got ${duplicateCount}`);

console.log(failures === 0 ? '\n生蛋自动煎蛋驱动边全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
