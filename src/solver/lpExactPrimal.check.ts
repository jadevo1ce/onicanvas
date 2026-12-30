// Derived optimization budgets must retain the certified fraction, not a rounded
// representative. Exact values carry no independent proof of uniqueness.
import { isDeepStrictEqual } from 'node:util';
import {
  addRational, compareRational, rationalFromIntegers, rationalFromNumber, type SourceRational,
} from '../explain/core/rational';
import { lpMin } from '@engine-test/lp';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const equal = (actual: SourceRational | undefined, numerator: bigint, denominator = 1n) => (
  actual != null && compareRational(actual, rationalFromIntegers(numerator, denominator)!) === 0
);
const retained = { certifyOptimalFace: true, retainExactPrimal: true } as const;

const derived = lpMin([[3]], [26], [0], retained);
check('26/3来自已认证的精确primal，不从8.666666666666666猜分数',
  derived.optimalFaceCertificateComplete === true
    && equal(derived.exactValues?.[0], 26n, 3n)
    && compareRational(derived.exactValues![0]!, rationalFromNumber(derived.x![0])!) !== 0,
  derived);
const ordinary = lpMin([[3]], [26], [0], { certifyOptimalFace: true });
const { exactValues: _exactValues, ...withoutExact } = derived;
check('默认认证不构造精确值元数据，开启保留也不改变已有数值和证书',
  ordinary.exactValues === undefined && isDeepStrictEqual(withoutExact, ordinary),
  { derived, ordinary });
check('轻量探测即使误传保留选项，也不把未认证数值包装成来源',
  lpMin([[3]], [26], [0], { retainExactPrimal: true }).exactValues === undefined);

// A=13 -> B=2A/3 -> C=2B/3, with interleaved hard-zero columns.
const chainA = [
  [1, 0, 0, 0, 0],
  [0, 0, 1, 0, 0],
  [0, 0, -2, 3, 0],
  [0, 0, 0, -2, 3],
  [0, 1, 0, 0, 0],
];
const chainB = [0, 13, 0, 0, 0];
const chainC = [1, 2, 0, 0, 0];
const original = structuredClone({ chainA, chainB, chainC });
const forward = lpMin(chainA, chainB, chainC, retained);
const reverse = lpMin(chainA.map((row) => [...row].reverse()).reverse(),
  [...chainB].reverse(), [...chainC].reverse(), retained);
check('串联派生保持13、26/3、52/9并恢复原始变量索引与硬零',
  forward.optimalFaceCertificateComplete === true
    && equal(forward.exactValues?.[0], 0n)
    && equal(forward.exactValues?.[1], 0n)
    && equal(forward.exactValues?.[2], 13n)
    && equal(forward.exactValues?.[3], 26n, 3n)
    && equal(forward.exactValues?.[4], 52n, 9n),
  forward);
check('行列反序不丢精确来源且不修改原始矩阵',
  reverse.optimalFaceCertificateComplete === true
    && isDeepStrictEqual([...reverse.exactValues!].reverse(), forward.exactValues)
    && isDeepStrictEqual({ chainA, chainB, chainC }, original),
  reverse);

const freeSplit = lpMin([[1, 1]], [10], [0, 0], retained);
const splitWitness = lpMin([[1, 1], [0, 1]], [10, 4], [0, 0], retained);
check('多解代表点可保留精确值，但不会产生唯一性或必零证据',
  freeSplit.optimalFaceCertificateComplete === true
    && equal(addRational(freeSplit.exactValues![0]!, freeSplit.exactValues![1]!), 10n)
    && (freeSplit.forcedZeroIndices?.length ?? 0) === 0
    && freeSplit.allPositiveReducedCostIndices?.length === 0
    && equal(splitWitness.exactValues?.[0], 6n) && equal(splitWitness.exactValues?.[1], 4n),
  { freeSplit, splitWitness });

const failedPrimal = lpMin([[1, 0], [0, 1]], [0, -5e-7], [0, 0], retained);
check('失败primal没有来源，独立的原始硬零仍对应原索引',
  failedPrimal.optimalFaceCertificateComplete === false
    && equal(failedPrimal.exactValues?.[0], 0n)
    && failedPrimal.exactValues?.[1] === undefined,
  failedPrimal);
const artificialResidual = lpMin([[1, 1], [1, 1]], [1, 1.0000005], [0, 1], retained);
check('人工变量残差认证失败时，不能泄漏该块的候选primal',
  artificialResidual.optimalFaceCertificateComplete === false
    && artificialResidual.exactValues?.every((value) => value == null) === true,
  artificialResidual);
const invalidObjective = lpMin([[1]], [0], [Infinity], retained);
check('非有限目标不会经过保留路径被伪装成精确零',
  invalidObjective.optimalFaceCertificateComplete === false
    && invalidObjective.exactValues?.[0] === undefined,
  invalidObjective);

const oversizedRows = 81;
const columns = oversizedRows + 2;
const partialA = [
  [3, ...new Array<number>(columns - 1).fill(0)],
  ...Array.from({ length: oversizedRows }, (_, row) => Array.from({ length: columns }, (_, column) => (
    column === row + 1 || column === columns - 1 ? 1 : 0
  ))),
];
const partial = lpMin(partialA, [26, ...new Array<number>(oversizedRows).fill(1)],
  new Array<number>(columns).fill(0), retained);
check('认证预算失败只撤下失败块来源，独立健康块的26/3仍保留',
  partial.optimalFaceCertificateComplete === false
    && equal(partial.exactValues?.[0], 26n, 3n)
    && partial.exactValues?.slice(1).every((value) => value == null) === true,
  partial);

const repairBlocks = 32;
const repaired = lpMin(
  Array.from({ length: repairBlocks }, (_, block) => (
    Array.from({ length: repairBlocks * 2 }, (_, column) => Math.floor(column / 2) === block ? 1 : 0)
  )),
  new Array<number>(repairBlocks).fill(1),
  Array.from({ length: repairBlocks * 2 }, (_, column) => column % 2 === 0 ? 1 : 1 - 2 ** -50),
  retained,
);
check('局部修基和证书缓存保留成功块的新primal，不发布耗尽预算的块',
  repaired.optimalFaceCertificateComplete === false
    && repaired.certificateIssues?.some((issue) => issue.reason === 'repair-budget') === true
    && repaired.unverifiedVariableIndices?.every((index) => repaired.exactValues?.[index] === undefined) === true
    && repaired.allPositiveReducedCostIndices?.every((index) => (
      equal(repaired.exactValues?.[index], 0n) && equal(repaired.exactValues?.[index + 1], 1n)
    )) === true,
  repaired);

const emptyRows = lpMin([], [], [0, 1], retained);
check('无约束健康列返回精确代表零，不臆造自由列的唯一性',
  emptyRows.optimalFaceCertificateComplete === true
    && emptyRows.exactValues?.every((value) => equal(value, 0n)) === true
    && isDeepStrictEqual(emptyRows.allPositiveReducedCostIndices, [1]),
  emptyRows);
check('真实无界问题不携带可发布的精确最优代表',
  lpMin([[1, -1]], [0], [-1, 0], retained).exactValues === undefined);

if (failures > 0) process.exit(1);
console.log('\nLP精确primal保留检查全部通过 ✅');
