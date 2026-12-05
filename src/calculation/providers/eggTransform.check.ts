// 蛋转化统一 Provider 回归：node --import tsx src/calculation/providers/eggTransform.check.ts
import { processById, type Process } from '../../data/processes';
import {
  CalculationProviderRegistry,
  type ExplainedPort,
  type ProcessCalculationBundle,
} from '../runtime';
import { catalogProviderConfig, processIdentity } from './processConfig';
import {
  EGG_TRANSFORM_CALCULATION_PROVIDER_ID,
  EGG_TRANSFORM_CALCULATION_PROVIDER_VERSION,
  EGG_TRANSFORM_EXPLANATION_DEBT_MANIFEST,
  currentEggTransformCalculation,
  eggTransformCalculationProvider,
  normalizeEggTransformProviderConfig,
} from './eggTransform';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

function numberOf(port: ExplainedPort): number | undefined {
  return port.solverCoefficient.exact.kind === 'quantity'
    ? port.solverCoefficient.exact.value
    : undefined;
}

function parityIssues(
  process: Process,
  bundle: ProcessCalculationBundle,
): readonly string[] {
  const expected = [
    ...process.inputs.map((port, index) => ({ ...port, index, direction: 'input' as const })),
    ...process.outputs.map((port, index) => ({ ...port, index, direction: 'output' as const })),
  ];
  const issues: string[] = [];
  if (expected.length !== bundle.visiblePorts.length) {
    issues.push(`port-count:${bundle.visiblePorts.length}!=${expected.length}`);
  }
  expected.forEach((row, index) => {
    const actual = bundle.visiblePorts[index];
    if (!actual) {
      issues.push(`missing:${row.direction}/${row.materialId}`);
      return;
    }
    if (actual.direction !== row.direction || actual.materialId !== row.materialId) {
      issues.push(`identity:${actual.direction}/${actual.materialId}!=${row.direction}/${row.materialId}`);
    }
    const value = numberOf(actual);
    if (value == null || !near(value, row.rate)) issues.push(`rate:${value}!=${row.rate}`);
    if (actual.playerValue !== actual.solverCoefficient
      || actual.playerValue.evidenceKey !== actual.solverCoefficient.evidenceKey) {
      issues.push(`split-player-solver:${row.direction}/${row.materialId}`);
    }
    if (actual.display.mode !== 'normalized-ratio') {
      issues.push(`display-mode:${actual.display.mode}`);
    }
    if (actual.display.unitId?.startsWith('player-flow/')) {
      issues.push(`fake-throughput-unit:${actual.display.unitId}`);
    }
    const evidence = bundle.evidence.evidence(actual.solverCoefficient.evidenceKey);
    const expectedKind = row.direction === 'input' ? 'direct' : 'formula';
    if (evidence.kind !== expectedKind) issues.push(`evidence:${evidence.kind}!=${expectedKind}`);
    if (evidence.coverage.level !== 'full' || evidence.coverage.mode !== 'native') {
      issues.push(`coverage:${evidence.coverage.level}/${evidence.coverage.mode}`);
    }
    if (evidence.kind === 'formula') {
      const document = bundle.evidence.projectFormula(actual.solverCoefficient.evidenceKey);
      if (!document || document.coverage.level !== 'full' || document.coverage.mode !== 'native') {
        issues.push(`document:${row.direction}/${row.materialId}`);
      }
      if (!document?.facts.some((fact) => fact.sourceLabel === '游戏数据')) {
        issues.push(`missing-game-fact:${row.materialId}`);
      }
    }
  });
  return issues.map((issue) => `${process.id}/${issue}`);
}

check('Provider ID、版本与原生证据策略稳定',
  eggTransformCalculationProvider.id === EGG_TRANSFORM_CALCULATION_PROVIDER_ID
  && eggTransformCalculationProvider.version === EGG_TRANSFORM_CALCULATION_PROVIDER_VERSION
  && EGG_TRANSFORM_CALCULATION_PROVIDER_VERSION >= 1
  && eggTransformCalculationProvider.manifest.maturity === 'native'
  && eggTransformCalculationProvider.manifest.evidencePolicy.mode === 'native-only');

const hatchCull = processById.get('cull:HatchEgg');
if (!hatchCull) throw new Error('Missing Hatch egg cull fixture');
const normalized = normalizeEggTransformProviderConfig(catalogProviderConfig(hatchCull));
check('目录快照可直接归一化为蛋转化配置', normalized.processId === hatchCull.id, normalized);

const processes = [...processById.values()]
  .filter((process) => process.calculation.providerId === EGG_TRANSFORM_CALCULATION_PROVIDER_ID)
  .sort((left, right) => left.id.localeCompare(right.id));
const naturalProcesses = processes.filter((process) => process.id.startsWith('deact:'));
const cullProcesses = processes.filter((process) => process.id.startsWith('cull:'));
const merpipEgg = 'SquirrelAquaticEgg';
const legacyNatural = naturalProcesses.filter((process) => process.id !== `deact:${merpipEgg}`);
const legacyCull = cullProcesses.filter((process) => process.id !== `cull:${merpipEgg}`);
check('目录保留 53 条原有自然失活及 53 条原有孵化屠宰，并各新增树鼠鱼卵一条',
  processes.length === 108 && legacyNatural.length === 53 && legacyCull.length === 53
  && naturalProcesses.some((process) => process.id === `deact:${merpipEgg}`)
  && cullProcesses.some((process) => process.id === `cull:${merpipEgg}`),
  { total: processes.length, natural: naturalProcesses.length, cull: cullProcesses.length });

const registry = new CalculationProviderRegistry();
registry.register(eggTransformCalculationProvider);
const issues: string[] = [];
const visibleLabels: string[] = [];
let evaluatedScenarios = 0;
let actualPorts = 0;
let inputDirectPorts = 0;
let outputFormulaPorts = 0;
let unexplainedEvidence = 0;

for (const process of processes) {
  const identity = processIdentity(process);
  const scenarios = eggTransformCalculationProvider.scenarios(identity, catalogProviderConfig(process));
  if (scenarios.length !== 1 || scenarios[0]?.scenarioId !== 'catalog-rule') {
    issues.push(`${process.id}/scenario-contract`);
  }
  for (const scenario of scenarios) {
    const bundle = registry.evaluate(EGG_TRANSFORM_CALCULATION_PROVIDER_ID, {
      identity,
      config: scenario.config,
      gameDataVersion: 'builtin-test',
      activeRecipeIds: [process.id],
    });
    issues.push(...parityIssues(process, bundle));
    evaluatedScenarios += 1;
    actualPorts += bundle.visiblePorts.length;
    for (const port of bundle.visiblePorts) {
      const evidence = bundle.evidence.evidence(port.solverCoefficient.evidenceKey);
      if (port.direction === 'input' && evidence.kind === 'direct') inputDirectPorts += 1;
      if (port.direction === 'output' && evidence.kind === 'formula') outputFormulaPorts += 1;
    }
    unexplainedEvidence += bundle.evidence.allEvidence().filter((evidence) => evidence.kind === 'unexplained').length;
    for (const evidence of bundle.evidence.allEvidence()) {
      if (evidence.kind !== 'formula') continue;
      const document = bundle.evidence.projectFormula(evidence.key);
      if (!document) continue;
      visibleLabels.push(document.title);
      visibleLabels.push(...document.steps.map((step) => step.title));
      visibleLabels.push(...document.facts.map((fact) => fact.label));
    }
  }
}

const expectedOutputPorts = processes.reduce((sum, process) => sum + process.outputs.length, 0);
check('全部目录过程的端口与目录求解系数逐值一致',
  issues.length === 0
  && evaluatedScenarios === processes.length
  && inputDirectPorts === processes.length
  && outputFormulaPorts === expectedOutputPorts,
  { evaluatedScenarios, actualPorts, inputDirectPorts, outputFormulaPorts, expectedOutputPorts, issues: issues.slice(0, 20) });
check('归一化关系没有伪装成每周期设施吞吐量',
  issues.every((issue) => !issue.includes('fake-throughput-unit') && !issue.includes('display-mode'))
  && processes.every((process) => process.unitLabel === ''),
  issues.filter((issue) => issue.includes('throughput') || issue.includes('display-mode')).slice(0, 20));
check('目录输出全部由公式生成，没有把旧端口数值批量伪装为 direct',
  outputFormulaPorts > inputDirectPorts && outputFormulaPorts === expectedOutputPorts,
  { inputDirectPorts, outputFormulaPorts });

check('所有蛋转换过程没有未知机制，债务清单与运行证据均为空',
  EGG_TRANSFORM_EXPLANATION_DEBT_MANIFEST.length === 0 && unexplainedEvidence === 0,
  { manifest: EGG_TRANSFORM_EXPLANATION_DEBT_MANIFEST, unexplainedEvidence });

for (const [id, expectedMasses] of [
  [`deact:${merpipEgg}`, { RawEgg: 1, EggShell: 1 }],
  [`cull:${merpipEgg}`, { FishMeat: 2, EggShell: 1 }],
] as const) {
  const rule = currentEggTransformCalculation(id);
  const process = processById.get(id)!;
  const bundle = registry.evaluate(EGG_TRANSFORM_CALCULATION_PROVIDER_ID, {
    identity: processIdentity(process),
    config: catalogProviderConfig(process),
    gameDataVersion: 'builtin-test',
    activeRecipeIds: [id],
  });
  const input = bundle.visiblePorts.find((port) => port.direction === 'input');
  const outputs = bundle.visiblePorts.filter((port) => port.direction === 'output');
  check(`树鼠鱼卵 ${rule.mode}：按一枚 2 kg 卵计算产物，壳比 50%`,
    rule.eggMassKg === 2 && rule.shellFraction === 0.5
    && input?.materialId === merpipEgg && numberOf(input) === 1
    && outputs.length === Object.keys(expectedMasses).length
    && Object.entries(expectedMasses).every(([materialId, kg]) => {
      const port = outputs.find((candidate) => candidate.materialId === materialId);
      return port != null && near((numberOf(port) ?? NaN) * rule.eggMassKg, kg);
    }), rule);
}

const hatchBundle = registry.evaluate(EGG_TRANSFORM_CALCULATION_PROVIDER_ID, {
  identity: processIdentity(hatchCull),
  config: catalogProviderConfig(hatchCull),
  gameDataVersion: 'builtin-test',
  activeRecipeIds: [hatchCull.id],
});
const meatPort = hatchBundle.visiblePorts.find((port) => port.direction === 'output' && port.materialId === 'Meat');
const meatDocument = meatPort
  ? hatchBundle.evidence.projectFormula(meatPort.solverCoefficient.evidenceKey)
  : undefined;
const meatTerms = [
  ...(meatDocument?.steps.map((step) => step.title) ?? []),
  ...(meatDocument?.facts.map((fact) => fact.label) ?? []),
].join('|');
check('孵化屠宰公式明确列出单枚蛋质量与每只死亡掉落量',
  !!meatDocument
  && meatTerms.includes('单枚质量')
  && meatTerms.includes('每只死亡掉落')
  && meatTerms.includes('归一化蛋输入质量流'),
  { steps: meatDocument?.steps.map((step) => step.title), facts: meatDocument?.facts.map((fact) => fact.label) });

const hatchDeactivation = processById.get('deact:HatchEgg');
if (!hatchDeactivation) throw new Error('Missing Hatch egg deactivation fixture');
const deactivationBundle = registry.evaluate(EGG_TRANSFORM_CALCULATION_PROVIDER_ID, {
  identity: processIdentity(hatchDeactivation),
  config: catalogProviderConfig(hatchDeactivation),
  gameDataVersion: 'builtin-test',
  activeRecipeIds: [hatchDeactivation.id],
});
const rawEggPort = deactivationBundle.visiblePorts.find((port) => port.materialId === 'RawEgg');
const rawEggDocument = rawEggPort
  ? deactivationBundle.evidence.projectFormula(rawEggPort.solverCoefficient.evidenceKey)
  : undefined;
check('自然失活公式以蛋壳质量占比计算生蛋余量',
  !!rawEggDocument
  && rawEggDocument.facts.some((fact) => fact.label.includes('蛋壳质量占比'))
  && rawEggDocument.steps.some((step) => step.title.includes('生蛋质量流系数')),
  rawEggDocument);

const crabCull = processById.get('cull:CrabEgg');
if (!crabCull) throw new Error('Missing Crab egg cull fixture');
const crabBundle = registry.evaluate(EGG_TRANSFORM_CALCULATION_PROVIDER_ID, {
  identity: processIdentity(crabCull),
  config: catalogProviderConfig(crabCull),
  gameDataVersion: 'builtin-test',
  activeRecipeIds: [crabCull.id],
});
check('多掉落物种保留两种死亡掉落与蛋壳三个公式输出',
  crabBundle.visiblePorts.filter((port) => port.direction === 'output').length === 3
  && crabBundle.visiblePorts.filter((port) => port.direction === 'output').every((port) => (
    crabBundle.evidence.evidence(port.solverCoefficient.evidenceKey).kind === 'formula'
  )),
  crabBundle.visiblePorts.map((port) => `${port.direction}/${port.materialId}`));

const noMeatCull = processById.get('cull:LightBugEgg');
if (!noMeatCull) throw new Error('Missing Light Bug cull fixture');
const noMeatRecord = currentEggTransformCalculation(noMeatCull.id);
check('无死亡掉落的物种只保留真实蛋壳输出，不虚构肉',
  noMeatRecord.outputs.length === 1
  && noMeatRecord.outputs[0]?.materialId === 'EggShell'
  && noMeatRecord.outputs[0]?.calculation.kind === 'shell',
  noMeatRecord.outputs);

const immutable = currentEggTransformCalculation(hatchCull.id);
check('Provider 使用的蛋转化记录不可变',
  Object.isFrozen(immutable)
  && Object.isFrozen(immutable.input)
  && Object.isFrozen(immutable.outputs)
  && immutable.outputs.every((output) => Object.isFrozen(output) && Object.isFrozen(output.calculation)));

check('玩家可见公式术语不泄漏 Provider、字段或蛋内部 ID',
  visibleLabels.length > 0
  && visibleLabels.every((label) => !label.includes('egg-transform.')
    && !label.includes('deact:')
    && !label.includes('cull:')
    && !label.includes('.data')),
  visibleLabels.filter((label) => label.includes('egg-transform.') || label.includes('deact:') || label.includes('cull:')).slice(0, 20));

console.log('\n蛋转化 Provider 覆盖统计');
console.log(JSON.stringify({
  processes: processes.length,
  naturalDeactivation: naturalProcesses.length,
  hatchAndCull: cullProcesses.length,
  scenarios: evaluatedScenarios,
  actualPorts,
  inputDirectPorts,
  outputFormulaPorts,
  explicitUnexplainedEvidence: unexplainedEvidence,
}, null, 2));

if (failures > 0) process.exit(1);
console.log('\n蛋转化 Provider 专项检查全部通过 ✅');
