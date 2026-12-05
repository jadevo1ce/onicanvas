import type { CalculationTrace, CalculationValue, TraceValidationIssue } from './model';
import { isUnknown } from './model';
import { ExplainEngine } from './engine';
import { quantitiesNear } from './units';

function sameValue(left: CalculationValue, right: CalculationValue): boolean {
  if (isUnknown(left) || isUnknown(right)) {
    return isUnknown(left) && isUnknown(right) && left.unitId === right.unitId && left.reason === right.reason;
  }
  return quantitiesNear(left, right);
}

export function validateCalculationTrace(trace: CalculationTrace, engine: ExplainEngine): readonly TraceValidationIssue[] {
  const issues: TraceValidationIssue[] = [];
  const visited = new Set<CalculationTrace>();

  const validate = (current: CalculationTrace): boolean => {
    if (visited.has(current)) return true;
    visited.add(current);
    let nestedValid = true;
    for (const input of current.inputs) {
      if (input.binding.kind !== 'trace') continue;
      if (!validate(input.binding.trace)) nestedValid = false;
    }
    if (!nestedValid) {
      issues.push({
        code: 'nested-trace-invalid',
        formulaId: current.formulaId,
        message: `“${engine.semantics.metric(current.metricId).label}”依赖的计算记录未通过回放`,
      });
    }
    if (!engine.formulas.has(current.formulaId)) {
      issues.push({ code: 'missing-formula', formulaId: current.formulaId, message: '找不到对应的公式定义' });
      return false;
    }
    const formula = engine.formulas.get(current.formulaId);
    if (formula.metricId !== current.metricId) {
      issues.push({ code: 'metric-mismatch', formulaId: current.formulaId, message: '公式结果指标与计算记录不一致' });
      return false;
    }
    const values = Object.fromEntries(current.inputs.map((input) => [input.metricId, input.binding]));
    const conditions = Object.fromEntries(current.conditions.map((condition) => [condition.id, condition]));
    const replayed = engine.evaluateFormula(current.formulaId, { values, conditions, coverage: current.coverage });
    if (!sameValue(replayed.result, current.result)) {
      issues.push({ code: 'result-mismatch', formulaId: current.formulaId, message: '公式回放结果与记录结果不一致' });
    }
    if (!sameValue(replayed.displayResult, current.displayResult)) {
      issues.push({ code: 'display-mismatch', formulaId: current.formulaId, message: '展示舍入结果与记录结果不一致' });
    }
    return nestedValid && sameValue(replayed.result, current.result) && sameValue(replayed.displayResult, current.displayResult);
  };

  validate(trace);
  return Object.freeze(issues);
}

export function assertCalculationTrace(trace: CalculationTrace, engine: ExplainEngine): void {
  const issues = validateCalculationTrace(trace, engine);
  if (issues.length === 0) return;
  throw new Error(issues.map((issue) => `[${issue.code}] ${issue.formulaId}: ${issue.message}`).join('\n'));
}
