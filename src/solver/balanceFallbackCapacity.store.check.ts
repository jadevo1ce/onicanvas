// 旧上限画布迁移回归。用户运行上限已移除，旧 count 保留为固定运行数量。
// 原先依赖用户上限的 IIS / 容量反事实不再是应用契约；底层物理容量仍由 cap.check 覆盖。
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { useStore } from '../store';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { useLegacySettlementForSolverCheck } from './fixtures/legacySettlementForCheck';
import type { AppNodeData } from '../types';
import type { Node, Edge } from '@xyflow/react';

const state = () => useStore.getState();
const names = [
  'nonbinding-cap', 'active-irrelevant-cap', 'binding-cap', 'integer-binding-cap',
  'integer-multi-cap', 'integer-partial-cycle', 'integer-redundant-cap', 'two-binding-caps',
] as const;
const fixture = (name: typeof names[number]) => JSON.parse(readFileSync(
  new URL(`./fixtures/balance-breakpoint-${name}.canvas.json`, import.meta.url), 'utf8',
)) as { nodes: Node<AppNodeData>[]; edges: Edge[] };
const load = (name: typeof names[number], reversed = false) => {
  const doc = fixture(name);
  if (reversed) { doc.nodes.reverse(); doc.edges.reverse(); }
  state().resetCanvas();
  state().setAutoSolve(false);
  state().importCanvas(JSON.stringify(doc));
  // Isolate the historical breakpoint contract from the new default stock policy.
  useLegacySettlementForSolverCheck();
  return doc;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => {
  assert.ok(actual != null && Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
};
const snapshot = () => ({
  status: state().solveTrace.status,
  scales: Object.fromEntries(Object.entries(state().solveTrace.processes)
    .sort(([a], [b]) => a.localeCompare(b)).map(([id, trace]) => [id, trace.actualScale])),
  balances: Object.fromEntries(state().balance.map(row => [row.nodeId, row.net] as const).sort(([a], [b]) => String(a).localeCompare(String(b)))),
});

for (const name of names) {
  let forward: ReturnType<typeof snapshot> | undefined;
  for (const reversed of [false, true]) {
    const doc = load(name, reversed);
    const legacy = doc.nodes.filter(node => node.data.kind === 'process' && node.data.mode === 'cap');
    assert.ok(legacy.length > 0);
    const { graph } = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
    for (const original of legacy) {
      if (original.data.kind !== 'process') continue;
      const data = state().nodes.find(node => node.id === original.id)?.data;
      if (data?.kind !== 'process') throw new Error('Missing migrated process');
      assert.equal(data.mode, undefined);
      assert.equal(data.count, original.data.count);
      assert.equal(data.pinned, original.data.pinned);
      assert.equal(graph.drivers.find(driver => driver.id === original.id)?.fixedCount, original.data.count);
      assert.equal(graph.drivers.find(driver => driver.id === original.id)?.capCount, undefined);
    }
    const before = state().exportCanvas();
    state().calculateNow();
    for (const original of legacy) {
      if (original.data.kind !== 'process') continue;
      const trace = state().solveTrace.processes[original.id];
      assert.equal(trace?.capacity, undefined);
      if (trace?.actualScale != null) near(trace.actualScale, original.data.count!);
      const current = state().nodes.find(node => node.id === original.id)?.data;
      if (current?.kind !== 'process') throw new Error('Missing solved process');
      assert.equal(current.count, original.data.count);
    }
    assert.ok(!state().exportCanvas().includes('"mode":"cap"'));
    const result = snapshot();
    // Solving and reversing the graph never changes the user's fixed constraints.
    state().importCanvas(before);
    useLegacySettlementForSolverCheck();
    state().calculateNow();
    assert.deepEqual(snapshot(), result);
    if (forward) {
      assert.equal(result.status, forward.status);
      for (const [id, value] of Object.entries(forward.scales)) {
        if (value == null) assert.equal(result.scales[id], undefined);
        else near(result.scales[id], value);
      }
      for (const [id, value] of Object.entries(forward.balances)) near(result.balances[id], value);
    } else forward = result;
  }
  console.log(`✅ ${name}: 原数值、固定约束、往返与正逆序一致`);
}

// A formerly loose ceiling is now an explicit fixed run; clearing it restores automatic sizing.
load('nonbinding-cap');
state().calculateNow();
assert.equal(state().solveTrace.status, 'conflict');
state().setProcessCount('pump', undefined);
state().calculateNow();
assert.equal(state().solveTrace.status, 'determined');
near(state().solveTrace.processes.pump?.actualScale, 1.776);
near(state().balance.find(row => row.nodeId === 'water-break')?.net, -1000);

// Explicit fixed runs still authorize the existing breakpoint to supply their actual shortfall.
load('binding-cap');
state().calculateNow();
assert.equal(state().solveTrace.status, 'determined');
near(state().solveTrace.processes.electrolyzer?.actualScale, 1);
near(state().solveTrace.processes.pump?.actualScale, 2);
near(state().balance.find(row => row.nodeId === 'oxygen-break')?.net, -112);

load('integer-binding-cap');
state().calculateNow({ maxIntegerSearchNodes: 2 });
assert.equal(state().solveIncomplete?.reason, 'integer-node-budget');
assert.equal(state().conflict, null);
assert.equal(state().balance.length, 0);
state().calculateNow({ maxIntegerSearchNodes: 512 });
assert.equal(state().solveTrace.status, 'determined');
near(state().solveTrace.processes.palm?.actualScale, 2);
near(state().balance.find(row => row.nodeId === 'sulfur-break')?.net, -16.666662816666673);
console.log('✅ 旧上限改固定运行、清空数量、断点补入和整数预算均通过');
