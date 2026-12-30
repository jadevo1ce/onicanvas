import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { quantitySpans } from '../units/presentation';

// Preserve the original text when copying, and keep a quantity together
// whenever the available width can accommodate it.
export function MessageText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let start = 0;
  for (const { index, 0: amount } of quantitySpans(text)) {
    let end = index + amount.length;
    // Keep closing punctuation off the next line on narrow phones.
    if (/[，。、！？；：,.!?;:）)]/u.test(text.charAt(end))) end++;
    parts.push(text.slice(start, index), <span key={index} className="oni-message-quantity">{text.slice(index, end)}</span>);
    start = end;
  }
  return <span>{parts}{text.slice(start)}</span>;
}

export type MessageTone = 'notice' | 'warning';

/** The symbol and wording carry the distinction even without colour. */
export function MessageMark({ tone }: { tone: MessageTone }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="oni-message-mark"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {tone === 'warning' ? (
        <>
          <path d="M12 3.25 21.5 20.25h-19Z" />
          <path d="M12 9v5m0 3h.01" strokeWidth="2.3" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5m0-9h.01" strokeWidth="2.2" />
        </>
      )}
    </svg>
  );
}

export function MessageToggle({ tone, title, open, onToggle, label }: {
  tone: MessageTone;
  title: string;
  open: boolean;
  onToggle: () => void;
  label?: string;
}) {
  // Expanding the last item in a long, scrolled list replaces that list
  // with the issue. Keep the heading in view in both directions.
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    const el = button.current;
    if (open) {
      const hint = el?.closest<HTMLElement>('.oni-canvas-hint');
      if (hint) hint.scrollTop = 0;
    } else if (wasOpen.current) {
      el?.scrollIntoView({ block: 'nearest' });
    }
    wasOpen.current = open;
  }, [open]);

  return (
    <h2 className="oni-message-heading" aria-label={title}>
      <button ref={button} type="button" className="oni-message-toggle" data-message-toggle={tone}
        aria-label={label ? `${title} · ${label}` : undefined}
        aria-expanded={open} onClick={onToggle}>
        <MessageMark tone={tone} />
        <MessageText text={title} />
      </button>
    </h2>
  );
}
