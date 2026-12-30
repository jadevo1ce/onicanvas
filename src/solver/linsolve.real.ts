// ============================================================================
// 真实数据回归 —— 用真正的 ONI 数据(电解器/复制人)喂线性求解器,
// 对照老求解器(oni-engine 记忆里的 5 场景已精确验证)的「确定量」是否一致。
// 运行:  npx tsx src/solver/linsolve.real.ts
//
// 说明:老求解器的两个特性线性核心**故意不做**,放到上层:
//   - 动物/复制人整数取整(ceil/floor)→ 线性给连续解(老场景②的 O2+76 就是 floor 余量)
//   - 建筑 cap 上限封顶(min 不等式)→ 属 LP,后续再加
// 所以这里只比对「确定量」(连续解 + 质量守恒),并标注哪些差异来自取整。
// ============================================================================

import { solve, type Graph, type SolveResult } from '@engine-test/linsolve';
import { processToRecipe } from './bridge';

let failures = 0;
function check(label: string, cond: boolean, got?: unknown) {
  console.log(`   ${cond ? '✅' : '❌'} ${label}${cond ? '' : `  (得到 ${JSON.stringify(got)})`}`);
  if (!cond) failures++;
}
const approx = (a: number, b: number, t = 0.5) => Math.abs(a - b) < t;
const ext = (r: SolveResult, m: string) => r.externals.find((e) => e.material === m);
const scaleOf = (r: SolveResult, driver: string) => r.scales.find((s) => s.driver === driver);

function printResult(r: SolveResult) {
  console.log(`   状态: ${r.status}`);
  for (const s of r.scales) console.log(`     台数 [${s.driver}] = ${s.determined ? Math.round(s.value * 1000) / 1000 : '待定'}`);
  for (const e of r.externals) {
    const tag = e.value > 0 ? '输入' : e.value < 0 ? '输出' : '平衡';
    console.log(`     外部 ${e.material} = ${e.determined ? `${Math.round(e.value * 10) / 10}(${tag})` : '待定'}`);
  }
}

const dupe = processToRecipe('d:standard');          // O2 100 + Food → CO2 2 + DirtyWater(污水)
const electro = processToRecipe('b:Electrolyzer#0');  // Water 1000 → O2 888 + H2 112

// ---------------------------------------------------------------------------
// A) 老场景①:养 10 复制人(拉)→ 电解器 1.13 台 / 水−1126 / 氢+126 / CO2+20
console.log('\n真实A  10 复制人(钉死)→ 电解器自动求解（需求拉动）');
const gA: Graph = {
  drivers: [
    { id: '复制人', recipes: [dupe], fixedCount: 10 },
    { id: '电解器', recipes: [electro] }, // 自由,被 O2 需求逼定
  ],
  boundaries: [{ material: 'Water' }, { material: 'Hydrogen' }, { material: 'CarbonDioxide' }, { material: 'Food' }, { material: 'DirtyWater' }],
  // Oxygen 无边界 → 硬平衡(电解器产 = 复制人耗)
};
const rA = solve(gA);
printResult(rA);
check('状态 = 确定', rA.status === 'determined', rA.status);
check('电解器 ≈ 1.126 台', approx(scaleOf(rA, '电解器')!.value, 1000 / 888, 0.001), scaleOf(rA, '电解器')!.value);
check('水 ≈ 1126(输入)', approx(ext(rA, 'Water')!.value, 1126.1), ext(rA, 'Water')!.value);
check('氢 ≈ -126(输出)', approx(ext(rA, 'Hydrogen')!.value, -126.1), ext(rA, 'Hydrogen')!.value);
check('CO2 ≈ -20(输出)', approx(ext(rA, 'CarbonDioxide')!.value, -20), ext(rA, 'CarbonDioxide')!.value);

// ---------------------------------------------------------------------------
// B) 老场景②(连续版):2 台电解器满载(推)→ 复制人 17.76(老 floor 成 17)/ 水−2000 / 氢+224
console.log('\n真实B  2 台电解器(钉死,满载)→ 复制人自动求解（供给推动）');
const gB: Graph = {
  drivers: [
    { id: '电解器', recipes: [electro], fixedCount: 2 },
    { id: '复制人', recipes: [dupe] }, // 自由,被 O2 供给逼定(连续解,不取整)
  ],
  boundaries: [{ material: 'Water' }, { material: 'Hydrogen' }, { material: 'CarbonDioxide' }, { material: 'Food' }, { material: 'DirtyWater' }],
};
const rB = solve(gB);
printResult(rB);
check('状态 = 确定', rB.status === 'determined', rB.status);
check('复制人 ≈ 17.76(连续;老求解器 floor→17)', approx(scaleOf(rB, '复制人')!.value, 1776 / 100, 0.01), scaleOf(rB, '复制人')!.value);
check('水 ≈ 2000(输入,与老一致)', approx(ext(rB, 'Water')!.value, 2000), ext(rB, 'Water')!.value);
check('氢 ≈ -224(输出,与老一致)', approx(ext(rB, 'Hydrogen')!.value, -224), ext(rB, 'Hydrogen')!.value);
check('O2 连续解净平衡(老的 +76 是 floor 余量)', !ext(rB, 'Oxygen') || approx(ext(rB, 'Oxygen')!.value, 0), 'Oxygen 无边界=硬平衡');

console.log(`\n${failures === 0 ? '🎉 真实数据回归全部通过' : `💥 ${failures} 个断言失败`}`);
if (failures > 0) process.exit(1);
