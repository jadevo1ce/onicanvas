import { rocketTravelMaterialId, isRocketTravelMaterialId } from '../data/rocketTravelMaterials.mjs';
/** Shared wire validation for browser imports and server share uploads. No runtime normalization. */
const record = (value) => value != null && typeof value === 'object' && !Array.isArray(value);
const identity = (value) => typeof value === 'string' && value.length > 0 && value.length <= 128 && /^[A-Za-z0-9:_-]+$/u.test(value);
const ROCKET_PREFIX = 'rocket:';
const TRAVEL_PREFIX = 'RocketTravel:';
const configKeys = new Set([
  'instanceId', 'engineId', 'modules', 'loadMode', 'fuelMaterialId', 'engineFuelAmount', 'oxidizerId',
  'pilotMode', 'pilotSkill', 'missionControl', 'exhaustRecovery', 'exhaustEventMode',
  'exhaustTravelDistance', 'exhaustMissionInterval', 'exhaustRecoveryRate',
]);
const moduleKeys = new Set(['instanceId', 'moduleId', 'loadAmount']);

export function rocketConfigProblem(value) {
  if (!record(value) || Object.keys(value).some((key) => !configKeys.has(key))) return '火箭配置结构无效';
  if (!identity(value.instanceId) || !identity(value.engineId) || !identity(value.fuelMaterialId)) return '火箭配置缺少有效身份';
  if (!Array.isArray(value.modules) || value.modules.length > 256) return '火箭模块列表无效';
  const modules = new Set();
  for (const module of value.modules) {
    if (!record(module) || Object.keys(module).some((key) => !moduleKeys.has(key))
      || !identity(module.instanceId) || !identity(module.moduleId) || !Number.isFinite(module.loadAmount)
      || modules.has(module.instanceId)) return '火箭模块实例无效或身份重复';
    modules.add(module.instanceId);
  }
  // Finite but infeasible designs are intentional drafts, not corrupt files.
  if (!Number.isFinite(value.engineFuelAmount) || !Number.isFinite(value.pilotSkill)
    || (value.loadMode !== 'full' && value.loadMode !== 'custom')
    || !['Fertilizer', 'OxyRock', 'LiquidOxygen'].includes(value.oxidizerId)
    || (value.pilotMode !== 'piloted' && value.pilotMode !== 'autopilot')
    || typeof value.missionControl !== 'boolean'
    || (value.exhaustRecovery !== undefined && typeof value.exhaustRecovery !== 'boolean')
    || (value.exhaustEventMode !== undefined && !['launch', 'landing', 'both'].includes(value.exhaustEventMode))
    || (value.exhaustTravelDistance !== undefined && !Number.isFinite(value.exhaustTravelDistance))
    || (value.exhaustMissionInterval !== undefined && !Number.isFinite(value.exhaustMissionInterval))
    || (value.exhaustRecoveryRate !== undefined && !Number.isFinite(value.exhaustRecoveryRate))) return '火箭运行设置无效';
  return undefined;
}

/** Call after the general graph validator; handles both source systems and legacy folded views. */
export function rocketGraphProblem(nodes, edges, options = {}) {
  const byId = new Map();
  const allEdges = [];
  const collect = (items, links, depth = 0) => {
    if (depth > 24 || !Array.isArray(items) || !Array.isArray(links)) return false;
    allEdges.push(...links);
    for (const node of items) {
      if (!record(node) || !record(node.data)) return false;
      if (!byId.has(node.id)) byId.set(node.id, node);
      const child = node.data.kind === 'system' ? node.data.implementation : node.data.kind === 'group' ? node.data.subgraph : undefined;
      if (child && (!record(child) || !collect(child.nodes, child.edges, depth + 1))) return false;
    }
    return true;
  };
  if (!collect(nodes, edges)) return '火箭所属图结构无效';
  const rockets = new Map();
  const distances = new Map();
  for (const node of byId.values()) {
    const data = node.data;
    const isRocket = typeof data.processId === 'string' && data.processId.startsWith(ROCKET_PREFIX);
    const legacyDistance = typeof data.materialId === 'string' && data.materialId.startsWith(TRAVEL_PREFIX);
    const isDistance = isRocketTravelMaterialId(data.materialId);
    if (typeof data.materialId === 'string' && data.materialId.startsWith('RocketTravelByEngine:') && !isDistance) return '未知的火箭航行资源';
    if (legacyDistance && !options.legacyInstanceTravel) return '旧火箭航行身份需要按版本迁移';
    if (isDistance && options.legacyInstanceTravel) return '旧版本不能声明按引擎分类的航行资源';
    if (isRocket || isDistance || legacyDistance || data.rocket !== undefined) {
      if (options.allowRockets === false) return '旧版本不能声明火箭或实例航行距离';
    }
    if (isRocket || data.rocket !== undefined) {
      if (data.kind !== 'process' || !isRocket) return '火箭配置只能属于火箭过程';
      const problem = rocketConfigProblem(data.rocket);
      if (problem) return problem;
      if (data.processId !== `${ROCKET_PREFIX}${data.rocket.engineId}`) return '火箭引擎与过程身份不一致';
      if (rockets.has(data.rocket.instanceId)) return '火箭实例身份重复';
      if (options.legacyInstanceTravel && ((data.count !== undefined && data.count !== 1) || data.pinned === false
        || (data.mode !== undefined && data.mode !== 'run') || data.testDriver !== undefined
        || (data.recipeIds !== undefined && (!Array.isArray(data.recipeIds) || data.recipeIds.length > 1
          || data.recipeIds.some((id) => id !== data.processId))))) return '火箭必须保持单艘固定实例';
      if ((data.count !== undefined && (!Number.isFinite(data.count) || data.count < 0
        || (!options.allowOversizedRocketCount && data.count > 1)))
        || (data.pinned !== undefined && typeof data.pinned !== 'boolean')
        || (data.mode !== undefined && data.mode !== 'run') || data.testDriver !== undefined
        || (data.recipeIds !== undefined && (!Array.isArray(data.recipeIds) || data.recipeIds.length > 1
          || data.recipeIds.some((id) => id !== data.processId)))) return '火箭数量或配方设置无效';
      rockets.set(data.rocket.instanceId, node.id);
    }
    if (isDistance) {
      if (data.kind !== 'material' || ['temperature', 'itemMaterial', 'testMaterial'].some((field) => data[field] !== undefined)) return '航行资源不能携带物理材料属性';
    }
    if (legacyDistance) {
      const owner = data.materialId.slice(TRAVEL_PREFIX.length);
      if (data.kind !== 'material' || !identity(owner)) return '火箭航行距离身份无效';
      if (['externalPort', 'transport', 'temperature', 'itemMaterial', 'testMaterial'].some((field) => data[field] !== undefined)) {
        return '火箭航行距离不能携带物理材料或外部供需设置';
      }
      if (distances.has(owner)) return '同一火箭不能保存多个独立航行距离节点';
      distances.set(owner, node.id);
    }
  }
  for (const [instanceId, distanceNodeId] of distances) {
    const ownerNodeId = rockets.get(instanceId);
    if (!ownerNodeId) return '火箭航行距离缺少所属火箭';
    let incoming = 0;
    for (const edge of allEdges) {
      if (edge.source !== distanceNodeId && edge.target !== distanceNodeId) continue;
      if (edge.data?.fold === true) continue; // General ownership validation checks these views.
      if (edge.source !== ownerNodeId || edge.target !== distanceNodeId
        || edge.data?.driver !== undefined || ++incoming > 1) return '火箭航行距离只能连接其所属火箭的唯一输出';
    }
  }
  return undefined;
}

/** Upgrade validated v11 graphs without merging nodes or changing their positions/edges. */
export function migrateLegacyRocketTravelGraph(nodes, edges) {
  const problem = rocketGraphProblem(nodes, edges, { legacyInstanceTravel: true });
  if (problem) throw new Error(problem);
  const engines = new Map();
  const visit = (items) => items.forEach(({ data }) => {
    if (data.rocket) engines.set(data.rocket.instanceId, data.rocket.engineId);
    const child = data.implementation ?? data.subgraph;
    if (child) visit(child.nodes);
  });
  visit(nodes);
  const rewrite = (items) => items.map((node) => {
    const data = { ...node.data };
    if (typeof data.materialId === 'string' && data.materialId.startsWith(TRAVEL_PREFIX)) {
      data.materialId = rocketTravelMaterialId(engines.get(data.materialId.slice(TRAVEL_PREFIX.length)));
    }
    // Old clients imposed one craft; retain that operating point as an editable pin.
    if (data.rocket) { data.count = 1; data.pinned = true; }
    for (const key of ['implementation', 'subgraph']) {
      if (data[key]) data[key] = { ...data[key], nodes: rewrite(data[key].nodes) };
    }
    return { ...node, data };
  });
  return { nodes: rewrite(nodes), edges };
}

/** v12 allowed one configured craft node to scale beyond one equivalent rocket. */
export function migrateRocketCountCapGraph(nodes, edges) {
  const problem = rocketGraphProblem(nodes, edges, { allowOversizedRocketCount: true });
  if (problem) throw new Error(problem);
  const rewrite = (items) => items.map((node) => {
    const data = { ...node.data };
    if (data.rocket && typeof data.count === 'number' && data.count > 1) data.count = 1;
    for (const key of ['implementation', 'subgraph']) {
      if (data[key]) data[key] = { ...data[key], nodes: rewrite(data[key].nodes) };
    }
    return { ...node, data };
  });
  return { nodes: rewrite(nodes), edges };
}
