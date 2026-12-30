import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { flowKernelEnabled } from '@engine-test/flow-kernel';
import { beginRattleFrame } from '@engine-test/rt/native';
import { useStore, solveGraph, createSolveGraphRuntime } from '../store';
import { presentDiagnostic } from '../diagnostics/presentDiagnostic';
import { TEST_DRIVER_PROCESS_ID } from '../data/testNodes';
import { createHighsProbeKernel } from './highsProbeKernel';
import { createHighsMipKernel } from './highsMipKernel';
import { setNumericProbeSolver } from '@engine-test/numericProbeBackend';
import { setNativeIntegerSolver } from '@engine-test/nativeIntegerBackend';

const fixture = readFileSync(new URL('../../docs/research/calculator-optimization/net-water-loop.canvas.json', import.meta.url), 'utf8');
// The original terminal FlushToiletUse now follows connections, so it is an
// ordinary outlet even though its catalog default is "all". That graph has
// positive feasible activity and must not be labelled zero-only.
// For the diagnostic lifecycle below, make this stock genuinely intermediate:
// a synthetic test converter consumes one use and returns two. With "all",
// duplicant production + converter activity = 0. Upstream processes can
// still run until we close the routes bypassing that service.
const blockedFixture = JSON.parse(fixture);
blockedFixture.nodes.push({
  id: 'blocked-service', type: 'process', position: { x: 0, y: 0 }, data: {
    kind: 'process', processId: TEST_DRIVER_PROCESS_ID,
    testDriver: { schemaVersion: 1, name: 'Blocked service', discrete: false, ports: [
      { id: 'in', direction: 'input', amount: 1 },
      { id: 'out', direction: 'output', amount: 2 },
    ] },
  },
});
blockedFixture.edges.push(
  { id: 'blocked-service-in', source: 'mat_1307', target: 'blocked-service', data: { testPort: { id: 'in' } } },
  { id: 'blocked-service-out', source: 'blocked-service', target: 'mat_1307', data: { testPort: { id: 'out' } } },
);
const st = () => useStore.getState();
const code = 'solver.cycle-zero-only';
const load = (blocked = true) => { st().setAutoSolve(false); st().importCanvas(blocked ? JSON.stringify(blockedFixture) : fixture); };
const merge = () => { st().mergeMaterialNodes('mat_1229', 'mat_1330'); st().calculateNow(); };
const closeBypasses = () => {
  // Lumber, CO₂, meat and barbecue can each leave before reaching the service.
  for (const id of ['mat_1235', 'mat_1243', 'mat_1258', 'mat_1266']) st().setMaterialSettlement(id, 'all');
  st().calculateNow();
};
const diagnostic = () => st().diagnostics.find(item => item.code === code);
const checkActivity = (blocked: boolean) => {
  for (const exactVerification of [false, true]) {
    const runtime = createSolveGraphRuntime();
    const cold = solveGraph(st().nodes, st().edges, { exactVerification }, runtime);
    assert.equal(cold.solveTrace.verification?.complete, true);
    assert.equal(cold.solveTrace.processes.proc_1231.actualScale, 0);
    assert.equal(cold.diagnostics.find(item => item.code === code)?.blocking, blocked ? true : undefined);
    // A numeric proposal can depend on the allowance. The first switch
    // may recompute the component. Repeating either limit must reuse it.
    for (const maxIntegerSearchNodes of [512, 15]) {
      const options = { exactVerification, maxIntegerSearchNodes };
      const switched = solveGraph(st().nodes, st().edges, options, runtime);
      const fresh = solveGraph(st().nodes, st().edges, options);
      assert.deepEqual(switched.diagnostics, fresh.diagnostics);
      assert.deepEqual(switched.conflict, fresh.conflict);
      if (exactVerification || maxIntegerSearchNodes === 512) assert.ok(switched.incrementalSolve!.cacheHits > 0);
      const warm = solveGraph(st().nodes, st().edges, options, runtime);
      assert.ok(warm.incrementalSolve!.cacheHits > 0);
      assert.deepEqual(warm.diagnostics, cold.diagnostics);
      assert.deepEqual(warm.conflict, cold.conflict);
    }
  }
};
const highs = flowKernelEnabled ? undefined : await (await import('highs')).default();
const lp = highs && createHighsProbeKernel(highs), mip = highs && createHighsMipKernel(highs);
setNumericProbeSolver(lp?.solve); setNativeIntegerSolver(mip?.begin ?? beginRattleFrame);
try {
  load(false); st().calculateNow();
  assert.equal(diagnostic(), undefined, 'The original separated graph is not flagged');
  merge();
  assert.equal(st().conflict, null);
  assert.equal(diagnostic(), undefined, 'An open terminal must not be mistaken for a constraint proving zero-only activity');
  assert.equal(st().solveTrace.processes.proc_1231.actualScale, 0,
    'A chosen zero result alone is not proof that all positive solutions are infeasible');
  load(); st().calculateNow();
  assert.equal(diagnostic(), undefined, 'The blocked-service variant remains feasible before merging the return water');
  await Promise.resolve(); useStore.setState({ historyPast: [], historyFuture: [] });
  st().beginHistoryBatch(); merge();
  assert.equal(diagnostic(), undefined, 'Optional intermediate outlets still permit positive activity');
  checkActivity(false);
  closeBypasses(); st().endHistoryBatch();
  assert.equal(st().historyPast.length, 1);
  assert.equal(st().solveTrace.processes.proc_1231.actualScale, 0);
  assert.ok(diagnostic()?.blocking);
  assert.ok(st().conflict?.nodeIds.includes('mat_1229'));
  assert.ok(st().conflict?.nodeIds.includes('proc_1231'));
  const presentation = presentDiagnostic(diagnostic()!, st().nodes);
  assert.equal(presentation.title, '循环无法平衡');
  assert.ok(presentation.detail.includes('全零结果'));
  assert.deepEqual(presentation.remedies, [], 'The requested feedback does not add unverified fixes');
  const source = st().exportCanvas();
  checkActivity(true);
  assert.equal(st().exportCanvas(), source, 'Diagnosis preserves the authored graph');
  st().undo(); st().calculateNow(); assert.equal(diagnostic(), undefined);
  st().redo(); st().calculateNow(); assert.ok(diagnostic());
  st().importCanvas(st().exportCanvas()); st().calculateNow(); assert.ok(diagnostic());
  for (const mode of ['breakpoint', 'all'] as const) {
    load(); merge(); closeBypasses(); assert.ok(diagnostic());
    st().setMaterialSettlement('mat_1243', 'normal');
    st().setMaterialSettlement('mat_1229', mode); st().calculateNow();
    assert.equal(diagnostic(), undefined, `Allowing CO₂ surplus and ${mode} on water restores activity`);
    assert.equal(st().conflict, null);
    assert.equal(st().solveTrace.processes.proc_1231.actualScale, 26);
  }
  load(); merge(); closeBypasses();
  st().setProcessCount('proc_1228', 0); st().calculateNow();
  assert.equal(diagnostic(), undefined, 'A stopped source is not an active goal');
  st().setProcessCount('proc_1228', 1); st().calculateNow(); assert.ok(diagnostic());
  st().setProcessCount('proc_1231', 0); st().calculateNow();
  assert.ok(diagnostic(), 'The existing zero entry cancels a pin; it does not disable the trees');
  load(); merge(); closeBypasses();
  const expectedDiagnostics = structuredClone(st().diagnostics);
  useStore.setState({ nodes: st().nodes.map(node => ({ ...node, selected: true })) });
  const group = st().foldSelection('Cycle diagnosis regression');
  assert.ok(group); st().calculateNow(); assert.ok(diagnostic());
  assert.deepEqual(st().diagnostics, expectedDiagnostics);
  st().unfoldGroup(group); st().calculateNow();
  assert.deepEqual(st().diagnostics, expectedDiagnostics);
  const reordered = JSON.parse(st().exportCanvas()); reordered.nodes.reverse(); reordered.edges.reverse();
  st().importCanvas(JSON.stringify(reordered)); st().calculateNow();
  assert.deepEqual(st().diagnostics, expectedDiagnostics, 'Import order must not change the reported cycle');
  console.log('Merged water graph: no false alarm for an open terminal; blocked intermediate cycle preserves errors, authored input, warm-cache parity, undo/redo, reload, settings, explicit stops and fold round trips.');
} finally { setNumericProbeSolver(undefined); setNativeIntegerSolver(undefined); lp?.dispose(); mip?.dispose(); }
