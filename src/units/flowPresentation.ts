import * as canonical from '../data/database';
import { flowSourceRational, flowToGsWithSource as canonicalSource } from '../data/flowSource';
import { activeLocale } from '../i18n';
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

export function flowToGsWithSource(materialId: string, value: number) {
  // Source metadata is always recorded in the old canonical display basis for archive compatibility.
  return canonicalSource(materialId, value / projection(materialId).factor);
}

export function flowSourceDisplayValue(materialId: string, rate: number, source: Parameters<typeof flowSourceRational>[2]): number | undefined {
  if (!flowSourceRational(materialId, rate, source) || !source) return undefined;
  return presentationNumber(Math.abs((source as { displayValue: number }).displayValue) * projection(materialId).factor);
}

export function flowUnitLabel(materialId?: string): string { return projection(materialId).unit; }
export function flowUnitWord(materialId?: string): string {
  return materialId === 'Heat' ? getUnitPreferences().heat : materialId === 'Power' && getUnitPreferences().time === 's' ? 'W' : canonical.flowUnitWord(materialId);
}
export function flowLabel(materialId: string | undefined, rate: number, suffix = ''): string {
  const prefs = getUnitPreferences();
  if (prefs.time === 'cycle' && (materialId !== 'Heat' || prefs.heat === 'MDTU')) return canonical.flowLabel(materialId, rate, suffix);
  // Preserve the canonical localization of the per-process suffix without converting it into time.
  const canonicalLabel = canonical.flowLabel(materialId, 0, suffix);
  const canonicalUnit = canonical.flowUnitLabel(materialId);
  const index = canonicalLabel.indexOf(canonicalUnit);
  const localizedSuffix = index >= 0 ? canonicalLabel.slice(index + canonicalUnit.length) : suffix;
  return `${flowDisplayValue(materialId, rate)} ${flowUnitLabel(materialId)}${localizedSuffix}`;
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
