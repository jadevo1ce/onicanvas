import type {
  Boundary,
  DriverNode,
  Graph,
  Mat,
  SolveResult,
  SolverConstraintRef,
} from '../linsolve';
import { solveIntMinMax } from '../linsolve';
import type {
  AppDiagnostic,
  DiagnosticRemedy,
  DiagnosticSubject,
  DiagnosticSubjectRole,
} from '../../diagnostics/types';
import { stronglyConnectedComponents } from './stronglyConnected';
import { analyzeProcessingBlockers } from './analyzeProcessingBlockers';

const FLOW_TOL = 1e-6;

export interface AnalyzeSolverConflictOptions {
  canvasMaterialIds: ReadonlySet<string>;
  canvasProcessIds: ReadonlySet<string>;
  maxCounterfactualSolves?: number;
  /** 与主求解一致的整数搜索预算；预算耗尽的反事实不能作为“修复已验证”的证据。 */
  maxIntegerSearchNodes?: number;
  excludedMaterials?: ReadonlySet<string>;
  probeBudget?: { remaining: number };
  stats?: { counterfactualSolves: number };
}

interface BalanceProbe {
  materialNodeId: string;
  externalFlow: number;
  supply: number;
  demand: number;
  result: SolveResult;
}

interface RecipeTopology {
  componentByMaterial: Map<string, number>;
  componentMaterials: Map<number, string[]>;
  componentDrivers: Map<number, string[]>;
  componentHasCycle: Set<number>;
}

const unique = <T>(values: Iterable<T>): T[] => Array.from(new Set(values));

function subjectPriority(role: DiagnosticSubjectRole): number {
  if (role === 'imbalanced-material') return 5;
  if (role === 'cause') return 4;
  if (role === 'cycle-member') return 3;
  if (role === 'repair-target') return 2;
  return 1;
}

function uniqueSubjects(subjects: DiagnosticSubject[]): DiagnosticSubject[] {
  const best = new Map<string, DiagnosticSubject>();
  for (const subject of subjects) {
    const current = best.get(subject.nodeId);
    if (!current || subjectPriority(subject.role) > subjectPriority(current.role)) {
      best.set(subject.nodeId, subject);
    }
  }
  return [...best.values()];
}

function freeBoundaryGraph(graph: Graph, material: Mat): Graph {
  return {
    ...graph,
    boundaries: [
      ...graph.boundaries.filter((boundary) => boundary.material !== material),
      { material, importPriority: 1 },
    ],
  };
}

function patchDriver(
  graph: Graph,
  driverId: string,
  patch: (driver: DriverNode) => DriverNode,
): Graph {
  return {
    ...graph,
    drivers: graph.drivers.map((driver) => driver.id === driverId ? patch(driver) : driver),
  };
}

function fullBalanceBoundary(boundary: Boundary | undefined): boolean {
  return !!boundary
    && boundary.fixedValue == null
    && boundary.maxImport == null
    && boundary.minExport == null
    && !boundary.exportOnly
    && !boundary.importOnly;
}

function configuredCycleBreakpoint(boundary: Boundary | undefined): boolean {
  if (!boundary) return false;
  if (fullBalanceBoundary(boundary)) return true;
  return !!(boundary.exportOnly || boundary.importOnly)
    && boundary.directionOrigin != null
    && boundary.directionOrigin !== 'solver';
}

function signedBoundaryLimit(boundary: Boundary | undefined): number | undefined {
  if (!boundary) return undefined;
  if (boundary.maxImport != null) return Math.max(0, boundary.maxImport);
  if (boundary.minExport != null) return -Math.max(0, boundary.minExport);
  return boundary.fixedValue;
}

function scaleOf(result: SolveResult, driverId: string): number {
  return result.scales
    .filter((scale) => scale.driver === driverId)
    .reduce((sum, scale) => sum + scale.value, 0);
}

function materialBalance(graph: Graph, result: SolveResult, material: Mat): { supply: number; demand: number } {
  const scales = new Map(result.scales.map((scale) => [`${scale.driver}\u0000${scale.recipe}`, scale.value] as const));
  let supply = 0;
  let demand = 0;
  for (const driver of graph.drivers) {
    for (const recipe of driver.recipes) {
      const scale = scales.get(`${driver.id}\u0000${recipe.id}`);
      if (scale == null || !Number.isFinite(scale)) continue;
      const rate = recipe.rates[material] ?? 0;
      if (rate > 0) supply += rate * scale;
      else if (rate < 0) demand += -rate * scale;
    }
  }
  return { supply, demand };
}

function recipeTopology(graph: Graph): RecipeTopology {
  const adjacency = new Map<string, Set<string>>();
  const recipeDriver = new Map<string, string>();
  const materialByKey = new Map<string, string>();
  const addNode = (node: string) => {
    if (!adjacency.has(node)) adjacency.set(node, new Set());
  };
  const addEdge = (from: string, to: string) => {
    addNode(from);
    addNode(to);
    adjacency.get(from)!.add(to);
  };

  graph.drivers.forEach((driver, driverIndex) => {
    driver.recipes.forEach((recipe, recipeIndex) => {
      const recipeKey = `recipe\u0000${driverIndex}\u0000${recipeIndex}`;
      recipeDriver.set(recipeKey, driver.id);
      addNode(recipeKey);
      for (const [material, rate] of Object.entries(recipe.rates)) {
        if (Math.abs(rate) <= FLOW_TOL) continue;
        const materialKey = `material\u0000${material}`;
        materialByKey.set(materialKey, material);
        if (rate < 0) addEdge(materialKey, recipeKey);
        else addEdge(recipeKey, materialKey);
      }
    });
  });

  const components = stronglyConnectedComponents(adjacency);
  const componentByMaterial = new Map<string, number>();
  const componentMaterials = new Map<number, string[]>();
  const componentDrivers = new Map<number, string[]>();
  const componentHasCycle = new Set<number>();
  components.forEach((component, index) => {
    if (component.length > 1 || component.some((node) => adjacency.get(node)?.has(node))) {
      componentHasCycle.add(index);
    }
    const materials = unique(component.map((node) => materialByKey.get(node)).filter((value): value is string => !!value));
    const drivers = unique(component.map((node) => recipeDriver.get(node)).filter((value): value is string => !!value));
    componentMaterials.set(index, materials);
    componentDrivers.set(index, drivers);
    for (const material of materials) componentByMaterial.set(material, index);
  });
  return { componentByMaterial, componentMaterials, componentDrivers, componentHasCycle };
}

function synthesizeConstraints(graph: Graph, result: SolveResult): SolverConstraintRef[] {
  if (result.conflict?.constraints?.length) return result.conflict.constraints;
  const constraints: SolverConstraintRef[] = [];
  for (const driverId of result.conflict?.driverIds ?? []) {
    const driver = graph.drivers.find((candidate) => candidate.id === driverId);
    if (driver?.fixedCount != null) {
      const origin = driver.fixedCountOrigin ?? 'user';
      constraints.push(origin === 'solver'
        ? {
            id: `driver:${driverId}:fixed-count`,
            kind: 'derived-integer-count',
            driverId,
            value: driver.fixedCount,
            origin: 'solver',
          }
        : {
            id: `driver:${driverId}:fixed-count`,
            kind: 'fixed-process-count',
            driverId,
            value: driver.fixedCount,
            origin: 'user',
          });
    } else if (driver?.capCount != null) {
      constraints.push({
        id: `driver:${driverId}:capacity`,
        kind: 'process-capacity',
        driverId,
        value: driver.capCount,
        origin: 'user',
      });
    }
  }
  for (const material of result.conflict?.materialIds ?? []) {
    const boundary = graph.boundaries.find((candidate) => candidate.material === material);
    const fixedValue = signedBoundaryLimit(boundary);
    if (fixedValue != null) {
      constraints.push({
        id: `boundary:${material}:fixed`,
        kind: 'fixed-boundary',
        material,
        value: fixedValue,
        origin: 'user',
      });
    } else if (boundary?.exportOnly || boundary?.importOnly) {
      constraints.push({
        id: `boundary:${material}:${boundary.exportOnly ? 'export-only' : 'import-only'}`,
        kind: 'boundary-direction',
        material,
        direction: boundary.exportOnly ? 'export-only' : 'import-only',
        origin: boundary.directionOrigin ?? 'user',
      });
    }
  }
  return constraints;
}

function constraintNodeIds(
  constraints: SolverConstraintRef[],
  options: AnalyzeSolverConflictOptions,
): string[] {
  return unique(constraints.flatMap((constraint) => {
    if ('driverId' in constraint) return options.canvasProcessIds.has(constraint.driverId) ? [constraint.driverId] : [];
    return options.canvasMaterialIds.has(constraint.material) ? [constraint.material] : [];
  }));
}

export function analyzeSolverConflict(
  graph: Graph,
  result: SolveResult,
  options: AnalyzeSolverConflictOptions,
): AppDiagnostic[] {
  if (result.status !== 'conflict') return [];

  const blockers = analyzeProcessingBlockers(graph, options);
  if (blockers.length) return blockers;

  const constraints = synthesizeConstraints(graph, result);
  let remainingSolves = options.maxCounterfactualSolves ?? 12;
  const solvePatched = (patched: Graph): SolveResult | undefined => {
    if (remainingSolves <= 0 || (options.probeBudget?.remaining ?? 1) <= 0) return undefined;
    remainingSolves--;
    if (options.probeBudget) options.probeBudget.remaining--;
    if (options.stats) options.stats.counterfactualSolves++;
    try {
      const patchedResult = solveIntMinMax(patched, {
        maxSearchNodes: options.maxIntegerSearchNodes,
        exactVerification: false,
      });
      return patchedResult.integerSearch?.complete === false || patchedResult.verification?.complete === false
        ? undefined : patchedResult;
    } catch {
      return undefined;
    }
  };

  const visibleConstraintNodes = constraintNodeIds(constraints, options);
  const constraintEvidence = { kind: 'constraints' as const, constraints };

  // 玩家设置的单向口属于最具体的失败原因；模型/取整器内部方向约束不能冒充玩家配置。
  for (const constraint of constraints) {
    if (constraint.kind !== 'boundary-direction' || constraint.origin !== 'user') continue;
    if (!options.canvasMaterialIds.has(constraint.material)) continue;
    const patchedResult = solvePatched(freeBoundaryGraph(graph, constraint.material));
    if (!patchedResult || patchedResult.status === 'conflict') continue;
    const external = patchedResult.externals.find((candidate) => candidate.material === constraint.material)?.value;
    const required = (external ?? 0) >= 0 ? 'input' as const : 'output' as const;
    const configured = constraint.direction === 'export-only' ? 'output' as const : 'input' as const;
    return [{
      id: `solver.boundary-direction:${constraint.material}`,
      code: 'solver.boundary-direction',
      source: 'solver',
      severity: 'error',
      blocking: true,
      subjects: [{ nodeId: constraint.material, role: 'imbalanced-material' }],
      evidence: [
        constraintEvidence,
        {
          kind: 'boundary-direction',
          materialNodeId: constraint.material,
          configured,
          required,
          ...(external != null ? { value: Math.abs(external) } : {}),
        },
      ],
      remedies: [{
        id: `relax-direction:${constraint.material}`,
        action: { kind: 'relax-boundary-direction', materialNodeId: constraint.material, direction: required },
        verification: 'resolves',
        rank: 10,
        ...(external != null && Math.abs(external) > FLOW_TOL ? {
          prediction: {
            externalFlow: {
              materialNodeId: constraint.material,
              direction: required,
              value: Math.abs(external),
            },
          },
        } : {}),
      }],
    }];
  }

  // 上限冲突先于通用物料失衡：放开 cap 后可直接得到所需容量。
  for (const constraint of constraints) {
    if (constraint.kind !== 'process-capacity') continue;
    if (!options.canvasProcessIds.has(constraint.driverId)) continue;
    const withoutCap = patchDriver(graph, constraint.driverId, (driver) => ({ ...driver, capCount: undefined }));
    const unconstrained = solvePatched(withoutCap);
    if (!unconstrained || unconstrained.status === 'conflict') continue;
    const required = scaleOf(unconstrained, constraint.driverId);
    if (!Number.isFinite(required) || required <= constraint.value + FLOW_TOL) continue;
    return [{
      id: `solver.capacity-insufficient:${constraint.driverId}`,
      code: 'solver.capacity-insufficient',
      source: 'solver',
      severity: 'error',
      blocking: true,
      subjects: [{ nodeId: constraint.driverId, role: 'cause' }],
      evidence: [
        constraintEvidence,
        {
          kind: 'capacity',
          processNodeId: constraint.driverId,
          capacity: constraint.value,
          required,
        },
      ],
      remedies: [],
    }];
  }

  const fixedBoundaryConstraints = constraints.filter((constraint) => constraint.kind === 'fixed-boundary');
  const userFixedDriverConstraints = constraints.filter((constraint) => constraint.kind === 'fixed-process-count');
  if (fixedBoundaryConstraints.length >= 2 && userFixedDriverConstraints.length === 0) {
    const remedies: DiagnosticRemedy[] = [];
    for (const constraint of fixedBoundaryConstraints) {
      if (!options.canvasMaterialIds.has(constraint.material)) continue;
      const patched = solvePatched(freeBoundaryGraph(graph, constraint.material));
      if (!patched || patched.status === 'conflict') continue;
      const external = patched?.externals.find((candidate) => candidate.material === constraint.material)?.value;
      remedies.push({
        id: `release-boundary:${constraint.material}`,
        action: {
          kind: 'release-boundary-pin',
          materialNodeId: constraint.material,
          direction: (external ?? 0) > 0 ? 'input' : 'output',
        },
        verification: 'resolves',
        rank: 30,
        ...(external != null && Math.abs(external) > FLOW_TOL ? {
          prediction: {
            externalFlow: {
              materialNodeId: constraint.material,
              direction: external > 0 ? 'input' : 'output',
              value: Math.abs(external),
            },
          },
        } : {}),
      });
    }
    return [{
      id: `solver.fixed-targets-incompatible:${fixedBoundaryConstraints.map((constraint) => constraint.material).sort().join('|')}`,
      code: 'solver.fixed-targets-incompatible',
      source: 'solver',
      severity: 'error',
      blocking: true,
      subjects: fixedBoundaryConstraints
        .filter((constraint) => options.canvasMaterialIds.has(constraint.material))
        .map((constraint) => ({ nodeId: constraint.material, role: 'cause' as const })),
      evidence: [constraintEvidence],
      remedies,
    }];
  }

  const coreDriverIds = new Set(constraints
    .filter((constraint): constraint is Extract<SolverConstraintRef, { driverId: string }> => 'driverId' in constraint)
    .map((constraint) => constraint.driverId));
  const boundaryByMaterial = new Map(graph.boundaries.map((boundary) => [boundary.material, boundary] as const));
  const materialUsage = new Map<string, { produced: boolean; consumed: boolean; touchesCore: boolean }>();
  for (const driver of graph.drivers) {
    for (const recipe of driver.recipes) {
      for (const [material, rate] of Object.entries(recipe.rates)) {
        if (Math.abs(rate) <= FLOW_TOL) continue;
        const usage = materialUsage.get(material) ?? { produced: false, consumed: false, touchesCore: false };
        if (rate > 0) usage.produced = true;
        if (rate < 0) usage.consumed = true;
        if (coreDriverIds.has(driver.id)) usage.touchesCore = true;
        materialUsage.set(material, usage);
      }
    }
  }

  const balanceCandidates = [...materialUsage.entries()]
    .filter(([material, usage]) => (
      options.canvasMaterialIds.has(material)
      && usage.produced
      && usage.consumed
      && !fullBalanceBoundary(boundaryByMaterial.get(material))
    ))
    .sort((left, right) => Number(right[1].touchesCore) - Number(left[1].touchesCore))
    .map(([material]) => material);

  const balanceProbes: BalanceProbe[] = [];
  for (const materialNodeId of balanceCandidates) {
    if (remainingSolves <= 0 || (options.probeBudget?.remaining ?? 1) <= 0) break;
    // Preserve the old heavy-probe order and candidate slots. Skipping an
    // invalid closed-row patch must not unlock expensive new MIP probes later.
    // Inspection targets below have their own cheap, setting-based ordering.
    if (graph.strictClosedMaterials?.includes(materialNodeId)) { remainingSolves--; continue; }
    const patchedGraph = freeBoundaryGraph(graph, materialNodeId);
    const patchedResult = solvePatched(patchedGraph);
    if (!patchedResult || patchedResult.status === 'conflict') continue;
    const externalFlow = patchedResult.externals.find((external) => external.material === materialNodeId)?.value ?? 0;
    if (!Number.isFinite(externalFlow) || Math.abs(externalFlow) <= FLOW_TOL) continue;
    const { supply, demand } = materialBalance(patchedGraph, patchedResult, materialNodeId);
    balanceProbes.push({ materialNodeId, externalFlow, supply, demand, result: patchedResult });
  }

  const topology = recipeTopology(graph);
  const cycleProbeGroups = new Map<number, BalanceProbe[]>();
  for (const probe of balanceProbes) {
    const component = topology.componentByMaterial.get(probe.materialNodeId);
    if (component == null || !topology.componentHasCycle.has(component)) continue;
    const drivers = topology.componentDrivers.get(component) ?? [];
    if (!drivers.some((driverId) => coreDriverIds.has(driverId))) continue;
    const materials = topology.componentMaterials.get(component) ?? [];
    // 玩家/模型已经放置的单向断点也足以说明“环已经被有意截断”。方向不够时应诊断为
    // 具体的物料短缺/盈余，而不是再次要求用户给同一个环添加平衡断点。
    if (materials.some((material) => configuredCycleBreakpoint(boundaryByMaterial.get(material)))) continue;
    const group = cycleProbeGroups.get(component) ?? [];
    group.push(probe);
    cycleProbeGroups.set(component, group);
  }
  const cycleGroup = [...cycleProbeGroups.entries()]
    .sort((left, right) => right[1].length - left[1].length)[0];
  if (cycleGroup) {
    const [component, probes] = cycleGroup;
    const materialNodeIds = (topology.componentMaterials.get(component) ?? [])
      .filter((material) => options.canvasMaterialIds.has(material));
    const driverIds = (topology.componentDrivers.get(component) ?? [])
      .filter((driver) => options.canvasProcessIds.has(driver));
    return [{
      id: `solver.cycle-needs-balance:${materialNodeIds.slice().sort().join('|')}`,
      code: 'solver.cycle-needs-balance',
      source: 'solver',
      severity: 'error',
      blocking: true,
      subjects: uniqueSubjects([
        ...driverIds.map((nodeId) => ({ nodeId, role: 'cause' as const })),
        ...materialNodeIds.map((nodeId) => ({ nodeId, role: 'cycle-member' as const })),
        ...probes.map((probe) => ({ nodeId: probe.materialNodeId, role: 'repair-target' as const })),
      ]),
      evidence: [
        constraintEvidence,
        { kind: 'cycle', materialNodeIds, driverIds },
      ],
      remedies: probes.map((probe, index) => ({
        id: `set-balance:${probe.materialNodeId}`,
        action: {
          kind: 'set-material-balance',
          materialNodeId: probe.materialNodeId,
          direction: probe.externalFlow > 0 ? 'input' : 'output',
        },
        verification: 'resolves',
        rank: 20 + index,
        prediction: {
          externalFlow: {
            materialNodeId: probe.materialNodeId,
            direction: probe.externalFlow > 0 ? 'input' : 'output',
            value: Math.abs(probe.externalFlow),
          },
        },
      })),
    }];
  }

  const processRemedies: DiagnosticRemedy[] = [];
  for (const constraint of userFixedDriverConstraints) {
    if (!options.canvasProcessIds.has(constraint.driverId)) continue;
    const released = patchDriver(graph, constraint.driverId, (driver) => ({
      ...driver,
      fixedCount: undefined,
      fixedCountOrigin: undefined,
    }));
    const releasedResult = solvePatched(released);
    if (releasedResult && releasedResult.status !== 'conflict'
      && scaleOf(releasedResult, constraint.driverId) > FLOW_TOL) {
      processRemedies.push({
        id: `release-process:${constraint.driverId}`,
        action: { kind: 'release-process-count', processNodeId: constraint.driverId },
        verification: 'resolves',
        rank: 30,
        prediction: {
          processScale: {
            processNodeId: constraint.driverId,
            value: scaleOf(releasedResult, constraint.driverId),
          },
        },
      });
    }
  }

  if (result.conflict?.phase === 'integer-rounding') {
    const processNodeIds = constraints
      .filter((constraint) => constraint.kind === 'derived-integer-count')
      .map((constraint) => constraint.driverId)
      .filter((driverId) => options.canvasProcessIds.has(driverId));
    return [{
      id: `solver.integer-infeasible:${processNodeIds.slice().sort().join('|') || 'graph'}`,
      code: 'solver.integer-infeasible',
      source: 'solver',
      severity: 'error',
      blocking: true,
      subjects: uniqueSubjects([
        ...visibleConstraintNodes.map((nodeId) => ({ nodeId, role: 'cause' as const })),
        ...balanceProbes.map((probe) => ({ nodeId: probe.materialNodeId, role: 'repair-target' as const })),
      ]),
      evidence: [
        constraintEvidence,
        { kind: 'integer', processNodeIds },
      ],
      remedies: [
        ...processRemedies,
        ...balanceProbes.map((probe, index): DiagnosticRemedy => ({
          id: `set-balance:${probe.materialNodeId}`,
          action: {
            kind: 'set-material-balance',
            materialNodeId: probe.materialNodeId,
            direction: probe.externalFlow > 0 ? 'input' : 'output',
          },
          verification: 'resolves',
          rank: 20 + index,
          prediction: {
            externalFlow: {
              materialNodeId: probe.materialNodeId,
              direction: probe.externalFlow > 0 ? 'input' : 'output',
              value: Math.abs(probe.externalFlow),
            },
          },
        })),
      ].sort((left, right) => left.rank - right.rank),
    }];
  }

  if (balanceProbes.length) {
    const primary = balanceProbes[0];
    const shortage = primary.externalFlow > 0;
    const code = shortage ? 'solver.material-shortage' as const : 'solver.material-surplus' as const;
    return [{
      id: `${code}:${primary.materialNodeId}`,
      code,
      source: 'solver',
      severity: 'error',
      blocking: true,
      subjects: uniqueSubjects([
        { nodeId: primary.materialNodeId, role: 'imbalanced-material' },
        ...visibleConstraintNodes.map((nodeId) => ({ nodeId, role: 'cause' as const })),
      ]),
      evidence: [
        constraintEvidence,
        {
          kind: 'material-balance',
          materialNodeId: primary.materialNodeId,
          supply: primary.supply,
          demand: primary.demand,
          externalFlow: primary.externalFlow,
        },
      ],
      remedies: [
        ...processRemedies,
        ...balanceProbes.map((probe, index): DiagnosticRemedy => ({
          id: `set-balance:${probe.materialNodeId}`,
          action: {
            kind: 'set-material-balance',
            materialNodeId: probe.materialNodeId,
            direction: probe.externalFlow > 0 ? 'input' : 'output',
          },
          verification: 'resolves',
          rank: 20 + index,
          prediction: {
            externalFlow: {
              materialNodeId: probe.materialNodeId,
              direction: probe.externalFlow > 0 ? 'input' : 'output',
              value: Math.abs(probe.externalFlow),
            },
          },
        })),
      ].sort((left, right) => left.rank - right.rank),
    }];
  }

  const checks: NonNullable<AppDiagnostic['checks']> = [];
  for (const material of [...(graph.mustProcessMaterials ?? [])].sort()) {
    if (options.canvasMaterialIds.has(material) && !options.excludedMaterials?.has(material)) {
      checks.push({ nodeId: material, setting: 'all', confidence: 'review' });
    }
  }
  for (const boundary of [...graph.boundaries].sort((left, right) => left.material.localeCompare(right.material))) {
    if (!options.canvasMaterialIds.has(boundary.material) || checks.some(check => check.nodeId === boundary.material)) continue;
    const limit = signedBoundaryLimit(boundary);
    if (limit != null) checks.push({ nodeId: boundary.material,
      setting: limit >= 0 ? 'supply' : 'demand', confidence: 'review' });
    else if (boundary.directionOrigin === 'user' && (boundary.exportOnly || boundary.importOnly)) {
      checks.push({ nodeId: boundary.material, setting: 'direction', confidence: 'review' });
    }
  }
  for (const constraint of userFixedDriverConstraints) if (constraint.kind === 'fixed-process-count'
    && options.canvasProcessIds.has(constraint.driverId)) {
    checks.push({ nodeId: constraint.driverId, setting: 'quantity', confidence: 'review' });
  }
  return [{
    id: `solver.unknown-infeasible:${visibleConstraintNodes.slice().sort().join('|') || 'graph'}`,
    code: 'solver.unknown-infeasible',
    source: 'solver',
    severity: 'error',
    blocking: true,
    subjects: visibleConstraintNodes.map((nodeId) => ({ nodeId, role: 'cause' })),
    evidence: [constraintEvidence],
    remedies: processRemedies.sort((left, right) => left.rank - right.rank),
    checks,
  }];
}
