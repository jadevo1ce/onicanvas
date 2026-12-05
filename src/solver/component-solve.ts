import type { Graph, Mat } from './linsolve';

/**
 * Provider/管线投影后的独立线性分量。
 *
 * 必须按 Driver ↔ Material 的实际求解依赖拆分，而不是按画布可见边：
 * 非零净系数、断点的两侧吞吐、隐藏转换、同一 Driver 的多配方及共享 pool:*
 * 都会自然保留在同一分量。
 */
export interface LinearGraphComponent {
  key: string;
  graph: Graph;
  driverIds: string[];
  materials: Mat[];
}

export interface LinearComponentSolveCacheStats {
  hits: number;
  misses: number;
  size: number;
}

/**
 * 分量求解结果的有界 LRU。
 *
 * 缓存值必须能被 structuredClone；写入与命中时都返回独立副本，避免求解结果在
 * 后续发布/诊断阶段被修改后污染下一次计算。
 */
export interface LinearComponentSolveCache<T> {
  readonly size: number;
  clear(): void;
  delete(key: string): boolean;
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  stats(): LinearComponentSolveCacheStats;
}

/** 求解流程、目标顺序或数值语义变化时必须递增。 */
export const LINEAR_COMPONENT_CACHE_SCHEMA = 13;

/** 创建最多保留 `maxEntries` 项的分量结果缓存。 */
export function createLinearComponentSolveCache<T>(
  maxEntries = 64,
): LinearComponentSolveCache<T> {
  const limit = Number.isFinite(maxEntries) ? Math.max(1, Math.floor(maxEntries)) : 64;
  const entries = new Map<string, T>();
  let hits = 0;
  let misses = 0;

  return {
    get size() { return entries.size; },
    clear: () => entries.clear(),
    delete: (key) => entries.delete(key),
    get: (key) => {
      if (!entries.has(key)) {
        misses++;
        return undefined;
      }
      const value = entries.get(key) as T;
      // Map 的插入顺序充当 LRU 顺序；命中后移动到最新位置。
      entries.delete(key);
      entries.set(key, value);
      hits++;
      return structuredClone(value);
    },
    set: (key, value) => {
      entries.delete(key);
      entries.set(key, structuredClone(value));
      while (entries.size > limit) {
        entries.delete(entries.keys().next().value!);
      }
    },
    stats: () => ({ hits, misses, size: entries.size }),
  };
}

export interface LinearComponentSolveCacheKeyContext {
  /** 已筛选为当前分量涉及的“可条件外补”物质。 */
  conditionalInputMaterials: readonly Mat[];
  /** 已筛选为当前分量涉及、且来自当前画布的“可条件外补”物质。 */
  canvasConditionalInputMaterials: readonly Mat[];
  /** 精确证书会改变可发布状态与最优面，必须与线上数值模式分开缓存。 */
  exactVerification?: boolean;
}

/**
 * 对 JSON-like 求解输入做无损、无哈希碰撞的稳定编码。
 *
 * 对象与数组顺序都保留：Graph 的 rates 键序和 Driver/Boundary 顺序仍会影响结果的
 * 公开排列，不能把它们擅自视作同一个调用。与 JSON.stringify 不同，这里也区分
 * undefined、NaN、正负 Infinity、-0 与 0。
 */
function stableCacheValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return 'number:NaN';
    if (value === Infinity) return 'number:+Infinity';
    if (value === -Infinity) return 'number:-Infinity';
    if (Object.is(value, -0)) return 'number:-0';
    return `number:${value}`;
  }
  if (typeof value === 'string') return `string:${JSON.stringify(value)}`;
  if (typeof value === 'boolean') return value ? 'boolean:true' : 'boolean:false';
  if (Array.isArray(value)) return `array:[${value.map(stableCacheValue).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `object:{${Object.keys(record).map((key) => (
      `${JSON.stringify(key)}:${stableCacheValue(record[key])}`
    )).join(',')}}`;
  }
  return `${typeof value}:${String(value)}`;
}

/**
 * 生成分量求解缓存键。使用完整编码而不是短哈希，排除哈希碰撞复用错误结果。
 * 条件输入在语义上是集合，因此在键中排序、去重；调用方只应传当前分量相关项。
 */
export function linearComponentSolveCacheKey(
  graph: Graph,
  context: LinearComponentSolveCacheKeyContext,
): string {
  const normalizeMaterials = (materials: readonly Mat[]) => [...new Set(materials)].sort();
  return stableCacheValue({
    schema: LINEAR_COMPONENT_CACHE_SCHEMA,
    graph,
    conditionalInputMaterials: normalizeMaterials(context.conditionalInputMaterials),
    canvasConditionalInputMaterials: normalizeMaterials(context.canvasConditionalInputMaterials),
    exactVerification: context.exactVerification === true,
  });
}

/** 不进入普通线性 rates、但会在后续侧车/发布阶段形成依赖的关系。 */
export type AdditionalLinearIncidence =
  | { driverId: string; material: Mat }
  | { driverId: string; peerDriverId: string };

/** 把完整线性 Graph 切成互不共享 Driver/Material 的连通分量。 */
export function partitionLinearGraph(
  graph: Graph,
  additionalIncidences: readonly AdditionalLinearIncidence[] = [],
): LinearGraphComponent[] {
  if (graph.drivers.length === 0 && graph.boundaries.length === 0) {
    return [{ key: 'empty', graph, driverIds: [], materials: [] }];
  }

  const adjacency = new Map<string, Set<string>>();
  const driverVertex = (index: number) => `driver\u0000${index}`;
  const materialVertex = (material: Mat) => `material\u0000${material}`;
  const ensure = (vertex: string) => {
    if (!adjacency.has(vertex)) adjacency.set(vertex, new Set());
  };
  const connect = (left: string, right: string) => {
    ensure(left);
    ensure(right);
    adjacency.get(left)!.add(right);
    adjacency.get(right)!.add(left);
  };

  const driverIndexById = new Map<string, number>();
  graph.drivers.forEach((driver, index) => {
    driverIndexById.set(driver.id, index);
    const vertex = driverVertex(index);
    ensure(vertex);
    // 同一个 Driver 的配方共享总规模、整数与容量约束。即使两条配方没有共同物质，
    // 也必须由 Driver 顶点保持在同一分量。零系数不是方程 incidence，不能粘合独立图。
    for (const recipe of driver.recipes) {
      for (const [material, rate] of Object.entries(recipe.rates)) {
        if (rate !== 0) connect(vertex, materialVertex(material));
      }
      // 同材进出即使净系数为 0 仍共享物质状态和真实吞吐。普通节点及运输
      // 引用必须保持相同依赖，不能把有共同物质的过程拆开分别求解或缓存。
      for (const [material, flow] of Object.entries(recipe.materialFlows ?? {})) {
        if (flow.input > 0 || flow.output > 0) {
          connect(vertex, materialVertex(material));
        }
      }
    }
  });
  for (const boundary of graph.boundaries) ensure(materialVertex(boundary.material));
  // 例如 thermalPending Heat 边不进入普通 LP，却会在后续热学方程中共享同一 Heat
  // 节点；同一可见节点的合成 Driver 也可以只在发布阶段建立依赖。
  for (const incidence of additionalIncidences) {
    const index = driverIndexById.get(incidence.driverId);
    if (index == null) continue;
    if ('material' in incidence) {
      connect(driverVertex(index), materialVertex(incidence.material));
    } else {
      const peerIndex = driverIndexById.get(incidence.peerDriverId);
      if (peerIndex != null) connect(driverVertex(index), driverVertex(peerIndex));
    }
  }

  const seen = new Set<string>();
  const components: LinearGraphComponent[] = [];
  for (const start of adjacency.keys()) {
    if (seen.has(start)) continue;
    const queue = [start];
    const driverIndices: number[] = [];
    const materials: Mat[] = [];
    seen.add(start);
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const vertex = queue[cursor];
      if (vertex.startsWith('driver\u0000')) {
        driverIndices.push(Number(vertex.slice('driver\u0000'.length)));
      } else if (vertex.startsWith('material\u0000')) {
        materials.push(vertex.slice('material\u0000'.length));
      }
      for (const neighbor of adjacency.get(vertex) ?? []) {
        if (seen.has(neighbor)) continue;
        seen.add(neighbor);
        queue.push(neighbor);
      }
    }

    driverIndices.sort((left, right) => left - right);
    const materialSet = new Set(materials);
    const drivers = driverIndices.map((index) => graph.drivers[index]);
    const boundaries = graph.boundaries.filter((boundary) => materialSet.has(boundary.material));
    const strictClosedMaterials = graph.strictClosedMaterials?.filter((material) => materialSet.has(material));
    const mustProcessMaterials = graph.mustProcessMaterials?.filter((material) => materialSet.has(material));
    const identities = [
      ...drivers.map((driver) => `driver:${driver.id}`),
      ...materials.map((material) => `material:${material}`),
    ].sort();
    components.push({
      key: identities[0] ?? `component:${components.length}`,
      graph: { drivers, boundaries, ...(strictClosedMaterials?.length ? { strictClosedMaterials } : {}),
        ...(mustProcessMaterials?.length ? { mustProcessMaterials } : {}) },
      driverIds: drivers.map((driver) => driver.id),
      materials,
    });
  }

  components.sort((left, right) => left.key.localeCompare(right.key));
  return components;
}
