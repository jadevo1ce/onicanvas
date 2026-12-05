import {
  cycleAveragePowerProfile,
  powerContributionForProcessNode,
  processPowerProfile,
  type PowerScaleState,
} from '../data/powerModel';
import { isServiceVisitProcess, type Process } from '../data/processes';
import { critterShearSpec } from '../data/critterModel';
import type { ProcessNodeData } from '../types';
import { runtimeT } from '../i18n/runtime';
import { statusAnnotation } from './helpers';
import type { GraphAnnotation } from './types';

export const POWER_NAMEPLATE_ANNOTATION_ID = 'power.nameplate';
export const POWER_AVERAGE_ANNOTATION_ID = 'power.average';

const watts = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  return `${Object.is(rounded, -0) ? 0 : rounded} W`;
};

/**
 * 铭牌标签只描述单个设备实例的额定功率。它不乘节点数量、实际运行规模或占空比，
 * 因而不会和节点下方的周期电量徽标重复或互相冒充。
 */
export function powerNameplateAnnotations(data: ProcessNodeData, proc: Process): GraphAnnotation[] {
  const profile = processPowerProfile(proc, data);
  const consumedW = profile.nameplateConsumedW ?? 0;
  const generatedW = profile.nameplateGeneratedW ?? 0;
  if (consumedW <= 0 && generatedW <= 0) return [];

  const parts = [
    consumedW > 0 ? runtimeT('annotations', 'power.consumed', '耗电 {{power}}', { power: watts(consumedW) }) : '',
    generatedW > 0 ? runtimeT('annotations', 'power.generated', '发电 {{power}}', { power: watts(generatedW) }) : '',
  ].filter(Boolean);
  const unit = runtimeT('annotations', `units.${proc.unitLabel || '台'}`, proc.unitLabel || '台');
  const nameplateSubject = isServiceVisitProcess(proc)
    ? runtimeT('annotations', 'power.singleDevice', '单台设备')
    : proc.kind === 'critter' && critterShearSpec(proc.entityId)
    ? runtimeT('annotations', 'power.perShearingStation', '每座修剪站')
    : runtimeT('annotations', 'power.perDevice', '每{{unit}}设备', { unit });
  const direction = consumedW > 0 && generatedW <= 0
    ? runtimeT('annotations', 'power.consumption', '耗电')
    : generatedW > 0 && consumedW <= 0
      ? runtimeT('annotations', 'power.generation', '发电')
      : runtimeT('annotations', 'power.consumptionAndGeneration', '用电与发电');

  return [statusAnnotation({
    id: POWER_NAMEPLATE_ANNOTATION_ID,
    label: runtimeT('annotations', 'power.nameplate', '铭牌功率：{{parts}}', { parts: parts.join(' · ') }),
    title: [
      runtimeT('annotations', 'power.nameplateTitle', '{{subject}}的额定{{direction}}功率；不乘节点数量，也不按占空比折算。', { subject: nameplateSubject, direction }),
      runtimeT('annotations', 'power.cycleEnergyTitle', '节点下方的 kJ/周期徽标会另按实际等效运行规模计算最终周期电量。'),
      profile.detail ?? '',
    ].filter(Boolean).join(' '),
    tone: generatedW > 0 && consumedW <= 0 ? 'positive' : 'neutral',
    section: 'setting',
    order: 1,
  })];
}

/**
 * 平均功率描述整个节点真正进入周期账本的等效功率：会乘当前实际规模，
 * 并包含设备自身的固定占空比。它与单台铭牌功率、底部 kJ/周期是三个不同口径。
 */
export function powerAverageAnnotations(
  data: ProcessNodeData,
  proc: Process,
  solved?: PowerScaleState,
): GraphAnnotation[] {
  const profile = processPowerProfile(proc, data);
  const averagePerUnit = cycleAveragePowerProfile(profile);
  const hasConsumedPower = (profile.nameplateConsumedW ?? 0) > 0 || averagePerUnit.consumedW > 0;
  const hasGeneratedPower = (profile.nameplateGeneratedW ?? 0) > 0 || averagePerUnit.generatedW > 0;
  if (!hasConsumedPower && !hasGeneratedPower) return [];

  const contribution = powerContributionForProcessNode(proc, data, solved);
  const exact = contribution?.status === 'exact';
  const consumedW = exact ? contribution.averageConsumedW ?? 0 : undefined;
  const generatedW = exact ? contribution.averageGeneratedW ?? 0 : undefined;
  const parts = [
    hasConsumedPower ? runtimeT('annotations', 'power.consumed', '耗电 {{power}}', { power: consumedW == null ? runtimeT('annotations', 'common.pending', '待求') : watts(consumedW) }) : '',
    hasGeneratedPower ? runtimeT('annotations', 'power.generated', '发电 {{power}}', { power: generatedW == null ? runtimeT('annotations', 'common.pending', '待求') : watts(generatedW) }) : '',
  ].filter(Boolean);

  return [statusAnnotation({
    id: POWER_AVERAGE_ANNOTATION_ID,
    label: runtimeT('annotations', 'power.average', '平均功率：{{parts}}', { parts: parts.join(' · ') }),
    title: exact
      ? runtimeT('annotations', 'power.averageExactTitle', '按当前节点的实际运行规模与设备固有占空比折算；底部 kJ/周期是同一功率在 600 秒周期内的电量。')
      : runtimeT('annotations', 'power.averagePendingTitle', '尚无可发布的实际运行规模；完成求解后会显示整个节点的等效平均功率。'),
    tone: hasGeneratedPower && !hasConsumedPower ? 'positive' : 'neutral',
    section: 'setting',
    order: 2,
  })];
}
