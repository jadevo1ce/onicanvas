import { strict as assert } from 'node:assert';
import { processAnnotations } from '../annotations/processAnnotations';
import { edgeCalculationEvidenceRef } from '../calculation/integration/graphEvidence';
import { evaluateProcessCalculation } from '../calculation/providers/registry';
import { automaticBatchDurationFactor, automaticBatchSupportOf } from '../data/automaticBatchSupport';
import { effectiveManualRecipePorts, manualWorkStats } from '../data/manualFabricatorModel';
import { powerSummaryForNodes, processPowerProfile } from '../data/powerModel';
import { processById, processes } from '../data/processes';
import { containsHan, localizeMetricLabel } from '../explain/presentationLocalization';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';

const st = useStore.getState;
const near = (got: number | undefined, expected: number) => assert.ok(got != null && Math.abs(got - expected) < 1e-8, `Expected ${expected}; received ${got}`);
const boosted = { fabricatorSupport: true };
const fixtures = [
  ['cr:Kiln_I_Clay_WoodLog_O_Ceramic', 'ForgeTools', 0],
  ['cr:UraniumCentrifuge_I_UraniumOre_O_EnrichedUranium_MoltenUranium', 'ForgeTools', 480],
  ['cr:RubberMaker_I_Latex_O_Rubber', 'WorkshopTools', 480],
] as const;

const kiln = processes.filter(p => p.entityId === 'Kiln');
assert.equal(kiln.length, 10);
for (const p of kiln) {
  assert.equal(automaticBatchSupportOf(p), 'forge');
  near(automaticBatchDurationFactor(p, boosted), 0.85);
  near(effectiveManualRecipePorts(p, boosted).outputs[0].rate, p.outputs[0].rate * 40 / 34);
}
assert.equal(automaticBatchDurationFactor({ id: 'cr:Kiln_Unsupported', entityId: 'Kiln', batchSeconds: 41 }, boosted), 1);
assert.equal(automaticBatchDurationFactor({ id: 'b:Kiln#0', entityId: 'Kiln', batchSeconds: 40 }, boosted), 1);
assert.equal(automaticBatchDurationFactor({ id: 'cr:Other_Test', entityId: 'Other', batchSeconds: 40 }, boosted), 1);

for (const [recipeId, iconId, watts] of fixtures) {
  const process = processById.get(recipeId)!;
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
    near(processPowerProfile(process, data).consumedW, watts);
    near(powerSummaryForNodes(st().nodes, st().solveTrace.processes).consumedW, watts);
    const icon = processAnnotations(data, process).visuals.find(x => x.id === 'manual-work.fabricator-support');
    assert.equal(icon?.kind === 'icon' && icon.icon.kind === 'entity' && icon.icon.id === iconId, on);
    for (const [dir, ports] of [['input', process.inputs], ['output', process.outputs]] as const) {
      for (const { materialId, rate, rateBasis, temperatureC } of ports) {
        const expected = on && rateBasis !== 'active' ? rate * 40 / 34 : rate;
        const peer = st().nodes.find(n => n.data.kind === 'material' && n.data.materialId === materialId)!;
        const edge = st().edges.find(e => dir === 'input' ? e.source === peer.id && e.target === id : e.source === id && e.target === peer.id)!;
        const port = bundle.visiblePorts.find(p => p.materialId === materialId && p.direction === dir)!;
        assert.equal(port.solverCoefficient.exact.kind, 'quantity');
        near(port.solverCoefficient.exact.kind === 'quantity' ? port.solverCoefficient.exact.value : undefined, expected);
        assert.equal(bundle.evidence.evidence(port.solverCoefficient.evidenceKey)?.kind, on && rateBasis !== 'active' ? 'formula' : 'direct');
        assert.equal(edgeCalculationEvidenceRef(edge)?.portKey, port.portKey);
        near(linear.recipes[0].rates[peer.id], dir === 'input' ? -expected : expected);
        near(Number(edge.data?.rate), expected);
        near(Math.abs(st().solveTrace.edges[edge.id]?.value ?? NaN), expected);
        if (materialId === 'CarbonDioxide') {
          near(expected, 50);
          near(temperatureC, 76);
          near(Number(edge.data?.temperatureC), 76);
        }
      }
    }
    assert.equal(manualWorkStats(process, data.manualWork).applicable, false);
  };
  assertState(false);
  st().setManualWorkConfig(id, { ...boosted, lit: true, attributeLevel: 60 });
  assertState(true);
  assert.equal(nodeData().manualWork?.lit, undefined);
  const saved = st().exportCanvas();
  st().importCanvas(saved);
  assertState(true);
  st().setManualWorkConfig(id, { fabricatorSupport: false });
  assertState(false);
  assert.equal(nodeData().manualWork?.fabricatorSupport, undefined);
  st().importCanvas(legacySave);
  assertState(false);
}
assert.ok(!containsHan(localizeMetricLabel('manual-work.auto-batch-effective-seconds', '自动配方实际批次时长', 'en')));
console.log('U60 automatic batches: Kiln/Uranium/Rubber fixture, independent active CO₂/power, solver/evidence/edges and old/on/off save states pass.');
