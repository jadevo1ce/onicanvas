import type { SupportedLocale } from '../i18n/locale';
import { officialGameName } from '../i18n/game';
import { flowUnitWordForLocale } from '../data/database';
import { PLANNING_PRECISION_LABEL, PLANNING_SIGNIFICANT_DIGITS } from '../data/planningPrecision';
import type {
  CalculationDocument,
  CalculationValue,
  Quantity,
  RoundingRule,
  VisualExpression,
} from './core/model';
import type {
  PlayerCalculationDocument,
  PlayerCalculationEquation,
  PlayerCalculationFact,
  PlayerDerivationStep,
} from './playerCalculationDocument';

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;

export function containsHan(value: string): boolean {
  return HAN.test(value);
}

const METRIC_LABELS: Readonly<Record<string, string>> = Object.freeze({
  'manual-work.auto-batch-base-seconds': 'Base Automatic Batch Duration',
  'manual-work.auto-batch-duration-factor': 'Support Tool Automatic Batch Duration Multiplier',
  'manual-work.auto-batch-effective-seconds': 'Adjusted Automatic Batch Duration',
  'manual-work.auto-batch-throughput': 'Automatic Batch Throughput Multiplier',
  'static-recipe.oxylite-forge-rate-factor': 'Forge Tools Conversion Rate Multiplier',
  'duplicant.breathing.base-air': 'Base Air Consumption per Duplicant',
  'duplicant.breathing.trait-air': 'Average Air Consumption Change from Trait Counts',
  'duplicant.flatulence.mean-rate': 'Mean Natural Gas Production per Flatulent Duplicant',
  'duplicant.flatulence.count': 'Active Flatulent Duplicant Count',
  'duplicant.flatulence.population': 'Fixed Total Duplicant Count',
  'duplicant.flatulence.solver-rate': 'Mean Natural Gas Production per Duplicant in the Population',
  'duplicant.waste.output.DirtyWater.vomit-per-visit': 'Polluted Water per Completed Turbo Ride',
  'duplicant.waste.output.DirtyWater.turbo-visits': 'Completed Turbo Rides per Duplicant per Cycle',
  'bionic.turbo.vomit-rate': 'Gunk from One Completed Turbo Ride per Cycle',
  'bionic.turbo.visits': 'Completed Turbo Rides per Bionic Duplicant per Cycle',
  'duplicant.breathing.extra-air': 'Additional Air Consumption from Yucky Lungs',
  'duplicant.breathing.polluted-oxygen': 'Sustained Direct Polluted Oxygen Breathing Enabled',
  'duplicant.breathing.co2-ratio': 'Carbon Dioxide Conversion Ratio',
  'duplicant.breathing.air-rate': 'Air Consumption Including Traits and Yucky Lungs',
  'duplicant.breathing.population': 'Fixed Total Duplicant Count',
  'duplicant.breathing.DiversLung-count': 'Active Diver’s Lungs Count',
  'duplicant.breathing.DiversLung-delta': 'Air Change per Diver’s Lungs Holder',
  'duplicant.breathing.MouthBreather-count': 'Active Mouth Breather Count',
  'duplicant.breathing.MouthBreather-delta': 'Air Change per Mouth Breather Holder',
  'duplicant.breathing.DeeperDiversLungs-count': 'Active Deeper Diver’s Lungs Count',
  'duplicant.breathing.DeeperDiversLungs-delta': 'Air Change per Deeper Diver’s Lungs Holder',
  'duplicant.breathing.co2-rate': 'Carbon Dioxide Output from Actual Air Consumption',
  'robot-energy.utilization': 'Powered Time Fraction',
  'robot-energy.night-fraction': 'Nighttime Fraction of a Cycle',
  'robot-energy.cycle-seconds': 'Cycle Duration',
  'robot-energy.night-seconds': 'Estimated Standard Night Charging Time',
  'robot-energy.active-power': 'Power While Powered or Charging',
  'robot-energy.average-power': 'Cycle Average Energy Draw',
  'robot-energy.cycle-energy-factor': 'Energy per Watt per Cycle',
  'robot-energy.energy-per-cycle': 'Energy per Device per Cycle',
  'robot-energy.bank-capacity': 'Energy per Full Power Bank',
  'robot-energy.banks-per-cycle': 'Full Power Banks per Flydo per Cycle',
  'data-miner.temperature': 'Machine Temperature',
  'data-miner.fast-temperature': 'Maximum-Speed Temperature',
  'data-miner.temperature-span': 'Temperature Interpolation Range',
  'data-miner.zero': 'Interpolation Lower Bound',
  'data-miner.one': 'Interpolation Upper Bound',
  'data-miner.minimum-efficiency': 'Minimum Speed Multiplier',
  'data-miner.maximum-efficiency': 'Maximum Speed Multiplier',
  'data-miner.efficiency': 'Temperature-Based Speed Multiplier',
  'data-miner.base-seconds': 'Base Batch Duration',
  'data-miner.seconds-per-bank': 'Production Time per Data Bank',
  'data-miner.power': 'Power While Running',
  'data-miner.port.input.Polypropylene.base': 'Base Plastic Consumption Rate',
  'data-miner.port.input.Polypropylene.solver': 'Temperature-Adjusted Plastic Consumption Rate',
  'data-miner.port.input.Polypropylene.player': 'Plastic Consumption per Machine per Cycle',
  'data-miner.port.output.OrbitalResearchDatabank.base': 'Base Data Bank Production Rate',
  'data-miner.port.output.OrbitalResearchDatabank.solver': 'Temperature-Adjusted Data Bank Production Rate',
  'data-miner.port.output.OrbitalResearchDatabank.player': 'Data Bank Production per Machine per Cycle',

  'bionic.port.input.oxygen.player': 'Oxygen Consumption per Bionic Duplicant per Cycle',
  'bionic.port.input.oxygen.solver': 'Bionic Duplicant Base Oxygen Consumption Rate',
});

const SOURCE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  'duplicant.source.breathing-rule': 'Sustained Polluted Oxygen Breathing Assumes Full Yucky Lungs Coverage; Carbon Dioxide Scales with Air Consumption',
  'duplicant.source.trait-rule': 'Trait Counts Are Averaged across the Fixed Population; Flatulence Emits 100 g at a Mean Interval of 33 s',
  'duplicant.source.space-racer-turbo': 'A Completed Turbo Ride Triggers Vomiting',
  'bionic.source.space-racer-turbo': 'A Completed Turbo Ride Triggers Vomiting',
  'robot-energy.source.game': 'Robot and Power Bank Game Data',
  'robot-energy.source.setting': 'Current Energy Settings',
  'robot-energy.source.energy-rule': 'Cycle Energy and Full Power Bank Conversion',
  'robot-energy.source.standard-night-rule': 'Standard Day/Night Estimate: Docked throughout the Night; Omits Return Travel and Extra Daytime Charging',
  'data-miner.source.game-data': 'Data Miner Game Data',
  'data-miner.source.current-setting': 'Machine Temperature',
  'data-miner.source.temperature-rule': 'Data Miner Temperature Efficiency Rule',
  'calculation.source.player-flow-unit': 'Canvas Edge Unit Conversion',
  'plant.source.planning-precision': `Planning Precision: ${PLANNING_SIGNIFICANT_DIGITS} Significant Digits per Cycle`,
});

const LEGACY_STEP_LABELS: Readonly<Record<string, string>> = Object.freeze({
  'edge.total-flow': 'Total Connection Flow',
  'process.recipe-ledger': 'Material Balance per Process Unit',
  'critter.turnover.starvation-window': 'Starvation Window',
  'critter.turnover.cull-window': 'Cull Window',
  'critter.turnover.occupancy': 'Effective Population Occupancy',
  'critter.turnover.rate': 'Population Turnover Rate',
  'critter.turnover.live-output': 'Live Critter Output',
  'critter.turnover.drop-mass': 'Death Drop Mass',
  'critter.turnover.food-energy': 'Food Energy from Death Drops',
  'critter.food.base-consumption': 'Base Food Consumption',
  'critter.food.effective-metabolism': 'Effective Metabolism',
  'critter.food.base-output': 'Base Byproduct Output',
  'critter.food.current-unit-result': 'Current Per-Critter Result',
  'steam-turbine.steam-flow': 'Steam Flow',
  'steam-turbine.absorbed-heat': 'Absorbed Heat',
  'steam-turbine.returned-heat': 'Returned Heat',
  'steam-turbine.power': 'Generated Power',
  'steam-turbine.cycle-energy': 'Energy per Cycle',
  'generator-tune.duration': 'Tune-Up Duration',
  'generator-tune.install': 'Microchip Installation Time',
  'generator-tune.chips': 'Microchip Consumption',
  'conversion.total': 'Total Conversion',
});

const UNIT_SYMBOLS: Readonly<Record<string, string>> = Object.freeze({
  scalar: '',
  percent: '%',
  cycle: 'cycle',
  second: 's',
  kg: 'kg',
  g: 'g',
  hex: 'hex',
  'hex/cycle': 'hex/cycle',
  'hex/cycle/process': 'hex/cycle·process',
  'hex/second/process': 'hex/s·process',
  'edge/hex-cycle-building': 'hex/cycle·rocket',
  'rocket-count': 'items',
  'rocket-count/cycle': 'items/cycle',
  'rocket-count/hex': 'items/hex',
  'rocket-kg/hex': 'kg/hex',
  'rocket-height-cell': 'tiles',
  'rocket-internal-distance': 'internal propulsion units',
  'rocket-internal/hex': 'internal propulsion units/hex',
  'rocket-kg/internal-distance': 'kg/internal propulsion unit',
  'rocket-count/internal-distance': 'items/internal propulsion unit',
  'rocket-kg/count': 'kg ledger/item',
  kcal: 'kcal',
  celsius: '°C',
  critter: 'critter',
  building: 'building',
  'process-instance': 'process',
  'per-critter': 'event/critter',
  'kg/critter': 'kg/critter',
  '1/cycle': '1/cycle',
  '1/cycle/critter': 'events/cycle·critter',
  'kg/cycle': 'kg/cycle',
  'kg/cycle/building': 'kg/cycle·building',
  'kg/cycle/critter': 'kg/cycle·critter',
  'kg/cycle/process': 'kg/cycle·process',
  'g/second/process': 'g/s·process',
  'watt/process': 'W/process',
  'kDTU/second/process': 'kDTU/s·process',
  'kcal/kg': 'kcal/kg',
  'kcal/cycle/critter': 'kcal/cycle·critter',
  'kcal/cycle/person': 'kcal/cycle·Duplicant',
  'person/process': 'Duplicant/process',
  'kg/harvest': 'kg/harvest',
  'harvest/cycle/process': 'harvests/cycle·plant',
  'kg/application': 'kg/application',
  'application/cycle/process': 'applications/cycle·plant',
});

function materialDirectionLabel(metricId: string): string | null {
  const match = metricId.match(/(?:^|[./])(input|output)[./]([A-Za-z][A-Za-z0-9_]*)/i);
  if (!match) return null;
  const direction = match[1].toLowerCase();
  const material = officialGameName(match[2], { locale: 'en' });
  if (!material) return direction === 'input' ? 'Input Rate' : 'Output Rate';
  const display = /(?:^|[./])player(?:$|[./])/i.test(metricId);
  if (display) return `${material} ${direction === 'input' ? 'Input' : 'Output'} per Cycle`;
  if (metricId.startsWith('static-recipe.b:OxyliteRefinery#0.') && !metricId.endsWith('.base')) {
    return `${material} ${direction === 'input' ? 'Input' : 'Output'} Rate`;
  }
  return `${material} Base ${direction === 'input' ? 'Input' : 'Output'} Rate`;
}

function translateStructuredMetricLabel(label: string): string | null {
  const patterns: readonly [RegExp, (prefix: string) => string][] = [
    [/^(.+)每人每周期消耗量$/u, (prefix) => `${prefix} Consumption per Duplicant per Cycle`],
    [/^(.+)每人每周期产出量$/u, (prefix) => `${prefix} Output per Duplicant per Cycle`],
    [/^(.+)每周期输入量$/u, (prefix) => `${prefix} Input per Cycle`],
    [/^(.+)每周期输出量$/u, (prefix) => `${prefix} Output per Cycle`],
    [/^(.+)每周期消耗量$/u, (prefix) => `${prefix} Consumption per Duplicant per Cycle`],
    [/^(.+)每周期产出量$/u, (prefix) => `${prefix} Output per Duplicant per Cycle`],
    [/^(.+)基础输入速率$/u, (prefix) => `${prefix} Base Input Rate`],
    [/^(.+)基础输出速率$/u, (prefix) => `${prefix} Base Output Rate`],
    [/^(.+)基础消耗速率$/u, (prefix) => `${prefix} Base Consumption Rate`],
    [/^(.+)基础产出速率$/u, (prefix) => `${prefix} Base Output Rate`],
    [/^(.+)固定产出温度$/u, (prefix) => `${prefix} Fixed Output Temperature`],
  ];
  for (const [pattern, format] of patterns) {
    const match = label.match(pattern);
    if (match && !containsHan(match[1])) return format(match[1].trim());
  }
  return null;
}

export function localizeMetricLabel(metricId: string, label: string, locale: SupportedLocale): string {
  if (locale !== 'en') return label;
  const exact = METRIC_LABELS[metricId];
  if (exact) return exact;
  if (metricId.startsWith('duplicant.food.')) {
    const labels: Record<string, string> = {
      'trait-extra-per-holder': 'Extra Calories per Bottomless Stomach Holder',
      'trait-count': 'Active Bottomless Stomach Count for the Hunger Setting',
      'trait-population': 'Fixed Total Duplicant Count',
      'trait-calories': 'Average Extra Calories from Traits',
    };
    const label = labels[metricId.split('.').at(-1) ?? ''];
    if (label) return label;
  }
  if (metricId.startsWith('robot-energy/')) {
    const labels: Readonly<Record<string, string>> = {
      mass: 'Physical Mass per Power Bank',
      'cycle-mass': 'Power Bank Mass per Cycle',
      coefficient: 'Power Bank Mass Flow',
      player: metricId.includes('/output/') ? 'Empty Reusable Power Banks per Cycle' : 'Full Power Banks per Cycle',
    };
    const translated = labels[metricId.split('/').at(-1) ?? ''];
    if (translated) return translated;
  }
  if (!containsHan(label)) return label;
  const structured = translateStructuredMetricLabel(label);
  if (structured) return structured;
  return materialDirectionLabel(metricId) ?? 'Calculated Value';
}

export function localizeSourceLabel(sourceId: string, label: string, locale: SupportedLocale): string {
  if (locale !== 'en') return label;
  const exact = SOURCE_LABELS[sourceId];
  if (exact) return exact;
  if (!containsHan(label)) return label;
  if (/(?:^|[.-])game-data(?:$|[.-])/i.test(sourceId)) return 'Game Data';
  if (/(?:^|[.-])current-setting(?:$|[.-])/i.test(sourceId)) return 'Current Settings';
  if (/(?:^|[.-])solver(?:$|[.-])/i.test(sourceId)) return 'Calculation Solver';
  if (/model-processing/i.test(sourceId)) return 'Model Processing';
  if (/(?:^|[.-])rule(?:$|[.-])/i.test(sourceId)) return 'Calculation Rule';
  return 'Calculation Model';
}

export function localizeSourceKind(kind: string, locale: SupportedLocale): string {
  if (locale !== 'en') {
    const labels: Record<string, string> = {
      'game-data': '游戏数据',
      'player-setting': '当前设置',
      'model-rule': '机制说明',
      solver: '计算图求解',
      'model-processing': '模型处理',
    };
    return labels[kind] ?? kind;
  }
  const labels: Record<string, string> = {
    'game-data': 'Game Data',
    'player-setting': 'Current Settings',
    'model-rule': 'Model Rule',
    solver: 'Calculation Solver',
    'model-processing': 'Model Processing',
  };
  return labels[kind] ?? 'Calculation Model';
}

export function localizeConditionLabel(conditionId: string, label: string, locale: SupportedLocale): string {
  if (locale !== 'en' || !containsHan(label)) return label;
  return 'Condition';
}

export function localizeRoundingLabel(rule: RoundingRule, locale: SupportedLocale): string {
  if (locale !== 'en') return rule.label;
  if (rule.label === PLANNING_PRECISION_LABEL) return `Planning precision: ${PLANNING_SIGNIFICANT_DIGITS} significant digits per cycle`;
  const digits = Math.max(0, rule.digits);
  if (rule.mode === 'nearest') {
    return digits === 0 ? 'Round to the nearest whole number' : `Round to ${digits} decimal ${digits === 1 ? 'place' : 'places'}`;
  }
  const direction = rule.mode === 'floor' ? 'down' : 'up';
  return digits === 0 ? `Round ${direction} to a whole number` : `Round ${direction} to ${digits} decimal ${digits === 1 ? 'place' : 'places'}`;
}

export function localizeUnknownReason(reason: string, locale: SupportedLocale): string {
  if (locale !== 'en' || !containsHan(reason)) return reason;
  return 'required input unavailable';
}

function replaceUnitWords(symbol: string): string {
  return symbol
    .replace(/内部推进单位/gu, 'internal propulsion units')
    .replace(/建筑格/gu, 'tiles')
    .replace(/星图格/gu, 'hex')
    .replace(/账本量/gu, ' ledger')
    .replace(/单位过程/gu, 'process')
    .replace(/辐射粒子/gu, 'radbolts')
    .replace(/event收获/gu, 'harvest')
    .replace(/生长度/gu, 'growth')
    .replace(/人次/gu, 'visit')
    .replace(/复制人/gu, 'Duplicant')
    .replace(/只活体/gu, 'live critter')
    .replace(/活体/gu, 'live')
    .replace(/周期/gu, 'cycle')
    .replace(/秒/gu, 's')
    .replace(/人/gu, 'Duplicant')
    .replace(/只/gu, 'critter')
    .replace(/艘/gu, 'rocket')
    .replace(/[台座]/gu, 'building')
    .replace(/株/gu, 'plant')
    .replace(/棵/gu, 'tree')
    .replace(/份/gu, 'serving')
    .replace(/枚/gu, 'item')
    .replace(/个/gu, 'item')
    .replace(/点/gu, 'point')
    .replace(/次/gu, 'event');
}

const PLAYER_FLOW_SCALE_UNITS: Readonly<Record<string, string>> = Object.freeze({
  '艘': 'rocket',
  '单位过程': 'process',
  '台': 'building',
  '只': 'critter',
  '株': 'plant',
  '人': 'Duplicant',
  '份': 'serving',
  '棵': 'tree',
  '座': 'building',
  '个': 'item',
  '设备': 'device',
  '人次': 'visit',
  '人次/周期': 'visit/cycle',
});

/**
 * Dynamic player-flow units encode their material and scale basis in a stable
 * ID. Rebuild the English symbol from those semantics instead of translating
 * the Chinese symbol saved when the calculation session was created.
 */
function localizePlayerFlowUnitId(unitId: string): string | null {
  const match = unitId.match(/^player-flow\/([^/]+)\/cycle\/([^/]+)(?:\/(service-visits-per-cycle))?$/u);
  if (!match) return null;
  let materialId: string;
  let rawScaleUnit: string;
  try {
    materialId = decodeURIComponent(match[1]);
    rawScaleUnit = decodeURIComponent(match[2]);
  } catch {
    return null;
  }
  const materialUnit = flowUnitWordForLocale(materialId, 'en');
  if (match[3] === 'service-visits-per-cycle') return `${materialUnit}/visit`;
  const scaleUnit = PLAYER_FLOW_SCALE_UNITS[rawScaleUnit]
    ?? (containsHan(rawScaleUnit) ? 'process' : rawScaleUnit);
  return `${materialUnit}/cycle·${scaleUnit}`;
}

export function localizeUnitSymbol(unitId: string, symbol: string, locale: SupportedLocale): string {
  if (locale !== 'en') return symbol;
  return UNIT_SYMBOLS[unitId] ?? localizePlayerFlowUnitId(unitId) ?? replaceUnitWords(symbol);
}

function localizeQuantity(value: Quantity, locale: SupportedLocale): Quantity {
  if (locale !== 'en') return value;
  return Object.freeze({
    ...value,
    unit: Object.freeze({
      ...value.unit,
      symbol: localizeUnitSymbol(value.unit.id, value.unit.symbol, locale),
    }),
  });
}

function localizeValue(value: CalculationValue, locale: SupportedLocale): CalculationValue {
  if (locale !== 'en') return value;
  return value.kind === 'quantity'
    ? localizeQuantity(value, locale)
    : Object.freeze({ ...value, reason: localizeUnknownReason(value.reason, locale) });
}

function localizeExpression(expression: VisualExpression, locale: SupportedLocale): VisualExpression {
  if (locale !== 'en') return expression;
  if (expression.kind === 'metric') {
    return Object.freeze({ ...expression, label: localizeMetricLabel(expression.metricId, expression.label, locale) });
  }
  if (expression.kind === 'quantity') {
    return Object.freeze({ ...expression, quantity: localizeQuantity(expression.quantity, locale) });
  }
  if (expression.kind === 'unknown') {
    return Object.freeze({ ...expression, reason: localizeUnknownReason(expression.reason, locale) });
  }
  if (expression.kind === 'convert') {
    return Object.freeze({
      ...expression,
      operand: localizeExpression(expression.operand, locale),
      unitSymbol: localizeUnitSymbol(expression.unitId, expression.unitSymbol, locale),
    });
  }
  if (expression.kind === 'round') {
    return Object.freeze({
      ...expression,
      operand: localizeExpression(expression.operand, locale),
      rule: Object.freeze({ ...expression.rule, label: localizeRoundingLabel(expression.rule, locale) }),
    });
  }
  return Object.freeze({
    ...expression,
    operands: Object.freeze(expression.operands.map((operand) => localizeExpression(operand, locale))),
  });
}

/** Localize a replayable calculation document without mutating its evidence model. */
export function localizeCalculationDocument(document: CalculationDocument, locale: SupportedLocale): CalculationDocument {
  if (locale !== 'en') return document;
  return Object.freeze({
    ...document,
    title: localizeMetricLabel(document.metricId, document.title, locale),
    result: localizeValue(document.result, locale),
    displayResult: localizeValue(document.displayResult, locale),
    steps: Object.freeze(document.steps.map((step) => Object.freeze({
      ...step,
      title: localizeMetricLabel(step.metricId, step.title, locale),
      symbolic: localizeExpression(step.symbolic, locale),
      substitution: localizeExpression(step.substitution, locale),
      exactResult: localizeValue(step.exactResult, locale),
      displayResult: localizeValue(step.displayResult, locale),
      conditions: Object.freeze(step.conditions.map((condition) => Object.freeze({
        ...condition,
        label: localizeConditionLabel(condition.id, condition.label, locale),
        sourceLabel: localizeSourceLabel(condition.sourceId, condition.sourceLabel, locale),
      }))),
      ...(step.ruleSourceId && step.ruleSourceLabel ? {
        ruleSourceLabel: localizeSourceLabel(step.ruleSourceId, step.ruleSourceLabel, locale),
      } : {}),
      ...(step.displayRounding ? {
        displayRounding: Object.freeze({
          ...step.displayRounding,
          label: localizeRoundingLabel(step.displayRounding, locale),
        }),
      } : {}),
    }))),
    facts: Object.freeze(document.facts.map((fact) => Object.freeze({
      ...fact,
      label: localizeMetricLabel(fact.metricId, fact.label, locale),
      value: localizeValue(fact.value, locale),
      sourceLabel: localizeSourceLabel(fact.sourceId, fact.sourceLabel, locale),
    }))),
  });
}

export type LocalizedPlayerCalculationFact = Readonly<Omit<PlayerCalculationFact, 'source'> & { source: string }>;
export type LocalizedPlayerCalculationEquation = PlayerCalculationEquation;
export type LocalizedPlayerDerivationStep = Readonly<
  Omit<PlayerDerivationStep, 'equation' | 'factors' | 'children'> & {
    equation?: LocalizedPlayerCalculationEquation;
    factors?: readonly LocalizedPlayerCalculationFact[];
    children?: readonly LocalizedPlayerDerivationStep[];
  }
>;
export type LocalizedPlayerCalculationDocument = Readonly<
  Omit<PlayerCalculationDocument, 'mainStep' | 'route' | 'explanation' | 'missingInputs' | 'conditions' | 'caveats'> & {
    mainStep?: LocalizedPlayerDerivationStep;
    route: readonly string[];
    explanation: readonly string[];
    missingInputs: readonly string[];
    conditions: readonly string[];
    caveats: readonly string[];
  }
>;

function translateLegacyTokens(value: string): string {
  return replaceUnitWords(value)
    .replace(/目标物质数量/gu, 'Target Material Amount')
    .replace(/来源物质数量/gu, 'Source Material Amount')
    .replace(/转化比例/gu, 'Conversion Ratio')
    .replace(/无物质输入/gu, 'No material input')
    .replace(/无物质输出/gu, 'No material output')
    .replace(/尚未确定/gu, 'Pending')
    .replace(/待确定/gu, 'Pending')
    .replace(/待计算/gu, 'Pending')
    .replace(/待求/gu, 'Pending')
    .replace(/未知/gu, 'Unknown')
    .replace(/输入/gu, 'Input')
    .replace(/输出/gu, 'Output')
    .replace(/产出/gu, 'Output')
    .replace(/消耗/gu, 'Consumption')
    .replace(/转化/gu, 'Conversion')
    .replace(/总量/gu, 'Total')
    .replace(/速率/gu, 'Rate')
    .replace(/温度/gu, 'Temperature')
    .replace(/热量/gu, 'Heat')
    .replace(/电力/gu, 'Power')
    .replace(/运行规模/gu, 'Operating Scale')
    .replace(/当前设置/gu, 'Current Settings')
    .replace(/[（]/gu, ' (')
    .replace(/[）]/gu, ')')
    .replace(/[：]/gu, ': ')
    .replace(/[，、]/gu, ', ')
    .replace(/[。]/gu, '.');
}

function englishSafeText(value: string, fallback: string): string {
  const translated = translateLegacyTokens(value).replace(/\s+/g, ' ').trim();
  if (!containsHan(translated)) return translated;
  return fallback;
}

export function localizeLegacyPresentationText(
  value: string,
  locale: SupportedLocale,
  fallback = 'Calculation context',
): string {
  return locale === 'en' ? englishSafeText(value, fallback) : value;
}

function localizeLegacySource(source: string, locale: SupportedLocale): string {
  if (locale !== 'en') return source;
  const labels: Record<string, string> = {
    '游戏数据': 'Game Data',
    '当前设置': 'Current Settings',
    '计算图求解': 'Calculation Solver',
    '模型处理': 'Model Processing',
    '机制说明': 'Model Rule',
  };
  return labels[source] ?? englishSafeText(source, 'Calculation Model');
}

function localizeLegacyStep(step: PlayerDerivationStep, locale: SupportedLocale): LocalizedPlayerDerivationStep {
  if (locale !== 'en') return step as LocalizedPlayerDerivationStep;
  const title = !containsHan(step.title)
    ? step.title
    : LEGACY_STEP_LABELS[step.key]
      ?? (step.key.startsWith('temperature-change.sensible-heat.') ? 'Sensible Heat Change' : 'Calculation Step');
  const equation = step.equation ? Object.freeze({
    symbolic: englishSafeText(step.equation.symbolic, `${title} = f(inputs)`),
    ...(step.equation.substitution ? {
      substitution: englishSafeText(step.equation.substitution, 'Substitute the values listed below'),
    } : {}),
    ...(step.equation.result ? {
      result: englishSafeText(step.equation.result, 'Calculated result'),
    } : {}),
    ...(step.equation.resultTone ? { resultTone: step.equation.resultTone } : {}),
  }) : undefined;
  return Object.freeze({
    ...step,
    title,
    ...(step.explanation ? {
      explanation: englishSafeText(step.explanation, 'This step applies the calculation rule to the current connection.'),
    } : {}),
    ...(equation ? { equation } : {}),
    ...(step.factors ? {
      factors: Object.freeze(step.factors.map((fact, index) => Object.freeze({
        ...fact,
        label: englishSafeText(fact.label, `Input ${index + 1}`),
        value: englishSafeText(fact.value, 'Current configured value'),
        source: localizeLegacySource(fact.source, locale),
        ...(fact.note ? { note: englishSafeText(fact.note, 'Additional calculation context') } : {}),
      }))),
    } : {}),
    ...(step.children ? {
      children: Object.freeze(step.children.map((child) => localizeLegacyStep(child, locale))),
    } : {}),
  });
}

/** English presentation adapter for the pre-runtime compatibility document. */
export function localizePlayerCalculationDocument(
  document: PlayerCalculationDocument,
  locale: SupportedLocale,
): LocalizedPlayerCalculationDocument {
  if (locale !== 'en') return document as LocalizedPlayerCalculationDocument;
  const mapText = (value: string, fallback: string) => englishSafeText(value, fallback);
  return Object.freeze({
    ...document,
    eyebrow: mapText(document.eyebrow, 'Calculation Evidence'),
    title: mapText(document.title, 'Connection Calculation'),
    route: Object.freeze(document.route.map((item, index) => mapText(item, `Endpoint ${index + 1}`))),
    summary: mapText(document.summary, 'Compatibility calculation evidence for this connection.'),
    ...(document.mainStep ? { mainStep: localizeLegacyStep(document.mainStep, locale) } : {}),
    explanation: Object.freeze(document.explanation.map((item) => mapText(item, 'Calculation explanation'))),
    missingInputs: Object.freeze(document.missingInputs.map((item) => mapText(item, 'Required input unavailable'))),
    conditions: Object.freeze(document.conditions.map((item) => mapText(item, 'Current model condition'))),
    caveats: Object.freeze(document.caveats.map((item) => mapText(item, 'Compatibility evidence limitation'))),
  });
}
