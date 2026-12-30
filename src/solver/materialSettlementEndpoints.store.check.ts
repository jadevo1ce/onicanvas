import { strict as assert } from 'node:assert';
import { useStore, solveGraph } from '../store';
import { anonymousCanvasBuilder } from './fixtures/balanceBreakpointCertification';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { materialSettlementContext } from '../utils/materialSettlementContext';
import { canvasMaterialFlowSummary } from '../components/balanceSummary';
import { driverOf } from '../driverPortState';

const s = () => useStore.getState();
s().setAutoSolve(false);
const calculate = () => solveGraph(s().nodes, s().edges);
const load = () => {
  const b = anonymousCanvasBuilder();
  b.addMaterial('source'); b.addMaterial('product');
  b.addDriver('consumer', { source: -2, product: 3 }, { fixed: true });
  s().importCanvas(JSON.stringify(b.document()));
};
// Both endpoint directions, both retained policies and both pin directions must
// calculate exactly like ordinary resources, including certified external flow.
for (const id of ['source', 'product']) for (const mode of ['all', 'breakpoint'] as const) {
  for (const pin of [undefined, id === 'source' ? -4 : 1]) {
    load();
    if (pin != null) s().setExternalPort(id, { mode: 'pin', value: pin });
    const normal = calculate();
    s().setMaterialSettlement(id, mode);
    const authored = s().exportCanvas();
    const result = calculate();
    assert.equal(result.conflict, null);
    assert.deepEqual(result.balance, normal.balance);
    assert.deepEqual(result.solveTrace.processes, normal.solveTrace.processes);
    assert.deepEqual(canvasMaterialFlowSummary(result.nodes, result.balance),
      canvasMaterialFlowSummary(normal.nodes, normal.balance));
    assert.equal(s().exportCanvas(), authored, 'Solving never erases the stored choice or quantity');
    const restored = result.nodes.find(n => n.id === id)?.data;
    assert.equal(restored?.kind === 'material' && restored.settlement, mode);
    const boundary = storeToLinear(s().nodes, s().edges, { autoSlackOpenEnds: true }).graph.boundaries.find(b => b.material === id)!;
    assert.equal(boundary.balanceBreakpoint, undefined);
    assert.equal(boundary.surplusPolicy, undefined);
    assert.equal(boundary.importPriority, undefined);
  }
}
// A legacy/default input breakpoint loses its special source priority as well.
load(); s().setExternalPort('source', { mode: 'balance', dir: 'in', priority: 1 });
assert.equal(storeToLinear(s().nodes, s().edges, { autoSlackOpenEnds: true }).graph.boundaries
  .find(b => b.material === 'source')?.importPriority, undefined);

// The same saved setting activates on connecting the second side. A fixed
// consumer of 2 cannot use all 10; a breakpoint may leave 8. Folding must not
// turn this intermediate stock into an endpoint merely by hiding its edges.
for (const mode of ['all', 'breakpoint'] as const) {
  const b = anonymousCanvasBuilder();
  b.addMaterial('stock'); b.addMaterial('product');
  b.addDriver('producer', { stock: 10 }, { fixed: true });
  b.addDriver('consumer', { stock: -2, product: 3 }, { fixed: true });
  s().importCanvas(JSON.stringify(b.document()));
  s().setMaterialSettlement('stock', mode);
  const nodes = s().nodes, edges = s().edges;
  const isolated = edges.filter(e => e.source !== 'stock');
  assert.equal(materialSettlementContext(nodes, isolated).settlement('stock', nodes.find(n => n.id === 'stock')!.data as import('../types').MaterialNodeData), 'normal');
  assert.equal(solveGraph(nodes, isolated).conflict, null);
  const connected = calculate();
  assert.equal(!!connected.conflict, mode === 'all');
  if (mode === 'breakpoint') assert.equal(connected.balance.find(b => b.nodeId === 'stock')?.net, 8);
  s().onNodesChange(['consumer', 'product'].map(id => ({ type: 'select' as const, id, selected: true })));
  assert.ok(s().foldSelection('Consumer'));
  const ctx = materialSettlementContext(s().nodes, s().edges);
  assert.equal(ctx.isIntermediate('stock'), true);
  assert.equal(!!calculate().conflict, mode === 'all');
}

// Imported grouped conversions may retain mixed per-edge input flags. The
// bridge ignores the shared input if any member does, so that stock is an
// endpoint. A different stock using the same group name must stay independent.
for (const reverse of [false, true]) for (const mode of ['all', 'breakpoint'] as const) {
  const b = anonymousCanvasBuilder();
  for (const id of ['stock', 'A', 'B', 'other-stock', 'other-product']) b.addMaterial(id);
  b.addDriver('producer', { stock: 1 }, { fixed: true });
  b.addDriver('other-producer', { 'other-stock': 1 }, { fixed: true });
  const document = b.document();
  document.edges.push(
    { id: 'group-first', source: 'stock', target: 'A', type: 'rate',
      data: { driver: { ratio: 1, group: 'conversion', ignoredInput: true } } },
    { id: 'group-second', source: 'stock', target: 'B', type: 'rate',
      data: { driver: { ratio: 1, group: 'conversion' } } },
    { id: 'group-other-source', source: 'other-stock', target: 'other-product', type: 'rate',
      data: { driver: { ratio: 1, group: 'conversion' } } },
  );
  if (reverse) { document.nodes.reverse(); document.edges.reverse(); }
  s().importCanvas(JSON.stringify(document));
  s().setMaterialSettlement('stock', mode);
  s().setMaterialSettlement('other-stock', 'all');
  const authored = s().exportCanvas();
  const inputChoices = () => s().edges.filter(edge => driverOf(edge)).map(edge => ({
    id: edge.id, ignoredInput: driverOf(edge)?.ignoredInput,
  }));
  const authoredInputChoices = inputChoices();
  const context = materialSettlementContext(s().nodes, s().edges);
  assert.equal(context.isIntermediate('stock'), false);
  assert.equal(context.isIntermediate('other-stock'), true);
  const projection = storeToLinear(s().nodes, s().edges, { autoSlackOpenEnds: true }).graph;
  assert.ok(!projection.strictClosedMaterials?.includes('stock'));
  assert.ok(projection.strictClosedMaterials?.includes('other-stock'));
  assert.equal(projection.boundaries.find(boundary => boundary.material === 'stock')?.balanceBreakpoint, undefined);
  s().calculateNow();
  assert.equal(s().conflict, null, 'An ignored grouped input must not activate a terminal stock policy');
  assert.equal(s().balance.find(entry => entry.nodeId === 'stock')?.net, 1);
  assert.equal(s().balance.find(entry => entry.nodeId === 'other-stock')?.net, 0);
  assert.deepEqual(inputChoices(), authoredInputChoices, 'Calculation preserves the imported per-edge choices');
  s().importCanvas(authored); s().calculateNow();
  assert.equal(s().conflict, null);
  assert.equal(s().balance.find(entry => entry.nodeId === 'stock')?.net, 1);
}

// Configuration-level topology does not flicker with zero or pending heat flow.
load();
const source = s().nodes.find(n => n.id === 'source')!;
const deposit = { ...source, data: { ...source.data, transport: { channel: 'test', role: 'withdraw' as const } } };
assert.equal(materialSettlementContext([deposit, ...s().nodes.filter(n => n.id !== 'source')], s().edges).isIntermediate('source'), true);
assert.equal(materialSettlementContext(s().nodes, [...s().edges, {
  id: 'thermal', source: 'heater', target: 'source', data: { thermalPending: true, rate: 0 },
}]).isIntermediate('source'), true);
console.log('Endpoint handling: source/output equivalence, pins, source priority, ledger, saved intent, reconnect, folds, grouped ignored inputs and thermal/transport topology passed.');
