// Run with pnpm example:electrolyzer. The store only builds this small canvas.
// The application passes the resulting graph to the same public API in a Worker.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { solve } from 'rattle-flow-engine';
import { useStore } from '../store';
import { storeToLinear } from '../calculation/integration/store-bridge';

const state = useStore.getState;
state().resetCanvas();
state().setAutoSolve(false);

// Adding a source loads the real recipe and creates its water and hydrogen ports.
const oxygen = state().addMaterialNode('Oxygen', { x: 600, y: 0 });
state().addSourceProcess(oxygen, 'b:Electrolyzer#0');

function materialId(name: string) {
  const node = state().nodes.find(n => n.data.kind === 'material' && n.data.materialId === name);
  if (!node) throw new Error('Missing ' + name);
  return node.id;
}

// All rates here are g/s. Check the current canvas without changing its input.
function checkPlan(waterIn: number, expectedScale: number, expectedOxygen: number, expectedHydrogen: number) {
  const { graph, topologyIssues } = storeToLinear(state().nodes, state().edges, {
    autoSlackOpenEnds: true, exactVerification: true,
  });
  assert.equal(topologyIssues.length, 0);

  const answer = solve(graph, { exactVerification: true });
  if (answer.state !== 'result') throw new Error('No complete solution: ' + answer.state);
  assert.equal(answer.unavailable.size, 0);
  assert.equal(answer.conflicts.length, 0);
  assert.equal(answer.result.verification?.complete, true);
  assert.equal(answer.result.scales[0]?.value, expectedScale);

  const { externals } = answer.result;
  const { receipts } = answer;
  // Engine boundaries use positive imports and negative exports. Receipts are
  // keyed by the measurement object, so read them before copying the result.
  function checkedBoundary(id: string, expected: number) {
    const flow = externals.find(item => item.material === id);
    if (!flow?.determined) throw new Error('Expected a determined boundary for ' + id);
    assert.equal(flow.value, expected);
    assert.deepEqual(receipts.get(flow)?.quantity, {
      numerator: String(expected), denominator: '1',
    });
    return flow.value;
  }
  const supply = checkedBoundary(materialId('Water'), waterIn);
  const oxygenOut = -checkedBoundary(materialId('Oxygen'), -expectedOxygen);
  const hydrogenOut = -checkedBoundary(materialId('Hydrogen'), -expectedHydrogen);
  assert.equal(oxygenOut + hydrogenOut, supply);
  return `Water ${supply} g/s -> oxygen ${oxygenOut} g/s + hydrogen ${hydrogenOut} g/s (scale ${answer.result.scales[0].value})`;
}

// Canvas convention: a negative pin supplies material.
const water = materialId('Water');
state().setExternalPort(water, { mode: 'pin', value: -1000 });
const full = checkPlan(1000, 1, 888, 112);
console.log(full);

state().setExternalPort(water, { mode: 'pin', value: -500 });
console.log(checkPlan(500, 0.5, 444, 56));

// The downloadable example should reproduce the full-flow case as saved.
state().resetCanvas();
state().setAutoSolve(false);
const sample = new URL('../../docs/examples/electrolyzer.canvas.json', import.meta.url);
state().importCanvas(readFileSync(sample, 'utf8'));
assert.equal(checkPlan(1000, 1, 888, 112), full);
