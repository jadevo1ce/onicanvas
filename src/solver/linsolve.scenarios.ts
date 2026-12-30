// ============================================================================
// 线性求解器原型 —— 三场景验证(见记忆 oni-solver-redesign 的推进顺序②)
//   ① 合并脱盐器:部分实部分虚(欠定但部分可解)
//   ② 多产水建筑共享需求:拆分欠定 → 钉一个 → 全确定
//   ③ 故意过约束:冲突(无解)
// 运行:  npx tsx src/solver/linsolve.scenarios.ts
//   或:  node --experimental-strip-types src/solver/linsolve.scenarios.ts
// ============================================================================

import { solve, type Graph, type SolveResult, type EdgeResult } from '@engine-test/linsolve';

let failures = 0;
function check(label: string, cond: boolean) {
  console.log(`   ${cond ? '✅' : '❌'} ${label}`);
  if (!cond) failures++;
}
const approx = (a: number, b: number, t = 1e-4) => Math.abs(a - b) < t;
const findEdge = (r: SolveResult, driver: string, material: string): EdgeResult | undefined =>
  r.edges.find((e) => e.driver === driver && e.material === material);

function printResult(r: SolveResult) {
  console.log(`   状态: ${r.status}`);
  for (const e of r.edges) {
    const mark = e.determined ? `${Math.round(e.value * 10) / 10}` : '虚线(待定)';
    console.log(`     [${e.driver}] ${e.dir === 'out' ? '→' : '←'} ${e.material}: ${mark}`);
  }
}

// 配方(每单位规模的带符号速率;+产 −耗)。脱盐器盐水93.3%水、浓盐水70%水其余成盐。
const R_brine = { id: '盐水→水', rates: { 盐水: -1, 水: 0.933, 盐: 0.067 } };
const R_pbrine = { id: '浓盐水→水', rates: { 浓盐水: -1, 水: 0.7, 盐: 0.3 } };
const R_electro = { id: '电解器', rates: { 水: -1, 氧: 0.888, 氢: 0.112 } };

// ---------------------------------------------------------------------------
console.log('\n场景①  合并脱盐器(盐水+浓盐水两配方共一个节点) + 下游钉死电解器');
const g1: Graph = {
  drivers: [
    { id: '脱盐器', recipes: [R_brine, R_pbrine] },           // 合并、拆分自由
    { id: '电解器', recipes: [R_electro], fixedCount: 1000 },  // 钉死 → 耗 1000 水
  ],
  boundaries: [
    { material: '盐水' }, { material: '浓盐水' }, { material: '盐' },
    { material: '氧' }, { material: '氢' },
    // 水 无边界 → 硬平衡(脱盐器产 = 电解器耗)
  ],
};
const r1 = solve(g1);
printResult(r1);
check('状态 = 欠定', r1.status === 'underdetermined');
check('脱盐器→水 确定 = 1000(被下游逼定,实线)', !!findEdge(r1, '脱盐器', '水')?.determined && approx(findEdge(r1, '脱盐器', '水')!.value, 1000));
check('脱盐器←盐水 自由(虚线)', findEdge(r1, '脱盐器', '盐水')?.determined === false);
check('脱盐器←浓盐水 自由(虚线)', findEdge(r1, '脱盐器', '浓盐水')?.determined === false);
check('脱盐器→盐 自由(随拆分变,虚线)', findEdge(r1, '脱盐器', '盐')?.determined === false);
check('电解器→氧 确定 = 888(下游全实线)', !!findEdge(r1, '电解器', '氧')?.determined && approx(findEdge(r1, '电解器', '氧')!.value, 888));

// ---------------------------------------------------------------------------
console.log('\n场景②  两个独立产水建筑共享 1000 需求');
const Ra = { id: '脱盐器A', rates: { 盐水: -1, 水: 1 } };
const Rb = { id: '净水器B', rates: { 污水: -1, 水: 1 } };
const g2: Graph = {
  drivers: [{ id: 'A', recipes: [Ra] }, { id: 'B', recipes: [Rb] }],
  boundaries: [{ material: '盐水' }, { material: '污水' }, { material: '水', fixedValue: -1000 }],
};
const r2 = solve(g2);
printResult(r2);
check('状态 = 欠定(两生产者拆分自由)', r2.status === 'underdetermined');
check('A→水 自由(虚线)', findEdge(r2, 'A', '水')?.determined === false);
check('B→水 自由(虚线)', findEdge(r2, 'B', '水')?.determined === false);
check('水总输出 = 1000(边界确定)', !!r2.externals.find((e) => e.material === '水')?.determined && approx(-r2.externals.find((e) => e.material === '水')!.value, 1000));

console.log('\n场景②b 钉死 A=600 → 拆分确定');
const g2b: Graph = { ...g2, drivers: [{ id: 'A', recipes: [Ra], fixedCount: 600 }, { id: 'B', recipes: [Rb] }] };
const r2b = solve(g2b);
printResult(r2b);
check('状态 = 确定', r2b.status === 'determined');
check('A→水 = 600(实线)', !!findEdge(r2b, 'A', '水')?.determined && approx(findEdge(r2b, 'A', '水')!.value, 600));
check('B→水 = 400(实线)', !!findEdge(r2b, 'B', '水')?.determined && approx(findEdge(r2b, 'B', '水')!.value, 400));

// ---------------------------------------------------------------------------
console.log('\n场景③  过约束:同时钉 盐水输入=1000 与 水输出=1000(配方不相容)');
const g3: Graph = {
  drivers: [{ id: 'D', recipes: [{ id: '盐水→水', rates: { 盐水: -1, 水: 0.933 } }] }],
  boundaries: [{ material: '盐水', fixedValue: 1000 }, { material: '水', fixedValue: -1000 }],
};
const r3 = solve(g3);
printResult(r3);
console.log(`   冲突核心(IIS): 物质=${JSON.stringify(r3.conflict?.materialIds)} 驱动=${JSON.stringify(r3.conflict?.driverIds)}`);
check('状态 = 冲突(无解)', r3.status === 'conflict');
check('IIS 准确定位到 盐水+水 两个固定值', !!r3.conflict && r3.conflict.materialIds.includes('盐水') && r3.conflict.materialIds.includes('水') && r3.conflict.driverIds.length === 0);

// ---------------------------------------------------------------------------
console.log(`\n${failures === 0 ? '🎉 全部通过' : `💥 ${failures} 个断言失败`}`);
if (failures > 0) process.exit(1);
