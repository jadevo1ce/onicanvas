import type {
  ArithmeticOperator,
  CalculationDocument,
  CalculationDocumentCondition,
  CalculationDocumentFact,
  CalculationDocumentStep,
  CalculationTrace,
  CalculationValue,
  EvaluationNode,
  Quantity,
  TraceCoverage,
  VisualExpression,
} from './model';
import { isUnknown } from './model';
import { ExplainEngine } from './engine';
import { SemanticRegistry } from './registry';
import { quantitiesNear } from './units';
import { activeLocale } from '../../i18n';
import type { SupportedLocale } from '../../i18n/locale';
import {
  localizeCalculationDocument,
  localizeMetricLabel,
  localizeRoundingLabel,
  localizeUnitSymbol,
  localizeUnknownReason,
} from '../presentationLocalization';

export function projectVisualExpression(node: EvaluationNode, mode: 'symbolic' | 'substitution', semantics: SemanticRegistry): VisualExpression {
  if (node.expression.kind === 'conditional') return projectVisualExpression(node.operands[0], mode, semantics);
  if (node.expression.kind === 'input') {
    if (mode === 'symbolic') {
      const metric = semantics.metric(node.expression.metricId);
      return Object.freeze({ kind: 'metric', metricId: metric.id, label: metric.label });
    }
    if (isUnknown(node.result)) return Object.freeze({ kind: 'unknown', unitId: node.result.unitId, reason: node.result.reason });
    return Object.freeze({ kind: 'quantity', quantity: node.result });
  }
  if (node.expression.kind === 'constant') return Object.freeze({ kind: 'quantity', quantity: node.expression.quantity });
  if (node.expression.kind === 'convert') {
    const unit = semantics.units.get(node.expression.unitId);
    return Object.freeze({
      kind: 'convert',
      operand: projectVisualExpression(node.operands[0], mode, semantics),
      unitId: unit.id,
      unitSymbol: unit.symbol,
    });
  }
  if (node.expression.kind === 'round') {
    return Object.freeze({ kind: 'round', operand: projectVisualExpression(node.operands[0], mode, semantics), rule: node.expression.rule });
  }
  return Object.freeze({
    kind: 'operation',
    operator: node.expression.operator,
    operands: Object.freeze(node.operands.map((operand) => projectVisualExpression(operand, mode, semantics))),
  });
}

function valueKey(value: CalculationValue): string {
  return isUnknown(value)
    ? `unknown:${value.unitId}:${value.reason}`
    : `${value.value}:${value.unit.id}`;
}

export function mergeTraceCoverage(coverages: readonly TraceCoverage[]): TraceCoverage {
  if (coverages.length === 0) return Object.freeze({ level: 'full', mode: 'native' });
  const level = coverages.some((coverage) => coverage.level === 'missing')
    ? 'missing'
    : coverages.some((coverage) => coverage.level === 'partial')
      ? 'partial'
      : 'full';
  const mode = coverages.some((coverage) => coverage.mode === 'adapter') ? 'adapter' : 'native';
  const missingMetricIds = [...new Set(coverages.flatMap((coverage) => coverage.missingMetricIds ?? []))];
  return Object.freeze({
    level,
    mode,
    ...(missingMetricIds.length > 0 ? { missingMetricIds: Object.freeze(missingMetricIds) } : {}),
  });
}

export function projectCalculationDocument(trace: CalculationTrace, engine: ExplainEngine): CalculationDocument {
  const semantics = engine.semantics;
  const traces: CalculationTrace[] = [];
  const visited = new Set<CalculationTrace>();
  const visiting = new Set<CalculationTrace>();

  const visit = (current: CalculationTrace) => {
    if (visited.has(current)) return;
    if (visiting.has(current)) throw new Error(`Circular calculation trace: ${current.formulaId}`);
    visiting.add(current);
    for (const input of current.inputs) {
      if (input.binding.kind === 'trace') visit(input.binding.trace);
    }
    visiting.delete(current);
    visited.add(current);
    traces.push(current);
  };
  visit(trace);

  const facts = new Map<string, CalculationDocumentFact>();
  const steps: CalculationDocumentStep[] = traces.map((current) => {
    const formula = engine.formulas.get(current.formulaId);
    for (const input of current.inputs) {
      if (input.binding.kind !== 'fact') continue;
      const metric = semantics.metric(input.metricId);
      const source = semantics.source(input.binding.sourceId);
      const fact: CalculationDocumentFact = Object.freeze({
        metricId: metric.id,
        label: metric.label,
        value: input.binding.value,
        sourceId: source.id,
        sourceLabel: source.label,
      });
      facts.set(`${fact.metricId}|${fact.sourceId}|${valueKey(fact.value)}`, fact);
    }
    const metric = semantics.metric(current.metricId);
    const ruleSource = formula.ruleSourceId ? semantics.source(formula.ruleSourceId) : undefined;
    const conditions: CalculationDocumentCondition[] = current.conditions.map((condition) => {
      const source = semantics.source(condition.sourceId);
      const definition = semantics.condition(condition.id);
      return Object.freeze({
        id: condition.id,
        label: definition.label,
        value: condition.value,
        sourceId: source.id,
        sourceLabel: source.label,
      });
    });
    return Object.freeze({
      formulaId: current.formulaId,
      metricId: current.metricId,
      title: metric.label,
      symbolic: projectVisualExpression(current.root, 'symbolic', semantics),
      substitution: projectVisualExpression(current.root, 'substitution', semantics),
      exactResult: current.result,
      displayResult: current.displayResult,
      conditions: Object.freeze(conditions),
      ...(ruleSource ? { ruleSourceId: ruleSource.id, ruleSourceLabel: ruleSource.label } : {}),
      ...(formula.displayRounding ? { displayRounding: formula.displayRounding } : {}),
      coverage: current.coverage,
    });
  });

  const metric = semantics.metric(trace.metricId);
  return Object.freeze({
    metricId: trace.metricId,
    title: metric.label,
    result: trace.result,
    displayResult: trace.displayResult,
    steps: Object.freeze(steps),
    facts: Object.freeze([...facts.values()]),
    coverage: mergeTraceCoverage(traces.map((current) => current.coverage)),
  });
}

function trimNumber(value: number, digits = 9): string {
  if (Number.isInteger(value)) return String(value);
  const rounded = value.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
  return rounded === '-0' ? '0' : rounded;
}

export type CalculationFormatOptions = Readonly<{ locale?: SupportedLocale }>;

function formatLocale(options?: CalculationFormatOptions): SupportedLocale {
  return options?.locale ?? activeLocale();
}

export function formatQuantity(value: Quantity, options: CalculationFormatOptions = {}): string {
  const symbol = localizeUnitSymbol(value.unit.id, value.unit.symbol, formatLocale(options));
  return `${trimNumber(value.value)}${symbol ? ` ${symbol}` : ''}`;
}

export function formatCalculationValue(value: CalculationValue, options: CalculationFormatOptions = {}): string {
  const locale = formatLocale(options);
  if (!isUnknown(value)) return formatQuantity(value, options);
  const reason = localizeUnknownReason(value.reason, locale);
  return locale === 'en' ? `Pending (${reason})` : `待求（${reason}）`;
}

const OPERATOR_SYMBOL_ZH: Record<ArithmeticOperator, string> = {
  add: '+',
  subtract: '−',
  multiply: '×',
  divide: '÷',
  min: '最小值',
  max: '最大值',
};

const OPERATOR_SYMBOL_EN: Record<ArithmeticOperator, string> = {
  add: '+',
  subtract: '−',
  multiply: '×',
  divide: '÷',
  min: 'min',
  max: 'max',
};

function expressionPrecedence(expression: VisualExpression): number {
  if (expression.kind !== 'operation') return 4;
  if (expression.operator === 'add' || expression.operator === 'subtract') return 1;
  if (expression.operator === 'multiply' || expression.operator === 'divide') return 2;
  return 3;
}

export function formatVisualExpression(
  expression: VisualExpression,
  parentPrecedence = 0,
  options: CalculationFormatOptions = {},
): string {
  const locale = formatLocale(options);
  const operatorSymbol = locale === 'en' ? OPERATOR_SYMBOL_EN : OPERATOR_SYMBOL_ZH;
  if (expression.kind === 'metric') return localizeMetricLabel(expression.metricId, expression.label, locale);
  if (expression.kind === 'quantity') return formatQuantity(expression.quantity, options);
  if (expression.kind === 'unknown') {
    const reason = localizeUnknownReason(expression.reason, locale);
    return locale === 'en' ? `Pending (${reason})` : `待求（${reason}）`;
  }
  if (expression.kind === 'convert') {
    const unit = localizeUnitSymbol(expression.unitId, expression.unitSymbol, locale);
    const operand = formatVisualExpression(expression.operand, 0, options);
    return locale === 'en' ? `Convert to ${unit} (${operand})` : `换算为 ${unit}(${operand})`;
  }
  if (expression.kind === 'round') {
    const label = localizeRoundingLabel(expression.rule, locale);
    return `${label}(${formatVisualExpression(expression.operand, 0, options)})`;
  }
  const precedence = expressionPrecedence(expression);
  const formatted = expression.operator === 'min' || expression.operator === 'max'
    ? `${operatorSymbol[expression.operator]}(${expression.operands.map((operand) => formatVisualExpression(operand, 0, options)).join(locale === 'en' ? ', ' : '，')})`
    : expression.operands.map((operand) => formatVisualExpression(operand, precedence, options)).join(` ${operatorSymbol[expression.operator]} `);
  return precedence < parentPrecedence ? `(${formatted})` : formatted;
}

function sameValue(left: CalculationValue, right: CalculationValue): boolean {
  if (isUnknown(left) || isUnknown(right)) return isUnknown(left) && isUnknown(right) && left.reason === right.reason;
  return quantitiesNear(left, right);
}

export function calculationDocumentToMarkdown(
  document: CalculationDocument,
  options: CalculationFormatOptions = {},
): string {
  const locale = formatLocale(options);
  const presented = localizeCalculationDocument(document, locale);
  const lines: string[] = [`# ${presented.title}`, ''];
  presented.steps.forEach((step, index) => {
    lines.push(`## ${index + 1}. ${step.title}`, '');
    lines.push(`${step.title} = ${formatVisualExpression(step.symbolic, 0, options)}`, '');
    lines.push(`= ${formatVisualExpression(step.substitution, 0, options)}`, '');
    const result = sameValue(step.exactResult, step.displayResult)
      ? formatCalculationValue(step.exactResult, options)
      : `${formatCalculationValue(step.exactResult, options)} ≈ ${formatCalculationValue(step.displayResult, options)}`;
    lines.push(`= **${result}**`, '');
    if (step.ruleSourceLabel) lines.push(locale === 'en' ? `- Formula Source: ${step.ruleSourceLabel}` : `- 公式来源：${step.ruleSourceLabel}`);
    if (step.displayRounding) lines.push(locale === 'en' ? `- Display Rule: ${step.displayRounding.label}` : `- 展示规则：${step.displayRounding.label}`);
    for (const condition of step.conditions) {
      lines.push(locale === 'en'
        ? `- ${condition.label}: ${condition.value ? 'Yes' : 'No'} (Source: ${condition.sourceLabel})`
        : `- ${condition.label}：${condition.value ? '是' : '否'}（来源：${condition.sourceLabel}）`);
    }
    if (step.ruleSourceLabel || step.displayRounding || step.conditions.length > 0) lines.push('');
  });
  if (presented.facts.length > 0) {
    lines.push(
      locale === 'en' ? '## Data' : '## 数据',
      '',
      locale === 'en' ? '| Item | Value | Source |' : '| 项目 | 数值 | 来源 |',
      '| --- | --- | --- |',
    );
    for (const fact of presented.facts) {
      lines.push(`| ${fact.label} | ${formatCalculationValue(fact.value, options)} | ${fact.sourceLabel} |`);
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}
