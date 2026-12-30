import { mergeIndeterminateReasons } from 'rattle-flow-engine';
import type { BalanceEntry, PoolPortEntry, SolverTrace } from '../store';
import { compareRational } from '../explain/core/rational';
import type { AppDiagnostic } from './types';

export type Region = NonNullable<SolverTrace['conflictRegions']>[number];

/** Only use a bound for the same failed component. A publication group
 * can combine unrelated linear failures through a shared dependency. */
export function boundFamily(issue: AppDiagnostic, region?: Region) {
  if (!region || !['solver.fixed-targets-incompatible','solver.unknown-infeasible',
    'solver.capacity-insufficient','solver.material-shortage'].includes(issue.code)) return [];
  const cuts = [...region.cuts ?? [], ...region.networkCuts ?? []];
  const ids = new Set([...issue.subjects.filter(s => s.role !== 'affected').map(s => s.nodeId),
    ...(issue.checks ?? []).map(c => c.nodeId)]);
  const primary = cuts.length === 1 && region.diagnosticIds.length === 1
    ? cuts[0] : cuts.find(c => ids.has(c.demandMaterialId));
  if (!primary) return [];
  const group = [primary,...(region.additionalCuts ?? []).filter(c => c.demandMaterialId === primary.demandMaterialId)];
  return group.sort((a,b) => compareRational(a.exact.possibleDemand,b.exact.possibleDemand) ?? 0);
}

export function localBound(issue: AppDiagnostic, region?: Region) {
  return boundFamily(issue,region)[0];
}

export function localStepGaps(issue: AppDiagnostic, region?: Region) {
  if (!region?.stepGaps || issue.source !== 'solver' || !issue.blocking ||
      issue.evidence.some(item => item.kind === 'integer-gap')) return [];
  if (region.diagnosticIds.length === 1) return region.stepGaps;
  const ids = new Set([...issue.subjects.filter(s => s.role !== 'affected').map(s => s.nodeId),
    ...(issue.checks ?? []).map(c => c.nodeId)]);
  return region.stepGaps.filter(gap => ids.has(gap.materialNodeId) || gap.processNodeIds.some(id => ids.has(id)));
}

export function boundNodes(issue: AppDiagnostic, region?: Region) {
  const ids = new Set<string>();
  for (const bound of boundFamily(issue,region)) {
    ids.add(bound.demandMaterialId);
    if (bound.kind === 'network-cut') {
      for (const row of bound.rows) ids.add(row.materialNodeId);
    } else if (bound.supplyMaterialId) ids.add(bound.supplyMaterialId);
    for (const rule of bound.conditions) ids.add(rule.processNodeId);
  }
  for (const gap of localStepGaps(issue,region)) {
    ids.add(gap.materialNodeId);
    for (const id of [...gap.processNodeIds,...gap.fixedProcessNodeIds]) ids.add(id);
  }
  if (ids.size) return ids;
}

/** A reason to stop publishing a result is not always a contradiction. */
export function issueKind(issue: AppDiagnostic, region?: Region) {
  if (issue.code === 'thermal.feedback-pending' || issue.code === 'thermal.flow-pending') return 'pendingReason';
  if (issue.code === 'solver.cycle-zero-only') return 'zero';
  if (issue.source === 'topology' || issue.source === 'provider' ||
      issue.code === 'thermal.invalid-state' || issue.code === 'thermal.direction-mismatch') return 'setup';
  if (!issue.blocking) return 'notice';
  if (localBound(issue,region)) return 'conflict';
  if (localStepGaps(issue,region).length) return 'integer';
  if (issue.code === 'solver.integer-infeasible' || region?.phase === 'integer-rounding') return 'integer';
  if (issue.code === 'solver.processing-blocked') return 'processing';
  if (issue.code === 'solver.cycle-needs-balance' || issue.code === 'solver.boundary-direction') return 'direction';
  if (issue.code === 'thermal.equation-conflict') return 'thermal';
  if (issue.code === 'solver.unknown-infeasible' && !region?.facts.totals.some(x => x.shortfall || x.excess)) return 'unlocated';
  return 'conflict';
}

export type DisplayQuantity =
  | { kind: 'scale'; nodeId: string; value: number }
  | { kind: 'material'; nodeId: string; input: number; output: number; flow: number };

/** The canvas only calls this when there is no warning to display. A
 * representative solution can be ambiguous even after a successful solve. */
export function reviewKind(trace: SolverTrace, interrupted: boolean) {
  if (interrupted) return 'budget';
  if (trace.verification?.complete === false) return 'verification-incomplete';
  return trace.nodeReasons && mergeIndeterminateReasons(Object.values(trace.nodeReasons));
}

export function solveOverview(trace: SolverTrace, balance: readonly BalanceEntry[], issue?: AppDiagnostic) {
  const region = issue && trace.conflictRegions?.find(r => r.diagnosticIds.includes(issue.id));
  const withheld = new Set<string>();
  for (const other of trace.conflictRegions ?? []) {
    for (const id of other.processNodeIds) withheld.add(id);
    for (const id of other.materialNodeIds) withheld.add(id);
  }
  const unanchored = (trace.unanchoredNodeIds ?? []).filter(id => !withheld.has(id));
  for (const id of unanchored) withheld.add(id);
  const actual: DisplayQuantity[] = [];
  const multiple = new Set<string>(), pending = new Set<string>();
  for (const id of trace.interruptedNodeIds ?? []) pending.add(id);
  for (const reason of trace.verification?.issues ?? []) {
    for (const id of [...reason.materialIds, ...reason.driverIds]) if (!withheld.has(id)) pending.add(id);
  }
  const reasons = trace.nodeReasons ?? {};
  for (const [id,reason] of Object.entries(reasons)) {
    if (withheld.has(id) || pending.has(id)) continue;
    (reason === 'multiple-solutions' ? multiple : pending).add(id);
  }
  for (const [id,p] of Object.entries(trace.processes)) {
    if (withheld.has(id) || pending.has(id) || multiple.has(id)) continue;
    if (p.determined && p.actualScale != null && Number.isFinite(p.actualScale)) {
      actual.push({kind:'scale', nodeId:id, value:p.actualScale});
    } else if (p.indeterminateReason === 'multiple-solutions') multiple.add(id);
    else if (p.indeterminateReason || p.actualScale != null) pending.add(id);
  }
  for (const b of balance) {
    if (withheld.has(b.nodeId) || pending.has(b.nodeId) || multiple.has(b.nodeId)) continue;
    // b.net is the deviation from a signed pin. Unused input capacity
    // is not production and a met delivery target is not zero output.
    const input = b.externalInput ?? 0, output = b.externalOutput ?? 0;
    if ([input, output, b.flow].every(x => Number.isFinite(x) && x >= 0)) {
      actual.push({kind:'material', nodeId:b.nodeId, input, output, flow:b.flow});
    } else pending.add(b.nodeId);
  }

  // A repair site, a member of a cycle and an affected neighbor can all
  // be highlighted. None of those roles alone makes a condition necessary.
  const focus = !issue ? new Set<string>() : boundNodes(issue,region) ?? new Set([
    ...issue.subjects.filter(s => s.role !== 'affected').map(s => s.nodeId),
    ...(issue.checks ?? []).map(c => c.nodeId),
  ]);
  const affected = region
    ? [...region.processNodeIds,...region.materialNodeIds].filter(id => !focus.has(id))
    : issue?.subjects.filter(s => s.role === 'affected').map(s => s.nodeId) ?? [];
  return { region, actual, unanchored, focus: [...focus], affected, multiple: [...multiple], pending: [...pending] };
}

type Endpoint = {
  materialNodeId: string;
  processNodeId?: string;
  adjacentProcess?: string;
  direction: 'produce' | 'consume' | 'deposit' | 'withdraw';
};
type FixedFlow = Endpoint & { value: number };
type RangedFlow = Endpoint & { min: number; max: number };
export type FlowDetail = FixedFlow | RangedFlow;

/** The same material may have a fixed inflow and a choice of transfer
 * amounts. Retain the known part. Never sum independent endpoint extrema. */
export function flowDetails(
  trace: SolverTrace, pools: readonly PoolPortEntry[],
  edges: Iterable<{id:string; source:string; target:string}>,
  kind: (id:string) => string | undefined,
  keyOfPool?: (id:string) => string | undefined,
) {
  const exclude = new Set([...trace.unanchoredNodeIds ?? [], ...trace.interruptedNodeIds ?? []]);
  for (const r of trace.conflictRegions ?? []) {
    for (const id of r.processNodeIds) exclude.add(id);
    for (const id of r.materialNodeIds) exclude.add(id);
  }
  if (trace.verification?.complete === false) {
    for (const issue of trace.verification.issues) {
      for (const id of [...issue.materialIds,...issue.driverIds]) exclude.add(id);
    }
  }
  const fixed: FixedFlow[] = [], ranges: RangedFlow[] = [];
  const verified = new Set(trace.verifiedRangeNodeIds);
  const certified = (id: string) => trace.verification?.complete === true || verified.has(id);
  const validRange = (r: {min:number; max:number}) =>
    Number.isFinite(r.min) && Number.isFinite(r.max) && r.min >= 0 && r.min < r.max;
  const add = (item: Endpoint, flow: SolverTrace['edges'][string] | PoolPortEntry) => {
    if (exclude.has(item.materialNodeId) || (item.processNodeId && exclude.has(item.processNodeId))) return;
    if (flow.determined && flow.value != null && Number.isFinite(flow.value) && flow.value >= 0) {
      fixed.push({...item, value: flow.value});
    } else if (certified(item.materialNodeId) && (!item.processNodeId || certified(item.processNodeId)) && !flow.determined &&
        flow.indeterminateReason === 'multiple-solutions' && flow.range) {
      const { min, max } = flow.range;
      if (validRange(flow.range)) ranges.push({...item,min,max});
    }
  };
  const seen = new Set<string>();
  const producers = new Map<string,string | undefined>(), consumers = new Map<string,string | undefined>();
  for (const edge of edges) {
    const row = trace.edges[edge.id];
    if (!row || seen.has(edge.id) || row.basis === 'thermal-solved') continue;
    const output = kind(edge.source) === 'process';
    const processNodeId = output ? edge.source : edge.target;
    const materialNodeId = output ? edge.target : edge.source;
    if (kind(processNodeId) !== 'process' || kind(materialNodeId) !== 'material') continue;
    seen.add(edge.id);
    const neighbours = output ? producers : consumers;
    if (!neighbours.has(materialNodeId)) neighbours.set(materialNodeId,processNodeId);
    else if (neighbours.get(materialNodeId) !== processNodeId) neighbours.set(materialNodeId,undefined);
    add({materialNodeId,processNodeId,direction:output ? 'produce' : 'consume'},row);
  }
  const groups = new Map<string,PoolPortEntry[]>();
  for (const port of pools) {
    const key = keyOfPool?.(port.matNodeId);
    if (key) {
      const group = groups.get(key) ?? [];
      group.push(port);
      groups.set(key,group);
    }
    const adjacentProcess = (port.role === 'deposit' ? producers : consumers).get(port.matNodeId);
    if (kind(port.matNodeId) === 'material') add({materialNodeId:port.matNodeId,direction:port.role,adjacentProcess},port);
  }
  // A pool with deposits is strictly closed. If only one side varies,
  // the total on that side equals the known total on the opposite side.
  // Group by the solver key (channel AND material identity), not the name.
  const totals: {id:string; direction:PoolPortEntry['role']; value:number}[] = [];
  if (ranges.length) for (const group of groups.values()) {
    if (!group.some(p => p.role === 'deposit') ||
        group.some(p => !certified(p.matNodeId) || exclude.has(p.matNodeId) || kind(p.matNodeId) !== 'material')) continue;
    const first = group.find(p => !p.determined);
    if (!first || group.some(p => !p.determined && (p.role !== first.role || !p.range || !validRange(p.range) ||
        p.indeterminateReason !== 'multiple-solutions'))) continue;
    const opposite = group.filter(p => p.role !== first.role);
    if (!opposite.length || !opposite.every(p => Number.isFinite(p.value) && p.value >= 0)) continue;
    const value = opposite.reduce((sum,p) => sum+p.value,0);
    if (Number.isFinite(value)) totals.push({id:first.matNodeId,direction:first.role,value});
  }
  return {fixed,ranges,totals};
}
