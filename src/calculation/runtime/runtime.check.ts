import {
  asUnit,
  fact,
  input,
  quantity,
  validateCalculationTrace,
  type TraceCoverage,
} from '../../explain/core';
import {
  CalculationProviderRegistry,
  CalculationRuntime,
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  calculationHash,
  buildBundleCoverageReport,
  buildBundleCoverageSnapshot,
  compareBundleCoverage,
  edgeEvidenceRef,
  resolvePortEvidence,
  createExplainedPort,
  type CalculationProvider,
  type ProcessIdentity,
} from './index';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

const identity: ProcessIdentity = Object.freeze({
  processId: 'test:linear',
  kind: 'building',
  entityId: 'TestBuilding',
  entityName: '测试建筑',
  unitLabel: '台',
});

function buildLinearBundle(
  config: Readonly<{ kgPerCycle: number }>,
  options: Readonly<{ providerId?: string; solverCoverage?: TraceCoverage }> = {},
) {
  const providerId = options.providerId ?? 'test-linear';
  const session = new CalculationSession(providerId);
  session.registerSource({ id: 'source.game', label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: 'source.unit', label: '单位换算', kind: 'model-rule' });
  session.registerMetric({ id: 'test.player-rate', label: '单位产量', unitId: 'kg/cycle/process', kind: 'fact' });
  session.registerMetric({ id: 'test.solver-rate', label: '求解器单位系数', unitId: 'g/second/process', kind: 'result' });
  session.registerMetric({ id: 'test.detached-score', label: '独立公开指标', unitId: 'scalar', kind: 'fact' });
  session.formulas.register({
    id: 'formula.test.solver-rate',
    metricId: 'test.solver-rate',
    expression: asUnit(input('test.player-rate'), 'g/second/process'),
    ruleSourceId: 'source.unit',
  });

  const playerValue = session.direct(
    'test.player-rate',
    quantity(config.kgPerCycle, session.semantics.units.get('kg/cycle/process')),
    'source.game',
  );
  const solverTrace = session.engine.evaluateFormula('formula.test.solver-rate', {
    values: {
      'test.player-rate': fact('test.player-rate', playerValue.exact, 'source.game'),
    },
    ...(options.solverCoverage ? { coverage: options.solverCoverage } : {}),
  });
  const solverCoefficient = session.fromTrace(solverTrace);
  const detachedScore = session.direct(
    'test.detached-score',
    quantity(42, session.semantics.units.get('scalar')),
    'source.game',
  );
  const port = createExplainedPort({
    portKey: 'main/output/TestMaterial/material',
    direction: 'output',
    materialId: 'TestMaterial',
    playerValue,
    solverCoefficient,
    session,
  });
  return new ProcessCalculationBundleBuilder({
    providerId,
    providerVersion: 1,
    fingerprint: calculationFingerprint({ providerId, identity, config }),
    normalizedConfig: config,
    session,
  })
    .metric(playerValue)
    .metric(solverCoefficient)
    .metric(detachedScore)
    .recipe('main', '测试配方', [port])
    .visiblePort(port)
    .build();
}

function buildTrackedDebtTestBundle(
  providerId: string,
  normalizedConfig: unknown = {},
  owner = 'calculation-provider/test-debt',
) {
  const session = new CalculationSession(providerId);
  const builder = new ProcessCalculationBundleBuilder({
    providerId,
    providerVersion: 1,
    fingerprint: calculationFingerprint({ providerId, identity, normalizedConfig }),
    normalizedConfig,
    session,
  });
  const ports = ([
    ['input', 'Input', 10],
    ['output', 'Output', 5],
  ] as const).map(([direction, materialId, rate]) => {
    const metricId = `test.debt.${direction}`;
    session.registerMetric({
      id: metricId,
      label: `${materialId} 未解释系数`,
      unitId: 'g/second/process',
      kind: 'result',
    });
    const coefficient = session.unexplained({
      key: metricId,
      exact: quantity(rate, session.semantics.units.get('g/second/process')),
      reasonCode: 'test-missing-formula',
      reasonLabel: '测试公式尚未补齐',
      owner,
      expiresAtPhase: 'P6',
    });
    const port = createExplainedPort({
      portKey: `main/${direction}/${materialId}/material`,
      direction,
      materialId,
      playerValue: coefficient,
      solverCoefficient: coefficient,
      session,
    });
    builder.metric(coefficient);
    builder.visiblePort(port);
    return port;
  });
  builder.recipe('main', '测试债务配方', ports);
  return builder.build();
}

const bundle = buildLinearBundle({ kgPerCycle: 60 });
const solverValue = bundle.visiblePorts[0]?.solverCoefficient.exact;
check('玩家语义量与求解器系数由同一 Bundle 提供', bundle.visiblePorts.length === 1
  && solverValue?.kind === 'quantity'
  && Math.abs(solverValue.value - 100) < 1e-9, solverValue);
check('公式证据可直接投影成文档', bundle.evidence.projectFormula('test.solver-rate')?.title === '求解器单位系数');
const formulaEvidence = bundle.evidence.evidence('test.solver-rate');
check('公式 Trace 可以完整回放', formulaEvidence.kind === 'formula'
  && validateCalculationTrace(formulaEvidence.trace, (bundle.evidence as CalculationSession).engine).length === 0);
check('固定事实使用 direct 证据而不是伪公式', bundle.evidence.evidence('test.player-rate').kind === 'direct');
let unrelatedPortValuesCaught = false;
try {
  const unrelated = new CalculationSession('test-unrelated-port-values');
  unrelated.registerSource({ id: 'source.game', label: '游戏数据', kind: 'game-data' });
  unrelated.registerMetric({ id: 'unrelated.player', label: '玩家数值', unitId: 'kg/cycle/process', kind: 'fact' });
  unrelated.registerMetric({ id: 'unrelated.solver', label: '求解系数', unitId: 'g/second/process', kind: 'fact' });
  const playerValue = unrelated.direct(
    'unrelated.player',
    quantity(60, unrelated.semantics.units.get('kg/cycle/process')),
    'source.game',
  );
  const solverCoefficient = unrelated.direct(
    'unrelated.solver',
    quantity(100, unrelated.semantics.units.get('g/second/process')),
    'source.game',
  );
  createExplainedPort({
    portKey: 'main/output/Unrelated/material',
    direction: 'output',
    materialId: 'Unrelated',
    playerValue,
    solverCoefficient,
    session: unrelated,
  });
} catch {
  unrelatedPortValuesCaught = true;
}
check('玩家值与求解系数不能来自两项互不关联的原生事实', unrelatedPortValuesCaught);
let incompatibleDisplayUnitCaught = false;
try {
  createExplainedPort({
    portKey: 'main/output/WrongDisplay/material',
    direction: 'output',
    materialId: 'WrongDisplay',
    playerValue: bundle.visiblePorts[0].playerValue,
    solverCoefficient: bundle.visiblePorts[0].solverCoefficient,
    display: { mode: 'coefficient', unitId: 'celsius' },
    session: bundle.evidence as CalculationSession,
  });
} catch {
  incompatibleDisplayUnitCaught = true;
}
check('端口展示单位必须与玩家数值维度一致', incompatibleDisplayUnitCaught);
let missingHeatRoleCaught = false;
try {
  createExplainedPort({
    portKey: 'main/output/Heat/heat',
    direction: 'output',
    materialId: 'Heat',
    playerValue: bundle.visiblePorts[0].playerValue,
    solverCoefficient: bundle.visiblePorts[0].solverCoefficient,
    session: bundle.evidence as CalculationSession,
  });
} catch {
  missingHeatRoleCaught = true;
}
check('Heat 端口必须显式声明 heat 角色', missingHeatRoleCaught);
let crossDimensionRatioCaught = false;
try {
  createExplainedPort({
    portKey: 'main/output/Heat/heat',
    direction: 'output',
    materialId: 'Heat',
    role: 'heat',
    playerValue: bundle.visiblePorts[0].playerValue,
    solverCoefficient: bundle.visiblePorts[0].solverCoefficient,
    display: { mode: 'normalized-ratio', unitId: 'kDTU/second/process' },
    session: bundle.evidence as CalculationSession,
  });
} catch {
  crossDimensionRatioCaught = true;
}
check('跨量纲端口不能声明无单位组成比例', crossDimensionRatioCaught);
const portRef = edgeEvidenceRef({
  nodeId: 'node:test',
  providerId: bundle.providerId,
  providerVersion: bundle.providerVersion,
  portKey: bundle.visiblePorts[0].portKey,
});
check('稳定边引用可以直接解析到端口原生证据', resolvePortEvidence(bundle, portRef).ok);
const stalePortRef = resolvePortEvidence(bundle, { ...portRef, providerVersion: 2 });
check('Provider 版本变化会把旧引用标为 stale', !stalePortRef.ok && stalePortRef.state === 'stale');
check('稳定指纹与对象属性顺序无关', calculationFingerprint({ b: 2, a: 1 }) === calculationFingerprint({ a: 1, b: 2 }));
check('紧凑审查摘要与对象属性顺序无关',
  calculationHash({ b: 2, a: 1 }) === calculationHash({ a: 1, b: 2 })
  && calculationHash({ a: 1, b: 2 }).length === 16);

const provider: CalculationProvider<Readonly<{ kgPerCycle: number }>> = {
  id: 'test-linear',
  version: 1,
  manifest: {
    label: '线性测试',
    owner: 'calculation-provider/test-linear',
    maturity: 'native',
    evidencePolicy: { mode: 'native-only' },
  },
  normalize: (raw) => ({ kgPerCycle: Number((raw as { kgPerCycle?: unknown })?.kgPerCycle ?? 0) }),
  evaluate: (context) => buildLinearBundle(context.config),
  scenarios: () => Object.freeze([
    Object.freeze({ scenarioId: 'default', label: '默认', config: Object.freeze({ kgPerCycle: 60 }) }),
  ]),
};
const registry = new CalculationProviderRegistry();
registry.register(provider);
const evaluated = registry.evaluate('test-linear', {
  identity,
  config: { kgPerCycle: '60' },
  gameDataVersion: 'test',
  activeRecipeIds: ['main'],
});
check('Registry 显式按 Provider ID 求值并校验返回身份', evaluated.providerId === 'test-linear'
  && evaluated.providerVersion === 1);

const runtime = new CalculationRuntime(registry);
const runtimeContext = {
  identity,
  config: { kgPerCycle: 60 },
  gameDataVersion: 'test',
  activeRecipeIds: ['main'],
} as const;
const cachedA = runtime.evaluate('test-linear', runtimeContext);
const cachedB = runtime.evaluate('test-linear', runtimeContext);
check('相同模型输入复用运行时 Bundle', cachedA === cachedB && runtime.size === 1);

const trackedDebt = buildTrackedDebtTestBundle('test-tracked-debt');
check('部分迁移债务必须作为显式 unexplained 进入 Bundle', trackedDebt.visiblePorts.length === 2
  && trackedDebt.evidence.allEvidence().every((item) => item.kind === 'unexplained')
  && trackedDebt.evidence.allEvidence().every((item) => item.coverage.level === 'missing'));
const nativeCoverage = buildBundleCoverageReport([{ processId: identity.processId, scenarioId: 'default', bundle }]);
const debtCoverage = buildBundleCoverageReport([{ processId: identity.processId, scenarioId: 'default', bundle: trackedDebt }]);
check('Bundle 覆盖率按稳定端口角色和未挂载公开指标统计且不重复端口证据', nativeCoverage.total === 3
  && nativeCoverage.full === 3
  && nativeCoverage.entries.filter((entry) => entry.subject.kind === 'port').length === 2
  && nativeCoverage.entries.some((entry) => entry.subject.kind === 'metric'
    && entry.subject.metricKey === 'test.detached-score')
  && !nativeCoverage.entries.some((entry) => entry.subject.kind === 'metric'
    && (entry.subject.metricKey === 'test.player-rate' || entry.subject.metricKey === 'test.solver-rate')));
check('覆盖门禁能发现原生端口被未解释债务替代', compareBundleCoverage(nativeCoverage, debtCoverage).length > 0);
const debtSnapshot = buildBundleCoverageSnapshot(debtCoverage);
check('紧凑覆盖快照包含稳定指纹和债务原因统计',
  debtSnapshot.fingerprint.length > 0
  && debtSnapshot.schemaVersion === 2
  && debtSnapshot.providers[0]?.portSubjects === 4
  && debtSnapshot.providers[0]?.metricSubjects === 0
  && debtSnapshot.providers[0]?.unexplainedByReason['test-missing-formula'] === 4,
  debtSnapshot);

let duplicateCaught = false;
try {
  registry.register(provider);
} catch {
  duplicateCaught = true;
}
check('重复 Provider 注册立即失败', duplicateCaught);

let invalidManifestCaught = false;
try {
  new CalculationProviderRegistry().register({
    ...provider,
    id: 'test-invalid-manifest',
    manifest: {
      label: '错误声明',
      owner: 'calculation-provider/test-invalid-manifest',
      maturity: 'native',
      evidencePolicy: {
        mode: 'tracked-debt',
        expiresAtPhase: 'P6',
        allowedReasonCodes: ['unexpected'],
      },
    },
  });
} catch {
  invalidManifestCaught = true;
}
check('Provider 成熟度与债务政策矛盾时禁止注册', invalidManifestCaught);

const nonIdempotentProvider: CalculationProvider<Readonly<{ value: number }>> = {
  ...provider,
  id: 'test-non-idempotent-normalize',
  normalize: (raw) => ({ value: Number((raw as { value?: unknown })?.value ?? 0) + 1 }) as Readonly<{ value: number }>,
  evaluate: (context) => buildLinearBundle({ kgPerCycle: context.config.value }, {
    providerId: 'test-non-idempotent-normalize',
  }),
  scenarios: () => Object.freeze([]),
};
let nonIdempotentCaught = false;
try {
  const normalizationRegistry = new CalculationProviderRegistry();
  normalizationRegistry.register(nonIdempotentProvider);
  normalizationRegistry.evaluate('test-non-idempotent-normalize', { ...runtimeContext, config: { value: 1 } });
} catch {
  nonIdempotentCaught = true;
}
check('Provider normalize 必须幂等，避免场景与运行时产生不同缓存身份', nonIdempotentCaught);

const adapterFormulaProvider: CalculationProvider<Readonly<{ kgPerCycle: number }>> = {
  id: 'test-native-adapter-formula',
  version: 1,
  manifest: {
    label: '错误公式覆盖测试',
    owner: 'calculation-provider/test-native-adapter-formula',
    maturity: 'native',
    evidencePolicy: { mode: 'native-only' },
  },
  normalize: (raw) => ({ kgPerCycle: Number((raw as { kgPerCycle?: unknown })?.kgPerCycle ?? 0) }),
  evaluate: (context) => buildLinearBundle(context.config, {
    providerId: 'test-native-adapter-formula',
    solverCoverage: {
      level: 'partial',
      mode: 'adapter',
      missingMetricIds: ['test.player-rate'],
    },
  }),
  scenarios: () => Object.freeze([]),
};
let adapterFormulaCaught = false;
try {
  const adapterFormulaRegistry = new CalculationProviderRegistry();
  adapterFormulaRegistry.register(adapterFormulaProvider);
  adapterFormulaRegistry.evaluate('test-native-adapter-formula', runtimeContext);
} catch {
  adapterFormulaCaught = true;
}
check('native Provider 不能用 adapter 覆盖的公式绕过债务政策', adapterFormulaCaught);

const nativeDebtProvider: CalculationProvider<Readonly<Record<string, never>>> = {
  id: 'test-native-debt',
  version: 1,
  manifest: {
    label: '原生债务测试',
    owner: 'calculation-provider/test-native-debt',
    maturity: 'native',
    evidencePolicy: { mode: 'native-only' },
  },
  normalize: () => Object.freeze({}),
  evaluate: (context) => buildTrackedDebtTestBundle(
    'test-native-debt',
    context.config,
    'calculation-provider/test-native-debt',
  ),
  scenarios: () => Object.freeze([]),
};
let nativeDebtCaught = false;
let nativeDebtRuntimeCaught = false;
try {
  const debtRegistry = new CalculationProviderRegistry();
  debtRegistry.register(nativeDebtProvider);
  debtRegistry.evaluate('test-native-debt', { ...runtimeContext, config: {} });
} catch {
  nativeDebtCaught = true;
}
try {
  const debtRegistry = new CalculationProviderRegistry();
  debtRegistry.register(nativeDebtProvider);
  new CalculationRuntime(debtRegistry).evaluate('test-native-debt', { ...runtimeContext, config: {} });
} catch {
  nativeDebtRuntimeCaught = true;
}
check('native-only Provider 在 Registry 与缓存 Runtime 都不得产生隐藏 unexplained',
  nativeDebtCaught && nativeDebtRuntimeCaught);

const trackedDebtProvider: CalculationProvider<Readonly<Record<string, never>>> = {
  id: 'test-tracked-debt-provider',
  version: 1,
  manifest: {
    label: '显式债务测试',
    owner: 'calculation-provider/test-tracked-debt-provider',
    maturity: 'partial',
    evidencePolicy: {
      mode: 'tracked-debt',
      expiresAtPhase: 'P6',
      allowedReasonCodes: ['test-missing-formula'],
    },
  },
  normalize: () => Object.freeze({}),
  evaluate: (context) => buildTrackedDebtTestBundle(
    'test-tracked-debt-provider',
    context.config,
    'calculation-provider/test-tracked-debt-provider',
  ),
  scenarios: () => Object.freeze([]),
};
let trackedDebtAccepted = false;
try {
  const debtRegistry = new CalculationProviderRegistry();
  debtRegistry.register(trackedDebtProvider);
  const evaluatedDebt = debtRegistry.evaluate('test-tracked-debt-provider', { ...runtimeContext, config: {} });
  trackedDebtAccepted = evaluatedDebt.evidence.allEvidence().every((item) => item.kind === 'unexplained');
} catch {
  trackedDebtAccepted = false;
}
check('partial Provider 仍可通过 manifest 精确登记 tracked-debt', trackedDebtAccepted);

// Ensure a raw fact binding remains usable by Provider authors who do not need nested traces.
const binding = fact('test.player-rate', bundle.metrics['test.player-rate'].exact, 'source.game');
check('现有 ExplainEngine fact 绑定可被新运行时复用', binding.kind === 'fact');

if (failures > 0) process.exit(1);
console.log('\n统一 Calculation Provider 运行时检查全部通过 ✅');
