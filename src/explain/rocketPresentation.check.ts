import { rocketCalculationProviderForEngine } from '../calculation/providers/rocket';
import type { ProcessIdentity } from '../calculation/runtime';
import { rocketProcessId } from '../data/rocketIdentity';
import { calculationDocumentToMarkdown, formatCalculationValue } from './core';
import { containsHan, localizeUnitSymbol } from './presentationLocalization';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const expectedUnits: ReadonlyArray<readonly [string, string, string]> = [
  ['rocket-count', '个', 'items'],
  ['rocket-count/cycle', '个/周期', 'items/cycle'],
  ['rocket-count/hex', '个/星图格', 'items/hex'],
  ['rocket-kg/hex', 'kg/星图格', 'kg/hex'],
  ['rocket-height-cell', '建筑格', 'tiles'],
  ['rocket-internal-distance', '内部推进单位', 'internal propulsion units'],
  ['rocket-internal/hex', '内部推进单位/星图格', 'internal propulsion units/hex'],
  ['rocket-kg/internal-distance', 'kg/内部推进单位', 'kg/internal propulsion unit'],
  ['rocket-count/internal-distance', '个/内部推进单位', 'items/internal propulsion unit'],
  ['rocket-kg/count', 'kg账本量/个', 'kg ledger/item'],
];
check('all rocket-specific units have semantic English symbols', expectedUnits.every(([id, symbol, english]) =>
  localizeUnitSymbol(id, symbol, 'en') === english));
check('Chinese formula units remain unchanged', expectedUnits.every(([id, symbol]) =>
  localizeUnitSymbol(id, symbol, 'zh-CN') === symbol));
check('derived composite and historical rocket symbols also translate completely',
  localizeUnitSymbol('derived-rocket-unit', 'kg账本量/内部推进单位·建筑格·星图格/周期·艘', 'en')
    === 'kg ledger/internal propulsion units·tiles·hex/cycle·rocket');

// These three snapshots cover mass, radbolts, robot databanks, and liquid oxidizer
// without evaluating every process or every rocket configuration in the catalog.
const seenUnitIds = new Set<string>();
const leaks: string[] = [];
let documents = 0;
for (const [engineId, scenarioId] of [
  ['CO2Engine', 'complete'], ['HEPEngine', 'robot'], ['KeroseneEngineClusterSmall', 'liquid-oxygen'],
] as const) {
  const identity: ProcessIdentity = {
    processId: rocketProcessId(engineId), entityId: engineId, entityName: engineId, kind: 'rocket', unitLabel: '艘',
  };
  const provider = rocketCalculationProviderForEngine(engineId);
  const scenario = provider.scenarios(identity).find((item) => item.scenarioId === scenarioId)!;
  const bundle = provider.evaluate({ identity, config: scenario.config,
    activeRecipeIds: [identity.processId], gameDataVersion: '744825-presentation-check' });
  for (const metric of Object.values(bundle.metrics)) {
    if (metric.exact.kind === 'quantity') seenUnitIds.add(metric.exact.unit.id);
  }
  for (const evidence of bundle.evidence.allEvidence()) {
    const visible = evidence.kind === 'direct'
      ? formatCalculationValue(evidence.display, { locale: 'en' })
      : evidence.kind === 'formula'
        ? calculationDocumentToMarkdown(bundle.evidence.projectFormula(evidence.key)!, { locale: 'en' })
        : '';
    if (evidence.kind === 'formula') documents++;
    if (containsHan(visible)) leaks.push(`${engineId}/${evidence.key}: ${visible}`);
  }
}
check('representative native rocket snapshots exercise every custom unit',
  expectedUnits.every(([id]) => seenUnitIds.has(id)), expectedUnits.map(([id]) => id).filter((id) => !seenUnitIds.has(id)));
check(`${documents} native rocket formula documents and all direct values are Han-free in English`,
  documents > 0 && leaks.length === 0, leaks.slice(0, 3));

if (failures > 0) process.exitCode = 1;
else console.log('\nRocket formula presentation checks passed.');
