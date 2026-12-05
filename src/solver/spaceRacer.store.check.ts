import { strict as assert } from 'node:assert';
import { materialPlacementIntents } from '../calculation/capabilities/materialCapabilities';
import { SPACE_RACER_NORMAL_USE_ID, SPACE_RACER_TURBO, U60_RECREATION } from '../data/u60Recreation';
import { BIONIC_OIL_KG_CYCLE, DEFAULT_BIONIC_CONFIG, PEE_KG_PER_CYCLE } from '../data/processes';
import { CANVAS_FILE_FORMAT, CANVAS_FILE_VERSION } from '../persistence/canvasDocument';
import { useStore } from '../store';
import { compileSystemGraph } from '../systems/systemGraph';

const state = useStore.getState;
const racer = U60_RECREATION.spaceRacer.processId;
const normal = SPACE_RACER_NORMAL_USE_ID;
const turbo = SPACE_RACER_TURBO.materialId;
const node = (id: string) => compileSystemGraph(state().sourceGraph).nodes.find((candidate) => candidate.id === id);
const data = (id: string) => {
  const entry = node(id);
  assert.equal(entry?.data.kind, 'process');
  if (entry?.data.kind !== 'process') throw new Error(id);
  return entry.data;
};
const port = (id: string, materialId: string, direction: 'input' | 'output') =>
  compileSystemGraph(state().sourceGraph).edges.find((edge) => {
    const other = node(direction === 'input' ? edge.source : edge.target);
    return (direction === 'input' ? edge.target : edge.source) === id
      && other?.data.kind === 'material' && other.data.materialId === materialId;
  });
const amount = (id: string, materialId: string) => Number(port(id, materialId, 'output')?.data?.rate) * 0.6;
const near = (amount: number, expected: number) => assert.ok(Math.abs(amount - expected) < 1e-8, `${amount} ≠ ${expected}`);

state().setAutoSolve(false);
state().resetCanvas();
const rider = state().addProcessNode('d:standard', { x: 0, y: 0 });
const services = {
  u60Recreation: { spaceRacer: true, spaceRacerTurbo: true },
  facilityUses: { spaceRacer: { mode: 'manual', usesPerCycle: 1 }, spaceRacerTurbo: { mode: 'manual', usesPerCycle: 2 } },
} as const;
state().setProcessCount(rider, 3);
state().setDuplicantConfig(rider, { wasteMode: 'pee', services });
near(amount(rider, normal), 1);
near(amount(rider, turbo), 2);
near(amount(rider, 'DirtyWater'), PEE_KG_PER_CYCLE + 1.8);
const normalAnchor = port(rider, normal, 'output')!.target;
const turboAnchor = port(rider, turbo, 'output')!.target;
const normalRacer = state().addMaterialPlacementIntent(normalAnchor, materialPlacementIntents(normal, 'input')[0]!)!;
const turboRacer = state().addMaterialPlacementIntent(turboAnchor, materialPlacementIntents(turbo, 'input')[0]!)!;
assert.ok(normalRacer && turboRacer);
assert.equal(data(normalRacer).duplicantFacility?.spaceRacerTurbo, undefined);
assert.equal(data(turboRacer).duplicantFacility?.spaceRacerTurbo, true);
assert.equal(port(turboRacer, 'DirtyWater', 'output'), undefined);
state().calculateNow();
near(state().solveTrace.processes[normalRacer]?.actualScale ?? NaN, 3);
near(state().solveTrace.processes[turboRacer]?.actualScale ?? NaN, 6);
const beforeSwitch = state().exportCanvas();
state().setDuplicantFacilityConfig(turboRacer, {});
assert.match(state().notice ?? '', /请先断开/);
assert.equal(state().exportCanvas(), beforeSwitch);
state().setDuplicantConfig(rider, { wasteMode: 'pee', services: { ...services, u60Recreation: { spaceRacer: true } } });
assert.equal(state().exportCanvas(), beforeSwitch);
state().onConnect({ source: normalAnchor, target: turboRacer, sourceHandle: null, targetHandle: null });
assert.match(state().notice ?? '', /模式必须/);
assert.equal(state().exportCanvas(), beforeSwitch);

const standalone = state().addProcessNode(racer, { x: 0, y: 200 });
state().setDuplicantFacilityConfig(standalone, {});
const originalPort = port(standalone, normal, 'input');
assert.ok(originalPort);
state().setDuplicantFacilityConfig(standalone, { spaceRacerTurbo: true });
assert.equal(port(standalone, turbo, 'input')?.id, originalPort.id);
assert.equal(port(standalone, normal, 'input'), undefined);
state().setDuplicantFacilityConfig(standalone, {});
assert.equal(port(standalone, normal, 'input')?.id, originalPort.id);

const bionic = state().addProcessNode('d:bionic', { x: 0, y: 400 });
state().setBionicConfig(bionic, { ...DEFAULT_BIONIC_CONFIG, lubricated: false, services });
near(amount(bionic, 'LiquidGunk'), 1.8);
assert.equal(port(bionic, 'DirtyWater', 'output'), undefined);
state().setBionicConfig(bionic, { ...DEFAULT_BIONIC_CONFIG, services });
near(amount(bionic, 'LiquidGunk'), BIONIC_OIL_KG_CYCLE + 1.8);

const oldRider = { id: 'rider', type: 'process', position: { x: 0, y: 0 }, data: {
  kind: 'process', processId: 'd:standard', duplicant: { services: {
    u60Recreation: { spaceRacer: true }, facilityUses: { spaceRacer: { mode: 'manual', usesPerCycle: 3 } },
  } },
} };
const oldEvent = { id: 'event', type: 'material', position: { x: 100, y: 0 }, data: { kind: 'material', materialId: normal } };
const oldRacer = (id: string, spaceRacerTurbo: boolean, count: number) => ({
  id, type: 'process', position: { x: 200, y: 0 },
  data: { kind: 'process', processId: racer, pinned: true, count, recipeIds: [racer],
    duplicantFacility: { serviceScaleVersion: 2, spaceRacerTurbo } },
});
const edge = (id: string, source: string, target: string) => ({ id, source, target, type: 'rate' });
const doc = (nodes: object[], edges: object[]) => JSON.stringify({
  format: CANVAS_FILE_FORMAT, version: CANVAS_FILE_VERSION, nodes, edges, moduleLabels: {},
});
for (const isTurbo of [false, true]) {
  const eventId = isTurbo ? turbo : normal;
  state().importCanvas(doc([oldRider, oldEvent, oldRacer('racer', isTurbo, 3)], [
    edge('source', 'rider', 'event'), edge('sink', 'event', 'racer'),
  ]));
  assert.equal(port('rider', eventId, 'output')?.id, 'source');
  assert.equal(port('racer', eventId, 'input')?.id, 'sink');
  near(amount('rider', eventId), 3);
  assert.equal(data('racer').count, 3);
  assert.equal(data('racer').duplicantFacility?.spaceRacerTurbo === true, isTurbo);
  if (isTurbo) near(amount('rider', 'DirtyWater'), 2.7);
  else assert.equal(port('rider', 'DirtyWater', 'output'), undefined);
  state().importCanvas(state().exportCanvas());
  assert.equal(port('racer', eventId, 'input')?.id, 'sink');
}
const nestedRacer = { id: 'system', type: 'system', position: { x: 300, y: 0 }, data: {
  kind: 'system', name: 'Nested racer',
  implementation: {
    nodes: [oldRacer('turbo', true, 2)],
    edges: [edge('turbo-link', 'event', 'turbo')],
    ports: [{ id: 'event-port', materialNodeId: 'event', position: { x: 100, y: 0 }, direction: 'input' }],
  },
} };
state().importCanvas(doc([oldRider, oldEvent, oldRacer('normal', false, 1), nestedRacer], [
  edge('source', 'rider', 'event'), edge('normal-link', 'event', 'normal'),
]));
assert.equal(port('normal', normal, 'input')?.id, 'normal-link');
assert.equal(port('turbo', turbo, 'input')?.id, 'turbo-link');
near(amount('rider', normal), 1);
near(amount('rider', turbo), 2);
near(amount('rider', 'DirtyWater'), 1.8);
state().importCanvas(state().exportCanvas());
assert.equal(port('turbo', turbo, 'input')?.id, 'turbo-link');
near(amount('rider', turbo), 2);
console.log('Space Racer modes, per-rider outputs, linked edits, fixed quantities, and nested legacy migration passed.');
