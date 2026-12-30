// Display arithmetic remains available without instantiating any solver.
import { quantities } from 'rattle-flow-engine';
export type { SourceRational } from 'rattle-flow-engine';
export const {
  rationalGcd, rationalFromIntegers, rationalParts, rationalFromNumber, roundRational, addRational,
  negateRational, subtractRational, multiplyRational, divideRational, compareRational, approximateWideQuotient,
  rationalApproximation,
} = quantities;
