/** A planning edge does not replace the original material conservation graph. */
export interface BreakpointPlanningGroup {
  id: string;
  regionId: string;
  recipients: readonly { regionId: string }[];
}

export interface BreakpointSupplyPlanningOptions<
  G extends BreakpointPlanningGroup,
  T extends G & { target: number },
> {
  groups: readonly G[];
  rootRegionIds: ReadonlySet<string>;
  probe: (groups: readonly G[], activeTargets: readonly T[]) => {
    targets: readonly T[];
    failedGroupIds?: readonly string[];
  };
  /** Fixed consumption still counts in allocations, but cannot grow a return loop. */
  isVariableRecipient?: (group: G, recipient: G['recipients'][number]) => boolean;
  /** Only certified constant caps may keep earlier evidence after an identical probe. */
  isCertainTarget?: (target: T) => boolean;
  /** Include every objective field; certified exact amounts may replace their display double, never approximate equality. */
  targetSignature?: (target: T) => string;
  /** Bounds solver calls, including reprobes after a later independent input. */
  maxProbeCalls?: number;
}

export interface BreakpointSupplyPlanningResult<T> {
  targets: T[];
  failedGroupIds: string[];
  pendingGroupIds: string[];
  probeCalls: number;
  complete: boolean;
  /** Monotone group ancestry, including the group itself; never persisted to the canvas. */
  provenance: ReadonlyMap<string, ReadonlySet<string>>;
}

const compareId = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;

/**
 * Discover supply caps from original roots and already certified incoming caps.
 * A changed independent input revisits its recipients, so a short path cannot
 * freeze a join before a longer path arrives. Each probe sees only its incoming
 * causal cone, not unrelated targets elsewhere in the shared physical graph.
 * Return targets cannot activate an ancestor's variable consumption. Merely
 * excluding them during a re-probe would still let the final joint optimization
 * amplify that ancestor using its own earlier output.
 */
export function planBreakpointSupplies<
  G extends BreakpointPlanningGroup,
  T extends G & { target: number },
>(options: BreakpointSupplyPlanningOptions<G, T>): BreakpointSupplyPlanningResult<T> {
  const groups = [...options.groups].sort((left, right) => compareId(left.id, right.id));
  const groupById = new Map(groups.map((group) => [group.id, group]));
  if (groupById.size !== groups.length) throw new Error('Breakpoint planning group ids must be unique');
  const isVariable = options.isVariableRecipient ?? (() => true);
  const signatureOf = options.targetSignature ?? ((target: T) => JSON.stringify(target));
  const requestedProbeCalls = options.maxProbeCalls ?? 64;
  const maxProbeCalls = Math.max(0, Math.floor(Number.isFinite(requestedProbeCalls) ? requestedProbeCalls : 64));
  type State = {
    target?: T;
    signature?: string;
    probeTarget?: T;
    probeSignature?: string;
    provenance: Set<string>;
    revision: number;
    inputSignature?: string;
    failed: boolean;
  };
  const state = new Map<string, State>(groups.map((group) => [group.id, {
    provenance: new Set([group.id]), revision: 0, failed: false,
  }]));
  type Context = { group: G; activeIds: string[]; signature: string; active: boolean };
  let probeCalls = 0;
  let pendingGroupIds: string[] = [];

  const contextOf = (group: G, snapshot: ReadonlyMap<string, State>): Context => {
    const incoming: string[] = [];
    let hasVariableInput = false;
    for (const [id, entry] of snapshot) {
      if (!entry.target) continue;
      const recipients = entry.target.recipients.filter((recipient) => recipient.regionId === group.regionId);
      if (!recipients.length) continue;
      // Follow current ancestry as well as the saved transitive set: a changed
      // ancestor must not bypass the return guard while descendants await a turn.
      const seen = new Set<string>();
      const queue = [...entry.provenance];
      let returnsToSelf = false;
      for (let index = 0; index < queue.length; index++) {
        const ancestor = queue[index];
        if (seen.has(ancestor)) continue;
        seen.add(ancestor);
        if (groupById.get(ancestor)?.regionId === group.regionId) {
          returnsToSelf = true;
          break;
        }
        for (const earlier of snapshot.get(ancestor)?.provenance ?? []) if (!seen.has(earlier)) queue.push(earlier);
      }
      if (returnsToSelf) continue;
      incoming.push(id);
      if (recipients.some((recipient) => isVariable(entry.target!, recipient))) hasVariableInput = true;
    }
    const active = options.rootRegionIds.has(group.regionId) || hasVariableInput;
    if (!active) return { group, activeIds: [], signature: 'inactive', active: false };
    const activeIds = new Set<string>();
    const queue = [...incoming];
    for (let index = 0; index < queue.length; index++) {
      const id = queue[index];
      if (activeIds.has(id)) continue;
      const ancestor = snapshot.get(id);
      if (!ancestor?.target) continue;
      activeIds.add(id);
      for (const earlier of ancestor.provenance) if (!activeIds.has(earlier)) queue.push(earlier);
    }
    const sorted = [...activeIds].sort(compareId);
    return {
      group, activeIds: sorted, active,
      signature: JSON.stringify(sorted.map((id) => [id, snapshot.get(id)!.revision])),
    };
  };

  while (true) {
    // All probes in this round use one snapshot. Updating an early group cannot
    // silently decide the inputs of a later group merely by node/id order.
    const snapshot = new Map([...state].map(([id, entry]) => [id, { ...entry, provenance: new Set(entry.provenance) }]));
    const contexts = groups.map((group) => contextOf(group, snapshot));
    let withdrewTarget = false;
    const ready: Context[] = [];
    for (const context of contexts) {
      const entry = state.get(context.group.id)!;
      if (entry.inputSignature === context.signature) continue;
      if (context.active) ready.push(context);
      else {
        // An old cap without any independent input is no longer a source.
        if (entry.target || entry.failed) withdrewTarget = true;
        if (entry.target) entry.revision++;
        entry.target = undefined;
        entry.signature = undefined;
        entry.probeTarget = undefined;
        entry.probeSignature = undefined;
        entry.failed = false;
        entry.inputSignature = context.signature;
      }
    }
    if (!ready.length) {
      if (withdrewTarget) continue;
      break;
    }
    if (probeCalls >= maxProbeCalls) {
      pendingGroupIds = ready.map((context) => context.group.id);
      break;
    }

    const batches = new Map<string, Context[]>();
    for (const context of ready) {
      const batch = batches.get(context.signature) ?? [];
      batch.push(context);
      batches.set(context.signature, batch);
    }
    for (const batch of batches.values()) {
      if (probeCalls >= maxProbeCalls) break;
      const activeTargets = batch[0].activeIds.map((id) => snapshot.get(id)!.target!);
      const result = options.probe(batch.map((context) => context.group), activeTargets);
      probeCalls++;
      const requested = new Set(batch.map((context) => context.group.id));
      const returned = new Map<string, T>();
      for (const target of result.targets) {
        if (!requested.has(target.id) || returned.has(target.id)) throw new Error('Invalid breakpoint probe target id');
        returned.set(target.id, target);
      }
      const failed = new Set(result.failedGroupIds ?? []);
      for (const context of batch) {
        const entry = state.get(context.group.id)!;
        const rawTarget = returned.get(context.group.id);
        let didFail = failed.has(context.group.id);
        if (rawTarget && !Number.isFinite(rawTarget.target)) didFail = true;
        const probeTarget = !didFail && rawTarget && rawTarget.target > 0 ? rawTarget : undefined;
        const probeSignature = probeTarget ? signatureOf(probeTarget) : undefined;
        const provenance = new Set(entry.provenance);
        // A constant cap already certified without this extra input remains an
        // independent source if the complete probe result is exactly unchanged.
        // Adding the new input as an ancestor anyway would falsely turn two
        // independent fixed producers into each other's self-supply. Uncertain
        // caps and changed targets always keep the new causal dependencies.
        const keepsEarlierEvidence = entry.probeTarget && probeTarget
          && options.isCertainTarget?.(entry.probeTarget) && options.isCertainTarget(probeTarget)
          && entry.probeSignature === probeSignature;
        if (!keepsEarlierEvidence) {
          for (const id of context.activeIds) for (const ancestor of snapshot.get(id)!.provenance) provenance.add(ancestor);
        }
        const ancestorRegions = new Set([...provenance].map((id) => groupById.get(id)!.regionId));
        let target: T | undefined;
        if (probeTarget) {
          const recipients = probeTarget.recipients.filter((recipient) => (
            !ancestorRegions.has(recipient.regionId) || !isVariable(probeTarget, recipient)
          ));
          // Fixed recipients must still be counted when a variable destination
          // exists. Alone, they do not warrant another utilization objective.
          if (recipients.some((recipient) => isVariable(probeTarget, recipient))) {
            target = { ...probeTarget, recipients };
          }
        }
        const signature = target ? signatureOf(target) : undefined;
        if (signature !== entry.signature || provenance.size !== entry.provenance.size) entry.revision++;
        entry.target = target;
        entry.signature = signature;
        entry.probeTarget = probeTarget;
        entry.probeSignature = probeSignature;
        entry.provenance = provenance;
        entry.inputSignature = context.signature;
        entry.failed = didFail;
      }
    }
  }

  const failedGroupIds = groups.filter((group) => state.get(group.id)!.failed).map((group) => group.id);
  return {
    targets: groups.flatMap((group) => state.get(group.id)!.target ? [state.get(group.id)!.target!] : []),
    failedGroupIds,
    pendingGroupIds,
    probeCalls,
    complete: failedGroupIds.length === 0 && pendingGroupIds.length === 0,
    provenance: new Map([...state].map(([id, entry]) => [id, new Set(entry.provenance)])),
  };
}
