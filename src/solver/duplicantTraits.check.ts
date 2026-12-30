import { processAnnotations } from '../annotations/processAnnotations';
import { calculateDuplicantBundleForNode, DUPLICANT_CALCULATION_PROVIDER_VERSION, normalizeDuplicantProviderConfig } from '../calculation/providers/duplicant';
import { resolveGraphPortEvidence } from '../calculation/integration/graphEvidence';
import { DUPLICANT_TRAITS, duplicantTraitStats, fixedDuplicantPopulation, normalizeDuplicantTraitCounts } from '../data/duplicantTraitsModel';
import { foodCaloriesPerKgOf } from '../data/database';
import { CALORIE_SETTINGS, calorieMult, processById } from '../data/processes';
import { useStore } from '../store';
import type { DuplicantConfig, ProcessNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';

function check(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function near(actual: number | undefined, expected: number) {
  check(actual != null && Math.abs(actual - expected) < 1e-8, `Expected ${expected}, got ${actual}`);
}
const proc = processById.get('d:standard')!;
const counts = { DiversLung: 3, MouthBreather: 2, DeeperDiversLungs: 4, CalorieBurner: 2, Flatulence: 3 };
const config: DuplicantConfig = { traitCounts: counts };
check(fixedDuplicantPopulation({ count: 10, pinned: false }) == null, 'Solved counts must not activate traits');
check(fixedDuplicantPopulation({ count: 2.5, pinned: true }) == null, 'Fractional populations must not activate traits');
check(Object.keys(normalizeDuplicantTraitCounts({ DiversLung: -2, MouthBreather: 1.5, Flatulence: '3', invalid: 5 })).length === 0, 'Invalid counts must not propagate');
check(!duplicantTraitStats(config).active, 'Missing fixed population must disable traits');
check(!duplicantTraitStats(config, 4).active, 'Incompatible counts must disable traits');
near(duplicantTraitStats(config, 10).airDeltaGs, -7.5);

function coefficient(data: Partial<ProcessNodeData>, material: string, direction: 'input' | 'output') {
  const bundle = calculateDuplicantBundleForNode(proc, data);
  const port = bundle.visiblePorts.find((p) => p.materialId === material && p.direction === direction);
  if (!port) return undefined;
  check(port.solverCoefficient.exact.kind === 'quantity', 'Coefficient must be known');
  check(bundle.evidence.evidence(port.solverCoefficient.evidenceKey).kind === 'formula', 'Trait resource coefficient must have a formula');
  check(bundle.evidence.projectFormula(port.solverCoefficient.evidenceKey), 'Formula must be replayable');
  return port.solverCoefficient.exact.value;
}
// Hand-calculated population totals: 1000 - 75 + 200 - 200 = 925 g/s;
// polluted oxygen adds 300 g/s, food adds 1000 kcal/cycle, gas = 300/33 g/s.
for (const pollutedOxygen of [false, true]) {
  for (const setting of CALORIE_SETTINGS) {
    const data = { count: 10, pinned: true, duplicant: { ...config, pollutedOxygen }, calorieSetting: setting.id, foodIds: ['Quiche', 'CookedMeat'] };
    const air = pollutedOxygen ? 122.5 : 92.5;
    near(coefficient(data, pollutedOxygen ? 'ContaminatedOxygen' : 'Oxygen', 'input'), air);
    near(coefficient(data, 'CarbonDioxide', 'output'), air * 0.02);
    near(coefficient(data, 'Methane', 'output'), 10 / 11);
    check(coefficient(data, pollutedOxygen ? 'Oxygen' : 'ContaminatedOxygen', 'input') == null, 'Only selected breathing gas may remain');
    const kcal = calorieMult(setting.id) > 0 ? 1000 * calorieMult(setting.id) + 100 : 0;
    for (const food of data.foodIds) near(coefficient(data, food, 'input'), kcal / foodCaloriesPerKgOf(food)! * 1000 / 600);
  }
}
for (const { id } of DUPLICANT_TRAITS) {
  const data = { count: 4, pinned: true, duplicant: { traitCounts: { [id]: 4 } } };
  const expectedAir = id === 'DiversLung' ? 75 : id === 'MouthBreather' ? 200 : id === 'DeeperDiversLungs' ? 50 : 100;
  near(coefficient(data, 'Oxygen', 'input'), expectedAir);
}
// Both lung-saving traits can belong to the same people.
near(coefficient({ count: 2, pinned: true, duplicant: { traitCounts: { DiversLung: 2, DeeperDiversLungs: 2 } } }, 'Oxygen', 'input'), 25);
for (const data of [{ count: 10, pinned: false }, { count: 2.5, pinned: true }, { count: 4, pinned: true }]) {
  near(coefficient({ ...data, duplicant: config }, 'Oxygen', 'input'), 100);
  check(coefficient({ ...data, duplicant: config }, 'Methane', 'output') == null, 'Invalid/inactive traits must not emit gas');
}
const forged = normalizeDuplicantProviderConfig({ processId: proc.id, fixedPopulation: 10, nodeData: { pinned: false, count: 10, duplicant: config } });
check(forged.fixedPopulation == null, 'Node pin status takes precedence over supplied derived population');

// Low hunger dining frequency: 8 ordinary people at 0.5 + 2 bottomless at 1 = 6 visits/cycle.
const garnishData = { count: 10, pinned: true, calorieSetting: CALORIE_SETTINGS.find(s => s.mult === 0.5)!.id,
  duplicant: { ...config, garnish: { kind: 'tableSalt' as const, frequencyMode: 'calculated' as const } } };
near(coefficient(garnishData, 'TableSalt', 'input'), 0.6 / 600);

const state = () => useStore.getState();
state().resetCanvas();
let id = state().addProcessNode(proc.id, { x: 0, y: 0 });
const data = () => state().nodes.find(n => n.id === id)!.data as ProcessNodeData;
const update = (patch: DuplicantConfig) => state().setDuplicantConfig(id, { ...data().duplicant, ...patch });
const material = (nodeId: string) => { const d = state().nodes.find(n => n.id === nodeId)?.data; return d?.kind === 'material' ? d.materialId : undefined; };
const edge = (mat: string, direction: 'input' | 'output') => state().edges.find(e => direction === 'input'
  ? e.target === id && material(e.source) === mat : e.source === id && material(e.target) === mat);
function verifyGraph(population: number, gas: string, airRate: number, methaneRate?: number) {
  const linear = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
  const driver = linear.graph.drivers.find(d => d.id === id)!;
  near(driver.fixedCount, population);
  for (const [mat, direction, expected] of [[gas, 'input', airRate], ['CarbonDioxide', 'output', airRate * 0.02], ['Methane', 'output', methaneRate]] as const) {
    const found = edge(mat, direction);
    if (expected == null) { check(!found, 'Inactive gas port must be removed'); continue; }
    check(found, `Missing ${mat} edge`);
    near((found.data as { rate: number }).rate, expected);
    const evidence = resolveGraphPortEvidence(state().nodes, found);
    check(evidence.ok && evidence.bundle.providerVersion === DUPLICANT_CALCULATION_PROVIDER_VERSION, 'Edge must resolve current provider');
    const endpoint = direction === 'input' ? found.source : found.target;
    for (const recipe of driver.recipes) near(recipe.rates[endpoint], expected * (direction === 'input' ? -1 : 1));
  }
}
update(config);
check(!data().duplicant?.traitCounts?.Flatulence, 'Unpinned node must reject newly configured traits');
state().setProcessCount(id, 10);
update({ traitCounts: { DiversLung: 0, MouthBreather: 0, DeeperDiversLungs: 0, CalorieBurner: 0, Flatulence: 0 } });
verifyGraph(10, 'Oxygen', 100);
check(duplicantTraitStats(data().duplicant, 10).configured, 'Enabled empty trait module must retain its zero counts without effects');
const emptyModuleExport = state().exportCanvas();
state().resetCanvas(); state().importCanvas(emptyModuleExport);
id = state().nodes.find(n => n.data.kind === 'process' && n.data.processId === proc.id)!.id;
check(data().duplicant?.traitCounts?.Flatulence === 0, 'An enabled empty module must survive save/load');
update(config);
verifyGraph(10, 'Oxygen', 92.5, 10 / 11);
let labels = processAnnotations(data(), proc).statuses;
check(DUPLICANT_TRAITS.every(t => labels.some(s => s.id === `duplicant.trait.${t.id}`)), 'All active trait counts must have state labels');
update({ pollutedOxygen: true, wasteMode: 'pee' });
verifyGraph(10, 'ContaminatedOxygen', 122.5, 10 / 11);
near((edge('DirtyWater', 'output')!.data as { rate: number }).rate, 6.7 / 0.6);
state().setProcessFoods(id, ['Quiche', 'CookedMeat']);
verifyGraph(10, 'ContaminatedOxygen', 122.5, 10 / 11);
state().setProcessCount(id, 20);
verifyGraph(20, 'ContaminatedOxygen', 126.25, 5 / 11);
state().setProcessCount(id, 4);
verifyGraph(4, 'ContaminatedOxygen', 130);
check(data().duplicant?.traitCounts?.Flatulence === 3, 'Shrinking population must preserve configured counts');
check(processAnnotations(data(), proc).statuses.some(s => s.id === 'duplicant.traits.inactive'), 'Invalid distribution must be visible');
state().setProcessCount(id, undefined);
check(!edge('Methane', 'output'), 'Unpin must remove gas output');
update({ traitCounts: { Flatulence: 1 }, pollutedOxygen: false });
check(data().duplicant?.traitCounts?.Flatulence === 3, 'Unpinned edits must preserve saved trait counts');
state().setProcessCount(id, 10);
verifyGraph(10, 'Oxygen', 92.5, 10 / 11);
const exported = state().exportCanvas();
state().resetCanvas(); state().importCanvas(exported);
id = state().nodes.find(n => n.data.kind === 'process' && n.data.processId === proc.id)!.id;
verifyGraph(10, 'Oxygen', 92.5, 10 / 11);
state().setProcessFoods(id, []);
verifyGraph(10, 'Oxygen', 92.5, 10 / 11);
update({ traitCounts: {} });
verifyGraph(10, 'Oxygen', 100);
check(!state().nodes.some(n => n.data.kind === 'material' && n.data.materialId === 'Methane'), 'Removing traits must remove the orphan gas resource');
state().resetCanvas();
console.log('✅ 五种复制人特质：固定人数、呼吸/污染氧、饥饿难度、佐料、长期天然气、多食物、人数变化、状态与存档全部通过');
