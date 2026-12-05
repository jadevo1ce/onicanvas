import { normalizeRocketConfig, rocketStats, type RocketConfig } from '../data/rocketModel';
import { nameOf } from '../data/database';
import { activeLocale } from '../i18n';
import { runtimeT } from '../i18n/runtime';
import { assetIcon, iconAnnotation, statusAnnotation } from './helpers';
import type { AnnotationContext, GraphAnnotation } from './types';

export function rocketAnnotations(ctx: AnnotationContext<RocketConfig | undefined>): GraphAnnotation[] {
  const stats = rocketStats(normalizeRocketConfig(ctx.config, ctx.entityId));
  const compact = (value: number) => String(Math.round(value * 100) / 100);
  const items: GraphAnnotation[] = [];
  const issue = stats.diagnostics.find((diagnostic) => diagnostic.severity === 'error')
    ?? stats.diagnostics.find((diagnostic) => diagnostic.severity === 'warning');
  if (issue) items.push(statusAnnotation({
    id: `rocket.issue.${issue.code}`, label: runtimeT('rocket', `diagnostics.${issue.code}`, '当前火箭构型需要检查', issue.params),
    tone: issue.severity === 'error' ? 'negative' : 'warning', blocking: issue.severity === 'error', order: 1,
  }));
  items.push(statusAnnotation({
    id: 'rocket.height',
    label: `${runtimeT('rocket', 'summary.height', '高度 / 上限')} ${runtimeT('rocket', 'units.heightValue', '{{value}} / {{max}} 格', { value: stats.height, max: stats.maxHeight })}`,
    title: runtimeT('rocket', 'notes.launch', '构型检查不保证实机可发射；平台、乘员与路径等条件仍需在游戏中满足。'),
    tone: stats.height > stats.maxHeight ? 'negative' : 'neutral', section: 'setting', order: 10,
  }));
  items.push(statusAnnotation({
    id: 'rocket.range',
    label: `${runtimeT('rocket', stats.config.loadMode === 'full' ? 'summary.fullRange' : 'summary.loadedRange', '装载最远')} ${runtimeT('rocket', 'units.hexValue', '{{value}} 星图格', { value: stats.rangeHex })}`,
    title: runtimeT('rocket', 'notes.inventory', '装载量决定单次航程；额定巡航工况不等于含地面停留的平均补给率。'),
    tone: 'neutral', section: 'setting', order: 11,
  }));
  items.push(statusAnnotation({
    id: 'rocket.endurance',
    label: `${runtimeT('rocket', 'summary.endurance', '等效续航')} ${stats.enduranceCycles === null
      ? runtimeT('rocket', 'summary.unavailable', '待计算')
      : runtimeT('rocket', 'units.cycleValue', '{{value}} 周期', { value: compact(stats.enduranceCycles) })}`,
    title: runtimeT('rocket', 'notes.enduranceFormula', '等效续航为推进距离除以无临时加成的基准巡航速度，不是精确任务时长。'),
    tone: 'neutral', section: 'setting', order: 12,
  }));
  const fuelUnit = stats.engine?.fuelUnit === 'radbolt'
    ? runtimeT('rocket', 'units.radbolt', '粒子') : runtimeT('rocket', 'units.kg', 'kg');
  const inventory = [runtimeT('rocket', 'summary.fuelAmount', '燃料 {{value}} {{unit}}', {
    value: compact(stats.fuelLoaded), unit: fuelUnit,
  })];
  if (stats.engine?.requiresOxidizer) inventory.push(runtimeT('rocket', 'summary.oxidizerAmount', '氧化剂 {{value}} kg', {
    value: compact(stats.oxidizerLoaded),
  }));
  items.push(statusAnnotation({
    id: 'rocket.inventory', label: runtimeT('rocket', 'summary.inventory', '装载：{{items}}', { items: inventory.join(' · ') }),
    title: runtimeT('rocket', 'notes.inventory', '装载量决定单次航程；额定巡航工况不等于含地面停留的平均补给率。'),
    tone: 'neutral', section: 'setting', order: 13,
  }));
  const cargoLabels = (['solid', 'liquid', 'gas', 'artifact', 'critter'] as const)
    .filter((kind) => stats.cargoCapacities[kind] > 0)
    .map((kind) => runtimeT('rocket', `summary.cargo.${kind}`, '{{value}}', { value: compact(stats.cargoCapacities[kind]) }));
  if (cargoLabels.length > 0) items.push(statusAnnotation({
    id: 'rocket.cargo-capacity', label: runtimeT('rocket', 'summary.cargoCapacity', '货舱：{{items}}', { items: cargoLabels.join(' · ') }),
    title: runtimeT('rocket', 'notes.cargoCapacity', '只汇总已安装货舱的额定容量；实际货物不会改变火箭模块的固定负担。'),
    tone: 'neutral', section: 'setting', order: 14,
  }));
  const remaining = [];
  if (stats.fuelRemainingAfterRange > 0) remaining.push(runtimeT('rocket', 'summary.fuelAmount', '燃料 {{value}} {{unit}}', {
    value: compact(stats.fuelRemainingAfterRange), unit: fuelUnit,
  }));
  if (stats.oxidizerRemainingAfterRange > 0) remaining.push(runtimeT('rocket', 'summary.oxidizerAmount', '氧化剂 {{value}} kg', {
    value: compact(stats.oxidizerRemainingAfterRange),
  }));
  items.push(statusAnnotation({
    id: 'rocket.remaining-propellant',
    label: remaining.length > 0
      ? runtimeT('rocket', 'summary.remaining', '最远航程后：{{items}}', { items: remaining.join(' · ') })
      : runtimeT('rocket', 'summary.remainingNone', '最远航程后：无剩余推进剂'),
    title: runtimeT('rocket', 'notes.remaining', '按当前完整星图格航程和每格名义消耗估算；不足一格的库存取整边界按耗尽显示。'),
    tone: remaining.length > 0 ? 'positive' : 'neutral', section: 'setting', order: 15,
  }));
  const generation = [];
  if (stats.engineGenerationW > 0) generation.push(runtimeT('rocket', 'summary.generationEngine', '引擎 {{value}} W', {
    value: compact(stats.engineGenerationW),
  }));
  if (stats.solarGenerationW > 0) generation.push(runtimeT('rocket', 'summary.generationSolar', '太阳能 {{value}} W', {
    value: compact(stats.solarGenerationW),
  }));
  if (generation.length > 1) generation.push(runtimeT('rocket', 'summary.generationTotal', '合计 {{value}} W', {
    value: compact(stats.inFlightGenerationW),
  }));
  items.push(statusAnnotation({
    id: 'rocket.in-flight-generation',
    label: generation.length > 0
      ? runtimeT('rocket', 'summary.flightGeneration', '航行发电：{{items}}', { items: generation.join(' · ') })
      : runtimeT('rocket', 'summary.flightGenerationNone', '航行发电：无'),
    title: runtimeT('rocket', 'notes.flightGeneration', '引擎只在火箭实际航行且尚未到达时发电；太阳能舱航行时每舱按 60 W，着陆后取决于光照与遮挡。'),
    tone: generation.length > 0 ? 'positive' : 'neutral', section: 'setting', order: 16,
  }));
  if (stats.exhaust.enabled) {
    items.push(statusAnnotation({
      id: 'rocket.exhaust-product',
      label: runtimeT('rocket', 'exhaust.tagProduct', '尾气回收：{{name}} {{mass}} kg/周期 · {{temperature}}°C', {
        name: nameOf(stats.exhaust.materialId), mass: compact(stats.exhaust.recoveredKgPerCycle),
        temperature: compact(stats.exhaust.temperatureC),
      }),
      title: runtimeT('rocket', 'exhaust.modelHint', '尾气按固定起降工况折算。'),
      tone: stats.exhaust.recoveredKgPerCycle > 0 ? 'positive' : 'neutral', section: 'setting', order: 17,
    }));
    items.push(statusAnnotation({
      id: 'rocket.exhaust-heat',
      label: runtimeT('rocket', 'exhaust.tagHeat', '尾焰热量：平均 {{average}} kDTU/s · 脉冲 {{pulse}} kDTU/s', {
        average: compact(stats.exhaust.recoveredHeatKDTUPerSecond), pulse: compact(stats.exhaust.dryHeatKDTUPerSecond),
      }),
      title: runtimeT('rocket', 'exhaust.modelHint', '尾气按固定起降工况折算。'),
      tone: stats.exhaust.recoveredHeatKDTUPerSecond > 0 ? 'positive' : 'neutral', section: 'setting', order: 18,
    }));
    items.push(statusAnnotation({
      id: 'rocket.exhaust-condition',
      label: runtimeT('rocket', 'exhaust.tagMission', '回收工况：每 {{interval}} 周期一次 · 尾焰 {{seconds}} 秒 · {{rate}}%', {
        interval: compact(stats.exhaust.missionIntervalCycles), seconds: compact(stats.exhaust.selectedBurnSeconds),
        rate: compact(stats.exhaust.recoveryRate * 100),
      }),
      title: runtimeT('rocket', 'exhaust.modelHint', '尾气按固定起降工况折算。'),
      tone: 'neutral', section: 'setting', order: 19,
    }));
  }
  items.push(iconAnnotation({
    id: 'rocket.dlc.spaced-out',
    icon: assetIcon(`/oni-icons/ui/dlc/spaced-out-${activeLocale() === 'en' ? 'en' : 'zh'}.png`),
    label: runtimeT('rocket', 'dlc.spacedOutContent', '《眼冒金星！》内容'),
    group: 'equipment',
    order: 20,
  }));
  return items;
}
