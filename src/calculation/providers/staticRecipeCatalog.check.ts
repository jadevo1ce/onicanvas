import { recipes } from '../../data/database';
import {
  CATEGORY_INPUT_MEMBERS,
  isAbstractCategoryInputId,
} from '../../data/materialCategoryModel';
import {
  processById,
  processes,
  type ProcPort,
  type Process,
} from '../../data/processes';
import { CALCULATION_PROVIDER_ID_SET } from './ids';
import { catalogProviderConfig, processIdentity } from './processConfig';
import { staticRecipeCalculationProvider } from './staticRecipe';
import {
  STATIC_RECIPE_DERIVED_PORT_KEYS,
  STATIC_RECIPE_DERIVED_PORT_KEY_SET,
  STATIC_RECIPE_PROCESS_IDS,
  STATIC_RECIPE_PROCESS_ID_SET,
} from './staticRecipeCatalog';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number): boolean {
  return Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(left), Math.abs(right));
}

const allStaticIds = [...processById.values()]
  .filter((process) => process.calculation.providerId === 'static-recipe')
  .map((process) => process.id)
  .sort();
const reviewedIds = [...STATIC_RECIPE_PROCESS_IDS].sort();

check('含兼容旧存档的 static-recipe 绑定与显式审查清单完全一致',
  JSON.stringify(allStaticIds) === JSON.stringify(reviewedIds), {
    missingFromCatalog: reviewedIds.filter((id) => !allStaticIds.includes(id)),
    unreviewedBindings: allStaticIds.filter((id) => !STATIC_RECIPE_PROCESS_ID_SET.has(id)),
  });
check('43 个静态过程均经过逐项审查', reviewedIds.length === 43, reviewedIds.length);
check('每个目录过程都有已注册的显式 Provider 绑定', [...processById.values()].every((process) => (
  !!process.calculation.providerId
  && CALCULATION_PROVIDER_ID_SET.has(process.calculation.providerId)
  && !!process.calculation.variantId
)), [...processById.values()]
  .filter((process) => !CALCULATION_PROVIDER_ID_SET.has(process.calculation.providerId))
  .map((process) => process.id));

const electrobankIds = [
  'b:ElectrobankCharger#0',
  'b:SmallElectrobankDischarger#0',
  'b:LargeElectrobankDischarger#0',
];
check('移动电源三过程不在 static-recipe 审查边界', electrobankIds.every((id) => (
  processById.get(id)?.calculation.providerId === 'electrobank'
  && !STATIC_RECIPE_PROCESS_ID_SET.has(id)
)));

type RawPort = Readonly<{ materialId: string; rate: number; temperatureC?: number }>;

function rawPortMatches(raw: RawPort | undefined, actual: ProcPort): boolean {
  if (!raw || !near(raw.rate, actual.rate)) return false;
  const materialMatches = raw.materialId === actual.materialId
    || (isAbstractCategoryInputId(raw.materialId)
      && CATEGORY_INPUT_MEMBERS[raw.materialId].includes(actual.materialId));
  if (!materialMatches) return false;
  if (actual.temperatureC == null) return raw.temperatureC == null;
  return raw.temperatureC != null && near(raw.temperatureC, actual.temperatureC);
}

function portKey(process: Process, direction: 'input' | 'output', port: ProcPort, index: number): string {
  return `${process.id}/${direction}/${port.materialId}/${index}`;
}

const unclassifiedPorts: string[] = [];
const observedDerived = new Set<string>();
for (const process of [...processById.values()].filter((candidate) => STATIC_RECIPE_PROCESS_ID_SET.has(candidate.id))) {
  if (process.id === 'b:ReefGenerator#power') {
    if (process.inputs.length > 0 || process.outputs.length > 0) {
      unclassifiedPorts.push(`${process.id}: expected no material ports`);
    }
    continue;
  }
  const converterIndex = Number(process.id.match(/#(\d+)/)?.[1]);
  const recipe = recipes.find((candidate) => candidate.id === process.entityId);
  const converter = recipe?.converters?.[converterIndex];
  const rawInputs = (converter?.inputs ?? []).filter((port: RawPort) => port.materialId !== 'Power');
  const rawOutputs = (converter?.outputs ?? []).filter((port: RawPort) => port.materialId !== 'Power');
  const inspect = (ports: readonly ProcPort[], rawPorts: readonly RawPort[], direction: 'input' | 'output') => {
    ports.forEach((actual, index) => {
      const key = portKey(process, direction, actual, index);
      if (rawPortMatches(rawPorts[index], actual)) return;
      if (STATIC_RECIPE_DERIVED_PORT_KEY_SET.has(key)) observedDerived.add(key);
      else unclassifiedPorts.push(key);
    });
  };
  inspect(process.inputs, rawInputs, 'input');
  inspect(process.outputs, rawOutputs, 'output');
}

check('静态端口只能来自同位原始转换器端口或显式派生清单',
  unclassifiedPorts.length === 0,
  unclassifiedPorts);
check('显式派生端口清单没有失效或漂移', STATIC_RECIPE_DERIVED_PORT_KEYS.every((key) => observedDerived.has(key)), {
  expected: STATIC_RECIPE_DERIVED_PORT_KEYS,
  observed: [...observedDerived],
});

const heatSink = processById.get('b:MassiveHeatSink#0');
if (!heatSink) {
  check('反熵热量中和器存在', false);
} else {
  const bundle = staticRecipeCalculationProvider.evaluate({
    identity: processIdentity(heatSink),
    config: catalogProviderConfig(heatSink),
    gameDataVersion: 'builtin',
    activeRecipeIds: [heatSink.id],
  });
  const heat = bundle.visiblePorts.find((port) => port.direction === 'input' && port.materialId === 'Heat');
  const evidence = heat ? bundle.evidence.evidence(heat.solverCoefficient.evidenceKey) : undefined;
  check('反熵 80 kDTU/s 由自身热量与环境热量公式生成',
    evidence?.kind === 'formula'
    && evidence.trace.result.kind === 'quantity'
    && near(evidence.trace.result.value, 80),
  evidence?.kind);
}

let rejected = false;
try {
  staticRecipeCalculationProvider.normalize({
    process: {
      identity: {
        processId: 'b:Unreviewed#0',
        kind: 'building',
        entityId: 'Unreviewed',
        entityName: '未审查过程',
        unitLabel: '台',
      },
      inputs: [],
      outputs: [],
      continuous: true,
    },
    nodeData: { kind: 'process', processId: 'b:Unreviewed#0', recipeIds: ['b:Unreviewed#0'] },
    critterId: 'Unreviewed',
  });
} catch {
  rejected = true;
}
check('static-recipe Provider 自身拒绝未审查过程', rejected);

if (failures > 0) process.exit(1);
console.log('\n静态配方审查边界检查全部通过 ✅');
