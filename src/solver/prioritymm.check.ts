// 新版边优先级(相对组惩罚,进主目标)自检:npx tsx src/solver/prioritymm.check.ts
// 模型:同物质的「源」(内部产者 + 进口口)按优先级竞争 → 高优先先满足需求、低优先被罚。
//  · tie-break:等效双产者,给一个高优先 → 它全包,另一个 0。
//  · 撬台数:高效产者(每台产很多)+ 可进口口,把进口调低 → 求解器宁可多建产者也不进口(自给)。
import { solveMinMax, solveIntMinMax, type Graph } from '@engine-test/linsolve';

let fails = 0;
const approx = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) <= eps;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const scaleOf = (r: { scales: { driver: string; value: number }[] }, id: string) => r.scales.filter((s) => s.driver === id).reduce((a, s) => a + s.value, 0);
const extOf = (r: { externals: { material: string; value: number }[] }, m: string) => r.externals.find((e) => e.material === m)?.value ?? 0;

// ① tie-break:A、B 同效产 M(各从充裕 Algae),M 输出≥10。给 A 的 M 边优先级 9 → A 全包、B=0。
{
  const A = { id: 'A', recipes: [{ id: 'A:r', rates: { Algae: -1, M: 1 } }], edgePriority: { M: 9 } };
  const B = { id: 'B', recipes: [{ id: 'B:r', rates: { Algae: -1, M: 1 } }] };
  const g: Graph = { drivers: [A, B], boundaries: [{ material: 'Algae', fixedValue: 9999 }, { material: 'M', fixedValue: -10 }] };
  const r = solveMinMax(g);
  check('① A(优先9)全包 =10', approx(scaleOf(r, 'A'), 10), `A=${scaleOf(r, 'A')}`);
  check('① B(默认5)= 0', approx(scaleOf(r, 'B'), 0), `B=${scaleOf(r, 'B')}`);
}

// ②(反向)给 B 的 M 边优先级 9 → 这次 B 全包。
{
  const A = { id: 'A', recipes: [{ id: 'A:r', rates: { Algae: -1, M: 1 } }] };
  const B = { id: 'B', recipes: [{ id: 'B:r', rates: { Algae: -1, M: 1 } }], edgePriority: { M: 9 } };
  const g: Graph = { drivers: [A, B], boundaries: [{ material: 'Algae', fixedValue: 9999 }, { material: 'M', fixedValue: -10 }] };
  const r = solveMinMax(g);
  check('② B(优先9)全包 =10', approx(scaleOf(r, 'B'), 10), `B=${scaleOf(r, 'B')}`);
}

// ③ 无优先级 → 不跑优先级(零回归):等效双产 → 欠定(各自由)。
{
  const A = { id: 'A', recipes: [{ id: 'A:r', rates: { Algae: -1, M: 1 } }] };
  const B = { id: 'B', recipes: [{ id: 'B:r', rates: { Algae: -1, M: 1 } }] };
  const g: Graph = { drivers: [A, B], boundaries: [{ material: 'Algae', fixedValue: 9999 }, { material: 'M', fixedValue: -10 }] };
  const r = solveMinMax(g);
  check('③ 无优先级 → 欠定(不强行定)', r.status === 'underdetermined', r.status);
}

// ④ 撬台数:高效离散产者 D(每台产 50 水,耗 1 饲料),需求 100 水(消费者 C 产 P≥100);水口可进口。
//    默认:最小化台数 → D=0、进口 100 水(便宜)。把水进口口优先级调低(1) → 进口被罚 → 宁可多建 D 自给。
{
  const D = { id: 'D', discrete: true, recipes: [{ id: 'D:r', rates: { Feed: -1, W: 50 } }] };
  const C = { id: 'C', recipes: [{ id: 'C:r', rates: { W: -1, P: 1 } }] };
  const base: Graph = { drivers: [D, C], boundaries: [{ material: 'Feed', fixedValue: 9999 }, { material: 'P', fixedValue: -100 }, { material: 'W' }] };
  const before = solveIntMinMax(base);
  check('④ 默认 → D=0、进口水 100', approx(scaleOf(before, 'D'), 0) && approx(extOf(before, 'W'), 100), `D=${scaleOf(before, 'D')} Wimp=${extOf(before, 'W')}`);
  const after = solveIntMinMax({ ...base, boundaries: base.boundaries.map((b) => (b.material === 'W' ? { ...b, priority: 1 } : b)) });
  check('④ 水口调低优先 → 多建 D 自给(D≈2)', scaleOf(after, 'D') >= 2 - 1e-6, `D=${scaleOf(after, 'D')}`);
  check('④ 水口调低优先 → 不再进口水(ext≤0)', extOf(after, 'W') <= 1e-3, `Wext=${extOf(after, 'W')}`);
}

// ⑤ 汇组 tie-break:固定产 10 M,两个耗者 C1/C2 竞争(各产 P1/P2 外排)。给 C1 的 M 边优先级 9 → C1 先吃满。
{
  const Pr = { id: 'Pr', recipes: [{ id: 'Pr:r', rates: { M: 1 } }], fixedCount: 10 };
  const C1 = { id: 'C1', recipes: [{ id: 'C1:r', rates: { M: -1, P1: 1 } }], edgePriority: { M: 9 } };
  const C2 = { id: 'C2', recipes: [{ id: 'C2:r', rates: { M: -1, P2: 1 } }] };
  const g: Graph = { drivers: [Pr, C1, C2], boundaries: [{ material: 'P1' }, { material: 'P2' }] };
  const r = solveMinMax(g);
  check('⑤ C1(耗者优先9)先吃满 =10', approx(scaleOf(r, 'C1'), 10), `C1=${scaleOf(r, 'C1')}`);
  check('⑤ C2(默认)= 0', approx(scaleOf(r, 'C2'), 0), `C2=${scaleOf(r, 'C2')}`);
}

// ⑥ 严格词典序(优先级凌驾台数):高优先源 A 效率低(1肉/台),低优先源 B 高效(10肉/台),需求10。
//   软惩罚会选 B(1台,省台数)→ 忽略优先级;严格词典序必须用满 A(优先9)= 10台,哪怕多建动物。
{
  const A = { id: 'A', discrete: true, recipes: [{ id: 'A:r', rates: { Food: -1, M: 1 } }], edgePriority: { M: 9 } };
  const B = { id: 'B', discrete: true, recipes: [{ id: 'B:r', rates: { Food: -1, M: 10 } }] };
  const g: Graph = { drivers: [A, B], boundaries: [{ material: 'Food', fixedValue: 9999 }, { material: 'M', fixedValue: -10 }] };
  const r = solveMinMax(g);
  check('⑥ 严格词典序:高优先低效源 A 用满 =10(优先级>台数)', approx(scaleOf(r, 'A'), 10), `A=${scaleOf(r, 'A')}`);
  check('⑥ 高效低优先源 B = 0(被优先级压住,哪怕更省台数)', approx(scaleOf(r, 'B'), 0), `B=${scaleOf(r, 'B')}`);
}

console.log(fails === 0 ? '\n新版边优先级 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
