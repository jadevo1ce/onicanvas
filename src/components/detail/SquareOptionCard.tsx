import { presentQuantityText } from '../../units/presentation';
import type {
  ButtonHTMLAttributes,
  DragEventHandler,
  HTMLAttributes,
  KeyboardEvent,
  ReactNode,
  Ref,
} from 'react';
import { useTranslation } from 'react-i18next';

type MoveDirection = 'previous' | 'next';

export type SquareOptionCardProps = {
  icon?: ReactNode;
  iconSrc?: string;
  iconAlt?: string;
  title: ReactNode;
  detail?: ReactNode;
  badge?: ReactNode;
  footer?: ReactNode;
  selected?: boolean;
  expanded?: boolean;
  muted?: boolean;
  disabled?: boolean;
  draggable?: boolean;
  actionLabel?: string;
  removeLabel?: string;
  movePreviousLabel?: string;
  moveNextLabel?: string;
  canMovePrevious?: boolean;
  canMoveNext?: boolean;
  onActivate?: () => void;
  onRemove?: () => void;
  onMovePrevious?: () => void;
  onMoveNext?: () => void;
  onDragStart?: DragEventHandler<HTMLDivElement>;
  onDragOver?: DragEventHandler<HTMLDivElement>;
  onDrop?: DragEventHandler<HTMLDivElement>;
  onDragEnd?: DragEventHandler<HTMLDivElement>;
  className?: string;
  iconClassName?: string;
  titleClassName?: string;
  detailClassName?: string;
  rootProps?: Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'className' | 'draggable'>;
  buttonProps?: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className' | 'disabled' | 'onClick'>;
  buttonRef?: Ref<HTMLButtonElement>;
};

/**
 * 详情面板的标准方形选项卡。
 *
 * 卡面只负责状态与排版；激活、移除和排序各自是独立按钮，避免在可点击卡片内
 * 嵌套按钮。排序除了原生拖拽，还提供键盘/触摸均可操作的前移、后移按钮。
 */
export function SquareOptionCard({
  icon,
  iconSrc,
  iconAlt = '',
  title,
  detail,
  badge,
  footer,
  selected = false,
  expanded = false,
  muted = false,
  disabled = false,
  draggable = false,
  actionLabel,
  removeLabel,
  movePreviousLabel,
  moveNextLabel,
  canMovePrevious = false,
  canMoveNext = false,
  onActivate,
  onRemove,
  onMovePrevious,
  onMoveNext,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  className = '',
  iconClassName = '',
  titleClassName = '',
  detailClassName = '',
  rootProps,
  buttonProps,
  buttonRef,
}: SquareOptionCardProps) {
  const { t } = useTranslation('detail');
  const previousLabel = movePreviousLabel ?? t('common.movePrevious');
  const nextLabel = moveNextLabel ?? t('common.moveNext');
  const canReorder = !!onMovePrevious || !!onMoveNext;
  const handleMoveKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!event.altKey) return;
    const direction: MoveDirection | null = event.key === 'ArrowLeft'
      ? 'previous'
      : event.key === 'ArrowRight' ? 'next' : null;
    if (!direction) return;
    const handler = direction === 'previous' ? onMovePrevious : onMoveNext;
    const allowed = direction === 'previous' ? canMovePrevious : canMoveNext;
    if (!handler || !allowed) return;
    event.preventDefault();
    handler();
  };

  const content = (
    <>
      {icon ?? (iconSrc ? (
        <img
          src={iconSrc}
          alt={iconAlt}
          draggable={false}
          className={`oni-icon h-11 w-11 shrink-0 object-contain ${selected ? 'lit' : ''} ${iconClassName}`.trim()}
          onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }}
        />
      ) : null)}
      <span className={`line-clamp-2 w-full text-[11px] font-bold leading-tight text-ink ${titleClassName}`.trim()}>
        {title}
      </span>
      {detail != null && (
        <span className={`w-full text-[9px] leading-tight text-ink-soft ${detailClassName}`.trim()}>
          {typeof detail === 'string' ? presentQuantityText(detail) : detail}
        </span>
      )}
    </>
  );

  return (
    <div
      {...rootProps}
      draggable={draggable && !disabled}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      aria-disabled={disabled || undefined}
      className={`oni-plan-tile oni-square-card relative aspect-square select-none overflow-hidden text-center ${selected ? 'on is-selected' : ''} ${expanded ? 'is-expanded' : ''} ${muted ? 'is-muted' : ''} ${disabled ? 'is-disabled' : ''} ${draggable && !disabled ? 'is-draggable' : ''} ${className}`.trim()}
    >
      {badge != null && <span className="oni-square-card__badge">{badge}</span>}
      {onActivate ? (
        <button
          {...buttonProps}
          ref={buttonRef}
          type="button"
          disabled={disabled}
          onClick={onActivate}
          onKeyDown={(event) => {
            buttonProps?.onKeyDown?.(event);
            if (!event.defaultPrevented) handleMoveKey(event);
          }}
          aria-pressed={buttonProps?.['aria-pressed'] ?? (selected || undefined)}
          aria-expanded={expanded || buttonProps?.['aria-expanded']}
          aria-label={actionLabel ?? buttonProps?.['aria-label']}
          className="oni-square-card__content"
        >
          {content}
        </button>
      ) : (
        <div className="oni-square-card__content">{content}</div>
      )}

      {footer != null && <div className="oni-square-card__footer">{footer}</div>}

      {onRemove && (
        <button
          type="button"
          disabled={disabled}
          onClick={(event) => { event.stopPropagation(); onRemove(); }}
          className="oni-square-card__remove"
          aria-label={removeLabel ?? t('common.remove')}
          title={removeLabel ?? t('common.remove')}
        >
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
            <path d="m4 4 8 8m0-8-8 8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </button>
      )}

      {canReorder && (
        <div className="oni-square-card__reorder" aria-label={t('squarePicker.reorder')}>
          <button type="button" disabled={disabled || !canMovePrevious} onClick={onMovePrevious}
            aria-label={previousLabel} title={previousLabel}>
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
              <path d="m9.5 3.5-4.5 4.5 4.5 4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button type="button" disabled={disabled || !canMoveNext} onClick={onMoveNext}
            aria-label={nextLabel} title={nextLabel}>
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
              <path d="m6.5 3.5 4.5 4.5-4.5 4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}

export function SquareCardGrid({ children, className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...props} className={`oni-square-card-grid grid grid-cols-3 gap-2 ${className}`.trim()}>
      {children}
    </div>
  );
}

export function SquareAddCard({ label, expanded, onClick, icon = 'add', className = '' }: {
  label: string;
  expanded?: boolean;
  onClick: () => void;
  icon?: 'add' | 'replace';
  className?: string;
}) {
  return (
    <button type="button" onClick={onClick} aria-expanded={expanded}
      className={`oni-plan-tile oni-square-add-card aspect-square ${className}`.trim()}>
      {icon === 'replace' ? (
        <svg viewBox="0 0 48 48" className="h-12 w-12" fill="none" aria-hidden="true">
          <path d="M9 16h26m0 0-7-7m7 7-7 7M39 32H13m0 0 7-7m-7 7 7 7"
            stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <span className="text-4xl font-light leading-none" aria-hidden="true">＋</span>
      )}
      <span className="text-[11px] font-bold">{label}</span>
    </button>
  );
}
