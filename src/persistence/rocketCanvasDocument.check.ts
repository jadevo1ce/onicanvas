import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData, FoldNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import { defaultRocketConfig } from '../data/rocketModel';
import { rocketTravelMaterialId } from '../data/rocketIdentity';
import { instantiateUserSystem, snapshotUserSystem } from '../data/userSystemTemplates';
import { compileSystemGraph, systemSourceFromView } from '../systems/systemGraph';
import {
  CANVAS_FILE_ENGINE_TRAVEL_VERSION, CANVAS_FILE_PREVIOUS_VERSION, CANVAS_FILE_SHARED_VERSION, CANVAS_FILE_VERSION,
  CanvasDocumentError, decodeCanvasDocument,
} from './canvasDocument';
import { rocketGraphProblem } from './rocketSchema.mjs';
import { bindMissingCalculationEvidenceRefs, edgeCalculationEvidenceRef, resolveGraphPortEvidence } from '../calculation/integration/graphEvidence';

let failures = 0;
const check = (label: string, condition: boolean) => {
  console.log(`${condition ? '✅' : '❌'} ${label}`);
  if (!condition) failures++;
};
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const config = {
  ...defaultRocketConfig('CO2Engine', 'ship-original'),
  modules: [{ instanceId: 'nose-original', moduleId: 'NoseconeBasic', loadAmount: 0 }],
};
const rocket = { id: 'ship-node', type: 'process', position: { x: 200, y: 0 }, data: {
  kind: 'process', processId: 'rocket:CO2Engine', rocket: config,
  count: 1, pinned: true, recipeIds: ['rocket:CO2Engine'],
} };
const fuel = { id: 'fuel-node', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'CarbonDioxide' } };
const travel = { id: 'travel-node', type: 'material', position: { x: 400, y: 0 }, data: { kind: 'material', materialId: rocketTravelMaterialId(config.engineId) } };
const input = { id: 'fuel-edge', source: fuel.id, target: rocket.id };
const output = { id: 'travel-edge', source: rocket.id, target: travel.id, data: {
  calculationEvidence: { schemaVersion: 1, nodeId: rocket.id, providerId: 'rocket', providerVersion: 1, portKey: 'rocket/output/travel', groupPath: ['rocket-system'] },
} };
const canvas = { format: 'oni-canvas', version: CANVAS_FILE_VERSION, nodes: [fuel, rocket, travel], edges: [input, output], moduleLabels: {} };
const decode = (value: unknown) => decodeCanvasDocument(JSON.stringify(value));
const rejects = (value: unknown) => {
  try { decode(value); return false; }
  catch (error) { return error instanceof CanvasDocumentError && error.code === 'invalid-graph'; }
};

const restored = decode(canvas);
const restoredNodes = restored.nodes as Node<AppNodeData>[];
const rebound = bindMissingCalculationEvidenceRefs(restoredNodes, restored.edges as Edge[]);
const reboundOutput = rebound.edges.find((edge) => edge.id === output.id)!;
check('legacy generic rocket evidence rebinds to the exact engine model with its port identity intact',
  edgeCalculationEvidenceRef(reboundOutput)?.providerId === 'rocket-co2'
    && edgeCalculationEvidenceRef(reboundOutput)?.portKey === 'rocket/output/travel'
    && resolveGraphPortEvidence(rebound.nodes, reboundOutput).ok);
const wrongModelEdge = { ...output, data: { calculationEvidence: { ...output.data.calculationEvidence, providerId: 'rocket-petroleum' } } };
check('a different current engine model cannot take over the old evidence reference',
  edgeCalculationEvidenceRef(bindMissingCalculationEvidenceRefs(restoredNodes, [wrongModelEdge]).edges[0]!)?.providerId === 'rocket-petroleum');
const unavailableModelNodes = restoredNodes.map((node) => node.id === rocket.id
  ? { ...node, data: { ...node.data, rocket: { ...config, engineId: 'UnknownEngineDuringReload' } } } as Node<AppNodeData>
  : node);
check('an unavailable model leaves authored graph and evidence intact instead of aborting cache restoration',
  JSON.stringify(bindMissingCalculationEvidenceRefs(unavailableModelNodes, restored.edges as Edge[]).edges) === JSON.stringify(restored.edges));
check('current rocket configs and shared travel resource survive JSON decode',
  (restored.nodes[1] as Node<ProcessNodeData>).data.rocket?.instanceId === config.instanceId
    && (restored.nodes[2] as Node<MaterialNodeData>).data.materialId === travel.data.materialId);
const draft = clone(canvas);
draft.nodes[1] = { ...rocket, data: { ...rocket.data, rocket: { ...config, engineFuelAmount: -1, modules: [
  { instanceId: 'unknown-module', moduleId: 'UnknownFutureModule', loadAmount: 100000 },
] } } };
check('finite infeasible or unknown-module drafts remain reviewable rather than silently normalized',
  (decode(draft).nodes[1] as Node<ProcessNodeData>).data.rocket?.engineFuelAmount === -1);
check('a rocket with its distance card removed is a valid reconnectable draft',
  decode({ ...canvas, nodes: [fuel, rocket], edges: [input] }).nodes.length === 2);
for (const [label, mutate] of [
  ['missing config', (copy: any) => { delete copy.nodes[1].data.rocket; }],
  ['wrong load type', (copy: any) => { copy.nodes[1].data.rocket.engineFuelAmount = '100'; }],
  ['nonfinite load', (copy: any) => { copy.nodes[1].data.rocket.engineFuelAmount = Infinity; }],
  ['unknown config field', (copy: any) => { copy.nodes[1].data.rocket.fakeRate = 10; }],
  ['duplicate module identity', (copy: any) => { copy.nodes[1].data.rocket.modules.push(clone(config.modules[0])); }],
  ['engine identity mismatch', (copy: any) => { copy.nodes[1].data.rocket.engineId = 'SugarEngine'; }],
  ['orphan distance', (copy: any) => { copy.nodes[2].data.materialId = 'RocketTravel:other'; }],
  ['distance temperature', (copy: any) => { copy.nodes[2].data.temperature = { mode: 'fixed', valueC: 20 }; }],
  ['distance physical identity', (copy: any) => { copy.nodes[2].data.itemMaterial = { primaryElementId: 'Water' }; }],
] as const) {
  const copy = clone(canvas);
  mutate(copy);
  check(`rejects ${label} before replacing graph state`, rejects(copy));
}
// Ordinary travel resources may stand alone, repeat, or carry fixed supply/demand and transport.
const sharedResource = clone(canvas) as any;
sharedResource.nodes[1].data.count = 0.5; sharedResource.nodes[1].data.pinned = false;
sharedResource.nodes[2].data.externalPort = { mode: 'pin', value: 3 / 600 };
sharedResource.nodes[2].data.transport = { channel: 'blue', role: 'deposit' };
sharedResource.nodes.push({ ...clone(travel), id: 'another-travel' });
check('shared travel resources preserve ordinary boundaries, transport and fractional craft utilization', !rejects(sharedResource));
const oversized = clone(canvas) as any;
oversized.nodes[1].data.count = 1.01;
check('current files reject a rocket utilization above one', rejects(oversized));
const migratedCap = decode({ ...oversized, version: CANVAS_FILE_ENGINE_TRAVEL_VERSION });
check('v12 files clamp an older oversized rocket scale to one',
  (migratedCap.nodes[1] as Node<ProcessNodeData>).data.count === 1);
check('standalone engine travel resource survives without a producing craft', !rejects({ ...canvas, nodes: [travel], edges: [] }));
const legacy = clone(canvas) as any;
legacy.version = 11; legacy.nodes[2].data.materialId = 'RocketTravel:ship-original';
const upgraded = decode(legacy);
check('v11 instance travel upgrades to the engine resource while preserving IDs, links, positions and one-craft pin',
  (upgraded.nodes[2] as Node<MaterialNodeData>).data.materialId === travel.data.materialId
    && (upgraded.nodes[2] as Node<MaterialNodeData>).id === travel.id
    && JSON.stringify(upgraded.edges) === JSON.stringify(restored.edges)
    && (upgraded.nodes[1] as Node<ProcessNodeData>).data.pinned === true);
check('migration is idempotent', JSON.stringify(decode({ ...upgraded, nodes: systemSourceFromView(upgraded.nodes as Node<AppNodeData>[], upgraded.edges as Edge[]).nodes })) === JSON.stringify(upgraded));
legacy.nodes[2].data.materialId = 'RocketTravel:orphan';
check('v11 migration rejects orphaned instance identities', rejects(legacy));
check('old v10 cannot claim new rocket semantics', rejects({ ...canvas, version: CANVAS_FILE_PREVIOUS_VERSION }));
const plainTransport = { ...canvas, nodes: [fuel, { ...travel, data: { kind: 'material', materialId: 'Water', transport: { channel: 'blue' } } },
  { ...rocket, data: { kind: 'process', processId: 'b:some-process' } }], edges: [output] };
const directed = decode({ ...plainTransport, version: CANVAS_FILE_PREVIOUS_VERSION });
const shared = decode({ ...plainTransport, version: CANVAS_FILE_SHARED_VERSION });
check('v10 upgrade preserves unresolved directed transport; only actual v9 infers a role',
  (directed.nodes[1] as Node<MaterialNodeData>).data.transport?.role === undefined && !directed.migration
    && (shared.nodes[1] as Node<MaterialNodeData>).data.transport?.role === 'deposit');

const systemCanvas = {
  ...canvas,
  nodes: [fuel, travel, { id: 'rocket-system', type: 'system', position: { x: 200, y: 0 }, data: {
    kind: 'system', name: 'Rocket system', implementation: {
      nodes: [rocket], edges: [input, output], ports: [
        { id: 'fuel-port', materialNodeId: fuel.id, direction: 'input', position: fuel.position },
        { id: 'travel-port', materialNodeId: travel.id, direction: 'output', position: travel.position },
      ],
    },
  } }], edges: [],
};
const legacySystem = clone(systemCanvas) as any;
legacySystem.version = 11; legacySystem.nodes[1].data.materialId = 'RocketTravel:ship-original';
const migratedSystem = decode(legacySystem);
check('v11 migration resolves an owner inside nested systems for a root shared boundary',
  (migratedSystem.nodes.find((node: any) => node.id === travel.id) as Node<MaterialNodeData>).data.materialId === travel.data.materialId);
const oversizedSystem = clone(systemCanvas) as any;
oversizedSystem.version = CANVAS_FILE_ENGINE_TRAVEL_VERSION;
oversizedSystem.nodes.find((node: any) => node.id === 'rocket-system').data.implementation.nodes[0].data.count = 2;
const cappedSystem = decode(oversizedSystem);
check('v12 migration clamps an oversized rocket inside a nested system',
  (compileSystemGraph(systemSourceFromView(cappedSystem.nodes as Node<AppNodeData>[], cappedSystem.edges as Edge[])).nodes
    .find((node) => node.data.kind === 'process')?.data as ProcessNodeData).count === 1);
const systemView = decode(systemCanvas);
const view = { nodes: systemView.nodes as Node<AppNodeData>[], edges: systemView.edges as Edge[] };
const template = snapshotUserSystem(view, 'rocket-system', { id: 'rocket-template', name: 'Rocket system', createdAt: 1 });
let fresh = 0;
const freshId = (prefix: string) => `${prefix}-fresh-${++fresh}`;
const one = template && instantiateUserSystem(template, { x: 600, y: 200 }, freshId, { freshTemperatureVariableId: () => freshId('temp') });
const two = template && instantiateUserSystem(template, { x: 900, y: 200 }, freshId, { freshTemperatureVariableId: () => freshId('temp') });
check('folded rocket source can be snapshotted and instantiated twice', !!one && !!two);
if (one && two) {
  const firstSource = systemSourceFromView(one.nodes, one.edges);
  const first = compileSystemGraph(firstSource);
  const second = compileSystemGraph(systemSourceFromView(two.nodes, two.edges));
  const firstRocket = first.nodes.find((node) => node.data.kind === 'process')!.data as ProcessNodeData;
  const secondRocket = second.nodes.find((node) => node.data.kind === 'process')!.data as ProcessNodeData;
  const firstDistance = first.nodes.find((node) => node.data.kind === 'material' && node.data.materialId.startsWith('RocketTravelByEngine:'))!.data as MaterialNodeData;
  const reference = first.edges.find((edge) => edge.data?.calculationEvidence)?.data?.calculationEvidence as { nodeId: string; groupPath: string[]; portKey: string };
  check('copies remap craft and module instances but retain the same travel resource type',
    firstRocket.rocket!.instanceId !== config.instanceId
      && firstRocket.rocket!.instanceId !== secondRocket.rocket!.instanceId
      && firstRocket.rocket!.modules[0].instanceId !== config.modules[0].instanceId
      && firstRocket.rocket!.modules[0].instanceId !== secondRocket.rocket!.modules[0].instanceId
      && firstDistance.materialId === rocketTravelMaterialId(firstRocket.rocket!.engineId));
  check('copied evidence points at the new rocket/group while retaining semantic port keys',
    reference.nodeId === first.nodes.find((node) => node.data.kind === 'process')!.id
      && reference.groupPath[0] === one.groupId && reference.portKey === 'rocket/output/travel');
  check('copied folded rocket re-exports and decodes with all owned nodes intact',
    decode({ ...canvas, nodes: firstSource.nodes, edges: firstSource.edges }).nodes.length === one.nodes.length
      && rocketGraphProblem(one.nodes, one.edges) === undefined
      && (one.nodes.find((node) => node.id === one.groupId)!.data as FoldNodeData).subgraph.nodes.some((node) => node.data.kind === 'process'));
}

if (failures > 0) process.exit(1);
console.log('\nRocket persistence, historical versions and template isolation checks passed.');
