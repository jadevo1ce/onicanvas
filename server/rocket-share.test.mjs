import assert from 'node:assert/strict';
import test from 'node:test';
import { SHARE_CANVAS_VERSION, ShareStoreError, validateSharePayload } from './share-store.mjs';

const config = {
  instanceId: 'ship-a', engineId: 'CO2Engine', modules: [{ instanceId: 'nose-a', moduleId: 'NoseconeBasic', loadAmount: 0 }],
  loadMode: 'full', fuelMaterialId: 'CarbonDioxide', engineFuelAmount: 100,
  oxidizerId: 'OxyRock', pilotMode: 'piloted', pilotSkill: 0, missionControl: false,
  exhaustRecovery: true, exhaustEventMode: 'both', exhaustTravelDistance: 20,
  exhaustMissionInterval: 1.5, exhaustRecoveryRate: 0.8,
};
const rocket = { id: 'rocket-node', position: { x: 0, y: 0 }, data: {
  kind: 'process', processId: 'rocket:CO2Engine', count: 1, pinned: true, recipeIds: ['rocket:CO2Engine'], rocket: config,
} };
const travel = { id: 'travel-node', position: { x: 200, y: 0 }, data: { kind: 'material', materialId: 'RocketTravelByEngine:CO2Engine' } };
const canvas = {
  format: 'oni-canvas', version: SHARE_CANVAS_VERSION, nodes: [rocket, travel],
  edges: [{ id: 'travel-edge', source: rocket.id, target: travel.id }], moduleLabels: {},
};
const invalid = (value) => assert.throws(() => validateSharePayload({ canvas: value }),
  (error) => error instanceof ShareStoreError && error.code === 'invalid_canvas');

test('rocket shares archive configuration and the owning distance identity without normalization', () => {
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas }).archive), canvas);
  const older = structuredClone(canvas);
  for (const key of ['exhaustRecovery', 'exhaustEventMode', 'exhaustTravelDistance', 'exhaustMissionInterval', 'exhaustRecoveryRate']) {
    delete older.nodes[0].data.rocket[key];
  }
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas: older }).archive), older);
  const draft = structuredClone(canvas);
  draft.nodes[0].data.rocket.engineFuelAmount = -1;
  draft.nodes[0].data.rocket.modules[0].moduleId = 'UnknownDraftModule';
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas: draft }).archive), draft);
});

test('rocket shares reject corrupt config, duplicate ownership and fabricated physical distance settings', () => {
  for (const mutate of [
    (copy) => { delete copy.nodes[0].data.rocket; },
    (copy) => { copy.nodes[0].data.rocket.engineFuelAmount = NaN; },
    (copy) => { copy.nodes[0].data.rocket.modules[0].loadAmount = '100'; },
    (copy) => { copy.nodes[0].data.rocket.modules.push(structuredClone(config.modules[0])); },
    (copy) => { copy.nodes[0].data.rocket.pilotMode = 'unrecognized'; },
    (copy) => { copy.nodes[0].data.rocket.exhaustRecovery = 'yes'; },
    (copy) => { copy.nodes[0].data.rocket.exhaustEventMode = 'cruise'; },
    (copy) => { copy.nodes[0].data.rocket.exhaustMissionInterval = NaN; },
    (copy) => { copy.nodes[0].data.rocket.engineId = 'SugarEngine'; },
    (copy) => { copy.nodes.push({ ...structuredClone(copy.nodes[0]), id: 'duplicate-rocket' }); },
    (copy) => { copy.nodes[1].data.materialId = 'RocketTravel:orphan'; },
    (copy) => { copy.nodes[1].data.materialId = 'RocketTravel:'; },
    (copy) => { copy.nodes[1].data.temperature = { mode: 'fixed', valueC: 20 }; },
    (copy) => { copy.nodes[1].data.itemMaterial = { primaryElementId: 'Water' }; },
  ]) {
    const copy = structuredClone(canvas);
    mutate(copy);
    invalid(copy);
  }
});

test('rocket share ownership remains valid through nested system ports', () => {
  const nested = {
    ...canvas,
    nodes: [travel, { id: 'system', position: { x: 0, y: 0 }, data: { kind: 'system', name: 'Rocket', implementation: {
      nodes: [rocket], edges: canvas.edges,
      ports: [{ id: 'output', materialNodeId: travel.id, direction: 'output', position: travel.position }],
    } } }], edges: [],
  };
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas: nested }).archive), nested);
  const orphan = structuredClone(nested);
  orphan.nodes[1].data.implementation.nodes = [];
  orphan.nodes[1].data.implementation.edges = [];
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas: orphan }).archive), orphan);
});


test('ordinary travel resources archive repeated identities, fixed demand, transport and fractional craft utilization', () => {
  const shared = structuredClone(canvas);
  shared.nodes[0].data.count = 0.5;
  shared.nodes[0].data.pinned = false;
  shared.nodes[1].data.externalPort = { mode: 'pin', value: 3 / 600 };
  shared.nodes[1].data.transport = { channel: 'blue', role: 'deposit' };
  shared.nodes.push({ ...structuredClone(shared.nodes[1]), id: 'same-engine-travel' });
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas: shared }).archive), shared);
  shared.nodes[0].data.count = 1.01;
  invalid(shared);
});
