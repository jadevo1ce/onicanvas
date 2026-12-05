import type { BionicConfig, DuplicantConfig, MinionModel, MinionServicesConfig } from '../types';
import {
  BIONIC_POWER_SETTINGS,
  CALORIE_SETTINGS,
  DUPLICANT_FACILITY_KINDS,
  MINION_FACILITY_KINDS,
  DEFAULT_BIONIC_CONFIG,
  DEFAULT_DUPLICANT_CONFIG,
  DEFAULT_DUPLICANT_FOOD_ID,
  bionicPowerMult,
  calorieMult,
  bionicMicrochipsPerCycle,
  duplicantFacilityByProcessId,
  duplicantFacilityIdForKind,
  duplicantFacilityRuntimeForKind,
  normalizeHotTubOccupancy,
} from '../data/processes';
import { minionGarnishStats } from '../data/minionGarnishModel';
import { duplicantBreathingStats } from '../data/duplicantBreathingModel';
import { DUPLICANT_TRAITS, duplicantGarnishCalorieMultiplier, duplicantTraitStats } from '../data/duplicantTraitsModel';
import {
  MINION_MEDICINES,
  minionMedicineUseSetting,
  minionServicesFromBionic,
  minionServicesFromDuplicant,
} from '../data/minionServicesModel';
import {
  ATMO_SUIT_DURABILITY_OPTIONS,
  atmoSuitWearStats,
} from '../data/atmoSuitWearModel';
import { nameOf } from '../data/database';
import { DREAM_JOURNAL_ID, pajamaDreamJournalStats } from '../data/duplicantDreamJournalModel';
import { runtimeT } from '../i18n/runtime';
import { entityIcon, gameStatusAnnotation, iconAnnotation, materialIcon, materialOrderItems, orderAnnotation, statusAnnotation } from './helpers';
import type { AnnotationBinding, AnnotationContext, GraphAnnotation, GraphFieldBinding } from './types';

export type StandardDuplicantAnnotationConfig = DuplicantConfig & { calorieSetting: string; foodIds: string[]; fixedPopulation?: number };

export const DEFAULT_STANDARD_DUPLICANT_ANNOTATION_CONFIG: StandardDuplicantAnnotationConfig = {
  ...DEFAULT_DUPLICANT_CONFIG,
  calorieSetting: 'default',
  foodIds: [DEFAULT_DUPLICANT_FOOD_ID],
};

export const DUPLICANT_BINDING_IDS = {
  breathing: 'duplicant.breathing',
  traits: 'duplicant.traits',
  foodOrder: 'duplicant.food-order',
  hunger: 'duplicant.hunger',
  atmoSuit: 'duplicant.atmoSuit',
  facilities: 'duplicant.facilities',
  services: 'minion.services',
  lubrication: 'bionic.lubrication',
  microchipProduction: 'bionic.microchipProduction',
  powerDifficulty: 'bionic.powerDifficulty',
  garnish: 'minion.garnish',
  pajamaDreaming: 'duplicant.pajamaDreaming',
} as const;

function minionGarnishAnnotations(
  config: Pick<DuplicantConfig, 'garnish'> | Pick<BionicConfig, 'garnish'>,
  model: MinionModel,
  calorieMultiplier?: number,
): GraphAnnotation[] {
  const stats = minionGarnishStats({
    config: config.garnish,
    model,
    ...(model === 'standard' ? { calorieMultiplier } : {}),
  });
  const definition = stats.definition;
  if (!definition || stats.usesPerCycle <= 0) return [];
  const stress = definition.stressDeltaPerCycle == null
    ? ''
    : runtimeT('annotations', 'duplicant.garnishStress', '、压力 {{stress}}%/周期', { stress: definition.stressDeltaPerCycle });
  return [
    iconAnnotation({
      id: `${model}.garnish.material`,
      icon: materialIcon(definition.materialId),
      label: runtimeT('annotations', 'duplicant.tableGarnish', '餐桌佐料：{{garnish}}', { garnish: nameOf(definition.materialId) }),
      group: 'facility',
      order: 289,
    }),
    gameStatusAnnotation({
      id: `${model}.garnish.effect`,
      gameTag: `DUPLICANTS.MODIFIERS.${definition.effectId.toUpperCase()}`,
      label: definition.effectId === 'MessCaviar'
        ? runtimeT('annotations', 'duplicant.ateCaviar', '吃过鱼子酱')
        : runtimeT('annotations', 'duplicant.saltedFood', '加盐食物'),
      title: runtimeT('annotations', 'duplicant.garnishTitle', '只有有效餐桌事件会消耗佐料；效果持续 {{cycles}} 周期{{stress}}。游戏每次仍会消耗，不以效果剩余时间作为冷却。', { cycles: stats.effectDurationCycles, stress }),
      order: 19,
    }),
  ];
}

function sharedServiceAnnotations(
  services: MinionServicesConfig,
  model: MinionModel,
): Readonly<{ icons: GraphAnnotation[]; statuses: GraphAnnotation[]; litFacilityLabels: string[] }> {
  const litFacilityLabels: string[] = [];
  const statuses: GraphAnnotation[] = [];
  const facilityIcons = MINION_FACILITY_KINDS.flatMap((kind, index) => {
    const processId = duplicantFacilityIdForKind(kind, services);
    const facility = processId ? duplicantFacilityByProcessId.get(processId) : undefined;
    if (!facility) return [];
    const lit = (kind === 'drink' && services.drinkLit === true)
      || (kind === 'sauna' && services.saunaLit === true)
      || (kind === 'hotTub' && services.hotTubLit === true);
    const facilityName = kind === 'spaceRacerTurbo'
      ? runtimeT('drivers', 'u60Recreation.turboName', '涡轮太空过山车')
      : nameOf(facility.entityId);
    if (lit) litFacilityLabels.push(facilityName);
    if (lit) statuses.push(statusAnnotation({
      id: `minion.facility.${kind}.lit`,
      label: runtimeT('annotations', 'duplicant.facilityLit', '{{facility}}有光', { facility: facilityName }),
      title: runtimeT('annotations', 'duplicant.facilityLitTitle', '{{facility}}处于明亮的工作区，使用速度 +15%。', { facility: facilityName }),
      section: 'setting',
      order: 115 + index,
    }));
    const occupancy = kind === 'hotTub'
      ? normalizeHotTubOccupancy(services.hotTubOccupancy)
      : undefined;
    const runtime = duplicantFacilityRuntimeForKind(kind, services, model);
    if (runtime.useMode === 'manual') statuses.push(statusAnnotation({
      id: `minion.facility.${kind}.manual`,
      label: runtimeT('annotations', 'duplicant.facilityManualUses', '{{facility}}：手动 {{uses}}次/周期', { facility: facilityName, uses: Math.round((runtime.usesPerCycle ?? 0) * 1000) / 1000 }),
      section: 'setting',
      order: 125 + index,
    }));
    if (occupancy != null) statuses.push(statusAnnotation({
      id: `minion.facility.${kind}.occupancy`,
      label: runtimeT('annotations', 'duplicant.facilityOccupancy', '{{facility}}：{{count}}人共用', { facility: facilityName, count: occupancy }),
      section: 'setting',
      order: 135 + index,
    }));
    return [iconAnnotation({
      id: `minion.facility.${kind}`,
      icon: entityIcon(facility.entityId),
      label: facilityName,
      group: 'facility',
      order: 320 + index,
    })];
  });
  const medicineIcons = MINION_MEDICINES.flatMap((medicine, index) => {
    const use = minionMedicineUseSetting(medicine.id, services);
    if (!use.enabled) return [];
    if (use.mode === 'manual') statuses.push(statusAnnotation({
      id: `minion.medicine.${medicine.id}.manual`,
      label: runtimeT('annotations', 'duplicant.facilityManualUses', '{{facility}}：手动 {{uses}}次/周期', { facility: nameOf(medicine.id), uses: Math.round(use.usesPerCycle * 1000) / 1000 }),
      section: 'setting',
      order: 150 + index,
    }));
    return [iconAnnotation({
      id: `minion.medicine.${medicine.id}`,
      icon: materialIcon(medicine.id),
      label: nameOf(medicine.id),
      group: 'facility',
      order: 340 + index,
    })];
  });
  return { icons: [...facilityIcons, ...medicineIcons], statuses, litFacilityLabels };
}

export const DUPLICANT_ANNOTATION_BINDINGS: readonly AnnotationBinding<StandardDuplicantAnnotationConfig>[] = [
  {
    id: DUPLICANT_BINDING_IDS.traits,
    fields: ['traitCounts', 'fixedPopulation'],
    build: ({ config }) => {
      const stats = duplicantTraitStats(config, config.fixedPopulation);
      if (!stats.configured) return [];
      if (!stats.active) return [statusAnnotation({
        id: 'duplicant.traits.inactive',
        label: runtimeT('annotations', 'duplicant.traitsInactive', '特质未生效'),
        title: runtimeT('annotations', stats.population == null ? 'duplicant.traitsNeedFixed' : 'duplicant.traitsInvalid',
          stats.population == null ? '固定正整数总人数后启用已保存的特质配置。' : '特质人数超出总人数或互斥人数之和超限；请调整配置。'),
        tone: 'warning', section: 'setting', order: 102,
      })];
      return DUPLICANT_TRAITS.flatMap(({ id }, index) => {
        const count = stats.counts[id] ?? 0;
        if (count === 0) return [];
        return [gameStatusAnnotation({
          id: `duplicant.trait.${id}`,
          gameTag: `DUPLICANTS.TRAITS.${id.toUpperCase()}`,
          label: runtimeT('annotations', `duplicant.trait.${id}`, id, { count }),
          ...(id === 'Flatulence' ? { title: runtimeT('annotations', 'duplicant.flatulenceAverage', '天然气按长期平均产量计算：每名拥有者约 3.03 克/秒（1.82 千克/周期）。') } : {}),
          order: 103 + index,
        })];
      });
    },
  },
  {
    id: DUPLICANT_BINDING_IDS.breathing,
    fields: ['pollutedOxygen'],
    build: ({ config }) => !duplicantBreathingStats(config).pollutedOxygen ? [] : [
      statusAnnotation({
        id: 'duplicant.breathing.polluted-oxygen',
        label: runtimeT('annotations', 'duplicant.pollutedOxygen', '呼吸污染氧'),
        section: 'setting',
        order: 101,
      }),
      gameStatusAnnotation({
        id: 'duplicant.breathing.yucky-lungs',
        gameTag: 'DUPLICANTS.MODIFIERS.CONTAMINATEDLUNGS',
        label: runtimeT('annotations', 'duplicant.yuckyLungs', '肺部不适'),
        title: runtimeT('annotations', 'duplicant.yuckyLungsTitle', '按持续呼吸污染氧、肺部不适全覆盖计算：空气消耗 +30 g/s，二氧化碳按实际耗气量的 2% 产生。'),
        order: 20,
      }),
    ],
  },
  {
    id: DUPLICANT_BINDING_IDS.garnish,
    fields: ['garnish', 'calorieSetting'],
    build: ({ config }) => minionGarnishAnnotations(config, 'standard', duplicantGarnishCalorieMultiplier(calorieMult(config.calorieSetting), config, config.fixedPopulation)),
  },
  {
    id: DUPLICANT_BINDING_IDS.foodOrder,
    fields: ['foodIds'],
    build: ({ config }) => config.foodIds.length < 2 ? [] : [orderAnnotation({
      id: 'duplicant.food-order',
      label: runtimeT('annotations', 'common.foodPriority', '食物优先级'),
      title: runtimeT('annotations', 'duplicant.foodPriorityTitle', '复制人食物优先级：从左到右先满足，剩余需求再使用后续食物。'),
      items: materialOrderItems(config.foodIds, nameOf),
      order: 190,
    })],
  },
  {
    id: DUPLICANT_BINDING_IDS.hunger,
    fields: ['calorieSetting'],
    build: ({ config }) => {
      const setting = CALORIE_SETTINGS.find((item) => item.id === config.calorieSetting) ?? CALORIE_SETTINGS[2];
      return [statusAnnotation({
        id: 'duplicant.hunger',
        label: runtimeT('annotations', 'duplicant.hungerDifficulty', '饥饿难度：{{setting}} ×{{multiplier}}', { setting: runtimeT('annotations', `duplicant.calorieSetting.${setting.id}`, setting.label), multiplier: setting.mult }),
        title: runtimeT('annotations', 'duplicant.hungerDifficultyTitle', '游戏饥饿难度，食物需求倍率 ×{{multiplier}}。', { multiplier: setting.mult }),
        section: 'setting',
        order: 100,
      })];
    },
  },
  {
    id: DUPLICANT_BINDING_IDS.atmoSuit,
    fields: ['atmoSuitWearPercent', 'atmoSuitDurabilitySetting', 'atmoSuitSustainabilityTraining'],
    build: ({ config }) => {
      const stats = atmoSuitWearStats(config);
      if (stats.wearPercent <= 0) return [];
      const difficulty = ATMO_SUIT_DURABILITY_OPTIONS.find((option) => option.id === stats.durabilitySetting);
      return [
        iconAnnotation({
          id: 'duplicant.atmoSuit',
          icon: entityIcon('Atmo_Suit'),
          label: runtimeT('annotations', 'duplicant.wearingAtmoSuit', '穿戴气压服'),
          group: 'facility',
          order: 290,
        }),
        statusAnnotation({
          id: 'duplicant.atmoSuit.wear',
          label: runtimeT('annotations', 'duplicant.atmoSuitWear', '气压服穿戴：{{percent}}%', { percent: Math.round(stats.wearPercent * 100) / 100 }),
          section: 'setting',
          order: 110,
        }),
        statusAnnotation({
          id: 'duplicant.atmoSuit.durability',
          label: runtimeT('annotations', 'duplicant.durability', '耐久度：{{setting}}', { setting: runtimeT('annotations', `duplicant.durabilitySetting.${difficulty?.id ?? 'default'}`, difficulty?.label ?? '默认') }),
          section: 'setting',
          order: 111,
        }),
        ...(stats.sustainabilityTraining ? [statusAnnotation({
          id: 'duplicant.atmoSuit.training',
          label: runtimeT('annotations', 'duplicant.sustainabilityTraining', '持久性训练'),
          section: 'setting',
          order: 112,
        })] : []),
      ];
    },
  },
  {
    id: DUPLICANT_BINDING_IDS.pajamaDreaming,
    fields: ['pajamaDreaming'],
    build: ({ config }) => {
      const stats = pajamaDreamJournalStats(config.pajamaDreaming);
      if (!stats.config.enabled || stats.journalsPerCycle <= 0) return [];
      return [
        iconAnnotation({
          id: 'duplicant.pajamaDreaming.output',
          icon: materialIcon(DREAM_JOURNAL_ID),
          label: runtimeT('annotations', 'duplicant.produceDreamJournal', '生产梦境日志'),
          group: 'facility',
          order: 291,
        }),
        statusAnnotation({
          id: 'duplicant.pajamaDreaming.schedule',
          label: runtimeT('annotations', 'duplicant.pajamaDreaming', '睡衣做梦：{{blocks}}格/周期', { blocks: stats.config.sleepBlocksPerCycle }),
          title: runtimeT('annotations', 'duplicant.pajamaDreamingTitle', '按每 12 个睡眠格累计生产 1 份梦境日志，当前为 {{journals}} 份/周期·人。', { journals: Math.round(stats.journalsPerCycle * 1000) / 1000 }),
          section: 'setting',
          order: 113,
        }),
      ];
    },
  },
  {
    id: DUPLICANT_BINDING_IDS.facilities,
    fields: [
      'wasteMode', 'washMode', 'showerMode', 'waterCoolerMode', 'drinkMode', 'drinkLit',
      'saunaMode', 'saunaLit', 'hotTubMode', 'hotTubLit', 'hotTubOccupancy', 'facilityUses', 'services',
    ],
    build: ({ config }) => {
      const services = minionServicesFromDuplicant(config);
      const shared = sharedServiceAnnotations(services, 'standard');
      const standardOnlyIcons = DUPLICANT_FACILITY_KINDS.flatMap((kind, index) => {
        if (kind !== 'waste' && kind !== 'shower') return [];
        const processId = duplicantFacilityIdForKind(kind, config);
        const facility = processId ? duplicantFacilityByProcessId.get(processId) : undefined;
        if (!facility) return [];
        const runtime = duplicantFacilityRuntimeForKind(kind, config, 'standard');
        if (kind !== 'waste' && runtime.useMode === 'manual') shared.statuses.push(statusAnnotation({
          id: `duplicant.facility.${kind}.manual`,
          label: runtimeT('annotations', 'duplicant.facilityManualUses', '{{facility}}：手动 {{uses}}次/周期', { facility: nameOf(facility.entityId), uses: Math.round((runtime.usesPerCycle ?? 0) * 1000) / 1000 }),
          section: 'setting',
          order: 120 + index,
        }));
        return [iconAnnotation({
          id: `duplicant.facility.${kind}`,
          icon: entityIcon(facility.entityId),
          label: nameOf(facility.entityId),
          group: 'facility',
          order: 300 + index,
        })];
      });
      return [
        ...standardOnlyIcons,
        ...shared.icons,
        ...shared.statuses,
      ];
    },
  },
];

export const BIONIC_ANNOTATION_BINDINGS: readonly AnnotationBinding<BionicConfig>[] = [
  {
    id: DUPLICANT_BINDING_IDS.garnish,
    fields: ['garnish'],
    build: ({ config }) => minionGarnishAnnotations(config, 'bionic'),
  },
  {
    id: DUPLICANT_BINDING_IDS.services,
    fields: ['services'],
    build: ({ config }) => {
      const shared = sharedServiceAnnotations(minionServicesFromBionic(config), 'bionic');
      return [
        ...shared.icons,
        ...shared.statuses,
      ];
    },
  },
  {
    id: DUPLICANT_BINDING_IDS.lubrication,
    fields: ['lubricated', 'lubricant'],
    build: ({ config }) => {
      const liquidOil = config.lubricant === 'CrudeOil' || config.lubricant === 'PhytoOil';
      return [
        statusAnnotation({
          id: 'bionic.lubrication',
          label: config.lubricated
            ? runtimeT('annotations', 'duplicant.lubricationEnabled', '润滑已启用')
            : runtimeT('annotations', 'duplicant.lubricationDisabled', '润滑未启用'),
          tone: config.lubricated ? 'neutral' : 'negative',
          title: config.lubricated
            ? runtimeT('annotations', 'duplicant.lubricationEnabledTitle', '持续补充润滑剂，在稳态中保持游戏效果“新鲜润滑油”。')
            : runtimeT('annotations', 'duplicant.lubricationDisabledTitle', '没有润滑剂供给，油量耗尽后进入游戏效果“齿轮磨损”。'),
          order: 10,
        }),
        ...(config.lubricated ? [iconAnnotation({
          id: 'bionic.facility.gunkExtractor',
          icon: entityIcon('GunkEmptier'),
          label: nameOf('GunkEmptier'),
          group: 'facility',
          order: 300,
        })] : []),
        ...(config.lubricated && liquidOil ? [iconAnnotation({
          id: 'bionic.facility.oilChanger',
          icon: entityIcon('OilChanger'),
          label: nameOf('OilChanger'),
          group: 'facility',
          order: 301,
        })] : []),
      ];
    },
  },
  {
    id: DUPLICANT_BINDING_IDS.powerDifficulty,
    fields: ['power'],
    build: ({ config }) => {
      const setting = BIONIC_POWER_SETTINGS.find((item) => item.id === config.power) ?? BIONIC_POWER_SETTINGS[2];
      return [statusAnnotation({
        id: 'bionic.powerDifficulty',
        label: runtimeT('annotations', 'duplicant.powerDifficulty', '耗电难度：{{setting}} ×{{multiplier}}', { setting: runtimeT('annotations', `duplicant.powerSetting.${setting.id}`, setting.label), multiplier: setting.mult }),
        section: 'setting',
        order: 100,
      })];
    },
  },
  {
    id: DUPLICANT_BINDING_IDS.microchipProduction,
    fields: ['microchipBedtimeSeconds'],
    build: ({ config }) => {
      const seconds = Math.max(0, config.microchipBedtimeSeconds ?? 0);
      const chipsPerCycle = bionicMicrochipsPerCycle(seconds);
      if (chipsPerCycle <= 0) return [];
      return [gameStatusAnnotation({
        id: 'bionic.microchipProduction',
        gameTag: 'DUPLICANTS.STATUSITEMS.BIONICMICROCHIPGENERATION',
        label: runtimeT('annotations', 'duplicant.defragmentation', '碎片整理：{{seconds}}秒/周期', { seconds: Math.round(seconds * 100) / 100 }),
        title: runtimeT('annotations', 'duplicant.defragmentationTitle', 'BionicMicrochipMonitor：仅在实际碎片整理期间累计；每 150 秒生成一枚，进度可跨就寝段保留。'),
        order: 20,
      })];
    },
  },
];

const bindings = (...ids: string[]): GraphFieldBinding => ({ kind: 'bindings', ids });
const implicit = (reason: string): GraphFieldBinding => ({ kind: 'implicit', reason });

export const STANDARD_DUPLICANT_GRAPH_COVERAGE = {
  traitCounts: bindings(DUPLICANT_BINDING_IDS.traits),
  fixedPopulation: bindings(DUPLICANT_BINDING_IDS.traits),
  pollutedOxygen: bindings(DUPLICANT_BINDING_IDS.breathing),
  foodIds: bindings(DUPLICANT_BINDING_IDS.foodOrder),
  calorieSetting: bindings(DUPLICANT_BINDING_IDS.hunger, DUPLICANT_BINDING_IDS.garnish),
  garnish: bindings(DUPLICANT_BINDING_IDS.garnish),
  atmoSuitWearPercent: bindings(DUPLICANT_BINDING_IDS.atmoSuit),
  atmoSuitDurabilitySetting: bindings(DUPLICANT_BINDING_IDS.atmoSuit),
  atmoSuitSustainabilityTraining: bindings(DUPLICANT_BINDING_IDS.atmoSuit),
  pajamaDreaming: bindings(DUPLICANT_BINDING_IDS.pajamaDreaming),
  wasteMode: bindings(DUPLICANT_BINDING_IDS.facilities),
  washMode: bindings(DUPLICANT_BINDING_IDS.facilities),
  showerMode: bindings(DUPLICANT_BINDING_IDS.facilities),
  waterCoolerMode: bindings(DUPLICANT_BINDING_IDS.facilities),
  drinkMode: bindings(DUPLICANT_BINDING_IDS.facilities),
  drinkLit: bindings(DUPLICANT_BINDING_IDS.facilities),
  saunaMode: bindings(DUPLICANT_BINDING_IDS.facilities),
  saunaLit: bindings(DUPLICANT_BINDING_IDS.facilities),
  hotTubMode: bindings(DUPLICANT_BINDING_IDS.facilities),
  hotTubLit: bindings(DUPLICANT_BINDING_IDS.facilities),
  hotTubOccupancy: bindings(DUPLICANT_BINDING_IDS.facilities),
  facilityUses: bindings(DUPLICANT_BINDING_IDS.facilities),
  services: bindings(DUPLICANT_BINDING_IDS.facilities),
} satisfies Record<keyof StandardDuplicantAnnotationConfig, GraphFieldBinding>;

export const BIONIC_GRAPH_COVERAGE = {
  battery: implicit('电池类型直接由输入物质节点和边表达'),
  garnish: bindings(DUPLICANT_BINDING_IDS.garnish),
  lubricated: bindings(DUPLICANT_BINDING_IDS.lubrication),
  lubricant: bindings(DUPLICANT_BINDING_IDS.lubrication),
  power: bindings(DUPLICANT_BINDING_IDS.powerDifficulty, DUPLICANT_BINDING_IDS.garnish),
  microchipBedtimeSeconds: bindings(DUPLICANT_BINDING_IDS.microchipProduction),
  microchipLastBedtimeSeconds: { kind: 'internal', reason: '仅用于兼容旧版仿生人睡眠时间记录，不作为画布摘要配置' },
  services: bindings(DUPLICANT_BINDING_IDS.services),
} satisfies Record<keyof BionicConfig, GraphFieldBinding>;

export function standardDuplicantAnnotations(ctx: AnnotationContext<StandardDuplicantAnnotationConfig>): GraphAnnotation[] {
  return DUPLICANT_ANNOTATION_BINDINGS.flatMap((binding) => binding.build(ctx));
}

export function bionicAnnotations(ctx: AnnotationContext<BionicConfig>): GraphAnnotation[] {
  return BIONIC_ANNOTATION_BINDINGS.flatMap((binding) => binding.build({ ...ctx, config: { ...DEFAULT_BIONIC_CONFIG, ...ctx.config } }));
}
