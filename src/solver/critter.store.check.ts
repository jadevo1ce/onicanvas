import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// 小动物节点 store 集成回归：npx tsx src/solver/critter.store.check.ts
// 无头驱动真实 store：统一蛋经济 —— 净余蛋为输出(可路由孵化屠宰) / 散养缺蛋为输入 + 饿死掉肉。
// 各场景用独立节点(避免复用同一节点的残留状态)。
import { useStore } from '../store';
import { DRIVER_TRANSFORMS, processById } from '../data/processes';

const st = () => useStore.getState();
let fails = 0;
function check(name: string, got: number, want: number, eps = 2) {
  const ok = Math.abs(got - want) <= eps;
  if (!ok) fails++;
  console.log(`${ok ? '✅' : '❌'} ${name}: got ${Math.round(got * 100) / 100} want ${want}`);
}
const hatch = [...processById.values()].find((p) => p.kind === 'critter' && p.entityId === 'Hatch');
if (!hatch) { console.log('❌ 找不到 Hatch 过程'); process.exit(1); }
const flowOf = (matId: string) => st().balance.find((b) => b.materialId === matId)?.flow ?? 0;
const matIdOfNode = (id: string) => {
  const n = st().nodes.find((nn) => nn.id === id);
  return n?.data.kind === 'material' ? (n.data as { materialId: string }).materialId : undefined;
};
// 某物质↔【指定】过程节点的边方向（直接看该过程的边，避免抓到别场景的同名物质节点）
const realDir = (matId: string, procId: string): 'in' | 'out' | null => {
  for (const e of st().edges) {
    if ((e.data as { boundary?: boolean })?.boundary) continue;
    if (e.target === procId && matIdOfNode(e.source) === matId) return 'in';
    if (e.source === procId && matIdOfNode(e.target) === matId) return 'out';
  }
  return null;
};

// 场景A：精养 6 驯化哈奇·喂土·幸福8 → 蛋净余=输出，可接孵化屠宰出蛋壳
{
  const id = st().addProcessNode(hatch.id, { x: 0, y: 0 });
  st().setCritterConfig(id, { tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult', considerMorphs: true });
  st().setProcessCount(id, 6);
  check('A 精养 吃土', flowOf('Dirt'), 1400);
  check('A 精养 产煤', flowOf('Carbon'), 700);
  check('A 精养 蛋净余=输出边', realDir('HatchEgg', id) === 'out' ? 1 : 0, 1, 0.01);
  // 变异(考虑变异开)：基础哈奇养殖应另出 石壳/好运 变种蛋（各 ~2% 副产，独立物质节点+输出边）
  check('A 石壳变种蛋=输出边', realDir('HatchHardEgg', id) === 'out' ? 1 : 0, 1, 0.01);
  check('A 好运变种蛋=输出边', realDir('HatchVeggieEgg', id) === 'out' ? 1 : 0, 1, 0.01);
  check('A 精养 老死掉肉>0', flowOf('Meat') > 0 ? 1 : 0, 1, 0.01);
  // 余蛋接孵化屠宰 → 蛋壳产出（找本节点的净余蛋输出边的物质节点）
  const eggEdge = st().edges.find((e) => e.source === id && matIdOfNode(e.target) === 'HatchEgg');
  if (eggEdge) st().addDestProcess(eggEdge.target, 'cull:HatchEgg');
  check('A 孵化屠宰 蛋壳>0', flowOf('EggShell') > 0 ? 1 : 0, 1, 0.01);
}

// 场景C：散养 驯化·不喂 → 无食物、蛋为缺口(输入)、幼体消耗后成年饿死掉肉
{
  const id = st().addProcessNode(hatch.id, { x: 1200, y: 0 });
  st().setCritterConfig(id, { tame: true, fed: false, happiness: 0, replenish: 'adult' });
  st().setProcessCount(id, 6);
  check('C 散养 无土边', realDir('Dirt', id) === null ? 1 : 0, 1, 0.01);
  check('C 散养 蛋是缺口(输入)', realDir('HatchEgg', id) === 'in' ? 1 : 0, 1, 0.01);
  check('C 散养 饿死掉肉>0', flowOf('Meat') > 0 ? 1 : 0, 1, 0.01);
}

// 场景D：驯化哈奇·喂沉积岩(触发石壳)·考虑变异 → switchCritterEntity 换成石壳哈奇节点
{
  const id = st().addProcessNode(hatch.id, { x: 1800, y: 0 });
  st().setCritterConfig(id, { tame: true, fed: true, happiness: 8, foodIds: ['SedimentaryRock'], replenish: 'adult', considerMorphs: true });
  st().setProcessCount(id, 6);
  const entOf = () => {
    const n = st().nodes.find((nn) => nn.id === id);
    const pid = n?.data.kind === 'process' ? (n.data as { processId: string }).processId : '';
    return processById.get(pid)?.entityId;
  };
  check('D 换前=好吃哈奇', entOf() === 'Hatch' ? 1 : 0, 1, 0.01);
  st().switchCritterEntity(id, 'HatchHard');
  check('D 换后=石壳哈奇', entOf() === 'HatchHard' ? 1 : 0, 1, 0.01);
  check('D 换后仍吃沉积岩', realDir('SedimentaryRock', id) === 'in' ? 1 : 0, 1, 0.01);
  check('D 换后出石壳哈奇蛋(本体)', realDir('HatchHardEgg', id) === 'out' ? 1 : 0, 1, 0.01);
}

// 场景E：抛壳蟹屠宰必须是同一次转化的双产物，而不是可独立缩放的两条过程。
{
  st().resetCanvas();
  const transform = DRIVER_TRANSFORMS.find((d) => d.id === 'butcher:LiveCrab');
  if (!transform) {
    console.log('❌ 找不到 butcher:LiveCrab 驱动转化');
    fails++;
  } else {
    const liveCrab = st().addMaterialNode('LiveCrab', { x: 0, y: 0 });
    st().addDriverEdge(liveCrab, transform);
    st().setExternalPort(liveCrab, { mode: 'pin', value: -60 });
    const shell = st().nodes.find(n => n.data.kind === 'material' && n.data.materialId === 'CrabShell');
    if (shell) st().setExternalPort(shell.id, { mode: 'pin', value: 60 });
    const grouped = st().edges.filter((e) => e.source === liveCrab
      && (e.data as { driver?: { group?: string } })?.driver?.group === transform.id);
    check('E 抛壳蟹屠宰生成同组双产物边', grouped.length, 2, 0.01);
    check('E 60g/s 活体同步产 60g/s 蟹壳', Math.abs(flowOf('CrabShell')), 60, 0.01);
    check('E 60g/s 活体同步产 1.2g/s 生壳肉', Math.abs(flowOf('ShellfishMeat')), 1.2, 0.01);
    check('E 生壳肉:蟹壳固定为 1.2:60', Math.abs(flowOf('ShellfishMeat') / flowOf('CrabShell')), 1.2 / 60, 0.0001);
  }
}

console.log(fails === 0 ? '\n全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
