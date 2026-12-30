import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// 糖心树 + 栓角海豹回归：npx tsx src/solver/spacetree-seal.check.ts
// 1 棵人工满光糖心树喂 3 只海豹：糖心树直饮供 80kg/周期(2只)，蔗糖补 30.8kg/周期(1只)，乙醇总 120kg/周期，种子期望 2.4 颗/周期。
import { useStore } from '../store';
import { processById } from '../data/processes';
import { flowDisplayValue } from '../data/database';
import { SPACE_TREE_NECTAR_FEED_ID } from '../data/specialMaterials';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { solveIntMinMax } from '@engine-test/linsolve';
import type { AppNode } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
const reset = () => useStore.setState({ nodes: [], edges: [], balance: [], poolBalance: [], poolPorts: [], conflict: null, undetermined: [] });
let fails = 0;
const check = (label: string, cond: boolean, got?: unknown) => {
  console.log(`   ${cond ? '✅' : '❌'} ${label}${cond ? '' : `  得到 ${JSON.stringify(got)}`}`);
  if (!cond) fails++;
};
const kgc = (gs: number) => gs * 600 / 1000;
const approx = (a: number | undefined, b: number, t = 0.05) => a != null && Math.abs(a - b) <= t;
const matNode = (matId: string) => st().nodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === matId)!;

console.log('\n— 糖心树 + 栓角海豹 —');

reset();
const treeProc = [...processById.values()].find((p) => p.kind === 'plant' && p.entityId === 'SpaceTree');
const sealProc = [...processById.values()].find((p) => p.kind === 'critter' && p.entityId === 'Seal');
if (!treeProc || !sealProc) {
  console.log('❌ 找不到糖心树或栓角海豹过程');
  process.exit(1);
}

const tree = st().addProcessNode(treeProc.id, { x: 0, y: 0 });
st().setPlantConfig(tree, { wild: false, mutation: null, spaceTreeMode: 'seal', spaceTreeBranches: 5, spaceTreeLux: 10000 });
st().setProcessCount(tree, 1);

const seal = st().addProcessNode(sealProc.id, { x: 640, y: 0 });
st().setCritterConfig(seal, {
  tame: true,
  fed: true,
  happiness: 8,
  replenish: 'adult',
  foodIds: [SPACE_TREE_NECTAR_FEED_ID, 'Sucrose'],
});
st().setProcessCount(seal, 3);

const feedNodes = st().nodes.filter((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === SPACE_TREE_NECTAR_FEED_ID);
if (feedNodes.length >= 2) st().mergeMaterialNodes(feedNodes[0].id, feedNodes[1].id);

const { graph } = storeToLinear(st().nodes as AppNode[], st().edges, { autoSlackOpenEnds: true });
const sealDriver = graph.drivers.find((d) => d.id === seal)!;
check('海豹 driver 含 2 条食物配方', sealDriver.recipes.length === 2, sealDriver);
check('海豹 fixedCount=3(两食物配方规模之和)', sealDriver.fixedCount === 3, sealDriver);

const solved = solveIntMinMax(graph);
const edgeVal = (driver: string, matId: string) => solved.edges
  .filter((e) => e.driver === driver && e.material === matNode(matId).id)
  .reduce((sum, e) => sum + e.value, 0);
check('糖心树输出直饮 80kg/周期', approx(kgc(edgeVal(tree, SPACE_TREE_NECTAR_FEED_ID)), 80), kgc(edgeVal(tree, SPACE_TREE_NECTAR_FEED_ID)));
check('海豹吃满糖心树直饮 80kg/周期', approx(kgc(edgeVal(seal, SPACE_TREE_NECTAR_FEED_ID)), 80), kgc(edgeVal(seal, SPACE_TREE_NECTAR_FEED_ID)));
check('海豹用蔗糖补 30.8kg/周期', approx(kgc(edgeVal(seal, 'Sucrose')), 30.8), kgc(edgeVal(seal, 'Sucrose')));
check('海豹产乙醇 120kg/周期', approx(kgc(edgeVal(seal, 'Ethanol')), 120), kgc(edgeVal(seal, 'Ethanol')));
check('海豹排泄糖心树种子 2.4颗/周期', approx(flowDisplayValue('SpaceTreeSeed', edgeVal(seal, 'SpaceTreeSeed')), 2.4, 0.01), flowDisplayValue('SpaceTreeSeed', edgeVal(seal, 'SpaceTreeSeed')));

st().solve();
const sealNode = st().nodes.find((n) => n.id === seal)!.data as ProcessNodeData;
check('求解后海豹总数仍显示 3', sealNode.count === 3, sealNode);

console.log(`\n${fails === 0 ? '🎉 糖心树+海豹求解通过' : `💥 ${fails} 个断言失败`}`);
if (fails > 0) process.exit(1);
