import { strictExecution as rattleOnly } from 'rattle-flow-engine';
import { hasAuthoredFlowSource } from '../data/flowSource';
import { canStoreDecimal, isDecimalText } from './authoredDecimal';
import { flowToGsWithSource } from '../units/flowPresentation';
import type { MaterialExternalPort } from '../types';

/** Zero cannot carry a signed input/output direction in the legacy pin format.
 * Reject an invalid draft; clearing a limit is a separate, explicit action. */
export function materialQuantityInput(raw: string, materialId: string, direction: 'in' | 'out'):
  Extract<MaterialExternalPort, { mode: 'pin' }> | undefined {
  const draft = raw.trim();
  const amount = Number(draft);
  if (!draft || !Number.isFinite(amount) || amount <= 0) return undefined;
  const signed = direction === 'in' ? '-' + draft.replace(/^\+/, '') : draft;
  // The file format counts the sign of an input against the same limit
  // as the digits. Reject an unrepresentable edit before unit conversion,
  // including in the comparison UI, which could otherwise lose the text.
  if (!isDecimalText(signed)) return;
  const { value, source, exactValue } = flowToGsWithSource(materialId, direction === 'in' ? -amount : amount, signed);
  if (!Number.isFinite(value) || value === 0) return undefined;
  // A bounded decimal can exceed the rational workspace, even during unit
  // conversion. Keep its provenance so strict solves can detect this case.
  if (source.rawDisplayValue !== undefined && !exactValue &&
      !(rattleOnly && hasAuthoredFlowSource(materialId, value, source))) return { mode: 'pin', value };
  return { mode: 'pin', value, source };
}

/** A stream already has a direction, so a literal zero is meaningful.
 * Never convert a nonzero draft that underflowed to a zero-flow pin. */
export function materialStreamInput(raw: string, materialId: string) {
  const draft = raw.trim();
  if (Number(draft) !== 0) return materialQuantityInput(draft, materialId, 'in');
  return canStoreDecimal(draft, 0) ? { mode: 'pin' as const, value: 0 } : undefined;
}
