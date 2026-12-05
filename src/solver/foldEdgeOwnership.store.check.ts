import { CANVAS_PERSIST_KEY } from '../persistence/canvasStorageKey';
// Material conversion edges connect boundary references, not process cards.
// Regression for the historical 1 -> 2 -> 4 -> 8 fold/unfold duplication.
const storage = new Map<string, string>();
const shim = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); },
};
(globalThis as { localStorage?: unknown }).localStorage = shim;
(globalThis as { window?: unknown }).window = { localStorage: shim };
const { useStore } = await import('../store');
const { processById } = await import('../data/processes');
const { compileSystemGraph } = await import('../systems/systemGraph');
const check = (value: unknown, message: string) => { if (!value) throw new Error(message); };
const state = () => useStore.getState();
state().setAutoSolve(false);
const hatch = [...processById.values()].find((process) => process.kind === 'critter' && process.entityId === 'Hatch')!;
const process = state().addProcessNode(hatch.id, { x: 0, y: 0 });
state().setCritterConfig(process, { tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult' });
state().setProcessCount(process, 6);
const materialId = (id: string) => {
  const node = state().nodes.find((node) => node.id === id);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};
const egg = state().edges.find((edge) => edge.source === process && materialId(edge.target) === 'HatchEgg')!.target;
state().addEggConversion(egg, 'cull:HatchEgg');
state().calculateNow();
const dirt = state().nodes.find((node) => node.data.kind === 'material' && node.data.materialId === 'Dirt')!.id;
const conversions = state().edges.filter((edge) => edge.source === egg && edge.data?.driver).map((edge) => edge.id).sort();
check(conversions.length === 2, 'Fixture has both egg conversion products');
const facts = () => compileSystemGraph(state().sourceGraph).edges.map((edge) => [edge.id, edge.source, edge.target]).sort();
const initial = JSON.stringify(facts());
const balance = () => JSON.stringify(state().balance.map((entry) => [entry.nodeId, entry.net]).sort());
const initialBalance = balance();
await Promise.resolve(); // Separate UI operations so history does not batch the entire check into one turn.
const validate = () => {
  check(JSON.stringify(facts()) === initial, 'Every connection retains its original identity and endpoints');
  check(JSON.stringify(compileSystemGraph(state().sourceGraph).edges.filter((edge) => conversions.includes(edge.id)).map((edge) => edge.id).sort())
    === JSON.stringify(conversions), 'Both conversion products are counted once');
};
for (let iteration = 0; iteration < 12; iteration++) {
  useStore.setState({ nodes: state().nodes.map((node) => ({ ...node, selected: node.id === process || node.id === dirt })) });
  const group = state().foldSelection('Boundary edge regression')!;
  await Promise.resolve();
  check(group, 'Fold succeeds with boundary materials left outside the selection');
  validate();
  check(conversions.every((id) => state().sourceGraph.edges.some((edge) => edge.id === id)), 'Boundary conversions remain in the parent');
  state().calculateNow();
  validate();
  check(balance() === initialBalance, 'Folding preserves the calculated material balance');
  const exported = state().exportCanvas();
  state().importCanvas(exported);
  await Promise.resolve();
  validate();
  state().unfoldGroup(group);
  await Promise.resolve();
  validate();
}
state().undo();
validate();
state().redo();
validate();

// Cache entry created by the old application: four root copies and four inside.
useStore.setState({ nodes: state().nodes.map((node) => ({ ...node, selected: node.id === process || node.id === dirt })) });
const groupId = state().foldSelection('Old cache')!;
const oldCache = JSON.parse(storage.get(CANVAS_PERSIST_KEY)!);
const copied = oldCache.state.edges.find((edge: { id: string }) => edge.id === conversions[0]);
const group = oldCache.state.nodes.find((node: { id: string }) => node.id === groupId);
oldCache.state.edges.push(...Array.from({ length: 3 }, () => structuredClone(copied)));
group.data.implementation.edges.push(...Array.from({ length: 4 }, () => structuredClone(copied)));
storage.set(CANVAS_PERSIST_KEY, JSON.stringify(oldCache));
await useStore.persist.rehydrate();
validate();
state().calculateNow();
validate();
const healed = JSON.parse(state().exportCanvas());
check(healed.edges.filter((edge: { id: string }) => edge.id === conversions[0]).length === 1, 'Cache recovery keeps the single parent owner');
console.log('Store fold/unfold, grouped egg outputs, solve, import/export, history and old-cache hydration: PASS');
