// Recalculate the teaching examples through the same import and solve entry points as the editor.
// Run before docs:capture-ui --settlement-only; exported files contain source facts, not solved quantities.
import { strict as assert } from 'node:assert';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useStore, solveGraph } from '../../src/store';
import { flowDisplayValue } from '../../src/data/database';

const destination = resolve('public/docs/examples');
mkdirSync(destination, { recursive: true });
const state = () => useStore.getState();
state().setAutoSolve(false);
type Result = ReturnType<typeof solveGraph>;
const near = (value: number | undefined, expected: number) => assert.ok(
  value != null && Math.abs(value - expected) < 1e-7, `${value} != ${expected}`);
const scale = (result: Result, id: string) => result.solveTrace.processes[id]?.actualScale;
const net = (result: Result, id: string) => result.balance.find(entry => entry.nodeId === id)?.net ?? 0;
const load = (name: string) => state().importCanvas(readFileSync(`scripts/docs/fixtures/${name}.canvas.json`, 'utf8'));
const cases: object[] = [];

function capture(resource: string, anchor: string, verify: (result: Result) => void, conflict = false) {
  const document = JSON.parse(state().exportCanvas());
  for (const node of document.nodes) {
    if (node.data.kind === 'process' && !node.data.pinned) delete node.data.count;
    delete node.selected;
  }
  state().importCanvas(JSON.stringify(document));
  const source = structuredClone({ nodes: state().nodes, edges: state().edges });
  const result = solveGraph(source.nodes, source.edges);
  assert.equal(result.solveTrace.status, conflict ? 'conflict' : 'determined', resource);
  if (!conflict) assert.equal(result.solveTrace.verification?.complete, true, resource);
  assert.deepEqual(source, { nodes: state().nodes, edges: state().edges }, 'Solving must not rewrite source facts');
  verify(result);
  writeFileSync(`${destination}/${resource}.canvas.json`, state().exportCanvas() + '\n');
  const processes = Object.fromEntries(result.nodes.filter(node => node.data.kind === 'process')
    .map(node => [node.id, scale(result, node.id) ?? null]));
  const materials = result.balance.map(entry => ({
    id: entry.nodeId, material: entry.materialId, net: entry.net,
    displayed: flowDisplayValue(entry.materialId, entry.net),
  }));
  cases.push({ resource, anchor, status: result.solveTrace.status, processes, materials });
  console.log(`${resource}: ${result.solveTrace.status}; ${JSON.stringify(processes)}`);
}

for (const mode of ['normal', 'demand', 'supply'] as const) {
  load('breakpoint-hatch');
  state().setMaterialSettlement('rock', mode === 'normal' ? 'normal' : 'breakpoint');
  if (mode === 'supply') state().setProcessCount('duplicant', undefined);
  capture(`breakpoint-hatch-${mode}`, 'hatch', result => {
    near(scale(result, 'hatch'), mode === 'demand' ? 2 : 5);
    near(net(result, 'rock') * .6, mode === 'demand' ? 440 : mode === 'supply' ? 20 : 0);
    near(net(result, 'egg'), 0);
  });
}

for (const enabled of [false, true]) {
  load('breakpoint-loop');
  state().setMaterialSettlement('mat_276', enabled ? 'breakpoint' : 'normal');
  capture(`breakpoint-loop-${enabled ? 'import' : 'closed'}`, 'proc_271', result => {
    if (enabled) {
      near(scale(result, 'proc_271'), 1);
      near(net(result, 'mat_276') * .6, -(15 - 16 / 3));
    } else assert.ok(result.conflict?.nodeIds.includes('proc_271'));
  }, !enabled);
}

for (const mode of ['baseline', 'single', 'double'] as const) {
  load('breakpoint-comparison');
  if (mode !== 'baseline') state().setMaterialSettlement('mat_4', 'breakpoint');
  if (mode === 'double') state().setMaterialSettlement('mat_30', 'breakpoint');
  capture(`breakpoint-${mode}`, 'proc_28', result => {
    near(scale(result, 'proc_1'), 1);
    near(scale(result, 'proc_28'), mode === 'single' ? 1 : 6);
    near(net(result, 'mat_6'), 0); // Eggs are now process-all in every variant.
    near(net(result, 'mat_4') * .6, mode === 'single' ? 58.332307692307694 : 8.332307692307696);
    near(net(result, 'mat_30') * .6, mode === 'single' ? 0 : 2.5);
  });
}

state().resetCanvas();
const animal = state().addProcessNode('c:Hatch:Dirt', { x: 70, y: 180 });
state().setCritterConfig(animal, { tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult', considerMorphs: false });
state().setProcessCount(animal, 6);
// Keep the full material budget, but give the egg route a clear, stable layout in all three views.
const eggDocument = JSON.parse(state().exportCanvas());
const aliases: Record<string, string> = { [animal]: 'hatch' };
const positions: Record<string, { x: number; y: number }> = {
  Dirt: { x: 80, y: -60 }, Carbon: { x: 80, y: 440 }, HatchEgg: { x: 480, y: 180 },
  Meat: { x: 800, y: 60 }, EggShell: { x: 800, y: 370 },
};
for (const node of eggDocument.nodes) {
  if (node.data.kind === 'material') {
    aliases[node.id] = node.data.materialId === 'HatchEgg' ? 'egg' : node.data.materialId.toLowerCase();
    node.position = positions[node.data.materialId];
  }
}
for (const node of eggDocument.nodes) node.id = aliases[node.id];
for (const edge of eggDocument.edges) {
  edge.source = aliases[edge.source]; edge.target = aliases[edge.target];
  delete edge.data.calculationEvidence; // Import binds evidence to the stable teaching IDs.
}
const eggs = JSON.stringify(eggDocument);
for (const mode of ['used', 'held'] as const) {
  state().importCanvas(eggs);
  state().setMaterialSettlement('egg', 'all');
  if (mode === 'used') state().addEggConversion('egg', 'cull:HatchEgg');
  capture(`process-all-eggs-${mode}`, 'hatch', result => {
    near(scale(result, 'hatch'), 6);
    near(net(result, 'egg'), mode === 'used' ? 0 : 6.105263157894738);
    assert.equal(flowDisplayValue('HatchEgg', net(result, 'egg')), mode === 'used' ? 0 : 1.83);
  });
}

for (const both of [false, true]) {
  load('breakpoint-hatch');
  state().setMaterialSettlement('barbecue', 'all');
  if (both) state().setMaterialSettlement('meat', 'all');
  capture(`process-all-barbecue-${both ? 'blocked' : 'used'}`, 'grill', result => {
    if (both) assert.ok(result.conflict);
    else {
      near(scale(result, 'hatch'), 2);
      near(scale(result, 'grill'), 1 / 96);
      near(net(result, 'barbecue'), 0);
      assert.equal(flowDisplayValue('Meat', net(result, 'meat')), 211);
    }
  }, both);
}

writeFileSync(`${destination}/settlement-results.json`, JSON.stringify({ schemaVersion: 1, cases }, null, 2) + '\n');
console.log(`Verified and exported ${cases.length} current-rule teaching examples.`);
