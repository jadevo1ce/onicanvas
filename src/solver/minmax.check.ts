// 新版 min/max 求解(solveMinMax)自检:npx tsx src/solver/minmax.check.ts
// 固定值=单向界(输入≤max、输出≥min)+ 目标=最小化动植物台数。验证理想台数、外部流、边、determined、冲突。
import { solveMinMax, solveIntMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

let fails = 0;
const approx = (a: number, b: number, eps = 1e-4) => Math.abs(a - b) <= eps;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const fish = (id: string, meatPer = 1, discrete = true) => ({ id, discrete, recipes: [{ id: id + ':r', rates: { Algae: -7.5, Meat: meatPer } }] });
const scaleOf = (r: SolveResult, id: string) => r.scales.filter((s) => s.driver === id).reduce((a, s) => a + s.value, 0);
const extOf = (r: SolveResult, m: string) => r.externals.find((e) => e.material === m)?.value ?? 0;
const edge = (r: SolveResult, drv: string, m: string) => r.edges.find((e) => e.driver === drv && e.material === m);

// ① 输出 min 驱动离散台数:肉「至少 10」→ 最少 10 条鱼;藻最多 500
{
  const g: Graph = { drivers: [fish('F')], boundaries: [{ material: 'Algae', fixedValue: 500 }, { material: 'Meat', fixedValue: -10 }] };
  const r = solveMinMax(g);
  check('① 状态 determined(唯一)', r.status === 'determined', r.status);
  check('① 鱼=10(达标最少)', approx(scaleOf(r, 'F'), 10), `=${scaleOf(r, 'F')}`);
  check('① 藻喂入=75 ≤500', approx(extOf(r, 'Algae'), 75), `=${extOf(r, 'Algae')}`);
  check('① 肉取出=10(=min,被绑定)', approx(extOf(r, 'Meat'), -10), `=${extOf(r, 'Meat')}`);
  const eM = edge(r, 'F', 'Meat'), eA = edge(r, 'F', 'Algae');
  check('① 边 鱼→肉 = 10(out, determined)', !!eM && eM.dir === 'out' && approx(eM.value, 10) && eM.determined, `=${eM?.value}`);
  check('① 边 藻→鱼 = 75(in, determined)', !!eA && eA.dir === 'in' && approx(eA.value, 75) && eA.determined, `=${eA?.value}`);
}

// ② 输入 max 卡死 → 凑不出输出 min → 冲突,IIS 指向 Algae+Meat
{
  const g: Graph = { drivers: [fish('F')], boundaries: [{ material: 'Algae', fixedValue: 30 }, { material: 'Meat', fixedValue: -10 }] };
  const r = solveMinMax(g);
  check('② 藻只30但肉要10 → 冲突', r.status === 'conflict');
  check('② IIS 含 Algae 与 Meat', !!r.conflict && r.conflict.materialIds.includes('Algae') && r.conflict.materialIds.includes('Meat'), JSON.stringify(r.conflict));
}

// ③ 输入 max 是上限不是驱动:无输出需求 → 鱼=0
{
  const g: Graph = { drivers: [fish('F')], boundaries: [{ material: 'Algae', fixedValue: 500 }] };
  const r = solveMinMax(g);
  check('③ 无输出需求 → 鱼=0', approx(scaleOf(r, 'F'), 0), `=${scaleOf(r, 'F')}`);
}

// ④ 最小化台数:选高产 B=5,不用 A
{
  const g: Graph = { drivers: [fish('A', 1), fish('B', 2)], boundaries: [{ material: 'Algae', fixedValue: 9999 }, { material: 'Meat', fixedValue: -10 }] };
  const r = solveMinMax(g);
  check('④ B=5 / A=0', approx(scaleOf(r, 'B'), 5) && approx(scaleOf(r, 'A'), 0), `A=${scaleOf(r, 'A')} B=${scaleOf(r, 'B')}`);
}

// ⑤ 钉死台数=等式:F 钉 8 → 产 8 肉(>min)
{
  const g: Graph = { drivers: [{ ...fish('F'), fixedCount: 8 }], boundaries: [{ material: 'Algae', fixedValue: 500 }, { material: 'Meat', fixedValue: -1 }] };
  const r = solveMinMax(g);
  check('⑤ 钉死 8 条 / 产 8 肉', approx(scaleOf(r, 'F'), 8) && approx(extOf(r, 'Meat'), -8), `F=${scaleOf(r, 'F')} meat=${extOf(r, 'Meat')}`);
}

// ⑥ 等效双产 → 拆分欠定:A、B 同效产肉,肉≥10 → A+B=10 但各自自由 → 台数 undetermined,区间 [0,10]
{
  const g: Graph = { drivers: [fish('A', 1), fish('B', 1)], boundaries: [{ material: 'Algae', fixedValue: 9999 }, { material: 'Meat', fixedValue: -10 }] };
  const r = solveMinMax(g);
  check('⑥ 等效双产 → 欠定', r.status === 'underdetermined', r.status);
  check('⑥ A 台数欠定', !r.scales.find((s) => s.driver === 'A')!.determined);
  check('⑥ 总产肉边… 各 ≤10', (edge(r, 'A', 'Meat')?.range?.max ?? -1) <= 10 + 1e-3);
}

// ───────────────────────── 整数版(solveIntMinMax)─────────────────────────
// ⑦ 输出需求要 4.2 条鱼 → 取整 5 条;产 5 肉(>min 4.2,余量出),吃 37.5 藻 ≤500
{
  const g: Graph = { drivers: [fish('F')], boundaries: [{ material: 'Algae', fixedValue: 500 }, { material: 'Meat', fixedValue: -4.2 }] };
  const ideal = scaleOf(solveMinMax(g), 'F');
  const r = solveIntMinMax(g);
  check('⑦ 理想≈4.2', approx(ideal, 4.2), `=${ideal}`);
  check('⑦ 取整→鱼=5(整数)', approx(scaleOf(r, 'F'), 5), `=${scaleOf(r, 'F')}`);
  check('⑦ 产 5 肉(>min 4.2,余量从输出口走)', approx(extOf(r, 'Meat'), -5), `=${extOf(r, 'Meat')}`);
  check('⑦ 吃 37.5 藻 ≤500', approx(extOf(r, 'Algae'), 37.5), `=${extOf(r, 'Algae')}`);
}

// ⑧ 天花板凑不出:藻≤35,输出要 4.2 条鱼(理想 4.2 需 31.5 藻 ≤35 ✓)→ 取整 5 条需 37.5>35 → 冲突
{
  const g: Graph = { drivers: [fish('F')], boundaries: [{ material: 'Algae', fixedValue: 35 }, { material: 'Meat', fixedValue: -4.2 }] };
  check('⑧ 连续(理想)可行', solveMinMax(g).status !== 'conflict');
  const r = solveIntMinMax(g);
  check('⑧ 取整后天花板凑不出 → 冲突', r.status === 'conflict', r.status);
  check('⑧ IIS 指向鱼F + 藻', !!r.conflict && r.conflict.driverIds.includes('F') && r.conflict.materialIds.includes('Algae'), JSON.stringify(r.conflict));
}

// ⑨ 理想本就是整数 → 不变(鱼=5,determined)
{
  const g: Graph = { drivers: [fish('F')], boundaries: [{ material: 'Algae', fixedValue: 500 }, { material: 'Meat', fixedValue: -5 }] };
  const r = solveIntMinMax(g);
  check('⑨ 整数理想保持 5 / determined', approx(scaleOf(r, 'F'), 5) && r.status === 'determined', `=${scaleOf(r, 'F')} ${r.status}`);
}

// ⑩ 用户钉死台数(8 条)不被取整动 + 建筑(非 discrete)保持分数
{
  const g: Graph = { drivers: [{ ...fish('F'), fixedCount: 8 }], boundaries: [{ material: 'Algae', fixedValue: 500 }, { material: 'Meat', fixedValue: -1 }] };
  const r = solveIntMinMax(g);
  check('⑩ 用户钉死 8 条不被取整', approx(scaleOf(r, 'F'), 8), `=${scaleOf(r, 'F')}`);
}

// ⑪ 上限(cap)建筑:需求<容量→按需跑;需求>容量→冲突,IIS 含该建筑
{
  const elec = (cap: number): Graph['drivers'][number] => ({ id: 'E', capCount: cap, recipes: [{ id: 'E:r', rates: { Water: -1, O2: 0.888 } }] });
  let r = solveMinMax({ drivers: [elec(1)], boundaries: [{ material: 'Water', fixedValue: 9999 }, { material: 'O2', fixedValue: -0.5 }] });
  check('⑪ 上限>需求 → 按需跑(O2取出0.5)', r.status !== 'conflict' && approx(extOf(r, 'O2'), -0.5), `${r.status} ${extOf(r, 'O2')}`);
  r = solveMinMax({ drivers: [elec(1)], boundaries: [{ material: 'Water', fixedValue: 9999 }, { material: 'O2', fixedValue: -1.0 }] });
  check('⑪ 上限<需求 → 冲突,IIS 含建筑E', r.status === 'conflict' && !!r.conflict && r.conflict.driverIds.includes('E'), JSON.stringify(r.conflict));
}

// ⑫ 两离散驱动耦合(植物产生长度 G、动物耗 G):植物理想分数→取整→余量从 G 的自动开口流走,不冲突
{
  const plant: Graph['drivers'][number] = { id: 'P', discrete: true, recipes: [{ id: 'P:r', rates: { G: 0.42 } }] };
  const animal: Graph['drivers'][number] = { id: 'A', discrete: true, recipes: [{ id: 'A:r', rates: { G: -0.67, Egg: 0.5 } }] };
  const g: Graph = { drivers: [plant, animal], boundaries: [{ material: 'Egg', fixedValue: -0.5 }] };
  const r = solveIntMinMax(g);
  check('⑫ 耦合离散取整 → 不冲突', r.status !== 'conflict', r.status);
  check('⑫ 动物=1、植物=2(取整)', approx(scaleOf(r, 'A'), 1) && approx(scaleOf(r, 'P'), 2), `A=${scaleOf(r, 'A')} P=${scaleOf(r, 'P')}`);
  check('⑫ 生长度余量从开口流走(G 净取出≈0.17)', Math.abs((extOf(r, 'G')) - -0.17) < 0.05, `G=${extOf(r, 'G')}`);
}

// ⑬ 内部固定产物有显式消费者:先喂消费者,离散消费者向下取整,只把零头排出
{
  const source: Graph['drivers'][number] = { id: 'Source', fixedCount: 1, recipes: [{ id: 'Source:r', rates: { C: 250 } }] };
  const baseline: Graph['drivers'][number] = { id: 'Baseline', fixedCount: 1, recipes: [{ id: 'Baseline:r', rates: { C: -100, Waste: 1 } }] };
  const fern: Graph['drivers'][number] = { id: 'Fern', discrete: true, recipes: [{ id: 'Fern:r', rates: { C: -60, FernFood: 1 } }] };
  const r = solveIntMinMax({ drivers: [source, baseline, fern], boundaries: [] });
  check('⑬ 内部盈余 C → Fern=2', r.status !== 'conflict' && approx(scaleOf(r, 'Fern'), 2), `${r.status} Fern=${scaleOf(r, 'Fern')}`);
  check('⑬ C 只排剩余 30', approx(extOf(r, 'C'), -30), `C=${extOf(r, 'C')}`);
}

// ⑭ 吃内部盈余、但产物喂固定上游的离散转化器:向上取整,避免一边进口产物一边外排原料
{
  const kgCycle = (kg: number) => (kg / 600) * 1000;
  const vent: Graph['drivers'][number] = { id: 'Vent', fixedCount: 1, recipes: [{ id: 'Vent:r', rates: { Salt: -kgCycle(250), Chlorine: kgCycle(126) } }] };
  const saltPlant: Graph['drivers'][number] = { id: 'SaltPlant', discrete: true, recipes: [{ id: 'SaltPlant:r', rates: { Salt: kgCycle(10.83), Chlorine: -kgCycle(3.6), Sand: -kgCycle(7) } }] };
  const dinofern: Graph['drivers'][number] = { id: 'Dinofern', discrete: true, recipes: [{ id: 'Dinofern:r', rates: { Chlorine: -kgCycle(54), FernFood: kgCycle(4) } }] };
  const r = solveIntMinMax({ drivers: [vent, saltPlant, dinofern], boundaries: [{ material: 'Sand' }] });
  check('⑭ 盐藤向上取整到 24 株补足固定喷孔盐耗', r.status !== 'conflict' && approx(scaleOf(r, 'SaltPlant'), 24), `${r.status} SaltPlant=${scaleOf(r, 'SaltPlant')}`);
  check('⑭ 盐不再从外部输入,只外排余量≈9.92kg/周期', approx(extOf(r, 'Salt'), -kgCycle(9.92)), `Salt=${extOf(r, 'Salt')}`);
  check('⑭ 巨蕨仍是纯消纳,氯气不足 1 株时显示 0', approx(scaleOf(r, 'Dinofern'), 0), `Dinofern=${scaleOf(r, 'Dinofern')}`);
}

// ⑮ 固定潮汐泉闭环:分数理想解不能被整数软口提前截断;逐次取整只在直接余量处开放单向输出。
//     回归来源:test/oni-canvas-20260720-0127.json
{
  const vent: Graph['drivers'][number] = {
    id: 'Vent', fixedCount: 1,
    recipes: [{ id: 'Vent:r', rates: { Diamond: -76.9, Sulfur: 769.2 } }],
  };
  const palm: Graph['drivers'][number] = {
    id: 'Palm', discrete: true,
    recipes: [{ id: 'Palm:r', rates: { Sulfur: -33.3333359, PalmWood: 116.66666666666667 } }],
  };
  const kiln: Graph['drivers'][number] = {
    id: 'Kiln',
    recipes: [{ id: 'Kiln:r', rates: { PalmWood: -5000, RefinedCarbon: 2500 } }],
  };
  const urchinPlant: Graph['drivers'][number] = {
    id: 'UrchinPlant', discrete: true,
    recipes: [{ id: 'UrchinPlant:r', rates: { RefinedCarbon: -12.500001, Urchin: 41.66666666666667, RotPile: 1.6666666666666667 } }],
  };
  const crusher: Graph['drivers'][number] = {
    id: 'Crusher',
    recipes: [{ id: 'Crusher:r', rates: { Urchin: -2500, Diamond: 2500 } }],
  };
  const g: Graph = {
    drivers: [vent, palm, kiln, urchinPlant, crusher],
    boundaries: [{ material: 'Diamond', priority: 1 }, { material: 'RotPile' }],
  };
  const ideal = solveMinMax(g);
  const r = solveIntMinMax(g);
  check('⑮ 闭合分数解由硫供给反推棕榈≈23.076', approx(scaleOf(ideal, 'Palm'), 23.075998, 1e-3), `Palm=${scaleOf(ideal, 'Palm')}`);
  check('⑮ 棕榈向下取整为23、针胆仙人掌为107', approx(scaleOf(r, 'Palm'), 23) && approx(scaleOf(r, 'UrchinPlant'), 107), `Palm=${scaleOf(r, 'Palm')} UrchinPlant=${scaleOf(r, 'UrchinPlant')}`);
  check('⑮ 硫只排整数余量≈1.52kg/周期', approx(-extOf(r, 'Sulfur') * 0.6, 1.52, 1e-3), `Sulfur=${-extOf(r, 'Sulfur') * 0.6}kg/cycle`);
  check('⑮ 精炼碳不再自动进口、只排约2.5kg/周期余量', extOf(r, 'RefinedCarbon') < 0 && approx(-extOf(r, 'RefinedCarbon') * 0.6, 2.5, 1e-3), `RefinedCarbon=${extOf(r, 'RefinedCarbon') * 0.6}kg/cycle`);
}

console.log(fails === 0 ? '\nmin/max + 整数取整 + cap + 耦合 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
