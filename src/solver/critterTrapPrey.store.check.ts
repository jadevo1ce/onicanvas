// 捕草新增猎物的落图、切换与持久化回归。
// node --import tsx src/solver/critterTrapPrey.store.check.ts
import { flowToGs } from '../data/database';
import { DEFAULT_PLANT_CONFIG } from '../data/plantModel';
import { useStore } from '../store';

const st = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const materialIdOf = (nodeId: string) => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-8;

for (const prey of ['Chameleon', 'ChameleonBaby', 'WoodDeer', 'GlassDeerBaby', 'Snail', 'SnailIronBaby', 'HatchBaby', 'Glom']) {
  st().resetCanvas();
  const trapId = st().addProcessNode('p:CritterTrapPlant', { x: 400, y: 200 });
  st().setPlantConfig(trapId, { ...DEFAULT_PLANT_CONFIG, prey });
  st().setProcessCount(trapId, 3);
  const preyEdge = st().edges.find((edge) => edge.target === trapId && materialIdOf(edge.source) === `Live${prey}`);
  const preyBalance = st().balance.find((balance) => balance.nodeId === preyEdge?.source);
  const hydrogenEdge = st().edges.find((edge) => edge.source === trapId && materialIdOf(edge.target) === 'Hydrogen');
  const hydrogenBalance = st().balance.find((balance) => balance.nodeId === hydrogenEdge?.target);
  check(`${prey}：3 株捕草消耗 0.1 只/周期，产生 75 kg/周期氢气`,
    !!preyEdge
    && st().solveTrace.status === 'determined'
    && near(Math.abs(preyBalance?.flow ?? NaN), flowToGs(`Live${prey}`, 0.1))
    && near(Math.abs(hydrogenBalance?.flow ?? NaN), 75 * 1000 / 600),
    { status: st().solveTrace.status, preyBalance, hydrogenBalance });

  const saved = st().exportCanvas();
  st().resetCanvas();
  st().importCanvas(saved);
  const restoredTrap = st().nodes.find((node) => node.id === trapId);
  check(`${prey}：存档恢复保留准确的成体/幼体猎物与连接`,
    restoredTrap?.data.kind === 'process'
    && restoredTrap.data.plant?.prey === prey
    && st().edges.some((edge) => edge.target === trapId && materialIdOf(edge.source) === `Live${prey}`)
    && st().solveTrace.status === 'determined');
}

const trap = st().nodes.find((node) => node.data.kind === 'process' && node.data.processId === 'p:CritterTrapPlant');
if (!trap) throw new Error('Missing critter trap fixture');
check('捕食疫病章鱼不会同时产生其死亡掉落污染氧',
  !st().edges.some((edge) => edge.source === trap.id && materialIdOf(edge.target) === 'ContaminatedOxygen'));
st().setPlantConfig(trap.id, { ...DEFAULT_PLANT_CONFIG, prey: 'ChameleonBaby' });
check('切换疫病章鱼为逸蜥幼崽时替换输入，不残留旧猎物连接',
  st().edges.some((edge) => edge.target === trap.id && materialIdOf(edge.source) === 'LiveChameleonBaby')
  && !st().edges.some((edge) => edge.target === trap.id && materialIdOf(edge.source) === 'LiveGlom'));

console.log(failures === 0 ? '\n捕草新增猎物落图与存档全部通过 ✅' : `\n捕草新增猎物 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
