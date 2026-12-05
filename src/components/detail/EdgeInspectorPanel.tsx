import { presentQuantityText } from '../../units/presentation';
import { useUnitPreferences } from '../../units/useUnitPreferences';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { PlayerCalculationDocument } from '../../explain/playerCalculationDocument';
import type { DirectEvidenceDocument, ResolvedEdgeExplanation } from '../../explain/runtime';
import { formatCalculationValue } from '../../explain/core';
import { localizeEdgeSelectionPresentation } from '../../explain/edgePresentation';
import {
  containsHan,
  localizeLegacyPresentationText,
  localizeMetricLabel,
  localizePlayerCalculationDocument,
  localizeSourceKind,
  localizeSourceLabel,
  type LocalizedPlayerCalculationDocument,
  type LocalizedPlayerDerivationStep,
} from '../../explain/presentationLocalization';
import type { SupportedLocale } from '../../i18n/locale';
import { EdgeEndpointIcon } from '../EdgeEndpointIcon';
import { CalculationDocumentView } from '../explain/CalculationDocumentView';
import { glass } from './chrome';

type CalculationStep = LocalizedPlayerDerivationStep;
type CalculationFact = NonNullable<CalculationStep['factors']>[number];
function isMissingFact(fact: CalculationFact): boolean {
  const status = String(fact.status ?? '').toLowerCase();
  return ['missing', 'unknown', 'needs-input', 'unavailable', 'incomplete'].includes(status);
}

function resultToneClass(tone: unknown): string {
  const value = String(tone ?? '').toLowerCase();
  if (['positive', 'success', 'complete'].includes(value)) {
    return 'border-success-border bg-success-surface text-success';
  }
  if (['warning', 'caution', 'needs-input'].includes(value)) {
    return 'border-warning-border bg-warning-surface text-warning';
  }
  if (['danger', 'error'].includes(value)) {
    return 'border-danger-border bg-danger-surface text-danger';
  }
  if (['muted', 'secondary'].includes(value)) {
    return 'border-border bg-surface-subtle text-fg-muted';
  }
  return 'border-accent/45 bg-accent-surface text-accent';
}

function FactList({ facts }: { facts: readonly CalculationFact[] }) {
  const { t } = useTranslation('calculation');
  if (facts.length === 0) return null;

  return (
    <dl className="m-0 mt-4 border-y border-divider">
      {facts.map((fact: CalculationFact, index: number) => {
        const missing = isMissingFact(fact);
        const value = fact.value == null || String(fact.value).trim() === ''
          ? t('inspector.pendingValue')
          : String(fact.value);

        return (
          <div
            key={`${fact.label}-${index}`}
            className="grid grid-cols-[minmax(7rem,0.75fr)_minmax(0,1.25fr)] gap-x-4 border-t border-divider py-2.5 first:border-t-0 max-[430px]:grid-cols-1 max-[430px]:gap-y-1"
          >
            <dt className="text-[12px] font-semibold leading-5 text-ink-soft">{fact.label}</dt>
            <dd className="m-0 min-w-0">
              <div className={`flex items-start gap-2 text-[13px] font-semibold leading-5 [font-variant-numeric:tabular-nums] ${missing ? 'text-warning' : 'text-ink'}`}>
                {missing && <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />}
                <span className="min-w-0 break-words">{value}</span>
              </div>
              {(fact.source || fact.note) && (
                <div className="mt-0.5 text-[10px] leading-4 text-ink-soft">
                  {fact.source && <span>{t('inspector.source', { source: fact.source })}</span>}
                  {fact.source && fact.note && <span aria-hidden="true"> · </span>}
                  {fact.note && <span>{presentQuantityText(fact.note)}</span>}
                </div>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function EquationBlock({
  equation,
  prominent,
  needsInput,
}: {
  equation: NonNullable<CalculationStep['equation']>;
  prominent: boolean;
  needsInput: boolean;
}) {
  const { t } = useTranslation('calculation');
  return (
    <div className={`mt-3 overflow-hidden border-l-[3px] bg-surface-subtle ${prominent ? 'border-accent px-4 py-4 sm:px-5' : 'border-accent/45 px-3 py-3'}`}>
      <div className="overflow-x-auto pb-0.5">
        <div className={`min-w-0 whitespace-pre-wrap break-words font-mono font-semibold leading-relaxed text-ink [font-variant-numeric:tabular-nums] ${prominent ? 'text-[17px] sm:text-[19px]' : 'text-[13px] sm:text-[14px]'}`}>
          {equation.symbolic}
        </div>
        {equation.substitution && (
          <div className={`mt-2 whitespace-pre-wrap break-words font-mono leading-relaxed text-ink-soft [font-variant-numeric:tabular-nums] ${prominent ? 'text-[14px] sm:text-[15px]' : 'text-[12px] sm:text-[13px]'}`}>
            {equation.substitution}
          </div>
        )}
      </div>

      {equation.result ? (
        <div className={`mt-3 border px-3 py-2.5 font-mono font-bold leading-snug [font-variant-numeric:tabular-nums] ${prominent ? 'text-[20px] sm:text-[23px]' : 'text-[15px] sm:text-[17px]'} ${resultToneClass(equation.resultTone)}`}>
          {equation.result}{presentQuantityText(equation.result) !== equation.result && <span className="mt-1 block text-[12px] font-medium">{presentQuantityText(equation.result)}</span>}
        </div>
      ) : needsInput ? (
        <p className="m-0 mt-3 border-l-2 border-warning-border pl-2 text-[11px] leading-5 text-warning">
          {t('inspector.missingRequiredInput')}
        </p>
      ) : null}
    </div>
  );
}

function CalculationStepView({
  step,
  path,
  root = false,
  showChildren,
  needsInput,
}: {
  step: CalculationStep;
  path: number[];
  root?: boolean;
  showChildren: boolean;
  needsInput: boolean;
}) {
  const factors = step.factors ?? [];
  const children = showChildren ? (step.children ?? []) : [];

  return (
    <section className={root ? '' : 'relative border-l border-divider pl-5 sm:pl-6'}>
      <div className="flex min-w-0 items-start gap-2.5">
        {!root && (
          <span
            aria-hidden="true"
            className="-ml-[31px] mt-0.5 flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-border bg-surface-raised px-1 text-[9px] font-bold text-fg-muted sm:-ml-[35px]"
          >
            {path.join('.')}
          </span>
        )}
        <h3 className={`m-0 min-w-0 font-semibold leading-snug text-ink ${root ? 'text-[15px] sm:text-[16px]' : 'text-[13px] sm:text-[14px]'}`}>
          {step.title}
        </h3>
      </div>

      {step.equation && (
        <EquationBlock equation={step.equation} prominent={root} needsInput={needsInput && root} />
      )}

      <FactList facts={factors} />

      {children.length > 0 && (
        <div className="mt-5 flex flex-col gap-5">
          {children.map((child: CalculationStep, index: number) => (
            <CalculationStepView
              key={child.key}
              step={child}
              path={[...path, index + 1]}
              showChildren
              needsInput={needsInput}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function NoMainStep({ document }: { document: LocalizedPlayerCalculationDocument }) {
  const { t } = useTranslation('calculation');
  const message = document.status === 'needs-input'
    ? t('inspector.noMainStep.needsInput')
    : document.coverage === 'relationship-only'
      ? t('inspector.noMainStep.relationshipOnly')
      : t('inspector.noMainStep.unavailable');

  return (
    <div className="border-l-[3px] border-warning-border bg-warning-surface px-4 py-3 text-[12px] leading-6 text-warning">
      {message}
    </div>
  );
}

function LegacyDocumentView({ document }: { document: PlayerCalculationDocument }) {
  const { i18n } = useTranslation('calculation');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const presented = localizePlayerCalculationDocument(document, locale);
  const mainStep = presented.mainStep;
  // 过程物质边原本用“总量 = 单位量 × 规模”包住真正的单位推导。
  // 边审查只关心标签本身，所以有结构化子步骤时直接提升这些步骤，隐藏总量外壳。
  const edgeDerivationSteps = mainStep?.key === 'edge.total-flow' && (mainStep.children?.length ?? 0) > 0
    ? mainStep.children ?? []
    : null;

  if (edgeDerivationSteps) {
    return (
      <div className="flex flex-col gap-6">
        {edgeDerivationSteps.map((step, index) => (
          <CalculationStepView
            key={step.key}
            step={step}
            path={[index + 1]}
            showChildren
            needsInput={presented.status === 'needs-input'}
          />
        ))}
      </div>
    );
  }
  if (mainStep) {
    return (
      <CalculationStepView
        step={mainStep}
        path={[]}
        root
        showChildren
        needsInput={presented.status === 'needs-input'}
      />
    );
  }
  return <NoMainStep document={presented} />;
}

function DirectEvidenceView({ evidence }: { evidence: DirectEvidenceDocument }) {
  const { t, i18n } = useTranslation('calculation');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const label = localizeMetricLabel(evidence.metricId, evidence.label, locale);
  const source = localizeSourceLabel(evidence.sourceId, evidence.sourceLabel, locale);
  return (
    <section data-evidence-kind="direct">
      <h2 className="m-0 text-[13px] font-bold leading-5 text-ink">{label}</h2>
      <div className="mt-2 border-l-[3px] border-accent/45 bg-accent-surface px-3 py-3">
        <div className="font-mono text-[17px] font-bold leading-snug text-accent [font-variant-numeric:tabular-nums]">
          {presentQuantityText(formatCalculationValue(evidence.value, { locale }))}
        </div>
      </div>
      <dl className="mt-2 border-y border-divider text-[11px]">
        <div className="grid grid-cols-[88px_1fr] gap-2 py-1.5">
          <dt className="text-ink-soft">{t('inspector.sourceLabel')}</dt>
          <dd className="m-0 font-medium text-ink">{containsHan(source) ? localizeSourceKind(evidence.sourceKind, locale) : source}</dd>
        </div>
      </dl>
    </section>
  );
}

function EvidenceState({ explanation }: { explanation: ResolvedEdgeExplanation }) {
  const { t, i18n } = useTranslation('calculation');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const { evidence } = explanation;
  if (evidence.kind === 'formula' || evidence.kind === 'direct') return null;
  if (evidence.kind === 'unavailable') {
    const title = locale === 'en' && containsHan(evidence.title)
      ? t(evidence.state === 'stale' ? 'edgeExplanation.title.connectionUnavailable' : 'edgeExplanation.title.formulaEvidenceMissing')
      : evidence.title;
    const summary = locale === 'en' && containsHan(evidence.summary)
      ? t('edgeExplanation.summary.referenceUnavailable')
      : evidence.summary;
    return (
      <section className="border-l-[3px] border-warning-border bg-warning-surface px-3 py-2.5">
        <h2 className="m-0 text-[12px] font-semibold leading-5 text-warning">{title}</h2>
        <p className="m-0 mt-0.5 text-[11px] leading-5 text-warning/80">{summary}</p>
      </section>
    );
  }
  return (
    <div className={`border-l-[3px] px-3 py-2 text-[11px] leading-5 ${
      explanation.status === 'missing'
        ? 'border-warning-border bg-warning-surface text-warning'
        : 'border-border bg-surface-subtle text-fg-muted'
    }`}>
      {explanation.status === 'missing' ? t('inspector.evidenceMissing') : t('inspector.compatibilityEvidence')} · {localizeLegacyPresentationText(evidence.reason, locale, t('edgeExplanation.legacy.compatibilityAdapter'))}
    </div>
  );
}

/** Read-only, non-modal calculation document for the currently selected edge. */
export function EdgeInspectorPanel({ explanation, onClose, settings, onBack, notice }: {
  explanation: ResolvedEdgeExplanation;
  onClose: () => void;
  settings?: ReactNode;
  onBack?: () => void;
  notice?: string;
}) {
  useUnitPreferences();
  const { t, i18n } = useTranslation('calculation');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const titleId = useId();
  const { evidence } = explanation;
  const presentation = localizeEdgeSelectionPresentation(explanation.presentation, locale);

  return (
    <aside
      data-testid="edge-inspector"
      role="complementary"
      aria-labelledby={titleId}
      className="oni-detail-panel oni-floating-panel fixed bottom-[108px] left-3 top-16 z-30 flex w-[calc(100%_-_1.5rem)] max-w-[396px] min-w-0 flex-col overflow-hidden border border-border"
      style={glass}
    >
      <header className="oni-detail-panel-header flex min-w-0 shrink-0 items-center gap-2.5 border-b border-divider bg-surface-subtle px-3 py-2">
        {onBack && <button type="button" onClick={onBack} aria-label={t('edgeSettings.back')}
          title={t('edgeSettings.back')} className="h-8 w-6 shrink-0 text-ink-soft hover:text-ink">←</button>}
        <EdgeEndpointIcon sourceIcon={presentation.sourceIcon} targetIcon={presentation.targetIcon} />
        <h1 id={titleId} className="m-0 min-w-0 flex-1 break-words text-[15px] font-semibold leading-snug text-ink">
          {presentation.route}
        </h1>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('inspector.closeAria')}
          title={t('inspector.returnToBuildMenu')}
          className="oni-desktop-panel-close oni-floating-close flex h-6 w-6 shrink-0 items-center justify-center text-ink-soft transition-colors hover:text-codex-maroon focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-codex-maroon"
        >
          ✕
        </button>
      </header>

      <article data-copyable className="oni-detail-panel-body oni-scroll flex-1 overflow-y-auto overscroll-contain px-3 pb-7 pt-5">
        {settings ?? <div className="flex flex-col gap-5">
          {notice && <p className="border-l-2 border-accent/45 pl-3 text-[12px] leading-6 text-ink-soft">{notice}</p>}
          <EvidenceState explanation={explanation} />
          {evidence.kind === 'formula' && (
            <CalculationDocumentView document={evidence.document} />
          )}
          {evidence.kind === 'direct' && (
            <DirectEvidenceView evidence={evidence} />
          )}
          {evidence.kind === 'legacy' && (
            <LegacyDocumentView document={evidence.document} />
          )}
        </div>}

      </article>
      <button type="button" onClick={onClose} className="oni-mobile-primary-action oni-mobile-panel-action oni-mobile-only">{t('inspector.backToCanvas')}</button>
    </aside>
  );
}
