// ============================================================================
// 合并驱动节点回归 —— 真实数据(脱盐器 3 配方)。无头驱动 store:放两个脱盐器配方、
// 合并成一个节点、给 Water 固定需求,经线性核验证「配方排序」:
//   target 节点的 #0 在前,先吃满盐水配方;浓盐水配方作为后备。
// 运行:  npx tsx src/solver/merge.check.ts
// ============================================================================

import { useStore } from '../store';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { solve } from '@engine-test/linsolve';
import type { AppNode } from '../store';
import type { ProcessNodeData, MaterialNodeData } from '../types';

const st = () => useStore.getState();
const reset = () => useStore.setState({ nodes: [], edges: [], balance: [] });
const procWith = (rid: string) => st().nodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === rid);
const matNode = (mid: string) => st().nodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === mid)!;

let failures = 0;
const check = (label: string, cond: boolean, detail?: string) => { console.log(`   ${cond ? '✅' : '❌'} ${label}${cond ? '' : `  ${detail ?? ''}`}`); if (!cond) failures++; };
const approx = (a: number | undefined, b: number, t = 0.5) => a != null && Math.abs(a - b) < t;

console.log('\n合并  脱盐器 #0(盐水→水+盐) + #1(浓盐水→水+盐) → 一个节点,Water 固定需求 1000');
reset();
// 裸放脱盐器 → 激活 #0(建 SaltWater/Water/Salt) → 激活 #1(建 Brine;Water/Salt 复用)= 合并节点
const a = st().addProcessNode('b:Desalinator#0', { x: 0, y: 0 });
st().addRecipeToProcess(a, 'b:Desalinator#0');
st().addRecipeToProcess(a, 'b:Desalinator#1');

const merged = st().nodes.find((n) => n.id === a)!.data as ProcessNodeData;
console.log(`   合并节点激活配方: ${JSON.stringify(merged.recipeIds)}`);
console.log(`   节点数=${st().nodes.length}(应只剩 1 个过程节点)`);
check('合并节点含 2 配方', merged.recipeIds?.length === 2 && merged.recipeIds.includes('b:Desalinator#1'));
check('配方顺序保留添加顺序', JSON.stringify(merged.recipeOrder ?? merged.recipeIds) === JSON.stringify(['b:Desalinator#0', 'b:Desalinator#1']));
check('只有 1 个过程节点', st().nodes.filter((n) => n.data.kind === 'process').length === 1);

// 给 Water 固定需求 1000(输出)
st().setExternalPort(matNode('Water').id, { mode: 'pin', value: 1000 });

// 跑线性核,看逐边确定性
const { graph } = storeToLinear(st().nodes as AppNode[], st().edges, { autoSlackOpenEnds: true });
const r = solve(graph);
const edgeTo = (matId: string) => r.edges.find((e) => e.driver === a && e.material === matNode(matId).id);
console.log(`   线性状态: ${r.status}`);
for (const m of ['Water', 'SaltWater', 'Brine', 'Salt']) {
  const e = edgeTo(m);
  console.log(`     脱盐器 ${e?.dir === 'out' ? '→' : '←'} ${m}: ${e?.determined ? Math.round(e.value) : '虚线(待定)'}`);
}
check('状态 = 确定(配方顺序已严格生效)', r.status === 'determined');
check('Water 输出边确定 ≈ 1000(实线)', !!edgeTo('Water')?.determined && approx(edgeTo('Water')?.value, 1000, 1));
check('SaltWater 进料边确定 ≈ 1075(第一配方)', !!edgeTo('SaltWater')?.determined && approx(edgeTo('SaltWater')?.value, 1075.3, 2));
check('Brine 进料边确定 = 0(后备配方未用)', !!edgeTo('Brine')?.determined && approx(edgeTo('Brine')?.value, 0, 1));
check('Salt 输出边确定 ≈ 75', !!edgeTo('Salt')?.determined && approx(edgeTo('Salt')?.value, 75.3, 2));

console.log(`\n${failures === 0 ? '🎉 合并节点回归通过' : `💥 ${failures} 个断言失败`}`);
if (failures > 0) process.exit(1);
