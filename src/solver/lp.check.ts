// LP 单纯形自检 —— 已知答案。运行: npx tsx src/solver/lp.check.ts
import { lpMin, lpRangeFree } from '@engine-test/lp';

let failures = 0;
const check = (label: string, cond: boolean, got?: unknown) => { console.log(`   ${cond ? '✅' : '❌'} ${label}${cond ? '' : `  得到 ${JSON.stringify(got)}`}`); if (!cond) failures++; };
const approx = (a: number, b: number, t = 1e-6) => Math.abs(a - b) < t;

console.log('\nlpMin');
// min x+y s.t. x+y=1 → 1
let r = lpMin([[1, 1]], [1], [1, 1]);
check('min x+y s.t x+y=1 = 1', r.status === 'optimal' && approx(r.value, 1), r);
// min 2x+y s.t. x+y=1, x,y≥0 → y=1 → 1
r = lpMin([[1, 1]], [1], [2, 1]);
check('min 2x+y s.t x+y=1 = 1', r.status === 'optimal' && approx(r.value, 1), r);
// min -x s.t. x-y=0, x,y≥0 → x=y→∞ → unbounded
r = lpMin([[1, -1]], [0], [-1, 0]);
check('min -x s.t x-y=0 → 无界', r.status === 'unbounded', r);
// infeasible: x=−1 不可能(x≥0)
r = lpMin([[1]], [-1], [1]); // 行取反后 x=1? b=-1→取反 -x=1→x=-1 不可行... 实为 x=−1 → 不可行
check('x = -1 (x≥0) → 不可行', r.status === 'infeasible', r);

// Phase 1 may deliberately accept a sub-micro residual in production mode.
// The residual variable must stay in the basis during Phase 2: forcing it out
// through -1e-8 turns 5e-7 into x=-50, and clamping x alone leaves y=51 so the
// coupled equation x+y=1 is wrong by 50.
const coupledResidualA = [[-1e-8, 0], [1, 1]];
const coupledResidualB = [5e-7, 1];
const scaledEquationsHold = (A: number[][], b: number[], x: number[]) => A.every((row, i) => {
  const actual = row.reduce((sum, coefficient, j) => sum + coefficient * x[j], 0);
  const scale = Math.max(1, Math.abs(b[i]), row.reduce((sum, coefficient, j) => (
    sum + Math.abs(coefficient * x[j])
  ), 0));
  return Math.abs(actual - b[i]) <= 1e-6 * scale;
});
const floatingEquationsHold = (A: number[][], b: number[], x: number[]) => A.every((row, i) => {
  const terms = row.map((coefficient, j) => coefficient * x[j]);
  const actual = terms.reduce((sum, term) => sum + term, 0);
  const magnitude = Math.abs(b[i]) + terms.reduce((sum, term) => sum + Math.abs(term), 0);
  const roundoff = 64 * Number.EPSILON * (A.length + row.length + 1) * magnitude;
  return Math.abs(actual - b[i]) <= 1e-6 + roundoff;
});
for (const reverseRows of [false, true]) {
  const A = reverseRows ? [...coupledResidualA].reverse() : coupledResidualA;
  const b = reverseRows ? [...coupledResidualB].reverse() : coupledResidualB;
  r = lpMin(A, b, [0, -1]);
  check(`容差内人工残差不经小系数换基放大（${reverseRows ? '逆序' : '正序'}）`,
    r.status === 'optimal'
      && r.x?.every((value) => value >= 0) === true
      && scaledEquationsHold(A, b, r.x)
      && approx(r.x[0], 0)
      && approx(r.x[1], 1)
      && approx(r.value, -1), r);
}
r = lpMin(coupledResidualA, coupledResidualB, [-1, 0]);
check('阶段2不能沿增大Phase 1残差的方向误报无界',
    r.status === 'optimal' && r.x?.every((value) => value >= 0) === true
    && scaledEquationsHold(coupledResidualA, coupledResidualB, r.x)
    && approx(r.x[0], 0) && approx(r.x[1], 1), r);

r = lpMin([[1, 0]], [1], [0, -5e-8]);
check('数值收尾发现无离基行的负成本方向时正确返回无界',
  r.status === 'unbounded' && r.value === -Infinity, r);

// Floating ratio ties can revisit a basis even though exact Bland pivoting
// cannot cycle. This deterministic high-dynamic-range sample previously kept
// a Worker inside run() forever; the visited-basis guard must terminate both
// numeric and certificate-enabled paths with a usable primal representative.
const cyclingA = [
  [58334.39501002431, 0, 0],
  [3.2422060752287505e-12, 550257996656.0006, 0.4613813399337232],
  [0, 0, -0.000039973276387900114],
];
const cyclingB = [85559.13046316309, 1799224482660.3298, -0.0003451081332105338];
const cyclingC = [-0.00000565595314372331, 787722.606677562, 62.34267493709922];
for (const certifyOptimalFace of [false, true]) {
  r = lpMin(cyclingA, cyclingB, cyclingC, { certifyOptimalFace });
  check(`浮点basis循环有界终止并返回尺度可行解（${certifyOptimalFace ? 'exact' : 'numeric'}）`,
    r.status === 'optimal' && r.x?.every((value) => value >= 0) === true
      && scaledEquationsHold(cyclingA, cyclingB, r.x), r);
}

// A sub-micro infeasible source row is intentionally materialized as a nearby
// production system. Its zero representative must be ordinary +0: -0 leaks
// into serialization, comparisons and UI formatting even though it is equal to 0.
r = lpMin([[-1e-8]], [5e-7], [-1]);
check('线上容差解不会发布负零', r.status === 'optimal'
  && r.x?.[0] === 0 && !Object.is(r.x[0], -0), r);

// The limiting ratios differ by 1e-13, which is real at this scale. A fixed
// absolute ratio tie used to select the wrong row and erase the small Y flow.
const smallRatioA = [[1e9, 1e-4], [1e9, 0]];
const smallRatioB = [6e-4, 5e-4];
for (const reverseRows of [false, true]) for (const certifyOptimalFace of [false, true]) {
  const A = reverseRows ? [...smallRatioA].reverse() : smallRatioA;
  const b = reverseRows ? [...smallRatioB].reverse() : smallRatioB;
  r = lpMin(A, b, [0, 0], { certifyOptimalFace });
  check(`微小真实 ratio 差不被浮点平局吞掉（${reverseRows ? '逆序' : '正序'}，${certifyOptimalFace ? 'exact' : 'numeric'}）`,
    r.status === 'optimal' && r.x != null
      && approx(r.x[0], 5e-13, 1e-24)
      && approx(r.x[1], 1, 1e-12)
      && floatingEquationsHold(A, b, r.x), r);
}

// These decimal source equations have no exactly non-negative double-rational
// solution, but their nearest floating representative misses a 1e11 RHS by
// less than its arithmetic roundoff. Production must return that usable result;
// the opt-in exact test mode remains free to classify the source as infeasible.
const ulpBoundaryA = [
  [1.0345661318860948e-5, 790126.5625978331],
  [1.1742001814708519e-6, 29816558.295860887],
];
const ulpBoundaryB = [2610462453.199001, 98509542141.0118];
const ulpBoundaryC = [0.8400571257807314, 0.5594261176884174];
for (const reverseRows of [false, true]) {
  const A = reverseRows ? [...ulpBoundaryA].reverse() : ulpBoundaryA;
  const b = reverseRows ? [...ulpBoundaryB].reverse() : ulpBoundaryB;
  const numeric = lpMin(A, b, ulpBoundaryC);
  check(`线上路径接受 RHS-ULP 内的可用代表点（${reverseRows ? '逆序' : '正序'}）`,
    numeric.status === 'optimal' && numeric.x?.every((value) => value >= 0) === true
      && floatingEquationsHold(A, b, numeric.x), numeric);
  const exact = lpMin(A, b, ulpBoundaryC, { certifyOptimalFace: true });
  check(`精确测试不认证 RHS-ULP 边界原方程（${reverseRows ? '逆序' : '正序'}）`,
    exact.status === 'infeasible'
      || (exact.status === 'optimal' && exact.optimalFaceCertificateComplete === false), exact);
}

// Complete elimination creates tiny signed fill-in. It must not become a ratio
// constraint, or this well-conditioned optimum misses the second equation.
const fillInA = [[80, 1], [6e8, 7e-6]];
const fillInB = [10_000, 7e-6 * 10_000];
r = lpMin(fillInA, fillInB, [4, 0]);
check('亚阈值正 fill-in 不参与 ratio test', r.status === 'optimal' && r.x != null
  && approx(r.x[0], 0, 1e-12) && approx(r.x[1], 10_000, 1e-9)
  && floatingEquationsHold(fillInA, fillInB, r.x), r);

// Scaled partial-pivot scores can tie. Choosing the larger absolute pivot keeps
// the source basis stable; choosing the smaller one amplified this row by 2536.
const refactorTieA = [[-4e-6, 1e-8], [9e10, -8e-4]];
const refactorTieB = [499.999999999996, -39_910_000];
r = lpMin(refactorTieA, refactorTieB, [800, 0]);
check('basis 重分解的平分主元选择较大绝对值', r.status === 'optimal' && r.x != null
  && floatingEquationsHold(refactorTieA, refactorTieB, r.x), r);

console.log('\nreduced-cost 后验认证');
// 唯一最优路线：x 的 exact reduced cost=1，因此 x 在完整最优面上必为 0。
r = lpMin([[1, 1]], [1], [2, 1], { certifyOptimalFace: true });
check('普通唯一路线能认证昂贵变量为 0', r.status === 'optimal'
  && JSON.stringify(r.certifiedZeroIndices) === '[0]'
  && JSON.stringify(r.allPositiveReducedCostIndices) === '[0]'
  && r.optimalFaceCertificateComplete === true, r);
const withoutCertificate = lpMin([[1, 1]], [1], [2, 1]);
check('未显式请求时不承担认证并且不返回元数据', withoutCertificate.certifiedZeroIndices === undefined
  && withoutCertificate.allPositiveReducedCostIndices === undefined
  && withoutCertificate.optimalFaceCertificateComplete === undefined, withoutCertificate);

// 最终 UI 的 1e-7 阈值可忽略微正 rc；但词典序前序目标必须固定所有 exact rc>0，
// 否则后续目标可能把前序目标悄悄放宽 5e-8。
r = lpMin([[1, 1]], [1], [0, 5e-8], { certifyOptimalFace: true });
check('微正 reduced cost 进入完整前序 zero pins 但不进入最终显示阈值', r.status === 'optimal'
  && r.optimalFaceCertificateComplete === true
  && JSON.stringify(r.allPositiveReducedCostIndices) === '[1]'
  && r.certifiedZeroIndices?.length === 0, r);

// 第二个块是固定的 1e9 目标常量；局部块认证不能让它吞掉第一个块的 5e-6 路线差。
r = lpMin([[1, 1, 0], [0, 0, 1]], [1, 1], [0, 5e-6, 1e9], { certifyOptimalFace: true });
check('无关固定 1e9 块不污染 5e-6 路线差', r.status === 'optimal' && r.certifiedZeroIndices?.includes(1) === true, r);
r = lpMin([[0, 1, 1], [1, 0, 0]], [1, 1], [1e9, 5e-6, 0], { certifyOptimalFace: true });
check('行列反序后局部块认证结论一致', r.status === 'optimal' && r.certifiedZeroIndices?.includes(1) === true, r);

// 同一块内横跨 1e9 / 5e-7 / 0；exact Bᵀy=cB 与 reduced cost 判号
// 不应凭全局 objective scale 把 5e-7 差异抹掉。
r = lpMin([[1, 1, 1]], [1], [1e9, 5e-7, 0], { certifyOptimalFace: true });
check('Huge/Medium/Free 正序认证两条非最优路线', r.status === 'optimal' && JSON.stringify(r.certifiedZeroIndices) === '[0,1]', r);
r = lpMin([[1, 1, 1]], [1], [0, 5e-7, 1e9], { certifyOptimalFace: true });
check('Huge/Medium/Free 反序认证两条非最优路线', r.status === 'optimal' && JSON.stringify(r.certifiedZeroIndices) === '[1,2]', r);

// 原单纯形会把 -5e-8 视作数值噪声而停止；它能和第三列的正 reduced cost 抵消。
// 有界收尾应先修正这个基，再认证；不能为了消除未验证状态而把第三变量钉为 0。
r = lpMin([[1, 1, -20]], [1], [0, -5e-8, 1e-6], { certifyOptimalFace: true });
check('微负 reduced cost 修复后完成认证，但保留相消第三变量的自由度', r.status === 'optimal'
  && approx(r.x?.[1] ?? NaN, 1)
  && r.certifiedZeroIndices?.length === 0
  && !r.allPositiveReducedCostIndices?.includes(2)
  && r.optimalFaceCertificateComplete === true, r);
const cancellationWitness = lpMin([[1, 1, -20], [0, 0, 1]], [1, 1], [0, -5e-8, 1e-6]);
check('独立固定第三变量为 1 仍可达同一最优值，不能把它从最优面删掉',
  cancellationWitness.status === 'optimal'
  && approx(cancellationWitness.x?.[2] ?? NaN, 1)
  && approx(cancellationWitness.value, r.value, 1e-14), cancellationWitness);

// Phase 1 仅以 1e-6 判 infeasible；小于该阈值的矛盾仍可能留下负 basic primal，
// 或留下严格正的 basic artificial。后验认证必须独立拒绝这两种 basis。
r = lpMin([[1]], [-5e-7], [0], { certifyOptimalFace: true });
check('无 nonbasic 时仍验证 exact basic primal，负值使 complete=false', r.status === 'optimal'
  && r.certifiedZeroIndices?.length === 0
  && r.optimalFaceCertificateComplete === false, r);
r = lpMin([[1, 1], [1, 1]], [1, 1.0000005], [0, 1], { certifyOptimalFace: true });
check('Phase 1 留有 basic artificial 残差时不导出认证', r.status === 'optimal'
  && r.certifiedZeroIndices?.length === 0
  && r.optimalFaceCertificateComplete === false, r);

// 可行 LP 也可能因大系数消去让增量 tableau 的 basic primal 略负；真实唯一
// 最优解 x3=1/107>0。若 exact 修复预算内不能恢复，就必须保守不认证，
// 绝不能把 x3 钉为 0。
const primalCancellationA = [
  [1, 1, 1, 1],
  [1000000193814, 1000000193794, 1000000193791, 1000000193901],
];
r = lpMin(primalCancellationA, [1, 1000000193795], [594, -852, 951, 465], { certifyOptimalFace: true });
check('大系数 primal 消去不会误钉真实最优中的正变量',
  r.status === 'optimal'
  && r.certifiedZeroIndices?.includes(3) !== true
  && (r.optimalFaceCertificateComplete === false
    || (r.x?.[3] != null && approx(r.x[3], 1 / 107, 1e-12))), r);

// c=4*A[0]，目标函数在可行域上严格同成本。这个病态 basis 曾产生约 1e-5 的
// 浮点伪正 reduced cost；exact Bx=b / Bᵀy=cB 后验必须识别目标严格同成本。
const k = 2 ** -27;
const illConditionedA = [
  [3697587, 3697588, 944060, -1278856 * k],
  [3697586, 3697587, 1606214, -827434 * k],
];
r = lpMin(illConditionedA, [10272913.033976026, 10272910.255701311], illConditionedA[0].map((v) => 4 * v), { certifyOptimalFace: true });
check('病态同成本目标不会导出伪必零变量', r.status === 'optimal'
  && !r.certifiedZeroIndices?.length
  && !r.allPositiveReducedCostIndices?.length
  && r.optimalFaceCertificateComplete === true, r);

// 超大连通块不在同步路径做无上限 BigInt 消元；数值解照常返回，证书保守拒绝。
const oversizedRows = 81;
const oversizedA = Array.from({ length: oversizedRows }, (_, row) => (
  Array.from({ length: oversizedRows + 1 }, (_, column) => column === row || column === oversizedRows ? 1 : 0)
));
r = lpMin(oversizedA, new Array<number>(oversizedRows).fill(1),
  new Array<number>(oversizedRows + 1).fill(0), { certifyOptimalFace: true });
check('exact 认证超过同步组件预算时保守 complete=false', r.status === 'optimal'
  && r.optimalFaceCertificateComplete === false
  && !r.certifiedZeroIndices?.length
  && !r.allPositiveReducedCostIndices?.length, r);

console.log('\nlpRangeFree');
// 1-D: {t≥0, -t≥-5} = [0,5]; g·t=t → [0,5]
let rg = lpRangeFree([1], [[1], [-1]], [0, -5]);
check('t∈[0,5], 求 t → [0,5]', !!rg && approx(rg.min, 0) && approx(rg.max, 5), rg);
// 1-D 无上界: {t≥0}; t → [0, ∞)
rg = lpRangeFree([1], [[1]], [0]);
check('t≥0, 求 t → [0, ∞)', !!rg && approx(rg.min, 0) && rg.max === Infinity, rg);
// 2-D: {t1≥0,t2≥0,t1+t2≤3}, 求 t1 → [0,3]
rg = lpRangeFree([1, 0], [[1, 0], [0, 1], [-1, -1]], [0, 0, -3]);
check('单纯形 2D 求 t1 → [0,3]', !!rg && approx(rg.min, 0) && approx(rg.max, 3), rg);
// 2-D 求 t1+t2(=边界)→ [0,3]
rg = lpRangeFree([1, 1], [[1, 0], [0, 1], [-1, -1]], [0, 0, -3]);
check('2D 求 t1+t2 → [0,3]', !!rg && approx(rg.min, 0) && approx(rg.max, 3), rg);

console.log(`\n${failures === 0 ? '🎉 LP 自检通过' : `💥 ${failures} 个断言失败`}`);
if (failures > 0) process.exit(1);
