import type { Highs, Model } from 'highs';
import type { LpResult } from './lp';
import type { NativeIntegerFrame } from './nativeIntegerBackend';
import { createHighsProbeKernel } from './highsProbeKernel';

const dot = (row: number[], x: number[]) => row.reduce((sum, value, index) => sum + value * x[index], 0);
function feasible(A: number[][], b: number[], x: number[], n: number, groups: number[][]): boolean {
  return x.length === n && x.every(value => Number.isFinite(value) && value >= -1e-9)
    && groups.every(group => {
      const count = group.reduce((sum, index) => sum + x[index], 0);
      return Math.abs(count - Math.round(count)) <= 1e-9;
    }) && A.every((row, index) => {
      const magnitude = Math.abs(b[index]) + row.reduce((sum, value, j) => sum + Math.abs(value * x[j]), 0);
      return Math.abs(dot(row, x) - b[index]) <= 1e-8 + 1e-10 * magnitude;
    });
}
function sparse(rows: number[][], n: number) {
  const starts = [0], indices: number[] = [], values: number[] = [];
  for (const row of rows) {
    row.forEach((value, index) => { if (value !== 0) { indices.push(index); values.push(value); } });
    starts.push(indices.length);
  }
  return { format: 'csr' as const, numCols: n, numRows: rows.length, starts, indices, values };
}

/** Repaired native MIP: integer counts constrain recipe sums, never each recipe.
 * Scaled rows are checked in original units; the caller then materialises and
 * verifies the fixed integer plan through the ordinary publication path. */
export function createHighsMipKernel(highs: Highs) {
  const lp = createHighsProbeKernel(highs, 0);
  let current: { model: Model; rows: number[][]; rhs: number[]; columns: number; groupKey: string } | undefined;
  const stats = { mipCalls: 0, lpShortcuts: 0, nodes: 0, rejected: 0 };
  const dispose = () => {
    const previous = current; current = undefined;
    try { previous?.model.dispose(); } catch { /* Teardown cannot change the calculation outcome. */ }
    lp.dispose();
  };
  const begin = (budget: number): NativeIntegerFrame => {
    let previousIntegerPoint: number[] | undefined;
    const frame: NativeIntegerFrame = { spent: 0, solve(A, b, c, groups, relaxation) {
      try {
        if (frame.spent >= budget || !groups.length || !c.length || !A.length || A.length !== b.length
          || !c.every(Number.isFinite) || !b.every(Number.isFinite)
          || A.some(row => row.length !== c.length || !row.every(Number.isFinite))) throw new Error('Unproved native MIP domain');
        const relaxed = lp.solve(A, b, c) ?? relaxation();
        // A feasible integer incumbent at the continuous lower bound proves this
        // stage already optimal. In particular, do not re-search a constant
        // objective in a symmetric integer model.
        if (relaxed.status === 'optimal' && relaxed.x) for (const x of [relaxed.x, previousIntegerPoint]) {
          if (!x || !feasible(A, b, x, c.length, groups)) continue;
          const value = dot(c, x);
          if (Math.abs(value - relaxed.value) > 1e-10 + 1e-12 * Math.max(Math.abs(value), Math.abs(relaxed.value))) continue;
          previousIntegerPoint = x.slice(); stats.lpShortcuts++;
          return { status: 'optimal', value, x: x.slice() };
        }
        const n = c.length, columns = n + groups.length;
        const rows = A.map(row => [...row, ...groups.map(() => 0)]);
        const rhs = [...b, ...groups.map(() => 0)], cost = [...c, ...groups.map(() => 0)];
        for (let index = 0; index < groups.length; index++) {
          const row = new Array<number>(columns).fill(0);
          for (const variable of groups[index]) row[variable] = 1;
          row[n + index] = -1; rows.push(row);
        }
        // Binary-exact changes of equation units repair the burger graph's
        // large objective locks without relaxing feasibility tolerances.
        rows.forEach((row, index) => {
          const magnitude = row.reduce((max, value) => Math.max(max, Math.abs(value)), Math.abs(rhs[index]));
          const divisor = 2 ** Math.max(0, Math.ceil(Math.log2(magnitude / 1024)));
          if (divisor > 1) { rows[index] = row.map(value => value / divisor); rhs[index] /= divisor; }
        });
        const groupKey = JSON.stringify(groups), changes: [number, number, number][] = [];
        if (current?.columns === columns && current.groupKey === groupKey) {
          for (let i = 0; i < Math.min(rows.length, current.rows.length); i++) {
            for (let j = 0; j < columns; j++) if (rows[i][j] !== current.rows[i][j]) changes.push([i, j, rows[i][j]]);
          }
        }
        if (!current || current.columns !== columns || current.groupKey !== groupKey || changes.length > 300) {
          current?.model.dispose();
          const model = highs.createModel({ numCols: columns, numRows: rows.length,
            colCost: cost, colLower: new Array(columns).fill(0), colUpper: new Array(columns).fill(highs.infinity),
            rowLower: rhs, rowUpper: rhs, matrix: sparse(rows, columns),
            integrality: new Int32Array([...c.map(() => 0), ...groups.map(() => 1)]) });
          current = { model, columns, rows, rhs, groupKey };
          // HiGHS 1.15.1 MIP presolve can stall past time_limit even on a
          // three-driver model after locking the reference-distance objective.
          // Keep native branch-and-bound, but skip this unsafe presolve pass.
          // The separate continuous LP preparation/shortcuts remain enabled.
          model.options.set({ output_flag: false, solver: 'choose', presolve: 'off', random_seed: 0,
            primal_feasibility_tolerance: 1e-9, dual_feasibility_tolerance: 1e-9,
            mip_feasibility_tolerance: 1e-9, mip_rel_gap: 0, mip_abs_gap: 0, small_matrix_value: 1e-12 });
        } else {
          const model = current.model;
          if (rows.length < current.rows.length) model.deleteRows({ kind: 'range', from: rows.length, to: current.rows.length - 1 });
          for (const [i, j, value] of changes) model.changeCoefficient(i, j, value);
          for (let i = 0; i < Math.min(rows.length, current.rows.length); i++) {
            if (rhs[i] !== current.rhs[i]) model.changeRowBounds(i, rhs[i], rhs[i]);
          }
          for (let i = current.rows.length; i < rows.length; i++) {
            const row = sparse([rows[i]], columns);
            model.addRow(rhs[i], rhs[i], { indices: row.indices, values: row.values });
          }
          model.changeColsCost({ kind: 'range', from: 0, to: columns - 1 }, cost);
          current.rows = rows; current.rhs = rhs;
        }
        const model = current.model;
        model.zeroAllClocks(); model.options.set({ time_limit: 0.5, mip_max_nodes: Math.max(0, budget - frame.spent) });
        try { model.run(); } catch { model.clearSolver(); model.run(); }
        stats.mipCalls++;
        const nodes = Math.max(1, Number(model.info.get('mip_node_count')) || 0);
        frame.spent += nodes; stats.nodes += nodes;
        if (model.getModelStatus() !== highs.constants.modelStatus.optimal) throw new Error('Unproved native MIP result');
        const x = Array.from(model.getSolution().colValue).slice(0, n);
        if (!feasible(A, b, x, n, groups)) throw new Error('Invalid native MIP candidate');
        previousIntegerPoint = x.slice();
        return { status: 'optimal', value: dot(c, x), x };
      } catch (error) { stats.rejected++; dispose(); throw error; }
    } };
    return frame;
  };
  return { begin, dispose, stats: () => ({ ...stats }) };
}
