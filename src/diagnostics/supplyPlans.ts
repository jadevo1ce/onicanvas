import { repairPlans, type SupplyRaise } from 'rattle-flow-engine';
import type { Node } from '@xyflow/react';
import type { AppNodeData } from '../types';
import type { AppDiagnostic } from './types';
import { boundFamily, boundNodes, type Region } from './solveOverview';

type Index = ReadonlyMap<string, Node<AppNodeData>>;
export type SupplyPlans = {
  issueId: string;
  cuts: ReturnType<typeof boundFamily>;
  eligible: string[];
  plans: SupplyRaise[][];
};

export function eligibleSupplies(index: Index, ids: ReadonlySet<string>) {
  const eligible: string[] = [];
  for (const [id,{data}] of index) {
    if (ids.has(id) && data.kind === 'material' && data.externalPort?.mode === 'pin'
        && data.externalPort.value < 0 && Number.isFinite(data.externalPort.value)) eligible.push(id);
  }
  return eligible;
}

// Run the kernel's cut-cover search in the solve realm. Invoking it while
// rendering the banner could allocate a second set of Wasm memories while
// the Worker is still resident. Keep presentation units out of this record.
export function prepareSupplyPlans(nodes: Node<AppNodeData>[], diagnostics: AppDiagnostic[], regions: Region[]) {
  const index = new Map<string, Node<AppNodeData>>();
  const visit = (items: Node<AppNodeData>[]) => {
    for (const node of items) {
      if (!index.has(node.id)) index.set(node.id,node);
      if (node.data.kind === 'group') visit(node.data.subgraph.nodes as Node<AppNodeData>[]);
    }
  };
  const issues = new Map(diagnostics.map(d => [d.id,d]));
  for (const region of regions) {
    if (!region.cuts?.length && !region.networkCuts?.length) continue;
    for (const id of region.diagnosticIds) {
      const issue = issues.get(id);
      if (!issue?.blocking) continue;
      const cuts = boundFamily(issue,region);
      if (!cuts.length) continue;
      const ids = boundNodes(issue,region);
      if (!ids) continue;
      if (!index.size) visit(nodes);
      const target = index.get(cuts[0].demandMaterialId)?.data;
      if (target?.kind !== 'material' || target.externalPort?.mode !== 'pin' || !(target.externalPort.value > 0)) continue;
      const eligible = eligibleSupplies(index,ids);
      const gap = issue.evidence.find(e => e.kind === 'integer-gap');
      if (!eligible.length || (gap && eligible.includes(gap.supplyMaterialId))) continue;
      const plans = repairPlans(cuts,eligible);
      if (plans.length) (region.supplyPlans ??= []).push({issueId:id,cuts,eligible,plans});
    }
  }
}

// structuredClone preserves shared cut identities within one response.
// A missing or stale proposal must never authorize editing. Both ordinary
// and exact solves are still required before an edit can be applied.
export function plansFor(issue: AppDiagnostic, region: Region, cuts: SupplyPlans['cuts'], eligible: string[]) {
  return region.supplyPlans?.find(entry => entry.issueId === issue.id
    && entry.cuts.length === cuts.length && entry.cuts.every((cut,i) => cut === cuts[i])
    && entry.eligible.length === eligible.length && entry.eligible.every((id,i) => id === eligible[i]))?.plans ?? [];
}
