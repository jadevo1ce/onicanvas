import { createNumericProbeSession } from './numericProbeBackend';
import { nativeIntegerProposal } from './nativeIntegerBackend';
// ============================================================================
// 线性求解器原型 —— 计算图重构(见记忆 oni-solver-redesign)的地基验证。
//
// 思路:把整张二分图(物质 ↔ 驱动)写成线性方程组 A·x = b,一次全局求解:
//   - 变量 x = 各配方规模(每单位台数) + 各边界的外部流
//   - 方程 = 每个物质的物料平衡 + 用户钉的固定值
// 解的「形状」直接给三态:
//   - 确定   : 唯一解 → 实数
//   - 欠定   : 零空间非平凡 → 落在自由方向上的边 = 虚线(逐边判定)
//   - 冲突   : 无解(方程不一致) → 报矛盾
// 「逐边判定」= 某条边的流量(一个线性泛函)对整个零空间正交 → 确定,否则自由。
//   ⚠️ 不能用「连到自由拆分节点就画虚线」的粗暴判据;必须逐量对零空间正交判。
//
// 本文件零依赖(不碰 React/store),便于独立验证;验证通过后再包进 store.solveGraph。
// ============================================================================
import { lpRangeFree, lpMaxMixed, lpMin, lpForcedZeroIndices, createLpQuerySession, createLpStageSession } from './lp';
import type { IndeterminateReason } from './determination';
import { serialSpillObjectives } from './serial-spill';
import { legacyBoundaryFlowMaterials } from './source-encoding';
import { integerizeSourceEquation, type SourceRational } from '../calculation/integration/sourceRational';
import { compileSourceBoundary, type SourceBoundaryEncoding } from '../calculation/integration/sourceBoundary';
import { buildBreakpointCutPlan, type BreakpointSupplyGroup } from './breakpoint-cut';
import { planBreakpointSupplies } from './breakpoint-supply-planning';
import { deriveBreakpointResidualPlan } from './breakpoint-residual';
import { withMaterialSurplusBalances } from './material-surplus';
import { addRational, multiplyRational, rationalFromNumber } from '../explain/core/rational';

const TOL = 1e-7; // 主元/一致性容差
const DOT_TOL = 1e-6; // 判定泛函是否对零空间正交的容差

export type Mat = string;

/** 配方:每单位规模对各物质的带符号速率(+产出 / −消耗)。 */
export interface Recipe {
  id: string;
  rates: Record<Mat, number>;
  /** 可重放的源公式系数；仅完整有来源的守恒行可用它保留单位换算的精确比例。 */
  exactRates?: Readonly<Record<Mat, SourceRational>>;
  /** 显式平衡断点的原始双向端口速率；rates 仍是守恒使用的净额，两个 gross 值均非负。 */
  materialFlows?: Record<Mat, { input: number; output: number }>;
  /** 配方优先级 1-9(仅非默认 5):同驱动多配方时,高优先配方先吃满规模,残余溢出到低优先(字典序)。 */
  priority?: number;
}

/** 驱动节点:跑 1+ 条配方(各一个规模变量);
 *  fixedCount 钉死「总规模」(各配方规模之和,对应该节点的总台数)。 */
export interface DriverNode {
  id: string;
  recipes: Recipe[];
  fixedCount?: number;
  /** fixedCount 的来源。省略表示用户固定；整数求解 diving 产生的临时固定值必须标成 solver。 */
  fixedCountOrigin?: 'user' | 'solver';
  /** 每条(驱动 ↔ 物质)边的优先级 1-9(仅存非默认 5 的)。高优先先吃满,残余落低优先(字典序)。 */
  edgePriority?: Record<Mat, number>;
  /** 不可为小数的离散驱动。新版 min/max 求解里:目标=最小化这些 discrete 驱动的总台数。 */
  discrete?: boolean;
  /** 模型本身的物理容量：总规模 ≤ capCount；不作为用户可切换的运行模式。 */
  capCount?: number;
}

/** 边界:挂在物质上的外部流变量(带符号净输入:+喂入 / −取出)。
 *  物质若没有边界 → 不引入外部流变量 → 硬约束 net=0(必须图内自洽)。 */
export interface Boundary {
  /** Explicit material stock handling; missing preserves the legacy calculation. */
  surplusPolicy?: 'hold' | 'all';
  material: Mat;
  /** 平衡断点：分开供需规划并结算净余缺；显式方向和供给上限仍是硬约束。 */
  balanceBreakpoint?: boolean;
  /** 断点允许结算缺口，但先最小化净外补，再利用继承的供给；显式供给上限不使用此目标。 */
  minimizeImport?: boolean;
  /** 外部最多可输入多少。仅设置本字段是普通上限，不会主动拉动计算图。 */
  maxImport?: number;
  /** 在 maxImport 范围内，把实际输入作为严格词典序目标尽量用满。 */
  maximizeImport?: boolean;
  /** 外部至少要输出多少。 */
  minExport?: number;
  /** @deprecated 兼容旧调用：正数=maxImport，负数=-minExport。 */
  fixedValue?: number;
  /** 原单位输入的完整来源：正数对应 maxImport，负数对应 -minExport；缺省保留原浮点边界。 */
  exactLimit?: SourceRational;
  /** ext 在目标里的权重(默认 EPS),作用于**外排**(extN/盈余流出)。中间物的取整排放口设「软惩罚」
   *  (≫ 内部走线的 ε、≪ 一台离散的代价)→ LP 优先把盈余顺转化器流到叶子输出口,只在结构无处可去时从这排。 */
  penalty?: number;
  /** **进口**(extP/外部补入)的权重,默认=penalty。取整排放口设很高(≫ 一台离散)→ LP 宁可多建产者也不进口
   *  中间物(否则会图省事进口来躲开建动植物);但仍是自由口(无 fixedValue 钉死)→ 不引入会绊住单纯形的等式 pin。 */
  penaltyIn?: number;
  /** 该开口作为「物质的源」(进口)的优先级 1-9(默认 5)。与该物质的内部产者一起竞争:高优先先满足需求,
   *  低优先(如调低的进口)被惩罚 → 偏好高优先源(可撬动台数:进口调低 → 多建内部产者自给)。见 edgePriority。 */
  importPriority?: number;
  /** 该开口作为「物质的汇」(外排)的优先级 1-9(默认 5)。输出平衡断点和求解器余量口设为低优先，先供图内消费者。 */
  exportPriority?: number;
  /** @deprecated 兼容旧图：同时作为进口与外排优先级。 */
  priority?: number;
  /** **只排不进**(硬):进口 extP 上限=0 → 只能排盈余、不能进口补缺。需求超过供给即**不可行→冲突**(非软惩罚)。
   *  严格单向边界用它:禁止进口,缺口即不可行。 */
  exportOnly?: boolean;
  /** **只进不排**(硬):外排 extN 上限=0 → 只能进口补缺、不能吸收盈余。外部输入口方向反了即冲突。 */
  importOnly?: boolean;
  /** 单向约束来自玩家设置、模型规则，还是整数求解器为吸收余量临时加入。 */
  directionOrigin?: 'user' | 'model' | 'solver';
}

export interface Graph {
  drivers: DriverNode[];
  boundaries: Boundary[];
  /** Internal model ledgers that must never acquire an external or automatic surplus boundary. */
  strictClosedMaterials?: readonly Mat[];
  /** Visible all-processing nodes, including those compiled directly as closed rows. */
  mustProcessMaterials?: readonly Mat[];
  /** 求解器内部的供给利用目标，不是用户输入，也不增加外补资格。空数组表示已经完成规划。 */
  breakpointSupplies?: readonly BreakpointSupplyTarget[];
  /** 规划阶段需要在完整最优面上认证的供给总量，不能用单个代表解代替。 */
  breakpointSupplyQueries?: readonly BreakpointSupplyGroup[];
  /** 某层供给未获认证时必须保持待求，不能丢掉该层目标后发布另一套确定结果。 */
  breakpointSupplyFailures?: readonly BreakpointSupplyGroup[];
  /** 线上范围求解失败时使用同一可行主解的保守供给值；保留数值但不得宣称唯一。 */
  breakpointSupplyNumericFallbacks?: readonly BreakpointSupplyGroup[];
}

interface BreakpointSupplyTarget extends BreakpointSupplyGroup {
  target: number;
  certain: boolean;
  exactTarget?: SourceRational;
}

interface BreakpointSupplyFlow {
  id: string;
  value: number;
  determined: boolean;
  range?: { min: number; max: number };
  indeterminateReason?: IndeterminateReason;
  exactValue?: SourceRational;
}

function grossMaterialRate(recipe: Recipe, material: Mat, direction: 'input' | 'output'): number {
  const gross = recipe.materialFlows?.[material];
  if (gross) return gross[direction];
  const rate = recipe.rates[material] ?? 0;
  return Math.max(0, direction === 'input' ? -rate : rate);
}

function assertStrictClosedMaterials(g: Graph): void {
  if (!g.strictClosedMaterials?.length) return;
  const closed = new Set(g.strictClosedMaterials);
  const invalid = g.boundaries.find((boundary) => closed.has(boundary.material));
  if (invalid) throw new Error(`Strictly closed material cannot have an external boundary: ${invalid.material}`);
}

/** min/max 核使用的统一带符号界：正数=输入上限，负数=输出下限。 */
function boundaryLimit(boundary: Boundary): number | undefined {
  if (boundary.maxImport != null) return Math.max(0, boundary.maxImport);
  if (boundary.minExport != null) return -Math.max(0, boundary.minExport);
  return boundary.fixedValue;
}

// ----------------------------------------------------------------------------
// 线性代数:高斯-约当消元(RREF),解 A·x=b,给出 一致性 / 特解 / 零空间基
// ----------------------------------------------------------------------------

/** 原地化简增广矩阵 M(每行 nVars 个变量列 + 末列 b)。返回各主元行的主元列(长度=秩)。 */
function rref(M: number[][], nVars: number): number[] {
  const rows = M.length;
  const pivots: number[] = [];
  let r = 0;
  for (let c = 0; c < nVars && r < rows; c++) {
    // 该列 r..rows 选绝对值最大者作主元(数值稳定)
    let piv = r;
    let max = Math.abs(M[r][c]);
    for (let i = r + 1; i < rows; i++) {
      const v = Math.abs(M[i][c]);
      if (v > max) { max = v; piv = i; }
    }
    if (max < TOL) continue; // 此列无主元 → 自由变量
    [M[r], M[piv]] = [M[piv], M[r]];
    const pv = M[r][c];
    for (let j = 0; j < M[r].length; j++) M[r][j] /= pv;
    for (let i = 0; i < rows; i++) {
      if (i === r) continue;
      const f = M[i][c];
      if (Math.abs(f) < TOL) continue;
      for (let j = 0; j < M[i].length; j++) M[i][j] -= f * M[r][j];
    }
    pivots[r] = c;
    r++;
  }
  return pivots;
}

export interface LinSol {
  consistent: boolean;    // false = 无解(冲突)
  particular: number[];   // 一个特解(自由变量取 0);长度 nVars
  nullspace: number[][];  // 零空间基,每个向量长度 nVars
}

/** 解 A·x = b。A: rows×nVars, b: rows。 */
export function solveLinear(A: number[][], b: number[], nVars: number): LinSol {
  const rows = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  const pivots = rref(M, nVars);
  const rank = pivots.length;

  // 一致性:任一行变量部分全 0 但 b≠0 → 无解
  let consistent = true;
  for (let i = 0; i < rows; i++) {
    let allZero = true;
    for (let j = 0; j < nVars; j++) if (Math.abs(M[i][j]) > TOL) { allZero = false; break; }
    if (allZero && Math.abs(M[i][nVars]) > TOL) { consistent = false; break; }
  }

  const pivotCols = new Set(pivots);
  const particular = new Array<number>(nVars).fill(0);
  for (let i = 0; i < rank; i++) particular[pivots[i]] = M[i][nVars];

  // 每个自由列 → 一个零空间基向量:该列=1,主元列= -它在该自由列的系数
  const nullspace: number[][] = [];
  for (let c = 0; c < nVars; c++) {
    if (pivotCols.has(c)) continue;
    const v = new Array<number>(nVars).fill(0);
    v[c] = 1;
    for (let i = 0; i < rank; i++) v[pivots[i]] = -M[i][c];
    nullspace.push(v);
  }
  return { consistent, particular, nullspace };
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** 线性泛函 c·x 是否在整个解集上恒定 ⟺ c 对零空间每个基向量正交。 */
function isDetermined(coeffs: number[], nullspace: number[][]): boolean {
  return nullspace.every((v) => Math.abs(dot(coeffs, v)) < DOT_TOL);
}

// ----------------------------------------------------------------------------
// 图 → 线性系统 → 结果(逐边确定/自由)
// ----------------------------------------------------------------------------

export type SolveStatus = 'determined' | 'underdetermined' | 'conflict';

export interface EdgeResult {
  driver: string;
  material: Mat;
  dir: 'in' | 'out'; // 相对驱动:消耗=in,产出=out
  value: number;     // 该聚合边流量(特解上的绝对值)
  determined: boolean;
  indeterminateReason?: IndeterminateReason;
  /** 欠定边的可行幅值区间(非负约束下 min/max);max=Infinity 表示无上界。determined 时不给。 */
  range?: { min: number; max: number };
  /** 断点的两侧总流量，在同一最优面上分别认证；净额确定不代表两侧都确定。 */
  materialFlow?: {
    input: { value: number; determined: boolean; indeterminateReason?: IndeterminateReason; range?: { min: number; max: number } };
    output: { value: number; determined: boolean; indeterminateReason?: IndeterminateReason; range?: { min: number; max: number } };
  };
}
export interface ScaleResult {
  driver: string;
  recipe: string;
  value: number;
  determined: boolean;
  indeterminateReason?: IndeterminateReason;
  range?: { min: number; max: number };
}
export interface ExternalResult {
  material: Mat;
  value: number;
  determined: boolean;
  fixed: boolean;
  indeterminateReason?: IndeterminateReason;
  /** 当前连续 LP 词典序最优面上的带符号净外部流区间（正=输入，负=输出）。
   *  整数求解物化台数后，该区间只覆盖所选整数台数组合内的连续面。 */
  range?: { min: number; max: number };
}

type ConflictSrc = { kind: 'driver' | 'boundary'; id: string };
export type SolverConflictPhase = 'continuous' | 'integer-rounding';
export type SolverConstraintRef =
  | {
      id: string;
      kind: 'fixed-process-count';
      driverId: string;
      value: number;
      origin: 'user';
    }
  | {
      id: string;
      kind: 'derived-integer-count';
      driverId: string;
      value: number;
      origin: 'solver';
    }
  | {
      id: string;
      kind: 'process-capacity';
      driverId: string;
      value: number;
      origin: 'user';
    }
  | {
      id: string;
      kind: 'fixed-boundary';
      material: Mat;
      value: number;
      origin: 'user';
    }
  | {
      id: string;
      kind: 'boundary-direction';
      material: Mat;
      direction: 'import-only' | 'export-only';
      origin: 'user' | 'model' | 'solver';
    };

export interface SolveResult {
  materialSurplusIssues?: Array<{
    material: Mat;
    reason: 'must-use-conflict';
    relatedDriverIds?: string[];
  }>;
  materialSurplusBalances?: Array<{
    material: Mat;
    policy: 'hold' | 'all';
    requestedExport: number;
    actualExport: number;
    actualImport: number;
    surplus: number;
    determined: boolean;
  }>;
  status: SolveStatus;
  edges: EdgeResult[];
  scales: ScaleResult[];
  externals: ExternalResult[];
  /** 仅供断点目标规划使用；数值及范围来自完整最优面的联合投影。 */
  breakpointSupplyFlows?: BreakpointSupplyFlow[];
  /** Numeric certification is separate from feasibility and genuine multiple solutions. */
  verification?: {
    complete: boolean;
    issues: Array<{ reason: string; driverIds: string[]; materialIds: Mat[] }>;
  };
  /** 冲突详情：连续阶段返回最小核心(IIS)；整数阶段返回保守的相关离散驱动与硬边界集合。 */
  conflict?: {
    driverIds: string[];
    materialIds: string[];
    phase?: SolverConflictPhase;
    constraints?: SolverConstraintRef[];
  };
  /** 整数分支搜索的完成状态。预算耗尽时结果保持可见但标为未完成，绝不伪装成冲突。 */
  integerSearch?: {
    complete: boolean;
    exploredNodes: number;
    nodeBudget: number;
    reason?: 'node-budget';
  };
}

type DriverSearchBound = Readonly<{ min?: number; max?: number }>;
type ActivityDomain = {
  A: number[][];
  b: number[];
  n: number;
  indices: ReadonlyMap<string, number>;
  externalInputs: ReadonlyMap<Mat, number>;
};

/** Prove unused import mouths impossible even outside the selected integer
 * representative. The continuous relaxation includes every legal spill outlet
 * and only locks the achieved minimum import budget, so a zero bound is valid
 * for all co-optimal integer plans. Unproved candidates remain ambiguous. */
export function certifyZeroBreakpointImports(
  graph: Graph, result: SolveResult, candidates: readonly Mat[], maxQueries = 8,
): ReadonlySet<Mat> {
  const zero = new Set<Mat>();
  if (!candidates.length || !fitsCycleActivityProbeBudget(graph)) return zero;
  const minimized = new Set(graph.boundaries.filter(boundary => boundary.minimizeImport).map(boundary => boundary.material));
  const total = result.externals.reduce((sum, external) => sum
    + (minimized.has(external.material) ? Math.max(0, external.value) : 0), 0);
  if (!Number.isFinite(total)) return zero;
  const closed = new Set([...(graph.strictClosedMaterials ?? []), ...(graph.mustProcessMaterials ?? [])]);
  const existing = new Set(graph.boundaries.map(boundary => boundary.material));
  const vents = new Set<Mat>();
  for (const driver of graph.drivers) for (const recipe of driver.recipes) {
    for (const [material, rate] of Object.entries(recipe.rates)) {
      if (rate > 0 && !existing.has(material) && !closed.has(material)) vents.add(material);
    }
  }
  const relaxation: Graph = { ...graph, breakpointSupplies: [], boundaries: [
    ...graph.boundaries,
    ...[...vents].map(material => ({ material, exportOnly: true })),
  ] };
  try { solveMinMaxCore(relaxation, { exactVerification: false,
    inspectActivityDomain: ({ A, b, n, externalInputs }) => {
      if (A.length > 320 || n > 512) return;
      const budget = new Array<number>(n + 1).fill(0);
      for (const material of minimized) {
        const index = externalInputs.get(material);
        if (index != null) budget[index] = 1;
      }
      budget[n] = 1;
      const rows = [...A.map(row => [...row, 0]), budget];
      const rhs = [...b, total + Math.max(1e-10, total * 1e-10)];
      for (const material of [...candidates].sort().slice(0, maxQueries)) {
        const index = externalInputs.get(material);
        if (index == null) continue;
        const cost = new Array<number>(n + 1).fill(0);
        cost[index] = -1;
        const bound = lpMin(rows, rhs, cost);
        if (bound.status === 'optimal' && bound.x && bound.x[index] <= TOL) zero.add(material);
      }
    },
  }); } catch { /* A failed proof cannot turn a possibly valid import into zero. */ }
  return zero;
}

export type CycleActivityProbe = 'zero-only' | 'positive' | 'unknown';

export function fitsCycleActivityProbeBudget(graph: Graph): boolean {
  let columns = 0;
  const materials = new Set(graph.boundaries.map(boundary => boundary.material));
  if (materials.size > 160) return false;
  for (const driver of graph.drivers) for (const recipe of driver.recipes) {
    if (++columns > 256) return false;
    for (const material of Object.keys(recipe.rates)) {
      materials.add(material);
      if (materials.size > 160) return false;
    }
  }
  return true;
}

/** A bounded, objective-independent feasibility query. The graph must contain the
 * actual permitted surplus outlets, without search-selected integer counts. */
export function probeCycleActivity(graph: Graph, driverIds: readonly string[], integerBudget = 16): CycleActivityProbe {
  if (!fitsCycleActivityProbeBudget(graph)) return 'unknown';
  let outcome: CycleActivityProbe = 'unknown';
  try { solveMinMaxCore(graph, { exactVerification: false, inspectActivityDomain: ({ A, b, n, indices }) => {
    if (A.length > 160 || n > 256) return;
    const selected = new Set(driverIds);
    const columns = graph.drivers.filter(driver => selected.has(driver.id))
      .flatMap(driver => driver.recipes.map((_, index) => indices.get(`${driver.id}#${index}`)!));
    if (!columns.length) return;
    const c = new Array<number>(n).fill(0);
    for (const index of columns) c[index] = -1;
    const result = lpMin(A, b, c, { certifyOptimalFace: true, retainExactPrimal: true });
    if (result.status !== 'optimal' || result.optimalFaceCertificateComplete !== true || !result.x) return;
    const zeroBound = (result: ReturnType<typeof lpMin>) => result.status === 'optimal'
      && result.optimalFaceCertificateComplete === true
      && columns.every(index => result.exactValues?.[index]?.numerator === '0');
    // An exact zero upper bound plus non-negative scales proves zero activity
    // for every feasible point, including every integer point.
    if (zeroBound(result)) { outcome = 'zero-only'; return; }
    const groups = graph.drivers.filter(driver => driver.discrete && driver.fixedCount == null)
      .map(driver => driver.recipes.map((_, index) => indices.get(`${driver.id}#${index}`)!));
    const cycleGroups = graph.drivers.filter(driver => selected.has(driver.id) && driver.discrete && driver.fixedCount == null)
      .map(driver => driver.recipes.map((_, index) => indices.get(`${driver.id}#${index}`)!));
    if (!groups.length) { outcome = 'positive'; return; }
    const integral = groups.every(group => {
      let sum: SourceRational = { numerator: '0', denominator: '1' };
      for (const index of group) {
        const value = result.exactValues?.[index];
        if (!value) return false;
        const next = addRational(sum, value);
        if (!next) return false;
        sum = next;
      }
      return BigInt(sum.numerator) % BigInt(sum.denominator) === 0n;
    });
    if (integral) { outcome = 'positive'; return; }
    if (!cycleGroups.length || integerBudget <= 0) return;
    const ci = new Array<number>(n).fill(0);
    for (const group of cycleGroups) for (const index of group) ci[index] = -1;
    try {
      const native = nativeIntegerProposal(() => createNumericProbeSession(lpMin, groups)(A, b, ci), integerBudget);
      if (!native || native.result.status !== 'optimal' || !native.result.x) return;
      if (native.result.value < -0.5) { outcome = 'positive'; return; }
      if (native.result.value !== 0) return;
      // A zero integer upper bound fixes these integer sums to zero. Relaxing
      // other integers afterwards is safe for proving the continuous remainder.
      const zeroRows = cycleGroups.map(group => {
        const row = new Array<number>(n).fill(0);
        for (const index of group) row[index] = 1;
        return row;
      });
      if (zeroBound(lpMin([...A, ...zeroRows], [...b, ...zeroRows.map(() => 0)], c,
        { certifyOptimalFace: true, retainExactPrimal: true }))) outcome = 'zero-only';
    } catch { /* An interrupted or unproved diagnostic never becomes a graph error. */ }
  } }); } catch { return 'unknown'; }
  return outcome;
}
type LexicographicObjective = Readonly<{
  breakpointImport: number;
  demandExcess: number;
  materialEntities: number;
  materialActivity: number;
  residualExport: number;
  fairSupply: number;
  totalSupply: number;
  reference: number;
  sourcePriority: number;
  sinkPriority: number;
  main: number;
}>;
const LEXICOGRAPHIC_OBJECTIVE = Symbol('solver.lexicographicObjective');
type SolveResultWithObjective = SolveResult & {
  [LEXICOGRAPHIC_OBJECTIVE]?: LexicographicObjective;
};

export function solve(g: Graph): SolveResult {
  assertStrictClosedMaterials(g);
  // 1) 变量表:各配方规模 + 各边界外部流
  const scaleIndex = new Map<string, number>(); // `${driver}#${ri}` → var idx
  let nVars = 0;
  for (const d of g.drivers) d.recipes.forEach((_, ri) => scaleIndex.set(`${d.id}#${ri}`, nVars++));
  const nScaleVars = nVars; // 规模变量在前 [0,nScaleVars)、外部流在后;只有规模有 ≥0 约束
  const extIndex = new Map<Mat, number>();
  for (const bd of g.boundaries) if (!extIndex.has(bd.material)) extIndex.set(bd.material, nVars++);

  // 2) 物质集合
  const mats = new Set<Mat>();
  for (const d of g.drivers) for (const r of d.recipes) for (const m of Object.keys(r.rates)) mats.add(m);
  for (const bd of g.boundaries) mats.add(bd.material);

  // 3) 物料平衡行(b=0,结构约束,永不移除):Σ(scale·rate) + ext = 0(无边界则无 ext 项 → 硬 net=0)
  const balanceA: number[][] = [];
  for (const m of mats) {
    const row = new Array<number>(nVars).fill(0);
    for (const d of g.drivers) {
      d.recipes.forEach((r, ri) => {
        const rate = r.rates[m];
        if (rate) row[scaleIndex.get(`${d.id}#${ri}`)!] += rate;
      });
    }
    const ei = extIndex.get(m);
    if (ei != null) row[ei] += 1;
    balanceA.push(row);
  }

  // 4) 固定约束行(可移除,用于冲突定位):节点台数(Σscale=count)、边界值(ext=value)。带来源标签。
  type FixedRow = { coeffs: number[]; b: number; src: ConflictSrc };
  const fixedRows: FixedRow[] = [];
  for (const d of g.drivers) {
    if (d.fixedCount == null) continue;
    const row = new Array<number>(nVars).fill(0);
    d.recipes.forEach((_, ri) => { row[scaleIndex.get(`${d.id}#${ri}`)!] = 1; });
    fixedRows.push({ coeffs: row, b: d.fixedCount, src: { kind: 'driver', id: d.id } });
  }
  for (const bd of g.boundaries) {
    const fixedValue = boundaryLimit(bd);
    if (fixedValue == null) continue;
    const row = new Array<number>(nVars).fill(0);
    row[extIndex.get(bd.material)!] = 1;
    fixedRows.push({ coeffs: row, b: fixedValue, src: { kind: 'boundary', id: bd.material } });
  }

  const assemble = (fixed: FixedRow[]) => ({
    A: [...balanceA, ...fixed.map((f) => f.coeffs)],
    b: [...balanceA.map(() => 0), ...fixed.map((f) => f.b)],
  });
  const full = assemble(fixedRows);
  let sol = solveLinear(full.A, full.b, nVars);

  if (!sol.consistent) {
    // 删除过滤求 IIS(不可约冲突核心):逐个试移除固定约束,仍不可行则永久移除 → 剩下的即互不相容核心
    let iis = fixedRows.slice();
    for (const f of fixedRows) {
      const cand = iis.filter((x) => x !== f);
      const { A, b } = assemble(cand);
      if (!solveLinear(A, b, nVars).consistent) iis = cand; // 没它仍冲突 → 它非冲突必需,移除
    }
    const driverIds = Array.from(new Set(iis.filter((f) => f.src.kind === 'driver').map((f) => f.src.id)));
    const materialIds = Array.from(new Set(iis.filter((f) => f.src.kind === 'boundary').map((f) => f.src.id)));
    return { status: 'conflict', edges: [], scales: [], externals: [], conflict: { driverIds, materialIds } };
  }

  // ── 边优先级:字典序解析欠定(高优先边先吃满,残余落低优先)。仅当有非默认优先级且欠定时跑。──
  const hasPriority = g.drivers.some((d) => (d.edgePriority && Object.keys(d.edgePriority).length) || d.recipes.some((r) => r.priority != null && r.priority !== 5));
  if (hasPriority && sol.nullspace.length > 0) {
    // 被赋非默认优先级的物质 → 其【全部】驱动边纳入排序(默认边按 5 级,自然落低位/残余)
    const priMats = new Set<Mat>();
    for (const d of g.drivers) if (d.edgePriority) for (const m of Object.keys(d.edgePriority)) priMats.add(m);
    const flows: { level: number; coeffs: number[] }[] = [];
    for (const d of g.drivers) {
      const coeffByMat = new Map<Mat, number[]>();
      const netRate = new Map<Mat, number>();
      d.recipes.forEach((r, ri) => {
        const idx = scaleIndex.get(`${d.id}#${ri}`)!;
        for (const [m, rate] of Object.entries(r.rates)) {
          if (!rate || !priMats.has(m)) continue;
          let c = coeffByMat.get(m);
          if (!c) { c = new Array<number>(nVars).fill(0); coeffByMat.set(m, c); }
          c[idx] += rate;
          netRate.set(m, (netRate.get(m) ?? 0) + rate);
        }
      });
      for (const [m, c] of coeffByMat) {
        const mc = (netRate.get(m) ?? 0) >= 0 ? c : c.map((v) => -v); // 幅值方向(吃满/产出 ≥0)
        flows.push({ level: d.edgePriority?.[m] ?? 5, coeffs: mc });
      }
    }
    // 配方级优先级:把带优先级的配方「规模」本身作为一个流量(最大化=多跑这条配方),并入同一字典序。
    //  脱盐器例:盐水配方设高优先 → 先吃满盐水规模、不够再溢出到低优先的污染浓盐水配方。
    for (const d of g.drivers) {
      d.recipes.forEach((r, ri) => {
        if (r.priority == null || r.priority === 5) return;
        const c = new Array<number>(nVars).fill(0);
        c[scaleIndex.get(`${d.id}#${ri}`)!] = 1;
        flows.push({ level: r.priority, coeffs: c });
      });
    }
    // 从高(9)到低,逐级最大化该级流量之和并固定为约束 → 偏好定的解
    const levels = Array.from(new Set(flows.map((f) => f.level))).sort((a, b) => b - a);
    const A2 = full.A.map((r) => r.slice());
    const b2 = full.b.slice();
    for (const L of levels) {
      const obj = new Array<number>(nVars).fill(0);
      for (const f of flows) if (f.level === L) for (let j = 0; j < nVars; j++) obj[j] += f.coeffs[j];
      const vL = lpMaxMixed(A2, b2, obj, nScaleVars, nVars);
      if (vL == null || !isFinite(vL)) continue; // 无界/不可行 → 该级不约束(保持自由)
      A2.push(obj);
      b2.push(vL);
    }
    // 各级约束都是「在当前可行域上的可达最大值」→ 增广系统必然可行;consistent 偶发 false 是 vL 的浮点误差,
    // 不据此拒绝。nullspace 与 RHS 无关、恒正确;particular 也基本正确。故无条件采用。
    sol = solveLinear(A2, b2, nVars);
  }

  // 欠定边可行区间用:零空间在规模变量上的行 P、q=-particular[scale](约束 x_p+N·t ≥0 → N·t ≥ -x_p)
  const Pscale = sol.nullspace.length
    ? Array.from({ length: nScaleVars }, (_, i) => sol.nullspace.map((v) => v[i]))
    : [];
  const qscale = Array.from({ length: nScaleVars }, (_, i) => -sol.particular[i]);
  // 把带符号流量区间 [lo,hi] 映射成幅值区间(跨 0 → 下界 0)
  const magRange = (lo: number, hi: number) => {
    const crosses = lo < -1e-9 && hi > 1e-9;
    const a = Math.abs(lo), b = Math.abs(hi);
    return { min: crosses ? 0 : Math.min(a, b), max: Math.max(a, b) };
  };

  // 5) 逐边:每个驱动 × 它碰到的每个物质 → 聚合流量泛函(合并节点的多配方在此求和)
  const edges: EdgeResult[] = [];
  for (const d of g.drivers) {
    const coeffByMat = new Map<Mat, number[]>();
    const netRate = new Map<Mat, number>();
    d.recipes.forEach((r, ri) => {
      const idx = scaleIndex.get(`${d.id}#${ri}`)!;
      for (const [m, rate] of Object.entries(r.rates)) {
        if (!rate) continue;
        let c = coeffByMat.get(m);
        if (!c) { c = new Array<number>(nVars).fill(0); coeffByMat.set(m, c); }
        c[idx] += rate;
        netRate.set(m, (netRate.get(m) ?? 0) + rate);
      }
    });
    for (const [m, c] of coeffByMat) {
      const determined = isDetermined(c, sol.nullspace);
      const e: EdgeResult = {
        driver: d.id,
        material: m,
        dir: (netRate.get(m) ?? 0) >= 0 ? 'out' : 'in',
        value: Math.abs(dot(c, sol.particular)),
        determined,
      };
      // 欠定 → 算非负约束下该边流量的可行区间(t 空间 LP):c·x = offset + (c·N)·t
      if (!determined) {
        const offset = dot(c, sol.particular);
        const g2 = sol.nullspace.map((v) => dot(c, v));
        const rng = lpRangeFree(g2, Pscale, qscale);
        if (rng) e.range = magRange(offset + rng.min, offset + rng.max);
      }
      edges.push(e);
    }
  }

  // 规模 / 外部流(各自是单变量泛函)
  const unit = (i: number) => { const e = new Array<number>(nVars).fill(0); e[i] = 1; return e; };
  const scales: ScaleResult[] = [];
  for (const d of g.drivers) {
    d.recipes.forEach((r, ri) => {
      const i = scaleIndex.get(`${d.id}#${ri}`)!;
      scales.push({ driver: d.id, recipe: r.id, value: sol.particular[i], determined: isDetermined(unit(i), sol.nullspace) });
    });
  }
  const externals: ExternalResult[] = [];
  for (const bd of g.boundaries) {
    const i = extIndex.get(bd.material)!;
    externals.push({ material: bd.material, value: sol.particular[i], determined: isDetermined(unit(i), sol.nullspace), fixed: boundaryLimit(bd) != null });
  }

  // 确定系统里若解出负规模 → 物理不可行(建筑跑负台数),也算冲突
  if (sol.nullspace.length === 0 && scales.some((s) => s.value < -TOL)) {
    return { status: 'conflict', edges, scales, externals };
  }

  return { status: sol.nullspace.length === 0 ? 'determined' : 'underdetermined', edges, scales, externals };
}

// ============================================================================
// 新版 min/max 求解:
//   · maxImport 是输入上限，minExport 是输出下限；旧 fixedValue 仅作兼容。
//   · maximizeImport 先于边优先级与台数目标，严格最大化受限供给的实际利用率。
//   · 其后才处理边优先级，并最小化 discrete 驱动总台数(+ ε·其余,破并取最小)。
// ============================================================================
export interface SolveMinMaxOptions {
  /** 供反事实候选筛选使用：只返回最优点，不计算昂贵的最优面区间与 determined。 */
  fastProbe?: boolean;
  /**
   * 运行 BigInt 精确证书并允许其影响发布状态。画布产品路径关闭；默认开启仅供
   * 求解器专项检查继续覆盖精确认证实现。
   */
  exactVerification?: boolean;
  /** 整数分支定界内部使用；约束的是一个离散驱动全部配方规模之和。 */
  driverBounds?: ReadonlyMap<string, DriverSearchBound>;
  /** 整数搜索对严格连续理想点的 L1 距离；来源优先级后、去处优先级前用于保护原链。 */
  driverReference?: ReadonlyMap<string, number>;
  /** 整数候选清理临时余量口时的反事实硬约束：各物质净外部输入不得超过当前值。 */
  externalImportCaps?: ReadonlyMap<Mat, number>;
  /** 整数余量收尾内部使用：先最大化已选末端断点的净输出。 */
  residualExportTargets?: ReadonlySet<Mat>;
  /** @deprecated 断点现在始终从建模开始剪开；保留旧调用参数兼容性。 */
  settleBalanceBreakpoints?: boolean;
}

/** Internal retry controls; never exposed as part of the product solver API. */
interface SolveMinMaxCoreOptions extends SolveMinMaxOptions {
  /** Inspect the original assembled constraints before any objective locks. */
  inspectActivityDomain?: (domain: ActivityDomain) => void;
  /**
   * Fixed-count row scaling is only a numeric preconditioner. If it makes the
   * floating Phase-1 reject an otherwise feasible graph, retry the same model
   * once with the original user equalities before reporting a conflict.
   */
  disableFixedCountConditioning?: boolean;
}

/**
 * 在整数搜索前按剪开的区域传递有限供给目标。每次仍在原来的共享守恒域中联合探测，
 * 只读取生产侧总量的已认证范围；绝不把某个配方代表值或自动台数变成用户固定值。
 * 迟到的独立供给会继续推进下游；带着自身来源的回流不能重新驱动其祖先区域。
 */
function prepareBreakpointSupplies(g: Graph, solveLayer: (graph: Graph) => SolveResult): Graph {
  if (g.breakpointSupplies != null) return g;
  const prepared: Graph = { ...g, breakpointSupplies: [] };
  const drivers = new Map(g.drivers.map((driver) => [driver.id, driver]));
  const originalDrivers = new Set(g.drivers.filter((driver) => driver.fixedCount != null
    && driver.fixedCountOrigin !== 'solver').map((driver) => driver.id));
  for (const boundary of g.boundaries) {
    const limit = boundaryLimit(boundary);
    if (limit == null) continue;
    const isSupply = limit >= 0 && (boundary.maximizeImport || (boundary.penaltyIn ?? 0) < 0);
    const isDemand = boundary.minExport != null || limit < 0;
    if (!isSupply && !isDemand) continue;
    for (const driver of g.drivers) if (driver.recipes.some((recipe) => (
      grossMaterialRate(recipe, boundary.material, isSupply ? 'input' : 'output') > 0
    ))) originalDrivers.add(driver.id);
  }
  // A cut region with an original fixed count or explicit supply/demand already
  // has its own calculation target. Inheriting another region's utilization
  // objective would override that target (e.g. grow five hatches for one diner).
  // Keep the material conservation equations; only unanchored regions inherit
  // a new utilization objective. Inspect the whole region, not just the consumer
  // adjacent to the cut: its fixed diner can be several conversions downstream.
  const groups = buildBreakpointCutPlan(g).layers.flat().flatMap((group) => {
    const recipients = group.recipients.filter((recipient) => (
      !recipient.regionDriverIds.some((id) => originalDrivers.has(id))
    ));
    return recipients.length ? [{ ...group, recipients }] : [];
  });
  const isVariableRecipient = (group: BreakpointSupplyGroup, recipient: BreakpointSupplyGroup['recipients'][number]) => (
    recipient.consumerDriverIds.some((id) => {
      const driver = drivers.get(id)!;
      if (driver.fixedCount == null || driver.fixedCountOrigin === 'solver') return true;
      const first = grossMaterialRate(driver.recipes[0], group.material, 'input');
      return driver.recipes.some((recipe) => grossMaterialRate(recipe, group.material, 'input') !== first);
    })
  );
  // 只有原始数量/供需条件，或别区传来的供给，才能激活向后的供给传播。
  // 容量本身不驱动，单纯被下游需求反推的产量也不是一份自主供给。
  const rootRegionIds = new Set(groups.filter((group) => group.regionDriverIds.some((id) => originalDrivers.has(id)))
    .map((group) => group.regionId));
  const numericFallbackIds = new Set<string>();
  const plan = planBreakpointSupplies<BreakpointSupplyGroup, BreakpointSupplyTarget>({
    groups,
    rootRegionIds,
    isVariableRecipient,
    isCertainTarget: (target) => target.certain,
    targetSignature: (target) => JSON.stringify({ ...target, target: target.exactTarget ?? target.target }),
    maxProbeCalls: Math.min(256, Math.max(64, groups.length * 4)),
    probe: (queries, activeTargets) => {
      const queryGraph: Graph = { ...prepared, breakpointSupplies: activeTargets, breakpointSupplyQueries: queries };
      let result = solveLayer(queryGraph);
      const missingProjectionCount = (candidate: SolveResult) => queries.filter((group) => {
        const flow = candidate.breakpointSupplyFlows?.find((value) => value.id === group.id);
        return !flow || flow.indeterminateReason === 'verification-incomplete'
          || flow.indeterminateReason === 'numeric-range-unavailable';
      }).length;
      const hasNumericRangeFailure = (candidate: SolveResult) => queries.some((group) => (
        candidate.breakpointSupplyFlows?.find((value) => value.id === group.id)?.indeterminateReason
          === 'numeric-range-unavailable'
      ));
      const originalMissing = missingProjectionCount(result);
      if (result.status !== 'conflict' && originalMissing > 0
        && (hasNumericRangeFailure(result)
          || result.verification?.issues.some((issue) => ['primal-infeasible', 'singular-basis', 'negative-reduced-cost'].includes(issue.reason)))) {
        // 近退化顶点可能因变量次序留在未通过精确验证的基上。仅重排同一LP的变量
        // 做一次有界重试；不改约束/目标/供给，并只采用整体缺失投影更少的共同解。
        const retry = solveLayer({ ...queryGraph, drivers: [...queryGraph.drivers].reverse() });
        if (retry.status !== 'conflict' && missingProjectionCount(retry) < originalMissing) result = retry;
      }
      const supplies: BreakpointSupplyTarget[] = [];
      const failedGroupIds: string[] = [];
      for (const group of queries) {
        const flow = result.breakpointSupplyFlows?.find((candidate) => candidate.id === group.id);
        if (!flow || flow.indeterminateReason === 'verification-incomplete') {
          numericFallbackIds.delete(group.id);
          failedGroupIds.push(group.id);
          continue;
        }
        // 范围上界只封顶“尽量利用”的目标，实物流仍由配方及共享净额约束决定。
        // A/B 配方欠定时保留它们原来的联合自由度，不能把两个上界当作两份固定输入。
        // 线上次级 range 若仍失败，使用同一硬约束下可行主解的实际流作为保守目标；
        // allocation 仍受原生产表达式限制，因此只可能少传播，不能凭空增加资源。
        const numericFallback = flow.indeterminateReason === 'numeric-range-unavailable'
          && result.verification?.complete === true;
        if (flow.indeterminateReason === 'numeric-range-unavailable' && !numericFallback) {
          numericFallbackIds.delete(group.id);
          failedGroupIds.push(group.id);
          continue;
        }
        const target = flow.determined ? flow.value : flow.range?.max
          ?? (numericFallback ? flow.value : undefined);
        if (target == null || !Number.isFinite(target)) {
          numericFallbackIds.delete(group.id);
          failedGroupIds.push(group.id);
          continue;
        }
        if (numericFallback) numericFallbackIds.add(group.id);
        else numericFallbackIds.delete(group.id);
        if (target <= TOL) continue;
        // 小分数保留认证来源以免26/3被舍入成一条近乎重合的约束。复杂来源若超出
        // 编码范围，target仍只定义浮点优化预算；实际分配同时受原生产表达式的硬约束，
        // 不能凭此把舍入差额变成实物，更不能覆盖用户输入的exactLimit。
        const exactTarget = !numericFallback && flow.exactValue
          && compileSourceBoundary(target, flow.exactValue) ? flow.exactValue : undefined;
        supplies.push({ ...group, target, certain: flow.determined, ...(exactTarget ? { exactTarget } : {}) });
      }
      return { targets: supplies, failedGroupIds };
    },
  });
  const failedIds = new Set([...plan.failedGroupIds, ...plan.pendingGroupIds]);
  return {
    ...prepared,
    breakpointSupplies: plan.targets,
    ...(failedIds.size ? { breakpointSupplyFailures: groups.filter((group) => failedIds.has(group.id)) } : {}),
    ...(numericFallbackIds.size ? {
      breakpointSupplyNumericFallbacks: groups.filter((group) => numericFallbackIds.has(group.id)),
    } : {}),
  };
}

function withBreakpointSupplyVerification(g: Graph, result: SolveResult): SolveResult {
  if (result.status === 'conflict') return result;
  const fixedSingleRecipe = new Set(g.drivers.filter((driver) => driver.fixedCount != null
    && driver.fixedCountOrigin !== 'solver' && driver.recipes.length === 1).map((driver) => driver.id));
  if (!g.breakpointSupplyFailures?.length && g.breakpointSupplyNumericFallbacks?.length) {
    const pending = { determined: false, indeterminateReason: 'numeric-range-unavailable' as const };
    return {
      ...result,
      status: 'underdetermined',
      // Keep the jointly feasible primary answer visible, while making it
      // explicit that the conservative inter-region target is not a proven
      // optimum-face maximum. User-fixed single recipes remain source facts.
      scales: result.scales.map((scale) => fixedSingleRecipe.has(scale.driver) ? scale : {
        ...scale, ...pending, range: undefined,
      }),
      edges: result.edges.map((edge) => fixedSingleRecipe.has(edge.driver) ? edge : ({
        ...edge, ...pending, range: undefined,
        ...(edge.materialFlow ? { materialFlow: {
          input: { ...edge.materialFlow.input, ...pending, range: undefined },
          output: { ...edge.materialFlow.output, ...pending, range: undefined },
        } } : {}),
      })),
      externals: result.externals.map((external) => ({ ...external, ...pending, range: undefined })),
    };
  }
  if (!g.breakpointSupplyFailures?.length) return result;
  const pending = { determined: false, indeterminateReason: 'verification-incomplete' as const };
  return {
    ...result,
    status: 'underdetermined',
    scales: result.scales.map((scale) => fixedSingleRecipe.has(scale.driver) ? scale : { ...scale, ...pending, range: undefined }),
    edges: result.edges.map((edge) => ({
      ...edge, ...pending, range: undefined,
      ...(edge.materialFlow ? { materialFlow: {
        input: { ...edge.materialFlow.input, ...pending, range: undefined },
        output: { ...edge.materialFlow.output, ...pending, range: undefined },
      } } : {}),
    })),
    externals: result.externals.map((external) => ({ ...external, ...pending, range: undefined })),
    verification: {
      complete: false,
      issues: [...result.verification?.issues ?? [], {
        reason: 'breakpoint-supply-unverified',
        driverIds: g.drivers.map((driver) => driver.id),
        materialIds: [...new Set(g.drivers.flatMap((driver) => driver.recipes.flatMap((recipe) => Object.keys(recipe.rates))))],
      }],
    },
  };
}

export function solveMinMax(g: Graph, options: SolveMinMaxOptions = {}): SolveResult {
  const prepared = prepareBreakpointSupplies(g, (graph) => solveMinMaxCore(graph, {
    exactVerification: options.exactVerification,
  }));
  const base = withBreakpointSupplyVerification(prepared, solveMinMaxCore(prepared, options));
  if (options.fastProbe) return base;
  return withMaterialSurplusBalances(prepared, base);
}

function solveMinMaxCore(g: Graph, options: SolveMinMaxCoreOptions = {}): SolveResult {
  assertStrictClosedMaterials(g);
  const EPS = 1e-6;          // 目标里 ε 破并
  const DET = 1e-5;          // 区间小于此 → 视为确定
  // lpMin 的入基判据使用绝对容差；严格词典序目标整体放大不改变数学最优面，
  // 但能避免 5e-8 量级的真实供给利用率差被当成“同目标”而交给后序目标。
  const STRICT_LEX_SCALE = 1e4;
  const requireExactVerification = options.exactVerification !== false;
  const certifyOptimalFace = options.exactVerification !== false && !options.fastProbe;
  const scaleIdx = new Map<string, number>();
  let nScale = 0;
  for (const d of g.drivers) d.recipes.forEach((_, ri) => scaleIdx.set(`${d.id}#${ri}`, nScale++));
  // 边界物质 → 带符号单向界(undefined=自由开口/缓冲);去重(同物质同一外部流)。
  // bPen/bPenIn=外排/进口的目标权重(默认 EPS)。
  const bMat = new Map<Mat, number | undefined>();
  const bExact = new Map<Mat, SourceRational>();
  const bPen = new Map<Mat, number>();
  const bPenIn = new Map<Mat, number>();
  const bPriIn = new Map<Mat, number>();
  const bPriOut = new Map<Mat, number>();
  const maximizeImports = new Map<Mat, number>();
  const exportOnly = new Set<Mat>(); // 只排不进:进口 extP 硬钉 0 → 缺口即不可行(物流取>送=硬冲突)
  const importOnly = new Set<Mat>(); // 只进不排:外排 extN 硬钉 0 → 盈余即不可行(外部输入方向反了=硬冲突)
  const exportOnlyOrigin = new Map<Mat, 'user' | 'model' | 'solver'>();
  const importOnlyOrigin = new Map<Mat, 'user' | 'model' | 'solver'>();
  const settledBreakpointMats = new Set<Mat>();
  const surplusPolicies = new Map(g.boundaries.flatMap((boundary) => boundary.surplusPolicy
    ? [[boundary.material, boundary.surplusPolicy] as const] : []));
  for (const bd of g.boundaries) if (!bMat.has(bd.material)) {
    const fixedValue = boundaryLimit(bd);
    bMat.set(bd.material, fixedValue);
    if (fixedValue != null && bd.exactLimit) bExact.set(bd.material, bd.exactLimit);
    bPen.set(bd.material, bd.surplusPolicy ? 0 : bd.penalty ?? EPS);
    bPenIn.set(bd.material, bd.penaltyIn ?? (bd.surplusPolicy ? EPS : bd.penalty ?? EPS));
    bPriIn.set(bd.material, bd.importPriority ?? bd.priority ?? 5);
    bPriOut.set(bd.material, bd.exportPriority ?? bd.priority ?? 5);
    if (bd.balanceBreakpoint && !bd.surplusPolicy) settledBreakpointMats.add(bd.material);
    if (bd.maximizeImport && bd.surplusPolicy !== 'hold' && fixedValue != null && fixedValue > TOL) maximizeImports.set(bd.material, fixedValue);
    if (bd.exportOnly) {
      exportOnly.add(bd.material);
      exportOnlyOrigin.set(bd.material, bd.directionOrigin ?? 'user');
    }
    if (bd.importOnly && bd.surplusPolicy !== 'hold') {
      importOnly.add(bd.material);
      importOnlyOrigin.set(bd.material, bd.directionOrigin ?? 'user');
    }
  }
  const mats = new Set<Mat>();
  for (const d of g.drivers) for (const r of d.recipes) for (const m of Object.keys(r.rates)) mats.add(m);
  for (const m of bMat.keys()) mats.add(m);
  // A legacy pin retained only its converted g/s number. Do not combine that
  // encoding with newly replayed unit fractions along the same continuous chain.
  // Decide the encoding before every LP pass from the original graph/settings,
  // never from a successful solve or a temporary integer-search pin.
  const sourceLimits = new Map<Mat, SourceBoundaryEncoding>();
  for (const [material, value] of bMat) {
    const originalSource = bExact.get(material);
    if (value == null || !originalSource) continue;
    const source = compileSourceBoundary(value, originalSource);
    if (source) sourceLimits.set(material, source);
  }
  const legacyFlowMaterials = legacyBoundaryFlowMaterials(g, new Set(
    [...bMat].filter(([material, value]) => value != null && !bExact.has(material))
      .map(([material]) => material),
  ));
  const demandedOutputMats = new Set([...bMat.entries()].filter(([, fv]) => fv != null && fv < 0).map(([m]) => m));
  const materialFlowRate = (recipe: Recipe, material: Mat, direction: 'input' | 'output'): number => {
    const gross = settledBreakpointMats.has(material) || surplusPolicies.has(material) ? recipe.materialFlows?.[material] : undefined;
    if (gross) return gross[direction];
    const net = recipe.rates[material] ?? 0;
    return Math.max(0, direction === 'input' ? -net : net);
  };
  const breakpointSupplies = g.breakpointSupplies ?? [];
  const breakpointTargets = new Map<Mat, { target: number; certain: boolean; exactTarget?: SourceRational }>();
  const breakpointBudgetSources = new Map<string, SourceBoundaryEncoding>();
  for (const supply of breakpointSupplies) {
    const previous = breakpointTargets.get(supply.material);
    const exactTarget = supply.exactTarget ?? rationalFromNumber(supply.target);
    const exactTotal = previous
      ? previous.exactTarget && exactTarget && addRational(previous.exactTarget, exactTarget)
      : exactTarget;
    breakpointTargets.set(supply.material, {
      target: (previous?.target ?? 0) + supply.target,
      certain: (previous?.certain ?? true) && supply.certain,
      ...(exactTotal ? { exactTarget: exactTotal } : {}),
    });
    const encoding = exactTarget && compileSourceBoundary(supply.target, exactTarget);
    if (encoding) breakpointBudgetSources.set(supply.id, encoding);
  }
  const breakpointFairSources = new Map<Mat, SourceBoundaryEncoding>();
  for (const [material, target] of breakpointTargets) {
    const encoding = target.exactTarget && compileSourceBoundary(target.target, target.exactTarget);
    if (encoding) breakpointFairSources.set(material, encoding);
  }

  // ── 边优先级(相对组惩罚,可撬动台数)──────────────────────────────────────
  // 同一物质 m 的「源」们(内部产者的产出边 + 该物质的进口口)组成一组,按优先级竞争满足 m 的需求:
  //   组内 maxP = 最高优先级;每条源边按 (maxP − p)·PRI·flow 加进**主目标**惩罚 → 高优先源 0 惩罚(先满足),
  //   低优先源(如被调低的进口)被罚 → LP 偏好高优先源。惩罚在主目标里、且 ∝ flow ⟹ 大流量(如水进口)能撬动台数
  //   (多建内部产者把进口压掉);小流量则只是 tie-break。只罚不奖(组内全 ≥0)⟹ 有界、不会无界最大化。
  const PRI = 0.02;
  const sourceScalePen = new Map<string, number>(); // 来源竞争施加在配方规模上的惩罚
  const sinkScalePen = new Map<string, number>();   // 去处竞争施加在配方规模上的惩罚
  const importPen = new Map<Mat, number>();    // 物质 → 其进口 extP 上的优先级惩罚系数(源组里的进口被罚)
  const exportPen = new Map<Mat, number>();    // 物质 → 其外排 extN 上的优先级惩罚系数(汇组里的外排被罚)
  type Member = { kind: 'scale'; key: string; weight: number; pri: number } | { kind: 'ext'; weight: number; pri: number };
  // 组内相对惩罚:maxP 边 0 惩罚(先满足),低优先边按 (maxP−p)·PRI·flow 罚。ext 的惩罚记到 extDst[m]。
  // 外部口还与默认内部优先级 5 比较：即使管线只有 withdraw、当前 poolKey 上没有 deposit，
  // 优先级 1 的外补也仍是最后手段，并可经守恒方程推动另一物质上的本地产者。
  const applyGroup = (
    members: Member[],
    scaleDst: Map<string, number>,
    extDst: Map<Mat, number>,
    m: Mat,
    baseline?: number,
  ) => {
    if (members.length === 0) return;
    const maxP = Math.max(baseline ?? -Infinity, ...members.map((s) => s.pri));
    for (const s of members) {
      const pen = (maxP - s.pri) * PRI * s.weight;
      if (pen <= 0) continue;
      if (s.kind === 'scale') scaleDst.set(s.key, (scaleDst.get(s.key) ?? 0) + pen);
      else extDst.set(m, (extDst.get(m) ?? 0) + pen);
    }
  };
  for (const m of mats) {
    const fv = bMat.get(m);
    // 源组:m 的产者(rate>0)+ 进口口(可进口:自由缓冲 / 输入型 pin)。Boundary.priority = 进口侧优先级。
    const srcs: Member[] = [];
    // 成员优先级:**配方级 r.priority 优先**(同驱动多配方溢出,如脱盐器/多食物小动物),否则回退 driver 的 edgePriority,再否则默认 5。
    for (const d of g.drivers) d.recipes.forEach((r, ri) => {
      const rate = materialFlowRate(r, m, 'output');
      if (rate > 0) srcs.push({ kind: 'scale', key: `${d.id}#${ri}`, weight: rate, pri: r.priority ?? d.edgePriority?.[m] ?? 5 });
    });
    const hasImport = bMat.has(m) && !exportOnly.has(m) && (fv == null || fv > 0);
    if (hasImport) srcs.push({ kind: 'ext', weight: 1, pri: bPriIn.get(m) ?? 5 });
    // 断点生产侧是普通输出端；消费侧收到的 gross 输入是内部交接，不作为免费的外部来源。
    // 只有原边界已允许的净进口继续参与来源竞争，保留外补的低优先级。
    applyGroup(srcs, sourceScalePen, importPen, m, hasImport || settledBreakpointMats.has(m) ? 5 : undefined);
    // 汇组:m 的耗者(rate<0)+ 外排口(可外排:自由缓冲 / 输出型 pin)竞争盈余去向。
    // solveIntMinMax 给内部盈余软排放口 priority=1,显式放在图上的消费者默认 5 → 先喂消费者,剩余再外排。
    // 若消费者的同一配方已经在产出固定需求物,则它由输出需求决定,不再为了吃中间盈余额外放大。
    const sinks: Member[] = [];
    for (const d of g.drivers) d.recipes.forEach((r, ri) => {
      const rate = materialFlowRate(r, m, 'input');
      if (!(rate > 0)) return;
      const explicitPri = r.priority ?? d.edgePriority?.[m];
      const producesDemandedOutput = Object.entries(r.rates).some(([om, ov]) => ov > 0 && demandedOutputMats.has(om));
      sinks.push({ kind: 'scale', key: `${d.id}#${ri}`, weight: rate, pri: explicitPri ?? (producesDemandedOutput ? 1 : 5) });
    });
    const hasExport = bMat.has(m) && !importOnly.has(m) && (fv == null || fv < 0);
    if (hasExport && !settledBreakpointMats.has(m)) sinks.push({ kind: 'ext', weight: 1, pri: bPriOut.get(m) ?? 5 });
    // 建模时把生产与消费分在断点两侧：净盈余不再与消费者争优先级，否则会反向
    // 缩小连续产者来压平断点净额。消费侧仍使用普通开口的默认优先级基线。
    const exportBaseline = settledBreakpointMats.has(m)
      || (hasExport && exportOnlyOrigin.get(m) !== 'solver') ? 5 : undefined;
    // Keeping stock is a valid choice. A legacy preference for internal sinks
    // must not make this newly authorized stock drive more production.
    if (surplusPolicies.get(m) !== 'hold') applyGroup(sinks, sinkScalePen, exportPen, m, exportBaseline);
  }

  // 按「启用哪些 pin / 哪些钉死台数」装配 LP(IIS 删除过滤时复用)。变量:scales、每边界 extP/extN、每启用 pin 的 slack。
  type LP = {
    A: number[][];
    b: number[];
    c: number[];
    N: number;
    extP: Map<Mat, number>;
    extN: Map<Mat, number>;
    referencePositive: Map<string, number>;
    referenceNegative: Map<string, number>;
    minUtilization?: number;
    breakpointAllocations: { index: number; supply: BreakpointSupplyTarget; regionId: string; consumerDriverIds: string[] }[];
    candidateOnlyRows: Set<number>;
  };
  const driverById = new Map(g.drivers.map((d) => [d.id, d] as const));
  const sumRow = (id: string, N: number) => { const row = new Array<number>(N).fill(0); driverById.get(id)!.recipes.forEach((_, ri) => { row[scaleIdx.get(`${id}#${ri}`)!] = 1; }); return row; };
  const assemble = (
    pins: Set<Mat>,
    counts: Set<string>,
    caps: Set<string>,
    exports: Set<Mat> = exportOnly,
    imports: Set<Mat> = importOnly,
  ): LP => {
    let nVar = nScale;
    const extP = new Map<Mat, number>(), extN = new Map<Mat, number>(), slackIdx = new Map<Mat, number>(), capSlack = new Map<string, number>();
    const externalImportCapSlack = new Map<Mat, number>();
    const searchLowerSlack = new Map<string, number>(), searchUpperSlack = new Map<string, number>();
    const referencePositive = new Map<string, number>(), referenceNegative = new Map<string, number>();
    for (const m of bMat.keys()) { extP.set(m, nVar++); extN.set(m, nVar++); }
    for (const m of pins) slackIdx.set(m, nVar++);
    for (const id of caps) capSlack.set(id, nVar++);
    for (const [id, bound] of options.driverBounds ?? []) {
      if (!driverById.has(id)) continue;
      if (bound.min != null) searchLowerSlack.set(id, nVar++);
      if (bound.max != null) searchUpperSlack.set(id, nVar++);
    }
    for (const [id] of options.driverReference ?? []) if (driverById.has(id)) {
      referencePositive.set(id, nVar++);
      referenceNegative.set(id, nVar++);
    }
    for (const [material] of options.externalImportCaps ?? []) if (extP.has(material)) {
      externalImportCapSlack.set(material, nVar++);
    }
    const activeSupplyTargets = [...maximizeImports].filter(([m]) => pins.has(m));
    // 每份外区供给只分配一次；同一个接收区的总分配也不能超过它的实际消费。
    // 辅助流量只是优化记账，取零总是可行，不会增加实物或收紧原来的物料可行域。
    const breakpointAllocations: LP['breakpointAllocations'] = [];
    const breakpointBudgetSlack = new Map<string, number>();
    const breakpointProductionSlack = new Map<string, number>();
    const breakpointConsumptionSlack = new Map<string, { index: number; material: Mat; consumerDriverIds: string[] }>();
    const consumerKey = (material: Mat, regionId: string) => JSON.stringify([material, regionId]);
    for (const supply of breakpointSupplies) {
      breakpointBudgetSlack.set(supply.id, nVar++);
      breakpointProductionSlack.set(supply.id, nVar++);
      for (const recipient of supply.recipients) {
        breakpointAllocations.push({ index: nVar++, supply, ...recipient });
        const key = consumerKey(supply.material, recipient.regionId);
        if (!breakpointConsumptionSlack.has(key)) breakpointConsumptionSlack.set(key, {
          index: nVar++, material: supply.material, consumerDriverIds: recipient.consumerDriverIds,
        });
      }
    }
    // 多个固定供给先做 max-min 公平，再最大化总利用率，避免不同量纲或数值较大的资源吞掉目标。
    // 欠定配方的每种产物不是独立固定供给；把它们纳入公平目标会把 A+B=10 错锁成 5/5。
    const fairBreakpointTargets = [...breakpointTargets].filter(([, supply]) => supply.certain);
    const minUtilization = activeSupplyTargets.length + fairBreakpointTargets.length > 1 ? nVar++ : undefined;
    const utilizationSlack = new Map<Mat, number>();
    if (minUtilization != null) for (const [m] of activeSupplyTargets) utilizationSlack.set(m, nVar++);
    const breakpointUtilizationSlack = new Map<Mat, number>();
    if (minUtilization != null) for (const [m] of fairBreakpointTargets) breakpointUtilizationSlack.set(m, nVar++);
    // A decimal input multiplied by its native unit fraction need not fit in
    // one exact double. Keep its few exact dyadic parts as fixed variables;
    // this preserves the source RHS without huge row coefficients or rounding.
    const sourceConstants = new Map<Mat, { index: number; value: number }[]>();
    const sourceUtilizationParts = new Map<Mat, { index: number; value: number }[]>();
    const breakpointConstants = new Map<string, { index: number; value: number }[]>();
    const breakpointUtilizationParts = new Map<Mat, { index: number; value: number }[]>();
    for (const m of pins) {
      const source = sourceLimits.get(m);
      if (source?.kind === 'factored') {
        sourceConstants.set(m, source.parts.map((value) => ({ index: nVar++, value })));
        if (minUtilization != null && maximizeImports.has(m)) {
          sourceUtilizationParts.set(m, source.parts.map((value) => ({ index: nVar++, value })));
        }
      }
    }
    for (const [id, source] of breakpointBudgetSources) if (source.kind === 'factored') {
      breakpointConstants.set(id, source.parts.map((value) => ({ index: nVar++, value })));
    }
    if (minUtilization != null) for (const [material] of fairBreakpointTargets) {
      const source = breakpointFairSources.get(material);
      if (source?.kind === 'factored') breakpointUtilizationParts.set(material, source.parts.map((value) => ({ index: nVar++, value })));
    }
    const N = nVar;
    const A: number[][] = [], b: number[] = [];
    const candidateOnlyRows = new Set<number>();
    for (const m of mats) { // ① 平衡:Σ scale·rate + (extP−extN) = 0
      const row = new Array<number>(N).fill(0);
      const sourceTerms = new Map<number, SourceRational | undefined>();
      for (const d of g.drivers) d.recipes.forEach((recipe, recipeIndex) => {
        const rate = recipe.rates[m];
        if (!rate && recipe.exactRates?.[m] == null) return;
        const index = scaleIdx.get(`${d.id}#${recipeIndex}`)!;
        row[index] += rate ?? 0;
        sourceTerms.set(index, recipe.exactRates?.[m]);
      });
      if (extP.has(m)) { row[extP.get(m)!] += 1; row[extN.get(m)!] -= 1; }
      // Use the declared source arithmetic only when the entire equation can be
      // represented exactly at a safe size. Missing evidence leaves the original
      // numeric row intact; never infer a fraction from an approximate rate.
      const exact = legacyFlowMaterials.has(m) ? undefined : integerizeSourceEquation(row, 0, sourceTerms);
      A.push(exact?.row ?? row); b.push(exact?.rhs ?? 0);
    }
    for (const m of pins) { // ② 单向界:extP−extN+slack = fixedValue(slack≥0 ⟹ ext ≤ fixedValue)
      const row = new Array<number>(N).fill(0);
      row[extP.get(m)!] += 1; row[extN.get(m)!] -= 1; row[slackIdx.get(m)!] += 1;
      const exact = sourceLimits.get(m);
      let rhs = bMat.get(m)!;
      if (exact?.kind === 'direct') {
        row[extP.get(m)!] = exact.row[0]; row[extN.get(m)!] = exact.row[1]; row[slackIdx.get(m)!] = exact.row[2];
        rhs = exact.rhs;
      } else if (exact?.kind === 'factored') {
        row[extP.get(m)!] = exact.factor; row[extN.get(m)!] = -exact.factor; row[slackIdx.get(m)!] = exact.factor;
        for (const part of sourceConstants.get(m)!) row[part.index] = -exact.sign;
        rhs = 0;
      }
      if (bExact.has(m) && !exact) candidateOnlyRows.add(A.length);
      A.push(row); b.push(rhs);
      for (const part of sourceConstants.get(m) ?? []) {
        const constant = new Array<number>(N).fill(0);
        constant[part.index] = 1;
        A.push(constant); b.push(part.value);
      }
    }
    for (const [material, policy] of surplusPolicies) if (policy === 'all') {
      const row = new Array<number>(N).fill(0);
      // The existing exact demand equation already contains the authorized
      // delivery amount. Zero its slack, not that amount. Input caps retain
      // their slack and therefore are never changed into mandatory intake.
      const demandSlack = (bMat.get(material) ?? 0) < 0 && pins.has(material)
        ? slackIdx.get(material) : undefined;
      row[demandSlack ?? extN.get(material)!] = 1;
      A.push(row); b.push(0);
    }
    for (const supply of breakpointSupplies) {
      const budget = new Array<number>(N).fill(0);
      const production = new Array<number>(N).fill(0);
      for (const allocation of breakpointAllocations) if (allocation.supply.id === supply.id) {
        budget[allocation.index] = 1;
        production[allocation.index] = 1;
      }
      budget[breakpointBudgetSlack.get(supply.id)!] = 1;
      production[breakpointProductionSlack.get(supply.id)!] = 1;
      for (const driverId of supply.producerDriverIds) driverById.get(driverId)?.recipes.forEach((recipe, ri) => {
        production[scaleIdx.get(`${driverId}#${ri}`)!] -= grossMaterialRate(recipe, supply.material, 'output');
      });
      const source = breakpointBudgetSources.get(supply.id);
      let rhs = supply.target;
      if (source) {
        const factor = source.kind === 'direct' ? source.row[0] : source.factor;
        for (let index = 0; index < N; index++) budget[index] *= factor;
        rhs = source.kind === 'direct' ? source.rhs : 0;
        if (source.kind === 'factored') for (const part of breakpointConstants.get(supply.id)!) budget[part.index] = -source.sign;
      } else if (supply.exactTarget) candidateOnlyRows.add(A.length);
      A.push(budget); b.push(rhs);
      for (const part of breakpointConstants.get(supply.id) ?? []) {
        const row = new Array<number>(N).fill(0);
        row[part.index] = 1;
        A.push(row); b.push(part.value);
      }
      A.push(production); b.push(0);
    }
    for (const [key, consumption] of breakpointConsumptionSlack) {
      const row = new Array<number>(N).fill(0);
      for (const allocation of breakpointAllocations) {
        if (consumerKey(allocation.supply.material, allocation.regionId) === key) row[allocation.index] = 1;
      }
      row[consumption.index] = 1;
      for (const driverId of consumption.consumerDriverIds) driverById.get(driverId)?.recipes.forEach((recipe, ri) => {
        row[scaleIdx.get(`${driverId}#${ri}`)!] -= grossMaterialRate(recipe, consumption.material, 'input');
      });
      A.push(row); b.push(0);
    }
    if (minUtilization != null) for (const [m, target] of activeSupplyTargets) {
      // ext/target ≥ u  ⇔ extP−extN−target·u−slack=0。u 与 slack 均非负。
      const row = new Array<number>(N).fill(0);
      row[extP.get(m)!] += 1;
      row[extN.get(m)!] -= 1;
      row[minUtilization] -= target;
      row[utilizationSlack.get(m)!] -= 1;
      const exact = sourceLimits.get(m);
      if (exact?.kind === 'direct') {
        row[extP.get(m)!] = exact.row[0]; row[extN.get(m)!] = exact.row[1];
        row[minUtilization] = -exact.rhs;
        row[utilizationSlack.get(m)!] = -exact.row[2];
      } else if (exact?.kind === 'factored') {
        row[extP.get(m)!] = exact.factor; row[extN.get(m)!] = -exact.factor;
        row[minUtilization] = 0;
        row[utilizationSlack.get(m)!] = -exact.factor;
        for (const part of sourceUtilizationParts.get(m)!) row[part.index] = -exact.sign;
      }
      if (bExact.has(m) && !exact) candidateOnlyRows.add(A.length);
      A.push(row); b.push(0);
      for (const part of sourceUtilizationParts.get(m) ?? []) {
        const proportion = new Array<number>(N).fill(0);
        proportion[part.index] = 1;
        proportion[minUtilization] = -part.value;
        A.push(proportion); b.push(0);
      }
    }
    if (minUtilization != null) for (const [material, supply] of fairBreakpointTargets) {
      const row = new Array<number>(N).fill(0);
      for (const allocation of breakpointAllocations) if (allocation.supply.material === material) row[allocation.index] = 1;
      row[minUtilization] = -supply.target;
      row[breakpointUtilizationSlack.get(material)!] = -1;
      const source = breakpointFairSources.get(material);
      if (source) {
        const factor = source.kind === 'direct' ? source.row[0] : source.factor;
        for (let index = 0; index < N; index++) row[index] *= factor;
        row[minUtilization] = source.kind === 'direct' ? -source.rhs : 0;
        if (source.kind === 'factored') for (const part of breakpointUtilizationParts.get(material)!) row[part.index] = -source.sign;
      } else if (supply.exactTarget) candidateOnlyRows.add(A.length);
      A.push(row); b.push(0);
      for (const part of breakpointUtilizationParts.get(material) ?? []) {
        const proportion = new Array<number>(N).fill(0);
        proportion[part.index] = 1;
        proportion[minUtilization] = -part.value;
        A.push(proportion); b.push(0);
      }
    }
    for (const id of counts) { // ③ 固定台数:Σscale=count；候选整数不能充当原始硬事实。
      const driver = driverById.get(id)!;
      if (driver.fixedCountOrigin === 'solver') candidateOnlyRows.add(A.length);
      const materialMagnitude = driver.recipes.reduce((largest, recipe) => (
        Object.values(recipe.rates).reduce((recipeLargest, rate) => (
          Math.max(recipeLargest, Math.abs(rate))
        ), largest)
      ), 1);
      // A count error can be amplified by the driver's largest material rate.
      // Scale the hard equality by a power of two at least that large, preserving
      // the exact double ratio while keeping Phase-1's equation tolerance from
      // moving a user pin enough to create a visible material imbalance.
      const exponent = Math.ceil(Math.log2(materialMagnitude));
      const candidateScale = Number.isFinite(exponent) ? 2 ** exponent : 1;
      // Scaling is conditioning only. It must never turn a previously finite
      // user constraint into Infinity; fall back to the original equality at
      // the representational boundary.
      const countScale = !options.disableFixedCountConditioning
        && Number.isFinite(candidateScale)
        && Number.isFinite(driver.fixedCount! * candidateScale)
        ? candidateScale
        : 1;
      const row = sumRow(id, N).map((coefficient) => coefficient * countScale);
      A.push(row); b.push(driver.fixedCount! * countScale);
    }
    for (const id of caps) { const row = sumRow(id, N); row[capSlack.get(id)!] = 1; A.push(row); b.push(driverById.get(id)!.capCount!); } // ④ 上限:Σscale+capSlack=cap(≤cap)
    for (const [id, bound] of options.driverBounds ?? []) {
      if (!driverById.has(id)) continue;
      if (bound.min != null) { // Σscale−slack=min ⟹ Σscale≥min
        const row = sumRow(id, N);
        row[searchLowerSlack.get(id)!] = -1;
        candidateOnlyRows.add(A.length);
        A.push(row); b.push(bound.min);
      }
      if (bound.max != null) { // Σscale+slack=max ⟹ Σscale≤max
        const row = sumRow(id, N);
        row[searchUpperSlack.get(id)!] = 1;
        candidateOnlyRows.add(A.length);
        A.push(row); b.push(bound.max);
      }
    }
    for (const [id, reference] of options.driverReference ?? []) if (driverById.has(id)) {
      // Σscale−positive+negative=reference，positive+negative=|Σscale−reference|。
      const row = sumRow(id, N);
      row[referencePositive.get(id)!] = -1;
      row[referenceNegative.get(id)!] = 1;
      candidateOnlyRows.add(A.length);
      A.push(row); b.push(reference);
    }
    for (const [material, rawCap] of options.externalImportCaps ?? []) {
      const positive = extP.get(material), negative = extN.get(material);
      const slack = externalImportCapSlack.get(material);
      if (positive == null || negative == null || slack == null) continue;
      // extP−extN 是 UI 所见的净外部输入。加非负 slack 将其硬封顶到 cap，
      // 仍允许原有输出方向，不会把平衡口误改成只进口。
      const row = new Array<number>(N).fill(0);
      row[positive] = 1;
      row[negative] = -1;
      row[slack] = 1;
      candidateOnlyRows.add(A.length);
      A.push(row); b.push(Math.max(0, rawCap));
    }
    for (const m of exports) { const row = new Array<number>(N).fill(0); row[extP.get(m)!] = 1; A.push(row); b.push(0); } // ⑤ 只排不进:extP=0(进口禁止)→ 缺口不可行=硬冲突
    for (const m of imports) { const row = new Array<number>(N).fill(0); row[extN.get(m)!] = 1; A.push(row); b.push(0); } // ⑥ 只进不排:extN=0(外排禁止)→ 盈余即不可行
    const c = new Array<number>(N).fill(0); // 目标:min Σ discrete台数 + ε·其余规模 + 每外流各自权重(默认 ε,软排放口更高)
    for (const d of g.drivers) d.recipes.forEach((_, ri) => { c[scaleIdx.get(`${d.id}#${ri}`)!] = d.discrete ? 1 : EPS; });
    for (const [m, k] of extP) c[k] = settledBreakpointMats.has(m) ? 0 : bPenIn.get(m) ?? EPS; // extP=进口(净喂入+)→ 进口权重
    for (const [m, k] of extN) c[k] = settledBreakpointMats.has(m) ? 0 : (bPen.get(m) ?? EPS) + (exportPen.get(m) ?? 0); // extN=外排(净流出−)→ 外排权重
    // 成对普通开口各按自身流量付 ε 成本，不能仅按相减后的净额付成本。
    // 净变量仍参与原守恒/方向/容量约束及获准外补的来源惩罚，也直接用于最优面区间认证。
    for (const m of settledBreakpointMats) for (const d of g.drivers) d.recipes.forEach((recipe, ri) => {
      c[scaleIdx.get(`${d.id}#${ri}`)!] += EPS
        * (materialFlowRate(recipe, m, 'input') + materialFlowRate(recipe, m, 'output'));
    });
    for (const [key, pen] of sourceScalePen) { const i = scaleIdx.get(key); if (i != null) c[i] += pen; }
    for (const [key, pen] of sinkScalePen) { const i = scaleIdx.get(key); if (i != null) c[i] += pen; }
    for (const [m, pen] of importPen) { const k = extP.get(m); if (k != null) c[k] += pen; }        // 边优先级:低优先进口惩罚
    return { A, b, c, N, extP, extN, referencePositive, referenceNegative, minUtilization, breakpointAllocations, candidateOnlyRows };
  };

  const allPins = new Set([...bMat.entries()].filter(([, v]) => v != null).map(([m]) => m));
  const allCounts = new Set(g.drivers.filter((d) => d.fixedCount != null).map((d) => d.id));
  const allCaps = new Set(g.drivers.filter((d) => d.capCount != null).map((d) => d.id));
  const lp = assemble(allPins, allCounts, allCaps);
  if (options.inspectActivityDomain) {
    options.inspectActivityDomain({ A: lp.A, b: lp.b, n: lp.N, indices: scaleIdx, externalInputs: lp.extP });
    return { status: 'determined', edges: [], scales: [], externals: [] };
  }
  // Keep the original constraint domain separate from numerical locks of preceding objectives.
  // A failed certificate must not turn its chosen numerical vertex into a proof of uniqueness.
  // Drop unsupported source surrogates and solver-selected branch/count/cap
  // rows. If verification fails, none of these candidate assumptions proves a
  // source quantity or downstream zero. The remaining domain is a relaxation,
  // so zeros implied by its original constraints remain safe.
  const hardRows = lp.A.flatMap((_, row) => lp.candidateOnlyRows.has(row) ? [] : [row]);
  const hardA = hardRows.map((row) => lp.A[row]), hardb = hardRows.map((row) => lp.b[row]);
  const unverifiedVariables = new Set<number>();
  const certificateIssues: Array<{ reason: string; variables: number[] }> = [];
  let hardZeros: Set<number> | undefined;
  let hardRowVariables: number[][] | undefined;
  let hardRowsByVariable: number[][] | undefined;
  const verificationDependencies = (variables: readonly number[]): number[] => {
    // A tentative integer zero can disappear during LP presolve and separate
    // a failed block from its consumers. Reconnect in the original hard domain;
    // only zeros proved there may separate genuinely independent blocks.
    if (!hardRowVariables || !hardRowsByVariable) {
      hardZeros ??= new Set(lpForcedZeroIndices(hardA, hardb, lp.N));
      hardRowVariables = hardA.map((row) => row.flatMap((value, variable) => (
        value !== 0 && !hardZeros!.has(variable) ? [variable] : []
      )));
      hardRowsByVariable = Array.from({ length: lp.N }, () => [] as number[]);
      hardRowVariables.forEach((members, row) => members.forEach((variable) => hardRowsByVariable![variable].push(row)));
    }
    const affected = new Set(variables);
    const pending = variables.filter((variable) => !hardZeros!.has(variable));
    const seenRows = new Set<number>();
    for (let index = 0; index < pending.length; index++) for (const row of hardRowsByVariable[pending[index]]) {
      if (seenRows.has(row)) continue;
      seenRows.add(row);
      for (const variable of hardRowVariables[row]) if (!affected.has(variable)) {
        affected.add(variable);
        pending.push(variable);
      }
    }
    return [...affected];
  };
  // A new pin's retained input is a hard fact. If its source cannot be compiled
  // within the exact-arithmetic budget, the rounded fallback is only a candidate.
  // In particular, distinct display inputs can encode the same g/s double; do
  // not silently certify the less precise one or reuse its cached result.
  // A source rational that exceeds the exact compiler's budget is a test-time
  // verification concern, not a reason to suppress an otherwise usable numeric
  // result in the product. Numeric mode keeps the already assembled number row.
  const unsupportedLimits = requireExactVerification
    ? [...bExact.keys()].filter((material) => !sourceLimits.has(material))
    : [];
  if (unsupportedLimits.length > 0) {
    const affected = verificationDependencies(unsupportedLimits.flatMap((material) => (
      [lp.extP.get(material), lp.extN.get(material)].filter((index): index is number => index != null)
    )));
    affected.forEach((variable) => unverifiedVariables.add(variable));
    certificateIssues.push({ reason: 'source-boundary-unverified', variables: affected });
  }
  const unsupportedBreakpointSources = requireExactVerification
    ? breakpointSupplies.filter((supply) => supply.exactTarget && !breakpointBudgetSources.has(supply.id))
    : [];
  const unsupportedBreakpointFairness = requireExactVerification && lp.minUtilization != null
    ? [...breakpointTargets].filter(([material, target]) => target.certain && target.exactTarget && !breakpointFairSources.has(material))
    : [];
  if (unsupportedBreakpointSources.length || unsupportedBreakpointFairness.length) {
    const materials = new Set([
      ...unsupportedBreakpointSources.map((supply) => supply.material),
      ...unsupportedBreakpointFairness.map(([material]) => material),
    ]);
    const affected = verificationDependencies(lp.breakpointAllocations
      .filter((allocation) => materials.has(allocation.supply.material)).map((allocation) => allocation.index));
    affected.forEach((variable) => unverifiedVariables.add(variable));
    certificateIssues.push({ reason: 'breakpoint-source-unverified', variables: affected });
  }
  const recordVerification = (result: ReturnType<typeof lpMin>) => {
    if (result.optimalFaceCertificateComplete !== false) return;
    const variables = result.unverifiedVariableIndices
      ?? Array.from({ length: lp.N }, (_, index) => index);
    verificationDependencies(variables).forEach((variable) => unverifiedVariables.add(variable));
    certificateIssues.push(...(result.certificateIssues?.length
      ? result.certificateIssues
      : [{ reason: 'verification-incomplete', variables }]).map((issue) => ({
        ...issue, variables: verificationDependencies(issue.variables),
      })));
  };
  let breakpointImportObjective: number[] | undefined;
  let fairObjective: number[] | undefined;
  let demandExcessObjective: number[] | undefined;
  let materialEntitiesObjective: number[] | undefined;
  let materialActivityObjective: number[] | undefined;
  let supplyObjective: number[] | undefined;
  let residualExportObjective: number[] | undefined;
  let referenceObjective: number[] | undefined;
  let sourcePriorityObjective: number[] | undefined;
  let sinkPriorityObjective: number[] | undefined;
  let requiredNumericStageFailed = false;
  const preliminaryZeroPins = new Set<number>();
  const appendCertifiedZeroPins = (result: ReturnType<typeof lpMin>): boolean => {
    recordVerification(result);
    // 对前序词典序目标，必须固定 exact rc>0 的完整集合；面向最终 UI 的
    // 1e-7 certifiedZeroIndices 会遗漏微正 rc，不能等价替代 c·x=V*。
    // 局部失败时仍使用已验证独立块的安全 pins，避免后面的数值 fallback
    // 把无关块一起耦合成未验证；失败块本身不会导出任何 reduced-cost pin。
    for (const variable of result.allPositiveReducedCostIndices ?? []) {
      if (preliminaryZeroPins.has(variable)) continue;
      preliminaryZeroPins.add(variable);
      const row = new Array<number>(lp.N).fill(0);
      row[variable] = 1;
      lp.A.push(row);
      lp.b.push(0);
    }
    return result.optimalFaceCertificateComplete === true;
  };
  const appendObjectiveLock = (objective: number[], solution: number[]) => {
    const scale = Math.max(...objective.map(Math.abs));
    if (!(scale > 0) || !Number.isFinite(scale)) return;
    // Equality feasibility is measured in equation units. Normalize every
    // numeric objective lock to the same deliberate lexicographic scale so a
    // small cost vector (for example 1e-6 per process) cannot turn the 1e-6
    // equation tolerance into visible machine movement on a later range solve.
    const row = objective.map((coefficient) => coefficient / scale * STRICT_LEX_SCALE);
    const rhs = dot(row, solution);
    if (row.every(Number.isFinite) && Number.isFinite(rhs)) {
      lp.A.push(row);
      lp.b.push(rhs);
      return;
    }
    // Normalization itself must not turn a finite objective value into an
    // infinite equality. At the representational ceiling, retain the original
    // objective scale; this may be less well conditioned, but it preserves the
    // solved lexicographic value instead of manufacturing a conflict.
    const originalRhs = dot(objective, solution);
    if (objective.every(Number.isFinite) && Number.isFinite(originalRhs)) {
      lp.A.push([...objective]);
      lp.b.push(originalRhs);
    }
  };
  const stageMin = options.fastProbe && options.exactVerification === false
    ? createNumericProbeSession(createLpStageSession(), g.drivers.filter(driver => driver.discrete && driver.fixedCount == null)
      .map(driver => driver.recipes.map((_, index) => scaleIdx.get(`${driver.id}#${index}`)!))) : createLpStageSession();
  // Explicit output quantities win over all surplus preferences. Each integer
  // candidate solves this objective again in its own feasible domain; no rounded
  // process is required to preserve an unattainable continuous optimum.
  const runSurplusStage = (objective: number[]) => {
    const optimized = stageMin(lp.A, lp.b, objective, { certifyOptimalFace });
    if (optimized.status === 'optimal' && optimized.x) {
      if (!appendCertifiedZeroPins(optimized)) appendObjectiveLock(objective, optimized.x);
    } else requiredNumericStageFailed = true;
  };
  // 剪开的两侧始终可以结算真实缺口，但不能为了利用余量而创造外补。
  // 原始数量、需求、供给上限及全部处理仍是硬约束；先在这些条件下最小化
  // 断点净进口，再继承有限供给。整数候选及其松弛界使用同一词典序。
  const importCost = new Array<number>(lp.N).fill(0);
  for (const boundary of g.boundaries) if (boundary.minimizeImport && !boundary.exportOnly) {
    const index = lp.extP.get(boundary.material);
    if (index != null) importCost[index] = STRICT_LEX_SCALE;
  }
  if (importCost.some((value) => value !== 0)) {
    breakpointImportObjective = importCost;
    runSurplusStage(importCost);
  }
  const hasHeldStock = [...surplusPolicies.values()].includes('hold');
  if (hasHeldStock) {
    const demandCost = new Array<number>(lp.N).fill(0);
    for (const material of demandedOutputMats) {
      // A pool with an explicit stock policy already separates its reserved
      // delivery from leftover stock. Minimizing its total external flow would
      // force "deliver 20, hold the remaining 80" to process those 80 instead.
      if (surplusPolicies.has(material)) continue;
      const amount = -(bMat.get(material) ?? 0);
      demandCost[lp.extN.get(material)!] = STRICT_LEX_SCALE / amount;
      demandCost[lp.extP.get(material)!] = -STRICT_LEX_SCALE / amount;
    }
    if (demandCost.some((value) => value !== 0)) {
      demandExcessObjective = demandCost;
      runSurplusStage(demandCost);
    }
  }
  // 整数刚需已经认证后，有限来源被固定在原整数值；余量收尾只推动所选
  // 路径的末端断点输出。直接优化末端而非首跳消费，避免把资源搬到中间
  // 材料后就算作“已利用”。当前规划只允许一个末端，故无需跨量纲公平化。
  if (options.residualExportTargets?.size) {
    const cResidualExport = new Array<number>(lp.N).fill(0);
    for (const material of options.residualExportTargets) {
      const positive = lp.extP.get(material), negative = lp.extN.get(material);
      if (positive != null) cResidualExport[positive] += STRICT_LEX_SCALE;
      if (negative != null) cResidualExport[negative] -= STRICT_LEX_SCALE;
    }
    residualExportObjective = cResidualExport;
    const optimized = stageMin(lp.A, lp.b, cResidualExport, { certifyOptimalFace });
    if (optimized.status === 'optimal' && optimized.x && !appendCertifiedZeroPins(optimized)) {
      appendObjectiveLock(cResidualExport, optimized.x);
    } else if (optimized.status !== 'optimal' || !optimized.x) {
      requiredNumericStageFailed = true;
    }
  }
  // ── 固定输入利用(严格词典序，在断点外补最小化之后)──────────────────────
  // 单供给直接最大化 actual/max；多供给先最大化最低利用率，再最大化归一化利用率总和。
  // 每个输入仍受 ext≤maxImport 的硬上限约束，因此该阶段绝不会凭空增加可用资源。
  if (lp.minUtilization != null) {
    const cFair = new Array<number>(lp.N).fill(0);
    cFair[lp.minUtilization] = -STRICT_LEX_SCALE;
    fairObjective = cFair;
    const fair = stageMin(lp.A, lp.b, cFair, { certifyOptimalFace });
    if (fair.status === 'optimal' && fair.x) {
      if (!appendCertifiedZeroPins(fair)) {
        const row = new Array<number>(lp.N).fill(0);
        row[lp.minUtilization] = 1;
        lp.A.push(row);
        lp.b.push(fair.x[lp.minUtilization]);
      }
    } else {
      requiredNumericStageFailed = true;
    }
  }
  if (maximizeImports.size || breakpointTargets.size) {
    const cSupply = new Array<number>(lp.N).fill(0);
    for (const [m, target] of maximizeImports) {
      const pi = lp.extP.get(m), ni = lp.extN.get(m);
      if (pi == null || ni == null || target <= TOL) continue;
      cSupply[pi] -= STRICT_LEX_SCALE / target;
      cSupply[ni] += STRICT_LEX_SCALE / target;
    }
    for (const allocation of lp.breakpointAllocations) {
      cSupply[allocation.index] -= STRICT_LEX_SCALE / breakpointTargets.get(allocation.supply.material)!.target;
    }
    for (const supply of breakpointSupplies) if (!supply.certain) {
      // 多配方的可能产出不是几份独立固定供给。只减少当前方案实际产生但未被承接
      // 的量：AB联产与等量C若都被用完应同优，不能因两个range.max而奖励AB配方。
      const weight = STRICT_LEX_SCALE / breakpointTargets.get(supply.material)!.target;
      for (const driverId of supply.producerDriverIds) driverById.get(driverId)?.recipes.forEach((recipe, ri) => {
        cSupply[scaleIdx.get(`${driverId}#${ri}`)!] += weight * grossMaterialRate(recipe, supply.material, 'output');
      });
    }
    supplyObjective = cSupply;
    const supplied = stageMin(lp.A, lp.b, cSupply, { certifyOptimalFace });
    if (supplied.status === 'optimal' && supplied.x) {
      if (!appendCertifiedZeroPins(supplied)) {
        appendObjectiveLock(cSupply, supplied.x);
      }
    } else {
      requiredNumericStageFailed = true;
    }
  }
  // ── 严格优先级：来源必须先于去处；整数分支会在两者之间插入连续计划参考 ────────
  //  软惩罚 PRI(=0.02)太小,会被「每台离散=1」压过 → 高效低优先源把高优先挤掉(用户觉得「设了没用、奇怪」)。
  //  来源优先级先于去处：宁可把整数过产作为低优先盈余输出，也不能留下本可由图内来源消除的外补。
  const lockObjective = (objective: number[]) => {
    const optimized = stageMin(lp.A, lp.b, objective, { certifyOptimalFace });
    if (optimized.status === 'optimal' && optimized.x && !appendCertifiedZeroPins(optimized)) {
      appendObjectiveLock(objective, optimized.x);
    } else if (optimized.status !== 'optimal' || !optimized.x) {
      requiredNumericStageFailed = true;
    }
  };
  const cSourcePriority = new Array<number>(lp.N).fill(0);
  for (const [key, pen] of sourceScalePen) {
    const i = scaleIdx.get(key);
    if (i != null) cSourcePriority[i] += pen;
  }
  for (const [m, pen] of importPen) {
    const k = lp.extP.get(m);
    if (k != null) cSourcePriority[k] += pen;
  }
  const cSinkPriority = new Array<number>(lp.N).fill(0);
  for (const [key, pen] of sinkScalePen) {
    const i = scaleIdx.get(key);
    if (i != null) cSinkPriority[i] += pen;
  }
  for (const [m, pen] of exportPen) {
    const k = lp.extN.get(m);
    if (k != null) cSinkPriority[k] += pen;
  }
  const hasCost = (objective: number[]) => objective.some((value) => value !== 0);
  sourcePriorityObjective = hasCost(cSourcePriority) ? cSourcePriority : undefined;
  sinkPriorityObjective = hasCost(cSinkPriority) ? cSinkPriority : undefined;
  if (sourcePriorityObjective) lockObjective(sourcePriorityObjective);
  // Allowing stock must not trade hundreds of physical entities for a small
  // reduction in optional processing. Keep the existing preference for fewer
  // integer entities ahead of the stock-processing objective.
  if (hasHeldStock && g.drivers.some((driver) => driver.discrete)) {
    const entities = new Array<number>(lp.N).fill(0);
    for (const driver of g.drivers) if (driver.discrete) driver.recipes.forEach((_, index) => {
      entities[scaleIdx.get(`${driver.id}#${index}`)!] = 1;
    });
    materialEntitiesObjective = entities;
    runSurplusStage(entities);
  }
  // Merely allowing stock must not open an optional recycler just because its
  // g/s input savings outweigh the old epsilon-per-machine cost. Minimize the
  // selected pools' processing first; required downstream demands and all-stock
  // equations remain hard. This does not add a separate utilization pass.
  if (hasHeldStock) {
    const activity = new Array<number>(lp.N).fill(0);
    for (const driver of g.drivers) {
      driver.recipes.forEach((recipe, index) => {
        if ([...surplusPolicies].some(([material, policy]) => policy !== 'all'
          && grossMaterialRate(recipe, material, 'input') > TOL)) {
          activity[scaleIdx.get(`${driver.id}#${index}`)!] = 1;
        }
      });
    }
    if (activity.some((value) => value !== 0)) {
      materialActivityObjective = activity;
      runSurplusStage(activity);
    }
  }
  if (options.driverReference) {
    // 下游取整会改变上游需求，整数候选必须先重新遵守来源优先级；否则“贴近连续理想台数”
    // 会把上游停在 floor，再从低优先边界补缺口。reference 随后保护连续生产计划，最后才在
    // 同一整数计划内按去处优先级把余量推向真实消费者。
    const cReference = new Array<number>(lp.N).fill(0);
    for (const index of lp.referencePositive.values()) cReference[index] = 1;
    for (const index of lp.referenceNegative.values()) cReference[index] = 1;
    if (hasCost(cReference)) {
      referenceObjective = cReference;
      lockObjective(cReference);
    }
  }
  if (sinkPriorityObjective) lockObjective(sinkPriorityObjective);
  if (settledBreakpointMats.size > 0 && unverifiedVariables.size === 0) {
    // Advance surplus through unambiguous serial converters after honoring the
    // supply and priority objectives. Keep every legal outlet; zero is an explicit
    // preference on this optimal face, never a remembered integer-plan value.
    // Probe all targets together so graph order cannot choose a winner when two
    // otherwise local preferences conflict.
    const targets = new Set<number>();
    for (const candidate of serialSpillObjectives(g)) {
      const scale = scaleIdx.get(`${candidate.driverId}#0`);
      const upstream = lp.extN.get(candidate.upstream), downstream = lp.extN.get(candidate.downstream);
      if (scale == null || upstream == null || downstream == null) continue;
      const advance = new Array<number>(lp.N).fill(0);
      advance[scale] = 1;
      advance[upstream] = -candidate.inputRate;
      advance[downstream] = candidate.outputRate;
      // Reaching zero must be possible by this local conversion, without
      // reallocating its upstream producers or undoing a preceding priority.
      // Ambiguous numerical cancellation is conservatively left alone.
      if (lp.A.some((row) => dot(row, advance) !== 0)) continue;
      const spillCostChange = -(bPen.get(candidate.upstream) ?? EPS) * candidate.inputRate
        + (bPen.get(candidate.downstream) ?? EPS) * candidate.outputRate;
      if (spillCostChange > 0) continue;
      targets.add(upstream);
    }
    if (targets.size > 0) {
      const rows = [...targets].map((index) => {
        const row = new Array<number>(lp.N).fill(0);
        row[index] = 1;
        return row;
      });
      const trial = stageMin([...lp.A, ...rows], [...lp.b, ...rows.map(() => 0)],
        new Array<number>(lp.N).fill(0), { certifyOptimalFace });
      if (trial.status === 'optimal'
        && (!certifyOptimalFace || trial.optimalFaceCertificateComplete === true)) {
        lp.A.push(...rows);
        lp.b.push(...rows.map(() => 0));
      }
    }
  }
  const r = stageMin(lp.A, lp.b, lp.c, {
    certifyOptimalFace,
    retainExactPrimal: certifyOptimalFace && !!g.breakpointSupplyQueries?.length,
  });
  recordVerification(r);

  if (!requireExactVerification && !options.disableFixedCountConditioning
    && (requiredNumericStageFailed || r.status !== 'optimal' || !r.x)) {
    // Rebuild the whole lexicographic solve so a failed required stage cannot
    // silently drop a supply/priority lock, even if a later objective happens
    // to find some other feasible point.
    return solveMinMaxCore(g, { ...options, disableFixedCountConditioning: true });
  }
  if (r.status !== 'optimal' || !r.x) {
    if (unsupportedLimits.length > 0) {
      // The rounded surrogate cannot prove the original source constraints
      // infeasible. In particular, it must not authorize the import fallback.
      const reason = 'verification-incomplete' as const;
      return {
        status: 'underdetermined',
        scales: g.drivers.flatMap((driver) => driver.recipes.map((recipe) => ({
          driver: driver.id, recipe: recipe.id, value: 0, determined: false, indeterminateReason: reason,
        }))),
        edges: g.drivers.flatMap((driver) => [...new Set(driver.recipes.flatMap((recipe) => Object.keys(recipe.rates)))]
          .map((material) => ({
            driver: driver.id, material,
            dir: driver.recipes.reduce((sum, recipe) => sum + (recipe.rates[material] ?? 0), 0) < 0 ? 'in' as const : 'out' as const,
            value: 0, determined: false, indeterminateReason: reason,
          }))),
        externals: [...bMat].map(([material, value]) => ({
          material, value: 0, fixed: value != null, determined: false, indeterminateReason: reason,
        })),
        verification: { complete: false, issues: [{
          reason: 'source-boundary-unverified', driverIds: g.drivers.map((driver) => driver.id), materialIds: [...mats],
        }] },
      };
    }
    // 分支定界节点只关心“该分支是否可行”；临时上下界不应触发昂贵的用户约束 IIS 删除过滤。
    if (options.fastProbe) return { status: 'conflict', edges: [], scales: [], externals: [] };
    // 不可行 → IIS 删除过滤。方向约束也必须作为正式成员参与，否则会把无关的单向口全部报给 UI。
    let pins = new Set(allPins), counts = new Set(allCounts), caps = new Set(allCaps);
    let exports = new Set(exportOnly), imports = new Set(importOnly);
    const infeasibleWithout = (
      p: Set<Mat>,
      c: Set<string>,
      k: Set<string>,
      ex: Set<Mat>,
      im: Set<Mat>,
    ) => {
      const t = assemble(p, c, k, ex, im);
      return lpMin(t.A, t.b, t.c).status === 'infeasible';
    };
    for (const m of allPins) {
      const p2 = new Set(pins);
      p2.delete(m);
      if (infeasibleWithout(p2, counts, caps, exports, imports)) pins = p2;
    }
    for (const id of allCounts) {
      const c2 = new Set(counts);
      c2.delete(id);
      if (infeasibleWithout(pins, c2, caps, exports, imports)) counts = c2;
    }
    for (const id of allCaps) {
      const k2 = new Set(caps);
      k2.delete(id);
      if (infeasibleWithout(pins, counts, k2, exports, imports)) caps = k2;
    }
    for (const m of exportOnly) {
      const e2 = new Set(exports);
      e2.delete(m);
      if (infeasibleWithout(pins, counts, caps, e2, imports)) exports = e2;
    }
    for (const m of importOnly) {
      const i2 = new Set(imports);
      i2.delete(m);
      if (infeasibleWithout(pins, counts, caps, exports, i2)) imports = i2;
    }
    const constraints: SolverConstraintRef[] = [
      ...[...counts].map((id): SolverConstraintRef => {
        const driver = driverById.get(id)!;
        const origin = driver.fixedCountOrigin ?? 'user';
        return origin === 'solver'
          ? {
              id: `driver:${id}:fixed-count`,
              kind: 'derived-integer-count',
              driverId: id,
              value: driver.fixedCount!,
              origin: 'solver',
            }
          : {
              id: `driver:${id}:fixed-count`,
              kind: 'fixed-process-count',
              driverId: id,
              value: driver.fixedCount!,
              origin: 'user',
            };
      }),
      ...[...caps].map((id): SolverConstraintRef => ({
        id: `driver:${id}:capacity`,
        kind: 'process-capacity',
        driverId: id,
        value: driverById.get(id)!.capCount!,
        origin: 'user',
      })),
      ...[...pins].map((material): SolverConstraintRef => ({
        id: `boundary:${material}:fixed`,
        kind: 'fixed-boundary',
        material,
        value: bMat.get(material)!,
        origin: 'user',
      })),
      ...[...exports].map((material): SolverConstraintRef => ({
        id: `boundary:${material}:export-only`,
        kind: 'boundary-direction',
        material,
        direction: 'export-only',
        origin: exportOnlyOrigin.get(material) ?? 'user',
      })),
      ...[...imports].map((material): SolverConstraintRef => ({
        id: `boundary:${material}:import-only`,
        kind: 'boundary-direction',
        material,
        direction: 'import-only',
        origin: importOnlyOrigin.get(material) ?? 'user',
      })),
    ];
    return {
      status: 'conflict',
      edges: [],
      scales: [],
      externals: [],
      conflict: {
        driverIds: [...counts, ...caps],
        materialIds: Array.from(new Set([...pins, ...exports, ...imports])),
        phase: 'continuous',
        constraints,
      },
    };
  }

  const x = r.x, { N, extP, extN } = lp;
  const sourcePriority = sourcePriorityObjective ? dot(sourcePriorityObjective, x) : 0;
  const sinkPriority = sinkPriorityObjective ? dot(sinkPriorityObjective, x) : 0;
  const objective: LexicographicObjective = {
    breakpointImport: breakpointImportObjective ? dot(breakpointImportObjective, x) : 0,
    demandExcess: demandExcessObjective ? dot(demandExcessObjective, x) : 0,
    materialEntities: materialEntitiesObjective ? dot(materialEntitiesObjective, x) : 0,
    materialActivity: materialActivityObjective ? dot(materialActivityObjective, x) : 0,
    residualExport: residualExportObjective ? dot(residualExportObjective, x) : 0,
    fairSupply: fairObjective ? dot(fairObjective, x) : 0,
    totalSupply: supplyObjective ? dot(supplyObjective, x) : 0,
    reference: referenceObjective ? dot(referenceObjective, x) : 0,
    sourcePriority,
    sinkPriority,
    // lp.c 为最终兼容 pass 仍包含两层优先级；证书中的 main 必须去重，避免 B&B 再比较一次。
    main: dot(lp.c, x) - sourcePriority - sinkPriority,
  };
  const attachObjective = <T extends SolveResult>(result: T): T => {
    Object.defineProperty(result, LEXICOGRAPHIC_OBJECTIVE, { value: objective });
    return result;
  };
  // The exact path describes the final optimal face by pinning every variable
  // with a positive reduced cost. Production deliberately skips that certificate,
  // so retain the ordinary numerical LP contract by locking the final objective
  // value before computing display ranges. Otherwise the range pass would inspect
  // the whole feasible domain and turn an already solved optimum into a false
  // "multiple solutions" result.
  if (!certifyOptimalFace && hasCost(lp.c)) {
    appendObjectiveLock(lp.c, x);
  }
  // Stock handling changes net disposal, never the real input/output sides of
  // a recipe. Keep both sides even when they cancel to zero in conservation.
  const reportedGrossMats = new Set(settledBreakpointMats);
  for (const driver of g.drivers) for (const recipe of driver.recipes) {
    for (const material of Object.keys(recipe.materialFlows ?? {})) {
      if (surplusPolicies.has(material)) reportedGrossMats.add(material);
    }
  }
  const edgeCoefficients = (driver: DriverNode) => {
    const byMaterial = new Map<Mat, {
      net: number[];
      netRate: number;
      materialFlow?: { input: number[]; output: number[] };
    }>();
    const coefficientsFor = (material: Mat) => {
      let coefficients = byMaterial.get(material);
      if (!coefficients) {
        coefficients = { net: new Array<number>(N).fill(0), netRate: 0 };
        byMaterial.set(material, coefficients);
      }
      return coefficients;
    };
    driver.recipes.forEach((recipe, recipeIndex) => {
      const index = scaleIdx.get(`${driver.id}#${recipeIndex}`)!;
      for (const [material, rate] of Object.entries(recipe.rates)) {
        if (!rate) continue;
        const coefficients = coefficientsFor(material);
        coefficients.net[index] += rate;
        coefficients.netRate += rate;
      }
      for (const material of reportedGrossMats) {
        const input = materialFlowRate(recipe, material, 'input');
        const output = materialFlowRate(recipe, material, 'output');
        if (!(input > 0 || output > 0)) continue;
        // 同一配方等量产耗时净系数为零，仍须保留这一条原 driver/material 边发布两侧。
        const coefficients = coefficientsFor(material);
        const flow = coefficients.materialFlow ??= {
          input: new Array<number>(N).fill(0),
          output: new Array<number>(N).fill(0),
        };
        flow.input[index] += input;
        flow.output[index] += output;
      }
    });
    return byMaterial;
  };
  if (options.fastProbe) {
    const snapNearInteger = (value: number) => {
      const rounded = Math.round(value);
      return Math.abs(value - rounded) <= 1e-9 ? rounded : value;
    };
    const scales: ScaleResult[] = [];
    for (const d of g.drivers) d.recipes.forEach((recipe, recipeIndex) => {
      const i = scaleIdx.get(`${d.id}#${recipeIndex}`)!;
      const value = d.discrete && d.recipes.length === 1 ? snapNearInteger(x[i]) : x[i];
      scales.push({ driver: d.id, recipe: recipe.id, value, determined: false });
    });
    const externals: ExternalResult[] = [];
    for (const [material, positiveIndex] of extP) {
      externals.push({
        material,
        value: x[positiveIndex] - x[extN.get(material)!],
        determined: false,
        fixed: bMat.get(material) != null,
      });
    }
    const edges: EdgeResult[] = [];
    for (const d of g.drivers) {
      for (const [material, coefficients] of edgeCoefficients(d)) {
        edges.push({
          driver: d.id,
          material,
          dir: coefficients.netRate >= 0 ? 'out' : 'in',
          value: Math.abs(dot(coefficients.net, x)),
          determined: false,
          ...(coefficients.materialFlow ? {
            materialFlow: {
              input: { value: Math.max(0, dot(coefficients.materialFlow.input, x)), determined: false },
              output: { value: Math.max(0, dot(coefficients.materialFlow.output, x)), determined: false },
            },
          } : {}),
        });
      }
    }
    return attachObjective({ status: 'underdetermined', edges, scales, externals });
  }
  // Hard zeros preserve the feasible domain; positive reduced costs restrict a verified
  // optimum. Keep both separate from a representative solution's accidental zero flows.
  const certifiedZero = new Set([
    ...preliminaryZeroPins,
    ...(r.forcedZeroIndices ?? []),
    ...(r.certifiedZeroIndices ?? []),
  ]);
  const makeFace = (zeroVariables: ReadonlySet<number>) => {
    const variables = Array.from({ length: N }, (_, variable) => variable)
      .filter((variable) => !zeroVariables.has(variable));
    const A: number[][] = [], b: number[] = [];
    for (let row = 0; row < lp.A.length; row++) {
      const projected = variables.map((variable) => lp.A[row][variable]);
      if (projected.every((value) => value === 0) && lp.b[row] === 0) continue;
      A.push(projected); b.push(lp.b[row]);
    }
    const nullspace = solveLinear(A, b, variables.length).nullspace.map((direction) => {
      const expanded = new Array<number>(N).fill(0);
      variables.forEach((variable, index) => { expanded[variable] = direction[index]; });
      return expanded;
    });
    // Every range uses this same projected domain. Each objective starts from
    // its own copy of the prepared feasible basis, including min/max pairs.
    const query = createLpQuerySession(A, b, variables.length);
    const range = (q: number[]) => {
      const objective = variables.map((variable) => q[variable]);
      const lo = query(objective), hi = query(objective.map((value) => -value));
      if (lo.status === 'infeasible' || hi.status === 'infeasible') return undefined;
      const min = lo.status === 'unbounded' ? -Infinity : lo.value;
      const max = hi.status === 'unbounded' ? Infinity : -hi.value;
      if (Number.isNaN(min) || Number.isNaN(max) || min > max + DET) return undefined;
      return { min, max };
    };
    return { nullspace, range };
  };
  const face = makeFace(certifiedZero);
  let exactFace: ReturnType<typeof makeFace> | undefined;
  const fixedGroups = g.drivers.filter((driver) => driver.fixedCountOrigin !== 'solver' && driver.fixedCount != null
    && Number.isFinite(driver.fixedCount) && driver.fixedCount >= 0).map((driver) => ({
    indices: driver.recipes.map((_, index) => scaleIdx.get(`${driver.id}#${index}`)!),
    value: driver.fixedCount!,
  }));
  const knownHardQuantity = (q: number[]): number | undefined => {
    hardZeros ??= new Set(lpForcedZeroIndices(hardA, hardb, N));
    const covered = new Set<number>();
    let value = 0;
    for (const group of fixedGroups) {
      const coefficient = q[group.indices[0]];
      // A multi-recipe pin fixes only the total. It cannot certify any one
      // recipe unless this quantity assigns the same coefficient to all of them.
      if (coefficient == null || coefficient === 0
        || !group.indices.every((index) => q[index] === coefficient)) continue;
      group.indices.forEach((index) => covered.add(index));
      value += coefficient * group.value;
    }
    if (!Number.isFinite(value) || q.some((coefficient, index) => coefficient !== 0
      && !covered.has(index) && !hardZeros!.has(index))) return undefined;
    return value;
  };
  type Determination = { determined: boolean; value?: number; rng?: { min: number; max: number }; indeterminateReason?: IndeterminateReason };
  const determinationCache = new Map<string, Determination>();
  const isStructurallyDetermined = (q: number[], nullspace: number[][]) => (
    nullspace.every((direction) => dot(q, direction) === 0)
  );
  const det = (q: number[]): Determination => {
    const key = q.join(',');
    const previous = determinationCache.get(key);
    if (previous) return previous;
    const remember = (value: Determination) => { determinationCache.set(key, value); return value; };
    // A quantity that is exactly the declared total of one or more user-fixed
    // drivers comes from the input constraint itself, not from the floating
    // representative chosen by the LP. Preserve that source value even when a
    // re-factored basis leaves a one-ULP tail such as 0.9999999999999999.
    const hardValue = knownHardQuantity(q);
    if (hardValue != null) return remember({ determined: true, value: hardValue });
    if ([...unverifiedVariables].some((variable) => q[variable] !== 0)) {
      // A constant on the hard nullspace is only unique *if* a feasible point
      // exists. It cannot validate a negative scale or a violated balance.
      // Retain source pins and original hard zeros, using their declared values
      // rather than the unverified numerical point or later objective locks.
      return remember({ determined: false, indeterminateReason: 'verification-incomplete' });
    }
    // A small derivative is not a proof of a small total range: a direction
    // coefficient below the old DOT_TOL can be multiplied by an enormous
    // feasible interval. Only an exact structural zero may skip the range LP.
    if (isStructurallyDetermined(q, face.nullspace)) return remember({ determined: true });
    const rng = face.range(q);
    if (!rng) return remember({
      determined: false,
      // In production the primary LP has already produced the usable answer.
      // A secondary display-range solve may conservatively lose the range, but
      // must not invalidate or hide that answer. Exact test mode keeps the
      // stricter signal so its certificate/range implementation stays audited.
      indeterminateReason: requireExactVerification ? 'verification-incomplete' : 'numeric-range-unavailable',
    });
    // Never scale this decision by the displayed magnitude: at 1e18, only a
    // few ULPs can still represent hundreds of real game units. A conservative
    // multiple-solution label keeps the usable primary value visible without
    // falsely claiming that such a range is unique.
    if (rng.max - rng.min < DET) return remember({ determined: true, rng });
    if (!requireExactVerification) {
      return remember({ determined: false, rng, indeterminateReason: 'multiple-solutions' });
    }
    // Preserve the existing 1e-7 near-tie policy, but distinguish it from actual
    // freedom on the exact optimum. A tiny cost difference is not a proof of two optima.
    exactFace ??= makeFace(new Set([...certifiedZero, ...(r.allPositiveReducedCostIndices ?? [])]));
    const exactlyFixedOnExactFace = isStructurallyDetermined(q, exactFace.nullspace);
    const exactRange = exactlyFixedOnExactFace ? undefined : exactFace.range(q);
    const nearTie = exactlyFixedOnExactFace
      || (exactRange != null && exactRange.max - exactRange.min < DET);
    if (!nearTie && !exactRange) return remember({ determined: false, indeterminateReason: 'verification-incomplete' });
    return remember({ determined: false, rng, indeterminateReason: nearTie ? 'near-tie' : 'multiple-solutions' });
  };
  const unit = (i: number) => { const e = new Array<number>(N).fill(0); e[i] = 1; return e; };
  const magRange = (lo: number, hi: number) => { const crosses = lo < -1e-9 && hi > 1e-9; const a = Math.abs(lo), bb = Math.abs(hi); return { min: crosses ? 0 : Math.min(a, bb), max: Math.max(a, bb) }; };
  const snapNearInteger = (value: number) => {
    const rounded = Math.round(value);
    return Math.abs(value - rounded) <= 1e-9 ? rounded : value;
  };

  const scales: ScaleResult[] = [];
  for (const d of g.drivers) d.recipes.forEach((rc, ri) => {
    const i = scaleIdx.get(`${d.id}#${ri}`)!;
    // 单配方离散驱动的求解值本应为整数；吸附单纯形留下的机器精度尾差，避免节点显示 2.0000000000000004。
    const dd = det(unit(i));
    const rawValue = dd.value ?? x[i];
    const value = d.discrete && d.recipes.length === 1 ? snapNearInteger(rawValue) : rawValue;
    scales.push({ driver: d.id, recipe: rc.id, value, determined: dd.determined,
      ...(dd.indeterminateReason ? { indeterminateReason: dd.indeterminateReason } : {}),
      ...(!dd.determined && dd.rng ? { range: dd.rng } : {}) });
  });
  const externals: ExternalResult[] = [];
  for (const [m, pi] of extP) {
    const q = unit(pi);
    q[extN.get(m)!] = -1;
    const dd = det(q);
    externals.push({
      material: m,
      value: dd.value ?? x[pi] - x[extN.get(m)!],
      determined: dd.determined,
      fixed: bMat.get(m) != null,
      ...(dd.indeterminateReason ? { indeterminateReason: dd.indeterminateReason } : {}),
      ...(dd.rng ? { range: dd.rng } : {}),
    });
  }
  const materialFlowResult = (coefficients: number[]): NonNullable<EdgeResult['materialFlow']>['input'] => {
    const result = det(coefficients);
    return {
      value: Math.max(0, result.value ?? dot(coefficients, x)),
      determined: result.determined,
      ...(result.indeterminateReason ? { indeterminateReason: result.indeterminateReason } : {}),
      ...(!result.determined && result.rng ? {
        range: { min: Math.max(0, result.rng.min), max: Math.max(0, result.rng.max) },
      } : {}),
    };
  };
  const edges: EdgeResult[] = [];
  for (const d of g.drivers) {
    for (const [material, coefficients] of edgeCoefficients(d)) {
      const dd = det(coefficients.net);
      const e: EdgeResult = {
        driver: d.id,
        material,
        dir: coefficients.netRate >= 0 ? 'out' : 'in',
        value: Math.abs(dd.value ?? dot(coefficients.net, x)),
        determined: dd.determined,
        ...(dd.indeterminateReason ? { indeterminateReason: dd.indeterminateReason } : {}),
      };
      if (!dd.determined && dd.rng) e.range = magRange(dd.rng.min, dd.rng.max);
      if (coefficients.materialFlow) e.materialFlow = {
        input: materialFlowResult(coefficients.materialFlow.input),
        output: materialFlowResult(coefficients.materialFlow.output),
      };
      edges.push(e);
    }
  }
  const breakpointSupplyFlows = g.breakpointSupplyQueries?.map((group) => {
    const coefficients = new Array<number>(N).fill(0);
    for (const driverId of group.regionDriverIds) driverById.get(driverId)?.recipes.forEach((recipe, ri) => {
      coefficients[scaleIdx.get(`${driverId}#${ri}`)!] += recipe.rates[group.material] ?? 0;
    });
    // 先扣掉本区已经消耗的份额；上一层实际送入本区的量可继续加工后送出。
    // 9入10出的自循环只有净1可供别区，不能把同一份内部周转量再次算作供给10。
    for (const allocation of lp.breakpointAllocations) if (allocation.supply.material === group.material
      && allocation.regionId === group.regionId) coefficients[allocation.index] += 1;
    const flow = materialFlowResult(coefficients);
    // 只有总量已被最优面证明唯一，才把认证代表点的精确 q·x 作为派生来源。
    // 例如 2×(13/3) 必须继续保留为 26/3，不能把舍入后的8.666…再写成硬等式。
    let exactValue = flow.determined ? rationalFromNumber(0) : undefined;
    if (exactValue) for (let index = 0; index < N; index++) {
      if (coefficients[index] === 0) continue;
      const coefficient = rationalFromNumber(coefficients[index]);
      const value = r.exactValues?.[index];
      const term = coefficient && value && multiplyRational(coefficient, value);
      exactValue = term && addRational(exactValue, term);
      if (!exactValue) break;
    }
    return { id: group.id, ...flow, ...(exactValue ? { exactValue } : {}) };
  });
  const allDet = scales.every((s) => s.determined)
    && edges.every((e) => e.determined && (!e.materialFlow || (e.materialFlow.input.determined && e.materialFlow.output.determined)))
    && externals.every((e) => e.determined);
  const verificationIssues = certificateIssues.map((issue) => {
    const variables = new Set(issue.variables);
    const affectedRecipes = g.drivers.flatMap((driver) => driver.recipes
      .filter((_, index) => variables.has(scaleIdx.get(`${driver.id}#${index}`)!)));
    return {
      reason: issue.reason,
      driverIds: g.drivers.filter((driver) => driver.recipes.some((_, index) => variables.has(scaleIdx.get(`${driver.id}#${index}`)!))).map((driver) => driver.id),
      // Closed materials have no external variable, but their conservation row
      // can still fail verification even when every incident scale is a source pin.
      materialIds: [...mats].filter((material) => variables.has(extP.get(material)!)
        || variables.has(extN.get(material)!) || affectedRecipes.some((recipe) => !!recipe.rates[material])),
    };
  });
  const pendingRange = [...determinationCache.values()].some((value) => value.indeterminateReason === 'verification-incomplete');
  const verificationComplete = verificationIssues.length === 0 && !pendingRange;
  return attachObjective({
    status: allDet && verificationComplete ? 'determined' : 'underdetermined', edges, scales, externals,
    ...(breakpointSupplyFlows ? { breakpointSupplyFlows } : {}),
    verification: {
      complete: verificationComplete,
      issues: verificationIssues.length > 0 || !pendingRange
        ? verificationIssues
        : [{ reason: 'range-verification', driverIds: [], materialIds: [] }],
    },
  });
}

// ============================================================================
// 整数版 min/max:离散驱动=整数台数。先求严格连续理想点，再以每个离散驱动
// 全部 recipe scale 之和为整数变量做 branch-and-bound：v≤floor(v*) / v≥ceil(v*)。
// 搜索词典序为固定供给利用 → 来源优先级 → 距连续理想点的 L1 距离 → 去处优先级 → 原 main；
// 分支产生的临时只出余量口因此只能吸收取整残余，不能反向截短原生产链。
// 节点预算耗尽返回显式 incomplete/underdetermined；只有穷尽整数树无叶子才报 integer-rounding 冲突。
// ============================================================================
export interface SolveIntMinMaxOptions {
  /** 分支节点上限；用于同步求解的确定性运算预算，而非依赖机器速度的墙钟超时。 */
  maxSearchNodes?: number;
  /**
   * 运行 BigInt 精确证书并允许其影响发布状态。画布产品路径关闭；默认开启仅供
   * 求解器专项检查继续覆盖精确认证实现。
   */
  exactVerification?: boolean;
}

interface SolveIntCoreOptions extends SolveIntMinMaxOptions {
  /** 第二轮局部加工只允许使用基准解已经使用的图外输入。 */
  residualImportCaps?: ReadonlyMap<Mat, number>;
  /** 第二轮局部加工严格最大化的末端断点；首版只允许一个，避免跨量纲合并。 */
  residualExportTargets?: ReadonlySet<Mat>;
  /** 第二轮保持已认证来源整数不变，同时让它继续参与候选的精确物化。 */
  residualDriverBounds?: ReadonlyMap<string, DriverSearchBound>;
  /** 防止认证后的收尾再次递归生成同一批余量预算。 */
  skipResidualFinish?: boolean;
}

export function solveIntMinMax(g: Graph, options: SolveIntMinMaxOptions = {}): SolveResult {
  const prepared = prepareBreakpointSupplies(g, (graph) => solveIntMinMaxCore(graph, options, true));
  const base = withBreakpointSupplyVerification(prepared, solveIntMinMaxCore(prepared, options));
  return withMaterialSurplusBalances(prepared, base);
}

type ResidualFinishOutcome = {
  result?: SolveResult;
  exploredNodes: number;
  pending: boolean;
};

function finishIntegerBreakpointResidual(
  graph: Graph,
  base: SolveResult,
  options: SolveIntCoreOptions,
): ResidualFinishOutcome | undefined {
  if (options.skipResidualFinish || graph.boundaries.some((boundary) => boundary.surplusPolicy === 'hold')
    || base.status !== 'determined'
    || base.verification?.complete !== true || base.integerSearch?.complete !== true) return undefined;
  const plan = deriveBreakpointResidualPlan(graph, base);
  if (plan.supplies.length === 0) return undefined;
  const terminalTargets = new Set(plan.supplies.flatMap((supply) => supply.targetMaterials));
  if (terminalTargets.size !== 1) return undefined;

  const totalBudget = Math.max(0, Math.floor(options.maxSearchNodes ?? 512));
  const baseExplored = base.integerSearch.exploredNodes;
  // The residual pass shares the caller's public node budget with the base
  // search. An internal sub-cap would make a graph report `node-budget` even
  // when most of the advertised budget was still unused.
  const remaining = Math.max(0, totalBudget - baseExplored);
  if (remaining === 0) return { exploredNodes: baseExplored, pending: true };

  const eligible = new Set(plan.eligibleDriverIds);
  const frozenDriverIds = new Set(plan.supplies.flatMap((supply) => supply.producerDriverIds));
  const sourceBounds = new Map<string, DriverSearchBound>();
  for (const driverId of frozenDriverIds) {
    const driver = graph.drivers.find((candidate) => candidate.id === driverId);
    const scales = base.scales.filter((scale) => scale.driver === driverId);
    if (!driver || scales.length === 0
      || scales.some((scale) => !scale.determined || !Number.isFinite(scale.value))) return undefined;
    const raw = scales.reduce((sum, scale) => sum + scale.value, 0);
    const nearestInteger = Math.round(raw);
    if (driver.discrete) {
      if (Math.abs(raw - nearestInteger) > TOL) return undefined;
      if (driver.fixedCount == null || driver.fixedCountOrigin === 'solver') {
        sourceBounds.set(driverId, { min: nearestInteger, max: nearestInteger });
      }
    } else if (driver.fixedCount == null || driver.fixedCountOrigin === 'solver') {
      return undefined;
    }
  }

  const baseExternal = new Map(base.externals.map((external) => [external.material, external.value]));
  const residualSourceMaterials = new Set(plan.supplies.map((supply) => supply.material));
  const importCaps = new Map<Mat, number>();
  const seenImports = new Set<Mat>();
  for (const boundary of graph.boundaries) {
    if (seenImports.has(boundary.material)) continue;
    seenImports.add(boundary.material);
    if (!boundary.exportOnly) importCaps.set(boundary.material, Math.max(0, baseExternal.get(boundary.material) ?? 0));
  }

  // LP bases and an integral root can otherwise inherit caller array order.
  // Canonicalize the private proposal/certification graph so equal integer
  // routes settle consistently when a canvas or imported archive is reversed.
  const stableCompare = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
  const residualGraph: Graph = {
    ...graph,
    drivers: [...graph.drivers]
      .sort((left, right) => stableCompare(left.id, right.id))
      .map((driver) => ({
        ...driver,
        recipes: [...driver.recipes].sort((left, right) => stableCompare(left.id, right.id)),
      })),
    // Boundary order is part of the existing first-per-material normalization;
    // preserve it so this private solve cannot select a different duplicate.
    boundaries: [...graph.boundaries],
  };
  const eligibleDiscreteIds = graph.drivers.filter((driver) => (
    eligible.has(driver.id) && driver.discrete
    && (driver.fixedCount == null || driver.fixedCountOrigin === 'solver')
  )).map((driver) => driver.id);
  if (eligibleDiscreteIds.length === 0) return undefined;

  // The terminal objective discovers which downstream integer counts best use
  // the finite source. Its numeric point is only a proposal: a second pass
  // materializes those integers in the original objective domain and must
  // certify the complete result before anything is published.
  const proposalOptions: SolveIntCoreOptions = {
    maxSearchNodes: remaining,
    exactVerification: options.exactVerification,
    residualImportCaps: importCaps,
    residualExportTargets: terminalTargets,
    residualDriverBounds: sourceBounds,
    skipResidualFinish: true,
  };
  const proposal = solveIntMinMaxCore(residualGraph, proposalOptions);
  let refinedExplored = proposal.integerSearch?.exploredNodes ?? 0;
  if (proposal.integerSearch?.complete === false) {
    return { result: proposal, exploredNodes: baseExplored + refinedExplored, pending: true };
  }
  if (proposal.status === 'conflict' || proposal.integerSearch?.complete !== true) return undefined;
  const proposalRangeUnavailable = [
    ...proposal.scales.map((scale) => scale.indeterminateReason),
    ...proposal.externals.map((external) => external.indeterminateReason),
    ...proposal.edges.flatMap((edge) => [
      edge.indeterminateReason,
      edge.materialFlow?.input.indeterminateReason,
      edge.materialFlow?.output.indeterminateReason,
    ]),
  ].some((reason) => reason === 'numeric-range-unavailable');
  // Residual settlement is an optional refinement of an already certified
  // base solution. A numerically unverifiable proposal must never replace that
  // base: there is no certified evidence that the original graph became
  // ambiguous or infeasible. A verified non-unique residual face remains an
  // honest underdetermined result, because choosing one equal route would be an
  // arbitrary user-visible decision.
  if (proposal.verification?.complete !== true || proposalRangeUnavailable) return undefined;
  if (proposal.status !== 'determined') {
    return {
      result: {
        ...proposal,
        integerSearch: {
          ...proposal.integerSearch,
          exploredNodes: baseExplored + refinedExplored,
          nodeBudget: totalBudget,
        },
      },
      exploredNodes: baseExplored + refinedExplored,
      pending: false,
    };
  }
  const settledCounts = new Map<string, number>();
  for (const driverId of eligibleDiscreteIds) {
    const raw = proposal.scales.filter((scale) => scale.driver === driverId)
      .reduce((sum, scale) => sum + scale.value, 0);
    const integer = Math.round(raw);
    if (!Number.isFinite(raw) || Math.abs(raw - integer) > TOL) return undefined;
    settledCounts.set(driverId, integer);
  }

  const certificationBudget = Math.max(0, remaining - refinedExplored);
  if (certificationBudget === 0) {
    return { result: proposal, exploredNodes: baseExplored + refinedExplored, pending: true };
  }
  const certificationGraph: Graph = {
    ...residualGraph,
    // These are internal candidate assumptions, equivalent to the integer
    // vector materialized by branch-and-bound. They never escape into the
    // source graph and are accepted only after the checks below.
    drivers: residualGraph.drivers.map((driver) => settledCounts.has(driver.id)
      ? { ...driver, fixedCount: settledCounts.get(driver.id), fixedCountOrigin: 'user' as const }
      : driver),
  };
  const certificationOptions: SolveIntCoreOptions = {
    maxSearchNodes: certificationBudget,
    exactVerification: options.exactVerification,
    skipResidualFinish: true,
  };
  let refined = solveIntMinMaxCore(certificationGraph, certificationOptions);
  refinedExplored += refined.integerSearch?.exploredNodes ?? 0;
  const needsBasisRetry = refined.status !== 'conflict'
    && refined.integerSearch?.complete !== false
    && refined.verification?.complete !== true
    && refined.verification?.issues.some((issue) => (
      ['primal-infeasible', 'singular-basis', 'negative-reduced-cost'].includes(issue.reason)
    ));
  const retryBudget = Math.max(0, remaining - refinedExplored);
  if (needsBasisRetry && retryBudget > 0) {
    const retry = solveIntMinMaxCore(
      {
        ...certificationGraph,
        drivers: [...certificationGraph.drivers].reverse(),
        boundaries: [...certificationGraph.boundaries].reverse(),
      },
      { ...certificationOptions, maxSearchNodes: retryBudget },
    );
    refinedExplored += retry.integerSearch?.exploredNodes ?? 0;
    if (retry.status === 'determined' && retry.verification?.complete === true) refined = retry;
  }
  const exploredNodes = baseExplored + refinedExplored;
  if (refined.integerSearch?.complete === false) {
    return { result: refined, exploredNodes, pending: true };
  }
  if (refined.status !== 'determined' || refined.verification?.complete !== true) return undefined;

  // The second pass may optimize only the path selected by the terminal
  // breakpoint. Any movement elsewhere would be a different user decision, so
  // reject that candidate instead of silently changing an independent branch.
  for (const driver of graph.drivers) {
    if (eligible.has(driver.id)) continue;
    const before = new Map(base.scales
      .filter((scale) => scale.driver === driver.id)
      .map((scale) => [scale.recipe, scale] as const));
    const after = new Map(refined.scales
      .filter((scale) => scale.driver === driver.id)
      .map((scale) => [scale.recipe, scale] as const));
    if (before.size !== after.size || [...before].some(([recipeId, scale]) => {
      const settled = after.get(recipeId);
      return !scale.determined || !settled?.determined
        || Math.abs(scale.value - settled.value) > TOL;
    })) return undefined;
  }

  const refinedExternal = new Map(refined.externals.map((external) => [external.material, external.value]));
  for (const [material, cap] of importCaps) {
    if (Math.max(0, refinedExternal.get(material) ?? 0) > cap + TOL) return undefined;
  }
  let improved = false;
  for (const supply of plan.supplies) {
    const before = Math.max(0, -(baseExternal.get(supply.material) ?? 0));
    const after = Math.max(0, -(refinedExternal.get(supply.material) ?? 0));
    if (after > before + TOL) return undefined;
    if (after < before - TOL) {
      const targetBefore = supply.targetMaterials.reduce((sum, material) => (
        sum + Math.max(0, -(baseExternal.get(material) ?? 0))
      ), 0);
      const targetAfter = supply.targetMaterials.reduce((sum, material) => (
        sum + Math.max(0, -(refinedExternal.get(material) ?? 0))
      ), 0);
      if (targetAfter <= targetBefore + TOL) return undefined;
      for (const material of supply.pathMaterials) {
        const pathBefore = Math.max(0, -(baseExternal.get(material) ?? 0));
        const pathAfter = Math.max(0, -(refinedExternal.get(material) ?? 0));
        if (pathAfter > pathBefore + TOL) return undefined;
      }
      improved = true;
    }
  }
  for (const boundary of graph.boundaries) if (boundary.balanceBreakpoint && (boundary.exportOnly || boundary.minimizeImport)) {
    if (residualSourceMaterials.has(boundary.material)) continue;
    const before = Math.max(0, -(baseExternal.get(boundary.material) ?? 0));
    const after = Math.max(0, -(refinedExternal.get(boundary.material) ?? 0));
    if (after < before - TOL) return undefined;
  }
  if (!improved) return undefined;
  return {
    result: {
      ...refined,
      integerSearch: { complete: true, exploredNodes, nodeBudget: totalBudget },
    },
    exploredNodes,
    pending: false,
  };
}

function solveIntMinMaxCore(g: Graph, options: SolveIntCoreOptions = {}, continuousOnly = false): SolveResult {
  assertStrictClosedMaterials(g);
  const withConflictPhase = (result: SolveResult, phase: SolverConflictPhase): SolveResult => (
    result.status === 'conflict'
      ? { ...result, conflict: { driverIds: [], materialIds: [], ...result.conflict, phase } }
      : result
  );
  const explicitSupplyMats = new Set(g.boundaries
    .filter((boundary) => boundary.surplusPolicy !== 'hold' && (boundary.maximizeImport || (boundary.penaltyIn ?? 0) < 0))
    .map((boundary) => boundary.material));
  const supplyTargets = g.boundaries
    .map((boundary) => ({
      material: boundary.material,
      target: boundaryLimit(boundary),
      maximize: boundary.surplusPolicy !== 'hold' && (boundary.maximizeImport || (boundary.penaltyIn ?? 0) < 0),
    }))
    .filter((boundary): boundary is { material: Mat; target: number; maximize: true } => (
      boundary.maximize && boundary.target != null && boundary.target > TOL
    ));
  // 只有普通需求图可以把全部内部产物视为共同的取整余量域。固定供给图必须先验证唯一
  // 供给断点；否则任何“全开”回退都会把本应闲置的供给拉进歧义出口。
  const mayOpenAllSearchSpills = supplyTargets.length === 0;
  const supplyMetric = (result: SolveResult): [number, number] => {
    if (result.status === 'conflict' || supplyTargets.length === 0) return [-Infinity, -Infinity];
    const ratios = supplyTargets.map(({ material, target }) => {
      const actual = result.externals.find((external) => external.material === material)?.value ?? 0;
      return Math.max(0, Math.min(1, actual / target));
    });
    return [Math.min(...ratios), ratios.reduce((sum, ratio) => sum + ratio, 0)];
  };
  const betterSupply = (left: SolveResult, right: SolveResult): boolean => {
    const leftMetric = supplyMetric(left), rightMetric = supplyMetric(right);
    return leftMetric[0] > rightMetric[0] + 1e-7
      || (Math.abs(leftMetric[0] - rightMetric[0]) <= 1e-7 && leftMetric[1] > rightMetric[1] + 1e-7);
  };
  const supplySatisfied = (result: SolveResult): boolean => supplyTargets.every(({ material, target }) => {
    const actual = result.externals.find((external) => external.material === material)?.value ?? 0;
    return actual >= target - Math.max(TOL, Math.abs(target) * 1e-6);
  });
  const outputDemandMats = new Set(g.boundaries
    .filter((boundary) => (boundaryLimit(boundary) ?? 0) < 0)
    .map((boundary) => boundary.material));

  // 取整(向上)会让上游离散/转化器**过产**:蛋→孵化屠宰→肉、麦粒→烤炉→面包、藤→生长度… 整数台数产出 > 下游能吃 → 盈余。
  // 给每个「无显式边界、被某驱动净产出」的中间物准备**软惩罚单向排放口**(penalty=SOFT ≫ 内部走线的 ε):
  //  · LP 优先把盈余顺转化器流到**叶子输出口**(蛋→屠宰→肉→烤→烤肉串叶子)→ 蛋被吃光、不错排成 I/O;
  //  · 只有结构上无处可去(配比瓶颈/困住生长度)才从中间口排盈余;
  //  · 中间物是结构上闭合的物质,**绝不允许从这个临时口进口**。缺口应推动上游取整、落到真实外部口或报告冲突。
  //  软惩罚 ≪ 一台离散(=1)→ 钉死/取整不受干扰;但 ≫ 叶子口/走线的 ε → 能内部消化就不从中间排。
  //  ⚠️ 分数理想解必须先在**原始闭合图**上求。只有原图不可行(已有固定整数余量),或逐个定整后确实不可行时,
  //     才打开这些单向排放口。否则临时口会改变理想规模(潮汐泉硫→棕榈循环会从 23.076 株被缩成 0.395 株)。
  const SOFT = 1e-2;
  const strictClosedMaterials = new Set(g.strictClosedMaterials ?? []);
  const existB = new Set(g.boundaries.map((bd) => bd.material));
  const ventCand = new Set<Mat>(); // 被任一驱动净产出、无显式边界的中间物(取整后可能盈余)
  for (const d of g.drivers) {
    // 多 recipe 是可独立分配规模的替代路线，不能把它们的 rate 直接相加后再判符号；
    // 只要任一路线会产出该物质，整数分支就可能留下需要吸收的余量。
    for (const recipe of d.recipes) for (const [material, rate] of Object.entries(recipe.rates)) {
      if (rate > 1e-9 && !existB.has(material) && !strictClosedMaterials.has(material)) ventCand.add(material);
    }
  }
  // 排放口=**只出不进**。理想解先尝试真实闭合图;一旦开始钉整数,每轮都带着排放口重解,
  // 否则上游向上取整的盈余会反过来逼下游也放大(测试 ⑫:植物 2 会把动物从 1 逼成 1.25→2)。
  // 真实的外部输入、balance、叶子 auto 仍已存在于 gg.boundaries,不受此限制。
  const graphWithSpillsOpen = (gg: Graph, mats: Mat[]): Graph => {
    if (mats.length === 0) return gg;
    const closed = new Set(gg.strictClosedMaterials ?? []);
    const orderedMats = [...new Set(mats)].filter((material) => !closed.has(material)).sort((left, right) => (
      left < right ? -1 : left > right ? 1 : 0
    ));
    if (orderedMats.length === 0) return gg;
    return {
      ...gg,
      boundaries: [
        ...gg.boundaries,
        ...orderedMats.map((m) => ({
          material: m,
          penalty: SOFT,
          exportPriority: 1,
          exportOnly: true,
          directionOrigin: 'solver' as const,
        })),
      ],
    };
  };
  const solveWithSpillsOpen = (
    gg: Graph,
    mats: Mat[],
    localOptions: SolveMinMaxOptions = {},
  ): SolveResult => {
    const externalImportCaps = new Map(options.residualImportCaps ?? []);
    for (const [material, cap] of localOptions.externalImportCaps ?? []) {
      externalImportCaps.set(material, Math.min(externalImportCaps.get(material) ?? Infinity, cap));
    }
    const driverBounds = new Map(options.residualDriverBounds ?? []);
    for (const [driverId, bound] of localOptions.driverBounds ?? []) {
      const inherited = driverBounds.get(driverId);
      driverBounds.set(driverId, {
        ...(inherited?.min != null || bound.min != null
          ? { min: Math.max(inherited?.min ?? -Infinity, bound.min ?? -Infinity) }
          : {}),
        ...(inherited?.max != null || bound.max != null
          ? { max: Math.min(inherited?.max ?? Infinity, bound.max ?? Infinity) }
          : {}),
      });
    }
    return solveMinMaxCore(graphWithSpillsOpen(gg, mats), {
      exactVerification: options.exactVerification,
      ...localOptions,
      ...(options.residualExportTargets ? { residualExportTargets: options.residualExportTargets } : {}),
      ...(driverBounds.size ? { driverBounds } : {}),
      ...(externalImportCaps.size ? { externalImportCaps } : {}),
    });
  };

  // 固定输入若在严格连续图中未用满，只探测同一供给链上的中间物“仅输出”余量。
  // 探测本身不跑整数取整/区间判定；候选必须在供给利用、末端产出、链路深度上唯一占优，
  // 否则保持严格图并交给可见诊断，绝不静默猜测或开放隐式进口。
  const chooseSupplySpill = (strict: SolveResult): Mat | undefined => {
    if (strict.status === 'conflict' || supplyTargets.length === 0 || supplySatisfied(strict)) return undefined;

    const produced = new Set<Mat>();
    const consumed = new Set<Mat>();
    const downstream = new Map<Mat, Set<Mat>>();
    for (const driver of g.drivers) for (const recipe of driver.recipes) {
      const inputs = Object.entries(recipe.rates).filter(([, rate]) => rate < -TOL).map(([material]) => material);
      const outputs = Object.entries(recipe.rates).filter(([, rate]) => rate > TOL).map(([material]) => material);
      for (const material of inputs) consumed.add(material);
      for (const material of outputs) produced.add(material);
      for (const input of inputs) {
        const next = downstream.get(input) ?? new Set<Mat>();
        for (const output of outputs) next.add(output);
        downstream.set(input, next);
      }
    }

    // 最短加工层数用于“尽量走完整条已连接生产链”：同等产出时，越晚产生的余量越合理。
    const depth = new Map<Mat, number>();
    const queue: Mat[] = [];
    for (const material of explicitSupplyMats) {
      depth.set(material, 0);
      queue.push(material);
    }
    for (let index = 0; index < queue.length; index++) {
      const material = queue[index];
      const nextDepth = (depth.get(material) ?? 0) + 1;
      for (const next of downstream.get(material) ?? []) {
        if (depth.has(next)) continue;
        depth.set(next, nextDepth);
        queue.push(next);
      }
    }

    const candidates = [...ventCand]
      .filter((material) => consumed.has(material) && depth.has(material))
      .sort((left, right) => (depth.get(right) ?? 0) - (depth.get(left) ?? 0) || left.localeCompare(right));
    const MAX_SUPPLY_SPILL_PROBES = 12;
    // 大图候选过多时宁可给出可见警告，也不在同步画布求解中做无界穷举并冒险选错断点。
    if (candidates.length === 0 || candidates.length > MAX_SUPPLY_SPILL_PROBES) return undefined;

    type SpillProbe = { material: Mat; depth: number; result: SolveResult };
    const probes: SpillProbe[] = [];
    for (const material of candidates) {
      const result = solveWithSpillsOpen(g, [material], { fastProbe: true });
      const spill = -(result.externals.find((external) => external.material === material)?.value ?? 0);
      if (result.status === 'conflict' || spill <= TOL || !betterSupply(result, strict)) continue;
      probes.push({ material, depth: depth.get(material) ?? 0, result });
    }
    if (probes.length === 0) return undefined;

    // 先保留供给利用率的词典序最优候选。
    let frontier = probes.filter((candidate) => !probes.some((other) => betterSupply(other.result, candidate.result)));
    // 再做逐末端物质的 Pareto 比较，不把 kg、kcal、个数等不同量纲直接相加。
    const leafOutputs = [...produced].filter((material) => !consumed.has(material) && existB.has(material));
    const leafFlow = (result: SolveResult, material: Mat) => Math.max(0,
      -(result.externals.find((external) => external.material === material)?.value ?? 0));
    const dominatesLeaves = (left: SpillProbe, right: SpillProbe): boolean => {
      if (leafOutputs.length === 0) return false;
      let strictlyBetter = false;
      for (const material of leafOutputs) {
        const leftValue = leafFlow(left.result, material);
        const rightValue = leafFlow(right.result, material);
        const tolerance = Math.max(TOL, Math.max(leftValue, rightValue) * 1e-6);
        if (leftValue < rightValue - tolerance) return false;
        if (leftValue > rightValue + tolerance) strictlyBetter = true;
      }
      return strictlyBetter;
    };
    frontier = frontier.filter((candidate) => !frontier.some((other) => (
      other.material !== candidate.material && dominatesLeaves(other, candidate)
    )));
    const deepest = Math.max(...frontier.map((candidate) => candidate.depth));
    frontier = frontier.filter((candidate) => candidate.depth === deepest);
    return frontier.length === 1 ? frontier[0].material : undefined;
  };

  const strictIdeal = solveWithSpillsOpen(g, []);
  const supplySpill = chooseSupplySpill(strictIdeal);
  // 标记固定供给可达的内部材料。整数候选固定全部离散台数后，会逐一尝试关闭这些临时口：
  // 能关闭则让未消耗的供给保持闲置；若上游由用户固定台数强制生产、关闭即冲突，则保留真实余量。
  const downstreamFlow = new Map<Mat, Set<Mat>>();
  for (const driver of g.drivers) for (const recipe of driver.recipes) {
    const inputs = Object.entries(recipe.rates)
      .filter(([, rate]) => rate < -TOL)
      .map(([material]) => material);
    const outputs = Object.entries(recipe.rates)
      .filter(([, rate]) => rate > TOL)
      .map(([material]) => material);
    for (const input of inputs) {
      const next = downstreamFlow.get(input) ?? new Set<Mat>();
      outputs.forEach((output) => next.add(output));
      downstreamFlow.set(input, next);
    }
  }
  const supplyTargetMaterials = new Set<Mat>(supplyTargets.map(({ material }) => material));
  // 反事实“不得新增外补”只需约束原图里实际允许净进口的首个同物质边界。
  // solver 临时 spill 天生 exportOnly，minExport/负 fixedValue 也已把净流硬钉在输出侧；
  // 给它们再分配 cap slack/等式只会放大每轮 cleanup LP，完全不收缩可行域。
  const importableBoundaryMaterials = new Set<Mat>();
  const seenBoundaryMaterials = new Set<Mat>();
  for (const boundary of g.boundaries) {
    if (seenBoundaryMaterials.has(boundary.material)) continue;
    seenBoundaryMaterials.add(boundary.material);
    const limit = boundaryLimit(boundary);
    if (!boundary.exportOnly && (limit == null || limit > 0)) {
      importableBoundaryMaterials.add(boundary.material);
    }
  }
  const reachableFromSupplyTarget = new Set<Mat>(supplyTargetMaterials);
  const supplyDepth = new Map<Mat, number>([...supplyTargetMaterials].map((material) => [material, 0]));
  const supplyQueue = [...reachableFromSupplyTarget];
  for (let index = 0; index < supplyQueue.length; index++) {
    for (const next of downstreamFlow.get(supplyQueue[index]) ?? []) {
      if (reachableFromSupplyTarget.has(next)) continue;
      reachableFromSupplyTarget.add(next);
      supplyDepth.set(next, (supplyDepth.get(supplyQueue[index]) ?? 0) + 1);
      supplyQueue.push(next);
    }
  }
  const cleanIdeal = supplySpill == null ? strictIdeal : solveWithSpillsOpen(g, [supplySpill]);
  // 普通需求图若因既有固定整数/裸叶子不可行，保留旧兼容并开放全部潜在余量点；固定供给图
  // 若没有已验证断点则保留原冲突，避免借无关冲突把歧义供给拉满。正常可行图从已验证的
  // 供给余量口开始，后续只在「本次取整直接制造余量」的位置逐个开放。
  const activeSpills = new Set<Mat>(
    cleanIdeal.status === 'conflict' && mayOpenAllSearchSpills
      ? ventCand
      : supplySpill == null ? [] : [supplySpill],
  );
  const a = cleanIdeal.status === 'conflict' && activeSpills.size > 0
    ? solveWithSpillsOpen(g, [...activeSpills])
    : cleanIdeal;
  if (a.status === 'conflict') return withConflictPhase(a, 'continuous'); // 连续就不可行 → 直接冲突
  if (a.verification?.issues.some((issue) => issue.reason === 'source-boundary-unverified')) return a;
  // ── 整数 branch-and-bound ──────────────────────────────────────────────
  //  对离散驱动 d 的**全部配方规模之和** v 分支为 v≤floor(v*) / v≥ceil(v*)。
  //  不能把两边直接钉成 floor/ceil：例如 10X+6Y=18 的连续点 X=1.8，真正整数解是 X=0,Y=3，
  //  “只试 X=1/2”会把可行图误报冲突。上下界分支才覆盖完整整数域，并允许后续 LP 跳到更远整数。
  const sumOf = (r: SolveResult, id: string) => r.scales.filter((s) => s.driver === id).reduce((acc, s) => acc + s.value, 0);
  const compareId = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
  const roundable = g.drivers
    .filter((d) => d.discrete && d.fixedCount == null)
    .map((d) => d.id)
    .sort(compareId);
  if (continuousOnly || roundable.length === 0) return a;
  // 取整方向:**供给驱动**的离散(消耗某个 maximizeImport 输入)→ 优先 **向下 floor**(消耗 ≤ 供给上限、不超额,
  //  吃不满的零头不用);其余(需求驱动:产出≥min)→ **向上 ceil**(达标)。这样「供 1000 藻 → 鱼 floor(1000/单耗) 只」。
  const isSupplyDriven = (id: string) => {
    const d = g.drivers.find((x) => x.id === id);
    if (!d) return false;
    const consumesExplicitSupply = d.recipes.some((r) => Object.entries(r.rates).some(([m, v]) => v < 0 && explicitSupplyMats.has(m)));
    if (consumesExplicitSupply) return true;
    if (g.breakpointSupplies?.some((supply) => supply.recipients.some((recipient) => recipient.consumerDriverIds.includes(id)))) return true;
    const consumesInternalSurplus = d.recipes.some((r) => Object.entries(r.rates).some(([m, v]) => v < 0 && ventCand.has(m)));
    const producesDemandedOutput = d.recipes.some((r) => Object.entries(r.rates).some(([m, v]) => v > 0 && outputDemandMats.has(m)));
    const producesInputForFixedConsumer = d.recipes.some((r) => Object.entries(r.rates).some(([m, v]) => v > 0 && g.drivers.some((consumer) => consumer.id !== id
      && (consumer.fixedCount != null || consumer.capCount != null)
      && consumer.recipes.some((cr) => (cr.rates[m] ?? 0) < 0))));
    return consumesInternalSurplus && !producesDemandedOutput && !producesInputForFixedConsumer;
  };
  const addBranchSpills = (spills: Set<Mat>, id: string, direction: 'lower' | 'upper') => {
    const d = g.drivers.find((x) => x.id === id);
    if (!d) return;
    // lower(≥ceil)=该驱动产物可能过量；upper(≤floor)=它少吃的内部输入可能剩余。
    // 只开放直接受影响且确为内部产物的材料,避免「棕榈取整」却在更下游精炼碳处提前截流。
    const wantsPositive = direction === 'lower';
    for (const r of d.recipes) for (const [m, rate] of Object.entries(r.rates)) {
      if (ventCand.has(m)
        && (wantsPositive ? rate > 1e-9 : rate < -1e-9)) spills.add(m);
    }
  };
  // 输入上限是用户保留的硬事实，整数搜索不能另加供给容差。修改 maxImport 不仅会
  // 允许超用，也会使它与 exactLimit 的原单位来源不一致，阻止原本可行候选的完整认证。
  // 分支界的浮点噪音由 snapSearchBoundNoise 单独处理，不改变原图的物料约束。
  const integerBaseGraph = g;

  const driverReference = new Map(roundable.map((id) => [id, sumOf(a, id)] as const));
  const referenceDistance = (result: SolveResult) => roundable.reduce((sum, id) => (
    sum + Math.abs(sumOf(result, id) - driverReference.get(id)!)
  ), 0);
  const objectiveOf = (result: SolveResult): LexicographicObjective => {
    const attached = (result as SolveResultWithObjective)[LEXICOGRAPHIC_OBJECTIVE];
    const metric = supplyTargets.length > 0 ? supplyMetric(result) : [0, 0];
    if (attached) return {
      ...attached,
      // 按用户目标归一化比较；供给利用率钳在 [0,1]，不让浮点噪音影响候选排名。
      fairSupply: g.breakpointSupplies?.length ? attached.fairSupply / 1e4 : -metric[0],
      totalSupply: g.breakpointSupplies?.length ? attached.totalSupply / 1e4 : -metric[1],
      reference: referenceDistance(result),
    };
    return {
      breakpointImport: 0,
      demandExcess: 0,
      materialEntities: 0,
      materialActivity: 0,
      residualExport: 0,
      fairSupply: -metric[0],
      totalSupply: -metric[1],
      reference: referenceDistance(result),
      sourcePriority: 0,
      sinkPriority: 0,
      main: roundable.reduce((sum, id) => sum + sumOf(result, id), 0),
    };
  };
  const objectiveKeys: (keyof LexicographicObjective)[] = [
    'breakpointImport', 'demandExcess', 'residualExport', 'fairSupply', 'totalSupply', 'sourcePriority', 'materialEntities', 'materialActivity', 'reference', 'sinkPriority', 'main',
  ];
  const objectiveTolerance = (
    key: keyof LexicographicObjective,
    left: number,
    right: number,
    supplyTolerance: number,
  ) => key === 'fairSupply' || key === 'totalSupply'
    ? supplyTolerance
    : Math.max(1e-8, Math.max(Math.abs(left), Math.abs(right)) * 1e-9);
  const compareObjective = (left: LexicographicObjective, right: LexicographicObjective): number => {
    for (const key of objectiveKeys) {
      const l = left[key], r = right[key];
      // 供给利用是最前置的严格目标；1e-7 是 UI/松弛剪枝容差，不能吞掉两个
      // 已验证整数候选之间真实的供给差。候选本身按 1e-9 精度比较。
      const tolerance = objectiveTolerance(key, l, r, 1e-9);
      if (l < r - tolerance) return -1;
      if (l > r + tolerance) return 1;
    }
    return 0;
  };
  const boundIsStrictlyWorse = (bound: LexicographicObjective, incumbentObjective: LexicographicObjective): boolean => {
    for (const key of objectiveKeys) {
      const left = bound[key], right = incumbentObjective[key];
      if (left === right) continue;
      // 松弛点来自容差单纯形，只在某一前序目标明确差于 incumbent 时剪枝。
      // 若差落在求解容差内，不能跳到后序目标作比较，否则可能剪掉供给略优的整数叶。
      const tolerance = Math.max(
        1e-7,
        objectiveTolerance(key, left, right, 1e-7),
      );
      if (left > right + tolerance) return true;
      if (left < right - tolerance) return false;
      return false;
    }
    return false;
  };
  const countVector = (result: SolveResult) => roundable.map((id) => Math.round(sumOf(result, id)));
  const compareCountVector = (left: number[], right: number[]): number => {
    for (let index = 0; index < left.length; index++) {
      if (left[index] !== right[index]) return left[index] - right[index];
    }
    return 0;
  };
  const withIntegerCounts = (counts: ReadonlyMap<string, number>): Graph => ({
    ...integerBaseGraph,
    drivers: integerBaseGraph.drivers.map((driver) => counts.has(driver.id)
      ? { ...driver, fixedCount: counts.get(driver.id), fixedCountOrigin: 'solver' as const }
      : driver),
  });
  const violatesFixedMaterialBalance = (graph: Graph, spills: ReadonlySet<Mat>): boolean => {
    // A failed basis certificate alone does not prove this integer vector
    // infeasible. Reject it only when a material's complete fixed production
    // and consumption give an exact contradiction with its real boundary.
    // This deliberately narrow proof does not guess multi-recipe allocations,
    // reconstruct source rate equations, or use rounded candidate LP flows.
    const materials = new Set(graph.drivers.flatMap((driver) => driver.recipes.flatMap((recipe) => Object.keys(recipe.rates))));
    material: for (const material of materials) {
      let net = rationalFromNumber(0)!;
      for (const driver of graph.drivers) {
        if (driver.recipes.some((recipe) => recipe.exactRates?.[material] != null)) continue material;
        const rates = driver.recipes.map((recipe) => recipe.rates[material] ?? 0);
        if (rates.every((rate) => rate === 0)) continue;
        if (driver.fixedCount == null || driver.fixedCount < 0
          || rates.some((rate) => rate !== rates[0])) continue material;
        const count = rationalFromNumber(driver.fixedCount);
        const rate = rationalFromNumber(rates[0]);
        const contribution = count && rate && multiplyRational(count, rate);
        const total = contribution && addRational(net, contribution);
        if (!total) continue material;
        net = total;
      }
      const boundary = graph.boundaries.find((entry) => entry.material === material);
      const closed = boundary == null && !spills.has(material);
      const limit = boundary == null ? 0 : boundaryLimit(boundary);
      if (limit != null) {
        // Direction and user limits are simultaneous constraints: exportOnly
        // cannot replace a stricter negative minExport limit with zero.
        // Only the actual user limit can use its validated source provenance.
        const maximumExternal = boundary?.exactLimit != null
          ? compileSourceBoundary(limit, boundary.exactLimit) && boundary.exactLimit
          : rationalFromNumber(limit);
        const available = maximumExternal && addRational(net, maximumExternal);
        if (available && BigInt(available.numerator) < 0n) return true;
      }
      // This structural zero cap remains valid even when a positive user
      // limit is weaker, or its source provenance cannot be certified.
      if (boundary?.exportOnly && BigInt(net.numerator) < 0n) return true;
      if ((closed || boundary?.importOnly) && BigInt(net.numerator) > 0n) return true;
    }
    return false;
  };
  const exactCandidate = (
    probe: SolveResult,
    spills: Set<Mat>,
    fastProbe: boolean,
    inheritedImportCaps?: ReadonlyMap<Mat, number>,
  ): { result: SolveResult; spills: Set<Mat>; externalImportCaps?: ReadonlyMap<Mat, number> } | undefined => {
    const counts = new Map(roundable.map((id) => [id, Math.round(sumOf(probe, id))] as const));
    const graph = withIntegerCounts(counts);
    let active = new Set(spills);
    let cleanupImportCaps = inheritedImportCaps;
    // 所有离散总数已成为 fixedCount，L1 reference 在这个候选域上是常数；不把恒定的
    // deviation 辅助行带入最终展示 LP，避免无意义的退化基污染 optimal-face 认证。
    // 固定供给关口只做轻量可行/目标探测；近零余量口的展示清理留到最终物化，
    // 不能把未经认证的删口集合存入 incumbent，导致最终认证时失去原有合法余量域。
    const probeOptions: SolveMinMaxOptions = { fastProbe: true };
    let result = solveWithSpillsOpen(graph, [...active], {
      ...probeOptions,
      externalImportCaps: cleanupImportCaps,
    });
    if (result.status === 'conflict' && mayOpenAllSearchSpills && active.size < ventCand.size) {
      active = new Set(ventCand);
      result = solveWithSpillsOpen(graph, [...active], {
        ...probeOptions,
        externalImportCaps: cleanupImportCaps,
      });
    }
    if (result.status === 'conflict') return undefined;
    if (!mayOpenAllSearchSpills && active.size > 0) {
      // branch spill 只负责让整数候选显式可行，不应反过来创造“必须用满固定供给”的去处。
      // 固定台数后逐口关闭：可行且不增加任何其他外部输入就接受；否则它是无法消除的真实余量。
      const removable = [...active]
        .filter((material) => material !== supplySpill && reachableFromSupplyTarget.has(material))
        // 先关更靠近供给源的口；若最终必须保留一个真实余量，便自然落在更下游。
        .sort((left, right) => (
          (supplyDepth.get(left) ?? Infinity) - (supplyDepth.get(right) ?? Infinity)
          || (left < right ? -1 : left > right ? 1 : 0)
        ));
      for (const material of removable) {
        const trialActive = new Set(active);
        trialActive.delete(material);
        const currentImports = new Map(result.externals.map((external) => [
          external.material,
          Math.max(0, external.value),
        ] as const));
        const externalImportCaps = new Map(
          [...currentImports].filter(([externalMaterial]) => (
            importableBoundaryMaterials.has(externalMaterial)
            && !supplyTargetMaterials.has(externalMaterial)
          )),
        );
        // 不能先让无约束目标选出“外补以继续用满固定供给”的点，再据此
        // 判断关口不可行。先硬封顶所有非供给目标外补，求解器才能找到“少用供给、
        // 不新增外补、同时关闭临时余量口”的反事实解。
        const trial = solveWithSpillsOpen(graph, [...trialActive], {
          ...probeOptions,
          externalImportCaps,
        });
        if (trial.status === 'conflict') continue;
        active = trialActive;
        result = trial;
        cleanupImportCaps = externalImportCaps;
      }
    }
    if (!fastProbe) {
      // 只保存更早固定供给关口之后的集合和进口上限；回退不能重新开放上游截流口。
      const activeBeforeZeroCleanup = new Set(active);
      const used = new Set([...active].filter((material) => (
        Math.abs(result.externals.find((external) => external.material === material)?.value ?? 0) > 1e-6
      )));
      if (used.size !== active.size) {
        const cleaned = solveWithSpillsOpen(graph, [...used], {
          ...probeOptions,
          externalImportCaps: cleanupImportCaps,
        });
        if (cleaned.status !== 'conflict') active = used;
      }
      let materialized = solveWithSpillsOpen(graph, [...active], {
        fastProbe: false,
        externalImportCaps: cleanupImportCaps,
      });
      if (active.size !== activeBeforeZeroCleanup.size
        && (materialized.status === 'conflict' || materialized.verification?.complete === false)) {
        // 小于展示阈值的真实余量也可能是严格守恒所必需的。清理失败仅撤回这次删口，
        // 用原有只出不进的余量域重新认证；若仍不能认证，保留 unknown 而不放宽 LP。
        active = activeBeforeZeroCleanup;
        materialized = solveWithSpillsOpen(graph, [...active], {
          fastProbe: false,
          externalImportCaps: cleanupImportCaps,
        });
      }
      if (materialized.status === 'conflict') return undefined;
      result = materialized;
    }
    return { result, spills: active, externalImportCaps: cleanupImportCaps };
  };
  const incomplete = (result: SolveResult, exploredNodes: number, nodeBudget: number): SolveResult => ({
    ...result,
    status: 'underdetermined',
    conflict: undefined,
    verification: undefined,
    scales: result.scales.map((scale) => ({ ...scale, determined: false, range: undefined, indeterminateReason: undefined })),
    edges: result.edges.map((edge) => {
      const copy = { ...edge, determined: false, indeterminateReason: undefined };
      delete copy.range;
      if (copy.materialFlow) copy.materialFlow = {
        input: { value: copy.materialFlow.input.value, determined: false },
        output: { value: copy.materialFlow.output.value, determined: false },
      };
      return copy;
    }),
    externals: result.externals.map((external) => ({
      ...external, determined: false, range: undefined, indeterminateReason: undefined,
    })),
    integerSearch: { complete: false, exploredNodes, nodeBudget, reason: 'node-budget' },
  });

  type SearchNode = {
    bounds: Map<string, DriverSearchBound>;
    spills: Set<Mat>;
    result?: SolveResult;
    serial: number;
  };
  type Incumbent = {
    result: SolveResult;
    objective: LexicographicObjective;
    counts: number[];
    spills: Set<Mat>;
    externalImportCaps?: ReadonlyMap<Mat, number>;
  };
  const INTEGER_TOL = 1e-8;
  // lpMin 的 Phase 1 在 1e-6 内视作可行；分支不等式因此可能返回略越过已有整数界的点
  // （例如 max=1 却得到 1.00000008）。仅把这种“落在界外”的噪音钳回界，界内的真实微小
  // 分数仍继续分支，避免吞掉固定供给相差 1e-7 量级的更优整数候选。
  const SEARCH_BOUND_FEASIBILITY_TOL = 1e-6;
  const nodeBudget = Math.max(0, Math.floor(options.maxSearchNodes ?? 512));
  let exploredNodes = nodeBudget > 0 ? 1 : 0; // 根连续松弛 a 也算一个搜索节点。
  let serial = 0;
  let incumbent: Incumbent | undefined;
  // An uncertified candidate cannot bound the search or prove integer
  // infeasibility. Keep it separately so an unresolved optimality question is
  // not hidden by a different, verified feasible vector.
  let unverifiedCandidate: ReturnType<typeof exactCandidate>;
  let rootWasPartitioned = false;
  let exhausted = nodeBudget === 0;
  // 普通需求图的所有分支在同一个合法余量域中比较；否则不同局部 spill 集不是同一个
  // 优化问题，会让可行但次优的轨道路由混入 incumbent，也无法形成可剪枝的共同下界。
  // 固定供给图则只保留 chooseSupplySpill 选出的唯一最深余量点，避免重新开放上游截流口；
  // 若没有唯一候选，必须维持严格闭合图，不能把“未选中”误当成普通需求图。后续分支仍只按
  // 本次取整直接影响的材料增补余量口。
  const sharedSearchSpills = mayOpenAllSearchSpills ? new Set(ventCand) : new Set(activeSpills);
  const frontier: SearchNode[] = [{ bounds: new Map(), spills: sharedSearchSpills, serial: serial++ }];
  const popBest = (): SearchNode | undefined => {
    if (frontier.length === 0) return undefined;
    frontier.sort((left, right) => {
      if (left.result && right.result) {
        const objectiveOrder = compareObjective(objectiveOf(left.result), objectiveOf(right.result));
        if (objectiveOrder !== 0) return objectiveOrder;
      } else if (left.result) return -1;
      else if (right.result) return 1;
      return left.serial - right.serial;
    });
    return frontier.shift();
  };
  const solveNode = (node: SearchNode): SearchNode | undefined => {
    if (node.result) return node;
    let result = solveWithSpillsOpen(integerBaseGraph, [...node.spills], {
      fastProbe: true,
      driverBounds: node.bounds,
      driverReference,
    });
    if (result.status === 'conflict' && mayOpenAllSearchSpills && node.spills.size < ventCand.size) {
      node.spills = new Set(ventCand);
      result = solveWithSpillsOpen(integerBaseGraph, [...node.spills], {
        fastProbe: true,
        driverBounds: node.bounds,
        driverReference,
      });
    }
    if (result.status === 'conflict') return undefined;
    node.result = result;
    return node;
  };
  const boundsFor = (
    source: ReadonlyMap<string, DriverSearchBound>,
    id: string,
    direction: 'lower' | 'upper',
    value: number,
  ): Map<string, DriverSearchBound> | undefined => {
    const result = new Map(source);
    const old = result.get(id) ?? {};
    const next = direction === 'lower'
      ? { ...old, min: Math.max(old.min ?? -Infinity, value) }
      : { ...old, max: Math.min(old.max ?? Infinity, value) };
    if ((next.min ?? -Infinity) > (next.max ?? Infinity) + 1e-9) return undefined;
    // 同一个整数界重复入队不会缩小搜索域，且会在容差 LP 返回界外点时形成无限链。
    if (next.min === old.min && next.max === old.max) return undefined;
    result.set(id, next);
    return result;
  };
  const snapSearchBoundNoise = (
    node: SearchNode,
    id: string,
    value: number,
  ): number => {
    const bound = node.bounds.get(id);
    if (bound?.max != null && value > bound.max
      && value - bound.max <= SEARCH_BOUND_FEASIBILITY_TOL) return bound.max;
    if (bound?.min != null && value < bound.min
      && bound.min - value <= SEARCH_BOUND_FEASIBILITY_TOL) return bound.min;
    return value;
  };
  const domainWillNotExpand = (node: SearchNode): boolean => {
    for (const id of roundable) {
      const bound = node.bounds.get(id);
      if (bound?.min != null && bound.max != null && Math.abs(bound.min - bound.max) <= 1e-9) continue;
      const driver = g.drivers.find((candidate) => candidate.id === id);
      for (const recipe of driver?.recipes ?? []) for (const [material, rate] of Object.entries(recipe.rates)) {
        if (Math.abs(rate) > 1e-9 && ventCand.has(material) && !node.spills.has(material)) return false;
      }
    }
    return true;
  };
  const enqueueBranch = (
    node: SearchNode,
    sourceBounds: ReadonlyMap<string, DriverSearchBound>,
    id: string,
    direction: 'lower' | 'upper',
    value: number,
  ) => {
    if (direction === 'upper' && value < 0) return;
    const bounds = boundsFor(sourceBounds, id, direction, value);
    if (!bounds) return;
    if (exploredNodes >= nodeBudget) { exhausted = true; return; }
    const spills = new Set(node.spills);
    addBranchSpills(spills, id, direction);
    exploredNodes++;
    const child = solveNode({ bounds, spills, serial: serial++ });
    if (child) frontier.push(child);
  };
  const excludeIntegerVector = (node: SearchNode) => {
    // A near-integer relaxation may already have been rounded by the numeric
    // LP. Rejecting that vector is not a proof against the rest of this node.
    // Partition its complement by the first differing integer: each prefix
    // is fixed, then the next count is <= k-1 or >= k+1. These disjoint domains
    // cover every other integer vector and use the ordinary node budget.
    const prefix = new Map(node.bounds);
    for (const id of roundable) {
      const count = Math.round(sumOf(node.result!, id));
      if (!Number.isSafeInteger(count)) break;
      const directions: ('lower' | 'upper')[] = isSupplyDriven(id) ? ['upper', 'lower'] : ['lower', 'upper'];
      for (const direction of directions) {
        enqueueBranch(node, prefix, id, direction, count + (direction === 'lower' ? 1 : -1));
        if (exhausted) return;
      }
      const bound = prefix.get(id);
      if (count < Math.max(0, bound?.min ?? 0) || count > (bound?.max ?? Infinity)) return;
      prefix.set(id, { min: count, max: count });
    }
  };

  const finishPlan = (base: SolveResult): SolveResult => {
    const residual = finishIntegerBreakpointResidual(g, base, options);
    if (residual?.pending) return incomplete(residual.result ?? base, residual.exploredNodes, nodeBudget);
    return residual?.result ?? base;
  };
  // Native MIP proposes an optimum in exactly the common search domain. Keep
  // dynamic fixed-supply domains on their existing search, and never accept a
  // negative native status or an unverified integer point as a conclusion.
  if (nodeBudget > 0 && options.exactVerification === false && mayOpenAllSearchSpills) {
    try {
      const native = nativeIntegerProposal(() => solveWithSpillsOpen(integerBaseGraph, [...sharedSearchSpills], {
        fastProbe: true, driverReference,
      }), Math.max(0, nodeBudget - 1));
      if (native && native.result.status !== 'conflict') {
        const candidate = exactCandidate(native.result, sharedSearchSpills, false);
        if (candidate?.result.verification?.complete === true) return finishPlan({
          ...candidate.result,
          integerSearch: { complete: true, exploredNodes: Math.min(nodeBudget, 1 + native.spent), nodeBudget },
        });
      }
    } catch { /* An unproved proposal must not consume the ordinary search's budget. */ }
  }
  while (frontier.length > 0 && !exhausted) {
    const unresolved = popBest()!;
    const node = solveNode(unresolved);
    if (!node?.result) continue;
    const nodeObjective = objectiveOf(node.result);
    if (incumbent && domainWillNotExpand(node) && boundIsStrictlyWorse(nodeObjective, incumbent.objective)) continue;

    const fractional = roundable
      .map((id) => {
        const value = snapSearchBoundNoise(node, id, sumOf(node.result!, id));
        return { id, value, fractionality: Math.abs(value - Math.round(value)) };
      })
      // 1e-6 会把“为了多利用 5e-7 输入而产生的微小分数规模”误当成整数叶，
      // 从而永远看不到另一支真正用满供给的整数解。
      .filter((candidate) => candidate.fractionality > INTEGER_TOL)
      .sort((left, right) => right.fractionality - left.fractionality || compareId(left.id, right.id));
    if (fractional.length === 0) {
      // The fast relaxation can be numerically feasible despite a real tiny
      // deficit. Only a fully certified candidate may become the incumbent
      // that eliminates other integer vectors.
      const exact = exactCandidate(node.result, node.spills, false);
      if (!exact) {
        excludeIntegerVector(node);
        continue;
      }
      if (exact.result.verification?.complete !== true) {
        const graph = withIntegerCounts(new Map(roundable.map((id) => [id, Math.round(sumOf(node.result!, id))])));
        if (!violatesFixedMaterialBalance(graph, exact.spills)) unverifiedCandidate ??= exact;
        else excludeIntegerVector(node);
        continue;
      }
      const exactObjective = objectiveOf(exact.result);
      const exactCounts = countVector(exact.result);
      if (!incumbent
        || compareObjective(exactObjective, incumbent.objective) < 0
        || (compareObjective(exactObjective, incumbent.objective) === 0 && compareCountVector(exactCounts, incumbent.counts) < 0)) {
        incumbent = {
          result: exact.result,
          objective: exactObjective,
          counts: exactCounts,
          spills: exact.spills,
          externalImportCaps: exact.externalImportCaps,
        };
      }
      continue;
    }

    const branch = fractional[0];
    const lowerValue = Math.ceil(branch.value - 1e-9);
    const upperValue = Math.floor(branch.value + 1e-9);
    if (node.bounds.size === 0 && upperValue >= 0 && lowerValue === upperValue + 1) rootWasPartitioned = true;
    const directions: ('lower' | 'upper')[] = isSupplyDriven(branch.id) ? ['upper', 'lower'] : ['lower', 'upper'];
    for (const direction of directions) {
      const value = direction === 'lower' ? lowerValue : upperValue;
      enqueueBranch(node, node.bounds, branch.id, direction, value);
      if (exhausted) break;
    }
  }

  if (exhausted) {
    const materialized = incumbent?.result ?? unverifiedCandidate?.result ?? a;
    return incomplete(materialized, exploredNodes, nodeBudget);
  }
  if (unverifiedCandidate) return {
    ...unverifiedCandidate.result,
    integerSearch: { complete: true, exploredNodes, nodeBudget },
  };
  if (incumbent) {
    const base = {
      ...incumbent.result,
      integerSearch: { complete: true, exploredNodes, nodeBudget },
    };
    return finishPlan(base);
  }
  // A rejected near-zero root is not an integer infeasibility certificate.
  // Genuine fractional partitions can still prove infeasibility when every
  // child is infeasible, even if the root's selected basis was unverified.
  if (a.verification?.complete === false && !rootWasPartitioned) return {
    ...a,
    integerSearch: { complete: true, exploredNodes, nodeBudget },
  };
  // 连续根可行但完整整数树无叶子，才是真正的整数不可行。这里不复用最后一个分支的 IIS：
  // 某个临时 bound 不是用户钉值，不能伪造为 derived fixedCount。先稳定标出参与整数域的驱动与硬边界。
  return {
    status: 'conflict',
    edges: [],
    scales: [],
    externals: [],
    integerSearch: { complete: true, exploredNodes, nodeBudget },
    conflict: {
      driverIds: roundable,
      materialIds: Array.from(new Set(g.boundaries
        .filter((boundary) => boundaryLimit(boundary) != null || boundary.exportOnly || boundary.importOnly)
        .map((boundary) => boundary.material))),
      phase: 'integer-rounding',
    },
  };
}
