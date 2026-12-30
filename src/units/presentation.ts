import { activeLocale } from '../i18n';
import { getUnitPreferences, type UnitPreferences } from './preferences';
import { presentTemperatureText } from './temperature';

const heatScale: Record<string, number> = { DTU: 1, kDTU: 1_000, MDTU: 1_000_000 };
const rateNumerators = new Set(['kg', 'g', 't', '千克', '克', 'kcal', 'MJ', 'kJ', 'J', 'MDTU', 'kDTU', 'DTU',
  '个', '只', '条', '株', '棵', '台', '座', '份', '次', '点', '人次', '粒子', '星图格',
  'items', 'item', 'critters', 'critter', 'plants', 'plant', 'trees', 'tree', 'uses', 'points',
  'batches', 'batch', 'visits', 'visit', 'hex', '%', '% 生长度', '% growth']);

/** Presentation only: the calculation model and persisted rates keep their canonical units. */
export function unitPresentation(unit: string, prefs: UnitPreferences = getUnitPreferences(), locale = activeLocale()): { unit: string; factor: number } {
  const time = prefs.time === 's' ? 's' : locale === 'en' ? 'cycle' : '周期';
  if (unit === 'W' || unit === 'kW') {
    return prefs.time === 's'
      ? { unit: 'W', factor: unit === 'kW' ? 1000 : 1 }
      : { unit: `kJ/${time}`, factor: unit === 'kW' ? 600 : 0.6 };
  }
  const match = unit.match(/^(.+?)\s*\/\s*(周期|cycle|秒|second|s)(?=$|[·/\s])(.*)$/);
  if (match && rateNumerators.has(match[1])) {
    const [, numerator, sourceTime, suffix] = match;
    const timeFactor = (prefs.time === 'cycle' ? 600 : 1) / (sourceTime === 'cycle' || sourceTime === '周期' ? 600 : 1);
    if (heatScale[numerator]) return { unit: `${prefs.heat}/${time}${suffix}`, factor: timeFactor * heatScale[numerator] / heatScale[prefs.heat] };
    if (numerator === 'J' || numerator === 'kJ' || numerator === 'MJ') {
      return prefs.time === 's'
        ? { unit: `W${suffix}`, factor: timeFactor * (numerator === 'MJ' ? 1_000_000 : numerator === 'kJ' ? 1000 : 1) }
        : { unit: `kJ/${time}${suffix}`, factor: timeFactor * (numerator === 'MJ' ? 1000 : numerator === 'J' ? 0.001 : 1) };
    }
    return { unit: `${numerator}/${time}${suffix}`, factor: timeFactor };
  }
  // A single heat amount follows the heat prefix, without acquiring a time denominator.
  if (heatScale[unit]) return { unit: prefs.heat, factor: heatScale[unit] / heatScale[prefs.heat] };
  return { unit, factor: 1 };
}

export function presentationNumber(value: number): number {
  return Object.is(value, -0) ? 0 : Number(value.toPrecision(12));
}

const numericQuantity = /([+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:e[+−-]?\d+)?)\s*(MDTU|kDTU|DTU|kcal|MJ|kJ|kW|kg|hex|千克|克|g|t|J|W|%\s*(?:生长度|growth)?|items?|critters?|plants?|trees?|uses|points|batches|visits?|人次|星图格|粒子|个|只|条|株|棵|台|座|份|次|点)(?:\s*\/\s*(周期|cycle|second|秒|s)(?![A-Za-z]))?(?![A-Za-z])/g;

/** Match already formatted values for line wrapping, without reapplying unit conversions. */
export function quantitySpans(text: string) {
  return text.matchAll(numericQuantity);
}

/** Legacy labels and explanatory prose carry explicit units; never rewrite a bare number or a user note. */
export function presentQuantityText(text: string, prefs: UnitPreferences = getUnitPreferences(), locale = activeLocale()): string {
  const rates = text.replace(numericQuantity, (whole, raw: string, numerator: string, denominator: string | undefined, offset: number) => {
    // Compound constants (specific heat, kcal/kg, DTU/J) retain their native reference units.
    if (!denominator && /^\s*\//.test(text.slice(offset + whole.length))) return whole;
    const source = denominator ? `${numerator.trim()}/${denominator}` : numerator.trim();
    const projected = unitPresentation(source, prefs, locale);
    if (projected.unit === source && projected.factor === 1) return whole;
    const value = Number(raw.replaceAll(',', '').replaceAll('−', '-'));
    return `${projected.factor === 1 ? raw : presentationNumber(value * projected.factor)} ${projected.unit}`;
  });
  return presentTemperatureText(rates, prefs.temperature);
}
