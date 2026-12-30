import type { SupplyRaise } from 'rattle-flow-engine';
import { eligibleSupplies, plansFor } from './supplyPlans';
import type { AppNode, SolveGraphOptions, SolveGraphResult } from '../store';
import type { MaterialExternalPort } from '../types';
import type { AppDiagnostic } from './types';
import { boundFamily, boundNodes, type Region } from './solveOverview';
import { indexDiagnosticNodes, materialInfo } from './presentDiagnostic';
import { materialQuantityInput } from '../utils/materialQuantityInput';
import { flowSourceRational } from '../data/flowSource';
import { compareRational, negateRational, rationalFromNumber } from '../explain/core/rational';
import { editableBound, rateLabel } from './flowAmounts';
import { getUnitPreferences } from '../units/preferences';
import { recordSupplyTrial, type Adjustment, type TrialSource as Source, type TrialResult } from './trialResult';
export type { TrialResult } from './trialResult';

type TrialSolve = (nodes:AppNode[], edges:Source['edges'], options:SolveGraphOptions) => Promise<SolveGraphResult>;
type Pin = Extract<MaterialExternalPort,{mode:'pin'}>;
type Change = { pin:Pin; line:Adjustment };

function supplies(nodes: AppNode[], issue: AppDiagnostic, region: Region) {
  const family = boundFamily(issue,region);
  const gap = issue.evidence.find(e => e.kind === 'integer-gap');
  const demand = family[0]?.demandMaterialId ?? gap?.demandMaterialId;
  if (!issue.blocking || !demand) return;
  const ids = boundNodes(issue,region) ?? (gap && new Set([demand, gap.supplyMaterialId]));
  if (!ids) return;
  const index = indexDiagnosticNodes(nodes,ids);
  const target = index.get(demand)?.data;
  if (target?.kind !== 'material' || target.externalPort?.mode !== 'pin' || !(target.externalPort.value > 0)) return;
  const eligible = eligibleSupplies(index,ids);
  const plans = gap && eligible.includes(gap.supplyMaterialId) ? [[{
    materialNodeId:gap.supplyMaterialId, current:gap.supply,
    required:gap.requiredSupply, exactRequired:gap.exact.requiredSupply,
  }]] : plansFor(issue,region,family,eligible);
  function change(raise: SupplyRaise): Change | undefined {
    const id = raise.materialNodeId;
    const data = index.get(id)?.data;
    if (data?.kind !== 'material' || data.externalPort?.mode !== 'pin' || !(data.externalPort.value < 0)) return;
    const mat = data.materialId;
    const before = rateLabel(mat,-data.externalPort.value);
    const sourced = gap?.supplyMaterialId === id ? gap.editedSupply : undefined;
    const edit = editableBound(mat,raise.required,raise.exactRequired,'supply',sourced);
    if (!edit || edit.label === before) return;
    // Replay the actual signed editor operation, including unit selection
    // and original decimal text. Never apply a rounded or reversed cap.
    const pin = materialQuantityInput(edit.input,mat,'in');
    if (!pin || !(pin.value < data.externalPort.value)) return;
    const source = flowSourceRational(mat,pin.value,pin.source);
    const amount = source ?? rationalFromNumber(pin.value);
    const magnitude = amount && negateRational(amount);
    const check = magnitude && compareRational(magnitude,(source && sourced) ?? raise.exactRequired);
    if (check !== 0 && check !== 1) return;
    return {pin,line:{id,name:materialInfo(index,id).name,before,after:edit.label}};
  }
  const choices: Change[][] = [];
  for (const plan of plans) {
    const changes = plan.map(change);
    if (changes.length && changes.every((v): v is Change => v != null)) choices.push(changes);
  }
  return choices.length ? { demand, target:target.externalPort.value, choices } : undefined;
}

export function supplyTrialCount(nodes: AppNode[], issue: AppDiagnostic, region: Region) {
  return supplies(nodes,issue,region)?.choices.length ?? 0;
}

function replacePins(nodes: AppNode[], pins: ReadonlyMap<string,Pin>): AppNode[] {
  return nodes.map(node => {
    const data = node.data;
    if (data.kind === 'group') return {...node,data:{...data,subgraph:{...data.subgraph,
      nodes:replacePins(data.subgraph.nodes,pins),
    }}};
    const pin = pins.get(node.id);
    return pin && data.kind === 'material' ? {...node,data:{...data,settlementSource:undefined,externalPort:pin}} : node;
  });
}

function regionOf(source: Pick<Source,'solveTrace'>, issue: AppDiagnostic) {
  return source.solveTrace.conflictRegions?.find(r => r.diagnosticIds.includes(issue.id));
}

/** A displayed cut is only a necessary condition. Check an actual copy of
 * the whole canvas. A further cut can appear on the same demand after a
 * repair. Try it within a bounded number of passes, never relax demand. */
export async function testSupplyTrial(source: Source, issue: AppDiagnostic, choice: number,
    solve: TrialSolve, signal?: AbortSignal): Promise<TrialResult | undefined> {
  const region = regionOf(source,issue);
  if (!region || !source.diagnostics.includes(issue) || source.solveIncomplete) return;
  const initial = supplies(source.nodes,issue,region);
  let next = initial?.choices[choice];
  if (!initial || !next) return;
  const units = getUnitPreferences();
  const {nodes,edges,diagnostics} = source;
  const unrelated = new Set(diagnostics.filter(d => d.blocking && !region.diagnosticIds.includes(d.id)).map(d => d.id));
  const changes = new Map<string,Adjustment>();
  const pins = new Map<string,Pin>();
  const result = (status:TrialResult['status'],remaining = 0): TrialResult => Object.freeze({
    status,changes:Object.freeze([...changes.values()].map(line => Object.freeze(line))),remaining,
  });
  const active = () => !signal?.aborted && getUnitPreferences() === units;
  const check = (r:SolveGraphResult) => {
    if (r.solveIncomplete || r.solveTrace.verification?.complete === false) return 'incomplete';
    const blockers = r.diagnostics.filter(d => d.blocking);
    if (blockers.some(d => !unrelated.has(d.id)) || r.solveTrace.status === 'conflict' ||
        (r.conflict && !blockers.length)) return 'blocked';
    if (r.solveTrace.verification?.complete !== true) return 'incomplete';
    const byId = new Map(r.balance.map(row => [row.nodeId,row]));
    const delivered = byId.get(initial.demand)?.externalOutput;
    if (delivered == null || !Number.isFinite(delivered) || delivered < initial.target) return 'incomplete';
    for (const [id,pin] of pins) {
      const used = byId.get(id)?.externalInput;
      if (used == null || !Number.isFinite(used) || used < 0 || used > -pin.value) return 'incomplete';
    }
    return blockers.length ? 'other' : 'ok';
  };

  for (let pass = 0; pass < 3 && next; pass++) {
    if (!active()) return;
    for (const {line,pin} of next) {
      const previous = changes.get(line.id);
      changes.set(line.id,previous ? {...line,before:previous.before} : line);
      pins.set(line.id,pin);
    }
    if (pins.size > 4) return result('incomplete');
    const candidate = replacePins(nodes,pins);
    const trial = await solve(candidate,edges,{});
    if (!active()) return;
    const outcome = check(trial);
    if (outcome === 'incomplete') return result(outcome);
    if (outcome === 'blocked') {
      next = undefined;
      for (const d of trial.diagnostics) {
        const area = regionOf(trial,d);
        if (!area || unrelated.has(d.id)) continue;
        const follow = supplies(trial.nodes,d,area);
        if (follow?.demand !== initial.demand) continue;
        next = follow.choices[0];
        break;
      }
      continue;
    }
    // Check the same edit again with exact verification requested. The
    // worker's output graph is never used as the replacement document.
    const exact = await solve(candidate,edges,{exactVerification:true});
    if (!active()) return;
    if (check(exact) !== outcome) return result('incomplete');
    // Both runs must leave exactly the same unrelated issues. Comparing
    // status alone would miss another unresolved region, or a different one.
    const ids = (r: SolveGraphResult) => r.diagnostics.filter(d => d.blocking).map(d => d.id).sort();
    const before = ids(trial), verified = ids(exact);
    if (before.length !== verified.length || before.some((id,i) => id !== verified[i])) return result('incomplete');
    const accepted = result(outcome,verified.length);
    recordSupplyTrial(accepted,source,() => active() ? replacePins(nodes,pins) : undefined);
    return accepted;
  }
  return result('blocked');
}
