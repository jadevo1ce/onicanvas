import { CANVAS_PERSIST_KEY } from './canvasStorageKey';
import { strict as assert } from 'node:assert';
const values = new Map<string, string>();
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
  removeItem: (key: string) => { values.delete(key); },
};
(globalThis as { window?: unknown }).window = { localStorage: storage };
(globalThis as { localStorage?: unknown }).localStorage = storage;
const { useStore, allNodesDeep, consumePersistenceHydrationError } = await import('../store');
const { snapshotUserSystem } = await import('../data/userSystemTemplates');
const { systemSourceFromView, compileSystemGraph } = await import('../systems/systemGraph');
const { materialPlacementIntents } = await import('../calculation/capabilities/materialCapabilities');
const { rocketTravelMaterialId } = await import('../data/rocketIdentity');
const { CANVAS_PERSIST_ENGINE_TRAVEL_VERSION, CANVAS_PERSIST_VERSION } = await import('./canvasDocument');
const s = () => useStore.getState();
await useStore.persist.rehydrate();
const material = rocketTravelMaterialId('CO2Engine');
const output = s().addMaterialNode(material, { x: 400, y: 0 });
const craft = s().addMaterialPlacementIntent(output, materialPlacementIntents(material, 'output')[0]!)!;
s().setProcessCount(craft, 1);
s().onNodesChange([{ id: craft, type: 'select', selected: true }, { id: output, type: 'select', selected: true }]);
const group = s().foldSelection('Rocket fleet')!; assert.ok(group);
const template = snapshotUserSystem({ nodes: s().nodes, edges: s().edges }, group,
  { id: 'rocket-template', name: 'Rocket fleet', createdAt: 1 })!;
assert.ok(template);
const saved = JSON.parse(storage.getItem(CANVAS_PERSIST_KEY)!);
saved.state.autoSolve = false;
saved.state.userSystemTemplates = [{ ...template, schemaVersion: 4, graph: systemSourceFromView(template.graph.nodes, template.graph.edges) }];
const setRocketCount = (graph: any, count: number) => {
  const rewrite = (nodes: any[]) => nodes.forEach((node) => {
    if (node.data.rocket) node.data.count = count;
    if (node.data.implementation) rewrite(node.data.implementation.nodes);
    if (node.data.subgraph) rewrite(node.data.subgraph.nodes);
  });
  rewrite(graph.nodes);
};
const oversizedSaved = structuredClone(saved);
setRocketCount(oversizedSaved.state, 2);
setRocketCount(oversizedSaved.state.userSystemTemplates[0].graph, 2);
oversizedSaved.version = CANVAS_PERSIST_ENGINE_TRAVEL_VERSION;
s().resetCanvas(); storage.setItem(CANVAS_PERSIST_KEY, JSON.stringify(oversizedSaved));
await useStore.persist.rehydrate();
assert.equal(consumePersistenceHydrationError(), null);
const migratedCanvasRocket = allNodesDeep(s().nodes).find((node) => node.data.kind === 'process' && node.data.rocket);
assert.equal(migratedCanvasRocket?.data.kind, 'process');
assert.equal(migratedCanvasRocket.data.count, 1);
const migratedTemplateRocket = allNodesDeep(s().userSystemTemplates[0]!.graph.nodes)
  .find((node) => node.data.kind === 'process' && node.data.rocket);
assert.equal(migratedTemplateRocket?.data.kind, 'process');
assert.equal(migratedTemplateRocket.data.count, 1);
assert.equal(JSON.parse(storage.getItem(CANVAS_PERSIST_KEY)!).version, CANVAS_PERSIST_VERSION);
const legacyGraph = (graph: any) => {
  const process = compileSystemGraph(graph).nodes.find((node) => node.data.kind === 'process')!;
  assert.equal(process.data.kind, 'process');
  const owner = (process.data as any).rocket.instanceId;
  const rewrite = (nodes: any[]) => nodes.forEach((node) => {
    if (node.data.materialId === material) node.data.materialId = `RocketTravel:${owner}`;
    if (node.data.implementation) rewrite(node.data.implementation.nodes);
  });
  rewrite(graph.nodes);
};
legacyGraph(saved.state); legacyGraph(saved.state.userSystemTemplates[0].graph);
saved.state.userSystemTemplates.push({ ...saved.state.userSystemTemplates[0], id: 'broken-template', graph: { nodes: null, edges: [] } });
saved.version = 12;
s().resetCanvas(); storage.setItem(CANVAS_PERSIST_KEY, JSON.stringify(saved));
await useStore.persist.rehydrate();
assert.equal(consumePersistenceHydrationError(), null);
assert.equal(s().nodes.find((node) => node.id === output)?.data.kind, 'material');
assert.equal((s().nodes.find((node) => node.id === output)!.data as any).materialId, material);
assert.equal(s().userSystemTemplates.length, 1, 'Valid templates migrate and a damaged template cannot block main canvas recovery');
assert.equal(JSON.parse(storage.getItem(CANVAS_PERSIST_KEY)!).version, CANVAS_PERSIST_VERSION);
assert(!storage.getItem(CANVAS_PERSIST_KEY)!.includes('RocketTravel:'));
const placed = s().addUserSystemTemplate(s().userSystemTemplates[0]!.id, { x: 700, y: 400 });
assert.ok(placed);
assert.equal(allNodesDeep(s().nodes).filter((node) => node.data.kind === 'process' && node.data.rocket).length, 2);
assert.doesNotThrow(() => s().importCanvas(s().exportCanvas()));
console.log('Old rocket caches and nested personal templates migrate travel identities and clamp utilization without losing configuration.');
