import { critters, isBabyCritter, nameOf } from '../../data/database';
import { eggMassKg } from '../../data/itemUnitModel';
import { processById, type Process } from '../../data/processes';
import {
  constant,
  derived,
  divide,
  fact,
  input,
  multiply,
  nearest,
  quantity,
  subtract,
  type CalculationBinding,
  type Expression,
} from '../../explain/core';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculatedQuantity,
  type CalculationProvider,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
  type ProviderScenario,
} from '../runtime';

export const EGG_TRANSFORM_CALCULATION_PROVIDER_ID = 'egg-transform';
export const EGG_TRANSFORM_CALCULATION_PROVIDER_VERSION = 1;

const OWNER = 'calculation-provider/egg-transform';
const DEBT_EXPIRY = 'P6';
const SOURCE_GAME = 'egg-transform.source.game-data';
const SOURCE_RULE = 'egg-transform.source.normalized-flow-rule';

export type EggTransformCalculationProviderConfig = Readonly<{
  processId: string;
}>;

export type EggTransformDebtEntry = Readonly<{
  processId: string;
  outputIndex: number;
  reasonCode: string;
  reasonLabel: string;
}>;

/**
 * Exact, reviewable exception list. It is intentionally empty for the current
 * catalog: every port maps to egg mass, shell fraction or a drop.
 * A future unmatched port must be added here before it can become unexplained.
 */
export const EGG_TRANSFORM_EXPLANATION_DEBT_MANIFEST: readonly EggTransformDebtEntry[] = Object.freeze([]);

export type EggTransformOutputCalculation =
  | Readonly<{ kind: 'raw-egg'; shellFraction: number }>
  | Readonly<{ kind: 'shell'; shellFraction: number }>
  | Readonly<{ kind: 'death-drop'; dropMassKg: number; eggMassKg: number }>
  | Readonly<{ kind: 'unexplained'; debt: EggTransformDebtEntry }>;

export type EggTransformCalculationRecord = Readonly<{
  processId: string;
  label: string;
  mode: 'natural-deactivation' | 'hatch-and-cull';
  eggId: string;
  eggName: string;
  critterName: string;
  eggMassKg: number;
  shellFraction: number;
  input: Readonly<{ materialId: string; rate: number }>;
  outputs: readonly Readonly<{
    materialId: string;
    rate: number;
    calculation: EggTransformOutputCalculation;
  }>[];
}>;

type CritterRecord = Record<string, any>;

type EvidenceContext = Readonly<{
  session: CalculationSession;
  builder: ProcessCalculationBundleBuilder;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function processIdFromRaw(raw: Record<string, unknown>): string | undefined {
  if (typeof raw.processId === 'string') return raw.processId;
  if (isRecord(raw.process)) {
    if (typeof raw.process.id === 'string') return raw.process.id;
    if (isRecord(raw.process.identity) && typeof raw.process.identity.processId === 'string') {
      return raw.process.identity.processId;
    }
  }
  if (isRecord(raw.nodeData) && typeof raw.nodeData.processId === 'string') return raw.nodeData.processId;
  return undefined;
}

function eggTransformProcess(processId: string): Process {
  const process = processById.get(processId);
  if (!process || process.calculation.providerId !== EGG_TRANSFORM_CALCULATION_PROVIDER_ID) {
    throw new Error('Egg transform Provider requires a registered egg conversion process');
  }
  return process;
}

export function normalizeEggTransformProviderConfig(rawConfig: unknown): EggTransformCalculationProviderConfig {
  if (!isRecord(rawConfig)) throw new Error('Egg transform Provider requires an object config');
  const processId = processIdFromRaw(rawConfig);
  if (!processId) throw new Error('Egg transform Provider requires a process identity');
  eggTransformProcess(processId);
  return Object.freeze({ processId });
}

function debtFor(processId: string, outputIndex: number): EggTransformDebtEntry | undefined {
  return EGG_TRANSFORM_EXPLANATION_DEBT_MANIFEST.find((entry) => (
    entry.processId === processId && entry.outputIndex === outputIndex
  ));
}

function critterForEgg(eggId: string): CritterRecord {
  const critter = (critters as CritterRecord[]).find((candidate) => (
    !isBabyCritter(candidate) && candidate.eggId === eggId
  ));
  if (!critter) throw new Error('Egg transform Provider cannot resolve the egg species');
  return critter;
}

function positiveDrops(critter: CritterRecord): readonly Readonly<{ id: string; amount: number }>[] {
  return Object.freeze(((critter.drops ?? []) as CritterRecord[])
    .filter((drop) => typeof drop?.id === 'string' && Number(drop.amount) > 0)
    .map((drop) => Object.freeze({ id: String(drop.id), amount: Number(drop.amount) })));
}

/** Immutable projection of the same egg/critter facts used by the catalog. */
export function currentEggTransformCalculation(processId: string): EggTransformCalculationRecord {
  const process = eggTransformProcess(processId);
  const mode = process.id.startsWith('deact:')
    ? 'natural-deactivation' as const
    : process.id.startsWith('cull:')
      ? 'hatch-and-cull' as const
      : undefined;
  if (!mode) throw new Error('Unknown egg transform process family');
  if (process.inputs.length !== 1) throw new Error('Egg transform process must have exactly one egg input');
  const source = process.inputs[0];
  const eggId = source.materialId;
  const critter = critterForEgg(eggId);
  const authoritativeEggMassKg = eggMassKg(eggId);
  if (!(authoritativeEggMassKg && authoritativeEggMassKg > 0)) {
    throw new Error('Egg transform Provider requires a positive authoritative egg mass');
  }
  if (Number(critter.eggMassKg) !== authoritativeEggMassKg) {
    throw new Error('Egg mass sources disagree for the selected species');
  }
  const shellFraction = Number(critter.eggShellRatio ?? 0);
  if (!Number.isFinite(shellFraction) || shellFraction < 0 || shellFraction > 1) {
    throw new Error('Egg shell fraction must be between zero and one');
  }
  const drops = positiveDrops(critter);
  const usedDrops = new Set<number>();
  const outputs = process.outputs.map((port, outputIndex) => {
    let calculation: EggTransformOutputCalculation | undefined;
    if (mode === 'natural-deactivation' && port.materialId === 'RawEgg') {
      calculation = Object.freeze({ kind: 'raw-egg', shellFraction });
    } else if (port.materialId === 'EggShell') {
      calculation = Object.freeze({ kind: 'shell', shellFraction });
    } else if (mode === 'hatch-and-cull') {
      const dropIndex = drops.findIndex((drop, index) => (
        !usedDrops.has(index) && drop.id === port.materialId
      ));
      if (dropIndex >= 0) {
        usedDrops.add(dropIndex);
        calculation = Object.freeze({
          kind: 'death-drop',
          dropMassKg: drops[dropIndex].amount,
          eggMassKg: authoritativeEggMassKg,
        });
      }
    }
    if (!calculation) {
      const debt = debtFor(process.id, outputIndex);
      if (!debt) {
        throw new Error('Egg transform output has no formula and is absent from the explanation debt manifest');
      }
      calculation = Object.freeze({ kind: 'unexplained', debt });
    }
    return Object.freeze({ materialId: port.materialId, rate: port.rate, calculation });
  });

  return Object.freeze({
    processId: process.id,
    label: process.name,
    mode,
    eggId,
    eggName: nameOf(eggId),
    critterName: String(critter.name ?? nameOf(eggId)),
    eggMassKg: authoritativeEggMassKg,
    shellFraction,
    input: Object.freeze({ materialId: source.materialId, rate: source.rate }),
    outputs: Object.freeze(outputs),
  });
}

function registerSemantics(session: CalculationSession): void {
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_RULE, label: '蛋转化的归一化质量流规则', kind: 'model-rule' });
}

function directMetric(
  context: EvidenceContext,
  key: string,
  label: string,
  unitId: string,
  value: number,
  sourceId: string,
): CalculatedQuantity {
  context.session.registerMetric({ id: key, label, unitId, kind: 'fact' });
  const calculated = context.session.direct(
    key,
    quantity(value, context.session.semantics.units.get(unitId)),
    sourceId,
  );
  context.builder.metric(calculated);
  return calculated;
}

function bindingFor(context: EvidenceContext, calculated: CalculatedQuantity): CalculationBinding {
  const evidence = context.session.evidence(calculated.evidenceKey);
  if (evidence.kind === 'formula') return derived(evidence.trace);
  if (evidence.kind === 'direct') return fact(evidence.metricId, evidence.exact, evidence.sourceId);
  throw new Error('Egg transform native formula cannot depend on migration debt');
}

function formulaMetric(
  context: EvidenceContext,
  key: string,
  label: string,
  expression: Expression,
  bindings: Readonly<Record<string, CalculationBinding>>,
): CalculatedQuantity {
  context.session.registerMetric({ id: key, label, unitId: 'g/second/process', kind: 'result' });
  context.session.formulas.register({
    id: `formula.${key}`,
    metricId: key,
    expression,
    outputUnitId: 'g/second/process',
    displayRounding: nearest(9, '求解系数保留九位小数'),
    ruleSourceId: SOURCE_RULE,
  });
  const calculated = context.session.fromTrace(context.session.engine.evaluateFormula(`formula.${key}`, {
    values: bindings,
  }));
  context.builder.metric(calculated);
  return calculated;
}

function unexplainedMetric(
  context: EvidenceContext,
  key: string,
  label: string,
  rate: number,
  debt: EggTransformDebtEntry,
): CalculatedQuantity {
  context.session.registerMetric({ id: key, label, unitId: 'g/second/process', kind: 'result' });
  const calculated = context.session.unexplained({
    key,
    exact: quantity(rate, context.session.semantics.units.get('g/second/process')),
    reasonCode: debt.reasonCode,
    reasonLabel: debt.reasonLabel,
    owner: OWNER,
    expiresAtPhase: DEBT_EXPIRY,
  });
  context.builder.metric(calculated);
  return calculated;
}

function assertNear(label: string, calculated: CalculatedQuantity, expected: number): void {
  const actual = calculated.exact.kind === 'quantity' ? calculated.exact.value : undefined;
  const scale = Math.max(1, Math.abs(actual ?? 0), Math.abs(expected));
  if (actual == null || Math.abs(actual - expected) > 1e-9 * scale) {
    throw new Error(`Egg transform evidence parity failed for ${label}`);
  }
}

function outputSolverCoefficient(
  context: EvidenceContext,
  record: EggTransformCalculationRecord,
  output: EggTransformCalculationRecord['outputs'][number],
  outputIndex: number,
  normalizedInput: CalculatedQuantity,
  eggMass: CalculatedQuantity,
  shellFraction: CalculatedQuantity,
): CalculatedQuantity {
  const key = `egg-transform.output.${outputIndex}.solver`;
  const label = `${nameOf(output.materialId)}质量流系数`;
  const baseBindings: Record<string, CalculationBinding> = {
    [normalizedInput.key]: bindingFor(context, normalizedInput),
  };
  let calculated: CalculatedQuantity;
  if (output.calculation.kind === 'raw-egg') {
    baseBindings[shellFraction.key] = bindingFor(context, shellFraction);
    calculated = formulaMetric(
      context,
      key,
      label,
      multiply(
        input(normalizedInput.key),
        subtract(
          constant(quantity(1, context.session.semantics.units.get('scalar'))),
          input(shellFraction.key),
        ),
      ),
      baseBindings,
    );
  } else if (output.calculation.kind === 'shell') {
    baseBindings[shellFraction.key] = bindingFor(context, shellFraction);
    calculated = formulaMetric(
      context,
      key,
      label,
      multiply(input(normalizedInput.key), input(shellFraction.key)),
      baseBindings,
    );
  } else if (output.calculation.kind === 'death-drop') {
    const dropKey = `egg-transform.output.${outputIndex}.drop-mass`;
    const dropMass = directMetric(
      context,
      dropKey,
      `${record.critterName}每只死亡掉落的${nameOf(output.materialId)}质量`,
      'kg',
      output.calculation.dropMassKg,
      SOURCE_GAME,
    );
    baseBindings[dropMass.key] = bindingFor(context, dropMass);
    baseBindings[eggMass.key] = bindingFor(context, eggMass);
    calculated = formulaMetric(
      context,
      key,
      label,
      multiply(
        input(normalizedInput.key),
        divide(input(dropMass.key), input(eggMass.key)),
      ),
      baseBindings,
    );
  } else {
    calculated = unexplainedMetric(
      context,
      key,
      label,
      output.rate,
      output.calculation.debt,
    );
  }
  assertNear(`${record.mode}/${outputIndex}`, calculated, output.rate);
  return calculated;
}

function evaluateEggTransform(
  context: ProcessCalculationContext<EggTransformCalculationProviderConfig>,
): ProcessCalculationBundle {
  const process = eggTransformProcess(context.config.processId);
  if (context.identity.processId !== process.id) {
    throw new Error('Egg transform Provider identity does not match the selected process');
  }
  const record = currentEggTransformCalculation(process.id);
  const session = new CalculationSession(EGG_TRANSFORM_CALCULATION_PROVIDER_ID);
  registerSemantics(session);
  const builder = new ProcessCalculationBundleBuilder({
    providerId: EGG_TRANSFORM_CALCULATION_PROVIDER_ID,
    providerVersion: EGG_TRANSFORM_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: EGG_TRANSFORM_CALCULATION_PROVIDER_ID,
      providerVersion: EGG_TRANSFORM_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      processId: process.id,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });
  const evidenceContext: EvidenceContext = Object.freeze({ session, builder });

  const normalizedInput = directMetric(
    evidenceContext,
    'egg-transform.input.solver',
    '归一化蛋输入质量流',
    'g/second/process',
    record.input.rate,
    SOURCE_RULE,
  );
  const eggMass = directMetric(
    evidenceContext,
    'egg-transform.fact.egg-mass',
    `${record.eggName}单枚质量`,
    'kg',
    record.eggMassKg,
    SOURCE_GAME,
  );
  const shellFraction = directMetric(
    evidenceContext,
    'egg-transform.fact.shell-fraction',
    `${record.eggName}失活后的蛋壳质量占比`,
    'scalar',
    record.shellFraction,
    SOURCE_GAME,
  );
  const explainedPorts = [createExplainedPort({
    portKey: `egg-transform/input/${record.input.materialId}/material/0`,
    direction: 'input',
    materialId: record.input.materialId,
    playerValue: normalizedInput,
    solverCoefficient: normalizedInput,
    display: {
      mode: 'normalized-ratio',
      unitId: 'g/second/process',
    },
    session,
  })];

  record.outputs.forEach((output, outputIndex) => {
    const solverCoefficient = outputSolverCoefficient(
      evidenceContext,
      record,
      output,
      outputIndex,
      normalizedInput,
      eggMass,
      shellFraction,
    );
    explainedPorts.push(createExplainedPort({
      portKey: `egg-transform/output/${output.materialId}/material/${outputIndex}`,
      direction: 'output',
      materialId: output.materialId,
      playerValue: solverCoefficient,
      solverCoefficient,
      display: {
        mode: 'normalized-ratio',
        unitId: 'g/second/process',
      },
      session,
    }));
  });

  explainedPorts.forEach((port) => builder.visiblePort(port));
  builder.recipe('egg-transform-current-rule', record.label, explainedPorts);
  const debts = session.allEvidence().filter((evidence) => evidence.kind === 'unexplained');
  if (debts.length > 0) {
    builder.diagnostic({
      level: 'warning',
      code: 'egg-transform-explanation-debt',
      message: `${debts.length} 项蛋转化数值已登记为待迁移机制。`,
      evidenceKey: debts[0]?.key,
    });
  }
  builder.diagnostic({
    level: 'info',
    code: 'egg-transform-port-evidence-summary',
    message: `当前蛋转化账本 ${explainedPorts.length} 个端口，全部使用同一归一化关系系数。`,
  });
  return builder.build();
}

function providerScenarios(
  identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<EggTransformCalculationProviderConfig>[] {
  const config = isRecord(baseConfig) && processIdFromRaw(baseConfig)
    ? normalizeEggTransformProviderConfig(baseConfig)
    : normalizeEggTransformProviderConfig({ processId: identity.processId });
  return Object.freeze([
    Object.freeze({ scenarioId: 'catalog-rule', label: '目录蛋转化规则', config }),
  ]);
}

const debtReasonCodes = Object.freeze([
  ...new Set(EGG_TRANSFORM_EXPLANATION_DEBT_MANIFEST.map((entry) => entry.reasonCode)),
]);

export const eggTransformCalculationProvider: CalculationProvider<EggTransformCalculationProviderConfig> = Object.freeze({
  id: EGG_TRANSFORM_CALCULATION_PROVIDER_ID,
  version: EGG_TRANSFORM_CALCULATION_PROVIDER_VERSION,
  manifest: EGG_TRANSFORM_EXPLANATION_DEBT_MANIFEST.length === 0
    ? Object.freeze({
        label: '蛋自然失活与孵化屠宰',
        owner: OWNER,
        maturity: 'native' as const,
        evidencePolicy: Object.freeze({ mode: 'native-only' as const }),
      })
    : Object.freeze({
        label: '蛋自然失活与孵化屠宰',
        owner: OWNER,
        maturity: 'partial' as const,
        evidencePolicy: Object.freeze({
          mode: 'tracked-debt' as const,
          expiresAtPhase: DEBT_EXPIRY,
          allowedReasonCodes: debtReasonCodes,
        }),
      }),
  normalize: normalizeEggTransformProviderConfig,
  evaluate: evaluateEggTransform,
  scenarios: providerScenarios,
});
