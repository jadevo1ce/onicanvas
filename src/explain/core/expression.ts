import type { ArithmeticOperator, Expression, Quantity, RoundingRule } from './model';

export const input = (metricId: string): Expression => Object.freeze({ kind: 'input', metricId });

export const constant = (value: Quantity, options?: { visible?: boolean }): Expression => Object.freeze({
  kind: 'constant',
  quantity: value,
  visible: options?.visible ?? true,
});

function operation(operator: ArithmeticOperator, operands: readonly Expression[]): Expression {
  if (operands.length === 0) throw new Error(`${operator} requires at least one operand`);
  if ((operator === 'subtract' || operator === 'divide') && operands.length !== 2) {
    throw new Error(`${operator} requires exactly two operands`);
  }
  return Object.freeze({ kind: 'operation', operator, operands: Object.freeze([...operands]) });
}

export const add = (...operands: readonly Expression[]): Expression => operation('add', operands);
export const subtract = (left: Expression, right: Expression): Expression => operation('subtract', [left, right]);
export const multiply = (...operands: readonly Expression[]): Expression => operation('multiply', operands);
export const divide = (left: Expression, right: Expression): Expression => operation('divide', [left, right]);
export const minimum = (...operands: readonly Expression[]): Expression => operation('min', operands);
export const maximum = (...operands: readonly Expression[]): Expression => operation('max', operands);

export const asUnit = (operand: Expression, unitId: string): Expression => Object.freeze({
  kind: 'convert',
  operand,
  unitId,
});

export const round = (operand: Expression, rule: RoundingRule): Expression => Object.freeze({
  kind: 'round',
  operand,
  rule,
});

export const conditional = (conditionId: string, whenTrue: Expression, whenFalse: Expression): Expression => Object.freeze({
  kind: 'conditional',
  conditionId,
  whenTrue,
  whenFalse,
});

export const nearest = (digits: number, label: string): RoundingRule => Object.freeze({ mode: 'nearest', digits, label });
export const floor = (digits: number, label: string): RoundingRule => Object.freeze({ mode: 'floor', digits, label });
export const ceil = (digits: number, label: string): RoundingRule => Object.freeze({ mode: 'ceil', digits, label });
