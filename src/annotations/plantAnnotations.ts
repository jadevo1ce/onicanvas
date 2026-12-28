import type { PlantConfig } from '../types';
import { nameOf } from '../data/database';
import { runtimeT } from '../i18n/runtime';
import {
  OXY_CORAL_MIN_LUX,
  POLLINATORS,
  FOREST_TREE_MAX_BRANCHES,
  SEA_TREE_MAX_BRANCHES,
  SPACE_TREE_MAX_BRANCHES,
  SUPER_WORM_PLANT_ID,
  VINE_MAX_BRANCHES,
  clampForestTreeBranches,
  clampSeaTreeBranches,
  clampSpaceTreeBranches,
  clampSpaceTreeLux,
  clampVineBranches,
  farmStationTargetCount,
  farmStationToolsPerCycle,
  hasDivergentTending,
  isForestTreePlant,
  isGardenFoodPlant,
  isOxyCoralPlant,
  isSeaTreePlant,
  isSpaceTreePlant,
  isVineMotherPlant,
  isWheezewortPlant,
  mutationById,
  normalizeOxyCoralLitFraction,
  normalizeWheezewortGasId,
  normalizePlantPollination,
  plantHarvestModeAvailability,
  plantHarvestModeOf,
  plantHasActiveFarmStation,
  plantAllowsMutation,
  plantCarnivore,
  plantIrrigationEls,
  plantPorts,
  spaceTreeLightRequirement,
  spaceTreeLightSatisfied,
} from '../data/plantModel';
import { entityIcon, gameStatusAnnotation, iconAnnotation, materialOrderItems, orderAnnotation, statusAnnotation } from './helpers';
import type { AnnotationBinding, AnnotationContext, GraphAnnotation, GraphFieldBinding } from './types';

const pollinationGameTag = {
  sweetle: 'CREATURES.MODIFIERS.DIVERGENTPLANTTENDED',
  grubgrub: 'CREATURES.MODIFIERS.DIVERGENTPLANTTENDEDWORM',
  mimika: 'CREATURES.MODIFIERS.BUTTERFLYPOLLINATED',
} as const;

function statusAnnotations(ctx: AnnotationContext<PlantConfig>): GraphAnnotation[] {
  const { config, entityId } = ctx;
  const result: GraphAnnotation[] = [statusAnnotation({
    id: 'plant.cultivation',
    label: config.wild
      ? runtimeT('annotations', 'plant.wild', '野生')
      : runtimeT('annotations', 'plant.domesticated', '人工培育'),
    title: config.wild
      ? runtimeT('annotations', 'plant.wildTitle', '野生植物以 25% 速度生长，且不消耗人工灌溉与施肥。')
      : runtimeT('annotations', 'plant.domesticatedTitle', '人工培育植物以正常速度生长。'),
    order: 0,
  })];

  if (plantAllowsMutation(entityId)) {
    const mutation = mutationById(config.mutation);
    if (mutation) {
      result.push(statusAnnotation({
        id: 'plant.mutation',
        label: runtimeT('annotations', 'plant.mutation', '变异：{{mutation}}', { mutation: runtimeT('annotations', `plant.mutations.${mutation.id}`, mutation.name) }),
        title: runtimeT('annotations', 'plant.mutationTitle', '{{mutation}}变异株；变异植物不育，不产生种子。', { mutation: runtimeT('annotations', `plant.mutations.${mutation.id}`, mutation.name) }),
        order: 10,
      }));
    }
  }

  if (plantHasActiveFarmStation(entityId, config)) {
    result.push(gameStatusAnnotation({
      id: 'plant.farm-station',
      gameTag: 'DUPLICANTS.MODIFIERS.FARMTINKER',
      title: runtimeT('annotations', 'plant.farmStationTitle', '农业站提供农民的呵护，生长速度 +100%。'),
      order: 20,
    }));
  }

  const pollination = normalizePlantPollination(entityId, config.pollination);
  if (pollination) {
    const target = isForestTreePlant(entityId)
      ? runtimeT('annotations', 'plant.effectiveBranchesTarget', '{{count}} 根有效分枝', { count: clampForestTreeBranches(config.forestTreeBranches) })
      : isVineMotherPlant(entityId)
        ? runtimeT('annotations', 'plant.effectiveVinesTarget', '{{count}} 根有效藤蔓', { count: clampVineBranches(config.vineBranches) })
        : runtimeT('annotations', 'plant.plantTarget', '植株');
    const pollinator = runtimeT('annotations', `plant.pollinators.${pollination}`, POLLINATORS[pollination].label);
    result.push(gameStatusAnnotation({
      id: 'plant.pollination',
      gameTag: pollinationGameTag[pollination],
      fallbackLabel: runtimeT('annotations', 'plant.pollination', '授粉：{{pollinator}}', { pollinator }),
      title: runtimeT('annotations', 'plant.pollinationTitle', '{{pollinator}}为{{target}}提供完整授粉增速。', { pollinator, target }),
      order: 30,
    }));
  } else if (isGardenFoodPlant(entityId)) {
    result.push(statusAnnotation({
      id: 'plant.pollination-missing',
      label: runtimeT('annotations', 'plant.notPollinated', '未授粉：停产'),
      title: runtimeT('annotations', 'plant.notPollinatedTitle', '汗甜玉米必须授粉才能生长；当前完全停产。'),
      tone: 'negative',
      order: 31,
    }));
  }

  if (entityId === SUPER_WORM_PLANT_ID && !hasDivergentTending({ ...config, pollination })) {
    result.push(statusAnnotation({
      id: 'plant.divergent-tending-missing',
      label: runtimeT('annotations', 'plant.missingDivergentTending', '缺少虫类照料：停产'),
      title: runtimeT('annotations', 'plant.missingDivergentTendingTitle', '虫果芽需要甜素甲虫或虫果果虫照料。'),
      tone: 'negative',
      order: 32,
    }));
  }

  if (plantCarnivore(entityId) && !config.prey) {
    result.push(statusAnnotation({
      id: 'plant.prey-missing',
      label: runtimeT('annotations', 'plant.noPrey', '未选择猎物：停产'),
      title: runtimeT('annotations', 'plant.noPreyTitle', '尚未选择活体猎物，植物不会产出。'),
      tone: 'negative',
      order: 33,
    }));
  }

  const harvestAvailability = plantHarvestModeAvailability(entityId, config);
  const harvestMode = plantHarvestModeOf(entityId, config);
  if (config.output !== 'growth' && harvestAvailability !== 'unsupported') {
    result.push(statusAnnotation({
      id: 'plant.harvest-mode',
      label: harvestMode === 'natural'
        ? isSeaTreePlant(entityId)
          ? runtimeT('annotations', 'plant.harvestNaturalRelease', '收获：自然释放')
          : runtimeT('annotations', 'plant.harvestNaturalDrop', '收获：自然掉落')
        : runtimeT('annotations', 'plant.harvestManual', '收获：人工收割'),
      title: harvestMode === 'natural'
        ? runtimeT('annotations', 'plant.harvestNaturalTitle', '成熟后等待植物自身的自然掉落或释放机制。')
        : runtimeT('annotations', 'plant.harvestManualTitle', '成熟后由复制人立即完成收割。'),
      order: 34,
    }));
  }

  const farmingLevelZeroOutputs = config.considerSeeds && harvestMode === 'manual'
    ? plantPorts(entityId, { ...config, farmingLevel: 0 }).outputs
    : [];
  const farmingLevelOneOutputs = farmingLevelZeroOutputs.length > 0
    ? plantPorts(entityId, { ...config, farmingLevel: 1 }).outputs
    : [];
  const farmingLevelOneRates = new Map(farmingLevelOneOutputs.map((port) => [port.materialId, port.rate]));
  const usesFarmingLevelForSeeds = farmingLevelZeroOutputs.some((port) => (
    Math.abs((farmingLevelOneRates.get(port.materialId) ?? 0) - port.rate) > 1e-9
  ));
  if (usesFarmingLevelForSeeds) {
    result.push(statusAnnotation({
      id: 'plant.farming-level',
      label: runtimeT('annotations', 'plant.farmingAttribute', '收获者农业属性：{{level}}', { level: Math.max(0, Number(config.farmingLevel) || 0) }),
      title: runtimeT('annotations', 'plant.farmingAttributeTitle', '负责收割的复制人的农业属性会影响种子掉落概率。'),
      order: 35,
    }));
  }

  if (isWheezewortPlant(entityId)) {
    const gasId = normalizeWheezewortGasId(config.wheezewortGasId);
    const vacuum = gasId === 'Vacuum';
    result.push(statusAnnotation({
      id: 'plant.wheezewort-gas',
      label: vacuum
        ? runtimeT('annotations', 'plant.vacuumEnvironment', '环境：真空')
        : runtimeT('annotations', 'plant.coolingGas', '冷却气体：{{gas}}', { gas: nameOf(gasId) }),
      title: vacuum
        ? runtimeT('annotations', 'plant.vacuumEnvironmentTitle', '真空中没有气体可供冰息萝卜吸入，因此不发生换热。')
        : runtimeT('annotations', 'plant.coolingGasTitle', '冰息萝卜吸入并冷却的环境气体：{{gas}}。', { gas: nameOf(gasId) }),
      order: 36,
    }));
  }

  if (isForestTreePlant(entityId)) {
    result.push(statusAnnotation({ id: 'plant.forest-branches', label: runtimeT('annotations', 'plant.effectiveBranches', '有效分枝：{{count}}/{{maximum}}', { count: clampForestTreeBranches(config.forestTreeBranches), maximum: FOREST_TREE_MAX_BRANCHES }), order: 40 }));
  }
  if (isVineMotherPlant(entityId)) {
    result.push(statusAnnotation({ id: 'plant.vine-branches', label: runtimeT('annotations', 'plant.effectiveVines', '有效藤蔓：{{count}}/{{maximum}}', { count: clampVineBranches(config.vineBranches), maximum: VINE_MAX_BRANCHES }), order: 40 }));
  }
  if (isSeaTreePlant(entityId)) {
    result.push(statusAnnotation({ id: 'plant.sea-branches', label: runtimeT('annotations', 'plant.effectiveLimbs', '有效枝杈：{{count}}/{{maximum}}', { count: clampSeaTreeBranches(config.seaTreeBranches), maximum: SEA_TREE_MAX_BRANCHES }), order: 40 }));
  }
  if (isOxyCoralPlant(entityId)) {
    const lit = config.oxyCoralLit !== false;
    const litPercent = Math.round(normalizeOxyCoralLitFraction(config.oxyCoralLitFraction) * 10000) / 100;
    result.push(statusAnnotation({
      id: 'plant.oxy-coral-light',
      label: lit
        ? litPercent >= 100
          ? runtimeT('annotations', 'plant.sufficientLight', '光照充足')
          : runtimeT('annotations', 'plant.sufficientLightShare', '光照充足：{{percent}}% 周期', { percent: litPercent })
        : runtimeT('annotations', 'plant.insufficientLight', '光照不足：停产'),
      title: lit
        ? litPercent >= 100
          ? runtimeT('annotations', 'plant.sufficientLightTitle', '最高光照已达到 {{lux}} lux 的生产要求。', { lux: OXY_CORAL_MIN_LUX })
          : runtimeT('annotations', 'plant.sufficientLightShareTitle', '每周期平均有 {{percent}}% 时间达到 {{lux}} lux，平均产氧量按此占比折算。', { percent: litPercent, lux: OXY_CORAL_MIN_LUX })
        : runtimeT('annotations', 'plant.insufficientLightTitle', '最高光照低于 {{lux}} lux，当前完全停产。', { lux: OXY_CORAL_MIN_LUX }),
      tone: lit ? (litPercent > 0 ? 'positive' : 'neutral') : 'negative',
      order: 40,
    }));
  }
  if (isSpaceTreePlant(entityId)) {
    const branches = clampSpaceTreeBranches(config.spaceTreeBranches);
    const lux = clampSpaceTreeLux(config.spaceTreeLux);
    const mode = config.spaceTreeMode ?? 'nectar';
    const lightRequirement = spaceTreeLightRequirement(config.mutation);
    const lightSatisfied = spaceTreeLightSatisfied(lux, config.mutation);
    result.push(statusAnnotation({ id: 'plant.space-branches', label: runtimeT('annotations', 'plant.effectiveLimbs', '有效枝杈：{{count}}/{{maximum}}', { count: branches, maximum: SPACE_TREE_MAX_BRANCHES }), order: 40 }));
    /* 光照生产力是由输出边可读的派生结果，不在 Tag 中重复。 */
    /*
      result.push(statusAnnotation({
        id: 'plant.space-productivity',
        label: `生产力：${productivity}%`,
        title: mode === 'wood'
          ? lightRequirement.requiresDarkness
            ? '旺盛变异的木材枝杈只在完全黑暗中生长。'
            : `木材枝杈在 ${lightRequirement.minLux} lux 达到满速；更高光照不再加速。`
          : `花蜜枝杈光照生产力；${SPACE_TREE_OPTIMAL_LUX} lux 达到满速。`,
        order: 41,
      }));
    */
    result.push(statusAnnotation({ id: 'plant.space-light', label: runtimeT('annotations', 'plant.lightLevel', '光照：{{lux}} lux', { lux }), order: 42 }));
    if (!lightSatisfied) {
      result.push(mode === 'wood'
        ? statusAnnotation({
          id: 'plant.space-light-blocked',
          label: lightRequirement.requiresDarkness
            ? runtimeT('annotations', 'plant.requiresDarkness', '需要完全黑暗：停产')
            : runtimeT('annotations', 'plant.insufficientLight', '光照不足：停产'),
          tone: 'negative',
          order: 43,
        })
        : statusAnnotation({
          id: 'plant.space-nectar-paused',
          label: lightRequirement.requiresDarkness
            ? runtimeT('annotations', 'plant.requiresDarkness', '需要完全黑暗：停产')
            : runtimeT('annotations', 'plant.insufficientLight', '光照不足：停产'),
          title: lightRequirement.requiresDarkness
            ? runtimeT('annotations', 'plant.requiresDarknessTitle', '旺盛变异要求完全黑暗；当前枝杈会停止。')
            : runtimeT('annotations', 'plant.nectarInsufficientLightTitle', '枝杈光照低于 {{lux}} lux，花蜜生产完全停止。', { lux: lightRequirement.minLux }),
          tone: 'negative',
          order: 43,
        }));
    }
  }

  return result;
}

function irrigationOrderAnnotations(ctx: AnnotationContext<PlantConfig>): GraphAnnotation[] {
  if (ctx.config.wild) return [];
  const ids = plantIrrigationEls(ctx.config, ctx.entityId);
  if (ids.length < 2) return [];
  return [orderAnnotation({
    id: 'plant.irrigation-order',
    label: runtimeT('annotations', 'plant.irrigationPriority', '灌溉优先级'),
    title: runtimeT('annotations', 'plant.irrigationPriorityTitle', '灌溉配方优先级：从左到右依次满足'),
    items: materialOrderItems(ids, nameOf),
    order: 200,
  })];
}

function facilityAnnotations(ctx: AnnotationContext<PlantConfig>): GraphAnnotation[] {
  const result: GraphAnnotation[] = [];
  if (plantHasActiveFarmStation(ctx.entityId, ctx.config)) {
    const targets = farmStationTargetCount(ctx.entityId, ctx.config);
    const toolsPerCycle = Math.round(
      farmStationToolsPerCycle(ctx.config.farmStationFarmingLevel, targets) * 1000,
    ) / 1000;
    result.push(iconAnnotation({
      id: 'plant.facility.farm-station',
      icon: entityIcon('FarmStation'),
      label: runtimeT('annotations', 'plant.farmStation', '农业站 +100%（微肥 {{tools}}个/周期·株{{branches}}）', {
        tools: toolsPerCycle,
        branches: (isForestTreePlant(ctx.entityId) || isVineMotherPlant(ctx.entityId)) || targets > 1
          ? runtimeT('annotations', 'plant.branchSuffix', '，{{count}}枝', { count: targets })
          : '',
      }),
      group: 'facility',
      order: 300,
    }));
  }

  const pollination = normalizePlantPollination(ctx.entityId, ctx.config.pollination);
  if (pollination) {
    const pollinator = POLLINATORS[pollination];
    result.push(iconAnnotation({
      id: `plant.facility.pollinator.${pollination}`,
      icon: entityIcon(pollinator.tendingMaterial),
      label: runtimeT('annotations', 'plant.pollinationBoost', '{{pollinator}}授粉 +{{boost}}% 生长速度', { pollinator: runtimeT('annotations', `plant.pollinators.${pollination}`, pollinator.label), boost: Math.round(pollinator.boost * 100) }),
      group: 'facility',
      order: 310,
    }));
  }

  if (isWheezewortPlant(ctx.entityId)) {
    const gasId = normalizeWheezewortGasId(ctx.config.wheezewortGasId);
    if (gasId !== 'Vacuum') {
      result.push(iconAnnotation({
        id: 'plant.material.wheezewort-gas',
        icon: entityIcon(gasId),
        label: runtimeT('annotations', 'plant.coolingGas', '冷却气体：{{gas}}', { gas: nameOf(gasId) }),
        group: 'material',
        order: 320,
      }));
    }
  }

  return result;
}

export const PLANT_BINDING_IDS = {
  status: 'plant.status',
  irrigationOrder: 'plant.irrigation-order',
  facilities: 'plant.facilities',
} as const;

export const PLANT_ANNOTATION_BINDINGS: readonly AnnotationBinding<PlantConfig>[] = [
  {
    id: PLANT_BINDING_IDS.status,
    fields: ['wild', 'mutation', 'farmStation', 'pollination', 'prey', 'harvestMode', 'considerSeeds', 'farmingLevel', 'output', 'seaTreeMode', 'seaTreeBranches', 'oxyCoralLit', 'oxyCoralLitFraction', 'wheezewortGasId', 'spaceTreeMode', 'spaceTreeBranches', 'spaceTreeLux', 'forestTreeBranches', 'vineBranches', 'vineMode'],
    build: statusAnnotations,
  },
  {
    id: PLANT_BINDING_IDS.irrigationOrder,
    fields: ['wild', 'irrigationEls'],
    build: irrigationOrderAnnotations,
  },
  {
    id: PLANT_BINDING_IDS.facilities,
    fields: ['farmStation', 'farmStationFarmingLevel', 'pollination', 'forestTreeBranches', 'vineBranches', 'seaTreeBranches', 'spaceTreeMode', 'spaceTreeBranches'],
    build: facilityAnnotations,
  },
];

const bindings = (...ids: string[]): GraphFieldBinding => ({ kind: 'bindings', ids });
const implicit = (reason: string): GraphFieldBinding => ({ kind: 'implicit', reason });

export const PLANT_GRAPH_COVERAGE = {
  temperature: implicit('体温配置直接生成普通热量端口，数值和推导由热量边表达'),
  fractional: implicit('取整结果直接体现为图中的植物数量'),
  wild: bindings(PLANT_BINDING_IDS.status, PLANT_BINDING_IDS.irrigationOrder),
  mutation: bindings(PLANT_BINDING_IDS.status),
  heatMode: implicit('是否考虑热量直接由 Heat 输入边是否存在表达'),
  irrigationEls: bindings(PLANT_BINDING_IDS.irrigationOrder),
  farmStation: bindings(PLANT_BINDING_IDS.status, PLANT_BINDING_IDS.facilities),
  farmStationFarmingLevel: bindings(PLANT_BINDING_IDS.facilities),
  pollination: bindings(PLANT_BINDING_IDS.status, PLANT_BINDING_IDS.facilities),
  provideTending: implicit('拟蛾照料供给直接由“拟蛾照料”资源输出边表达'),
  mimikaOutput: implicit('拟蛾或拟种去向直接由输出物质节点表达'),
  pollinationCoverage: implicit('旧画布字段；注解与计算忽略，载入时由 store 删除'),
  considerSeeds: implicit('种子收益直接由种子输出物质节点和边表达'),
  farmingLevel: bindings(PLANT_BINDING_IDS.status),
  considerShell: implicit('植物外壳直接由外壳输出物质节点和边表达'),
  considerPollinator: implicit('旧设置字段；授粉供需现在直接由照料资源节点表达'),
  output: implicit('收割产物或生长度模式直接由输出物质节点表达'),
  harvestMode: bindings(PLANT_BINDING_IDS.status),
  prey: implicit('已选猎物由输入边表达；未选择时由停产 tag 提示'),
  seaTreeMode: bindings(PLANT_BINDING_IDS.status),
  seaTreeBranches: bindings(PLANT_BINDING_IDS.status, PLANT_BINDING_IDS.facilities),
  oxyCoralLit: bindings(PLANT_BINDING_IDS.status),
  oxyCoralLitFraction: bindings(PLANT_BINDING_IDS.status),
  wheezewortGasId: bindings(PLANT_BINDING_IDS.status),
  spaceTreeMode: bindings(PLANT_BINDING_IDS.status),
  spaceTreeBranches: bindings(PLANT_BINDING_IDS.status),
  spaceTreeLux: bindings(PLANT_BINDING_IDS.status),
  forestTreeBranches: bindings(PLANT_BINDING_IDS.status),
  vineBranches: bindings(PLANT_BINDING_IDS.status, PLANT_BINDING_IDS.facilities),
  vineMode: bindings(PLANT_BINDING_IDS.status),
} satisfies Record<keyof PlantConfig, GraphFieldBinding>;

export function plantAnnotations(ctx: AnnotationContext<PlantConfig>): GraphAnnotation[] {
  return PLANT_ANNOTATION_BINDINGS.flatMap((binding) => binding.build(ctx));
}
