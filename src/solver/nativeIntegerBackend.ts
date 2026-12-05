import type { LpResult } from './lp';

export interface NativeIntegerFrame {
  spent: number;
  solve(A: number[][], b: number[], c: number[], groups: number[][], relaxation: () => LpResult): LpResult;
}
type FrameFactory = (budget: number) => NativeIntegerFrame;
let factory: FrameFactory | undefined;
let active: NativeIntegerFrame | undefined;

export function setNativeIntegerSolver(next: FrameFactory | undefined): void { factory = next; }
export function nativeIntegerStage(
  A: number[][], b: number[], c: number[], groups: number[][], relaxation: () => LpResult,
): LpResult | undefined {
  return active?.solve(A, b, c, groups, relaxation);
}

/** The ordinary search retains its full budget if a native proposal is unproved. */
export function nativeIntegerProposal<T>(callback: () => T, budget: number): { result: T; spent: number } | undefined {
  if (!factory) return undefined;
  const previous = active;
  const frame = factory(budget);
  active = frame;
  try { return { result: callback(), spent: frame.spent }; }
  finally { active = previous; }
}
