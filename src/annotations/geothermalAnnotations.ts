import type { GeothermalHeatPumpNodeConfig } from '../types';
import {
  GEOTHERMAL_VENT_ID,
  geothermalHeatPumpNodeModel,
  normalizeGeothermalHeatPumpNodeConfig,
} from '../data/geothermalHeatPumpModel';
import { nameOf } from '../data/database';
import { runtimeT } from '../i18n/runtime';
import { entityIcon, iconAnnotation, statusAnnotation } from './helpers';
import type {
  AnnotationBinding,
  AnnotationContext,
  GraphAnnotation,
  GraphFieldBinding,
} from './types';

export const GEOTHERMAL_BINDING_IDS = {
  vents: 'geothermal.vents',
  inlet: 'geothermal.inlet',
} as const;

export function geothermalAnnotations(
  ctx: AnnotationContext<GeothermalHeatPumpNodeConfig>,
): GraphAnnotation[] {
  const config = normalizeGeothermalHeatPumpNodeConfig(ctx.config);
  const model = geothermalHeatPumpNodeModel(config);
  return [
    statusAnnotation({
      id: GEOTHERMAL_BINDING_IDS.inlet,
      label: config.inputMode === 'mixture'
        ? runtimeT('annotations', 'geothermal.mixedInlet', '混合入口')
        : runtimeT('annotations', 'geothermal.singleInlet', '单一入口'),
      title: runtimeT('annotations', 'geothermal.inletTitle', '12 吨批次，入口按质量×比热容加权；当前长期估算 {{rate}} kg/s。', { rate: Math.round(model.meta.inputRateKgS * 1000) / 1000 }),
      tone: 'neutral',
      section: 'setting',
      order: 20,
    }),
    ...config.inputs.map((input, index) => statusAnnotation({
      id: `geothermal.input.${input.materialId}`,
      label: runtimeT('annotations', 'geothermal.input', '{{material}}：{{share}}% · {{temperature}}°C', { material: nameOf(input.materialId), share: Math.round(input.share * 1000) / 10, temperature: Math.round(input.temperatureC * 100) / 100 }),
      title: runtimeT('annotations', 'geothermal.inputTitle', '入口质量占比与温度；物质吞吐量仍由边表达。'),
      tone: 'neutral',
      section: 'setting',
      order: 21 + index,
    })),
    statusAnnotation({
      id: 'geothermal.output-temperature',
      label: runtimeT('annotations', 'geothermal.outputTemperature', '排放温度：{{temperature}}°C', { temperature: Math.round(model.meta.outputTemperatureC * 100) / 100 }),
      tone: 'neutral',
      section: 'setting',
      order: 25,
    }),
    iconAnnotation({
      id: GEOTHERMAL_BINDING_IDS.vents,
      icon: entityIcon(GEOTHERMAL_VENT_ID),
      label: runtimeT('annotations', 'geothermal.ventCount', '地热排气口 ×{{count}}', { count: config.ventCount }),
      value: `×${config.ventCount}`,
      group: 'facility',
      order: 300,
    }),
  ];
}

export const GEOTHERMAL_ANNOTATION_BINDINGS: readonly AnnotationBinding<
  GeothermalHeatPumpNodeConfig
>[] = [{
  id: GEOTHERMAL_BINDING_IDS.vents,
  fields: ['ventCount'],
  build: geothermalAnnotations,
}, {
  id: GEOTHERMAL_BINDING_IDS.inlet,
  fields: ['inputMode', 'inputs'],
  build: geothermalAnnotations,
}];

const bindings = (...ids: string[]): GraphFieldBinding => ({ kind: 'bindings', ids });

export const GEOTHERMAL_GRAPH_COVERAGE = {
  ventCount: bindings(GEOTHERMAL_BINDING_IDS.vents),
  inputMode: bindings(GEOTHERMAL_BINDING_IDS.inlet),
  inputs: bindings(GEOTHERMAL_BINDING_IDS.inlet),
} satisfies Record<keyof GeothermalHeatPumpNodeConfig, GraphFieldBinding>;
