import type { FarmStationNodeConfig } from '../types';
import { FARM_STATION_ENTITY_ID, farmStationStats } from '../data/farmStationModel';
import { runtimeT } from '../i18n/runtime';
import { gameStatusAnnotation, statusAnnotation } from './helpers';
import type { AnnotationBinding, AnnotationContext, GraphAnnotation, GraphFieldBinding } from './types';

export const FARM_STATION_PRODUCTION_BINDING_ID = 'farm-station.production';
export const FARM_STATION_LIGHT_BINDING_ID = 'farm-station.lit';

function farmStationProductionAnnotations(
  ctx: AnnotationContext<FarmStationNodeConfig>,
): GraphAnnotation[] {
  if (ctx.entityId !== FARM_STATION_ENTITY_ID) return [];
  const stats = farmStationStats(ctx.config);
  const seconds = Math.round(stats.craftSeconds * 100) / 100;
  return [statusAnnotation({
    id: FARM_STATION_PRODUCTION_BINDING_ID,
    label: runtimeT('annotations', 'common.machineryAttribute', '机械属性：{{level}}', { level: stats.makerMachinery }),
    title: runtimeT('annotations', 'farmStation.productionTitle', '肥料输入和微肥产量由物质边表达；当前净制作时间 {{seconds}} 秒。', { seconds }),
    section: 'setting',
    order: 10,
  })];
}

function farmStationLightAnnotations(
  ctx: AnnotationContext<FarmStationNodeConfig>,
): GraphAnnotation[] {
  if (ctx.entityId !== FARM_STATION_ENTITY_ID || !farmStationStats(ctx.config).makerLit) return [];
  return [gameStatusAnnotation({
    id: FARM_STATION_LIGHT_BINDING_ID,
    gameTag: 'DUPLICANTS.STATUSITEMS.LIGHTWORKEFFICIENCYBONUS',
    title: runtimeT('annotations', 'farmStation.litTitle', '复制人在明亮工作区制作微肥，工作速度 +15%。'),
    order: 20,
  })];
}

export function farmStationAnnotations(
  ctx: AnnotationContext<FarmStationNodeConfig>,
): GraphAnnotation[] {
  return [
    ...farmStationProductionAnnotations(ctx),
    ...farmStationLightAnnotations(ctx),
  ];
}

export const FARM_STATION_ANNOTATION_BINDINGS: readonly AnnotationBinding<FarmStationNodeConfig>[] = [{
  id: FARM_STATION_PRODUCTION_BINDING_ID,
  fields: ['makerMachinery', 'makerLit'],
  build: farmStationProductionAnnotations,
}, {
  id: FARM_STATION_LIGHT_BINDING_ID,
  fields: ['makerLit'],
  build: farmStationLightAnnotations,
}];

const bindings = (...ids: string[]): GraphFieldBinding => ({ kind: 'bindings', ids });

export const FARM_STATION_GRAPH_COVERAGE = {
  makerMachinery: bindings(FARM_STATION_PRODUCTION_BINDING_ID),
  makerLit: bindings(FARM_STATION_PRODUCTION_BINDING_ID, FARM_STATION_LIGHT_BINDING_ID),
} satisfies Record<keyof FarmStationNodeConfig, GraphFieldBinding>;
