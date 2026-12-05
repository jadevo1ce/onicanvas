import type { RoundingRule } from './model';
import { roundNumber } from '../../utils/numberRounding';

/**
 * Display rounding with a scale-aware guard for binary floating-point noise.
 * The guard is far below a meaningful model delta but stabilizes values such
 * as 16.124999999999996 that are mathematically 16.125.
 */
export function applyRounding(value: number, rule: RoundingRule): number {
  return roundNumber(value, rule.digits, rule.mode);
}
