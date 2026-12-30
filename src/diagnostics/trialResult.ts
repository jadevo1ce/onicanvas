import type { AppNode, SolveGraphResult } from '../store';
import type { SystemSourceGraph } from '../systems/systemGraph';

export type TrialSource = Pick<SolveGraphResult,'nodes'|'edges'|'diagnostics'|'solveTrace'|'solveIncomplete'>
  & { readonly sourceGraph: SystemSourceGraph };
export type Adjustment = { id:string; name:string; before:string; after:string };
export type TrialResult = {
  status:'ok'|'other'|'blocked'|'incomplete';
  changes: readonly Readonly<Adjustment>[];
  remaining: number;
};

// Keep worker/store imports free of React, localized text and browser unit
// preferences. The editor supplies the unit check with each one-use edit.
// No ticket is serialized in a canvas or revived by undo or reimport.
type Edit = { source:TrialSource; apply:() => AppNode[] | undefined };
const verified = new WeakMap<TrialResult,Edit>();

export function recordSupplyTrial(result:TrialResult,source:TrialSource,apply:Edit['apply']) {
  if (result.status === 'ok' || result.status === 'other') verified.set(result,{source,apply});
}

export function consumeSupplyTrial(source:TrialSource,result:TrialResult) {
  const edit = verified.get(result);
  verified.delete(result);
  if (!edit || source.solveIncomplete) return;
  const before = edit.source;
  if (source.sourceGraph !== before.sourceGraph || source.nodes !== before.nodes || source.edges !== before.edges ||
      source.diagnostics !== before.diagnostics || source.solveTrace !== before.solveTrace) return;
  return edit.apply();
}
