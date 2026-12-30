import { strict as assert } from 'node:assert';
import { processAnnotations } from '../annotations/processAnnotations';
import { edgeCalculationEvidenceRef } from '../calculation/integration/graphEvidence';
import { evaluateProcessCalculation } from '../calculation/providers/registry';
import { effectiveManualRecipePorts, manualWorkStats } from '../data/manualFabricatorModel';
import { OXYLITE_REFINERY_RECIPE_ID, oxyliteRefineryPortFactor } from '../data/oxyliteRefineryModel';
import { powerSummaryForNodes, processPowerProfile } from '../data/powerModel';
import { processById } from '../data/processes';
import { containsHan, localizeMetricLabel } from '../explain/presentationLocalization';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';

const process = processById.get(OXYLITE_REFINERY_RECIPE_ID)!;
const st = useStore.getState;
const near = (got: number | undefined, expected: number) => assert.ok(got != null && Math.abs(got - expected) < 1e-8, `Expected ${expected}; received ${got}`);
const boosted = { fabricatorSupport: true };
const expectedPorts = [
  ['input', 'Oxygen', 600, 690], ['input', 'Gold', 3, 3.45], ['output', 'OxyRock', 600, 690],
] as const;
const model = effectiveManualRecipePorts(process, boosted);
for (const [dir, mat, base, expected] of expectedPorts) {
  near((dir === 'input' ? model.inputs : model.outputs).find(port => port.materialId === mat)?.rate, expected);
  near((dir === 'input' ? process.inputs : process.outputs).find(port => port.materialId === mat)?.rate, base);
}
assert.equal(manualWorkStats(process, { ...boosted, lit: true, attributeLevel: 100 }).applicable, false);
assert.equal(oxyliteRefineryPortFactor(process.id, 'input', 'Power', boosted), 1);
assert.equal(oxyliteRefineryPortFactor('b:Other#0', 'output', 'OxyRock', boosted), 1);

st().resetCanvas();
const id = st().addProcessNode(process.id, { x: 0, y: 0 });
const nodeData = () => st().nodes.find(n => n.id === id)!.data as ProcessNodeData;
if (!nodeData().recipeIds?.length) st().addRecipeToProcess(id, process.id);
st().setProcessCount(id, 1);
const legacySave = st().exportCanvas();

const assertState = (on: boolean) => {
  const data = nodeData(), bundle = evaluateProcessCalculation(process, data);
  const linear = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph.drivers.find(d => d.id === id)!;
  assert.equal(data.manualWork?.fabricatorSupport ?? false, on);
  near(processPowerProfile(process, data).consumedW, 1200);
  near(powerSummaryForNodes(st().nodes, st().solveTrace.processes).consumedW, 1200);
  assert.equal(processAnnotations(data, process).visuals.some(x => x.id === 'manual-work.fabricator-support'), on);
  for (const [dir, mat, base, boosted] of expectedPorts) {
    const expected = on ? boosted : base;
    const peer = st().nodes.find(n => n.data.kind === 'material' && n.data.materialId === mat)!;
    const edge = st().edges.find(e => dir === 'input' ? e.source === peer.id && e.target === id : e.source === id && e.target === peer.id)!;
    const port = bundle.visiblePorts.find(p => p.materialId === mat && p.direction === dir)!;
    const proof = bundle.evidence.evidence(port.solverCoefficient.evidenceKey);
    assert.equal(port.solverCoefficient.exact.kind, 'quantity');
    near(port.solverCoefficient.exact.kind === 'quantity' ? port.solverCoefficient.exact.value : undefined, expected);
    assert.equal(proof?.kind, on ? 'formula' : 'direct');
    assert.equal(edgeCalculationEvidenceRef(edge)?.portKey, port.portKey);
    near(linear.recipes[0].rates[peer.id], dir === 'input' ? -expected : expected);
    near(Number(edge.data?.rate), expected);
    near(Math.abs(st().solveTrace.edges[edge.id]?.value ?? NaN), expected);
  }
  if (on) assert.ok(!containsHan(localizeMetricLabel('static-recipe.oxylite-forge-rate-factor', '锻造工具转换速率倍率', 'en')));
};
assertState(false);
st().setManualWorkConfig(id, { ...boosted, lit: true });
assertState(true);
assert.equal(nodeData().manualWork?.lit, false);
const saved = st().exportCanvas();
st().importCanvas(saved);
assertState(true);
st().setManualWorkConfig(id, { fabricatorSupport: false });
assertState(false);
assert.equal(nodeData().manualWork?.fabricatorSupport, undefined);
st().importCanvas(legacySave);
assertState(false);
console.log('U60 Oxylite Forge conversion, power, native evidence, visual/linear/solved rates and save round trip pass.');
