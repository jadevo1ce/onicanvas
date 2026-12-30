// Run with pnpm example:electrolyzer. The store only builds this small canvas.
// The application passes the resulting graph to the same public API in a Worker.
import { strict as assert } from 'node:assert';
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
const water = materialId('Water');
const hydrogen = materialId('Hydrogen');

// Canvas convention: a negative pin supplies material. All rates here are g/s.
function run(waterIn: number, expectedScale: number, expectedOxygen: number, expectedHydrogen: number) {
  state().setExternalPort(water, { mode: 'pin', value: -waterIn });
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
  const supply = checkedBoundary(water, waterIn);
  const oxygenOut = -checkedBoundary(oxygen, -expectedOxygen);
  const hydrogenOut = -checkedBoundary(hydrogen, -expectedHydrogen);
  assert.equal(oxygenOut + hydrogenOut, supply);
  console.log(`Water ${supply} g/s -> oxygen ${oxygenOut} g/s + hydrogen ${hydrogenOut} g/s (scale ${answer.result.scales[0].value})`);
}

run(1000, 1, 888, 112);
run(500, 0.5, 444, 56);
