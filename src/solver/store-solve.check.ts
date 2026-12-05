// ============================================================================
// 生产路径回归 —— store 的 solveGraph 现已换成线性核。无头驱动真实 store 动作搭图,
// 断言节点台数 + balance 净流量正确(开口物质靠 autoSlackOpenEnds 自动吸收盈亏)。
// 运行:  npx tsx src/solver/store-solve.check.ts
// ============================================================================

import { useStore } from '../store';
import type { ProcessNodeData, MaterialNodeData } from '../types';

const st = () => useStore.getState();
const reset = () => useStore.setState({ nodes: [], edges: [], balance: [] });
const procNode = (pid: string) => st().nodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === pid)!;
const matNode = (mid: string) => st().nodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === mid)!;
const matCount = (pid: string) => (procNode(pid).data as ProcessNodeData).count;
const bal = (materialId: string) => st().balance.find((b) => b.materialId === materialId);

let failures = 0;
function check(label: string, cond: boolean, detail?: string) {
  console.log(`   ${cond ? '✅' : '❌'} ${label}${cond ? '' : `  ${detail ?? ''}`}`);
  if (!cond) failures++;
}
const approx = (a: number | undefined, b: number, t = 0.6) => a != null && Math.abs(a - b) < t;

// ---------------------------------------------------------------------------
console.log('\n生产①  10 复制人(钉死)→ 电解器(来源) —— 开口物质自动吸收盈亏');
reset();
const O2 = st().addMaterialNode('Oxygen', { x: 0, y: 0 });
st().addSourceProcess(O2, 'b:Electrolyzer#0'); // 产 O2,建 Water/Hydrogen 开口
st().addDestProcess(O2, 'd:standard');         // 耗 O2,建 CO2 开口
st().setProcessCount(procNode('d:standard').id, 10);
st().solve();
console.log(`   电解器台数=${matCount('b:Electrolyzer#0')}  复制人=${matCount('d:standard')}`);
console.log(`   平衡: Water=${bal('Water')?.net}  Hydrogen=${bal('Hydrogen')?.net}  CO2=${bal('CarbonDioxide')?.net}  O2 net=${bal('Oxygen')?.net} flow=${bal('Oxygen')?.flow}`);
check('电解器 ≈ 1.126 台', approx(matCount('b:Electrolyzer#0'), 1000 / 888, 0.01));
check('复制人 = 10(钉死)', matCount('d:standard') === 10);
check('Water 缺口 ≈ -1126', approx(bal('Water')?.net, -1126.1));
check('Hydrogen 盈余 ≈ +126', approx(bal('Hydrogen')?.net, 126.1));
check('CO2 盈余 ≈ +20', approx(bal('CarbonDioxide')?.net, 20));
check('O2 平衡(net≈0, flow≈1000)', approx(bal('Oxygen')?.net, 0, 0.5) && approx(bal('Oxygen')?.flow, 1000));

// ---------------------------------------------------------------------------
console.log('\n生产②  裸植物无锚点 → 保持待求；显式 0 目标 → 求解为 0');
reset();
const Fiber = st().addMaterialNode('BasicFabric', { x: 0, y: 0 });
st().addSourceProcess(Fiber, 'p:BasicFabricPlant');
const reed = procNode('p:BasicFabricPlant');
if (reed) {
  st().setPlantConfig(reed.id, { wild: false, mutation: null, considerSeeds: true, farmingLevel: 1 });
  const reedSeed = st().nodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'BasicFabricMaterialPlantSeed');
  check('顶针芦苇计入种子 → 画布创建种子输出节点/边', !!reedSeed && st().edges.some((e) => e.source === reed.id && e.target === reedSeed.id), reedSeed ? '' : '缺少 BasicFabricMaterialPlantSeed');
  st().solve();
  const freeCnt = (reed.data as ProcessNodeData).count;
  console.log(`   无锚点顶针芦苇=${freeCnt}（应保持待求,不把空跑最小值 0 写回）`);
  check('未钉、无需求、无外部口 → 台数保持待求', freeCnt == null, `得到 ${freeCnt}`);
  st().setExternalPort(matNode('BasicFabric').id, { mode: 'pin', value: 0 });
  const anchoredCnt = matCount('p:BasicFabricPlant');
  console.log(`   显式 BasicFabric 输出 0 后顶针芦苇=${anchoredCnt}`);
  check('显式 0 目标 → 求解台数显示 0', anchoredCnt === 0, `得到 ${anchoredCnt}`);
} else {
  console.log('   (跳过:无 BasicFabricPlant 配方)');
}

// ---------------------------------------------------------------------------
console.log('\n生产③  2 台电解器(钉死)→ 复制人(自由) —— 连续解(不取整)');
reset();
const O2c = st().addMaterialNode('Oxygen', { x: 0, y: 0 });
st().addSourceProcess(O2c, 'b:Electrolyzer#0');
st().addDestProcess(O2c, 'd:standard');
st().setProcessCount(procNode('b:Electrolyzer#0').id, 2);
st().setMaterialSurplusPolicy(O2c, 'all'); // Explicitly require all oxygen to be consumed.
st().solve();
console.log(`   复制人(连续)=${matCount('d:standard')}  Water=${bal('Water')?.net}`);
check('复制人 ≈ 17.76(连续,非取整)', approx(matCount('d:standard'), 17.76, 0.05));
check('Water 缺口 ≈ -2000', approx(bal('Water')?.net, -2000));

console.log(`\n${failures === 0 ? '🎉 生产路径回归通过' : `💥 ${failures} 个断言失败`}`);
if (failures > 0) process.exit(1);
