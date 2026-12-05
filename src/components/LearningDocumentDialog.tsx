import { type ReactNode, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
};

function CloseIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <path d="m5 5 10 10M15 5 5 15" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 学习内容共用的文档容器。
 * 桌面端保留画布背景并以浮窗承载内容；移动端占满视口，避免正文被压缩。
 */
export function LearningDocumentDialog({
  title,
  onClose,
  children,
}: Props) {
  const { t } = useTranslation('calculation');
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => dialogRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-overlay p-6 backdrop-blur-[1px] max-md:p-0"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-escape-layer="learning-document"
        className="oni-floating-window oni-mobile-fullscreen relative flex h-[calc(100vh-3rem)] max-h-[900px] w-full max-w-[1180px] flex-col overflow-hidden border border-border bg-surface text-fg shadow-[var(--shadow-dialog)] outline-none max-md:h-full max-md:max-h-none max-md:border-0 max-md:shadow-none"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t('learning.close', { title })}
          className="oni-floating-close absolute right-5 top-5 z-20 grid h-9 w-9 place-items-center text-ink/40 transition-colors hover:text-ink focus-visible:text-ink focus-visible:outline-none max-md:right-3 max-md:top-3"
        >
          <CloseIcon />
        </button>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </section>
    </div>
  );
}
