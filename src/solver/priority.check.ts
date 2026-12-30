// ============================================================================
// 边优先级(字典序解析)自检 —— 抽象图。高优先边先吃满、残余落低优先;默认=5。
// 运行:  npx tsx src/solver/priority.check.ts
// ============================================================================
import { solve, type Graph } from '@engine-test/linsolve';

let failures = 0;
const check = (label: string, cond: boolean, got?: unknown) => { console.log(`   ${cond ? '✅' : '❌'} ${label}${cond ? '' : `  得到 ${JSON.stringify(got)}`}`); if (!cond) failures++; };
const approx = (a: number | undefined, b: number, t = 0.5) => a != null && Math.abs(a - b) < t;
const scaleOf = (r: ReturnType<typeof solve>, d: string) => r.scales.filter((s) => s.driver === d).reduce((a, s) => a + s.value, 0);
const recipeScale = (r: ReturnType<typeof solve>, rid: string) => r.scales.find((s) => s.recipe === rid)?.value ?? NaN;
const det = (r: ReturnType<typeof solve>, d: string) => r.scales.filter((s) => s.driver === d).every((s) => s.determined);

// ① 生产侧:P 需求 600,两个生产者 A(优先9)、B(默认5)→ A 全做(600)、B=0
console.log('\n优先①  P 需求 600,生产者 A(9) vs B(默认5) → A 优先满做');
const g1: Graph = {
  drivers: [
    { id: 'A', recipes: [{ id: 'a', rates: { M: -1, P: 1 } }], edgePriority: { P: 9 } },
    { id: 'B', recipes: [{ id: 'b', rates: { M: -1, P: 1 } }] }, // 默认 5
  ],
  boundaries: [{ material: 'M' }, { material: 'P', fixedValue: -600 }], // M 自由供给、P 输出600
};
const r1 = solve(g1);
console.log(`   A=${scaleOf(r1, 'A')}  B=${scaleOf(r1, 'B')}  status=${r1.status}`);
check('A = 600(优先吃满)', approx(scaleOf(r1, 'A'), 600) && det(r1, 'A'));
check('B = 0(残余)', approx(scaleOf(r1, 'B'), 0) && det(r1, 'B'));

// ② 消耗侧:M 供给 800,两个消耗者 A(优先9)、B(默认5)→ A 全吃(800)、B=0
console.log('\n优先②  M 供给 800,消耗者 A(9) vs B(默认5) → A 优先吃满');
const g2: Graph = {
  drivers: [
    { id: 'A', recipes: [{ id: 'a', rates: { M: -1, WA: 1 } }], edgePriority: { M: 9 } },
    { id: 'B', recipes: [{ id: 'b', rates: { M: -1, WB: 1 } }] },
  ],
  boundaries: [{ material: 'M', fixedValue: 800 }, { material: 'WA' }, { material: 'WB' }],
};
const r2 = solve(g2);
console.log(`   A=${scaleOf(r2, 'A')}  B=${scaleOf(r2, 'B')}  status=${r2.status}`);
check('A = 800(优先吃满)', approx(scaleOf(r2, 'A'), 800) && det(r2, 'A'));
check('B = 0(残余)', approx(scaleOf(r2, 'B'), 0) && det(r2, 'B'));

// ③ 低于默认:A 设 3(低于默认5)、B 默认5 → B 反而优先(5>3)
console.log('\n优先③  P 需求 600,A(3,低于默认) vs B(默认5) → B 优先(级别正确比较)');
const g3: Graph = {
  drivers: [
    { id: 'A', recipes: [{ id: 'a', rates: { M: -1, P: 1 } }], edgePriority: { P: 3 } },
    { id: 'B', recipes: [{ id: 'b', rates: { M: -1, P: 1 } }] },
  ],
  boundaries: [{ material: 'M' }, { material: 'P', fixedValue: -600 }],
};
const r3 = solve(g3);
console.log(`   A=${scaleOf(r3, 'A')}  B=${scaleOf(r3, 'B')}  status=${r3.status}`);
check('B = 600(默认5 高于 3)', approx(scaleOf(r3, 'B'), 600));
check('A = 0', approx(scaleOf(r3, 'A'), 0));

// ④ 不设优先级 → 维持欠定(不擅自解析)
console.log('\n优先④  都不设优先级 → 保持欠定(虚线,不猜)');
const g4: Graph = {
  drivers: [
    { id: 'A', recipes: [{ id: 'a', rates: { M: -1, P: 1 } }] },
    { id: 'B', recipes: [{ id: 'b', rates: { M: -1, P: 1 } }] },
  ],
  boundaries: [{ material: 'M' }, { material: 'P', fixedValue: -600 }],
};
const r4 = solve(g4);
console.log(`   status=${r4.status}  A 确定=${det(r4, 'A')}`);
check('状态欠定、A/B 不确定(诚实留虚线)', r4.status === 'underdetermined' && !det(r4, 'A'));

// ⑤ 配方级优先级(脱盐器式):一驱动两配方都产 P(从不同自由输入);A 设优先9 → 全用 A、B 让位(默认本欠定)。
console.log('\n优先⑤  一节点两配方都产 P,A(优先9) vs B(默认) → 全用 A、B 让位(配方溢出)');
const g5: Graph = {
  drivers: [{ id: 'D', recipes: [
    { id: 'A', rates: { M1: -1, P: 1 }, priority: 9 },
    { id: 'B', rates: { M2: -1, P: 1 } },
  ] }],
  boundaries: [{ material: 'M1' }, { material: 'M2' }, { material: 'P', fixedValue: -1000 }],
};
const r5 = solve(g5);
console.log(`   A=${recipeScale(r5, 'A')}  B=${recipeScale(r5, 'B')}  status=${r5.status}`);
check('配方 A = 1000(优先全做)', approx(recipeScale(r5, 'A'), 1000));
check('配方 B = 0(默认让位)', approx(recipeScale(r5, 'B'), 0));

console.log(`\n${failures === 0 ? '🎉 优先级自检通过' : `💥 ${failures} 个断言失败`}`);
if (failures > 0) process.exit(1);
