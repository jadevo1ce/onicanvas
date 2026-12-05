import type { ProcessNodeData } from '../types';

/** Retired run/cap settings never change the meaning of a fixed quantity. */
export function withoutLegacyBuildingMode<T extends Partial<ProcessNodeData>>(data: T): T {
  if (data.mode === undefined) return data;
  const { mode: _retiredMode, ...quantity } = data;
  return quantity as T;
}
