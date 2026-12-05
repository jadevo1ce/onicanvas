import { gameIconSrc } from '../../annotations/helpers';
import type { AnnotationTone, IconAnnotation, OrderAnnotation, StatusAnnotation } from '../../annotations/types';

const halo = { textShadow: '0 1px 3px var(--color-paper), 0 0 2px var(--color-paper)' };
const statusToneClass: Record<AnnotationTone, string> = {
  neutral: 'text-ink-soft',
  positive: 'text-success',
  negative: 'text-danger',
  warning: 'text-warning',
};

function StatusItem({ item }: { item: StatusAnnotation }) {
  const tone = item.blocking ? 'negative' : item.tone ?? 'neutral';
  return (
    <span title={item.title}
      className={`block w-fit max-w-[200px] cursor-help whitespace-normal break-words [overflow-wrap:anywhere] text-[11px] font-medium leading-tight ${statusToneClass[tone]}`} style={halo}>
      · {item.label}
    </span>
  );
}

export function hasBlockingStatus(items: readonly StatusAnnotation[]): boolean {
  return items.some((item) => item.blocking);
}

export function StatusList({ items }: { items: StatusAnnotation[] }) {
  if (items.length === 0) return null;
  const states = items.filter((item) => item.section !== 'setting');
  const settings = items.filter((item) => item.section === 'setting');
  return (
    <div className="flex flex-col gap-px">
      {states.length > 0 && (
        <div className="flex flex-col gap-px">
          {states.map((item) => <StatusItem key={item.id} item={item} />)}
        </div>
      )}
      {settings.length > 0 && (
        <div className="flex flex-col gap-px">
          {settings.map((item) => <StatusItem key={item.id} item={item} />)}
        </div>
      )}
    </div>
  );
}

function OrderStrip({ item }: { item: OrderAnnotation }) {
  if (item.items.length < 2) return null;
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center justify-start gap-x-2 gap-y-1" title={item.title}>
      {item.items.map((entry, index) => (
        <div key={entry.id} className="flex h-6 items-center gap-1 leading-none" title={`${index + 1} · ${entry.label}`}>
          {index > 0 && <span className="text-[10px] font-bold text-codex-maroon/50">&gt;</span>}
          <img src={gameIconSrc(entry.icon)} alt="" className="h-5 w-5 shrink-0 object-contain"
            onError={(event) => (event.currentTarget.style.display = 'none')} />
        </div>
      ))}
    </div>
  );
}

function IconStrip({ items }: { items: IconAnnotation[] }) {
  if (items.length === 0) return null;
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2.5 gap-y-1">
      {items.map((item) => (
        <span key={item.id} className="flex items-center gap-1" title={item.label}>
          <img src={gameIconSrc(item.icon)} alt={item.label} className="h-7 w-7 shrink-0 object-contain"
            onError={(event) => (event.currentTarget.style.display = 'none')} />
          {item.value && <span className="text-[10px] font-bold text-ink-soft" style={halo}>{item.value}</span>}
        </span>
      ))}
    </div>
  );
}

export function VisualStrip({ items }: { items: Array<IconAnnotation | OrderAnnotation> }) {
  if (items.length === 0) return null;
  const orders = items.filter((item): item is OrderAnnotation => item.kind === 'order');
  const icons = items.filter((item): item is IconAnnotation => item.kind === 'icon');
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2.5 pl-0.5">
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        {orders.map((item) => <OrderStrip key={item.id} item={item} />)}
      </div>
      {orders.length > 0 && icons.length > 0 && (
        <span aria-hidden className="h-6 w-px shrink-0 bg-divider" />
      )}
      <IconStrip items={icons} />
    </div>
  );
}
