import { runtimeT } from '../i18n/runtime';

export const REMEDY_APPLIED_NOTICE = '已应用解决方案';
export const REMEDY_APPLIED_WITH_REMAINDER_NOTICE = '已应用解决方案，请继续处理剩余问题';

export function diagnosticRemedyNotice(resolved: boolean) {
  return resolved
    ? runtimeT('diagnostics', 'presentation.remedy.applied', REMEDY_APPLIED_NOTICE)
    : runtimeT(
      'diagnostics',
      'presentation.remedy.appliedWithRemainder',
      REMEDY_APPLIED_WITH_REMAINDER_NOTICE,
    );
}
