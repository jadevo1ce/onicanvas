import { flowToGsWithSource } from '../units/flowPresentation';
import type { MaterialExternalPort } from '../types';

/** Zero cannot carry a signed input/output direction in the legacy pin format.
 * Reject an invalid draft; clearing a limit is a separate, explicit action. */
export function materialQuantityInput(raw: string, materialId: string, direction: 'in' | 'out'):
  Extract<MaterialExternalPort, { mode: 'pin' }> | undefined {
  const amount = Number(raw);
  if (!raw.trim() || !Number.isFinite(amount) || amount <= 0) return undefined;
  const { value, source } = flowToGsWithSource(materialId, (direction === 'in' ? -1 : 1) * amount);
  if (!Number.isFinite(value) || value === 0) return undefined;
  return { mode: 'pin', value, source };
}
