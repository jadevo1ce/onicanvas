import { processById, processes, processesConsuming, processesProducing, recipeOptionsForProcess } from '../data/processes';
import { effectiveManualRecipePorts } from '../data/manualFabricatorModel';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';

const state = () => useStore.getState();
const legacyId = 'b:FoodDehydrator#0';
const oldDehydratorId = 'cr:FoodDehydrator_I_Salsa_Polypropylene_O_DehydratedSalsa_Water';
const dehydratorId = oldDehydratorId + '#u60-staged';
const smokerId = 'cr:Smoker_I_DinosaurMeat_WoodLog_O_SmokedDinosaurMeat';
function check(result: unknown, label: string): asserts result {
  if (!result) throw new Error(label);
}
function near(actual: number | undefined, expected: number, label: string) {
  check(actual != null && Math.abs(actual - expected) < 1e-8, `${label}: ${actual} !== ${expected}`);
}
const dehyd = processById.get(dehydratorId);
const smoker = processById.get(smokerId);
const oldDehyd = processById.get(oldDehydratorId);
check(dehyd && smoker && oldDehyd, 'canonical and historical recipe IDs resolve');
check(!effectiveManualRecipePorts(oldDehyd, { lit: true, fabricatorSupport: true }).stats.applicable, 'legacy recipe remains static');
check(processes.filter((recipe) => recipe.entityId === 'FoodDehydrator').every((recipe) => recipe.id.endsWith('#u60-staged')),
  'palette offers only canonical Dehydrators');
check(processesProducing('Water').some((recipe) => recipe.id === dehydratorId)
  && !processesProducing('Water').some((recipe) => recipe.id === oldDehydratorId), 'water search points to new canonical variant');
check(recipeOptionsForProcess(oldDehyd).some((recipe) => recipe.id === legacyId)
  && recipeOptionsForProcess(oldDehyd).some((recipe) => recipe.id === oldDehydratorId)
  && !recipeOptionsForProcess(oldDehyd).some((recipe) => recipe.id === dehydratorId), 'legacy picker retains original family');
check(recipeOptionsForProcess(dehyd).some((recipe) => recipe.id === dehydratorId)
  && !recipeOptionsForProcess(dehyd).some((recipe) => recipe.id === oldDehydratorId), 'new picker cannot mix old recipe family');
const config = { attributeLevel: 0, fabricatorSupport: true };
const smoking = effectiveManualRecipePorts(smoker, config);
near(smoking.stats.workSeconds, 50, 'Smoker emptying unaffected by Cooking Tools');
near(smoking.stats.batchIntervalSeconds, 560, 'Smoker boosted round');
near(smoking.outputs.find((port) => port.materialId === 'CarbonDioxide')?.rate, 20 * 510 / 560, 'Smoker CO₂ active duration');
near(smoking.inputs.find((port) => port.materialId === 'WoodLog')?.rate, 100000 / 560, 'Smoker wood independently follows batch rate');
const drying = effectiveManualRecipePorts(dehyd, config);
near(drying.stats.workSeconds, 50, 'Dehydrator emptying unchanged by Cooking Tools');
near(drying.stats.batchIntervalSeconds, 262.5, 'Dehydrator boosted round');
near(drying.inputs.find((port) => port.materialId === 'Methane')?.rate, 4250 / 262.5, 'Dehydrator methane 4.25 kg/batch');
near(drying.outputs.find((port) => port.materialId === 'CarbonDioxide')?.rate, 1062.5 / 262.5, 'Dehydrator CO₂ active duration');
near(drying.outputs.find((port) => port.materialId === 'Water')?.rate, 6000 / 262.5, 'Dehydrator water independently follows batch rate');
near(effectiveManualRecipePorts(dehyd, { attributeLevel: 500 }).stats.batchIntervalSeconds, 300, 'Dehydrator ignores Cuisine');
near(effectiveManualRecipePorts(dehyd, { lit: true }).stats.workSeconds, 50 / 1.15, 'Dehydrator emptying still responds to light');
check(processesConsuming('Methane').some((entry) => entry.id === dehydratorId), 'real dehydration shown under methane');
check(!processesConsuming('Methane').some((entry) => entry.id === legacyId), 'standalone outdated converter not offered');

state().resetCanvas();
const legacy = state().addProcessNode(legacyId, { x: 0, y: 0 });
state().addRecipeToProcess(legacy, legacyId);
state().setProcessCount(legacy, 1);
const legacyFood = state().addProcessNode(oldDehydratorId, { x: 400, y: 200 });
state().addRecipeToProcess(legacyFood, oldDehydratorId);
state().addRecipeToProcess(legacyFood, dehydratorId);
state().setProcessCount(legacyFood, 1);
const saved = state().exportCanvas();
state().resetCanvas();
state().importCanvas(saved);
const legacyData = state().nodes.find((node) => node.id === legacy)?.data as ProcessNodeData | undefined;
check(legacyData?.processId === legacyId && legacyData.recipeIds?.includes(legacyId), 'legacy standalone node/recipe survives save and reload');
const oldData = state().nodes.find((node) => node.id === legacyFood)?.data as ProcessNodeData | undefined;
check(oldData?.processId === oldDehydratorId && oldData.recipeIds?.length === 1 && oldData.recipeIds[0] === oldDehydratorId,
  'legacy food recipe remains unchanged when combined with legacy standalone converter');
near(state().balance.find((item) => item.materialId === 'CarbonDioxide')?.net, 5, 'combined old save retains one CO₂ source');
near(state().balance.find((item) => item.materialId === 'Methane')?.net, -20, 'combined old save retains one methane demand');
near(state().balance.find((item) => item.materialId === 'Water')?.net, 24, 'combined old save retains old batch throughput');

state().resetCanvas();
const current = state().addProcessNode(dehydratorId, { x: 0, y: 0 });
state().addRecipeToProcess(current, dehydratorId);
state().addRecipeToProcess(current, oldDehydratorId);
state().setProcessCount(current, 1);
near(state().balance.find((item) => item.materialId === 'Methane')?.net, -5000 / 300, 'unboosted compound node solves active fuel');
state().setManualWorkConfig(current, config);
near(state().balance.find((item) => item.materialId === 'Methane')?.net, -4250 / 262.5, 'boosted compound node solves active fuel');
near(state().balance.find((item) => item.materialId === 'Water')?.net, 6000 / 262.5, 'boosted compound node solves batch water');
const newSave = state().exportCanvas();
state().resetCanvas();
state().importCanvas(newSave);
const newData = state().nodes.find((node) => node.id === current)?.data as ProcessNodeData | undefined;
check(newData?.processId === dehydratorId && newData.recipeIds?.length === 1 && newData.recipeIds[0] === dehydratorId,
  'canonical variant remains versioned after save/reload');
near(state().balance.find((item) => item.materialId === 'Methane')?.net, -4250 / 262.5, 'canonical save retains boosted methane');
console.log('Staged food rates, graph and legacy compatibility pass.');
