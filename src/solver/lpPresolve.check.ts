// LP 等价预处理、原始索引恢复和有限证书修复的公开最小模型回归。
import { isDeepStrictEqual } from 'node:util';
import { lpForcedZeroIndices, lpMin } from '@engine-test/lp';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-9) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);

// 第一行与非负性推出 x0=x1=0，第二行继而推出 x2=0，最后 x3=7。
const chainA = [[1, 2, 0, 0], [0, -1, 1, 0], [0, 0, 1, 1]];
const chainB = [0, 0, 7];
const chainC = [100, -99, 42, 3];
const untouched = structuredClone({ A: chainA, b: chainB, c: chainC });
const chain = lpMin(chainA, chainB, chainC, { certifyOptimalFace: true });
check('原始硬域可单独证明零变量，无需借用目标锁或运行数值求解',
  isDeepStrictEqual(lpForcedZeroIndices(chainA, chainB, chainC.length), [0, 1, 2])
    && isDeepStrictEqual(lpForcedZeroIndices([[1, -1]], [0], 2), [])
    && isDeepStrictEqual(lpForcedZeroIndices([[1]], [0], 2), [])
    && isDeepStrictEqual({ A: chainA, b: chainB, c: chainC }, untouched));
check('同号零等式传播可行域必零变量，并恢复原始长度的解',
  chain.status === 'optimal'
    && isDeepStrictEqual(chain.forcedZeroIndices, [0, 1, 2])
    && isDeepStrictEqual(chain.x, [0, 0, 0, 7])
    && near(chain.value, 21), chain);
check('硬约束必零与目标正 RC 证据分开，输入矩阵和目标不被修改',
  chain.optimalFaceCertificateComplete === true
    && chain.allPositiveReducedCostIndices?.length === 0
    && chain.unverifiedVariableIndices?.length === 0
    && isDeepStrictEqual({ A: chainA, b: chainB, c: chainC }, untouched), chain);
const negativeRow = lpMin([[-1, -2], [1, -1]], [0, 0], [-100, 0], { certifyOptimalFace: true });
check('全负零等式同样推出必零，负目标也不能越过真实硬约束',
  negativeRow.status === 'optimal'
    && isDeepStrictEqual(negativeRow.forcedZeroIndices, [0, 1])
    && isDeepStrictEqual(negativeRow.x, [0, 0])
    && negativeRow.optimalFaceCertificateComplete === true, negativeRow);

const smallRhs = lpMin([[1, 1]], [1e-12], [0, 1], { certifyOptimalFace: true });
check('很小但非零的 RHS 不能按数值容差当成零来预处理',
  smallRhs.status === 'optimal'
    && (smallRhs.forcedZeroIndices?.length ?? 0) === 0
    && near(smallRhs.x?.[0], 1e-12, 1e-20), smallRhs);
const zeroRepresentative = lpMin([[1, -1]], [0], [0, 0], { certifyOptimalFace: true });
const positiveWitness = lpMin([[1, -1], [1, 0]], [0, 3], [0, 0]);
check('代表解为零的混合符号流量仍可取正值，不能误当成硬约束必零',
  zeroRepresentative.status === 'optimal'
    && (zeroRepresentative.forcedZeroIndices?.length ?? 0) === 0
    && zeroRepresentative.allPositiveReducedCostIndices?.length === 0
    && positiveWitness.status === 'optimal'
    && isDeepStrictEqual(positiveWitness.x, [3, 3]),
  { zeroRepresentative, positiveWitness });
const unbounded = lpMin([[1, 0, 0], [0, 1, -1]], [0, 0], [200, -1, 0]);
check('索引恢复不能把剩余变量的真实无界问题误判成全零最优',
  unbounded.status === 'unbounded' && isDeepStrictEqual(unbounded.forcedZeroIndices, [0]), unbounded);

// 多个关闭的真实输入口只增加零变量，不应该让同一条简单路线超过认证预算。
const fixedZeros = 95;
const largeN = fixedZeros + 2;
const largeA: number[][] = Array.from({ length: fixedZeros }, (_, row) => (
  Array.from({ length: largeN }, (_, column) => row === column ? 1 : 0)
));
largeA.push(new Array<number>(largeN).fill(1));
const largeB = [...new Array<number>(fixedZeros).fill(0), 1];
const largeC = [...new Array<number>(fixedZeros).fill(0), 2, 1];
const compacted = lpMin(largeA, largeB, largeC, { certifyOptimalFace: true });
check('大量真实零口在缩小后认证，非零解和正 RC 索引都映射回原始列',
  compacted.status === 'optimal'
    && compacted.optimalFaceCertificateComplete === true
    && compacted.forcedZeroIndices?.length === fixedZeros
    && compacted.x?.length === largeN
    && near(compacted.x[fixedZeros + 1], 1)
    && isDeepStrictEqual(compacted.certifiedZeroIndices, [fixedZeros])
    && isDeepStrictEqual(compacted.allPositiveReducedCostIndices, [fixedZeros]), compacted);
const compactProbe = lpMin(largeA, largeB, largeC);
check('快速数值求解与完整认证共享同一预处理和原始解映射',
  isDeepStrictEqual(compactProbe.x, compacted.x)
    && isDeepStrictEqual(compactProbe.forcedZeroIndices, compacted.forcedZeroIndices)
    && compactProbe.optimalFaceCertificateComplete === undefined, compactProbe);

// 两个硬零变量原本把便宜路线和大块连接起来；删列后才真正独立。
// 便宜路线可以认证，独立的 81 行块仍受原有同步预算限制。
const oversizedRows = 81;
const partialN = oversizedRows + 5;
const row = () => new Array<number>(partialN).fill(0);
const force = row(); force[0] = 1; force[2] = 1;
const route = row(); route[0] = 1; route[1] = 1; route[3] = 1;
const partialA = [force, route, ...Array.from({ length: oversizedRows }, (_, i) => {
  const equation = row(); equation[2] = 1; equation[i + 4] = 1; equation[partialN - 1] = 1; return equation;
})];
const partialB = [0, 1, ...new Array<number>(oversizedRows).fill(1)];
const partialC = row(); partialC[1] = 2; partialC[3] = 1;
const partial = lpMin(partialA, partialB, partialC, { certifyOptimalFace: true });
const unverifiedColumns = Array.from({ length: partialN - 4 }, (_, i) => i + 4);
check('失败块只报告自己的原始列，不吞掉独立路线或硬约束零变量的证据',
  partial.status === 'optimal'
    && partial.optimalFaceCertificateComplete === false
    && isDeepStrictEqual(partial.forcedZeroIndices, [0, 2])
    && isDeepStrictEqual(partial.certifiedZeroIndices, [1])
    && isDeepStrictEqual(partial.unverifiedVariableIndices, unverifiedColumns)
    && partial.certificateIssues?.length === 1
    && partial.certificateIssues[0].reason === 'budget'
    && isDeepStrictEqual(partial.certificateIssues[0].variables, unverifiedColumns), partial);
const reversed = lpMin(partialA.map((equation) => [...equation].reverse()).reverse(),
  [...partialB].reverse(), [...partialC].reverse(), { certifyOptimalFace: true });
const restoreReversed = (indices: number[] | undefined) => indices
  ?.map((index) => partialN - 1 - index).sort((left, right) => left - right);
check('行列反序后，硬零、已认证块和未验证块仍对应相同原始变量',
  isDeepStrictEqual(restoreReversed(reversed.forcedZeroIndices), partial.forcedZeroIndices)
    && isDeepStrictEqual(restoreReversed(reversed.certifiedZeroIndices), partial.certifiedZeroIndices)
    && isDeepStrictEqual(restoreReversed(reversed.unverifiedVariableIndices), partial.unverifiedVariableIndices), reversed);

// 完整面已经证明两条路线只差微正 RC；它必须保护前序目标，但不跨越显示阈值。
const micro = lpMin([[1, 1]], [1], [1, 1 - 2 ** -50], { certifyOptimalFace: true });
check('舍入量级内的负 RC 经有限修基后可认证，显示端仍保留近同优自由度',
  micro.status === 'optimal'
    && near(micro.x?.[1], 1)
    && micro.optimalFaceCertificateComplete === true
    && isDeepStrictEqual(micro.allPositiveReducedCostIndices, [0])
    && micro.certifiedZeroIndices?.length === 0
    && micro.unverifiedVariableIndices?.length === 0, micro);

// 每个独立小块都需要一次精确指导的微小改进；超额时必须停止且保留已完成块。
const repairBlocks = 32;
const repairA = Array.from({ length: repairBlocks }, (_, block) => (
  Array.from({ length: repairBlocks * 2 }, (_, column) => Math.floor(column / 2) === block ? 1 : 0)
));
const repairC = Array.from({ length: repairBlocks * 2 }, (_, column) => column % 2 === 0 ? 1 : 1 - 2 ** -50);
const limited = lpMin(repairA, new Array<number>(repairBlocks).fill(1), repairC, { certifyOptimalFace: true });
check('证书修复共享次数预算，超额保持未验证而不是冲突或无限重试',
  limited.status === 'optimal'
    && limited.optimalFaceCertificateComplete === false
    && limited.certificateIssues?.some((issue) => issue.reason === 'repair-budget') === true
    && (limited.unverifiedVariableIndices?.length ?? 0) > 0
    && (limited.unverifiedVariableIndices?.length ?? Infinity) < repairBlocks * 2
    && (limited.allPositiveReducedCostIndices?.length ?? 0) > 0, limited);
check('预算耗尽后保留可行数值，每个块的两个非负规模仍相加为 1',
  limited.x?.every((value) => value >= 0) === true
    && Array.from({ length: repairBlocks }, (_, block) => block)
      .every((block) => near((limited.x?.[block * 2] ?? NaN) + (limited.x?.[block * 2 + 1] ?? NaN), 1)), limited.x);

const invalidPrimal = lpMin([[1, 0], [0, 1]], [0, -5e-7], [0, 0], { certifyOptimalFace: true });
check('真实硬零在另一块 primal 未验证时仍安全，失败索引不随删列移位',
  isDeepStrictEqual(invalidPrimal.forcedZeroIndices, [0])
    && invalidPrimal.optimalFaceCertificateComplete === false
    && isDeepStrictEqual(invalidPrimal.unverifiedVariableIndices, [1])
    && invalidPrimal.certificateIssues?.some((issue) => issue.reason === 'primal-infeasible') === true,
  invalidPrimal);
const invalidObjective = lpMin([[1]], [0], [Infinity], { certifyOptimalFace: true });
check('删列不能隐藏非有限原始目标，认证必须明确拒绝该问题',
  invalidObjective.optimalFaceCertificateComplete === false
    && invalidObjective.certifiedZeroIndices?.length === 0
    && isDeepStrictEqual(invalidObjective.unverifiedVariableIndices, [0])
    && invalidObjective.certificateIssues?.some((issue) => issue.reason === 'non-finite') === true,
  invalidObjective);

// 即使冲突只是转换单位后一个 ULP，exact 证书仍不能替上游消除它。
// x0=1、x1≥8.333333333333334/1500，而 x1≤.8333333333333334/150：无严格可行点。
const roundedContradiction = lpMin([
  [1, 0, 0, 0],
  [-8.333333333333334, 1500, -1, 0],
  [0.8333333333333334, -150, 0, -1],
], [1, 0, 0], [0, 1, 0, 0], { certifyOptimalFace: true });
check('单位换算的微小原始矛盾不能靠夹掉负 primal 伪造完整认证',
  roundedContradiction.optimalFaceCertificateComplete === false
    && roundedContradiction.certifiedZeroIndices?.length === 0
    && isDeepStrictEqual(roundedContradiction.unverifiedVariableIndices, [0, 1, 2, 3])
    && roundedContradiction.certificateIssues?.some((issue) => issue.reason === 'primal-infeasible') === true,
  roundedContradiction);

if (failures > 0) process.exit(1);
console.log('\nLP 预处理与有限认证修复检查全部通过 ✅');
