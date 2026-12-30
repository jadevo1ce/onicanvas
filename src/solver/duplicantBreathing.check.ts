import { DEFAULT_STANDARD_DUPLICANT_ANNOTATION_CONFIG, standardDuplicantAnnotations } from '../annotations/duplicantAnnotations';
import { resolveGraphPortEvidence } from '../calculation/integration/graphEvidence';
import { calculateDuplicantBundleForNode, duplicantCalculationProvider, normalizeDuplicantProviderConfig } from '../calculation/providers/duplicant';
import { processIdentity } from '../calculation/providers/processConfig';
import { duplicantBreathingStats } from '../data/duplicantBreathingModel';
import { flowDisplayValue } from '../data/database';
import { DEFAULT_DUPLICANT_CONFIG, processById } from '../data/processes';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';

function check(condition: unknown, message = 'Check failed'): asserts condition {
  if (!condition) throw new Error(message);
}
function equal(actual: unknown, expected: unknown): void {
  check(actual === expected, `Expected ${expected}, received ${actual}`);
}

const proc = processById.get('d:standard')!;
const near = (actual: number | undefined, expected: number) => check(
  actual != null && Math.abs(actual - expected) < 1e-9,
  `Expected ${expected}, received ${actual}`,
);
equal(DEFAULT_DUPLICANT_CONFIG.pollutedOxygen, false);
equal(duplicantBreathingStats().materialId, 'Oxygen');
equal(normalizeDuplicantProviderConfig({ processId: proc.id }).duplicant.pollutedOxygen, false);
equal(normalizeDuplicantProviderConfig({ processId: proc.id, duplicant: { pollutedOxygen: 'true' } }).duplicant.pollutedOxygen, false);

for (const pollutedOxygen of [false, true]) {
  const bundle = calculateDuplicantBundleForNode(proc, { duplicant: { pollutedOxygen } });
  const gas = pollutedOxygen ? 'ContaminatedOxygen' : 'Oxygen';
  const other = pollutedOxygen ? 'Oxygen' : 'ContaminatedOxygen';
  const air = bundle.visiblePorts.find((port) => port.direction === 'input' && port.materialId === gas)!;
  const co2 = bundle.visiblePorts.find((port) => port.direction === 'output' && port.materialId === 'CarbonDioxide')!;
  check(!bundle.visiblePorts.some((port) => port.materialId === other));
  for (const [port, rate, cycle] of [[air, pollutedOxygen ? 130 : 100, pollutedOxygen ? 78 : 60], [co2, pollutedOxygen ? 2.6 : 2, pollutedOxygen ? 1.56 : 1.2]] as const) {
    equal(port.solverCoefficient.exact.kind, 'quantity');
    if (port.solverCoefficient.exact.kind === 'quantity') near(port.solverCoefficient.exact.value, rate);
    equal(port.playerValue.display.kind, 'quantity');
    if (port.playerValue.display.kind === 'quantity') near(port.playerValue.display.value, cycle);
    equal(bundle.evidence.evidence(port.solverCoefficient.evidenceKey).kind, 'formula');
  }
  const document = bundle.evidence.projectFormula(co2.solverCoefficient.evidenceKey);
  check(document, 'CO2 formula must be explainable');
  check(document.facts.some((fact) => fact.label.includes('肺部不适') && fact.value.kind === 'quantity' && fact.value.value === 30));
  check(document.facts.some((fact) => fact.label.includes('比例') && fact.value.kind === 'quantity' && fact.value.value === 0.02));
  const annotations = standardDuplicantAnnotations({
    entityId: 'MinionStandard', config: { ...DEFAULT_STANDARD_DUPLICANT_ANNOTATION_CONFIG, pollutedOxygen },
  });
  equal(annotations.some((item) => item.kind === 'status' && item.gameTag === 'DUPLICANTS.MODIFIERS.CONTAMINATEDLUNGS'), pollutedOxygen);
}
check(duplicantCalculationProvider.scenarios(processIdentity(proc)).some((scenario) => scenario.config.duplicant.pollutedOxygen));
check((duplicantCalculationProvider.capabilities?.(processIdentity(proc)) ?? []).some((capability) => (
  normalizeDuplicantProviderConfig(capability.config).duplicant.pollutedOxygen
  && capability.expose.some((port) => port.materialId === 'ContaminatedOxygen' && port.direction === 'input')
)));

const state = () => useStore.getState();
state().resetCanvas();
let id = state().addProcessNode(proc.id, { x: 0, y: 0 });
state().setProcessCount(id, 8);
const config = () => (state().nodes.find((node) => node.id === id)!.data as ProcessNodeData).duplicant!;
const material = (nodeId: string) => {
  const data = state().nodes.find((node) => node.id === nodeId)?.data;
  return data?.kind === 'material' ? data.materialId : undefined;
};
const verifyGraph = (pollutedOxygen: boolean) => {
  const gas = pollutedOxygen ? 'ContaminatedOxygen' : 'Oxygen';
  const input = state().edges.find((edge) => edge.target === id && material(edge.source) === gas)!;
  const output = state().edges.find((edge) => edge.source === id && material(edge.target) === 'CarbonDioxide')!;
  check(input && output);
  check(!state().edges.some((edge) => edge.target === id && material(edge.source) === (pollutedOxygen ? 'Oxygen' : 'ContaminatedOxygen')));
  for (const [edge, rate, sign, materialId] of [[input, pollutedOxygen ? 130 : 100, -1, gas], [output, pollutedOxygen ? 2.6 : 2, 1, 'CarbonDioxide']] as const) {
    near((edge.data as { rate?: number })?.rate, rate);
    const resolved = resolveGraphPortEvidence(state().nodes, edge);
    check(resolved.ok, 'Breathing edge must resolve current formula evidence');
    const linear = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
    const recipe = linear.graph.drivers.find((driver) => driver.id === id)?.recipes[0];
    near(recipe?.rates[sign === -1 ? edge.source : edge.target], sign * rate);
    near(flowDisplayValue(materialId, rate) * 8, materialId === 'CarbonDioxide' ? (pollutedOxygen ? 12.48 : 9.6) : (pollutedOxygen ? 624 : 480));
  }
};
verifyGraph(false);
state().setDuplicantConfig(id, { ...config(), pollutedOxygen: true });
verifyGraph(true);
equal(config().pollutedOxygen, true);
const saved = state().exportCanvas();
state().resetCanvas();
state().importCanvas(saved);
id = state().nodes.find((node) => node.data.kind === 'process' && node.data.processId === proc.id)!.id;
verifyGraph(true);
state().setDuplicantConfig(id, { ...config(), pollutedOxygen: false });
verifyGraph(false);
check(!state().nodes.some((node) => node.data.kind === 'material' && node.data.materialId === 'ContaminatedOxygen'));
console.log('✅ 复制人呼吸：默认氧气、污染氧替换、肺部不适、二氧化碳公式、求解系数和存档往返全部通过');
