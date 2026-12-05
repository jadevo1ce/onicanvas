import type {
  DuplicantFacilityRuntimeConfig,
  ProcessNodeData,
  ResearchReactorNodeConfig,
  TemperatureChangeNodeConfig,
  TransitionNodeConfig,
} from '../types';
import type { Process } from '../data/processes';
import {
  duplicantFacilityByProcessId,
  duplicantFacilityUseStats,
} from '../data/processes';
import { normalizeResearchReactorNodeConfig } from '../data/researchReactorModel';
import {
  normalizeTemperatureChangeNodeConfig,
  normalizeTransitionNodeConfig,
  transitionForProcessId,
} from '../data/heatModel';
import { runtimeT } from '../i18n/runtime';
import { gameStatusAnnotation, statusAnnotation } from './helpers';
import type { GraphAnnotation } from './types';

const rounded = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

export function researchReactorAnnotations(config: ResearchReactorNodeConfig = {}): GraphAnnotation[] {
  const normalized = normalizeResearchReactorNodeConfig(config);
  return [
    statusAnnotation({
      id: 'research-reactor.mode',
      label: normalized.mode === 'coolant'
        ? runtimeT('annotations', 'special.reactorCoolantMode', '水冷模式')
        : runtimeT('annotations', 'special.reactorDirectHeatMode', '直接热量模式'),
      section: 'setting',
      order: 10,
    }),
    ...(normalized.mode === 'coolant' ? [statusAnnotation({
      id: 'research-reactor.coolant-temperature',
      label: runtimeT('annotations', 'special.inletWaterTemperature', '入口水温：{{temperature}}°C', { temperature: rounded(normalized.coolantInputTempC) }),
      section: 'setting',
      order: 11,
    })] : []),
  ];
}

export function duplicantFacilityAnnotations(
  processId: string,
  config: DuplicantFacilityRuntimeConfig = {},
): GraphAnnotation[] {
  const definition = duplicantFacilityByProcessId.get(processId);
  if (!definition) return [];
  const stats = duplicantFacilityUseStats(processId, config);
  const items: GraphAnnotation[] = [];
  if (config.lit === true) items.push(gameStatusAnnotation({
    id: 'duplicant-facility.lit',
    gameTag: 'DUPLICANTS.STATUSITEMS.LIGHTWORKEFFICIENCYBONUS',
    label: runtimeT('annotations', 'common.lightedWorkspace', '明亮的工作区'),
    title: runtimeT('annotations', 'special.facilityLitTitle', '设施工作格有光，使用速度 +15%。'),
    order: 10,
  }));
  if (definition.kind === 'hotTub' && (stats?.occupancy ?? 1) > 1) items.push(statusAnnotation({
    id: 'duplicant-facility.occupancy',
    label: runtimeT('annotations', 'special.sharedByDuplicants', '{{count}}人共用', { count: stats?.occupancy ?? 1 }),
    section: 'setting',
    order: 11,
  }));
  if (stats?.useMode === 'manual') items.push(statusAnnotation({
    id: 'duplicant-facility.manual-uses',
    label: runtimeT('annotations', 'special.manualUses', '手动：{{uses}}次/周期·人', { uses: rounded(stats.usesPerCycle, 3) }),
    section: 'setting',
    order: 12,
  }));
  return items;
}

export function temperatureChangeAnnotations(config: TemperatureChangeNodeConfig = {}): GraphAnnotation[] {
  const normalized = normalizeTemperatureChangeNodeConfig(config);
  if (config.heatMode === 'ignore' || normalized.heatMode === 'ignore') {
    return [statusAnnotation({
      id: 'temperature-change.ignore-heat',
      label: runtimeT('annotations', 'common.ignoreHeat', '忽略热量'),
      section: 'setting',
      order: 10,
    })];
  }
  return [
    statusAnnotation({
      id: 'temperature-change.input',
      label: normalized.fromCMode === 'fromHeat'
        ? runtimeT('annotations', 'special.inputTemperaturePending', '输入温度：待求')
        : runtimeT('annotations', 'special.inputTemperature', '输入温度：{{temperature}}°C', { temperature: rounded(normalized.fromC) }),
      section: 'setting',
      order: 10,
    }),
    statusAnnotation({
      id: 'temperature-change.output',
      label: normalized.toCMode === 'fromHeat'
        ? runtimeT('annotations', 'special.outputTemperaturePending', '输出温度：待求')
        : runtimeT('annotations', 'special.outputTemperature', '输出温度：{{temperature}}°C', { temperature: rounded(normalized.toC) }),
      section: 'setting',
      order: 11,
    }),
  ];
}

export function transitionAnnotations(
  processId: string,
  config: TransitionNodeConfig = {},
): GraphAnnotation[] {
  const normalized = normalizeTransitionNodeConfig(processId, config);
  const transition = transitionForProcessId(processId);
  const type = processId.startsWith('tf:')
    ? runtimeT('annotations', 'special.forcedPhaseChange', '强制相变')
    : transition?.kind === 'sublimate'
      ? runtimeT('annotations', 'special.sublimation', '升华')
      : runtimeT('annotations', 'special.naturalPhaseChange', '自然相变');
  if (normalized.heatMode === 'ignore') {
    return [statusAnnotation({
      id: 'transition.ignore-heat',
      label: runtimeT('annotations', 'common.ignoreHeat', '忽略热量'),
      section: 'setting',
      order: 9,
    })];
  }
  return [
    statusAnnotation({
      id: 'transition.type',
      label: type,
      section: 'setting',
      order: 9,
    }),
    statusAnnotation({
      id: 'transition.input-temperature',
      label: normalized.fromCMode === 'fromHeat'
        ? runtimeT('annotations', 'special.inputTemperaturePending', '输入温度：待求')
        : runtimeT('annotations', 'special.inputTemperature', '输入温度：{{temperature}}°C', { temperature: rounded(normalized.fromC) }),
      section: 'setting',
      order: 10,
    }),
    statusAnnotation({
      id: 'transition.phase-temperature',
      label: normalized.phaseCMode === 'fromHeat'
        ? runtimeT('annotations', 'special.phaseTemperaturePending', '相变温度：待求')
        : runtimeT('annotations', 'special.phaseTemperature', '相变温度：{{temperature}}°C', { temperature: rounded(normalized.phaseC) }),
      section: 'setting',
      order: 11,
    }),
  ];
}

export function genericHeatModeAnnotations(data: ProcessNodeData, proc: Process): GraphAnnotation[] {
  if (data.heatMode !== 'ignore' || proc.kind === 'plant') return [];
  return [statusAnnotation({
    id: 'process.ignore-heat',
    label: runtimeT('annotations', 'common.ignoreHeat', '忽略热量'),
    section: 'setting',
    order: 95,
  })];
}
