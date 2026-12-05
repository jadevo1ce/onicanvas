import type {
  CalculationBinding,
  CalculationDocument,
  CalculationDocumentCondition,
  CalculationDocumentFact,
  CalculationValue,
  ConditionBinding,
  Expression,
  Quantity,
  TraceBinding,
  TraceCoverage,
  VisualExpression,
} from './model';
import { isUnknown } from './model';
import { ExplainEngine, type EvaluationContext, type ExpressionEvaluation } from './engine';
import {
  formatCalculationValue,
  formatVisualExpression,
  mergeTraceCoverage,
  projectCalculationDocument,
  projectVisualExpression,
} from './document';
import { convertQuantity, quantitiesNear, sameDimension } from './units';

export type SolverStatus = 'determined' | 'underdetermined' | 'conflict';
export type ConstraintRelation = 'equal' | 'less-or-equal' | 'greater-or-equal';
export type ConstraintRole = 'balance' | 'fixed' | 'capacity' | 'boundary';

export type SolverConstraintDefinition = Readonly<{
  id: string;
  label: string;
  left: Expression;
  relation: ConstraintRelation;
  right: Expression;
  role: ConstraintRole;
  sourceId: string;
}>;

export type SolverObjectiveDefinition = Readonly<{
  id: string;
  label: string;
  sense: 'minimize' | 'maximize';
  expression: Expression;
  sourceId: string;
}>;

export type SolverPriorityDefinition = Readonly<{
  id: string;
  label: string;
  sourceId: string;
}>;

export type SolverModelDefinition = Readonly<{
  id: string;
  targetMetricId: string;
  constraints: readonly SolverConstraintDefinition[];
  objective?: SolverObjectiveDefinition;
  priorities?: readonly SolverPriorityDefinition[];
}>;

export type SolverPriorityBinding = Readonly<{
  id: string;
  level: number;
}>;

export type SolverRunEvidence = Readonly<{
  modelId: string;
  status: SolverStatus;
  result: CalculationValue;
  resultSourceId: string;
  values: Readonly<Record<string, CalculationBinding>>;
  conditions?: Readonly<Record<string, ConditionBinding>>;
  range?: Readonly<{ min: Quantity; max: Quantity | null }>;
  priorities?: readonly SolverPriorityBinding[];
  conflictConstraintIds?: readonly string[];
  coverage: TraceCoverage;
}>;

export type SolverConstraintDocument = Readonly<{
  id: string;
  title: string;
  role: ConstraintRole;
  relation: ConstraintRelation;
  symbolicLeft: VisualExpression;
  symbolicRight: VisualExpression;
  substitutionLeft: VisualExpression;
  substitutionRight: VisualExpression;
  leftValue: CalculationValue;
  rightValue: CalculationValue;
  satisfied?: boolean;
  active?: boolean;
  sourceId: string;
  sourceLabel: string;
}>;

export type SolverObjectiveDocument = Readonly<{
  id: string;
  label: string;
  sense: 'minimize' | 'maximize';
  symbolic: VisualExpression;
  substitution: VisualExpression;
  value: CalculationValue;
  sourceId: string;
  sourceLabel: string;
}>;

export type SolverPriorityDocument = Readonly<{
  id: string;
  label: string;
  level: number;
  sourceId: string;
  sourceLabel: string;
}>;

export type SolverEvidenceDocument = Readonly<{
  kind: 'solver';
  modelId: string;
  metricId: string;
  title: string;
  status: SolverStatus;
  result: CalculationValue;
  resultSourceId: string;
  resultSourceLabel: string;
  range?: Readonly<{ min: Quantity; max: Quantity | null }>;
  constraints: readonly SolverConstraintDocument[];
  objective?: SolverObjectiveDocument;
  priorities: readonly SolverPriorityDocument[];
  conflictConstraintIds: readonly string[];
  facts: readonly CalculationDocumentFact[];
  conditions: readonly CalculationDocumentCondition[];
  dependencies: readonly CalculationDocument[];
  coverage: TraceCoverage;
}>;

export class SolverModelRegistry {
  private readonly models = new Map<string, SolverModelDefinition>();

  constructor(private readonly engine: ExplainEngine) {}

  register(definition: SolverModelDefinition): SolverModelDefinition {
    if (this.models.has(definition.id)) throw new Error(`Duplicate solver model id: ${definition.id}`);
    if (!definition.id.trim()) throw new Error('Solver model id is required');
    this.engine.semantics.metric(definition.targetMetricId);
    const ids = new Set<string>();
    for (const constraint of definition.constraints) {
      if (ids.has(constraint.id)) throw new Error(`Duplicate solver constraint id: ${constraint.id}`);
      ids.add(constraint.id);
      if (!constraint.id.trim() || !constraint.label.trim()) throw new Error('Constraint id and player label are required');
      this.engine.semantics.source(constraint.sourceId);
      const left = this.engine.formulas.inferUnit(constraint.left);
      const right = this.engine.formulas.inferUnit(constraint.right);
      if (!sameDimension(left.dimension, right.dimension)) {
        throw new Error(`Constraint ${constraint.id} compares incompatible units: ${left.symbol} and ${right.symbol}`);
      }
    }
    if (definition.objective) {
      if (!definition.objective.id.trim() || !definition.objective.label.trim()) throw new Error('Objective id and player label are required');
      this.engine.semantics.source(definition.objective.sourceId);
      this.engine.formulas.inferUnit(definition.objective.expression);
    }
    const priorityIds = new Set<string>();
    for (const priority of definition.priorities ?? []) {
      if (priorityIds.has(priority.id)) throw new Error(`Duplicate priority id: ${priority.id}`);
      priorityIds.add(priority.id);
      if (!priority.id.trim() || !priority.label.trim()) throw new Error('Priority id and player label are required');
      this.engine.semantics.source(priority.sourceId);
    }
    const registered = Object.freeze({
      ...definition,
      constraints: Object.freeze([...definition.constraints]),
      ...(definition.priorities ? { priorities: Object.freeze([...definition.priorities]) } : {}),
    });
    this.models.set(registered.id, registered);
    return registered;
  }

  get(id: string): SolverModelDefinition {
    const model = this.models.get(id);
    if (!model) throw new Error(`Unknown solver model id: ${id}`);
    return model;
  }
}

const RELATION_SYMBOL: Record<ConstraintRelation, string> = {
  equal: '=',
  'less-or-equal': '≤',
  'greater-or-equal': '≥',
};

function compareConstraint(
  relation: ConstraintRelation,
  left: CalculationValue,
  right: CalculationValue,
  epsilon = 1e-7,
): { satisfied?: boolean; active?: boolean } {
  if (isUnknown(left) || isUnknown(right)) return {};
  const normalizedRight = convertQuantity(right, left.unit);
  const scale = Math.max(1, Math.abs(left.value), Math.abs(normalizedRight.value));
  const delta = left.value - normalizedRight.value;
  const near = Math.abs(delta) <= epsilon * scale;
  if (relation === 'equal') return { satisfied: near, active: near };
  if (relation === 'less-or-equal') return { satisfied: delta <= epsilon * scale, active: near };
  return { satisfied: delta >= -epsilon * scale, active: near };
}

function valueKey(value: CalculationValue): string {
  return isUnknown(value) ? `unknown:${value.unitId}:${value.reason}` : `${value.value}:${value.unit.id}`;
}

function sameValue(left: CalculationValue, right: CalculationValue): boolean {
  if (isUnknown(left) || isUnknown(right)) return isUnknown(left) && isUnknown(right) && left.reason === right.reason;
  return quantitiesNear(left, right);
}

export function buildSolverEvidenceDocument(
  run: SolverRunEvidence,
  engine: ExplainEngine,
  registry: SolverModelRegistry,
): SolverEvidenceDocument {
  const model = registry.get(run.modelId);
  const semantics = engine.semantics;
  const targetMetric = semantics.metric(model.targetMetricId);
  const resultSource = semantics.source(run.resultSourceId);
  if (isUnknown(run.result)) {
    const resultUnit = semantics.units.get(run.result.unitId);
    const expectedUnit = semantics.units.get(targetMetric.unitId);
    if (!sameDimension(resultUnit.dimension, expectedUnit.dimension)) throw new Error('Solver result unit does not match target metric');
  } else {
    convertQuantity(run.result, semantics.units.get(targetMetric.unitId));
  }

  const context: EvaluationContext = { values: run.values, conditions: run.conditions, coverage: run.coverage };
  const evaluations: ExpressionEvaluation[] = [];
  const constraints: SolverConstraintDocument[] = model.constraints.map((constraint) => {
    const left = engine.evaluateExpression(constraint.left, context);
    const right = engine.evaluateExpression(constraint.right, context);
    evaluations.push(left, right);
    const comparison = compareConstraint(constraint.relation, left.root.result, right.root.result);
    const source = semantics.source(constraint.sourceId);
    return Object.freeze({
      id: constraint.id,
      title: constraint.label,
      role: constraint.role,
      relation: constraint.relation,
      symbolicLeft: projectVisualExpression(left.root, 'symbolic', semantics),
      symbolicRight: projectVisualExpression(right.root, 'symbolic', semantics),
      substitutionLeft: projectVisualExpression(left.root, 'substitution', semantics),
      substitutionRight: projectVisualExpression(right.root, 'substitution', semantics),
      leftValue: left.root.result,
      rightValue: right.root.result,
      ...comparison,
      sourceId: source.id,
      sourceLabel: source.label,
    });
  });

  let objective: SolverObjectiveDocument | undefined;
  if (model.objective) {
    const evaluation = engine.evaluateExpression(model.objective.expression, context);
    evaluations.push(evaluation);
    const source = semantics.source(model.objective.sourceId);
    objective = Object.freeze({
      id: model.objective.id,
      label: model.objective.label,
      sense: model.objective.sense,
      symbolic: projectVisualExpression(evaluation.root, 'symbolic', semantics),
      substitution: projectVisualExpression(evaluation.root, 'substitution', semantics),
      value: evaluation.root.result,
      sourceId: source.id,
      sourceLabel: source.label,
    });
  }

  const priorityDefinitions = new Map((model.priorities ?? []).map((priority) => [priority.id, priority]));
  const priorityBindings = new Map((run.priorities ?? []).map((priority) => [priority.id, priority]));
  const priorities: SolverPriorityDocument[] = [...priorityBindings.values()].map((binding) => {
    const definition = priorityDefinitions.get(binding.id);
    if (!definition) throw new Error(`Unknown solver priority binding: ${binding.id}`);
    if (!Number.isInteger(binding.level) || binding.level < 1 || binding.level > 9) throw new Error(`Invalid priority level: ${binding.level}`);
    const source = semantics.source(definition.sourceId);
    return Object.freeze({ id: definition.id, label: definition.label, level: binding.level, sourceId: source.id, sourceLabel: source.label });
  });

  const conflictConstraintIds = Object.freeze([...(run.conflictConstraintIds ?? [])]);
  const constraintIds = new Set(model.constraints.map((constraint) => constraint.id));
  for (const id of conflictConstraintIds) if (!constraintIds.has(id)) throw new Error(`Unknown conflict constraint id: ${id}`);

  if (run.status === 'determined') {
    if (isUnknown(run.result)) throw new Error('Determined solver evidence requires a known result');
    if (run.range) throw new Error('Determined solver evidence cannot report a feasible range');
    if (conflictConstraintIds.length > 0) throw new Error('Determined solver evidence cannot report a conflict core');
    const targetBinding = run.values[model.targetMetricId];
    if (!targetBinding) throw new Error('Determined solver evidence requires the target metric binding');
    const targetValue = targetBinding.kind === 'fact' ? targetBinding.value : targetBinding.trace.result;
    if (!sameValue(targetValue, run.result)) throw new Error('Solver target binding does not match the reported result');
    if (constraints.some((constraint) => constraint.satisfied === false)) throw new Error('Determined solver evidence contains a violated constraint');
    if (run.coverage.level === 'full' && constraints.some((constraint) => constraint.satisfied == null)) {
      throw new Error('Fully covered solver evidence contains an unevaluable constraint');
    }
  } else if (run.status === 'underdetermined') {
    if (!isUnknown(run.result)) throw new Error('Underdetermined solver evidence must not report a unique result');
    if (!run.range) throw new Error('Underdetermined solver evidence requires a feasible range');
    if (conflictConstraintIds.length > 0) throw new Error('Underdetermined solver evidence cannot report a conflict core');
    const minimum = convertQuantity(run.range.min, semantics.units.get(targetMetric.unitId));
    if (run.range.max) {
      const maximum = convertQuantity(run.range.max, semantics.units.get(targetMetric.unitId));
      if (minimum.value > maximum.value) throw new Error('Solver feasible range minimum exceeds maximum');
    }
  } else {
    if (!isUnknown(run.result)) throw new Error('Conflict solver evidence must not report a result');
    if (run.range) throw new Error('Conflict solver evidence cannot report a feasible range');
    if (conflictConstraintIds.length === 0) throw new Error('Conflict solver evidence requires a non-empty conflict core');
  }

  const facts = new Map<string, CalculationDocumentFact>();
  const conditions = new Map<string, CalculationDocumentCondition>();
  const dependencies = new Map<TraceBinding, CalculationDocument>();
  for (const evaluation of evaluations) {
    for (const input of evaluation.inputs) {
      if (input.binding.kind === 'trace') {
        if (!dependencies.has(input.binding)) dependencies.set(input.binding, projectCalculationDocument(input.binding.trace, engine));
        continue;
      }
      if (input.metricId === model.targetMetricId) continue;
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
    for (const condition of evaluation.conditions) {
      const definition = semantics.condition(condition.id);
      const source = semantics.source(condition.sourceId);
      conditions.set(condition.id, Object.freeze({
        id: condition.id,
        label: definition.label,
        value: condition.value,
        sourceId: source.id,
        sourceLabel: source.label,
      }));
    }
  }

  const dependencyDocuments = Object.freeze([...dependencies.values()]);
  return Object.freeze({
    kind: 'solver',
    modelId: model.id,
    metricId: targetMetric.id,
    title: targetMetric.label,
    status: run.status,
    result: run.result,
    resultSourceId: resultSource.id,
    resultSourceLabel: resultSource.label,
    ...(run.range ? { range: run.range } : {}),
    constraints: Object.freeze(constraints),
    ...(objective ? { objective } : {}),
    priorities: Object.freeze(priorities),
    conflictConstraintIds,
    facts: Object.freeze([...facts.values()]),
    conditions: Object.freeze([...conditions.values()]),
    dependencies: dependencyDocuments,
    coverage: mergeTraceCoverage([run.coverage, ...dependencyDocuments.map((dependency) => dependency.coverage)]),
  });
}

const STATUS_LABEL: Record<SolverStatus, string> = {
  determined: '唯一确定',
  underdetermined: '尚未唯一确定',
  conflict: '约束冲突',
};

const CONSTRAINT_ROLE_LABEL: Record<ConstraintRole, string> = {
  balance: '物料平衡',
  fixed: '固定条件',
  capacity: '容量边界',
  boundary: '外部边界',
};

export function solverEvidenceToMarkdown(document: SolverEvidenceDocument): string {
  const lines: string[] = [`# ${document.title}`, '', `求解状态：**${STATUS_LABEL[document.status]}**`, ''];
  if (document.status === 'determined') lines.push(`结果：**${formatCalculationValue(document.result)}**（来源：${document.resultSourceLabel}）`, '');
  if (document.status === 'underdetermined' && document.range) {
    const maximum = document.range.max ? formatCalculationValue(document.range.max) : '无上界';
    lines.push(`可行范围：**${formatCalculationValue(document.range.min)} ～ ${maximum}**`, '');
  }
  lines.push('## 约束', '');
  document.constraints.forEach((constraint, index) => {
    lines.push(`### ${index + 1}. ${constraint.title}`, '');
    lines.push(`${formatVisualExpression(constraint.symbolicLeft)} ${RELATION_SYMBOL[constraint.relation]} ${formatVisualExpression(constraint.symbolicRight)}`, '');
    lines.push(`${formatVisualExpression(constraint.substitutionLeft)} ${RELATION_SYMBOL[constraint.relation]} ${formatVisualExpression(constraint.substitutionRight)}`, '');
    const state = constraint.satisfied == null ? '待求' : constraint.satisfied ? (constraint.active ? '成立并生效' : '成立') : '不成立';
    lines.push(`- 状态：${state}`, `- 类型：${CONSTRAINT_ROLE_LABEL[constraint.role]}`, `- 来源：${constraint.sourceLabel}`, '');
  });
  if (document.objective) {
    lines.push('## 目标', '', `${document.objective.sense === 'minimize' ? '最小化' : '最大化'}：${formatVisualExpression(document.objective.symbolic)}`, '');
    lines.push(`代入：${formatVisualExpression(document.objective.substitution)}`, `结果：${formatCalculationValue(document.objective.value)}`, `来源：${document.objective.sourceLabel}`, '');
  }
  if (document.priorities.length > 0) {
    lines.push('## 优先级', '');
    for (const priority of document.priorities) lines.push(`- ${priority.label}：${priority.level}（来源：${priority.sourceLabel}）`);
    lines.push('');
  }
  if (document.status === 'conflict') {
    lines.push('## 冲突核心', '');
    for (const id of document.conflictConstraintIds) {
      const constraint = document.constraints.find((item) => item.id === id);
      if (constraint) lines.push(`- ${constraint.title}`);
    }
    lines.push('');
  }
  if (document.facts.length > 0) {
    lines.push('## 数据', '', '| 项目 | 数值 | 来源 |', '| --- | --- | --- |');
    for (const item of document.facts) lines.push(`| ${item.label} | ${formatCalculationValue(item.value)} | ${item.sourceLabel} |`);
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}
