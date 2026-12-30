import type { AlgaeHabitatConfig, GeyserConfig, HeatTransferNodeConfig, LiquidTepidizerNodeConfig, ManualGeneratorConfig, RadboltGeneratorConfig, SteamTurbineNodeConfig } from '../types';
import { deriveGeyserStats, geysers, nameOf } from '../data/database';
import { heatTransferNodePorts, normalizeHeatTransferNodeConfig, normalizeLiquidTepidizerNodeConfig, normalizeSteamTurbineNodeConfig, STEAM_TURBINE, THERMO_REGULATOR } from '../data/heatModel';
import { normalizeRadboltGeneratorConfig } from '../data/radboltModel';
import { normalizeAlgaeHabitatConfig } from '../data/algaeHabitatModel';
import { manualGeneratorStats } from '../data/manualGeneratorModel';
import { runtimeT } from '../i18n/runtime';
import { entityIcon, gameStatusAnnotation, iconAnnotation, materialIcon, statusAnnotation } from './helpers';
import type { AnnotationBinding, AnnotationContext, GraphAnnotation, GraphFieldBinding } from './types';

const bindings = (...ids: string[]): GraphFieldBinding => ({ kind: 'bindings', ids });

export const OPERATIONAL_BINDING_IDS = {
  turbineInlets: 'steam-turbine.inlets',
  turbineTemperature: 'steam-turbine.insufficient-temperature',
  geyserTuning: 'geyser.tuning',
  geyserAverage: 'geyser.average',
  geyserActiveTime: 'geyser.active-time',
  geyserPreset: 'geyser.preset',
  radboltRadiation: 'radbolt.radiation',
  heatTransferCoolant: 'heat-transfer.coolant',
  liquidTepidizerMode: 'liquid-tepidizer.mode',
  algaeHabitatLight: 'algae-habitat.light',
  algaeHabitatCO2: 'algae-habitat.ambient-co2',
  manualGeneratorUtilization: 'manual-generator.utilization',
  heatTransferFlow: 'heat-transfer.flow',
  heatTransferMode: 'heat-transfer.mode',
  heatTransferInputTemperature: 'heat-transfer.input-temperature',
  heatTransferPacketMode: 'heat-transfer.packet-mode',
} as const;

export function algaeHabitatAnnotations(ctx: AnnotationContext<AlgaeHabitatConfig>): GraphAnnotation[] {
  const config = normalizeAlgaeHabitatConfig(ctx.config);
  return [
    statusAnnotation({
      id: OPERATIONAL_BINDING_IDS.algaeHabitatLight,
      label: config.lit
        ? runtimeT('annotations', 'operational.lit', '有光')
        : runtimeT('annotations', 'operational.unlit', '无光'),
      title: runtimeT('annotations', 'operational.algaeLightTitle', '光照只改变氧气产量，不改变藻类、水、污染水或二氧化碳流量。'),
      tone: config.lit ? 'positive' : 'neutral',
      section: 'setting',
      order: 10,
    }),
    statusAnnotation({
      id: OPERATIONAL_BINDING_IDS.algaeHabitatCO2,
      label: config.ambientCO2
        ? runtimeT('annotations', 'operational.absorbAmbientCO2', '吸收环境二氧化碳')
        : runtimeT('annotations', 'operational.excludeAmbientCO2', '未计入环境二氧化碳'),
      title: runtimeT('annotations', 'operational.ambientCO2Title', '环境二氧化碳是可选吸收项；即使没有二氧化碳，主转换仍会运行。'),
      section: 'setting',
      order: 11,
    }),
  ];
}

export function steamTurbineAnnotations(ctx: AnnotationContext<SteamTurbineNodeConfig>): GraphAnnotation[] {
  const config = normalizeSteamTurbineNodeConfig(ctx.config);
  const blocked = STEAM_TURBINE.maxInlets - config.openInlets;
  const tooCold = config.steamTempC < STEAM_TURBINE.minActiveSteamTempC;
  const result: GraphAnnotation[] = [
    gameStatusAnnotation({
      id: OPERATIONAL_BINDING_IDS.turbineTemperature,
      gameTag: 'BUILDING.STATUSITEMS.TURBINE_INSUFFICIENT_TEMPERATURE',
      label: runtimeT('annotations', 'operational.steamTemperature', '蒸汽温度：{{temperature}}°C', { temperature: config.steamTempC }),
      title: tooCold
        ? runtimeT('annotations', 'operational.steamTooColdTitle', '蒸汽温度至少需要 {{minimum}}°C，当前低温会阻断运行。', { minimum: STEAM_TURBINE.minActiveSteamTempC })
        : runtimeT('annotations', 'operational.steamTemperatureTitle', '当前入口蒸汽温度；最低运行温度为 {{minimum}}°C。', { minimum: STEAM_TURBINE.minActiveSteamTempC }),
      tone: tooCold ? 'negative' : 'neutral',
      blocking: tooCold,
      order: 9,
    }),
    gameStatusAnnotation({
      id: OPERATIONAL_BINDING_IDS.turbineInlets,
      gameTag: 'BUILDING.STATUSITEMS.TURBINE_PARTIALLY_BLOCKED_INPUT',
      label: runtimeT('annotations', 'operational.openInlets', '开放入口：{{open}}/{{maximum}}', { open: config.openInlets, maximum: STEAM_TURBINE.maxInlets }),
      title: runtimeT('annotations', 'operational.openInletsTitle', '开放 {{open}} 个入口，受阻 {{blocked}} 个入口。', { open: config.openInlets, blocked }),
      tone: blocked > 0 ? 'warning' : 'neutral',
      order: 10,
    }),
  ];
  return result;
}

export function geyserAnnotations(ctx: AnnotationContext<GeyserConfig>): GraphAnnotation[] {
  const id = ctx.entityId.replace('geyser/', '');
  const geyser = (geysers as any[]).find((item) => item.id === id);
  if (!geyser) return [];
  const stats = deriveGeyserStats(geyser, ctx.config);
  const averageStats = deriveGeyserStats(geyser, { mode: 'quick' });
  const tuners = Math.max(0, Math.min(5, Math.round(ctx.config.tuners ?? 0)));
  const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
  const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-4);
  const quickPreset = stats.mode !== 'quick' ? null
    : close(stats.activeAvgGs, geyser.rateMin * 1000 / 600)
      && close(stats.eruptionPct, geyser.iterPctMin)
      && close(stats.yearPct, geyser.yearPctMin) ? '最低'
    : close(stats.activeAvgGs, geyser.rateMax * 1000 / 600)
      && close(stats.eruptionPct, geyser.iterPctMax)
      && close(stats.yearPct, geyser.yearPctMax) ? '最高'
    : close(stats.activeAvgGs, averageStats.activeAvgGs)
      && close(stats.eruptionPct, averageStats.eruptionPct)
      && close(stats.yearPct, averageStats.yearPct) ? '平均'
    : '自定义';
  return [
    statusAnnotation({
      id: OPERATIONAL_BINDING_IDS.geyserAverage,
      label: runtimeT('annotations', 'operational.averageOutput', '平均产量：{{rate}} 克/秒', { rate: round(stats.baseAverageRateGs) }),
      section: 'setting',
      order: 7,
    }),
    statusAnnotation({
      id: OPERATIONAL_BINDING_IDS.geyserActiveTime,
      label: runtimeT('annotations', 'operational.activeTime', '活跃时间：{{seconds}} 秒/周期', { seconds: round(stats.yearPct * 600) }),
      section: 'setting',
      order: 8,
    }),
    ...(stats.mode === 'quick' && quickPreset !== '自定义' ? [statusAnnotation({
      id: OPERATIONAL_BINDING_IDS.geyserPreset,
      label: runtimeT('annotations', 'operational.estimatePreset', '估算预设：{{preset}}', {
        preset: runtimeT('annotations', `operational.preset.${quickPreset}`, quickPreset ?? '自定义'),
      }),
      section: 'setting',
      order: 9,
    })] : []),
    ...(stats.mode === 'game' ? [
      statusAnnotation({
        id: OPERATIONAL_BINDING_IDS.geyserPreset,
        label: runtimeT('annotations', 'operational.gameData', '游戏数据'),
        section: 'setting',
        order: 9,
      }),
      statusAnnotation({
        id: 'geyser.eruption-schedule',
        label: runtimeT('annotations', 'operational.eruptionSchedule', '喷发：{{duration}}/{{period}}秒', { duration: round(stats.eruptionDurationSec), period: round(stats.eruptionPeriodSec) }),
        section: 'setting',
        order: 9.1,
      }),
      statusAnnotation({
        id: 'geyser.active-schedule',
        label: runtimeT('annotations', 'operational.activeSchedule', '活跃：{{duration}}/{{period}}周期', { duration: round(stats.activeDurationCycles), period: round(stats.activePeriodCycles) }),
        section: 'setting',
        order: 9.2,
      }),
    ] : []),
    ...(tuners > 0 ? [gameStatusAnnotation({
      id: 'geyser.geotuned',
      gameTag: 'BUILDING.STATUSITEMS.GEYSER_GEOTUNED',
      label: runtimeT('annotations', 'operational.geotuned', '地质调谐'),
      title: runtimeT('annotations', 'operational.geotunedTitle', '{{count}} 台地质调谐仪均在稳态中生效。', { count: tuners }),
      order: 10,
    }), iconAnnotation({
      id: 'geyser.geotuner',
      icon: entityIcon('GeoTuner'),
      label: runtimeT('annotations', 'operational.geotunerCount', '地质调谐仪 ×{{count}}', { count: tuners }),
      value: `×${tuners}`,
      group: 'facility',
      order: 300,
    })] : []),
  ];
}

export function radboltGeneratorAnnotations(ctx: AnnotationContext<RadboltGeneratorConfig>): GraphAnnotation[] {
  const config = normalizeRadboltGeneratorConfig(ctx.config);
  return [
    gameStatusAnnotation({
      id: OPERATIONAL_BINDING_IDS.radboltRadiation,
      gameTag: 'BUILDING.STATUSITEMS.COLLECTINGHEP',
      label: runtimeT('annotations', 'operational.ambientRadiation', '环境辐射：{{rads}} rads/周期', { rads: Math.round(config.radiationRadsPerCycle * 10) / 10 }),
      title: runtimeT('annotations', 'operational.ambientRadiationTitle', '发生器下方采样格的辐射强度设置。'),
      order: 11,
    }),
  ];
}

export function manualGeneratorAnnotations(ctx: AnnotationContext<ManualGeneratorConfig>): GraphAnnotation[] {
  const stats = manualGeneratorStats(ctx.config);
  const pct = Math.round(stats.utilization * 1000) / 10;
  return [statusAnnotation({
    id: OPERATIONAL_BINDING_IDS.manualGeneratorUtilization,
    label: runtimeT('annotations', 'operational.longTermUptime', '长期运行：{{percent}}%', { percent: pct }),
    title: runtimeT('annotations', 'operational.manualGeneratorTitle', '运行时固定 400W；当前每台长期平均 {{average}}W。启动阈值只影响启停批次，不改变稳态总量。', { average: Math.round(stats.averagePowerW * 100) / 100 }),
    tone: stats.utilization > 0 ? 'positive' : 'neutral',
    section: 'setting',
    order: 10,
  })];
}

export function heatTransferAnnotations(ctx: AnnotationContext<HeatTransferNodeConfig>): GraphAnnotation[] {
  const config = normalizeHeatTransferNodeConfig(ctx.config, ctx.entityId);
  const stats = heatTransferNodePorts(config, ctx.entityId).meta.coolant;
  const gas = ctx.entityId === THERMO_REGULATOR.id;
  const coolantName = nameOf(config.coolantId);
  const flowLabel = Math.round(config.flowKgS * 100) / 100;
  return [
    statusAnnotation({
      id: OPERATIONAL_BINDING_IDS.heatTransferCoolant,
      label: gas
        ? runtimeT('annotations', 'operational.workingGas', '工作气体：{{coolant}}', { coolant: coolantName })
        : runtimeT('annotations', 'operational.coolant', '冷却液：{{coolant}}', { coolant: coolantName }),
      title: gas
        ? runtimeT('annotations', 'operational.workingGasTitle', '温度调节器当前使用{{coolant}}作为工作气体。', { coolant: coolantName })
        : runtimeT('annotations', 'operational.coolantTitle', '液温调节器当前使用{{coolant}}作为冷却液。', { coolant: coolantName }),
      section: 'setting',
      order: 8,
    }),
    statusAnnotation({
      id: OPERATIONAL_BINDING_IDS.heatTransferFlow,
      label: runtimeT('annotations', 'operational.flowRate', '流量：{{flow}} kg/秒', { flow: flowLabel }),
      title: gas
        ? runtimeT('annotations', 'operational.gasFlowRateTitle', '每台温度调节器的平均气体流量为 {{flow}} kg/秒。', { flow: flowLabel })
        : runtimeT('annotations', 'operational.flowRateTitle', '每台液温调节器的冷却液流量为 {{flow}} kg/秒。', { flow: flowLabel }),
      section: 'setting',
      order: 9,
    }),
    ...(gas ? [
      statusAnnotation({
        id: OPERATIONAL_BINDING_IDS.heatTransferInputTemperature,
        label: runtimeT('annotations', 'operational.gasInputTemperature', '入口温度：{{temperature}}°C', {
          temperature: Math.round(config.inputTemperatureC * 100) / 100,
        }),
        title: stats.phaseChangeRisk
          ? runtimeT('annotations', 'operational.gasCondensationRiskTitle', '输出温度 {{output}}°C 低于相变触发温度 {{trigger}}°C，可能在管道中冷凝并造成损坏。', {
            output: Math.round(stats.outputTemperatureC * 100) / 100,
            trigger: Math.round((stats.phaseChangeTriggerC ?? 0) * 100) / 100,
          })
          : runtimeT('annotations', 'operational.gasOutputTemperatureTitle', '温度调节器当前把气体从 {{input}}°C 冷却到 {{output}}°C。', {
            input: Math.round(stats.inputTemperatureC * 100) / 100,
            output: Math.round(stats.outputTemperatureC * 100) / 100,
          }),
        tone: stats.phaseChangeRisk ? 'warning' : 'neutral',
        section: 'setting',
        order: 10,
      }),
      statusAnnotation({
        id: OPERATIONAL_BINDING_IDS.heatTransferPacketMode,
        label: config.packetMode === 'continuous'
          ? runtimeT('annotations', 'operational.continuousPackets', '连续小包')
          : runtimeT('annotations', 'operational.fullPackets', '满包间歇'),
        title: config.packetMode === 'continuous'
          ? runtimeT('annotations', 'operational.continuousPacketsTitle', '非零流量时设备持续活跃并按完整铭牌功率耗电。')
          : runtimeT('annotations', 'operational.fullPacketsTitle', '按满包间歇供气折算运行占比和长期平均功率。'),
        section: 'setting',
        order: 11,
      }),
    ] : []),
    ...(config.heatMode === 'ignore' ? [statusAnnotation({
      id: OPERATIONAL_BINDING_IDS.heatTransferMode,
      label: runtimeT('annotations', 'common.ignoreHeat', '忽略热量'),
      title: gas
        ? runtimeT('annotations', 'operational.ignoreRegulatorHeatTitle', '当前不把温度调节器的冷热端接入 Heat 平衡。')
        : runtimeT('annotations', 'operational.ignoreHeatTitle', '当前不把液温调节器的冷热端接入 Heat 平衡。'),
      section: 'setting' as const,
      order: 12,
    })] : []),
    iconAnnotation({
      id: 'heat-transfer.coolant-icon',
      icon: materialIcon(config.coolantId),
      label: gas
        ? runtimeT('annotations', 'operational.workingGas', '工作气体：{{coolant}}', { coolant: coolantName })
        : runtimeT('annotations', 'operational.coolant', '冷却液：{{coolant}}', { coolant: coolantName }),
      group: 'material',
      order: 300,
    }),
  ];
}

export function liquidTepidizerAnnotations(ctx: AnnotationContext<LiquidTepidizerNodeConfig>): GraphAnnotation[] {
  const config = normalizeLiquidTepidizerNodeConfig(ctx.config);
  if (config.mode !== 'turbo') return [];
  return [statusAnnotation({
    id: OPERATIONAL_BINDING_IDS.liquidTepidizerMode,
    label: runtimeT('annotations', 'operational.highPowerMode', '高功率模式'),
    title: runtimeT('annotations', 'operational.highPowerModeTitle', '耗电由功率标签表达，产热由 Heat 边表达。'),
    tone: 'warning',
    section: 'setting',
    order: 10,
  })];
}

export const STEAM_TURBINE_ANNOTATION_BINDINGS: readonly AnnotationBinding<SteamTurbineNodeConfig>[] = [{
  id: OPERATIONAL_BINDING_IDS.turbineInlets,
  fields: ['openInlets'],
  build: steamTurbineAnnotations,
}, {
  id: OPERATIONAL_BINDING_IDS.turbineTemperature,
  fields: ['steamTempC'],
  build: steamTurbineAnnotations,
}];

export const GEYSER_ANNOTATION_BINDINGS: readonly AnnotationBinding<GeyserConfig>[] = [{
  id: OPERATIONAL_BINDING_IDS.geyserTuning,
  fields: ['mode', 'tuners', 'activeAvgGs', 'eruptionPct', 'yearPct', 'gameRateMode', 'gamePeakRateGs', 'gamePeakInput', 'gameAverageRateGs', 'eruptionPeriodSec', 'eruptionDurationSec', 'activePeriodCycles', 'activeDurationCycles'],
  build: geyserAnnotations,
}];

export const RADBOLT_ANNOTATION_BINDINGS: readonly AnnotationBinding<RadboltGeneratorConfig>[] = [{
  id: OPERATIONAL_BINDING_IDS.radboltRadiation,
  fields: ['radiationRadsPerCycle'],
  build: radboltGeneratorAnnotations,
}];

export const MANUAL_GENERATOR_ANNOTATION_BINDINGS: readonly AnnotationBinding<ManualGeneratorConfig>[] = [{
  id: OPERATIONAL_BINDING_IDS.manualGeneratorUtilization,
  fields: ['utilization'],
  build: manualGeneratorAnnotations,
}];

export const HEAT_TRANSFER_ANNOTATION_BINDINGS: readonly AnnotationBinding<HeatTransferNodeConfig>[] = [{
  id: OPERATIONAL_BINDING_IDS.heatTransferCoolant,
  fields: ['coolantId'],
  build: heatTransferAnnotations,
}, {
  id: OPERATIONAL_BINDING_IDS.heatTransferFlow,
  fields: ['flowKgS'],
  build: heatTransferAnnotations,
}, {
  id: OPERATIONAL_BINDING_IDS.heatTransferMode,
  fields: ['heatMode'],
  build: heatTransferAnnotations,
}, {
  id: OPERATIONAL_BINDING_IDS.heatTransferInputTemperature,
  fields: ['inputTemperatureC'],
  build: heatTransferAnnotations,
}, {
  id: OPERATIONAL_BINDING_IDS.heatTransferPacketMode,
  fields: ['packetMode'],
  build: heatTransferAnnotations,
}];

export const LIQUID_TEPIDIZER_ANNOTATION_BINDINGS: readonly AnnotationBinding<LiquidTepidizerNodeConfig>[] = [{
  id: OPERATIONAL_BINDING_IDS.liquidTepidizerMode,
  fields: ['mode'],
  build: liquidTepidizerAnnotations,
}];

export const ALGAE_HABITAT_ANNOTATION_BINDINGS: readonly AnnotationBinding<AlgaeHabitatConfig>[] = [
  {
    id: OPERATIONAL_BINDING_IDS.algaeHabitatLight,
    fields: ['lit'],
    build: algaeHabitatAnnotations,
  },
  {
    id: OPERATIONAL_BINDING_IDS.algaeHabitatCO2,
    fields: ['ambientCO2'],
    build: algaeHabitatAnnotations,
  },
];

export const STEAM_TURBINE_GRAPH_COVERAGE = {
  steamTempC: bindings(OPERATIONAL_BINDING_IDS.turbineTemperature),
  openInlets: bindings(OPERATIONAL_BINDING_IDS.turbineInlets),
  steamTempEditedAt: { kind: 'internal', reason: '仅用于温度编辑时序，不是用户语义' },
} satisfies Record<keyof SteamTurbineNodeConfig, GraphFieldBinding>;

export const GEYSER_GRAPH_COVERAGE = {
  mode: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  tuners: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  activeAvgGs: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  eruptionPct: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  yearPct: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  gameRateMode: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  gamePeakRateGs: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  gamePeakInput: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  gameAverageRateGs: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  eruptionPeriodSec: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  eruptionDurationSec: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  activePeriodCycles: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
  activeDurationCycles: bindings(OPERATIONAL_BINDING_IDS.geyserTuning),
} satisfies Record<keyof GeyserConfig, GraphFieldBinding>;

export const RADBOLT_GRAPH_COVERAGE = {
  radiationRadsPerCycle: bindings(OPERATIONAL_BINDING_IDS.radboltRadiation),
} satisfies Record<keyof RadboltGeneratorConfig, GraphFieldBinding>;

export const MANUAL_GENERATOR_GRAPH_COVERAGE = {
  utilization: bindings(OPERATIONAL_BINDING_IDS.manualGeneratorUtilization),
} satisfies Record<keyof ManualGeneratorConfig, GraphFieldBinding>;

export const HEAT_TRANSFER_GRAPH_COVERAGE = {
  coolantId: bindings(OPERATIONAL_BINDING_IDS.heatTransferCoolant),
  flowKgS: bindings(OPERATIONAL_BINDING_IDS.heatTransferFlow),
  inputTemperatureC: bindings(OPERATIONAL_BINDING_IDS.heatTransferInputTemperature),
  packetMode: bindings(OPERATIONAL_BINDING_IDS.heatTransferPacketMode),
  heatMode: bindings(OPERATIONAL_BINDING_IDS.heatTransferMode),
} satisfies Record<keyof HeatTransferNodeConfig, GraphFieldBinding>;

export const LIQUID_TEPIDIZER_GRAPH_COVERAGE = {
  mode: bindings(OPERATIONAL_BINDING_IDS.liquidTepidizerMode),
} satisfies Record<keyof LiquidTepidizerNodeConfig, GraphFieldBinding>;

export const ALGAE_HABITAT_GRAPH_COVERAGE = {
  lit: bindings(OPERATIONAL_BINDING_IDS.algaeHabitatLight),
  ambientCO2: bindings(OPERATIONAL_BINDING_IDS.algaeHabitatCO2),
} satisfies Record<keyof AlgaeHabitatConfig, GraphFieldBinding>;
