import {
  flowDisplayValue,
  flowToGs,
  flowUnitOf,
  flowUnitWordForLocale,
  iconUrl,
  nameOf,
} from '../../data/database';
import { flowSourceRational, flowToGsWithSource } from '../../data/flowSource';
import {
  isRocketProcessId,
  isRocketTravelMaterialId,
  rocketEngineIdFromProcessId,
  rocketEngineIdFromTravelMaterialId,
  rocketProcessId,
  rocketTravelMaterialId,
} from '../../data/rocketIdentity';
import { asUnit, convertQuantity, divideUnits, fact, input, quantity, sameDimension } from '../../explain/core';
import { edgeDisplaySpec } from '../../explain/integration/edgeDisplayUnit';
import { localizeUnitSymbol } from '../../explain/presentationLocalization';
import { normalizedRatioBasisForMaterial } from '../integration/edgeDisplayPolicy';
import { replaySourceQuantity } from '../integration/sourceFormula';
import { CalculationSession } from '../runtime';
import { assertCanonicalRocketTravelRate, playerFlowUnitId, projectPlayerFlowValue, solverFlowUnitId } from './playerFlow';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
}
function throws(action: () => unknown): boolean {
  try { action(); return false; } catch { return true; }
}
const near = (left: number, right: number) => Math.abs(left - right) <= 1e-12 * Math.max(1, Math.abs(left), Math.abs(right));

const materialId = rocketTravelMaterialId('CO2Engine');
check('rocket engine and engine travel identities round-trip independently',
  rocketEngineIdFromProcessId(rocketProcessId('CO2Engine')) === 'CO2Engine'
    && rocketEngineIdFromTravelMaterialId(materialId) === 'CO2Engine'
    && rocketTravelMaterialId('HydrogenEngineCluster') !== materialId
    && !isRocketProcessId(materialId) && !isRocketTravelMaterialId('CarbonDioxide'));
check('empty, malformed and path-like identities are rejected',
  !isRocketTravelMaterialId('RocketTravel:') && !isRocketTravelMaterialId('RocketTravel:a/b')
    && !isRocketProcessId('rocket:') && !isRocketProcessId(undefined)
    && throws(() => rocketTravelMaterialId('')) && throws(() => rocketProcessId('../engine')));
check('travel is an explicit distance resource with a real asset and localized unit',
  flowUnitOf(materialId) === 'distance'
    && flowUnitWordForLocale(materialId, 'zh-CN') === '星图格'
    && flowUnitWordForLocale(materialId, 'en') === 'hex'
    && nameOf(materialId) !== materialId
    && iconUrl(materialId) === '/oni-icons/ui/starmap/hex.png');

const boundary = flowToGsWithSource(materialId, 3);
check('3 hex/cycle uses 0.005 hex/s, without the mass channel factor of 1000',
  boundary.value === 0.005 && boundary.source.unit === 'distance'
    && boundary.exactValue?.numerator === '1' && boundary.exactValue.denominator === '200'
    && flowDisplayValue(materialId, boundary.value) === 3
    && flowToGs('Water', 3) === 5, boundary);
check('distance source replay rejects a different engine or a forged mass unit',
  flowSourceRational(rocketTravelMaterialId('HydrogenEngineCluster'), boundary.value, boundary.source) == null
    && flowSourceRational(materialId, boundary.value, { ...boundary.source, unit: 'kg' }) == null);
const spec = edgeDisplaySpec(materialId);
check('edge display preserves distance dimension and native per-second conversion',
  spec?.dimension.distance === 1 && spec.dimension.mass == null
    && spec.exactValue(0.005) === 3 && spec.symbol.includes('艘'));

const session = new CalculationSession('rocket-unit-check');
const units = session.semantics.units;
const nativeUnit = units.get(solverFlowUnitId(materialId));
const speedUnit = units.get('hex/cycle/process');
const derivedNative = divideUnits(divideUnits(units.get('hex'), units.get('second')), units.get('process-instance'));
check('declared hex/s matches the independently derived distance/time/process unit',
  sameDimension(nativeUnit.dimension, derivedNative.dimension)
    && nativeUnit.exactScale?.numerator === '600' && nativeUnit.exactScale.denominator === '1'
    && near(convertQuantity(quantity(0.005, nativeUnit), speedUnit).value, 3));
check('distance cannot be converted into mass, counts or a bare scalar',
  throws(() => convertQuantity(quantity(1, units.get('hex')), units.get('kg')))
    && !sameDimension(units.get('hex').dimension, units.get('critter').dimension)
    && !sameDimension(units.get('hex').dimension, units.get('scalar').dimension)
    && normalizedRatioBasisForMaterial(materialId) == null);
check('LP projection accepts only native hex/s coefficients for rocket travel',
  !throws(() => assertCanonicalRocketTravelRate(materialId, quantity(0.005, nativeUnit)))
    && throws(() => assertCanonicalRocketTravelRate(materialId, quantity(3, speedUnit)))
    && throws(() => assertCanonicalRocketTravelRate(materialId, quantity(5, units.get('g/second/process')))));

session.registerSource({ id: 'speed-source', label: 'Source speed', kind: 'game-data' });
session.registerMetric({ id: 'source-speed', label: 'Cruise speed', unitId: speedUnit.id, kind: 'fact' });
session.registerMetric({ id: 'native-rate', label: 'Native distance rate', unitId: nativeUnit.id, kind: 'result' });
session.formulas.register({
  id: 'native-rate-formula', metricId: 'native-rate', outputUnitId: nativeUnit.id,
  expression: asUnit(input('source-speed'), nativeUnit.id), ruleSourceId: 'speed-source',
});
const solverCoefficient = session.fromTrace(session.engine.evaluateFormula('native-rate-formula', {
  values: { 'source-speed': fact('source-speed', quantity(3, speedUnit), 'speed-source') },
}));
const player = projectPlayerFlowValue({ session, key: 'player-rate', label: 'Travel per cycle', materialId, unitLabel: '艘', solverCoefficient });
const nativeReplay = replaySourceQuantity(solverCoefficient, session);
const playerReplay = replaySourceQuantity(player, session);
check('Provider conversion replays 3 → 1/200 → 3 with declared exact unit scales',
  nativeReplay?.value.numerator === '1' && nativeReplay.value.denominator === '200'
    && playerReplay?.value.numerator === '3' && playerReplay.value.denominator === '1'
    && player.exact.kind === 'quantity' && near(player.exact.value, 3), { nativeReplay, playerReplay });
check('Provider and legacy display units localize as rocket distance rather than items',
  localizeUnitSymbol(playerFlowUnitId(materialId, '艘'), '星图格/周期·艘', 'en') === 'hex/cycle·rocket'
    && localizeUnitSymbol('hex/second/process', '星图格/s·单位过程', 'en') === 'hex/s·process');

if (failures > 0) process.exit(1);
console.log('\nRocket distance units and evidence checks passed.');
