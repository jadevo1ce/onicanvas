// ============================================================================
// 小型线性规划(两阶段单纯形,Bland 反循环)—— 给「欠定虚线边」算可行区间 [min,max]。
// 解:minimize c·x  s.t.  A·x = b,  x ≥ 0。返回 optimal / unbounded / infeasible。
// 规模都很小(变量/约束个位到十几),够用且无依赖。
// ============================================================================
import { rationalFromIntegers, rationalGcd, type SourceRational } from '../explain/core/rational';

const TOL = 1e-9;
// Phase 1 treats residuals within this tolerance as numerical zero. Keep the
// published non-negative domain consistent with that decision: a rejected
// artificial residue must not reappear as a tiny negative machine/process count.
const FEASIBILITY_TOL = 1e-6;
const EXACT_ZERO: SourceRational = Object.freeze({ numerator: '0', denominator: '1' });

export type LpCertificateIssueReason =
  | 'budget'
  | 'primal-infeasible'
  | 'artificial-residual'
  | 'singular-basis'
  | 'negative-reduced-cost'
  | 'repair-budget'
  | 'non-finite';

export interface LpCertificateIssue {
  reason: LpCertificateIssueReason;
  /** 原始 LP 的变量下标；不同独立块分别报告，不能把局部失败扩散到全图。 */
  variables: number[];
}

export interface LpResult {
  status: 'optimal' | 'unbounded' | 'infeasible';
  value: number; // 最优 c·x(unbounded → -Infinity)
  x?: number[];  // optimal 时给出最优解(原变量,长度 n)
  /**
   * 通过 exact primal/dual 后验验证、可安全从主目标最优面删除的原变量下标。
   *
   * 缺省表示调用方未请求认证；空数组表示没有任何连通块导出必零变量。
   * 某个连通块认证失败只会放弃该块，不影响彼此完全独立的其他块。
   */
  certifiedZeroIndices?: number[];
  /**
   * 通过完整后验验证、exact reduced cost 严格大于 0 的原变量下标。
   *
   * 该集合用于把词典序前序目标精确改写成 x_j=0；它与面向最终
   * determined 判定、保留 1e-7 数值契约的 certifiedZeroIndices 分开。
   */
  allPositiveReducedCostIndices?: number[];
  /** true 表示所有行/列连通块均通过后验验证；false 表示仅有局部安全结果。 */
  optimalFaceCertificateComplete?: boolean;
  /** 仅由 A·x=b、x≥0 推出的必零变量；不依赖当前顶点、目标或认证是否完成。 */
  forcedZeroIndices?: number[];
  /** 未完成最优性认证的局部块；索引不包含硬约束已证明的 forcedZeroIndices。 */
  unverifiedVariableIndices?: number[];
  certificateIssues?: LpCertificateIssue[];
  /**
   * Optional exact values of one certified optimal representative, indexed by
   * original LP variable. A value is not evidence that the variable is unique.
   * Failed components or values outside the source-arithmetic budget are absent.
   */
  exactValues?: (SourceRational | undefined)[];
}

export interface LpMinOptions {
  /** 为主目标启用 reduced-cost 后验认证；区间/IIS 等子 LP 应保持关闭。 */
  certifyOptimalFace?: boolean;
  /** Retain exact primal values from successful certificates; requires certifyOptimalFace. */
  retainExactPrimal?: boolean;
}

const CERTIFIED_REDUCED_COST = 1e-7;
// 认证是同步后验步骤；超大/高动态范围组件宁可保守放弃，也不能让导入画布
// 因 BigInt 消元长期占住 Worker。预算不改变目标或允许域；未完成时保留数值候选，
// 不能把它当成已经验证的最优点。证书指导的收尾也必须在共享预算内完成。
const EXACT_CERT_MAX_COMPONENT_ROWS = 80;
const EXACT_CERT_MAX_COMPONENT_CELLS = 20_000;
const EXACT_CERT_MAX_OPERATIONS = 500_000;
const EXACT_CERT_MAX_BIGINT_MAGNITUDE = 1n << 16_384n;
// 只限制新增的数值收尾/证书修复；同一次 LP 的所有修复共享额度，不能无限重试。
const MAX_REFINEMENT_PIVOTS = 16;

/**
 * b_i=0 且剩余非零系数同号时，非负性严格推出该行所有变量为 0。
 * 反复传播这个事实，再删除被吸收的 0=0 行。这里不看目标，也不看数值解；
 * 特别不能用“当前余量为 0”去关闭一个原本允许流动的出口。
 */
function presolveForcedZeros(A: number[][], b: number[], n: number) {
  const occurrences = Array.from({ length: n }, () => [] as number[]);
  const positive = new Array<number>(A.length).fill(0);
  const negative = new Array<number>(A.length).fill(0);
  const eligible = A.map((row, i) => b[i] === 0 && row.length === n && row.every(Number.isFinite));
  for (let i = 0; i < A.length; i++) {
    for (let j = 0; j < n; j++) {
      if (A[i][j] === 0) continue;
      occurrences[j].push(i);
      if (A[i][j] > 0) positive[i]++;
      else if (A[i][j] < 0) negative[i]++;
    }
  }
  const sameSign = (row: number) => eligible[row]
    && positive[row] + negative[row] > 0 && (positive[row] === 0 || negative[row] === 0);
  const queue = A.flatMap((_, row) => sameSign(row) ? [row] : []);
  const forced = new Set<number>();
  for (let index = 0; index < queue.length; index++) {
    const row = queue[index];
    if (!sameSign(row)) continue;
    for (let variable = 0; variable < n; variable++) {
      if (A[row][variable] === 0 || forced.has(variable)) continue;
      forced.add(variable);
      for (const affected of occurrences[variable]) {
        if (A[affected][variable] > 0) positive[affected]--;
        else if (A[affected][variable] < 0) negative[affected]--;
        if (sameSign(affected)) queue.push(affected);
      }
    }
  }
  const variables = Array.from({ length: n }, (_, j) => j).filter((j) => !forced.has(j));
  const rows = A.flatMap((row, i) => b[i] === 0 && variables.every((j) => row[j] === 0) ? [] : [i]);
  return { variables, rows, forcedZeroIndices: [...forced].sort((left, right) => left - right) };
}

/**
 * Read-only hard-domain proof without an objective or a numeric LP solve.
 * Call with the original constraints, before adding any optimal-value locks.
 * These implications alone do not certify that the whole domain is feasible.
 */
export function lpForcedZeroIndices(A: number[][], b: number[], n: number): number[] {
  if (!Number.isInteger(n) || n < 0 || b.length !== A.length || !b.every(Number.isFinite)
    || A.some((row) => row.length !== n || !row.every(Number.isFinite))) return [];
  return presolveForcedZeros(A, b, n).forcedZeroIndices;
}

// JS number 本身是二进制有理数。后验认证里的点积不能再用 number 累加，
// 否则“数学上恰为 0”也会被舍入区间跨过 0。这里把 double 精确拆成
// coefficient × 2^exponent，用 BigInt 做加乘和最终不等式比较。
type Dyadic = { coefficient: bigint; exponent: number };
const floatBits = new DataView(new ArrayBuffer(8));

function normalizeDyadic(coefficient: bigint, exponent: number): Dyadic {
  if (coefficient === 0n) return { coefficient: 0n, exponent: 0 };
  let magnitude = coefficient < 0n ? -coefficient : coefficient;
  let shift = 0;
  while ((magnitude & 1n) === 0n) { magnitude >>= 1n; shift++; }
  return { coefficient: coefficient < 0n ? -magnitude : magnitude, exponent: exponent + shift };
}

function toDyadic(value: number): Dyadic {
  floatBits.setFloat64(0, value, false);
  const high = floatBits.getUint32(0, false), low = floatBits.getUint32(4, false);
  const negative = (high >>> 31) !== 0;
  const exponentBits = (high >>> 20) & 0x7ff;
  const fraction = (BigInt(high & 0xfffff) << 32n) | BigInt(low);
  if (exponentBits === 0x7ff) return { coefficient: 0n, exponent: Number.NaN };
  if (fraction === 0n && exponentBits === 0) return { coefficient: 0n, exponent: 0 };
  const coefficient = exponentBits === 0 ? fraction : (1n << 52n) | fraction;
  return normalizeDyadic(negative ? -coefficient : coefficient, exponentBits === 0 ? -1074 : exponentBits - 1023 - 52);
}

type CommonRationalVector = { numerators: bigint[]; denominator: bigint };
type ExactCertificateBudget = { operations: number; exhausted?: boolean };

function withinExactOperationBudget(value: bigint, budget: ExactCertificateBudget): boolean {
  if (++budget.operations > EXACT_CERT_MAX_OPERATIONS || !withinExactBigIntBudget(value)) {
    budget.exhausted = true;
    return false;
  }
  return true;
}

function withinExactBigIntBudget(value: bigint): boolean {
  return value > -EXACT_CERT_MAX_BIGINT_MAGNITUDE && value < EXACT_CERT_MAX_BIGINT_MAGNITUDE;
}

/**
 * Fraction-free Bareiss elimination with one RHS. All returned rationals share
 * the final determinant denominator, so sign tests and reduced-cost dot
 * products stay in BigInt without repeated gcd reductions.
 */
function solveIntegerSystem(
  matrix: bigint[][],
  rhs: bigint[],
  budget: ExactCertificateBudget,
): CommonRationalVector | null {
  const n = matrix.length;
  if (n === 0) return { numerators: [], denominator: 1n };
  if (matrix.some((row) => row.length !== n) || rhs.length !== n) return null;
  if (budget.exhausted || matrix.some((row) => row.some((value) => !withinExactBigIntBudget(value)))
      || rhs.some((value) => !withinExactBigIntBudget(value))) {
    budget.exhausted = true;
    return null;
  }
  const augmented = matrix.map((row, i) => [...row, rhs[i]]);
  let previousPivot = 1n;
  for (let column = 0; column < n - 1; column++) {
    let pivotRow = column;
    while (pivotRow < n && augmented[pivotRow][column] === 0n) pivotRow++;
    if (pivotRow === n) return null;
    if (pivotRow !== column) [augmented[column], augmented[pivotRow]] = [augmented[pivotRow], augmented[column]];
    const pivot = augmented[column][column];
    for (let row = column + 1; row < n; row++) {
      const eliminated = augmented[row][column];
      for (let j = column + 1; j <= n; j++) {
        const numerator = augmented[row][j] * pivot - eliminated * augmented[column][j];
        if (!withinExactOperationBudget(numerator, budget)) return null;
        if (numerator % previousPivot !== 0n) return null;
        augmented[row][j] = numerator / previousPivot;
      }
      augmented[row][column] = 0n;
    }
    previousPivot = pivot;
  }
  let denominator = augmented[n - 1][n - 1];
  if (denominator === 0n) return null;
  const numerators = new Array<bigint>(n).fill(0n);
  numerators[n - 1] = augmented[n - 1][n];
  for (let row = n - 2; row >= 0; row--) {
    let numerator = augmented[row][n] * denominator;
    if (!withinExactOperationBudget(numerator, budget)) return null;
    for (let column = row + 1; column < n; column++) {
      numerator -= augmented[row][column] * numerators[column];
      if (!withinExactOperationBudget(numerator, budget)) return null;
    }
    const diagonal = augmented[row][row];
    if (diagonal === 0n || numerator % diagonal !== 0n) return null;
    numerators[row] = numerator / diagonal;
  }
  if (denominator < 0n) {
    denominator = -denominator;
    for (let i = 0; i < numerators.length; i++) numerators[i] = -numerators[i];
  }
  return { numerators, denominator };
}

function integerAtExponent(value: Dyadic, exponent: number): bigint {
  return value.coefficient << BigInt(value.exponent - exponent);
}

function verifiesIntegerSolution(
  matrix: bigint[][],
  rhs: bigint[],
  solution: CommonRationalVector,
  budget: ExactCertificateBudget,
): boolean {
  for (let row = 0; row < matrix.length; row++) {
    let numerator = 0n;
    for (let column = 0; column < matrix.length; column++) {
      numerator += matrix[row][column] * solution.numerators[column];
      if (!withinExactOperationBudget(numerator, budget)) return false;
    }
    if (numerator !== rhs[row] * solution.denominator) return false;
  }
  return true;
}

type ComponentCertificate = {
  allPositiveIndices: number[];
  thresholdedZeroIndices: number[];
  exactValues?: Map<number, SourceRational>;
};
type ComponentCertificateFailure = {
  reason: LpCertificateIssueReason;
  /** 只有 exact primal 已验证，才允许这个负 RC 变量尝试进入基。 */
  repairVariable?: number;
  /** exact dual 可行时，用负 basic 行的精确比率选择换基；之后仍须重新完整认证。 */
  primalRepair?: { enter: number; leave: number };
};

/** Exact primal/dual certificate for one A-bipartite connected component. */
function certifyComponentExactly(
  rows: number[],
  variables: number[],
  basisRows: number[],
  basis: number[],
  n: number,
  dyadicA: Dyadic[][],
  dyadicRhs: Dyadic[],
  dyadicC: Dyadic[],
  basic: Set<number>,
  threshold: Dyadic,
  budget: ExactCertificateBudget,
  retainExactPrimal: boolean,
): ComponentCertificate | ComponentCertificateFailure {
  const size = rows.length;
  if (size === 0 || basisRows.length !== size) return { reason: 'singular-basis' };
  if (budget.exhausted || size > EXACT_CERT_MAX_COMPONENT_ROWS
      || size * (size + variables.length + 1) > EXACT_CERT_MAX_COMPONENT_CELLS) return { reason: 'budget' };
  const algebraFailure = (): ComponentCertificateFailure => ({
    reason: budget.exhausted ? 'budget' : 'singular-basis',
  });

  // Scale each constraint row independently by a positive power of two. This
  // turns every represented IEEE-754 input into an exact integer while
  // preserving primal feasibility and reduced-cost signs.
  const rowExponents = rows.map((row) => {
    let exponent = Math.min(0, dyadicRhs[row].coefficient === 0n ? 0 : dyadicRhs[row].exponent);
    for (const variable of variables) {
      const value = dyadicA[row][variable];
      if (value.coefficient !== 0n) exponent = Math.min(exponent, value.exponent);
    }
    return exponent;
  });
  const scaledA = rows.map((row, localRow) => variables.map((variable) => (
    integerAtExponent(dyadicA[row][variable], rowExponents[localRow])
  )));
  const variablePosition = new Map(variables.map((variable, index) => [variable, index] as const));
  const integerBasis = rows.map((row, localRow) => basisRows.map((basisRow) => {
    const variable = basis[basisRow];
    if (variable < n) return scaledA[localRow][variablePosition.get(variable)!];
    return variable - n === row ? 1n << BigInt(-rowExponents[localRow]) : 0n;
  }));
  const integerRhs = rows.map((row, localRow) => integerAtExponent(dyadicRhs[row], rowExponents[localRow]));
  const primal = solveIntegerSystem(integerBasis, integerRhs, budget);
  if (!primal || !verifiesIntegerSolution(integerBasis, integerRhs, primal, budget)) return algebraFailure();
  let negativeBasic = -1;
  for (let i = 0; i < size; i++) {
    if (primal.numerators[i] < 0n) { negativeBasic = i; break; }
    if (basis[basisRows[i]] >= n && primal.numerators[i] !== 0n) return { reason: 'artificial-residual' };
  }

  let objectiveExponent = 0;
  for (const variable of variables) {
    const value = dyadicC[variable];
    if (value.coefficient !== 0n) objectiveExponent = Math.min(objectiveExponent, value.exponent);
  }
  const integerCost = new Map(variables.map((variable) => [
    variable,
    integerAtExponent(dyadicC[variable], objectiveExponent),
  ] as const));
  const integerBasisCost = basisRows.map((basisRow) => {
    const variable = basis[basisRow];
    return variable < n ? integerCost.get(variable)! : 0n;
  });
  const transposedBasis = Array.from({ length: size }, (_, row) => (
    Array.from({ length: size }, (_, column) => integerBasis[column][row])
  ));
  const dual = solveIntegerSystem(transposedBasis, integerBasisCost, budget);
  if (!dual || !verifiesIntegerSolution(transposedBasis, integerBasisCost, dual, budget)) return algebraFailure();

  const allPositiveIndices: number[] = [];
  const thresholdedZeroIndices: number[] = [];
  const repairCosts = negativeBasic < 0 ? undefined : new Map<number, bigint>();
  for (const variable of variables) {
    if (basic.has(variable)) continue;
    const localVariable = variablePosition.get(variable)!;
    let reducedCostNumerator = integerCost.get(variable)! * dual.denominator;
    for (let localRow = 0; localRow < size; localRow++) {
      reducedCostNumerator -= dual.numerators[localRow] * scaledA[localRow][localVariable];
      if (!withinExactOperationBudget(reducedCostNumerator, budget)) return algebraFailure();
    }
    if (reducedCostNumerator < 0n) return negativeBasic < 0
      ? { reason: 'negative-reduced-cost', repairVariable: variable }
      : { reason: 'primal-infeasible' };
    if (repairCosts) { repairCosts.set(variable, reducedCostNumerator); continue; }
    if (reducedCostNumerator > 0n) allPositiveIndices.push(variable);
    // rcOriginal = (reducedCostNumerator / denominator) * 2^objectiveExponent.
    const shift = objectiveExponent - threshold.exponent;
    const left = shift >= 0
      ? reducedCostNumerator << BigInt(shift)
      : reducedCostNumerator;
    const rightBase = dual.denominator * threshold.coefficient;
    const right = shift >= 0 ? rightBase : rightBase << BigInt(-shift);
    if (left > right) thresholdedZeroIndices.push(variable);
  }
  if (repairCosts) {
    // Close upper bounds can tie in the numeric ratio test while differing
    // exactly. A negative basic value invalidates that basis, not the domain.
    // With every exact reduced cost nonnegative, a dual-simplex step preserves
    // dual feasibility: leave this row and minimize rc_j / -(B^-1 A)_ij over
    // its strictly negative nonbasic coefficients. No constraint is changed.
    const rowUnit = new Array<bigint>(size).fill(0n);
    rowUnit[negativeBasic] = 1n;
    const inverseRow = solveIntegerSystem(transposedBasis, rowUnit, budget);
    if (!inverseRow || !verifiesIntegerSolution(transposedBasis, rowUnit, inverseRow, budget)) return algebraFailure();
    let chosen: { variable: number; reducedCost: bigint; coefficient: bigint } | undefined;
    for (const [variable, reducedCost] of repairCosts) {
      let coefficient = 0n;
      for (let localRow = 0; localRow < size; localRow++) {
        coefficient += inverseRow.numerators[localRow] * scaledA[localRow][variablePosition.get(variable)!];
        if (!withinExactOperationBudget(coefficient, budget)) return algebraFailure();
      }
      if (coefficient >= 0n) continue;
      if (!chosen) { chosen = { variable, reducedCost, coefficient }; continue; }
      // The dual and inverse-row denominators are positive and common to all
      // candidates, so they cancel in the ratio comparison.
      const left = reducedCost * -chosen.coefficient;
      const right = chosen.reducedCost * -coefficient;
      if (!withinExactOperationBudget(left, budget) || !withinExactOperationBudget(right, budget)) return algebraFailure();
      if (left < right || (left === right && variable < chosen.variable)) chosen = { variable, reducedCost, coefficient };
    }
    return chosen
      ? { reason: 'primal-infeasible', primalRepair: { enter: chosen.variable, leave: basisRows[negativeBasic] } }
      : { reason: 'primal-infeasible' };
  }
  // This is the already verified B^-1 b, not a fraction guessed from numeric x.
  // Keep its construction off the default path. Bareiss shares a determinant
  // denominator that can be much larger than an individual reduced value, so
  // reduce before applying the smaller source-arithmetic serialization budget.
  const exactValues = retainExactPrimal ? new Map<number, SourceRational>() : undefined;
  if (exactValues) {
    for (const variable of variables) if (!basic.has(variable)) exactValues.set(variable, EXACT_ZERO);
    for (let index = 0; index < size; index++) {
      const variable = basis[basisRows[index]];
      if (variable >= n) continue;
      const numerator = primal.numerators[index];
      const divisor = rationalGcd(numerator, primal.denominator);
      const value = divisor == null ? undefined
        : rationalFromIntegers(numerator / divisor, primal.denominator / divisor);
      if (value) exactValues.set(variable, value);
    }
  }
  return { allPositiveIndices, thresholdedZeroIndices, ...(exactValues ? { exactValues } : {}) };
}

/**
 * 用原始 A/b/c 与最终 basis 对完整主目标做 exact 后验验证。
 *
 * IEEE-754 输入先逐行缩放为整数，再用 fraction-free Bareiss 分别求
 * Bx=b 与 Bᵀy=cB。只有 exact primal 可行、basic artificial 严格为 0、
 * 且该连通块所有原非基 reduced cost 都非负时，才接受这个块。
 */
type ReducedCostCertificate = {
  allPositiveIndices: number[];
  thresholdedZeroIndices: number[];
  complete: boolean;
  unverifiedVariableIndices: number[];
  issues: LpCertificateIssue[];
  repairVariables: number[];
  primalRepairs: { enter: number; leave: number }[];
  exactValues?: (SourceRational | undefined)[];
};

function certifyZeroReducedCosts(
  A: number[][],
  rhs: number[],
  c: number[],
  basis: number[],
  budget: ExactCertificateBudget,
  acceptedComponents: Map<string, ComponentCertificate>,
  retainExactPrimal: boolean,
): ReducedCostCertificate {
  const m = A.length;
  const n = c.length;
  const basic = new Set(basis.filter((j) => j < n));
  const nonFinite = (): ReducedCostCertificate => {
    const variables = Array.from({ length: n }, (_, j) => j);
    return {
      allPositiveIndices: [], thresholdedZeroIndices: [], complete: false,
      unverifiedVariableIndices: variables,
      issues: [{ reason: 'non-finite', variables }], repairVariables: [], primalRepairs: [],
    };
  };

  // 用 A 的二分图(约束行 ↔ 原变量列)拆连通块。每个块独立做 exact
  // primal/dual 认证；失败的块不导出，但也不污染完全独立的块。
  const parent = Array.from({ length: m + n }, (_, i) => i);
  const find = (node: number): number => {
    let root = node;
    while (parent[root] !== root) root = parent[root];
    while (parent[node] !== node) { const next = parent[node]; parent[node] = root; node = next; }
    return root;
  };
  const union = (left: number, right: number) => {
    const l = find(left), r = find(right);
    if (l !== r) parent[r] = l;
  };
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) {
    if (!Number.isFinite(A[i][j])) return nonFinite();
    if (A[i][j] !== 0) union(i, m + j);
  }
  type Component = { rows: number[]; variables: number[]; basisRows: number[] };
  const components = new Map<number, Component>();
  const component = (root: number) => {
    let value = components.get(root);
    if (!value) { value = { rows: [], variables: [], basisRows: [] }; components.set(root, value); }
    return value;
  };
  for (let i = 0; i < m; i++) component(find(i)).rows.push(i);
  for (let j = 0; j < n; j++) component(find(m + j)).variables.push(j);
  for (let i = 0; i < m; i++) {
    const variable = basis[i];
    const root = variable < n ? find(m + variable) : find(variable - n);
    component(root).basisRows.push(i);
  }
  if (c.some((value) => !Number.isFinite(value)) || rhs.some((value) => !Number.isFinite(value))) {
    return nonFinite();
  }
  const dyadicA = A.map((row) => row.map(toDyadic));
  const dyadicC = c.map(toDyadic);
  const dyadicRhsAll = rhs.map(toDyadic);
  const threshold = toDyadic(CERTIFIED_REDUCED_COST);
  const allPositiveIndices: number[] = [];
  const thresholdedZeroIndices: number[] = [];
  const unverified = new Set<number>();
  const issues: LpCertificateIssue[] = [];
  const repairVariables: number[] = [];
  const primalRepairs: { enter: number; leave: number }[] = [];
  const exactValues = retainExactPrimal ? new Array<SourceRational | undefined>(n) : undefined;
  const failed = (reason: LpCertificateIssueReason, variables: number[]) => {
    variables.forEach((variable) => unverified.add(variable));
    issues.push({ reason, variables: [...variables] });
  };
  for (const { rows, variables, basisRows } of components.values()) {
    const nonbasic = variables.filter((variable) => !basic.has(variable));
    if (rows.length === 0) {
      if (nonbasic.some((variable) => c[variable] < 0)) { failed('negative-reduced-cost', variables); continue; }
      for (const variable of nonbasic) {
        if (c[variable] > 0) allPositiveIndices.push(variable);
        if (c[variable] > CERTIFIED_REDUCED_COST) thresholdedZeroIndices.push(variable);
        if (exactValues) exactValues[variable] = EXACT_ZERO;
      }
      continue;
    }
    if (basisRows.length !== rows.length) { failed('singular-basis', variables); continue; }

    // 修复另一块的基不会使本块的原 A/b/c 证书失效；复用已验证块，也避免重试
    // 耗尽共享预算后把原本已完成的独立块重新标为未验证。
    const key = `${rows.join(',')}|${basisRows.map((row) => `${row}:${basis[row]}`).join(',')}`;
    const exactCertificate = acceptedComponents.get(key) ?? certifyComponentExactly(
      rows, variables, basisRows, basis, n, dyadicA, dyadicRhsAll, dyadicC, basic, threshold, budget, retainExactPrimal,
    );
    if (!('reason' in exactCertificate)) {
      acceptedComponents.set(key, exactCertificate);
      allPositiveIndices.push(...exactCertificate.allPositiveIndices);
      thresholdedZeroIndices.push(...exactCertificate.thresholdedZeroIndices);
      if (exactValues) for (const [variable, value] of exactCertificate.exactValues ?? []) exactValues[variable] = value;
      continue;
    }
    failed(exactCertificate.reason, variables);
    if (exactCertificate.repairVariable != null) repairVariables.push(exactCertificate.repairVariable);
    if (exactCertificate.primalRepair) primalRepairs.push(exactCertificate.primalRepair);
  }
  return {
    allPositiveIndices, thresholdedZeroIndices, complete: issues.length === 0,
    unverifiedVariableIndices: [...unverified].sort((left, right) => left - right),
    issues, repairVariables: repairVariables.sort((left, right) => left - right), primalRepairs,
    ...(exactValues ? { exactValues } : {}),
  };
}

// A session owns one immutable constraint system and uses numeric mode only.
// Phase 1 depends on A/b/column order, never on the objective. Save its complete
// mutable state after artificial-variable cleanup and before Phase 2; clone on
// both save and restore so one objective cannot affect any later query.
interface PreparationSnapshot {
  T: number[][];
  b: number[];
  basis: number[];
  effectiveRhs: number[];
}
interface PreparationCache {
  state?: { kind: 'ready'; snapshot: PreparationSnapshot } | { kind: 'failed' };
}

/** Repeated numeric minima over a fixed domain; caller inputs are snapshotted. */
export function createLpQuerySession(A: number[][], b: number[], n: number): (c: number[]) => LpResult {
  const fixedA = A.map((row) => row.slice());
  const fixedB = b.slice();
  const preparation: PreparationCache = {};
  return (c) => {
    // Unsupported objectives take the existing cold path and cannot populate
    // or consume the snapshot. Invalid constraints are excluded by canPresolve.
    if (c.length !== n || !c.every(Number.isFinite)) return lpMin(fixedA, fixedB, c);
    return lpMinWithPreparation(fixedA, fixedB, c, {}, preparation);
  };
}

/** One numeric domain at a time, scoped to a single lexicographic solve. */
export function createLpStageSession(): typeof lpMin {
  let last: { A: number[][]; b: number[]; n: number; query: (c: number[]) => LpResult } | undefined;
  // Indexed reads also reject holes; unsupported inputs must take the cold path.
  const finite = (values: number[]) => {
    for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) return false;
    return true;
  };
  const same = (left: number[], right: number[]) => left.length === right.length
    && left.every((value, i) => Object.is(value, right[i]));
  return (A, b, c, options = {}) => {
    if (options.certifyOptimalFace || options.retainExactPrimal || !finite(c)
      || b.length !== A.length || !finite(b)
      || A.some((row) => row.length !== c.length || !finite(row))) return lpMin(A, b, c, options);
    // Objective locks mutate A/b in place. Compare the complete ordered domain
    // against owned copies, including signed zero, rather than array identity or
    // a rounded/hash-only key. Any change discards the previous preparation.
    if (!last || last.n !== c.length || last.A.length !== A.length || !same(last.b, b)
      || !last.A.every((row, i) => same(row, A[i]))) {
      last = {
        A: A.map((row) => row.slice()), b: b.slice(), n: c.length,
        query: createLpQuerySession(A, b, c.length),
      };
    }
    return last.query(c);
  };
}

/** minimize c·x s.t. A·x=b, x≥0 */
export function lpMin(A0: number[][], b0: number[], c0: number[], options: LpMinOptions = {}): LpResult {
  return lpMinWithPreparation(A0, b0, c0, options);
}
function lpMinWithPreparation(
  A0: number[][], b0: number[], c0: number[], options: LpMinOptions, cache?: PreparationCache,
): LpResult {
  // 非有限输入不能在删列后被“清洗”成看似可认证的问题，保留给原数值路径/认证拒绝。
  const canPresolve = b0.length === A0.length && b0.every(Number.isFinite) && c0.every(Number.isFinite)
    && A0.every((row) => row.length === c0.length && row.every(Number.isFinite));
  const presolved = canPresolve ? presolveForcedZeros(A0, b0, c0.length) : {
    variables: Array.from({ length: c0.length }, (_, j) => j),
    rows: Array.from({ length: A0.length }, (_, i) => i),
    forcedZeroIndices: [],
  };
  const { variables, rows, forcedZeroIndices } = presolved;
  const result = lpMinReduced(
    rows.map((row) => variables.map((variable) => A0[row][variable])),
    rows.map((row) => b0[row]),
    variables.map((variable) => c0[variable]),
    options,
    canPresolve ? cache : undefined,
  );
  const mapIndices = (indices: number[]) => indices.map((variable) => variables[variable])
    .sort((left, right) => left - right);
  const x = result.x == null ? undefined : new Array<number>(c0.length).fill(0);
  if (x && result.x) variables.forEach((variable, index) => { x[variable] = result.x![index]; });
  const exactValues = options.certifyOptimalFace && options.retainExactPrimal && result.status === 'optimal'
    ? new Array<SourceRational | undefined>(c0.length) : undefined;
  if (exactValues) {
    for (const variable of forcedZeroIndices) exactValues[variable] = EXACT_ZERO;
    variables.forEach((variable, index) => { exactValues[variable] = result.exactValues?.[index]; });
  }
  return {
    ...result,
    ...(x ? { x } : {}),
    ...(exactValues ? { exactValues } : {}),
    ...(forcedZeroIndices.length ? { forcedZeroIndices } : {}),
    ...(result.certifiedZeroIndices ? { certifiedZeroIndices: mapIndices(result.certifiedZeroIndices) } : {}),
    ...(result.allPositiveReducedCostIndices ? {
      allPositiveReducedCostIndices: mapIndices(result.allPositiveReducedCostIndices),
    } : {}),
    ...(result.unverifiedVariableIndices ? {
      unverifiedVariableIndices: mapIndices(result.unverifiedVariableIndices),
    } : {}),
    ...(result.certificateIssues ? {
      certificateIssues: result.certificateIssues.map((issue) => ({ ...issue, variables: mapIndices(issue.variables) })),
    } : {}),
  };
}

function lpMinReduced(
  A0: number[][], b0: number[], c0: number[], options: LpMinOptions, cache?: PreparationCache,
): LpResult {
  if (cache?.state?.kind === 'failed') return { status: 'infeasible', value: NaN };
  const m = A0.length;
  const n = c0.length;
  if (m === 0) {
    if (!c0.every((v) => v >= -TOL)) return { status: 'unbounded', value: -Infinity };
    const complete = c0.every((v) => Number.isFinite(v) && v >= 0);
    const allPositiveIndices = c0.map((v, j) => Number.isFinite(v) && v > 0 ? j : -1).filter((j) => j >= 0);
    const thresholdedZeroIndices = c0.map((v, j) => Number.isFinite(v) && v > CERTIFIED_REDUCED_COST ? j : -1).filter((j) => j >= 0);
    return {
      status: 'optimal',
      value: 0,
      x: new Array<number>(n).fill(0),
      ...(!options.certifyOptimalFace ? {} : {
        certifiedZeroIndices: thresholdedZeroIndices,
        allPositiveReducedCostIndices: allPositiveIndices,
        optimalFaceCertificateComplete: complete,
        unverifiedVariableIndices: c0.flatMap((value, j) => Number.isFinite(value) && value >= 0 ? [] : [j]),
        certificateIssues: c0.flatMap((value, j): LpCertificateIssue[] => (
          Number.isFinite(value) && value >= 0 ? [] : [{
            reason: Number.isFinite(value) ? 'negative-reduced-cost' : 'non-finite', variables: [j],
          }]
        )),
        ...(options.retainExactPrimal ? {
          exactValues: c0.map((value) => Number.isFinite(value) && value >= 0 ? EXACT_ZERO : undefined),
        } : {}),
      }),
    };
  }
  // b ≥ 0（整行取反）。exact 后验读取同一组原始 double 方程，
  // 不把增量 tableau 的舍入结果当成证明。
  const A = A0.map((r) => r.slice());
  const b = b0.slice();
  for (let i = 0; i < m; i++) if (b[i] < 0) {
    b[i] = -b[i];
    for (let j = 0; j < n; j++) A[i][j] = -A[i][j];
  }
  const certifiedRhs = b.slice();

  const total = n + m; // 原变量 + 人工变量
  const T = A.map((r, i) => [
    ...r,
    ...Array.from({ length: m }, (_, k) => (k === i ? 1 : 0)),
  ]); // canonical: 人工列=I
  const recoveryTableau = A.map((r, i) => [
    ...r,
    ...Array.from({ length: m }, (_, k) => (k === i ? 1 : 0)),
  ]);
  const basis = Array.from({ length: m }, (_, i) => n + i);

  const leavingRow = (enter: number): number => {
    if (options.certifyOptimalFace) {
      let leave = -1;
      let best = Infinity;
      for (let i = 0; i < m; i++) if (T[i][enter] > TOL) {
        const ratio = b[i] / T[i][enter];
        if (ratio < best - 1e-12 || (Math.abs(ratio - best) < 1e-12
          && (leave === -1 || basis[i] < basis[leave]))) {
          best = ratio;
          leave = i;
        }
      }
      return leave;
    }
    // Ignore sub-tableau-tolerance positive fill-in when choosing a limiting
    // row; complete elimination can create such signs in columns that are zero
    // in the source model. Among real pivots, use the actual limiting ratio. A
    // fixed absolute "tie" in ratio space is dimensionally unsafe because its
    // equation-space effect grows with the pivot coefficient.
    let leave = -1;
    let best = Infinity;
    for (let i = 0; i < m; i++) {
      const coefficient = T[i][enter];
      if (!(coefficient > TOL) || !Number.isFinite(coefficient)) continue;
      const ratio = b[i] / coefficient;
      if (ratio < best || (ratio === best && (leave === -1 || basis[i] < basis[leave]))) {
        best = ratio;
        leave = i;
      }
    }
    return leave;
  };
  const pivot = (enter: number, leave: number) => {
    const piv = T[leave][enter];
    for (let j = 0; j < total; j++) T[leave][j] /= piv;
    b[leave] /= piv;
    for (let i = 0; i < m; i++) {
      if (i === leave) continue;
      const f = T[i][enter];
      // Every non-zero entry in the entering column must be eliminated.  An
      // absolute coefficient cutoff breaks the canonical tableau: a tiny
      // multiplier can still make a material contribution when the new basic
      // value is large (for example 1e-12 * 1e4 after a 1e9-scale pivot).
      // IEEE subtraction is cheap here and f - f * 1 also restores the pivot
      // column to an exact zero, so skipping small finite values buys no useful
      // stability.
      if (options.certifyOptimalFace ? Math.abs(f) > 1e-12 : f !== 0) {
        for (let j = 0; j < total; j++) T[i][j] -= f * T[leave][j];
        b[i] -= f * b[leave];
      }
    }
    basis[leave] = enter;
  };

  // Incremental pivots select the basis efficiently but can accumulate large
  // cancellation error in its basic values. Re-factor that selected basis
  // against one stable source system before further optimization or publishing.
  // This is numeric maintenance, not the optional exact product gate.
  const rebuildTableau = (rhs: number[]): boolean => {
    if (rhs.length !== m || rhs.some((value) => !Number.isFinite(value))) return false;
    const augmented = recoveryTableau.map((row, equation) => [
      ...basis.map((variable) => row[variable]),
      ...row,
      rhs[equation],
    ]);
    const width = m + total + 1;
    const pivotScales = augmented.map((row) => Math.max(...row.slice(0, m).map(Math.abs)));
    for (let column = 0; column < m; column++) {
      let pivotRow = column;
      for (let row = column + 1; row < m; row++) {
        const score = pivotScales[row] === 0 ? 0 : Math.abs(augmented[row][column]) / pivotScales[row];
        const bestScore = pivotScales[pivotRow] === 0
          ? 0 : Math.abs(augmented[pivotRow][column]) / pivotScales[pivotRow];
        if (score > bestScore || (score === bestScore && pivotScales[row] > pivotScales[pivotRow])) pivotRow = row;
      }
      const piv = augmented[pivotRow][column];
      if (piv === 0 || !Number.isFinite(piv)) return false;
      if (pivotRow !== column) {
        [augmented[column], augmented[pivotRow]] = [augmented[pivotRow], augmented[column]];
        [pivotScales[column], pivotScales[pivotRow]] = [pivotScales[pivotRow], pivotScales[column]];
      }
      const pivotValues = augmented[column];
      for (let j = 0; j < width; j++) pivotValues[j] /= piv;
      for (let row = 0; row < m; row++) {
        if (row === column) continue;
        const rowValues = augmented[row];
        const factor = rowValues[column];
        if (factor === 0) continue;
        // Distinct rows cannot alias. Keep every scalar multiply/subtract and
        // its visitation order unchanged, including zero and tiny entries;
        // only remove repeated row lookups and some loop-control overhead.
        let j = 0;
        for (; j + 3 < width; j += 4) {
          rowValues[j] -= factor * pivotValues[j];
          rowValues[j + 1] -= factor * pivotValues[j + 1];
          rowValues[j + 2] -= factor * pivotValues[j + 2];
          rowValues[j + 3] -= factor * pivotValues[j + 3];
        }
        for (; j < width; j++) rowValues[j] -= factor * pivotValues[j];
      }
    }
    const nextT = augmented.map((row) => row.slice(m, m + total));
    const nextB = augmented.map((row) => row[width - 1]);
    // Gauss-Jordan selects a stable basis, but a single solve can still have a
    // poor backward error when that basis spans very different magnitudes.
    // The artificial columns contain B^-1, so use them for a few bounded
    // iterative-refinement steps on the RHS. This is part of computing the
    // answer, not a post-result acceptance gate, and never rejects a previously
    // usable finite solution when refinement cannot improve it.
    const stableDot = (left: number[], right: number[]) => {
      let sum = 0;
      let compensation = 0;
      for (let index = 0; index < left.length; index++) {
        const product = left[index] * right[index];
        const next = sum + product;
        compensation += Math.abs(sum) >= Math.abs(product)
          ? (sum - next) + product
          : (product - next) + sum;
        sum = next;
      }
      return sum + compensation;
    };
    const basisMatrix = recoveryTableau.map((row) => basis.map((variable) => row[variable]));
    const inverse = nextT.map((row) => row.slice(n, n + m));
    const residualOf = (solution: number[]) => {
      const residual = new Array<number>(m);
      let score = 0;
      for (let equation = 0; equation < m; equation++) {
        const coefficients = basisMatrix[equation];
        // Reuse each product for the compensated dot and absolute sum, keeping
        // both additions in their original order. This avoids allocating a
        // temporary row and evaluating the same products twice per refinement.
        let sum = 0, compensation = 0, absoluteSum = 0;
        for (let column = 0; column < m; column++) {
          const product = coefficients[column] * solution[column];
          const next = sum + product;
          compensation += Math.abs(sum) >= Math.abs(product)
            ? (sum - next) + product
            : (product - next) + sum;
          sum = next;
          absoluteSum += Math.abs(product);
        }
        residual[equation] = rhs[equation] - (sum + compensation);
        const magnitude = Math.max(1, Math.abs(rhs[equation])
          + absoluteSum);
        score = Math.max(score, Math.abs(residual[equation]) / magnitude);
      }
      return { residual, score };
    };
    let currentResidual = residualOf(nextB);
    for (let iteration = 0; iteration < 3 && currentResidual.score > 0; iteration++) {
      const candidate = nextB.map((value, row) => value + stableDot(inverse[row], currentResidual.residual));
      if (candidate.some((value) => !Number.isFinite(value))) break;
      const candidateResidual = residualOf(candidate);
      if (!(candidateResidual.score < currentResidual.score)) break;
      for (let row = 0; row < m; row++) nextB[row] = candidate[row];
      currentResidual = candidateResidual;
    }
    if (nextT.some((row) => row.some((value) => !Number.isFinite(value)))
      || nextB.some((value) => !Number.isFinite(value))) return false;
    for (let row = 0; row < m; row++) {
      T[row] = nextT[row];
      b[row] = nextB[row];
    }
    return true;
  };

  // A ratio test is performed on the current tableau, but re-solving the
  // selected basis against the source equations can expose cancellation that
  // makes a newly basic variable materially negative. Such a basis is not a
  // valid simplex step. Keep the last feasible basis and let Bland's scan try
  // another candidate instead of baking the negative value into a nearby RHS.
  const pivotAndRefactor = (enter: number, leave: number, rhs: number[]): boolean => {
    const previousBasis = basis.slice();
    const previousB = b.slice();
    const previousT = T.map((row) => row.slice());
    pivot(enter, leave);
    if (rebuildTableau(rhs) && b.every((value) => value >= -FEASIBILITY_TOL)) return true;
    for (let row = 0; row < m; row++) {
      T[row] = previousT[row];
      b[row] = previousB[row];
      basis[row] = previousBasis[row];
    }
    return false;
  };

  // 在当前 basis 下跑单纯形至最优/无界。enterMax=入基列上限(阶段2 排除人工列)。返回 'optimal'|'unbounded'。
  const run = (cost: number[], enterMax: number, refactorRhs?: number[]): 'optimal' | 'unbounded' => {
    const visited = new Set([basis.join(',')]);
    for (;;) {
      let pivoted = false;
      for (let j = 0; j < enterMax; j++) {
        let rc = cost[j];
        for (let i = 0; i < m; i++) rc -= cost[basis[i]] * T[i][j];
        if (rc >= -1e-7) continue;
        const candidateLeave = leavingRow(j);
        if (candidateLeave === -1) {
          // `leavingRow` ignores very small positive coefficients for pivot
          // stability. Such a coefficient still bounds the mathematical ray;
          // only an actually non-positive column proves unboundedness.
          if (T.every((row) => row[j] <= 0)) return 'unbounded';
          continue;
        }
        const nextBasis = basis.slice();
        nextBasis[candidateLeave] = j;
        const key = nextBasis.join(',');
        if (visited.has(key)) continue;
        if (refactorRhs && !pivotAndRefactor(j, candidateLeave, refactorRhs)) {
          visited.add(key);
          continue;
        }
        if (!refactorRhs) pivot(j, candidateLeave);
        visited.add(key);
        pivoted = true;
        break; // Bland: 取第一个未循环且数值可行的改进列
      }
      if (!pivoted) return 'optimal';
    }
  };

  const reducedCost = (cost: number[], variable: number) => {
    let value = cost[variable];
    let magnitude = Math.abs(value);
    for (let i = 0; i < m; i++) {
      const term = cost[basis[i]] * T[i][variable];
      value -= term;
      magnitude += Math.abs(term);
    }
    return {
      value,
      // A cancellation-sized guard, rather than a tolerance scaled by the
      // largest unrelated coefficient in the LP.
      roundoff: 16 * Number.EPSILON * (m + 1) * magnitude,
    };
  };

  let effectiveRhs: number[];
  if (cache?.state?.kind === 'ready') {
    const saved = cache.state.snapshot;
    for (let row = 0; row < m; row++) {
      T[row] = saved.T[row].slice();
      b[row] = saved.b[row];
      basis[row] = saved.basis[row];
    }
    effectiveRhs = saved.effectiveRhs.slice();
  } else {
    // Only Phase-1 exits may populate this state. A failure after the original
    // objective is installed can depend on c and must never poison the session.
    const failPreparation = (): LpResult => {
      if (cache) cache.state = { kind: 'failed' };
      return { status: 'infeasible', value: NaN };
    };
    // 阶段 1:minimize Σ人工。可行 ⟺ 最优值 ≈ 0。
    const cost1 = new Array<number>(total).fill(0);
    for (let k = 0; k < m; k++) cost1[n + k] = 1;
    const phaseOneRhs = options.certifyOptimalFace ? undefined : certifiedRhs;
    run(cost1, total, phaseOneRhs);

    // `run` intentionally uses the historical 1e-7 objective threshold. Before
    // accepting a sub-micro Phase-1 residue, finish that objective down to its
    // own floating dot-product noise floor. Otherwise the nearby system chosen
    // below would depend on a coarse, non-minimal Phase-1 representative (for
    // example x=1 instead of x=0 behind a 1e-8 coefficient).
    const finishPhaseOneNumerically = () => {
      const visited = new Set([basis.join(',')]);
      for (;;) {
        const basic = new Set(basis);
        let pivoted = false;
        for (let j = 0; j < total; j++) {
          if (basic.has(j)) continue;
          const primary = reducedCost(cost1, j);
          if (primary.value >= -primary.roundoff) continue;
          const candidateLeave = leavingRow(j);
          if (candidateLeave === -1) continue;
          const nextBasis = basis.slice();
          nextBasis[candidateLeave] = j;
          const key = nextBasis.join(',');
          if (visited.has(key)) continue;
          if (phaseOneRhs && !pivotAndRefactor(j, candidateLeave, phaseOneRhs)) {
            visited.add(key);
            continue;
          }
          if (!phaseOneRhs) pivot(j, candidateLeave);
          visited.add(key);
          pivoted = true;
          break;
        }
        if (!pivoted) return;
      }
    };
    finishPhaseOneNumerically();

    // Evaluate the selected Phase-1 basis against the stable source equations.
    // Otherwise a tiny skipped/cancelled tableau tail can be mistaken for a real
    // artificial residual, or an inaccurate basic value can be baked into the
    // production nearby system below.
    if (!rebuildTableau(certifiedRhs)) {
      return failPreparation();
    }

    if (options.certifyOptimalFace) {
      let p1 = 0;
      for (let i = 0; i < m; i++) p1 += cost1[basis[i]] * b[i];
      if (p1 > FEASIBILITY_TOL) {
        return failPreparation();
      }
    } else {
      // Production accepts each artificial residual independently. At a large
      // RHS, 1e-6 can be smaller than a representable dot-product increment; the
      // local bound accounts only for arithmetic in that source equation, not an
      // unrelated global coefficient. Phase 1 has already been fully optimized
      // and refactored above, so this cannot hide a still-improving basis.
      for (let basisRow = 0; basisRow < m; basisRow++) if (basis[basisRow] >= n) {
        const equation = basis[basisRow] - n;
        const residual = Math.max(0, b[basisRow]);
        let magnitude = Math.abs(certifiedRhs[equation]);
        for (let row = 0; row < m; row++) {
          magnitude += Math.abs(recoveryTableau[equation][basis[row]] * b[row]);
        }
        const roundoff = 16 * Number.EPSILON * (m + 1) * magnitude;
        if (residual > FEASIBILITY_TOL + roundoff) {
          return failPreparation();
        }
      }
    }

    effectiveRhs = certifiedRhs.slice();

    // Numeric production mode deliberately accepts the configured physical
    // residual plus unavoidable local floating-point roundoff. While every
    // artificial column is still canonical, turn an accepted value into a
    // perturbation of its own RHS by setting that tableau value to zero.
    // Subsequent pivots then solve one fixed nearby system, so the residue cannot
    // be divided by a tiny coefficient or propagated through a large coupled
    // coefficient. Exact test mode retains the source RHS for certification.
    if (!options.certifyOptimalFace) {
      for (let row = 0; row < m; row++) if (basis[row] >= n) b[row] = 0;
      effectiveRhs = recoveryTableau.map((row) => basis.reduce(
        (sum, variable, basisRow) => sum + row[variable] * b[basisRow],
        0,
      ));
    }

    // Artificial variables are now exactly zero in the numeric nearby system;
    // exact mode follows the original cleanup and lets certification inspect the
    // unmodified RHS. In both cases they must leave the basis before Phase 2.
    for (let i = 0; i < m; i++) {
      if (basis[i] < n) continue; // 已是原变量
      let j = -1;
      if (options.certifyOptimalFace) {
        for (let jj = 0; jj < n; jj++) if (Math.abs(T[i][jj]) > 1e-9) { j = jj; break; }
      } else {
        const basic = new Set(basis);
        // Preserve Bland order among stable pivots. Only if the row has no
        // stable nonbasic coefficient may a strongest tiny coefficient remove
        // the artificial; leaving it basic would let Phase 2 violate the fixed
        // nearby equality and can turn a bounded problem into a false ray.
        for (let jj = 0; jj < n; jj++) if (!basic.has(jj) && Number.isFinite(T[i][jj])
          && Math.abs(T[i][jj]) > TOL) { j = jj; break; }
        if (j === -1) for (let jj = 0; jj < n; jj++) if (!basic.has(jj) && T[i][jj] !== 0
          && Number.isFinite(T[i][jj]) && (j === -1 || Math.abs(T[i][jj]) > Math.abs(T[i][j]))) j = jj;
      }
      if (j === -1) continue; // 冗余约束(原变量系数全 0,b[i]≈0)→ 留着不动
      pivot(j, i);
    }
    if (options.certifyOptimalFace && !rebuildTableau(effectiveRhs)) {
      return failPreparation();
    }

    if (cache) cache.state = {
      kind: 'ready',
      snapshot: {
        T: T.map((row) => row.slice()),
        b: b.slice(),
        basis: basis.slice(),
        effectiveRhs: effectiveRhs.slice(),
      },
    };
  }

  // 阶段 2:minimize c·x(入基只在原变量,人工列冻结在 0)
  const cost2 = [...c0, ...new Array<number>(m).fill(0)];
  const phaseTwo = run(cost2, n);
  if (phaseTwo === 'unbounded') return { status: 'unbounded', value: -Infinity };

  // 数值优化精度与最终显示的 1e-7 RC 阈值是两回事。快速探针和完整求解共享
  // 有界收尾，避免前者留下微负 RC 的旧顶点、后者才改变代表点。exact 认证仍
  // 检查原始目标，并且不会因为收尾采用较细阈值就把近同优自由度宣称为确定。
  let refinementPivots = 0;
  const visitedBases = new Set([basis.join(',')]);
  const refine = (enter: number, exactLeave?: number): 'pivoted' | 'blocked' | 'unbounded' => {
    if (refinementPivots >= MAX_REFINEMENT_PIVOTS) return 'blocked';
    const leave = exactLeave ?? leavingRow(enter);
    if (leave === -1) return exactLeave == null && T.every((row) => row[enter] <= 0)
      ? 'unbounded'
      : 'blocked';
    if (exactLeave != null && (!Number.isFinite(T[leave][enter]) || T[leave][enter] >= -TOL)) return 'blocked';
    const nextBasis = basis.slice();
    nextBasis[leave] = enter;
    const key = nextBasis.join(',');
    if (visitedBases.has(key)) return 'blocked';
    visitedBases.add(key);
    refinementPivots++;
    pivot(enter, leave);
    return 'pivoted';
  };
  const refineNumerically = (): 'optimal' | 'unbounded' => {
    while (refinementPivots < MAX_REFINEMENT_PIVOTS) {
      const basic = new Set(basis);
      let enter = -1;
      for (let j = 0; j < n; j++) {
        if (basic.has(j)) continue;
        const { value: rc, roundoff } = reducedCost(cost2, j);
        // 只筛掉本次点积量级上的舍入噪声，不用整个 LP 的最大成本做全局归一化。
        // 这不是证书；难以分辨的符号仍交给后面的 exact 验证和有界修复。
        if (rc < -roundoff) { enter = j; break; }
      }
      if (enter === -1) return 'optimal';
      const outcome = refine(enter);
      if (outcome === 'unbounded') return 'unbounded';
      if (outcome === 'blocked') return 'optimal';
    }
    return 'optimal';
  };
  if (refineNumerically() === 'unbounded') return { status: 'unbounded', value: -Infinity };
  // 所有独立块和证书指导的重试共享一次 BigInt 运算预算。负 RC 换基要求
  // exact primal 可行；负 basic 换基要求 exact dual 可行。每次仍重新验证原始 A/b/c。
  const certificateBudget: ExactCertificateBudget = { operations: 0 };
  const acceptedComponents = new Map<string, ComponentCertificate>();
  let certificate = options.certifyOptimalFace
    ? certifyZeroReducedCosts(A, certifiedRhs, c0, basis, certificateBudget, acceptedComponents, options.retainExactPrimal === true)
    : undefined;
  while (certificate && (certificate.primalRepairs.length || certificate.repairVariables.length)
    && refinementPivots < MAX_REFINEMENT_PIVOTS) {
    if (certificateBudget.exhausted) break;
    if (certificate.primalRepairs.length) {
      const repair = certificate.primalRepairs[0];
      if (refine(repair.enter, repair.leave) !== 'pivoted') break;
      // Other basic values may still be negative. Certify again before any
      // primal-simplex refinement, whose ratio test requires primal feasibility.
    } else {
      if (refine(certificate.repairVariables[0]) !== 'pivoted') break;
      if (refineNumerically() === 'unbounded') return { status: 'unbounded', value: -Infinity };
    }
    certificate = certifyZeroReducedCosts(A, certifiedRhs, c0, basis, certificateBudget, acceptedComponents, options.retainExactPrimal === true);
  }
  if (certificate && (certificate.primalRepairs.length || certificate.repairVariables.length)
    && refinementPivots >= MAX_REFINEMENT_PIVOTS) {
    const primalRepairVariables = new Set(certificate.primalRepairs.map((repair) => repair.enter));
    certificate.issues = certificate.issues.map((issue) => issue.reason === 'negative-reduced-cost'
      || (issue.reason === 'primal-infeasible' && issue.variables.some((variable) => primalRepairVariables.has(variable)))
      ? { ...issue, reason: 'repair-budget' }
      : issue);
  }

  if (options.certifyOptimalFace) {
    if (!rebuildTableau(effectiveRhs)) {
      return { status: 'infeasible', value: NaN };
    }
  } else {
    // Prefer the original source RHS when the selected optimal basis remains
    // genuinely non-negative there. Reduced costs do not depend on the RHS, so
    // the same basis is still optimal and this removes a Phase-1 perturbation
    // that was needed only for a nearby-infeasible input. A materially negative
    // source basic means the configured tolerance really was needed; in that
    // case solve the already chosen nearby system instead. Neither refactor is
    // allowed to turn a usable numeric answer into a product-level rejection.
    const previousB = b.slice();
    const previousT = T.map((row) => row.slice());
    const sourceBasisFeasible = rebuildTableau(certifiedRhs) && b.every((value, row) => (
      // Even a tiny negative basic can be multiplied by a huge coefficient in
      // another equation. Only an actually non-negative original-variable
      // basis may replace the nearby system selected by Phase 1.
      basis[row] < n ? value >= 0 : Math.abs(value) <= 1e-12
    ));
    if (!sourceBasisFeasible) {
      for (let row = 0; row < m; row++) {
        T[row] = previousT[row];
        b[row] = previousB[row];
      }
      if (!rebuildTableau(effectiveRhs) || b.some((value) => value < -FEASIBILITY_TOL)) {
        for (let row = 0; row < m; row++) {
          T[row] = previousT[row];
          b[row] = previousB[row];
        }
      }
    }
  }

  let value = 0;
  const x = new Array<number>(n).fill(0);
  for (let i = 0; i < m; i++) if (basis[i] < n) {
    // Ratio-test pivots preserve nonnegativity. Clamp only floating-point tails;
    // the production path no longer creates scale-amplified negative basics by
    // forcing accepted-residual artificials out of the basis.
    const basicValue = !options.certifyOptimalFace && b[i] <= 0 ? 0 : b[i];
    value += c0[basis[i]] * basicValue;
    x[basis[i]] = basicValue;
  }
  return {
    status: 'optimal',
    value,
    x,
    ...(certificate == null ? {} : {
      certifiedZeroIndices: certificate.thresholdedZeroIndices,
      allPositiveReducedCostIndices: certificate.allPositiveIndices,
      optimalFaceCertificateComplete: certificate.complete,
      unverifiedVariableIndices: certificate.unverifiedVariableIndices,
      certificateIssues: certificate.issues,
      ...(certificate.exactValues ? { exactValues: certificate.exactValues } : {}),
    }),
  };
}

/** maximize c·x s.t. A·x=b, 前 nScaleVars 个变量 ≥0、其余自由。返回最大值(无界→Infinity、不可行→null)。
 *  自由变量经 x=x⁺−x⁻ 拆分后转交 lpMin。 */
export function lpMaxMixed(A: number[][], b: number[], c: number[], nScaleVars: number, nVars: number): number | null {
  const split = (row: number[]) => [...row.slice(0, nScaleVars), ...row.slice(nScaleVars).flatMap((v) => [v, -v])];
  const A2 = A.map(split);
  const cMin = split(c).map((v) => -v); // minimize −c·x
  const r = lpMin(A2, b, cMin);
  if (r.status === 'infeasible') return null;
  if (r.status === 'unbounded') return Infinity;
  return -r.value;
}

/** 区间:over {t∈R^k : P·t ≥ q}(t 自由),求 g·t 的 [min, max]。无界 → ±Infinity;空集 → null。
 *  t 自由经 t=t⁺−t⁻ 拆分;≥ 约束加剩余变量化等式。 */
export function lpRangeFree(g: number[], P: number[][], q: number[]): { min: number; max: number } | null {
  const k = g.length;
  const m = q.length;
  // 标准形变量: t⁺(k), t⁻(k), 剩余 s(m)。 约束: P t⁺ − P t⁻ − s = q
  const A = q.map((_, i) => [...P[i], ...P[i].map((v) => -v), ...Array.from({ length: m }, (_, j) => (j === i ? -1 : 0))]);
  const cMin = [...g, ...g.map((v) => -v), ...new Array<number>(m).fill(0)];
  const lo = lpMin(A, q, cMin);
  if (lo.status === 'infeasible') return null;
  const hi = lpMin(A, q, cMin.map((v) => -v)); // maximize g·t = −minimize(−g·t)
  return {
    min: lo.status === 'unbounded' ? -Infinity : lo.value,
    max: hi.status === 'unbounded' ? Infinity : -hi.value,
  };
}
