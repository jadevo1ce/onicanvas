import type { MaterialExternalPort } from '../types';

interface MaterialQuantityEntry {
  net: number;
  externalInput?: number;
  externalOutput?: number;
  surplus?: number;
}

export interface MaterialQuantityPresentation {
  inputLimit?: number;
  demand?: number;
  ready: boolean;
  actualInput?: number;
  actualOutput?: number;
  surplus?: number;
  unusedSupply?: number;
}

/** Keep user conditions independent of derived quantities, including while a new
 * calculation is pending. Legacy net includes the declared pin; policy results
 * must instead provide the solver's explicit external-flow ledger. */
export function materialQuantityPresentation({ port, entry, explicitPolicy, pending, blocked }: {
  port?: MaterialExternalPort;
  entry?: MaterialQuantityEntry;
  explicitPolicy: boolean;
  pending: boolean;
  blocked: boolean;
}): MaterialQuantityPresentation {
  const pin = port?.mode === 'pin' ? port.value : undefined;
  const inputLimit = pin != null && pin < 0 ? -pin : undefined;
  const demand = pin != null && pin > 0 ? pin : undefined;
  const configured = { inputLimit, demand };
  if (pending || blocked || !entry) return { ...configured, ready: false };
  const hasExternalLedger = Number.isFinite(entry.externalInput) && Number.isFinite(entry.externalOutput);
  if (explicitPolicy && !hasExternalLedger) return { ...configured, ready: false };
  const legacyExternalNet = (pin ?? 0) + entry.net;
  if (!hasExternalLedger && !Number.isFinite(legacyExternalNet)) return { ...configured, ready: false };
  const actualInput = Math.max(0, hasExternalLedger ? entry.externalInput! : -legacyExternalNet);
  const actualOutput = Math.max(0, hasExternalLedger ? entry.externalOutput! : legacyExternalNet);
  return {
    ...configured,
    ready: true,
    actualInput,
    actualOutput,
    surplus: Math.max(0, entry.surplus ?? actualOutput - (demand ?? 0)),
    unusedSupply: inputLimit == null ? undefined : Math.max(0, inputLimit - actualInput),
  };
}
