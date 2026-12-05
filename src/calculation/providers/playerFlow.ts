import { flowToGs, flowUnitLabel, flowUnitOf, flowUnitWord } from '../../data/database';
import { isRocketTravelMaterialId } from '../../data/rocketIdentity';
import {
  asUnit,
  applyRounding,
  convertQuantity,
  derived,
  fact,
  input,
  nearest,
  quantity,
  sameDimension,
  unknownValue,
  type CalculationBinding,
  type CalculationValue,
  type Quantity,
  type RoundingRule,
  type UnitDefinition,
} from '../../explain/core';
import {
  type CalculatedQuantity,
  type CalculationSession,
  type NativeCalculationEvidence,
} from '../runtime';

const SOURCE_PLAYER_UNIT = 'calculation.source.player-flow-unit';

export function solverFlowUnitId(materialId: string): string {
  if (isRocketTravelMaterialId(materialId)) return 'hex/second/process';
  if (materialId === 'Power') return 'watt/process';
  if (materialId === 'Heat') return 'kDTU/second/process';
  return 'g/second/process';
}

/** Distance uses actual hex/s; reject a count/mass proxy before numeric LP projection. */
export function assertCanonicalRocketTravelRate(materialId: string, value: Quantity): void {
  if (!isRocketTravelMaterialId(materialId)) return;
  if (value.unit.scale !== 600
    || !sameDimension(value.unit.dimension, { distance: 1, time: -1, instance: -1 })) {
    throw new Error(`Rocket travel coefficient ${materialId} must use hex/s per process`);
  }
}

function normalizedUnitLabel(unitLabel?: string): string {
  const normalized = unitLabel?.trim();
  return normalized || '单位过程';
}

export function playerFlowUnitId(materialId: string, unitLabel?: string, scaleBasis?: 'service-visits-per-cycle'): string {
  return `player-flow/${materialId}/cycle/${encodeURIComponent(normalizedUnitLabel(unitLabel))}${scaleBasis ? `/${scaleBasis}` : ''}`;
}

function playerDigits(materialId: string): number {
  if (materialId === 'Urchin' || materialId === 'SelfChargingElectrobank') return 4;
  const kind = flowUnitOf(materialId);
  if (kind === 'kcal') return 0;
  if (kind === 'growth') return 1;
  return 2;
}

export function playerFlowRounding(materialId: string): RoundingRule {
  const digits = playerDigits(materialId);
  return nearest(digits, digits === 0 ? '边标签取整数' : `边标签保留 ${digits} 位小数`);
}

/** Material-aware edge unit whose exact scale is the inverse of flowToGs. */
export function registerPlayerFlowUnit(
  session: CalculationSession,
  materialId: string,
  unitLabel?: string,
  scaleBasis?: 'service-visits-per-cycle',
): UnitDefinition {
  const label = normalizedUnitLabel(unitLabel);
  const id = playerFlowUnitId(materialId, label, scaleBasis);
  if (session.semantics.units.has(id)) return session.semantics.units.get(id);
  const solverUnit = session.semantics.units.get(solverFlowUnitId(materialId));
  const solverRateForOneDisplayUnit = flowToGs(materialId, 1);
  if (!(solverRateForOneDisplayUnit > 0) || !Number.isFinite(solverRateForOneDisplayUnit)) {
    throw new Error(`Cannot construct player edge unit for ${materialId}`);
  }
  return session.semantics.units.register({
    id,
    symbol: scaleBasis === 'service-visits-per-cycle'
      ? `${flowUnitWord(materialId)}/人次`
      : `${flowUnitLabel(materialId)}·${label}`,
    dimension: solverUnit.dimension,
    scale: solverUnit.scale * solverRateForOneDisplayUnit,
    ...(isRocketTravelMaterialId(materialId) ? { exactScale: { numerator: '1', denominator: '1' } } : {}),
  });
}

function bindingFor(
  evidence: NativeCalculationEvidence,
): CalculationBinding | undefined {
  if (evidence.kind === 'formula') return derived(evidence.trace);
  if (evidence.kind === 'direct') return fact(evidence.metricId, evidence.exact, evidence.sourceId);
  return undefined;
}

function convertValue(value: CalculationValue, target: UnitDefinition): CalculationValue {
  return value.kind === 'quantity'
    ? convertQuantity(value, target)
    : unknownValue(target.id, value.reason);
}

function roundedPlayerValue(value: CalculationValue, materialId: string, target: UnitDefinition): CalculationValue {
  if (value.kind !== 'quantity') return value;
  const rounded = applyRounding(value.value, playerFlowRounding(materialId));
  return quantity(Object.is(rounded, -0) ? 0 : rounded, target);
}

/**
 * Projects a canonical solver coefficient into the exact unit printed on a
 * material edge. Native evidence stays replayable; migration debt stays debt.
 */
export function projectPlayerFlowValue(args: Readonly<{
  session: CalculationSession;
  key: string;
  label: string;
  materialId: string;
  unitLabel?: string;
  scaleBasis?: 'service-visits-per-cycle';
  solverCoefficient: CalculatedQuantity;
}>): CalculatedQuantity {
  const { session, key, label, materialId, unitLabel, scaleBasis, solverCoefficient } = args;
  const target = registerPlayerFlowUnit(session, materialId, unitLabel, scaleBasis);
  const sourceEvidence = session.evidence(solverCoefficient.evidenceKey);
  const convertedExact = convertValue(solverCoefficient.exact, target);
  const convertedDisplay = roundedPlayerValue(convertedExact, materialId, target);
  const binding = bindingFor(sourceEvidence);

  if (binding) {
    if (!session.semantics.units.has(target.id)) throw new Error(`Missing player flow unit: ${target.id}`);
    if (!session.semantics.hasSource(SOURCE_PLAYER_UNIT)) {
      session.registerSource({ id: SOURCE_PLAYER_UNIT, label: '画布边单位换算', kind: 'model-processing' });
    }
    session.registerMetric({ id: key, label, unitId: target.id, kind: 'result' });
    const formulaId = `formula.${key}`;
    session.formulas.register({
      id: formulaId,
      metricId: key,
      expression: asUnit(input(binding.metricId), target.id),
      outputUnitId: target.id,
      displayRounding: playerFlowRounding(materialId),
      ruleSourceId: SOURCE_PLAYER_UNIT,
    });
    return session.fromTrace(session.engine.evaluateFormula(formulaId, {
      values: { [binding.metricId]: binding },
    }));
  }

  if (sourceEvidence.kind === 'unexplained') {
    return session.unexplained({
      key,
      exact: convertedExact,
      display: convertedDisplay,
      reasonCode: sourceEvidence.reasonCode,
      reasonLabel: sourceEvidence.reasonLabel,
      owner: sourceEvidence.owner,
      expiresAtPhase: sourceEvidence.expiresAtPhase,
    });
  }
  if (sourceEvidence.kind === 'solver') {
    return session.solver(key, convertedExact, sourceEvidence.ref, convertedDisplay, sourceEvidence.coverage);
  }
  throw new Error(`Unsupported player flow evidence for ${materialId}`);
}

export function quantityNumber(value: CalculationValue): number | undefined {
  return value.kind === 'quantity' ? value.value : undefined;
}

export function quantityInPlayerUnit(
  session: CalculationSession,
  materialId: string,
  value: Quantity,
  unitLabel?: string,
  scaleBasis?: 'service-visits-per-cycle',
): Quantity {
  return convertQuantity(value, registerPlayerFlowUnit(session, materialId, unitLabel, scaleBasis));
}
