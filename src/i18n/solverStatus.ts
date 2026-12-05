import type { IndeterminateReason } from '../solver/determination';
import { runtimeT } from './runtime';

export function localizedIndeterminateReason(reason: IndeterminateReason | undefined): string | undefined {
  switch (reason) {
    case 'multiple-solutions':
      return runtimeT('interaction', 'nodes.solver.multipleSolutions',
        '存在多个最优方案，此数值尚未唯一确定。');
    case 'near-tie':
      return runtimeT('interaction', 'nodes.solver.nearTie',
        '方案间的成本差异过小，当前精度下暂不认定唯一结果。');
    case 'numeric-range-unavailable':
      return runtimeT('interaction', 'nodes.solver.numericRangeUnavailable',
        '已计算推荐值，但当前数值精度下无法稳定给出完整范围。');
    case 'verification-incomplete':
      return runtimeT('interaction', 'nodes.solver.verificationIncomplete',
        '求解结果尚未完成验证，暂不发布此数值；这不代表模型无解或存在多解。');
    default:
      return undefined;
  }
}

export function withSolverStatusTitle(title: string | undefined, reason: IndeterminateReason | undefined): string | undefined {
  return [title, localizedIndeterminateReason(reason)].filter(Boolean).join('\n') || undefined;
}
