import { strict as assert } from 'node:assert';
import { useStore, findNodeDeep } from '../store';
import { processById } from '../data/processes';
import { DEFAULT_CRITTER_CONFIG, critterPorts } from '../data/critterModel';
import { resolveCritterEggChances } from '../data/critterEggChances';
import { SWEETLE_TENDING_ID } from '../data/virtualResources';
import { compileSystemGraph } from '../systems/systemGraph';
import { storeToLinear } from '../calculation/integration/store-bridge';
import type { ProcessNodeData } from '../types';

const st = useStore.getState;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const data = (id: string) => findNodeDeep(st().nodes, id)!.data as ProcessNodeData;
const chance = (id: string) => resolveCritterEggChances('DivergentBeetle', data(id).critter!)[1].weight;
const processId = (entityId: string) => [...processById.values()].find((p) => p.entityId === entityId && (p.kind === 'critter' || p.kind === 'plant'))!.id;
const materialFor = (id: string, materialId: string, direction: 'in' | 'out') => {
  const flat = compileSystemGraph(st().sourceGraph);
  const edge = flat.edges.find((edge) => {
    const target = direction === 'out' ? edge.target : edge.source;
    const material = flat.nodes.find((node) => node.id === target);
    return (direction === 'out' ? edge.source : edge.target) === id && material?.data.kind === 'material' && material.data.materialId === materialId;
  });
  assert.ok(edge, `${materialId} ${direction} port missing`);
  return direction === 'out' ? edge.target : edge.source;
};

st().resetCanvas(); st().setAutoSolve(false);
const sweetle = st().addProcessNode(processId('DivergentBeetle'), { x: 0, y: 0 });
near(chance(sweetle), 0); // New nodes preserve the original default: ignore morphs.
assert.notEqual(data(sweetle).critter!.considerMorphs, true);
st().setCritterConfig(sweetle, { ...data(sweetle).critter!, considerMorphs: true });
near(chance(sweetle), 0.02);
const plant = st().addProcessNode(processId('WormPlant'), { x: 700, y: 0 });
st().setPlantConfig(plant, { wild: false, pollination: 'sweetle' });
st().setCritterConfig(sweetle, { ...data(sweetle).critter!, provideTending: true });
const provider = materialFor(sweetle, SWEETLE_TENDING_ID, 'out');
const consumer = materialFor(plant, SWEETLE_TENDING_ID, 'in');
near(chance(sweetle), 0.02); // An unconnected crop must not change defaults.
st().mergeMaterialNodes(provider, consumer);
near(chance(sweetle), 0.1957);
assert.equal(data(sweetle).critter!.sweetleTendingGrubfruit, true);

// A user override survives changes to the downstream crop, while reset follows current defaults.
st().setCritterConfig(sweetle, { ...data(sweetle).critter!, eggChanceOverrides: { DivergentWormEgg: 0.8 } });
near(chance(sweetle), 0.8);
st().setCritterConfig(sweetle, { ...data(sweetle).critter!, considerMorphs: false });
near(chance(sweetle), 0);
assert.deepEqual(data(sweetle).critter!.eggChanceOverrides, { DivergentWormEgg: 0.8 });
assert.ok(!critterPorts('DivergentBeetle', data(sweetle).critter!).outputs.some((port) => port.materialId === 'DivergentWormEgg'));
st().importCanvas(st().exportCanvas());
near(chance(sweetle), 0); // Reloading saved custom values must not turn morphs back on.
st().setCritterConfig(sweetle, { ...data(sweetle).critter!, considerMorphs: true });
near(chance(sweetle), 0.8);
st().setPlantConfig(plant, { wild: false, pollination: null });
near(chance(sweetle), 0.8);
assert.equal(data(sweetle).critter!.sweetleTendingGrubfruit, false);
st().setCritterConfig(sweetle, { ...data(sweetle).critter!, eggChanceOverrides: {} });
near(chance(sweetle), 0.02);

// Restore the resource path, including when the provider is inside a folded system.
st().setPlantConfig(plant, { wild: false, pollination: 'sweetle' });
const nextProvider = materialFor(sweetle, SWEETLE_TENDING_ID, 'out');
const nextConsumer = materialFor(plant, SWEETLE_TENDING_ID, 'in');
if (nextProvider !== nextConsumer) st().mergeMaterialNodes(nextProvider, nextConsumer);
near(chance(sweetle), 0.1957);
const sulfur = materialFor(sweetle, 'Sulfur', 'in');
useStore.setState({ nodes: st().nodes.map((node) => ({ ...node, selected: [sweetle, sulfur].includes(node.id) })) });
assert.ok(st().foldSelection('Sweetle probability test'));
near(chance(sweetle), 0.1957);
st().setCritterConfig(sweetle, { ...data(sweetle).critter!, eggChanceOverrides: { DivergentWormEgg: 1 } });
assert.ok(materialFor(sweetle, 'DivergentBeetleEgg', 'in'));
const flat = compileSystemGraph(st().sourceGraph);
const linear = storeToLinear(flat.nodes, flat.edges, { autoSlackOpenEnds: true });
assert.equal(linear.topologyIssues.length, 0);
const expected = critterPorts('DivergentBeetle', data(sweetle).critter!);
assert.ok(expected.meta.netEggsPerCycle < 0);
const saved = st().exportCanvas();
st().importCanvas(saved);
near(chance(sweetle), 1);
assert.ok(materialFor(sweetle, 'DivergentBeetleEgg', 'in'));
assert.equal(data(sweetle).critter!.sweetleTendingGrubfruit, true);
st().setCritterConfig(sweetle, { ...data(sweetle).critter!, eggChanceOverrides: {} });
near(chance(sweetle), 0.1957);
assert.ok(materialFor(sweetle, 'DivergentBeetleEgg', 'out'));

// Manual probability changes participate in undo and redo.
await new Promise<void>((resolve) => queueMicrotask(resolve));
st().setCritterConfig(sweetle, { ...data(sweetle).critter!, eggChanceOverrides: { DivergentWormEgg: 0.4 } });
await new Promise<void>((resolve) => queueMicrotask(resolve));
st().undo(); near(chance(sweetle), 0.1957);
st().redo(); near(chance(sweetle), 0.4);

// Cross-system transport respects deposit/withdraw direction, channel and species.
st().resetCanvas();
const transported = st().addProcessNode(processId('DivergentBeetle'), { x: 0, y: 0 });
st().setCritterConfig(transported, { ...data(transported).critter!, considerMorphs: true, provideTending: true });
const crop = st().addProcessNode(processId('SuperWormPlant'), { x: 800, y: 0 });
st().setPlantConfig(crop, { wild: false, pollination: 'sweetle' });
const deposit = materialFor(transported, SWEETLE_TENDING_ID, 'out');
const withdraw = materialFor(crop, SWEETLE_TENDING_ID, 'in');
st().setMaterialTransport(deposit, { channel: '#58a65c', role: 'deposit' });
st().setMaterialTransport(withdraw, { channel: '#58a65c', role: 'withdraw' });
near(chance(transported), 0.1957);
st().setMaterialTransport(withdraw, { channel: '#58a65c', role: 'deposit' });
near(chance(transported), 0.02);
st().setMaterialTransport(withdraw, { channel: '#4c8bf5', role: 'withdraw' });
near(chance(transported), 0.02);
st().setMaterialTransport(withdraw, { channel: '#58a65c', role: 'withdraw' });
near(chance(transported), 0.1957);
st().setProcessPortIgnored(transported, { materialId: SWEETLE_TENDING_ID, direction: 'output' }, true);
near(chance(transported), 0.02);

// Old configurations keep ignored variants; impossible imported percentages cannot overwrite a canvas.
st().setCritterConfig(transported, { ...DEFAULT_CRITTER_CONFIG, provideTending: true });
near(chance(transported), 0);
const invalid = JSON.parse(st().exportCanvas());
const animal = invalid.nodes.find((node: { id: string }) => node.id === transported);
animal.data.critter.eggChanceOverrides = { DivergentWormEgg: 1.1 };
assert.throws(() => st().importCanvas(JSON.stringify(invalid)), /概率/);
near(chance(transported), 0);
st().setAutoSolve(true);
console.log('Critter egg probability store: topology, transport, folded ports, overrides, reset, history and persistence passed.');
