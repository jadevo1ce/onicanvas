import type { AppNodeData } from '../types';
import { processById } from '../data/processes';
import { SAP_TREE_ID } from '../data/sapTreeModel';
import { materialSettlement } from '../utils/materialSurplusPolicy';
import type { DiagnosticRemedyAction } from './types';

export function remedyTarget(action: DiagnosticRemedyAction) {
  return action.kind === 'release-process-count' ? action.processNodeId : action.materialNodeId;
}

/** A successful trial on a linear component does not confer permission
 * to replace a different user setting when applying the suggested edit. */
export function canApplyRemedy(action: DiagnosticRemedyAction, data?: AppNodeData) {
  if (action.kind === 'release-process-count') {
    return data?.kind === 'process' && !!data.pinned && data.count != null
      && processById.get(data.processId)?.entityId !== SAP_TREE_ID;
  }
  if (data?.kind !== 'material' || materialSettlement(data) === 'all') return false;
  const port = data.externalPort;
  if (port?.mode === 'pin') {
    // The free-boundary trial can reverse a flow. Replacing a delivery
    // with an import (or vice versa) also changes the user's intent.
    return action.kind === 'release-boundary-pin' && Number.isFinite(port.value)
      && (action.direction === 'input' ? port.value < 0 : port.value > 0);
  }
  if (port?.mode === 'pool') return false;
  return action.kind !== 'release-boundary-pin';
}
