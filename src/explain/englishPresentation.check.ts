// English calculation-evidence presentation regression:
// node --import tsx src/explain/englishPresentation.check.ts
import type { Edge, Node } from '@xyflow/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EdgeInspectorPanel } from '../components/detail/EdgeInspectorPanel';
import { evaluateProcessCalculation } from '../calculation/providers/registry';
import { processes } from '../data/processes';
import { i18n, initializeI18n } from '../i18n';
import type { AppNodeData, MaterialNodeData } from '../types';
import { useStore } from '../store';
import { calculationDocumentToMarkdown, formatCalculationValue, formatVisualExpression } from './core';
import {
  containsHan,
  localizeCalculationDocument,
  localizeMetricLabel,
  localizeSourceLabel,
} from './presentationLocalization';
import { resolveEdgeExplanation } from './runtime';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

const state = () => useStore.getState();
const materialIdOf = (nodeId: string): string | undefined => {
  const node = state().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const edgeFor = (processNodeId: string, materialId: string, direction: 'input' | 'output'): Edge => {
  const edge = state().edges.find((candidate) => direction === 'input'
    ? candidate.target === processNodeId && materialIdOf(candidate.source) === materialId
    : candidate.source === processNodeId && materialIdOf(candidate.target) === materialId);
  if (!edge) throw new Error(`Missing ${direction} edge ${materialId}`);
  return edge;
};
const resolve = (edgeId: string) => resolveEdgeExplanation({
  nodes: state().nodes,
  edges: state().edges,
  solveTrace: state().solveTrace,
  ref: { edgeId },
});
const render = (explanation: ReturnType<typeof resolveEdgeExplanation>) => renderToStaticMarkup(createElement(
  EdgeInspectorPanel,
  { explanation, onClose() {} },
));

await initializeI18n();
await i18n.changeLanguage('en');

state().resetCanvas();
const bionicId = state().addProcessNode('d:bionic', { x: 0, y: 0 });
const bionicOxygen = resolve(edgeFor(bionicId, 'Oxygen', 'input').id);
if (bionicOxygen.evidence.kind !== 'formula') throw new Error('Bionic oxygen edge did not produce formula evidence');
const bionicMarkup = render(bionicOxygen);
const bionicMarkdown = calculationDocumentToMarkdown(bionicOxygen.evidence.document, { locale: 'en' });

check('Bionic oxygen inspector route uses the official English Duplicant name',
  bionicMarkup.includes('Oxygen → Bionic Duplicant'), bionicMarkup.slice(0, 1000));
check('Bionic oxygen metric and base fact use semantic English labels',
  bionicMarkup.includes('Oxygen Consumption per Bionic Duplicant per Cycle')
  && bionicMarkup.includes('Bionic Duplicant Base Oxygen Consumption Rate'));
check('Conversion formula localizes both the target and source unit symbols',
  bionicMarkup.includes('Convert to kg/cycle·Duplicant')
  && bionicMarkup.includes('100 g/s·process'));
check('Formula source, display rule, and fact provenance are English',
  bionicMarkup.includes('Formula Source')
  && bionicMarkup.includes('Canvas Edge Unit Conversion')
  && bionicMarkup.includes('Display Rule')
  && bionicMarkup.includes('Round to 2 decimal places')
  && bionicMarkup.includes('Data')
  && bionicMarkup.includes('Source: Game Data'));
check('Bionic oxygen inspector contains no Han characters in English mode', !containsHan(bionicMarkup), bionicMarkup);
check('Exported calculation markdown follows the same English presentation rules',
  !containsHan(bionicMarkdown)
  && bionicMarkdown.includes('Formula Source: Canvas Edge Unit Conversion')
  && bionicMarkdown.includes('| Item | Value | Source |'), bionicMarkdown);

state().resetCanvas();
const duplicantId = state().addProcessNode('d:standard', { x: 0, y: 0 });
const duplicantOxygen = resolve(edgeFor(duplicantId, 'Oxygen', 'input').id);
const duplicantMarkup = render(duplicantOxygen);
check('Standard Duplicant oxygen evidence uses structured semantic English labels',
  duplicantOxygen.evidence.kind === 'formula'
  && duplicantMarkup.includes('Oxygen → Duplicant')
  && duplicantMarkup.includes('Oxygen Consumption per Duplicant per Cycle')
  && duplicantMarkup.includes('Base Air Consumption per Duplicant')
  && duplicantMarkup.includes('Air Consumption Including Traits and Yucky Lungs')
  && duplicantMarkup.includes('Canvas Edge Unit Conversion')
  && duplicantMarkup.includes('Source: Game Data'), duplicantMarkup);
check('Standard Duplicant oxygen inspector contains no Han characters in English mode',
  !containsHan(duplicantMarkup), duplicantMarkup);
check('Material IDs resolve through the official catalog instead of CamelCase guessing',
  localizeMetricLabel(
    'static-recipe.recipe.input.ContaminatedOxygen.0',
    '污染氧基础输入速率',
    'en',
  ) === 'Polluted Oxygen Base Input Rate');

const catalogLeaks: string[] = [];
for (const process of processes) {
  const bundle = evaluateProcessCalculation(process);
  for (const evidence of bundle.evidence.allEvidence()) {
    const visible: string[] = [];
    if (evidence.kind === 'formula') {
      const document = bundle.evidence.projectFormula(evidence.key);
      if (!document) continue;
      const presented = localizeCalculationDocument(document, 'en');
      visible.push(
        presented.title,
        formatCalculationValue(presented.displayResult, { locale: 'en' }),
        ...presented.steps.flatMap((step) => [
          step.title,
          formatVisualExpression(step.symbolic, 0, { locale: 'en' }),
          formatVisualExpression(step.substitution, 0, { locale: 'en' }),
          formatCalculationValue(step.displayResult, { locale: 'en' }),
          step.ruleSourceLabel ?? '',
          step.displayRounding?.label ?? '',
          ...step.conditions.flatMap((condition) => [condition.label, condition.sourceLabel]),
        ]),
        ...presented.facts.flatMap((fact) => [
          fact.label,
          formatCalculationValue(fact.value, { locale: 'en' }),
          fact.sourceLabel,
        ]),
      );
    } else if (evidence.kind === 'direct') {
      visible.push(
        localizeMetricLabel(evidence.metricId, evidence.label, 'en'),
        formatCalculationValue(evidence.display, { locale: 'en' }),
        localizeSourceLabel(evidence.sourceId, evidence.sourceLabel, 'en'),
      );
    }
    const leaked = visible.find(containsHan);
    if (leaked) catalogLeaks.push(`${process.id}/${evidence.key}: ${leaked}`);
  }
}
check('All default Provider evidence surfaces are Han-free after semantic English presentation',
  catalogLeaks.length === 0, catalogLeaks.slice(0, 20));

state().resetCanvas();
const oxygenId = state().addMaterialNode('Oxygen', { x: 0, y: 0 });
state().addBareDriver(oxygenId, 'b:Electrolyzer#0', 'source');
const pendingEdge = state().edges.find((edge) => (edge.data as { pending?: boolean } | undefined)?.pending);
if (!pendingEdge) throw new Error('Missing pending compatibility edge');
const pending = resolve(pendingEdge.id);
const pendingMarkup = render(pending);
check('Legacy/pending inspector also removes Chinese adapter document text',
  pending.evidence.kind === 'legacy' && !containsHan(pendingMarkup), pendingMarkup);

const conversionNodes: Node<AppNodeData>[] = [
  { id: 'conversion-source', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } },
  { id: 'conversion-target', type: 'material', position: { x: 200, y: 0 }, data: { kind: 'material', materialId: 'Oxygen' } },
];
const conversionEdge: Edge = {
  id: 'conversion-edge',
  source: conversionNodes[0].id,
  target: conversionNodes[1].id,
  type: 'rate',
  data: { driver: { ratio: 0.5 } },
};
const conversion = resolveEdgeExplanation({
  nodes: conversionNodes,
  edges: [conversionEdge],
  ref: { edgeId: conversionEdge.id },
});
const conversionMarkup = render(conversion);
check('Structured legacy conversion uses its registered semantic step translation',
  conversion.evidence.kind === 'legacy'
  && conversionMarkup.includes('Total Conversion')
  && conversionMarkup.includes('Target Material Amount = Source Material Amount × Conversion Ratio')
  && conversionMarkup.includes('Conversion Ratio')
  && !containsHan(conversionMarkup), conversionMarkup);

await i18n.changeLanguage('zh-CN');
state().resetCanvas();
const zhBionicId = state().addProcessNode('d:bionic', { x: 0, y: 0 });
const zhBionic = resolve(edgeFor(zhBionicId, 'Oxygen', 'input').id);
const zhMarkup = render(zhBionic);
check('Chinese mode preserves the original evidence terminology',
  zhMarkup.includes('仿生人')
  && zhMarkup.includes('画布边单位换算')
  && zhMarkup.includes('游戏数据'), zhMarkup);

await i18n.changeLanguage('en');
const relocalizedOpenInspector = render(zhBionic);
check('An already-open Chinese evidence document relocalizes completely after switching to English',
  relocalizedOpenInspector.includes('Oxygen → Bionic Duplicant')
  && relocalizedOpenInspector.includes('Oxygen Consumption per Bionic Duplicant per Cycle')
  && !containsHan(relocalizedOpenInspector), relocalizedOpenInspector);

if (failures > 0) process.exit(1);
console.log('\nEnglish calculation-evidence presentation checks passed ✅');
