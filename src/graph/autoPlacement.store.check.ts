// 自动放置主路径接线回归：node --import tsx src/graph/autoPlacement.store.check.ts
import { DRIVER_TRANSFORMS } from '../data/processes';
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { useStore } from '../store';

const state = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

state().resetCanvas();
const duplicantId = state().addProcessNode('d:standard', { x: 0, y: 0 });
const duplicantPorts = state().nodes.filter((node) => node.autoPlacement?.anchorId === duplicantId);
check('直接放置过程时用户落点不动，自动生成的端口等待标签感知布局',
  !state().nodes.find((node) => node.id === duplicantId)?.autoPlacement
  && duplicantPorts.length >= 3
  && duplicantPorts.every((node) => state().edges.some((edge) => edge.id === node.autoPlacement?.edgeId)));

state().resetCanvas();
const oxygenId = state().addMaterialNode('Oxygen', { x: 0, y: 0 });
const bareDriverId = state().addBareDriver(oxygenId, 'b:Electrolyzer#0', 'source');
const bareDriver = state().nodes.find((node) => node.id === bareDriverId);
check('从物质目录生成过程时记录锚点、边和左侧方向',
  bareDriver?.autoPlacement?.anchorId === oxygenId
  && bareDriver.autoPlacement.direction === 'left'
  && state().edges.some((edge) => edge.id === bareDriver.autoPlacement?.edgeId));

state().resetCanvas();
const dirtId = state().addMaterialNode('Dirt', { x: 0, y: 0 });
const digging = DRIVER_TRANSFORMS.find((transform) => transform.id === 'dig:Dirt');
if (digging) state().addDriverEdge(dirtId, digging, 'dest');
const dugNode = state().nodes.find((node) => node.id !== dirtId);
check('隐式物质转化的新端点也走统一放置请求',
  !!digging
  && dugNode?.autoPlacement?.anchorId === dirtId
  && dugNode.autoPlacement.direction === 'right');

state().resetCanvas();
const squirrelId = state().addProcessNode('c:Squirrel:ForestTree', { x: 500, y: 500 });
state().setCritterConfig(squirrelId, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 9,
  foodIds: ['ForestTree'],
  replenish: 'adult',
});
// 模拟首批端口已经完成测量收口，然后在配置中新增咸乳输入。
useStore.setState((current) => ({
  nodes: current.nodes.map((node) => {
    const { autoPlacement: _autoPlacement, ...stableNode } = node;
    return stableNode;
  }),
}));
state().setCritterConfig(squirrelId, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 9,
  foodIds: ['ForestTree'],
  replenish: 'adult',
  feeder: 'milk',
});
const addedMilk = state().nodes.find((node) => node.data.kind === 'material' && node.data.materialId === 'Milk');
check('配置后新增输入按完整端口顺序扇出，不再误占第一个索引',
  addedMilk?.autoPlacement?.anchorId === squirrelId
  && addedMilk.autoPlacement.direction === 'left'
  && addedMilk.position.y > 500);

const exported = state().exportCanvas();
check('运行期自动放置标记不会写入画布文件', !exported.includes('autoPlacement'));

state().resetCanvas();
console.log(failures === 0
  ? '\n自动放置主路径接线全部通过 ✅'
  : `\n自动放置主路径接线 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
