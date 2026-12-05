import { Component, type ErrorInfo, type ReactNode } from 'react';
import { clearActiveCanvasCache } from '../persistence/bootstrapCanvasPersistence';
import { i18n } from '../i18n';

type Props = { children: ReactNode };
type State = { hasError: boolean; error: unknown; clearError: string | null };

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null, clearError: null };

  static getDerivedStateFromError(error: unknown): State {
    return { hasError: true, error, clearError: null };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[app] 未恢复的渲染错误:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    const t = i18n.getFixedT(null, 'shell');
    const errorMessage = this.state.error instanceof Error
      ? this.state.error.message
      : String(this.state.error ?? t('errorBoundary.unknownError'));
    return (
      <main className="oni-system-page grid min-h-screen place-items-center p-6">
        <section className="oni-system-card oni-floating-window w-full max-w-xl border p-6">
          <h1 className="text-xl font-bold">{t('errorBoundary.title')}</h1>
          <p className="mt-3 text-sm leading-6 text-fg-muted">
            {t('errorBoundary.description')}
          </p>
          {this.state.clearError && (
            <p className="mt-3 border border-warning-border bg-warning-surface p-2 text-sm text-warning">
              {this.state.clearError}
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
                this.setState({
                  clearError: t('persistence.clearRejected'),
                });
              }}
            >
              {t('persistence.clearAndRetry')}
            </button>
          </div>
          <details className="mt-5 text-xs text-fg-muted">
            <summary className="cursor-pointer">{t('errorBoundary.details')}</summary>
            <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap bg-surface-subtle p-2 text-fg">{errorMessage}</pre>
          </details>
        </section>
      </main>
    );
  }
}
