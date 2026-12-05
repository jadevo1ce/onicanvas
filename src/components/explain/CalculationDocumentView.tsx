import { presentQuantityText } from '../../units/presentation';
import { useUnitPreferences } from '../../units/useUnitPreferences';
import { useTranslation } from 'react-i18next';
import type { CalculationDocument, CalculationDocumentStep, CalculationValue } from '../../explain/core';
import { formatCalculationValue, formatVisualExpression, isUnknown, quantitiesNear } from '../../explain/core';
import { localizeCalculationDocument } from '../../explain/presentationLocalization';
import type { SupportedLocale } from '../../i18n/locale';

function sameValue(left: CalculationValue, right: CalculationValue): boolean {
  if (isUnknown(left) || isUnknown(right)) return isUnknown(left) && isUnknown(right) && left.reason === right.reason;
  return quantitiesNear(left, right);
}

function resultOf(step: CalculationDocumentStep, locale: SupportedLocale): string {
  const native = sameValue(step.exactResult, step.displayResult)
    ? formatCalculationValue(step.exactResult, { locale })
    : `${formatCalculationValue(step.exactResult, { locale })} ≈ ${formatCalculationValue(step.displayResult, { locale })}`;
  const preferred = presentQuantityText(formatCalculationValue(step.displayResult, { locale }));
  return preferred === formatCalculationValue(step.displayResult, { locale }) ? native : `${native} = ${preferred}`;
}

export function CalculationDocumentView({ document }: { document: CalculationDocument }) {
  useUnitPreferences();
  const { t, i18n } = useTranslation('interaction');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const presented = localizeCalculationDocument(document, locale);
  return (
    <div className="flex flex-col gap-5">
      {presented.steps.map((step, index) => (
        <section key={`${step.formulaId}:${index}`}>
          <h3 className="mb-2 text-[13px] font-bold text-ink">{index + 1}. {step.title}</h3>
          <div className="border-l-[3px] border-accent/45 bg-accent-surface px-3 py-3">
            <div className="text-[13px] font-semibold leading-relaxed text-ink">
              {step.title} = {formatVisualExpression(step.symbolic, 0, { locale })}
            </div>
            <div className="mt-1.5 font-mono text-[12px] leading-relaxed text-ink-soft">
              = {formatVisualExpression(step.substitution, 0, { locale })}
            </div>
            <div className="mt-3 border border-codex-maroon/30 bg-codex-maroon/[0.025] px-3 py-2 text-[14px] font-bold text-codex-maroon">
              = {resultOf(step, locale)}
            </div>
          </div>
          {(step.ruleSourceLabel || step.displayRounding || step.conditions.length > 0) && (
            <dl className="mt-2 divide-y divide-divider border-y border-divider text-[11px]">
              {step.ruleSourceLabel && (
                <div className="grid grid-cols-[88px_1fr] gap-2 py-1.5">
                  <dt className="text-ink-soft">{t('calculationDocument.formulaSource')}</dt><dd className="font-medium text-ink">{step.ruleSourceLabel}</dd>
                </div>
              )}
              {step.displayRounding && (
                <div className="grid grid-cols-[88px_1fr] gap-2 py-1.5">
                  <dt className="text-ink-soft">{t('calculationDocument.displayRule')}</dt><dd className="font-medium text-ink">{step.displayRounding.label}</dd>
                </div>
              )}
              {step.conditions.map((condition) => (
                <div key={condition.id} className="grid grid-cols-[88px_1fr] gap-2 py-1.5">
                  <dt className="text-ink-soft">{condition.label}</dt>
                  <dd className="font-medium text-ink">{condition.value ? t('calculationDocument.yes') : t('calculationDocument.no')} · {condition.sourceLabel}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      ))}

      {presented.facts.length > 0 && (
        <section>
          <h3 className="mb-2 text-[13px] font-bold text-ink">{t('calculationDocument.data')}</h3>
          <div className="divide-y divide-divider border-y border-divider">
            {presented.facts.map((fact, index) => (
              <div key={`${fact.metricId}:${fact.sourceId}:${index}`} className="grid grid-cols-[116px_1fr] gap-2 py-2 text-[11px]">
                <span className="text-ink-soft">{fact.label}</span>
                <span className="font-semibold text-ink">
                  {formatCalculationValue(fact.value, { locale })}
                  <span className="mt-0.5 block font-normal text-ink-soft">{t('calculationDocument.source', { source: fact.sourceLabel })}</span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
