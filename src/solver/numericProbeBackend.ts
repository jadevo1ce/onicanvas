import type { LpMinOptions, LpResult } from './lp';
import { nativeIntegerStage } from './nativeIntegerBackend';

export type NumericProbeSolver = (A: number[][], b: number[], c: number[]) => LpResult | undefined;
type NumericMin = (A: number[][], b: number[], c: number[], options?: LpMinOptions) => LpResult;
let probeSolver: NumericProbeSolver | undefined;

/** Worker-local acceleration. The original solver remains the fallback and publication kernel. */
export function setNumericProbeSolver(solver: NumericProbeSolver | undefined): void {
  probeSolver = solver;
}

export function createNumericProbeSession(fallback: NumericMin, integerGroups: number[][] = []): NumericMin {
  return (A, b, c, options = {}) => {
    if (!options.certifyOptimalFace && !options.retainExactPrimal) {
      const integer = nativeIntegerStage(A, b, c, integerGroups, () => fallback(A, b, c, options));
      if (integer) return integer;
    }
    if (!options.certifyOptimalFace && !options.retainExactPrimal && probeSolver) {
      const result = probeSolver(A, b, c);
      if (result) return result;
    }
    return fallback(A, b, c, options);
  };
}
