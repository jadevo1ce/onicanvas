import { strict as assert } from 'node:assert';
import { useStore, solveGraph } from '../store';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { anonymousCanvasBuilder } from './fixtures/balanceBreakpointCertification';
import { processById } from '../data/processes';

const state = () => useStore.getState();
state().setAutoSolve(false);
const near = (actual: number | undefined, expected: number) => assert.ok(
  actual != null && Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
function load(demand?: number, fixedConsumer = false, branch = false) {
  const builder = anonymousCanvasBuilder();
  builder.addMaterial('A', true); builder.addMaterial('B');
  builder.addDriver('source', { A: 10 }, { fixed: true });
  builder.addDriver('process', { A: -1, B: 1 }, { discrete: true });
  if (branch) {
    builder.addMaterial('C'); builder.addDriver('branch', { A: -1, C: 1 }, { discrete: true });
  }
  state().importCanvas(JSON.stringify(builder.document()));
  if (demand != null) state().setExternalPort('B', { mode: 'pin', value: demand });
  if (fixedConsumer) state().setProcessCount('process', 4);
}
const calculate = () => solveGraph(state().nodes, state().edges, { exactVerification: false });
const scale = (result: ReturnType<typeof calculate>, id: string) => result.solveTrace.processes[id]?.actualScale;
const net = (result: ReturnType<typeof calculate>, id: string) => result.balance.find(value => value.nodeId === id)?.net;
load();
let result = calculate();
near(scale(result, 'process'), 10);
load(4); result = calculate();
near(scale(result, 'process'), 4); near(net(result, 'A'), 6);
const quantities = structuredClone(state().nodes.find(node => node.id === 'B')!.data);
state().setMaterialSettlement('A', 'all'); result = calculate();
near(scale(result, 'process'), 10); near(net(result, 'A'), 0);
assert.deepEqual(state().nodes.find(node => node.id === 'B')!.data, quantities, 'Handling never rewrites a demand');
state().setMaterialSettlement('A', 'breakpoint'); result = calculate();
near(scale(result, 'process'), 4); near(net(result, 'A'), 6);
load(4, true);
state().setMaterialSettlement('A', 'all'); result = calculate();
assert.ok(result.conflict, 'All cannot discard the remaining six or override a fixed consumer');
state().setMaterialSettlement('A', 'breakpoint'); result = calculate();
assert.equal(result.conflict, null); near(scale(result, 'process'), 4); near(net(result, 'A'), 6);
state().setExternalPort('A', { mode: 'pin', value: -100 }, true); result = calculate();
assert.equal(result.conflict, null, 'An input allowance does not disable the independent breakpoint outlet');
const mixed = result.balance.find(value => value.nodeId === 'A')!;
near(mixed.externalInput, 0); near(mixed.externalOutput, 6); near(mixed.flow, 10);

load(4, false, true);
state().setExternalPort('C', { mode: 'pin', value: 4 }); result = calculate();
near(scale(result, 'process'), 4); near(scale(result, 'branch'), 4); near(net(result, 'A'), 2);
state().setMaterialSettlement('A', 'all'); result = calculate();
near((scale(result, 'process') ?? 0) + (scale(result, 'branch') ?? 0), 10); near(net(result, 'A'), 0);
near(scale(result, 'source'), 1);

// A written quantity and a breakpoint survive together in the real projection.
state().setExternalPort('B', { mode: 'pin', value: 4 });
state().setMaterialSettlement('B', 'breakpoint');
const projected = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true }).graph;
const boundary = projected.boundaries.find(item => item.material === 'B')!;
assert.equal(boundary.minExport, 4); assert.equal(boundary.balanceBreakpoint, undefined);
state().setMaterialSettlement('B', 'all');
assert.equal(state().nodes.find(node => node.id === 'B')!.data.kind, 'material');
const saved = state().exportCanvas(); state().importCanvas(saved);
const after = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true }).graph;
assert.equal(after.boundaries.find(item => item.material === 'B')?.minExport, 4);
assert.equal(after.boundaries.find(item => item.material === 'B')?.surplusPolicy, undefined);
state().setMaterialSettlement('B', 'breakpoint');
state().setExternalPort('B', null, true);
const cleared = state().nodes.find(node => node.id === 'B')!;
assert.equal(cleared.data.kind === 'material' && cleared.data.settlement, 'breakpoint', 'Clearing a quantity preserves handling');

for (const ratio of [.5, 1]) {
  const cycle = anonymousCanvasBuilder();
  cycle.addMaterial('A'); cycle.addMaterial('B');
  cycle.addDriver('source', { A: 10 }, { fixed: true });
  cycle.addDriver('forward', { A: -1, B: 1 });
  cycle.addDriver('return', { B: -1, A: ratio });
  state().importCanvas(JSON.stringify(cycle.document()));
  state().setMaterialSettlement('A', 'all'); state().setMaterialSettlement('B', 'all');
  result = calculate();
  if (ratio === .5) {
    assert.equal(result.conflict, null); near(scale(result, 'forward'), 20); near(scale(result, 'return'), 20);
    near(net(result, 'A'), 0); near(net(result, 'B'), 0);
  } else assert.ok(result.conflict, 'A lossless cycle cannot dispose of new inflow by circulation');
}

state().resetCanvas();
const hatch = [...processById.values()].find(process => process.kind === 'critter' && process.entityId === 'Hatch')!;
const animal = state().addProcessNode(hatch.id, { x: 0, y: 0 });
state().setCritterConfig(animal, { tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult', considerMorphs: false });
state().setProcessCount(animal, 6);
const egg = state().nodes.find(node => node.data.kind === 'material' && node.data.materialId === 'HatchEgg')!;
assert.equal(egg.data.kind === 'material' && egg.data.settlement, 'all');
result = calculate(); assert.equal(result.conflict, null, 'A terminal egg is an ordinary output until a destination is connected');
near(net(result, egg.id), 6.105263157894738);
state().setMaterialSettlement(egg.id, 'breakpoint'); result = calculate();
assert.equal(result.conflict, null); near(scale(result, animal), 6);
state().setMaterialSettlement(egg.id, 'all'); state().addEggConversion(egg.id, 'cull:HatchEgg');
result = calculate();
assert.equal(result.conflict, null); near(scale(result, animal), 6); near(net(result, egg.id), 0);
console.log('Real store settlement: legacy supply/demand driving, mutual switches, fixed conflicts, shared branches, independent quantities and saved projection passed.');
