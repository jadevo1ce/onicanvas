import type { ConditionDefinition, Expression, FormulaDefinition, MetricDefinition, SourceDefinition, UnitDefinition } from './model';
import { UnitRegistry, createDefaultUnitRegistry, divideUnits, multiplyUnits, sameDimension } from './units';

export class SemanticRegistry {
  readonly units: UnitRegistry;
  private readonly metrics = new Map<string, MetricDefinition>();
  private readonly sources = new Map<string, SourceDefinition>();
  private readonly conditions = new Map<string, ConditionDefinition>();

  constructor(units = createDefaultUnitRegistry()) {
    this.units = units;
  }

  registerMetric(definition: MetricDefinition): MetricDefinition {
    if (this.metrics.has(definition.id)) throw new Error(`Duplicate metric id: ${definition.id}`);
    if (!definition.id.trim() || !definition.label.trim()) throw new Error('Metric id and player label are required');
    this.units.get(definition.unitId);
    const registered = Object.freeze({ ...definition });
    this.metrics.set(registered.id, registered);
    return registered;
  }

  registerSource(definition: SourceDefinition): SourceDefinition {
    if (this.sources.has(definition.id)) throw new Error(`Duplicate source id: ${definition.id}`);
    if (!definition.id.trim() || !definition.label.trim()) throw new Error('Source id and player label are required');
    const registered = Object.freeze({ ...definition });
    this.sources.set(registered.id, registered);
    return registered;
  }

  registerCondition(definition: ConditionDefinition): ConditionDefinition {
    if (this.conditions.has(definition.id)) throw new Error(`Duplicate condition id: ${definition.id}`);
    if (!definition.id.trim() || !definition.label.trim()) throw new Error('Condition id and player label are required');
    const registered = Object.freeze({ ...definition });
    this.conditions.set(registered.id, registered);
    return registered;
  }

  metric(id: string): MetricDefinition {
    const metric = this.metrics.get(id);
    if (!metric) throw new Error(`Unknown metric id: ${id}`);
    return metric;
  }

  source(id: string): SourceDefinition {
    const source = this.sources.get(id);
    if (!source) throw new Error(`Unknown source id: ${id}`);
    return source;
  }

  condition(id: string): ConditionDefinition {
    const condition = this.conditions.get(id);
    if (!condition) throw new Error(`Unknown condition id: ${id}`);
    return condition;
  }

  hasMetric(id: string): boolean {
    return this.metrics.has(id);
  }

  hasSource(id: string): boolean {
    return this.sources.has(id);
  }
}

export class FormulaRegistry {
  private readonly formulas = new Map<string, FormulaDefinition>();

  constructor(private readonly semantics: SemanticRegistry) {}

  register(definition: FormulaDefinition): FormulaDefinition {
    if (this.formulas.has(definition.id)) throw new Error(`Duplicate formula id: ${definition.id}`);
    if (!definition.id.trim()) throw new Error('Formula id is required');
    const metric = this.semantics.metric(definition.metricId);
    const outputUnit = this.semantics.units.get(definition.outputUnitId ?? metric.unitId);
    if (definition.ruleSourceId) this.semantics.source(definition.ruleSourceId);
    const inferredUnit = this.inferUnit(definition.expression);
    if (!sameDimension(inferredUnit.dimension, outputUnit.dimension)) {
      throw new Error(`Formula ${definition.id} returns ${inferredUnit.symbol || '无量纲'}, expected ${outputUnit.symbol || '无量纲'}`);
    }
    const registered = Object.freeze({ ...definition });
    this.formulas.set(registered.id, registered);
    return registered;
  }

  get(id: string): FormulaDefinition {
    const formula = this.formulas.get(id);
    if (!formula) throw new Error(`Unknown formula id: ${id}`);
    return formula;
  }

  has(id: string): boolean {
    return this.formulas.has(id);
  }

  inferUnit(expression: Expression): UnitDefinition {
    if (expression.kind === 'input') return this.semantics.units.get(this.semantics.metric(expression.metricId).unitId);
    if (expression.kind === 'constant') return expression.quantity.unit;
    if (expression.kind === 'round') return this.inferUnit(expression.operand);
    if (expression.kind === 'convert') {
      const source = this.inferUnit(expression.operand);
      const target = this.semantics.units.get(expression.unitId);
      if (!sameDimension(source.dimension, target.dimension)) {
        throw new Error(`Cannot convert ${source.symbol} to ${target.symbol}: dimension mismatch`);
      }
      return target;
    }
    if (expression.kind === 'conditional') {
      this.semantics.condition(expression.conditionId);
      const whenTrue = this.inferUnit(expression.whenTrue);
      const whenFalse = this.inferUnit(expression.whenFalse);
      if (!sameDimension(whenTrue.dimension, whenFalse.dimension)) {
        throw new Error(`Conditional ${expression.conditionId} returns incompatible units: ${whenTrue.symbol} and ${whenFalse.symbol}`);
      }
      return whenTrue;
    }
    const operands = expression.operands.map((operand) => this.inferUnit(operand));
    const first = operands[0];
    if (!first) throw new Error(`${expression.operator} requires at least one operand`);
    if (expression.operator === 'add' || expression.operator === 'subtract' || expression.operator === 'min' || expression.operator === 'max') {
      const mismatch = operands.slice(1).find((operand) => !sameDimension(first.dimension, operand.dimension));
      if (mismatch) throw new Error(`${expression.operator} uses incompatible units: ${first.symbol} and ${mismatch.symbol}`);
      return first;
    }
    if (expression.operator === 'multiply') {
      return operands.slice(1).reduce((current, operand) => multiplyUnits(current, operand), first);
    }
    if (operands.length !== 2) throw new Error('divide requires exactly two operands');
    return divideUnits(first, operands[1]);
  }
}
