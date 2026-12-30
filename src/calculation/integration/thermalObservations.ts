import type { PropertyIssue, PropertyObservations } from 'rattle-flow-engine';

const messages: Partial<Record<PropertyIssue['reason'], string>> = {
  'partial-demand': '同一热量账本仍有待求的温度或物料流，未按部分热量启动热源',
  'replay-demand': '补热后的物料路线出现不完整热量账本，已停止发布部分热源运行量',
  'lost-demand': '补热后的物料流使热量需求变为待求，已停止发布旧的热源运行量',
  'lost-supply': '热量供给反馈后的物料流变为待求，已停止发布旧的系统运行量',
};

export function thermalNotice(issue: PropertyIssue) {
  return { ids: issue.ids, message: messages[issue.reason] };
}

// A formula can contribute several terms to a single physical edge. Keep
// their original order and preserve the distinction between zero and absent.
export function thermalObservations<T extends {
  edgeId: string; heatNodeId: string; coeffs: ReadonlyMap<string, number>; constant: number;
  demandEligible: boolean; formulaComplete: boolean;
}>(terms: readonly T[], values: ReadonlyMap<T, number>): PropertyObservations['terms'] {
  return terms.map(term => ({
    account: term.heatNodeId, edge: term.edgeId,
    eligible: term.demandEligible, complete: term.formulaComplete, unknowns: term.coeffs.size,
    base: term.constant, measured: values.get(term),
  }));
}
