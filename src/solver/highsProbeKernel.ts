import type { Highs, Model } from 'highs';
import type { LpResult } from '@engine-test/lp';
import type { NumericProbeSolver } from '@engine-test/numericProbeBackend';

const MIN_NATIVE_VARIABLES = 80;
const MAX_INCREMENTAL_COEFFICIENT_CHANGES = 300;

type SparseRows = { format: 'csr'; numCols: number; numRows: number; starts: number[]; indices: number[]; values: number[] };
function sparseRows(A: number[][], n: number): SparseRows {
  const starts = [0], indices: number[] = [], values: number[] = [];
  for (const row of A) {
    for (let j = 0; j < n; j++) if (row[j] !== 0) { indices.push(j); values.push(row[j]); }
    starts.push(indices.length);
  }
  return { format: 'csr', numCols: n, numRows: A.length, starts, indices, values };
}

/** Sparse LP hot starts for numeric search probes; never changes the equations or their objective. */
export function createHighsProbeKernel(highs: Highs, minimumVariables = MIN_NATIVE_VARIABLES): {
  solve: NumericProbeSolver;
  dispose: () => void;
} {
  let current: { model: Model; A: number[][]; b: number[]; n: number } | undefined;
  let unavailable = false;
  const dispose = () => {
    const previous = current; current = undefined;
    try { previous?.model.dispose(); } catch { /* Worker teardown must still permit the original solver. */ }
  };
  const solve = (A: number[][], b: number[], c: number[]): LpResult | undefined => {
    const n = c.length;
    if (unavailable || n < minimumVariables || !n || !A.length || A.length !== b.length
      || c.some(value => !Number.isFinite(value) || Math.abs(value) > 1e15)
      || b.some(value => !Number.isFinite(value) || Math.abs(value) > 1e15)
      || A.some(row => row.length !== n || row.some(value => !Number.isFinite(value)
        || (value !== 0 && Math.abs(value) <= 1e-12) || Math.abs(value) > 1e15))) return undefined;
    try {
      const changes: [number, number, number][] = [];
      if (current?.n === n) {
        for (let i = 0; i < Math.min(A.length, current.A.length); i++) {
          for (let j = 0; j < n; j++) if (A[i][j] !== current.A[i][j]) changes.push([i, j, A[i][j]]);
        }
      }
      if (!current || current.n !== n || changes.length > MAX_INCREMENTAL_COEFFICIENT_CHANGES) {
        dispose();
        const model = highs.createModel({ numCols: n, numRows: A.length,
          colCost: c, colLower: new Array(n).fill(0), colUpper: new Array(n).fill(highs.infinity),
          rowLower: b, rowUpper: b, matrix: sparseRows(A, n) });
        current = { model, A: A.map(row => row.slice()), b: b.slice(), n };
        model.options.set({ output_flag: false, solver: 'simplex', random_seed: 0,
          primal_feasibility_tolerance: 1e-9, dual_feasibility_tolerance: 1e-9, small_matrix_value: 1e-12 });
      } else {
        const { model } = current;
        if (A.length < current.A.length) model.deleteRows({ kind: 'range', from: A.length, to: current.A.length - 1 });
        for (const [i, j, value] of changes) model.changeCoefficient(i, j, value);
        for (let i = 0; i < Math.min(A.length, current.A.length); i++) {
          if (b[i] !== current.b[i]) model.changeRowBounds(i, b[i], b[i]);
        }
        for (let i = current.A.length; i < A.length; i++) {
          const row = sparseRows([A[i]], n);
          model.addRow(b[i], b[i], { indices: row.indices, values: row.values });
        }
        model.changeColsCost({ kind: 'range', from: 0, to: n - 1 }, c);
        current.A = A.map(row => row.slice()); current.b = b.slice();
      }
      const { model } = current;
      try { model.run(); } catch { model.clearSolver(); model.run(); }
      let status = model.getModelStatus();
      const codes = highs.constants.modelStatus;
      const recognized: number[] = [codes.optimal, codes.empty, codes.infeasible, codes.unbounded];
      if (!recognized.includes(status)) {
        model.clearSolver(); model.run(); status = model.getModelStatus();
      }
      // Keep negative conclusions on the original kernel's tolerances. A stricter
      // native feasibility test must not prune a branch the existing solver accepts.
      if (status === codes.infeasible || status === codes.unbounded) return undefined;
      if (status !== codes.optimal && status !== codes.empty) { dispose(); return undefined; }
      const x = Array.from(model.getSolution().colValue);
      // A solver status alone must not accept a visibly invalid numerical point.
      if (x.length !== n || x.some(value => !Number.isFinite(value) || value < -1e-9)) { dispose(); return undefined; }
      for (let i = 0; i < A.length; i++) {
        let value = 0, magnitude = Math.abs(b[i]);
        for (let j = 0; j < n; j++) { const term = A[i][j] * x[j]; value += term; magnitude += Math.abs(term); }
        if (Math.abs(value - b[i]) > 1e-8 + magnitude * 1e-10) { dispose(); return undefined; }
      }
      return { status: 'optimal', value: c.reduce((sum, cost, j) => sum + cost * x[j], 0), x };
    } catch {
      // Native failures never change a solver status: the caller reruns the original LP.
      unavailable = true; dispose(); return undefined;
    }
  };
  return { solve, dispose };
}
