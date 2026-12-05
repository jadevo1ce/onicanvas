import type { CritterConfig } from '../types';
import { nameOf } from '../data/database';
import {
  BEE_HIVE_OUTPUT_OPTIONS,
  critterFacilities,
  critterFoodIds,
  critterShearSpec,
  critterPopulation,
  critterPorts,
  critterStatusTags,
  breedMul,
  critterMetabolismMul,
  critterFoodHappinessBonus,
  type CritterTag,
  isBeeHive,
  isChameleon,
  isCrabWood,
  isGlom,
  isMooRepro,
  isPacuCleaner,
  isPuft,
  isPuftPrince,
  isSnail,
  PUFT_PRINCE,
  shearRequiredFoodSelected,
  hasDiet,
  happySourcesFor,
} from '../data/critterModel';
import {
  critterCondoSecondsPerEvent,
  GROOMING_SECONDS_PER_EVENT,
  MILK_FEEDER_SECONDS_PER_EVENT,
  normalizeRancherHusbandry,
  ranchLaborStats,
  type RanchLaborStats,
} from '../data/ranchLaborModel';
import { happinessCycleDurationSeconds } from '../data/critterHappinessCycle';
import { activeLocale } from '../i18n';
import { runtimeT } from '../i18n/runtime';
import { entityIcon, gameStatusAnnotation, iconAnnotation, materialIcon, materialOrderItems, orderAnnotation, statusAnnotation } from './helpers';
import type { AnnotationBinding, AnnotationContext, GraphAnnotation, GraphFieldBinding } from './types';

const rnd = (value: number) => Math.round(value * 10) / 10;
const rnd2 = (value: number) => Math.round(value * 100) / 100;

const STATUS_TITLE_KEYS: Readonly<Record<string, string>> = {
  'CREATURES.MODIFIERS.TAME': 'tame',
  'CREATURES.MODIFIERS.WILD': 'wild',
  'CREATURES.MODIFIERS.HAPPY_TAME': 'mood',
  'CREATURES.MODIFIERS.HAPPY_WILD': 'mood',
  'CREATURES.MODIFIERS.NEUTRAL': 'mood',
  'CREATURES.MODIFIERS.GLUM': 'mood',
  'CREATURES.MODIFIERS.MISERABLE': 'mood',
  'CREATURES.MODIFIERS.RANCHED': 'groomed',
  'CREATURES.MODIFIERS.CRITTERCONDOINTERACTEFFECT': 'cozy',
  'CREATURES.MODIFIERS.HADMILK': 'milk',
  'CREATURES.MODIFIERS.HADINK': 'ink',
  'CREATURES.MODIFIERS.FISHFOOD': 'food',
  'CREATURES.MODIFIERS.JAWBOFOOD': 'food',
  'CREATURES.MODIFIERS.SURFACEAIRCONSUMED': 'freshAir',
  'CREATURES.MODIFIERS.OVERCROWDED.CROWDED': 'crowded',
  'CREATURES.MODIFIERS.CRITTER_TEMPERATURE_UNCOMFORTABLE': 'temperature',
};

function statusTitle(tag: CritterTag, config: CritterConfig, entityId: string): string {
  const key = tag.gameKey && STATUS_TITLE_KEYS[tag.gameKey];
  const food = critterFoodHappinessBonus(entityId);
  const description = activeLocale() === 'en'
    ? key
      ? runtimeT('annotations', `critter.statusTitle.${key}`, tag.tooltip, {
        happiness: config.happiness,
        breeding: rnd2(breedMul(config.tame, config.happiness)),
        metabolism: rnd2(critterMetabolismMul(config)),
        crowded: rnd(config.happyMods?.crowdedOver ?? 0),
        critter: nameOf(entityId),
        food: food ? nameOf(food.foodId) : '',
        bonus: food?.value ?? 0,
      })
      : runtimeT('annotations', 'critter.modelStatusTitle', '小动物游戏状态效果。')
    : tag.tooltip;
  return description + (tag.delta == null ? '' : '\n' + runtimeT('annotations', 'critter.statusTitle.effect',
    '效果：幸福度 {{delta}}', { delta: `${tag.delta >= 0 ? '+' : ''}${tag.delta}` }));
}

function statusAnnotations(ctx: AnnotationContext<CritterConfig>): GraphAnnotation[] {
  const { config, entityId } = ctx;
  if (isBeeHive(entityId)) {
    const mode = config.beeHiveMode ?? 'uranium';
    const output = config.beeHiveOutput ?? 'baby';
    const outputEntityId = BEE_HIVE_OUTPUT_OPTIONS.find((item) => item.id === output)?.entityId ?? 'BeeBaby';
    const outputLabel = nameOf(outputEntityId);
    return [statusAnnotation({
      id: 'critter.bee-hive-mode',
      label: mode === 'live'
        ? runtimeT('annotations', 'critter.beeHiveLiveMode', '蜂巢模式：输出{{output}}', { output: outputLabel })
        : runtimeT('annotations', 'critter.beeHiveUraniumMode', '蜂巢模式：转换铀矿'),
      title: mode === 'live'
        ? runtimeT('annotations', 'critter.beeHiveLiveTitle', '蜂巢以活体模式输出{{output}}；具体数量由输出边表达。', { output: outputLabel })
        : runtimeT('annotations', 'critter.beeHiveUraniumTitle', '蜂巢将铀矿转换为浓缩铀；具体输入输出量由物质边表达。'),
      order: 0,
    })];
  }
  if (isGlom(entityId)) {
    return [
      statusAnnotation({
        id: 'critter.glom-untamable',
        label: runtimeT('annotations', 'critter.untamable', '不可驯化'),
        title: runtimeT('annotations', 'critter.glomUntamableTitle', '疫病章鱼不能驯化。污染氧产量由输出边表达，病菌不进入质量流计算。'),
        order: 0,
      }),
      statusAnnotation({
        id: 'critter.glom-life',
        label: runtimeT('annotations', 'critter.noReproduction', '无繁殖'),
        title: runtimeT('annotations', 'critter.glomLifeTitle', '疫病章鱼不能驯化、无蛋、不会自然老死。'),
        order: 1,
      }),
    ];
  }

  const changingMeta = config.happinessMode === 'cycle' ? critterPorts(entityId, config).meta : undefined;
  const result: GraphAnnotation[] = [
    statusAnnotation({
      id: 'critter.happiness',
      label: changingMeta
        ? runtimeT('annotations', 'critter.breedingMetabolism', '繁殖 ×{{breeding}} · 代谢 ×{{metabolism}}', { breeding: rnd2(changingMeta.breedMul), metabolism: rnd2(changingMeta.metabolismMul) })
        : runtimeT('annotations', 'critter.happiness', '幸福度：{{value}}', { value: config.happiness }),
      title: changingMeta
        ? runtimeT('annotations', 'critter.happinessCycleTitle', '按 {{seconds}} 秒循环逐段计算代谢、繁殖与状态门槛。', { seconds: happinessCycleDurationSeconds(config) })
        : runtimeT('annotations', 'critter.happinessTitle', '总幸福度 = 各状态加成合计；具体构成可在设置面板查看。'),
      order: 0,
    }),
  ];

  if (!config.fed && hasDiet(entityId)) {
    result.push(statusAnnotation({
      id: 'critter.feeding-off',
      label: runtimeT('annotations', 'critter.feedingDisabled', '不喂食'),
      title: runtimeT('annotations', 'critter.feedingDisabledTitle', '该养殖节点已主动关闭喂食；保留的食物选择不会参与当前计算。'),
      order: 2,
    }));
  }

  critterStatusTags(config, entityId).forEach((tag, index) => {
    if (tag.gameKey === 'CREATURES.MODIFIERS.RANCHED'
      || tag.gameKey === 'CREATURES.MODIFIERS.CRITTERCONDOINTERACTEFFECT') return;
    const title = statusTitle(tag, config, entityId);
    const modelStatusLabel = activeLocale() === 'en'
      ? runtimeT('annotations', 'critter.modelStatusLabel', '小动物状态')
      : tag.name;
    if (tag.gameKey) {
      const value = tag.gameKey === 'CREATURES.MODIFIERS.OVERCROWDED.CROWDED'
        ? runtimeT('annotations', 'critter.overCapacity', '超额 {{count}}只', { count: rnd(config.happyMods?.crowdedOver ?? 0) })
        : undefined;
      result.push(gameStatusAnnotation({
        id: `critter.effect.${tag.gameKey}`,
        gameTag: tag.gameKey,
        label: tag.gameKey === 'CREATURES.MODIFIERS.TAME' ? runtimeT('annotations', 'critter.tamed', '驯化') : undefined,
        fallbackLabel: modelStatusLabel,
        value,
        title,
        order: 10 + index,
      }));
    } else {
      result.push(statusAnnotation({
        id: `critter.effect.custom.${index}`,
        label: modelStatusLabel,
        title,
        tone: tag.tone === 'good' ? 'positive' : tag.tone === 'bad' ? 'negative' : 'neutral',
        order: 10 + index,
      }));
    }
  });

  if (config.receiveBites === true) {
    const cycleMode = config.happinessMode === 'cycle';
    result.push(gameStatusAnnotation({
      id: 'critter.effect.mosquito-bite',
      gameTag: 'CREATURES.MODIFIERS.CRITTER_MOSQUITO_BITE',
      label: cycleMode
        ? runtimeT('annotations', 'critter.bittenCycle', '被叮咬：2 次/周期·只')
        : runtimeT('annotations', 'critter.bitten', '被叮咬：幸福度 −1'),
      title: cycleMode
        ? runtimeT('annotations', 'critter.bittenCycleTitle', '完整接受蚋虱叮咬：每只消耗 2 次/周期“蚋虱叮咬”；变化模式的幸福度仍按时间段输入值计算。')
        : runtimeT('annotations', 'critter.bittenTitle', '完整接受蚋虱叮咬：每只消耗 2 次/周期“蚋虱叮咬”，幸福度固定 −1。'),
      tone: 'negative',
      order: 80,
    }));
  }
  return result;
}

function conditionAnnotations(ctx: AnnotationContext<CritterConfig>): GraphAnnotation[] {
  const { config, entityId } = ctx;
  const result: GraphAnnotation[] = [];

  if (isMooRepro(entityId)) {
    const hasSpaceAccess = config.spaceAccess !== false;
    result.push(gameStatusAnnotation({
      id: 'critter.condition.moo-space',
      gameTag: hasSpaceAccess ? 'CREATURES.STATUSITEMS.BECKONING' : 'CREATURES.STATUSITEMS.BECKONINGBLOCKED',
      label: runtimeT('annotations', 'critter.spaceAccess', '太空视野：{{state}}', { state: hasSpaceAccess ? runtimeT('annotations', 'common.yes', '有') : runtimeT('annotations', 'common.no', '无') }),
      title: hasSpaceAccess
        ? runtimeT('annotations', 'critter.spaceAccessTitle', '具备太空视野，可以召唤陨石繁殖。')
        : runtimeT('annotations', 'critter.noSpaceAccessTitle', '没有太空视野，无法召唤陨石繁殖。'),
      tone: hasSpaceAccess ? 'neutral' : 'negative',
      order: 82,
    }));
  }

  if (isPuft(entityId) && !isPuftPrince(entityId)) {
    const nearby = config.princeNearby === true;
    result.push(statusAnnotation({
      id: 'critter.condition.puft-prince-nearby',
      label: runtimeT('annotations', 'critter.princeNearby', '贵族邻近：{{state}}', { state: nearby ? runtimeT('annotations', 'common.yes', '有') : runtimeT('annotations', 'common.no', '无') }),
      title: nearby
        ? runtimeT('annotations', 'critter.princeNearbyTitle', '同房间有活体贵族飞鱼，当前飞鱼纯繁殖自身。')
        : runtimeT('annotations', 'critter.noPrinceNearbyTitle', '同房间没有活体贵族飞鱼，当前飞鱼会产贵族飞鱼蛋。'),
      order: 82,
    }));
    if (nearby) {
      result.push(iconAnnotation({
        id: 'critter.condition.puft-prince-icon',
        icon: entityIcon(PUFT_PRINCE),
        label: runtimeT('annotations', 'critter.nearbyPuftPrince', '邻近贵族飞鱼'),
        group: 'creature',
        order: 280,
      }));
    }
  }

  if (isSnail(entityId)) {
    const inLiquid = (config.habitat ?? 'liquid') === 'liquid';
    result.push(gameStatusAnnotation({
      id: 'critter.condition.snail-habitat',
      gameTag: inLiquid ? 'CREATURES.MODIFIERS.MOISTURE_GAIN_RATE' : 'CREATURES.MODIFIERS.MOISTURE_LOSS_RATE',
      label: runtimeT('annotations', 'critter.habitat', '栖息：{{habitat}}', { habitat: inLiquid ? runtimeT('annotations', 'critter.inLiquid', '泡液') : runtimeT('annotations', 'critter.onDryLand', '干地') }),
      title: inLiquid
        ? runtimeT('annotations', 'critter.snailLiquidTitle', '缓螺在液体中栖息。')
        : runtimeT('annotations', 'critter.snailDryTitle', '缓螺在干地栖息，粘蛋白产量提高但需要补水。'),
      tone: 'neutral',
      order: 83,
    }));
  }

  if (isCrabWood(entityId)) {
    const nonEthanolCell = config.crabWoodMoltCell !== 'ethanol';
    result.push(statusAnnotation({
      id: 'critter.condition.crab-wood-molt-cell',
      label: nonEthanolCell
        ? runtimeT('annotations', 'critter.moltCellNonEthanol', '脱壳格：非乙醇')
        : runtimeT('annotations', 'critter.moltCellEthanol', '脱壳格：乙醇（停产）'),
      title: nonEthanolCell
        ? runtimeT('annotations', 'critter.moltCellNonEthanolTitle', '木壳蟹可在当前格周期脱壳；仍需快乐且没有饥饿。')
        : runtimeT('annotations', 'critter.moltCellEthanolTitle', '木壳蟹所在格是乙醇，周期脱壳被阻止；成熟和死亡掉落不受影响。'),
      tone: nonEthanolCell ? 'positive' : 'negative',
      order: 83,
    }));
  }

  if (entityId === 'MoleDelicacy' && config.fed && config.shear !== false) {
    const optimal = (config.shearGrowth ?? 'optimal') === 'optimal';
    result.push(gameStatusAnnotation({
      id: 'critter.condition.element-growth',
      gameTag: optimal ? 'CREATURES.STATUSITEMS.ELEMENT_GROWTH_GROWING' : 'CREATURES.STATUSITEMS.ELEMENT_GROWTH_STUNTED',
      label: runtimeT('annotations', 'critter.quillGrowth', '刺毛生长：{{state}}', { state: optimal ? runtimeT('annotations', 'common.normal', '正常') : runtimeT('annotations', 'common.slow', '缓慢') }),
      title: optimal
        ? runtimeT('annotations', 'critter.quillGrowthNormalTitle', '食物温度为 70–80°C，刺毛以正常速度生长。')
        : runtimeT('annotations', 'critter.quillGrowthSlowTitle', '食物温度不在 70–80°C，刺毛生长速度降至 20%。'),
      tone: optimal ? 'neutral' : 'negative',
      order: 84,
    }));
  }

  const shear = critterShearSpec(entityId);
  if (shear?.atmosphere && config.shear !== false) {
    result.push(statusAnnotation({
      id: 'critter.condition.shear-atmosphere',
      label: runtimeT('annotations', 'critter.scaleAtmosphere', '鳞片环境：{{atmosphere}}', { atmosphere: nameOf(shear.atmosphere) }),
      title: runtimeT('annotations', 'critter.scaleAtmosphereTitle', '鳞片需要在{{atmosphere}}环境中生长；这是一项环境条件，不作为物质输入流计算。', { atmosphere: nameOf(shear.atmosphere) }),
      order: 84,
    }));
  }
  if (shear?.requiredFood && config.shear !== false) {
    const selectedFoods = critterFoodIds(config);
    const requiredRecipe = selectedFoods.length > 1
      ? ctx.recipeScales?.find((row) => row.key.endsWith(`:critter:${shear.requiredFood}`))
      : undefined;
    const requiredBranchIsPending = selectedFoods.length > 1
      && requiredRecipe?.determined !== true;
    const requiredBranchIsZero = requiredRecipe?.determined === true && requiredRecipe.value <= 1e-9;
    const ready = config.fed
      && shearRequiredFoodSelected(entityId, config)
      && !requiredBranchIsPending
      && !requiredBranchIsZero;
    result.push(statusAnnotation({
      id: 'critter.condition.shear-required-food',
      label: ready
        ? runtimeT('annotations', 'critter.shearingFood', '剪毛食物：{{food}}', { food: nameOf(shear.requiredFood) })
        : requiredBranchIsPending
          ? runtimeT('annotations', 'critter.shearingFoodPending', '剪毛食物：{{food}}（分配待求）', { food: nameOf(shear.requiredFood) })
        : requiredBranchIsZero
          ? runtimeT('annotations', 'critter.shearingStoppedNotConsumed', '剪毛停止：未实际食用{{food}}', { food: nameOf(shear.requiredFood) })
          : runtimeT('annotations', 'critter.shearingStoppedMissingFood', '剪毛停止：缺少{{food}}', { food: nameOf(shear.requiredFood) }),
      title: ready
        ? runtimeT('annotations', 'critter.shearingFoodTitle', '只有实际吃 {{food}} 的配方分支获得剪毛生长；多食物时由求解器按分支分别计算。', { food: nameOf(shear.requiredFood) })
        : requiredBranchIsPending
          ? runtimeT('annotations', 'critter.shearingFoodPendingTitle', '已选择 {{food}}，但该食物分支的实际规模尚未确定；剪毛产出、劳动和用电保持待求。', { food: nameOf(shear.requiredFood) })
        : requiredBranchIsZero
          ? runtimeT('annotations', 'critter.shearingFoodZeroTitle', '虽然已选择 {{food}}，但求解结果将该食物分支分配为 0；当前没有剪毛产出、劳动或用电。', { food: nameOf(shear.requiredFood) })
          : runtimeT('annotations', 'critter.shearingFoodMissingTitle', '当前食物不会触发剪毛生长；需要实际吃 {{food}}。', { food: nameOf(shear.requiredFood) }),
      tone: ready ? 'positive' : requiredBranchIsPending ? 'neutral' : 'negative',
      order: 85,
    }));
  }

  if (isChameleon(entityId)) {
    const enabled = config.chameleonChlorineEnabled !== false;
    result.push(statusAnnotation({
      id: 'critter.condition.chameleon-chlorine',
      label: enabled
        ? runtimeT('annotations', 'critter.chlorineNormal', '排氯：正常')
        : runtimeT('annotations', 'critter.chlorineOverpressure', '排氯：过压停止'),
      title: enabled
        ? runtimeT('annotations', 'critter.chlorineNormalTitle', '按所在格质量不超过 2 kg、氯气能够排出的稳态近似计算。')
        : runtimeT('annotations', 'critter.chlorineOverpressureTitle', '按所在格过压处理：不排氯气；漂白石产量不受影响。'),
      tone: enabled ? 'positive' : 'negative',
      order: 85,
    }));
  }

  if (isPacuCleaner(entityId)) {
    const enabled = config.pacuCleanerPurificationEnabled === true;
    result.push(statusAnnotation({
      id: 'critter.condition.pacu-cleaner-purification',
      label: enabled
        ? runtimeT('annotations', 'critter.purificationEnabled', '污水净化：开启')
        : runtimeT('annotations', 'critter.purificationDisabled', '污水净化：关闭'),
      title: enabled
        ? runtimeT('annotations', 'critter.purificationEnabledTitle', '每只固定以 0.2 kg/s 将污水等量净化为水，独立于进食。')
        : runtimeT('annotations', 'critter.purificationDisabledTitle', '不生成污水净化输入输出端口。'),
      tone: enabled ? 'positive' : 'neutral',
      order: 86,
    }));
  }

  return result;
}

function settingAnnotations(ctx: AnnotationContext<CritterConfig>): GraphAnnotation[] {
  const { config, entityId } = ctx;
  if (isBeeHive(entityId) || isGlom(entityId)) return [];

  const result: GraphAnnotation[] = [
    statusAnnotation({
      id: 'critter.setting.replenish',
      label: runtimeT('annotations', 'critter.replenish', '补充：{{stage}}', {
        stage: config.replenish === 'egg'
          ? runtimeT('annotations', 'critter.egg', '蛋')
          : config.replenish === 'baby'
            ? runtimeT('annotations', 'critter.baby', '幼崽')
            : runtimeT('annotations', 'critter.adult', '成年'),
      }),
      title: config.replenish === 'egg'
        ? runtimeT('annotations', 'critter.replenishEggTitle', '从蛋阶段补充；卡片数量由蛋、幼崽和成年按完整生命周期分摊。蛋期不消耗或产生资源。')
        : config.replenish === 'baby'
          ? runtimeT('annotations', 'critter.replenishBabyTitle', '从幼崽阶段补充；幼崽在本节点占栏，吃料和产出按10%计算。')
          : runtimeT('annotations', 'critter.replenishAdultTitle', '从成年阶段补充；进入时会继承区外幼体阶段剩余的卡路里，不会重置胃容量。'),
      section: 'setting',
      order: 100,
    }),
  ];

  if (config.replenish === 'egg') {
    result.push(statusAnnotation({
      id: 'critter.setting.incubator',
      label: config.incubator
        ? runtimeT('annotations', 'critter.incubationIncubator', '孵化：孵化器')
        : runtimeT('annotations', 'critter.incubationNatural', '孵化：自然'),
      title: config.incubator
        ? runtimeT('annotations', 'critter.incubationIncubatorTitle', '摇篮曲使孵化速率达到基础的5倍；孵化器耗电与发热按节能玩法忽略。')
        : runtimeT('annotations', 'critter.incubationNaturalTitle', '蛋按物种基础孵化周期自然孵化。'),
      section: 'setting',
      order: 101,
    }));
  }

  if (config.cullAtCycles != null && Number.isFinite(config.cullAtCycles) && config.cullAtCycles > 0) {
    result.push(statusAnnotation({
      id: 'critter.setting.cull',
      label: runtimeT('annotations', 'critter.earlyCull', '提前处死：{{cycles}}周期', { cycles: config.cullAtCycles }),
      title: runtimeT('annotations', 'critter.earlyCullTitle', '到达设定的成体周期后提前处死。'),
      section: 'setting',
      order: 102,
    }));
  }

  return result;
}

function foodOrderAnnotations(ctx: AnnotationContext<CritterConfig>): GraphAnnotation[] {
  if (!ctx.config.fed) return [];
  const ids = critterFoodIds(ctx.config);
  if (ids.length < 2) return [];
  return [orderAnnotation({
    id: 'critter.food-order',
    label: runtimeT('annotations', 'common.foodPriority', '食物优先级'),
    title: runtimeT('annotations', 'common.foodPriorityTitle', '食物优先级：从左到右依次满足'),
    items: materialOrderItems(ids, nameOf),
    order: 200,
  })];
}

function facilityAnnotations(ctx: AnnotationContext<CritterConfig>): GraphAnnotation[] {
  if (isBeeHive(ctx.entityId) || isGlom(ctx.entityId)) return [];
  const population = ctx.count != null ? critterPopulation(ctx.entityId, ctx.config, ctx.count) : undefined;
  const labor = ctx.count != null ? ranchLaborStats(ctx.entityId, ctx.config, ctx.count) : undefined;
  const shear = critterShearSpec(ctx.entityId);
  const selectedFoods = critterFoodIds(ctx.config);
  const requiresFoodSplit = !!shear?.requiredFood && selectedFoods.length > 1;
  const requiredFoodScale = requiresFoodSplit
    ? ctx.recipeScales?.find((row) => row.key.endsWith(`:critter:${shear.requiredFood}`) && row.determined)?.value
    : ctx.count;
  const shearLabor = requiredFoodScale != null
    ? ranchLaborStats(ctx.entityId, ctx.config, requiredFoodScale)
    : undefined;
  const stationCount = (building: string, stats?: RanchLaborStats): number | null | undefined => {
    if (!stats) return undefined;
    if (building === 'RanchStation' || building === 'UnderwaterRanchStation') return stats.grooming.stationCount;
    if (building === 'CritterCondo'
      || building === 'AirBorneCritterCondo'
      || building === 'UnderwaterCritterCondo') return stats.condo.stationCount;
    if (building === 'MilkFeeder' || building === 'UnderwaterMilkFeeder') return stats.feeder.stationCount;
    if (building === 'MilkingStation' || building === 'UnderwaterMilkingStation') return stats.milking.stationCount;
    if (building === 'ShearingStation' || building === 'UnderwaterShearingStation') return shearLabor?.shearing.stationCount;
    return undefined;
  };
  const facilities = critterFacilities(ctx.config, ctx.entityId)
    .filter((facility) => !(
      requiresFoodSplit
      && requiredFoodScale != null
      && requiredFoodScale <= 1e-9
      && (facility.building === 'ShearingStation' || facility.building === 'UnderwaterShearingStation')
    ));
  const result: GraphAnnotation[] = [];
  const husbandryBuildings = new Set([
    'RanchStation', 'UnderwaterRanchStation',
    'MilkingStation', 'UnderwaterMilkingStation',
    'ShearingStation', 'UnderwaterShearingStation',
  ]);
  if (facilities.some((facility) => husbandryBuildings.has(facility.building))) {
    result.push(statusAnnotation({
      id: 'critter.setting.rancher-husbandry',
      label: runtimeT('annotations', 'critter.husbandryAttribute', '畜牧属性：{{level}}', { level: rnd(normalizeRancherHusbandry(ctx.config.rancherHusbandry)) }),
      title: runtimeT('annotations', 'critter.husbandryAttributeTitle', '用于计算梳理、剪毛和挤奶的工作频率与理论站台数量。'),
      section: 'setting',
      order: 98,
    }));
  }
  if (labor
    && labor.grooming.workSecondsPerCycle > 0
    && labor.grooming.stationCount === null) {
    result.push(statusAnnotation({
      id: 'critter.error.grooming-window-too-short',
      label: runtimeT('annotations', 'critter.groomingWindowTooShort', '梳理排程错误：允许时段不足 {{seconds}} 秒', { seconds: GROOMING_SECONDS_PER_EVENT }),
      title: runtimeT('annotations', 'critter.groomingWindowTooShortTitle', '梳理必须在同一时间段内完整完成；每段分别整除后，没有一段能容纳一次 {{seconds}} 秒梳理。', { seconds: GROOMING_SECONDS_PER_EVENT }),
      tone: 'negative',
      blocking: true,
      section: 'setting',
      order: 99,
    }));
  }
  if (labor
    && labor.condo.workSecondsPerCycle > 0
    && labor.condo.stationCount === null) {
    const seconds = critterCondoSecondsPerEvent(ctx.entityId);
    result.push(statusAnnotation({
      id: 'critter.error.condo-window-too-short',
      label: runtimeT('annotations', 'critter.condoWindowTooShort', '公寓排程错误：允许时段不足 {{seconds}} 秒', { seconds }),
      title: runtimeT('annotations', 'critter.condoWindowTooShortTitle', '公寓使用必须在同一时间段内完整完成；每段分别整除后，没有一段能容纳一次 {{seconds}} 秒使用。', { seconds }),
      tone: 'negative',
      blocking: true,
      section: 'setting',
      order: 100,
    }));
  }
  if (labor
    && labor.feeder.workSecondsPerCycle > 0
    && labor.feeder.stationCount === null) {
    result.push(statusAnnotation({
      id: 'critter.error.feeder-window-too-short',
      label: runtimeT('annotations', 'critter.feederWindowTooShort', '直饮器排程错误：允许时段不足 {{seconds}} 秒', { seconds: MILK_FEEDER_SECONDS_PER_EVENT }),
      title: runtimeT('annotations', 'critter.feederWindowTooShortTitle', '饮用必须在同一时间段内完整完成；每段分别整除后，没有一段能容纳一次 {{seconds}} 秒饮用。', { seconds: MILK_FEEDER_SECONDS_PER_EVENT }),
      tone: 'negative',
      blocking: true,
      section: 'setting',
      order: 101,
    }));
  }
  if (ctx.config.happyMods?.freshAir
    && happySourcesFor(ctx.entityId).some((source) => source.key === 'freshAir')) {
    result.push(iconAnnotation({
      id: 'critter.environment.fresh-air',
      icon: materialIcon('Oxygen'),
      label: runtimeT('annotations', 'gameTags.CREATURES_MODIFIERS_SURFACEAIRCONSUMED', '呼吸新鲜空气'),
      group: 'material',
      order: 282,
    }));
  }
  if (shear?.atmosphere && ctx.config.shear !== false) {
    result.push(iconAnnotation({
      id: 'critter.environment.shear-atmosphere',
      icon: materialIcon(shear.atmosphere),
      label: runtimeT('annotations', 'critter.scaleGrowthAtmosphere', '鳞片生长环境：{{atmosphere}}', { atmosphere: nameOf(shear.atmosphere) }),
      group: 'material',
      order: 283,
    }));
  }
  result.push(...facilities.map((facility, index) => {
    const count = stationCount(facility.building, labor);
    return iconAnnotation({
      id: `critter.facility.${facility.building}`,
      icon: entityIcon(facility.building),
      label: activeLocale() === 'en' ? nameOf(facility.building) : facility.name,
      value: facility.building === 'EggIncubator' && population
        ? population.incubatorBuildings >= 2 ? `×${population.incubatorBuildings}` : undefined
        : count === null
          ? runtimeT('annotations', 'critter.noAllowedWorkTime', '无允许工作时段')
          : (count ?? 0) >= 2 ? `×${count}` : undefined,
      group: 'facility',
      order: 300 + index,
    });
  }));
  return result;
}

export const CRITTER_BINDING_IDS = {
  status: 'critter.status',
  conditions: 'critter.conditions',
  settings: 'critter.settings',
  foodOrder: 'critter.food-order',
  facilities: 'critter.facilities',
} as const;

export const CRITTER_ANNOTATION_BINDINGS: readonly AnnotationBinding<CritterConfig>[] = [
  {
    id: CRITTER_BINDING_IDS.status,
    fields: ['happinessMode', 'happinessCycle', 'tame', 'fed', 'happiness', 'happyMods', 'feeder', 'receiveBites', 'beeHiveMode', 'beeHiveOutput'],
    build: statusAnnotations,
  },
  {
    id: CRITTER_BINDING_IDS.conditions,
    fields: ['fed', 'foodIds', 'spaceAccess', 'princeNearby', 'habitat', 'crabWoodMoltCell', 'shear', 'shearGrowth', 'chameleonChlorineEnabled', 'pacuCleanerPurificationEnabled'],
    build: conditionAnnotations,
  },
  {
    id: CRITTER_BINDING_IDS.settings,
    fields: ['replenish', 'incubator', 'cullAtCycles'],
    build: settingAnnotations,
  },
  {
    id: CRITTER_BINDING_IDS.foodOrder,
    fields: ['fed', 'foodIds'],
    build: foodOrderAnnotations,
  },
  {
    id: CRITTER_BINDING_IDS.facilities,
    fields: ['happinessMode', 'happinessCycle', 'tame', 'fed', 'feeder', 'milked', 'shear', 'happyMods', 'replenish', 'incubator', 'rancherHusbandry'],
    build: facilityAnnotations,
  },
];

const bindings = (...ids: string[]): GraphFieldBinding => ({ kind: 'bindings', ids });
const implicit = (reason: string): GraphFieldBinding => ({ kind: 'implicit', reason });

// 每个持久化配置字段都必须明确声明图上去向。pending 是迁移清单，不是“已经可见”。
export const CRITTER_GRAPH_COVERAGE = {
  temperature: implicit('体温配置直接生成普通热量端口，数值和推导由热量边表达'),
  happinessMode: bindings(CRITTER_BINDING_IDS.status, CRITTER_BINDING_IDS.facilities),
  happinessCycle: bindings(CRITTER_BINDING_IDS.status, CRITTER_BINDING_IDS.facilities),
  tame: bindings(CRITTER_BINDING_IDS.status, CRITTER_BINDING_IDS.facilities),
  fed: bindings(CRITTER_BINDING_IDS.status, CRITTER_BINDING_IDS.foodOrder, CRITTER_BINDING_IDS.facilities, CRITTER_BINDING_IDS.conditions),
  happiness: bindings(CRITTER_BINDING_IDS.status),
  rancherHusbandry: bindings(CRITTER_BINDING_IDS.facilities),
  foodIds: bindings(CRITTER_BINDING_IDS.foodOrder, CRITTER_BINDING_IDS.conditions),
  replenish: bindings(CRITTER_BINDING_IDS.settings),
  incubator: bindings(CRITTER_BINDING_IDS.settings, CRITTER_BINDING_IDS.facilities),
  fractional: implicit('取整结果直接体现为图中的小动物数量'),
  feeder: bindings(CRITTER_BINDING_IDS.status, CRITTER_BINDING_IDS.facilities),
  milked: bindings(CRITTER_BINDING_IDS.facilities),
  considerMorphs: implicit('变种蛋及其比例直接由输出物质节点和边表达'),
  eggChanceOverrides: implicit('自定义变种概率直接体现于蛋的输出与本种补充边'),
  sweetleTendingGrubfruit: implicit('虫果类照料路径决定默认变种概率，并反映于产蛋边'),
  deathProduct: implicit('死亡产物直接由肉或活体输出物质节点表达'),
  eggSelfLoop: implicit('蛋的净额或进出关系直接由物质边表达'),
  cullAtCycles: bindings(CRITTER_BINDING_IDS.settings),
  shear: bindings(CRITTER_BINDING_IDS.facilities, CRITTER_BINDING_IDS.conditions),
  shearGrowth: bindings(CRITTER_BINDING_IDS.conditions),
  habitat: bindings(CRITTER_BINDING_IDS.conditions),
  crabWoodMoltCell: bindings(CRITTER_BINDING_IDS.conditions),
  spaceAccess: bindings(CRITTER_BINDING_IDS.conditions),
  provideTending: implicit('照料供给直接由对应“照料”资源输出边表达'),
  provideBites: implicit('叮咬供给直接由“蚋虱叮咬”资源输出边表达'),
  receiveBites: bindings(CRITTER_BINDING_IDS.status),
  princeNearby: bindings(CRITTER_BINDING_IDS.conditions),
  biteBreedBoost: implicit('仅供旧画布迁移读取；运行时计算与标注忽略'),
  biteHappyDelta: implicit('仅供旧画布迁移读取；运行时计算与标注忽略'),
  beeHiveMode: bindings(CRITTER_BINDING_IDS.status),
  beeHiveOutput: bindings(CRITTER_BINDING_IDS.status),
  chameleonChlorineEnabled: bindings(CRITTER_BINDING_IDS.conditions),
  pacuCleanerPurificationEnabled: bindings(CRITTER_BINDING_IDS.conditions),
  happyMods: bindings(CRITTER_BINDING_IDS.status, CRITTER_BINDING_IDS.facilities),
} satisfies Record<keyof CritterConfig, GraphFieldBinding>;

export function critterAnnotations(ctx: AnnotationContext<CritterConfig>): GraphAnnotation[] {
  return CRITTER_ANNOTATION_BINDINGS.flatMap((binding) => binding.build(ctx));
}
