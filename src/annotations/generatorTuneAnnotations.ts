import type { GeneratorTuneConfig, PowerControlStationNodeConfig } from '../types';
import {
  POWER_CONTROL_STATION_ENTITY_ID,
  generatorTuneStats,
  isPowerTinkerableGenerator,
  powerControlStationStats,
} from '../data/generatorTuneModel';
import { runtimeT } from '../i18n/runtime';
import { entityIcon, gameStatusAnnotation, iconAnnotation, statusAnnotation } from './helpers';
import type { AnnotationBinding, AnnotationContext, GraphAnnotation, GraphFieldBinding } from './types';

export const GENERATOR_TUNE_BINDING_IDS = {
  status: 'generator-tune.status',
  facility: 'generator-tune.facility',
} as const;

/**
 * 持续调校是发电机自身的游戏效果，但其物料来源是可共享的电控站。
 * 因此节点上同时显示原生 Buff tag 和底部设施图标，和牧场/农业站的表达一致。
 */
export function generatorTuneAnnotations(ctx: AnnotationContext<GeneratorTuneConfig>): GraphAnnotation[] {
  if (!isPowerTinkerableGenerator(ctx.entityId)) return [];
  const stats = generatorTuneStats(ctx.config);
  if (!stats.enabled) return [];

  const duration = Math.round(stats.durationCycles * 100) / 100;
  const install = Math.round(stats.installWorkSeconds * 100) / 100;
  const uptime = Math.round(stats.buffUptime * 10_000) / 100;
  const averageMultiplier = Math.round(stats.powerMultiplier * 10_000) / 10_000;
  return [
    gameStatusAnnotation({
      id: GENERATOR_TUNE_BINDING_IDS.status,
      gameTag: 'DUPLICANTS.MODIFIERS.POWERTINKER',
      title: runtimeT('annotations', 'generatorTune.statusTitle', '工程师的调校激活时使发电功率提高 50%；当前持续 {{duration}} 周期、安装 {{install}} 秒，在线率 {{uptime}}%，长期平均发电倍率 ×{{averageMultiplier}}。', { duration, install, uptime, averageMultiplier }),
      order: 20,
    }),
    statusAnnotation({
      id: 'generator-tune.machinery',
      label: runtimeT('annotations', 'common.machineryAttribute', '机械属性：{{level}}', { level: stats.tunerMachinery }),
      title: runtimeT('annotations', 'generatorTune.machineryTitle', '机械属性决定调校持续时间和微芯片安装速度；当前效果持续 {{duration}} 周期。', { duration }),
      section: 'setting',
      order: 21,
    }),
    ...(stats.installerLit ? [gameStatusAnnotation({
      id: 'generator-tune.lit',
      gameTag: 'DUPLICANTS.STATUSITEMS.LIGHTWORKEFFICIENCYBONUS',
      label: runtimeT('annotations', 'common.lightedWorkspace', '明亮的工作区'),
      title: runtimeT('annotations', 'generatorTune.litTitle', '安装微芯片的工作格有光，安装速度 +15%。'),
      order: 22,
    })] : []),
    iconAnnotation({
      id: GENERATOR_TUNE_BINDING_IDS.facility,
      icon: entityIcon('PowerControlStation'),
      label: runtimeT('annotations', 'generatorTune.powerControlStation', '电控站（持续供应微芯片）'),
      group: 'facility',
      order: 300,
    }),
  ];
}

export const GENERATOR_TUNE_ANNOTATION_BINDINGS: readonly AnnotationBinding<GeneratorTuneConfig>[] = [{
  id: GENERATOR_TUNE_BINDING_IDS.status,
  fields: ['enabled', 'tunerMachinery', 'installerLit'],
  build: generatorTuneAnnotations,
}, {
  id: GENERATOR_TUNE_BINDING_IDS.facility,
  fields: ['enabled'],
  build: generatorTuneAnnotations,
}];

const bindings = (...ids: string[]): GraphFieldBinding => ({ kind: 'bindings', ids });

export const GENERATOR_TUNE_GRAPH_COVERAGE = {
  enabled: bindings(GENERATOR_TUNE_BINDING_IDS.status, GENERATOR_TUNE_BINDING_IDS.facility),
  tunerMachinery: bindings(GENERATOR_TUNE_BINDING_IDS.status),
  installerLit: bindings(GENERATOR_TUNE_BINDING_IDS.status),
} satisfies Record<keyof GeneratorTuneConfig, GraphFieldBinding>;

export const POWER_CONTROL_STATION_BINDING_ID = 'power-control-station.production';

/** 电控站节点上的紧凑制片口径；实际材料/速率仍由物质边参与求解。 */
export function powerControlStationAnnotations(
  ctx: AnnotationContext<PowerControlStationNodeConfig>,
): GraphAnnotation[] {
  if (ctx.entityId !== POWER_CONTROL_STATION_ENTITY_ID) return [];
  const stats = powerControlStationStats(ctx.config);
  return [statusAnnotation({
    id: POWER_CONTROL_STATION_BINDING_ID,
    label: runtimeT('annotations', 'common.machineryAttribute', '机械属性：{{level}}', { level: stats.makerMachinery }),
    title: runtimeT('annotations', 'generatorTune.stationProductionTitle', '材料和制片产量由物质边表达；当前净制作时间 {{seconds}} 秒。', { seconds: Math.round(stats.craftSeconds * 100) / 100 }),
    section: 'setting',
    order: 10,
  }), ...(stats.makerLit ? [gameStatusAnnotation({
    id: 'power-control-station.lit',
    gameTag: 'DUPLICANTS.STATUSITEMS.LIGHTWORKEFFICIENCYBONUS',
    label: runtimeT('annotations', 'common.lightedWorkspace', '明亮的工作区'),
    title: runtimeT('annotations', 'generatorTune.stationLitTitle', '工作格有光，微芯片制作速度 +15%。'),
    order: 20,
  })] : [])];
}

export const POWER_CONTROL_STATION_ANNOTATION_BINDINGS: readonly AnnotationBinding<PowerControlStationNodeConfig>[] = [{
  id: POWER_CONTROL_STATION_BINDING_ID,
  fields: ['materialId', 'makerMachinery', 'makerLit'],
  build: powerControlStationAnnotations,
}];

export const POWER_CONTROL_STATION_GRAPH_COVERAGE = {
  materialId: bindings(POWER_CONTROL_STATION_BINDING_ID),
  makerMachinery: bindings(POWER_CONTROL_STATION_BINDING_ID),
  makerLit: bindings(POWER_CONTROL_STATION_BINDING_ID),
} satisfies Record<keyof PowerControlStationNodeConfig, GraphFieldBinding>;
