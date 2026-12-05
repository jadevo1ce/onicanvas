import { automaticBatchDurationFactor, automaticBatchSupportOf } from '../data/automaticBatchSupport';
import { OXYLITE_REFINERY_RECIPE_ID, oxyliteRefineryPortFactor } from '../data/oxyliteRefineryModel';
import {
  manualWorkProfileOf,
  fabricatorSupportOf,
  manualWorkStats,
} from '../data/manualFabricatorModel';
import { processById, recipeOptionsForProcess, recipeIdsOf, type Process } from '../data/processes';
import { runtimeT } from '../i18n/runtime';
import type { ManualWorkConfig, ProcessNodeData } from '../types';
import { entityIcon, iconAnnotation, statusAnnotation } from './helpers';
import type { GraphAnnotation, GraphFieldBinding } from './types';

export const MANUAL_WORK_ANNOTATION_IDS = {
  speed: 'manual-work.speed',
  lit: 'manual-work.lit',
  laboratory: 'manual-work.laboratory',
  support: 'manual-work.fabricator-support',
  studyTools: 'manual-work.study-tools',
} as const;

const compactNumber = (value: number, digits = 3): string => {
  const rounded = Math.round(value * (10 ** digits)) / (10 ** digits);
  return String(Object.is(rounded, -0) ? 0 : rounded);
};

/**
 * processId 只保存建筑身份，燃气灶等实体的代表过程可能并不是人工配方。
 * 优先取已启用的人工配方；裸节点则回退到同实体任一人工配方来说明公共工作条件。
 */
export function representativeManualRecipe(data: ProcessNodeData, proc: Process): Process | undefined {
  const candidates = [
    ...recipeIdsOf(data).map((id) => processById.get(id)),
    proc,
    ...recipeOptionsForProcess(proc),
  ];
  return candidates.find((entry): entry is Process => (
    !!entry
    && entry.entityId === proc.entityId
    && manualWorkStats(entry, data.manualWork).applicable
  ));
}

/** 画布只显示紧凑结论；逐项公式、批次时间和精炼器管道瓶颈留在详情面板。 */
export function manualRecipeWorkAnnotations(data: ProcessNodeData, proc: Process): GraphAnnotation[] {
  if (proc.id === OXYLITE_REFINERY_RECIPE_ID) {
    const factor = oxyliteRefineryPortFactor(proc.id, 'output', 'OxyRock', data.manualWork);
    if (factor === 1) return [];
    return [iconAnnotation({
      id: MANUAL_WORK_ANNOTATION_IDS.support,
      icon: entityIcon('ForgeTools'),
      label: [
        runtimeT('detail', 'driver.forgeTools', '锻造工具'),
        runtimeT('detail', 'driver.oxyliteForgeEffect', '转换速率 ×{{factor}}', { factor }),
      ].join(' · '),
      group: 'facility',
      order: 23,
    })];
  }
  const automatic = automaticBatchSupportOf(proc);
  if (automatic && proc.batchSeconds != null) {
    const factor = automaticBatchDurationFactor(proc, data.manualWork);
    if (factor === 1) return [];
    return [iconAnnotation({
      id: MANUAL_WORK_ANNOTATION_IDS.support,
      icon: entityIcon(automatic === 'forge' ? 'ForgeTools' : 'WorkshopTools'),
      label: [
        automatic === 'forge'
          ? runtimeT('detail', 'driver.forgeTools', '锻造工具')
          : runtimeT('detail', 'driver.workshopTools', '工坊工具'),
        runtimeT('detail', 'driver.automaticBatchSupportEffect', '每批 {{base}} → {{duration}} 秒', {
          base: proc.batchSeconds, duration: proc.batchSeconds * factor,
        }),
      ].join(' · '),
      group: 'facility',
      order: 23,
    })];
  }
  const profile = manualWorkProfileOf(proc.entityId);
  const recipe = profile ? representativeManualRecipe(data, proc) : undefined;
  if (!profile || !recipe) return [];

  const stats = manualWorkStats(recipe, data.manualWork);
  const support = fabricatorSupportOf(proc.entityId);
  const supportName = support === 'workshop'
    ? runtimeT('detail', 'driver.workshopTools', '工坊工具')
    : support === 'forge' ? runtimeT('detail', 'driver.forgeTools', '锻造工具')
      : support === 'cooking' ? runtimeT('detail', 'driver.cookingTools', '烹饪工具') : undefined;
  const lightLabel = stats.lightBonus > 0
    ? runtimeT('annotations', 'manualWork.lightBonus', '明亮工作区 +{{bonus}}%', { bonus: compactNumber(stats.lightBonus * 100) })
    : undefined;
  const laboratoryLabel = stats.laboratoryBonus > 0
    ? runtimeT('annotations', 'manualWork.laboratoryBonus', '实验室工作区 +{{bonus}}%', { bonus: compactNumber(stats.laboratoryBonus * 100) })
    : undefined;
  const supportLabel = supportName != null && stats.fabricatorDurationFactor != null
    ? runtimeT('annotations', 'manualWork.fabricatorSupport', '{{tool}}：基础工时 ×{{factor}}', {
      tool: supportName, factor: stats.fabricatorDurationFactor,
    }) : undefined;
  const studyLabel = stats.studyToolsBonus > 0
    ? runtimeT('annotations', 'manualWork.studyToolsBonus', '研究工具 ×{{count}}：+{{bonus}}%', {
      count: stats.normalized.studyToolsCount ?? 0, bonus: compactNumber(stats.studyToolsBonus * 100),
    }) : undefined;
  const attributeLevel = compactNumber(stats.normalized.attributeLevel);
  const attribute = runtimeT('annotations', `attributes.${profile.attributeLabel}`, profile.attributeLabel);
  const result: GraphAnnotation[] = profile.noAttribute ? [] : [statusAnnotation({
    id: MANUAL_WORK_ANNOTATION_IDS.speed,
    label: runtimeT('annotations', 'manualWork.attribute', '{{attribute}}属性：{{level}}', { attribute, level: attributeLevel }),
    title: [
      runtimeT('annotations', 'manualWork.base', '基础 1 + {{attribute}} {{level}} × {{bonus}}%', { attribute, level: attributeLevel, bonus: compactNumber(profile.bonusPerPoint * 100) }),
      lightLabel, laboratoryLabel, supportLabel, studyLabel,
      stats.flatEfficiencyBonus > 0 ? runtimeT('annotations', 'manualWork.inherentBonus', '设施固有研究速度 +{{bonus}}%', { bonus: compactNumber(stats.flatEfficiencyBonus * 100) }) : '',
      runtimeT('annotations', 'manualWork.finalMultiplier', '最终为 ×{{multiplier}}（属性/工作区部分最低封底 ×0.5）。', { multiplier: compactNumber(stats.efficiencyMultiplier) }),
    ].filter(Boolean).join('；'),
    section: 'setting',
    order: 2,
  })];

  if (lightLabel) {
    result.push(iconAnnotation({
      id: MANUAL_WORK_ANNOTATION_IDS.lit,
      icon: entityIcon('FloorLamp'),
      label: profile.forcedLit
        ? runtimeT('annotations', 'manualWork.forcedLitTitle', '该遗迹工作站自带 1000 lux 灯，工作速度固定获得 +15%。')
        : lightLabel,
      group: 'facility',
      order: 20,
    }));
  }
  if (laboratoryLabel) {
    result.push(iconAnnotation({
      id: MANUAL_WORK_ANNOTATION_IDS.laboratory,
      icon: entityIcon('AdvancedResearchCenter'),
      label: laboratoryLabel,
      group: 'facility',
      order: 21,
    }));
  }
  if (studyLabel) {
    result.push(iconAnnotation({
      id: MANUAL_WORK_ANNOTATION_IDS.studyTools,
      icon: entityIcon('ResearchArchives'),
      label: studyLabel,
      group: 'facility',
      order: 22,
    }));
  }
  if (supportLabel) {
    result.push(iconAnnotation({
      id: MANUAL_WORK_ANNOTATION_IDS.support,
      icon: entityIcon(support === 'workshop' ? 'WorkshopTools' : support === 'forge' ? 'ForgeTools' : 'KitchenTools'),
      label: supportLabel,
      group: 'facility',
      order: 23,
    }));
  }
  return result;
}

const bindings = (...ids: string[]): GraphFieldBinding => ({ kind: 'bindings', ids });

export const MANUAL_WORK_GRAPH_COVERAGE = {
  attributeLevel: bindings(MANUAL_WORK_ANNOTATION_IDS.speed),
  lit: bindings(MANUAL_WORK_ANNOTATION_IDS.speed, MANUAL_WORK_ANNOTATION_IDS.lit),
  inLaboratory: bindings(MANUAL_WORK_ANNOTATION_IDS.speed, MANUAL_WORK_ANNOTATION_IDS.laboratory),
  studyToolsCount: bindings(MANUAL_WORK_ANNOTATION_IDS.speed, MANUAL_WORK_ANNOTATION_IDS.studyTools),
  fabricatorSupport: bindings(MANUAL_WORK_ANNOTATION_IDS.speed, MANUAL_WORK_ANNOTATION_IDS.support),
} satisfies Record<keyof ManualWorkConfig, GraphFieldBinding>;
