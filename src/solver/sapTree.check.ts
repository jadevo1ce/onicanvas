// 试验体52B求解回归：npx tsx src/solver/sapTree.check.ts
import { useStore } from '../store';
import { cycleToGs } from '../data/database';
import { SAP_TREE_PROCESS_ID } from '../data/sapTreeModel';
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
const balFlowKg = (matId: string) => kgc(st().balance.find((b) => b.materialId === matId)?.flow ?? 0);

console.log('\n— 试验体52B cap/run 求解 —');

{
  reset();
  const pid = st().addProcessNode(SAP_TREE_PROCESS_ID, { x: 0, y: 0 });
  const pd = st().nodes.find((n) => n.id === pid)!.data as ProcessNodeData;
  check('落子即固定 1 棵', pd.pinned === true && pd.count === 1, pd);
  check('无可切换运行模式', pd.mode === undefined, pd);

  for (const count of [0.5, undefined]) {
    st().setProcessCount(pid, count);
    const data = st().nodes.find((n) => n.id === pid)!.data as ProcessNodeData;
    check(`尝试设置数量为 ${count ?? '自动'} 后仍固定 1 棵`, data.pinned === true && data.count === 1, data);
  }

  const { graph } = storeToLinear(st().nodes as AppNode[], st().edges, { autoSlackOpenEnds: true });
  const drv = graph.drivers.find((d) => d.id === pid)!;
  check('一棵固定运行', drv.capCount == null && drv.fixedCount === 1, drv);

  st().setExternalPort(matNode('Resin').id, { mode: 'pin', value: cycleToGs(225) });
  check('225kg/周期树液需求无冲突', st().conflict == null, st().conflict);
  check('固定一棵吃满：冰霜汉堡 15kg/周期', approx(balFlowKg('Burger'), 15), balFlowKg('Burger'));
  check('树液输出 450kg/周期，需求外余量保留', approx(balFlowKg('Resin'), 450), balFlowKg('Resin'));
}

{
  reset();
  const pid = st().addProcessNode(SAP_TREE_PROCESS_ID, { x: 0, y: 0 });
  const { graph } = storeToLinear(st().nodes as AppNode[], st().edges, { autoSlackOpenEnds: true });
  const drv = graph.drivers.find((d) => d.id === pid)!;
  check('推动模式 fixedCount=1', drv.fixedCount === 1 && drv.capCount == null, drv);
  st().solve();
  check('推动模式吃满：冰霜汉堡 15kg/周期', approx(balFlowKg('Burger'), 15), balFlowKg('Burger'));
  check('推动模式树液 450kg/周期', approx(balFlowKg('Resin'), 450), balFlowKg('Resin'));
}

{
  reset();
  const pid = st().addProcessNode(SAP_TREE_PROCESS_ID, { x: 0, y: 0 });
  st().setSapTreeConfig(pid, {
    foodIds: ['Burger', 'BasicPlantFood'],
  });
  st().setExternalPort(matNode('Resin').id, { mode: 'pin', value: cycleToGs(450) });
  const { graph } = storeToLinear(st().nodes as AppNode[], st().edges, { autoSlackOpenEnds: true });
  const solved = solveIntMinMax(graph);
  const driverEdge = (matId: string) => solved.edges.find((e) => e.driver === pid && e.material === matNode(matId).id);
  check('多食物桥接为 2 条配方', graph.drivers.find((d) => d.id === pid)?.recipes.length === 2);
  check('高优先冰霜汉堡吃满 15kg/周期', approx(kgc(driverEdge('Burger')?.value ?? 0), 15), driverEdge('Burger'));
  check('低优先米虱未被使用', approx(kgc(driverEdge('BasicPlantFood')?.value ?? 0), 0), driverEdge('BasicPlantFood'));
}

console.log(`\n${fails === 0 ? '🎉 SapTree 求解通过' : `💥 ${fails} 个断言失败`}`);
if (fails > 0) process.exit(1);
