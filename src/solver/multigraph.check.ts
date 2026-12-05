// ============================================================================
// 多系统模型回归 —— 同一画布上多个独立计算图(连通分量)。验证:
//   ① 放两个同建筑模块 → 各自独立物质池(不复用,同名也是两个节点)。
//   ② 在某模块的物质上加来源/去处 → 只在本模块内复用,不串到别的模块的同名物质。
//   ③ 每个物质节点独立 balance(按 nodeId),两个独立水池各算各的净流量。
// 运行:  npx tsx src/solver/multigraph.check.ts
// ============================================================================

import { useStore } from '../store';
import type { MaterialNodeData } from '../types';

const st = () => useStore.getState();
const reset = () => useStore.setState({ nodes: [], edges: [], balance: [] });
const matNodes = (materialId: string) =>
  st().nodes.filter((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === materialId);
// 与某过程节点相连的、指定物质的物质节点 id
const matNeighbor = (procId: string, materialId: string) => {
  for (const e of st().edges) {
    const other = e.source === procId ? e.target : e.target === procId ? e.source : null;
    if (!other) continue;
    const n = st().nodes.find((x) => x.id === other);
    if (n?.data.kind === 'material' && (n.data as MaterialNodeData).materialId === materialId) return other;
  }
  return undefined;
};
const hasEdge = (s: string, t: string) => st().edges.some((e) => e.source === s && e.target === t);

let failures = 0;
const check = (label: string, cond: boolean, detail = '') => {
  console.log(`   ${cond ? '✅' : '❌'} ${label}${cond ? '' : `  ${detail}`}`);
  if (!cond) failures++;
};

// ---------------------------------------------------------------------------
console.log('\n多图①  两台电解器(两个独立模块)→ 各自独立的 Water 池');
reset();
const a = st().addProcessNode('b:Electrolyzer#0', { x: 0, y: 0 });
st().addRecipeToProcess(a, 'b:Electrolyzer#0'); // 激活配方 → 建出 A 的 Water/O2/H2
check('模块 A 建出 1 个 Water', matNodes('Water').length === 1, `got ${matNodes('Water').length}`);

const b = st().addProcessNode('b:Electrolyzer#0', { x: 1200, y: 0 });
st().addRecipeToProcess(b, 'b:Electrolyzer#0'); // 空白处另一台 → 应建**独立**的 Water
check('两个模块 = 2 个独立 Water 节点(不复用)', matNodes('Water').length === 2, `got ${matNodes('Water').length}`);

const aWater = matNeighbor(a, 'Water');
const bWater = matNeighbor(b, 'Water');
check('A/B 各连到自己的 Water', !!aWater && !!bWater && aWater !== bWater, `${aWater} vs ${bWater}`);

// ---------------------------------------------------------------------------
console.log('\n多图②  在 A 的 Water 上加来源(脱盐器)→ 只在 A 内复用,不串到 B');
st().addSourceProcess(aWater!, 'b:Desalinator#0'); // 脱盐器产 Water,应接到 A 的 Water
check('没有新建第 3 个 Water(复用了 A 的)', matNodes('Water').length === 2, `got ${matNodes('Water').length}`);
const desal = st().nodes.find((n) => n.data.kind === 'process' && (n.data as { processId: string }).processId === 'b:Desalinator#0')!;
check('脱盐器 → A 的 Water 有产出边', hasEdge(desal.id, aWater!));
check('脱盐器 没有连到 B 的 Water(系统隔离)', !hasEdge(desal.id, bWater!));

// ---------------------------------------------------------------------------
console.log('\n多图③  两个独立水池各算各的 balance(按 nodeId,互不串台)');
st().setProcessCount(a, 3); // A:电解器 3 台,有脱盐器供给 → A.Water 应平衡(net≈0)
st().setProcessCount(b, 5); // B:电解器 5 台,无供给 → B.Water 纯开口缺口
st().solve();
const aEntry = st().balance.find((e) => e.nodeId === aWater);
const bEntry = st().balance.find((e) => e.nodeId === bWater);
console.log(`   A.Water net=${aEntry?.net} flow=${aEntry?.flow}  B.Water net=${bEntry?.net}`);
check('两个 Water 各有独立 balance 条目', st().balance.filter((e) => e.materialId === 'Water').length === 2,
  `got ${st().balance.filter((e) => e.materialId === 'Water').length}`);
check('A.Water 由脱盐器供给 → 平衡(net≈0, flow≈3000)', aEntry != null && Math.abs(aEntry.net) < 1 && Math.abs(aEntry.flow - 3000) < 1, `${aEntry?.net}/${aEntry?.flow}`);
check('B.Water 纯开口缺口 ≈ -5000(不受 A 影响)', bEntry != null && Math.abs(bEntry.net + 5000) < 1, `${bEntry?.net}`);

// ---------------------------------------------------------------------------
console.log('\n多图④  合并物质 → 两个系统连通,但**只并拖动的那一对**(不再自动收拢其余同名)');
reset();
// 两个独立电解器模块,各有 Water + Oxygen + Hydrogen
const p = st().addProcessNode('b:Electrolyzer#0', { x: 0, y: 0 });
st().addRecipeToProcess(p, 'b:Electrolyzer#0');
const q = st().addProcessNode('b:Electrolyzer#0', { x: 1200, y: 0 });
st().addRecipeToProcess(q, 'b:Electrolyzer#0');
check('合并前 = 2 Water / 2 Oxygen / 2 Hydrogen',
  matNodes('Water').length === 2 && matNodes('Oxygen').length === 2 && matNodes('Hydrogen').length === 2);
const pWater = matNeighbor(p, 'Water')!;
const qWater = matNeighbor(q, 'Water')!;
// 拖 q 的 Water 并入 p 的 Water → 两分量融合;**Oxygen/Hydrogen 不被连带收拢**(用户已去掉自动合并,要手动逐对并)
st().mergeMaterialNodes(pWater, qWater);
check('Water 合并成 1 个', matNodes('Water').length === 1, `got ${matNodes('Water').length}`);
check('Oxygen 不被连带收拢(仍 2 个)', matNodes('Oxygen').length === 2, `got ${matNodes('Oxygen').length}`);
check('Hydrogen 不被连带收拢(仍 2 个)', matNodes('Hydrogen').length === 2, `got ${matNodes('Hydrogen').length}`);
check('两台电解器现在同属一个连通分量(经共享的 Water)',
  (() => { const comp = new Set<string>(); const adj = new Map<string,string[]>();
    for (const e of st().edges) { (adj.get(e.source)??adj.set(e.source,[]).get(e.source)!).push(e.target); (adj.get(e.target)??adj.set(e.target,[]).get(e.target)!).push(e.source); }
    const stk=[p]; comp.add(p); while(stk.length){const c=stk.pop()!; for(const nb of adj.get(c)??[]) if(!comp.has(nb)){comp.add(nb);stk.push(nb);}}
    return comp.has(q); })());
check('合并后两台电解器都连到同一个 Water', (() => {
  const w = matNodes('Water')[0].id;
  const procs = new Set<string>();
  for (const e of st().edges) {
    const other = e.source === w ? e.target : e.target === w ? e.source : null;
    if (other && st().nodes.find((n) => n.id === other)?.data.kind === 'process') procs.add(other);
  }
  return procs.size === 2;
})(), `${matNodes('Water').length} water`);

// ---------------------------------------------------------------------------
console.log(failures === 0 ? '\n🎉 多系统模型回归通过' : `\n❌ ${failures} 项失败`);
process.exit(failures === 0 ? 0 : 1);
