import { strictExecution as rattleOnly, flowEnabled as flowKernelEnabled } from 'rattle-flow-engine';
import * as canonical from '../data/database';
import { flowSourceRational, flowToGsWithSource as canonicalSource, hasAuthoredFlowSource } from '../data/flowSource';
import { activeLocale } from '../i18n';
import type { FlowValueSource } from '../types';
import { DEFAULT_UNIT_PREFERENCES, getUnitPreferences, type UnitPreferences } from './preferences';
import { presentationNumber, unitPresentation } from './presentation';

function projection(materialId?: string, prefs = getUnitPreferences()) {
  return unitPresentation(canonical.flowUnitLabel(materialId), prefs);
}

/** Exact native-rate conversion for both display and editing; no rounded display value feeds the model. */
export function flowDisplayValue(materialId: string | undefined, rate: number): number {
  const prefs = getUnitPreferences();
  if (prefs.time === 'cycle' && (materialId !== 'Heat' || prefs.heat === 'MDTU')) return canonical.flowDisplayValue(materialId, rate);
  const one = canonical.flowToGs(materialId, 1);
  return presentationNumber(rate / one * projection(materialId).factor);
}

export function flowToGs(materialId: string | undefined, value: number): number {
  return canonical.flowToGs(materialId, value / projection(materialId).factor);
}

/** The chart normally rounds rates for space. An editable legacy pin or
 * diagnostic should never present a small nonzero value as a zero. */
export function detailRate(materialId: string | undefined, rate: number): number | undefined {
  if (!Number.isFinite(rate)) return;
  if (rate === 0) return 0;
  const scale = flowToGs(materialId,1);
  if (!(scale > 0) || !Number.isFinite(scale)) return;
  const amount = rate / scale;
  if (!amount || !Number.isFinite(amount)) return;
  const short = presentationNumber(amount);
  return Number.isFinite(short) && short !== 0 ? short : amount;
}

export function flowToGsWithSource(materialId: string, value: number, rawDisplayValue?: string) {
  const prefs = getUnitPreferences();
  const draft = flowKernelEnabled && rawDisplayValue != null
    ? { rawDisplayValue, rawTime: prefs.time, rawHeat: prefs.heat } : undefined;
  return canonicalSource(materialId, value / projection(materialId, prefs).factor, draft);
}

export function flowSourceDisplayValue(materialId: string, rate: number, source: Parameters<typeof flowSourceRational>[2]): number | undefined {
  // Editing an authored pin only requires its original unit and numeric
  // conversion to match. This does not supply exact evidence to the solver.
  if (!source) return;
  const authored = rattleOnly && hasAuthoredFlowSource(materialId, rate, source);
  if (!authored && !flowSourceRational(materialId, rate, source)) return;
  return presentationNumber(Math.abs((source as { displayValue: number }).displayValue) * projection(materialId).factor);
}

/** An editor in the original units can show every digit of a verified draft. */
export function flowSourceInputValue(materialId: string, rate: number, source?: FlowValueSource): string | number | undefined {
  const display = flowSourceDisplayValue(materialId, rate, source);
  if (display == null || !source) return;
  const prefs = getUnitPreferences();
  if (flowKernelEnabled && source.rawDisplayValue && prefs.time === source.rawTime
    && (source.unit !== 'heat' || prefs.heat === source.rawHeat)) {
    // HTML number inputs do not accept a leading plus or a trailing decimal point.
    return source.rawDisplayValue.trim().replace(/^[+-]/, '').replace(/\.(?=[eE]|$)/, '.0');
  }
  // Legacy pins store a number. Use the short label only if converting it
  // back preserves that number, including a single bit above an integer.
  const factor = projection(materialId, prefs).factor;
  const stored = Math.abs(source.displayValue);
  if (display / factor === stored) return display;
  const amount = stored * factor;
  return Number.isFinite(amount) && amount !== 0 ? amount : undefined;
}

export function flowUnitLabel(materialId?: string): string { return projection(materialId).unit; }
export function flowUnitWord(materialId?: string): string {
  return materialId === 'Heat' ? getUnitPreferences().heat : materialId === 'Power' && getUnitPreferences().time === 's' ? 'W' : canonical.flowUnitWord(materialId);
}
export function flowLabel(materialId: string | undefined, rate: number, suffix = ''): string {
  const prefs = getUnitPreferences();
  if (prefs.time === 'cycle' && (materialId !== 'Heat' || prefs.heat === 'MDTU')) {
    const label = canonical.flowLabel(materialId, rate, suffix);
    // Keep compact labels and their localized suffixes, except when
    // rounding loses the entire rate or the intermediate product overflows.
    if (!rate || !Number.isFinite(rate) || !/^(?:0(?=\D|$)(?!\.)|-?Infinity|NaN)/u.test(label)) return label;
    const exact = detailRate(materialId,rate);
    return label.replace(/^(?:0|-?Infinity|NaN)/u, exact == null ? '—' : String(exact));
  }
  // Preserve the canonical localization of the per-process suffix without converting it into time.
  const canonicalLabel = canonical.flowLabel(materialId, 0, suffix);
  const canonicalUnit = canonical.flowUnitLabel(materialId);
  const index = canonicalLabel.indexOf(canonicalUnit);
  const localizedSuffix = index >= 0 ? canonicalLabel.slice(index + canonicalUnit.length) : suffix;
  const compact = flowDisplayValue(materialId, rate);
  const amount = rate && Number.isFinite(rate) && (!compact || !Number.isFinite(compact))
    ? detailRate(materialId,rate) ?? '—' : compact;
  return `${amount} ${flowUnitLabel(materialId)}${localizedSuffix}`;
}
export function perCycleLabel(rate: number, materialId?: string): string { return flowLabel(materialId, rate); }
export function growthPctLabel(materialId: string, rate: number, suffix = ''): string { return flowLabel(materialId, rate, suffix); }
export function heatAmountLabel(kDTU: number): string {
  const unit = getUnitPreferences().heat;
  return `${presentationNumber(kDTU / (unit === 'MDTU' ? 1000 : 1))} ${unit}`;
}

export function displayValueFromCanonical(materialId: string | undefined, value: number, prefs: UnitPreferences = getUnitPreferences()): number {
  return presentationNumber(value * unitPresentation(canonical.flowUnitLabel(materialId), prefs, activeLocale()).factor);
}

// Exported for explicit canonical contexts (single-event quantities are never per-second flows).
export { DEFAULT_UNIT_PREFERENCES };
