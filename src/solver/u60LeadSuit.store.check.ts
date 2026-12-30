import { strict as assert } from 'node:assert';
import { complexRecipes } from '../data/database';
import { itemPrimaryElementIds, recipeItemMaterialBinding } from '../data/itemPhaseModel';
import { processById, processes } from '../data/processes';
import { useStore, type AppNode } from '../store';
import { compileSystemGraph } from '../systems/systemGraph';
import { storeToLinear } from '../calculation/integration/store-bridge';

const recipeId = (base: string, glass: string) => 'SuitFabricator_I_' + base + '_' + glass + '_O_Lead_Suit';
const recipes = new Map(complexRecipes.map((recipe) => [recipe.id, recipe]));
assert.deepEqual(itemPrimaryElementIds('Lead_Suit'), ['Dirt']);
for (const glass of ['Glass', 'Diamond', 'Amber', 'Pearl']) {
  for (const [base, amount, dose] of [['Lead', 200, 10], ['Worn_Lead_Suit', 1, 5]] as const) {
    const id = recipeId(base, glass);
    const recipe = recipes.get(id);
    assert.ok(recipe);
    assert.deepEqual(recipe.ingredients, [{ materialId: base, amountKg: amount }, { materialId: glass, amountKg: dose }]);
    assert.deepEqual(recipe.results, [{ materialId: 'Lead_Suit', amountKg: 1 }]);
    assert.equal(recipeItemMaterialBinding(id, 'Lead_Suit'), undefined, 'Glass ingredient does not determine the primary element');
    assert.equal(processById.get('cr:' + id)?.inputs.find((port) => port.materialId === glass)?.rate, dose * 1000 / 40);
  }
}
const pearlBatch = recipes.get('DiamondPress_I_Coquina_O_Pearl')?.results.find((port: { materialId: string }) => port.materialId === 'Pearl')?.amountKg;
assert.equal(pearlBatch, 20);
assert.equal(pearlBatch, 10 + 2 * 5);
assert.ok(!processes.some((process) => process.entityId === 'StorageLockerSmart'), 'The catalog-only locker must not acquire a synthetic process');

const state = useStore.getState;
state().setAutoSolve(false);
const original = 'cr:' + recipeId('Lead', 'Glass');
const repair = 'cr:' + recipeId('Worn_Lead_Suit', 'Pearl');
const fresh = state().addProcessNode(original, { x: 0, y: 0 });
const repairNode = state().addProcessNode(repair, { x: 600, y: 0 });
state().addRecipeToProcess(fresh, original);
state().addRecipeToProcess(repairNode, repair);
state().setProcessCount(fresh, 1);
state().setProcessCount(repairNode, 2);
const graph = () => compileSystemGraph(state().sourceGraph);
const expected = () => {
  const compiled = graph();
  const materials = new Map(compiled.nodes.flatMap((node) => node.data.kind === 'material' ? [[node.id, node.data.materialId] as const] : []));
  const signature = compiled.edges.flatMap((edge) => {
    if (edge.target === fresh || edge.target === repairNode) return [[edge.id, edge.target, 'in', materials.get(edge.source)]];
    if (edge.source === fresh || edge.source === repairNode) return [[edge.id, edge.source, 'out', materials.get(edge.target)]];
    return [];
  });
  assert.ok(signature.some(([, node, direction, material]) => node === fresh && direction === 'in' && material === 'Glass'));
  assert.ok(signature.some(([, node, direction, material]) => node === repairNode && direction === 'in' && material === 'Worn_Lead_Suit'));
  assert.ok(!signature.some(([, node, direction, material]) => node === repairNode && direction === 'in' && material === 'Lead'));
  assert.ok(signature.some(([, node, direction, material]) => node === repairNode && direction === 'in' && material === 'Pearl'));
  const drivers = storeToLinear(compiled.nodes as AppNode[], compiled.edges).graph.drivers;
  assert.equal(drivers.find((driver) => driver.id === fresh)?.fixedCount, 1);
  assert.equal(drivers.find((driver) => driver.id === repairNode)?.fixedCount, 2);
  return signature;
};
const before = expected();
state().importCanvas(state().exportCanvas());
assert.deepEqual(expected(), before);
console.log('Eight U60 Lead Suit recipes; separate doses, Dirt identity, legacy Glass ID, fixed quantities and directed edges passed.');
