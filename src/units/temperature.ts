import { getUnitPreferences, type TemperatureUnit } from './preferences';

export function temperatureSymbol(unit: TemperatureUnit = getUnitPreferences().temperature): string {
  return unit === 'K' ? 'K' : `°${unit}`;
}

/** Absolute temperatures have an offset; temperature differences do not. */
export function temperatureFromC(value: number, unit: TemperatureUnit = getUnitPreferences().temperature): number {
  return unit === 'F' ? value * 1.8 + 32 : unit === 'K' ? value + 273.15 : value;
}
export function temperatureToC(value: number, unit: TemperatureUnit = getUnitPreferences().temperature): number {
  return unit === 'F' ? (value - 32) / 1.8 : unit === 'K' ? value - 273.15 : value;
}
export function temperatureDeltaFromC(value: number, unit: TemperatureUnit = getUnitPreferences().temperature): number {
  return unit === 'F' ? value * 1.8 : value;
}
export function temperatureLabel(valueC: number, digits = 2): string {
  return `${Number(temperatureFromC(valueC).toFixed(digits))}${temperatureSymbol()}`;
}

export function temperatureInputValue(valueC: string | number, unit: TemperatureUnit): string | number {
  return valueC === '' || unit === 'C' ? valueC : Number(temperatureFromC(Number(valueC), unit).toFixed(8));
}
export function temperatureInputCommit(raw: string, originalC: string | number, unit: TemperatureUnit): string {
  if (!raw.trim() || !Number.isFinite(Number(raw)) || unit === 'C') return raw;
  // Focusing and leaving a converted field must not round-trip its display rounding into the model.
  if (originalC !== '' && Number(raw) === Number(temperatureInputValue(originalC, unit))) return String(originalC);
  return String(temperatureToC(Number(raw), unit));
}

const numeric = '[+−-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?(?:e[+-]?\\d+)?';
const range = new RegExp(`(${numeric})(\\s*(?:~|～|–|—|to|→)\\s*)(${numeric})\\s*(°C|℃|°F|K)(?![A-Za-z])`, 'g');
const single = new RegExp(`(${numeric})\\s*(°C|℃|°F|K)(?![A-Za-z])`, 'g');

/** Only application-owned values call this adapter; Celsius remains the model and archive unit. */
export function presentTemperatureText(text: string, unit = getUnitPreferences().temperature, difference = false): string {
  const project = (raw: string, symbol: string) => {
    const source = symbol === 'K' ? 'K' : symbol === '°F' ? 'F' : 'C';
    if (source === unit) return raw;
    const value = Number(raw.replaceAll(',', '').replace('−', '-'));
    const celsius = difference ? source === 'F' ? value / 1.8 : value : temperatureToC(value, source);
    const converted = difference ? temperatureDeltaFromC(celsius, unit) : temperatureFromC(celsius, unit);
    return String(Number(converted.toFixed(6)));
  };
  // Give each endpoint a unit before projecting, so a trailing °C applies to both values.
  const ranged = text.replace(range, (whole, from: string, separator: string, to: string, symbol: string) => symbol === temperatureSymbol(unit) || symbol === '℃' && unit === 'C' ? whole : `${from}${symbol}${separator}${to}${symbol}`);
  return ranged.replace(single, (whole, raw: string, symbol: string, offset: number) => {
    if (/^\s*\//.test(ranged.slice(offset + whole.length)) || symbol === temperatureSymbol(unit) || symbol === '℃' && unit === 'C') return whole;
    return `${project(raw, symbol)}${temperatureSymbol(unit)}`;
  });
}
