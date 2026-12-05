// 统一间歇泉 Provider 回归：node --import tsx src/calculation/providers/geyser.check.ts
import {
  geyserPorts,
  geysers,
  type GeyserPorts,
} from '../../data/database';
import { convertQuantity, type Quantity } from '../../explain/core';
import type { ExplainedPort, ProcessIdentity } from '../runtime';
import {
  GEYSER_CALCULATION_PROVIDER_ID,
  GEYSER_CALCULATION_PROVIDER_VERSION,
  currentGeyserCalculation,
  geyserCalculationProvider,
  normalizeGeyserProviderConfig,
  type GeyserCalculationProviderConfig,
} from './geyser';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number, epsilon = 1e-8): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= epsilon * scale;
}

function identity(geyser: Record<string, any>): ProcessIdentity {
  return Object.freeze({
    processId: `g:${geyser.id}`,
    kind: 'geyser',
    entityId: `geyser/${geyser.id}`,
    entityName: geyser.name,
    unitLabel: '个',
  });
}

function rateOf(port: ExplainedPort): number {
  const value = port.solverCoefficient.exact;
  if (value.kind !== 'quantity') throw new Error(`${port.portKey} unexpectedly has an unknown coefficient`);
  const unitId = port.materialId === 'Power'
    ? 'watt/process'
    : port.materialId === 'Heat'
      ? 'kDTU/second/process'
      : 'g/second/process';
  const target = value.unit.id === unitId
    ? value.unit
    : {
        id: unitId,
        symbol: unitId,
        dimension: value.unit.dimension,
        scale: unitId === 'g/second/process' ? 0.6 : 1,
      };
  return convertQuantity(value as Quantity, target).value;
}

function assertPortParity(
  geyser: Record<string, any>,
  config: GeyserCalculationProviderConfig,
  expected: GeyserPorts,
): readonly string[] {
  const bundle = geyserCalculationProvider.evaluate({
    identity: identity(geyser),
    config,
    gameDataVersion: 'builtin-test',
    activeRecipeIds: [`g:${geyser.id}`],
  });
  const expectedRows = [
    ...expected.inputs.map((port, index) => ({ ...port, direction: 'input' as const, index })),
    ...expected.outputs.map((port, index) => ({ ...port, direction: 'output' as const, index })),
  ];
  if (bundle.visiblePorts.length !== expectedRows.length) {
    return [`port-count:${bundle.visiblePorts.length}!=${expectedRows.length}`];
  }
  const issues: string[] = [];
  expectedRows.forEach((expectedPort, index) => {
    const actual = bundle.visiblePorts[index];
    if (!actual) {
      issues.push(`missing:${expectedPort.direction}/${expectedPort.materialId}`);
      return;
    }
    if (actual.direction !== expectedPort.direction || actual.materialId !== expectedPort.materialId) {
      issues.push(`identity:${actual.direction}/${actual.materialId}!=${expectedPort.direction}/${expectedPort.materialId}`);
    }
    const actualRate = rateOf(actual);
    if (!near(actualRate, expectedPort.rate)) issues.push(`rate:${actualRate}!=${expectedPort.rate}`);
  });
  return issues;
}

check('Provider ID 与版本稳定',
  geyserCalculationProvider.id === GEYSER_CALCULATION_PROVIDER_ID
  && geyserCalculationProvider.version === GEYSER_CALCULATION_PROVIDER_VERSION
  && GEYSER_CALCULATION_PROVIDER_VERSION >= 1);

const normalizedCatalog = normalizeGeyserProviderConfig({
  process: { identity: { entityId: 'geyser/steam' } },
  nodeData: { geyser: { mode: 'quick', tuners: 2 } },
});
check('目录快照可直接归一化为领域配置',
  normalizedCatalog.geyserId === 'steam'
  && normalizedCatalog.geyser.mode === 'quick'
  && normalizedCatalog.geyser.tuners === 2,
  normalizedCatalog);

const allIssues: string[] = [];
let evaluatedScenarios = 0;
for (const geyser of geysers as Record<string, any>[]) {
  const base = { geyserId: geyser.id, geyser: {} };
  const scenarios = geyserCalculationProvider.scenarios(identity(geyser), base);
  if (scenarios.length === 0) allIssues.push(`${geyser.id}/missing-scenarios`);
  for (const scenario of scenarios) {
    evaluatedScenarios += 1;
    const expected = geyserPorts(geyser, scenario.config.geyser);
    const issues = assertPortParity(geyser, scenario.config, expected);
    allIssues.push(...issues.map((issue) => `${geyser.id}/${scenario.scenarioId}/${issue}`));
  }
}
check('全部间歇泉与主要 quick/game/调谐场景逐端口对拍',
  allIssues.length === 0 && evaluatedScenarios >= 190,
  { evaluatedScenarios, issues: allIssues.slice(0, 12) });

const steam = (geysers as Record<string, any>[]).find((geyser) => geyser.id === 'steam')!;
const steamScenario = geyserCalculationProvider.scenarios(identity(steam), { geyserId: 'steam', geyser: {} })
  .find((scenario) => scenario.scenarioId === 'game-peak')!;
const steamBundle = geyserCalculationProvider.evaluate({
  identity: identity(steam),
  config: steamScenario.config,
  gameDataVersion: 'builtin-test',
  activeRecipeIds: ['g:steam'],
});
const steamOutput = steamBundle.visiblePorts.find((port) => port.direction === 'output')!;
const steamEvidence = steamBundle.evidence.evidence(steamOutput.playerValue.evidenceKey);
const steamDocument = steamBundle.evidence.projectFormula(steamOutput.playerValue.evidenceKey);
check('动态端口使用原生公式而非固定配方',
  steamEvidence.kind === 'formula'
  && steamDocument?.coverage.level === 'full'
  && steamDocument.steps.length >= 6,
  { evidence: steamEvidence.kind, steps: steamDocument?.steps.length });
check('完整链路包含峰值、喷发占比、活跃占比、调谐和质量分配', (() => {
  const titles = steamDocument?.steps.map((step) => step.title) ?? [];
  const facts = steamDocument?.facts.map((item) => item.label) ?? [];
  const all = [...titles, ...facts].join('|');
  return ['喷发峰值', '喷发时间占比', '全年活跃时间占比', '地质调谐产量倍率', '质量分配系数']
    .every((label) => all.includes(label));
})(), {
  steps: steamDocument?.steps.map((step) => step.title),
  facts: steamDocument?.facts.map((factItem) => factItem.label),
});

const averageConfig = normalizeGeyserProviderConfig({
  geyserId: 'steam',
  geyser: {
    mode: 'game',
    gameRateMode: 'average',
    gameAverageRateGs: 1500,
    eruptionPeriodSec: 437,
    eruptionDurationSec: 315,
    activePeriodCycles: 139.6,
    activeDurationCycles: 84.4,
    tuners: 1,
  },
});
const averageBundle = geyserCalculationProvider.evaluate({
  identity: identity(steam),
  config: averageConfig,
  gameDataVersion: 'builtin-test',
  activeRecipeIds: ['g:steam'],
});
check('游戏面板平均值模式保留平均输入并叠加调谐',
  near(rateOf(averageBundle.visiblePorts.find((port) => port.direction === 'output')!), 1800));

const hotWater = (geysers as Record<string, any>[]).find((geyser) => geyser.id === 'hot_water')!;
const tunedRecord = currentGeyserCalculation('hot_water', { mode: 'quick', tuners: 1 });
const tunedBundle = geyserCalculationProvider.evaluate({
  identity: identity(hotWater),
  config: tunedRecord.config,
  gameDataVersion: 'builtin-test',
  activeRecipeIds: ['g:hot_water'],
});
const tunedOutput = tunedBundle.visiblePorts.find((port) => port.direction === 'output')!;
const tunedInput = tunedBundle.visiblePorts.find((port) => port.direction === 'input')!;
check('调谐触发相变后仍按真实质量端口和耗材系数投影',
  tunedOutput.materialId === 'Steam'
  && near(rateOf(tunedOutput), 3600)
  && tunedInput.materialId === 'BleachStone'
  && near(rateOf(tunedInput), 25),
  tunedBundle.visiblePorts.map((port) => `${port.direction}/${port.materialId}/${rateOf(port)}`));
check('动态间歇泉所有实际端口均为 formula，无遗漏伪增覆盖',
  tunedBundle.visiblePorts.every((port) => tunedBundle.evidence.evidence(port.playerValue.evidenceKey).kind === 'formula')
  && tunedBundle.diagnostics.every((diagnostic) => diagnostic.code !== 'geyser-unmigrated-port-family'));

const fixed = (geysers as Record<string, any>[]).find((geyser) => geyser.id === 'UnderwaterVent')!;
const fixedConfig = normalizeGeyserProviderConfig({ geyserId: fixed.id, geyser: {} });
const fixedBundle = geyserCalculationProvider.evaluate({
  identity: identity(fixed),
  config: fixedConfig,
  gameDataVersion: 'builtin-test',
  activeRecipeIds: [`g:${fixed.id}`],
});
check('游戏固定设施保留 direct 原始系数并用公式投影玩家单位',
  fixedBundle.visiblePorts.length === geyserPorts(fixed).inputs.length + geyserPorts(fixed).outputs.length
  && fixedBundle.visiblePorts.every((port) => (
    fixedBundle.evidence.evidence(port.solverCoefficient.evidenceKey).kind === 'direct'
    && fixedBundle.evidence.evidence(port.playerValue.evidenceKey).kind === 'formula'
    && port.playerValue.exact.kind === 'quantity'
    && port.playerValue.exact.unit.symbol.endsWith('·个')
  )),
  fixedBundle.visiblePorts.map((port) => `${port.direction}/${port.materialId}`));

const visibleLabels = [
  ...(steamDocument?.steps.map((step) => step.title) ?? []),
  ...(steamDocument?.facts.map((factItem) => factItem.label) ?? []),
];
check('玩家可见术语不泄漏内部间歇泉 ID',
  visibleLabels.every((label) => !label.includes('steam') && !label.includes('geyser.')),
  visibleLabels);

if (failures > 0) process.exit(1);
console.log(`\n间歇泉 Provider 检查全部通过 ✅（${evaluatedScenarios} 个场景）`);
