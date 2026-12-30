import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  bootstrapCanvasPersistence,
  clearActiveCanvasCache,
  type PersistenceBootstrapResult,
} from '../persistence/bootstrapCanvasPersistence';
import {
  getPersistenceStorageFailure,
  subscribePersistenceStorageFailure,
  type PersistenceStorageFailure,
} from '../persistence/storageHealth';
import { CanvasPersistenceNoticeContext } from '../persistence/canvasPersistenceNotice';

export const PERSISTENCE_VALIDATION_TIMEOUT_MS = 10_000;

export function PersistenceGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation('shell');
  const [result, setResult] = useState<PersistenceBootstrapResult | null>(null);
  const [fatalError, setFatalError] = useState(false);
  const [validationTimedOut, setValidationTimedOut] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [storageFailure, setStorageFailure] = useState<PersistenceStorageFailure | null>(
    getPersistenceStorageFailure,
  );

  useEffect(() => {
    let active = true;
    const timeoutId = window.setTimeout(() => {
      if (active) setValidationTimedOut(true);
    }, PERSISTENCE_VALIDATION_TIMEOUT_MS);
    bootstrapCanvasPersistence()
      .then((next) => {
        if (!active) return;
        window.clearTimeout(timeoutId);
        setValidationTimedOut(false);
        setResult(next);
      })
      .catch((error) => {
        console.error('[persist] 画布启动失败:', error);
        if (active) {
          window.clearTimeout(timeoutId);
          setFatalError(true);
        }
      });
    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => subscribePersistenceStorageFailure(setStorageFailure), []);

  if (fatalError) {
    return (
      <main className="oni-system-page grid min-h-screen place-items-center p-6">
        <section className="oni-system-card oni-floating-window w-full max-w-xl border p-6">
          <h1 className="text-xl font-bold">{t('persistence.fatalTitle')}</h1>
          <p className="mt-3 text-sm leading-6 text-fg-muted">
            {t('persistence.fatalDescription')}
          </p>
          {clearError && (
            <p className="mt-3 border border-warning-border bg-warning-surface p-2 text-sm text-warning">
              {clearError}
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              className="oni-system-button border px-3 py-2 text-sm font-semibold"
              onClick={() => window.location.reload()}
            >
              {t('persistence.reload')}
            </button>
            <button
              type="button"
              className="oni-system-button oni-system-button--danger border px-3 py-2 text-sm font-semibold"
              onClick={() => {
                if (clearActiveCanvasCache()) {
                  window.location.reload();
                  return;
                }
                setClearError(t('persistence.clearRejected'));
              }}
            >
              {t('persistence.clearAndRetry')}
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (!result) {
    if (validationTimedOut) {
      return (
        <main className="oni-system-page grid min-h-screen place-items-center p-6">
          <section className="w-full max-w-lg text-center">
            <h1 className="text-[17px] font-semibold">{t('persistence.slowTitle')}</h1>
            <p className="mt-3 text-sm leading-6 text-fg-muted">
              {t('persistence.slowContinuing')}
            </p>
            <p className="mt-1 text-sm leading-6 text-fg-muted">
              {t('persistence.slowPossibleCause')}
            </p>
            {clearError && (
              <p className="mt-3 text-sm leading-6 text-danger">
                {clearError}
              </p>
            )}
            <button
              type="button"
              className="mt-5 border-0 bg-transparent p-0 text-sm font-semibold text-accent underline-offset-4 hover:text-accent-hover hover:underline focus-visible:outline-none focus-visible:underline"
              onClick={() => {
                if (clearActiveCanvasCache()) {
                  window.location.reload();
                  return;
                }
                setClearError(t('persistence.clearRejected'));
              }}
            >
              {t('persistence.clearAndReload')}
            </button>
            <p className="mt-2 text-xs leading-5 text-fg-subtle">
              {t('persistence.clearWarning')}
            </p>
          </section>
        </main>
      );
    }
    return (
      <div className="oni-system-page grid h-screen w-screen place-items-center text-sm text-fg-muted">
        {t('persistence.validating')}
      </div>
    );
  }

  const canvasNotice = storageFailure
    ? {
        message: t(storageFailure.reason === 'conflict' ? 'persistence.storageConflict' : 'persistence.storageFailure'),
        tone: 'danger' as const,
      }
    : result.recovered && !dismissed
      ? {
          message: t(result.newerVersion != null ? 'persistence.newerVersion'
            : result.pausedExperiment ? 'persistence.pausedExperiment'
            : result.cachePreserved ? 'persistence.cachePreserved' : 'persistence.recovered'),
          tone: 'warning' as const,
        }
      : null;

  return (
    <CanvasPersistenceNoticeContext.Provider value={{
      notice: canvasNotice,
      dismiss: () => {
        if (storageFailure) setStorageFailure(null);
        else setDismissed(true);
      },
    }}>
      {children}
    </CanvasPersistenceNoticeContext.Provider>
  );
}
