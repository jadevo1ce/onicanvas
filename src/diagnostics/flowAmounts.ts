import {
  compareRational, rationalFromNumber, type SourceRational,
} from '../explain/core/rational';
import { runtimeT } from '../i18n/runtime';
import { detailRate, flowToGsWithSource, flowUnitLabel } from '../units/flowPresentation';

/** A display value is never evidence for a flow equation. Avoid changing
 * a nonzero rate to zero just because the canvas normally shows two digits. */
export function rateLabel(id: string | undefined, value: number) {
  const shown = detailRate(id,value);
  return shown == null
    ? runtimeT('diagnostics','overview.small','超出显示精度')
    : String(shown)+' '+flowUnitLabel(id);
}

/** An editable threshold has to survive the actual unit conversion. Round
 * a proposed supply up and a delivery down. Check both the authored value
 * and its Number projection. These are local bounds, never a new solution. */
export function editableBound(id: string | undefined, native: number, exact: SourceRational | undefined,
    direction: 'supply' | 'demand', sourced?: SourceRational) {
  const shown = detailRate(id,native);
  if (!id || !exact || shown == null || shown < 0 || !Number.isFinite(native)) return;
  if (!native) return exact.numerator === '0' ? {label:rateLabel(id,0), input:'0', rounded:false} : undefined;
  const sense = direction === 'supply' ? 1 : -1;
  const unit = flowUnitLabel(id);
  // Exponential notation lets tiny and large amounts use the same checks.
  // Try the compact value first, then its neighbour on the safe side.
  const digits = 7;
  const [coefficient,exponent] = shown.toExponential(digits-1).split('e');
  const ticks = Number(coefficient.replace('.',''));
  for (const offset of [0,sense]) {
    const trial = Number((ticks+offset)+'e'+(Number(exponent)-digits+1));
    if (!Number.isFinite(trial) || trial <= 0) continue;
    const entered = flowToGsWithSource(id,trial,String(trial));
    if (!Number.isFinite(entered.value) || entered.value <= 0 || sense*(entered.value-native) < 0) continue;
    const input = entered.exactValue ?? rationalFromNumber(entered.value);
    const cmp = input && compareRational(input,(entered.exactValue && sourced) ?? exact);
    if (cmp == null || sense*cmp < 0) continue;
    return {label:String(trial)+' '+unit, input:String(trial), rounded:cmp !== 0};
  }
}
