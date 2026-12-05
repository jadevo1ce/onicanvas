import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TextField } from './primitives';
import { SquareAddCard, SquareCardGrid, SquareOptionCard } from './SquareOptionCard';

export type SquareCardPickerItem = {
  id: string;
  title: string;
  iconSrc: string;
  detail?: string;
  selectedDetail?: string;
  candidateDetail?: string;
  searchText?: string;
};

export function SquareCardPicker({
  title,
  items,
  selectedIds,
  mode,
  minSelected = 0,
  maxSelected,
  addLabel,
  addIcon = 'add',
  searchPlaceholder,
  countNoun,
  muted = false,
  activeId,
  onActivate,
  onChange,
}: {
  title: string;
  items: SquareCardPickerItem[];
  selectedIds: string[];
  mode: 'single' | 'multi' | 'ordered-multi';
  minSelected?: number;
  maxSelected?: number;
  addLabel: string;
  addIcon?: 'add' | 'replace';
  searchPlaceholder: string;
  countNoun?: string;
  muted?: boolean;
  activeId?: string;
  onActivate?: (id: string) => void;
  onChange: (ids: string[]) => void;
}) {
  const { t, i18n } = useTranslation('detail');
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const selected = selectedIds.filter((id) => byId.has(id));
  const shownCount = countNoun ? `${selected.length} ${countNoun}` : t('common.itemCount', { count: selected.length });
  const searchLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const normalizedQuery = query.trim().toLocaleLowerCase(searchLocale);
  const candidates = items.filter((item) => (
    !selected.includes(item.id)
    && (!normalizedQuery || `${item.title} ${item.id} ${item.searchText ?? ''}`.toLocaleLowerCase(searchLocale).includes(normalizedQuery))
  ));
  const canAdd = items.length > selected.length && (
    mode === 'single' || maxSelected == null || selected.length < maxSelected
  );
  const remove = (id: string) => {
    if (selected.length <= minSelected) return;
    onChange(selected.filter((selectedId) => selectedId !== id));
  };
  const choose = (id: string) => {
    if (mode === 'single') {
      onChange([id]);
      onActivate?.(id);
      setAdding(false);
      setQuery('');
      return;
    }
    if (maxSelected != null && selected.length >= maxSelected) return;
    onChange([...selected, id]);
    onActivate?.(id);
  };
  const reorder = (sourceId: string, targetId: string) => {
    if (mode !== 'ordered-multi' || sourceId === targetId) return;
    const sourceIndex = selected.indexOf(sourceId);
    const targetIndex = selected.indexOf(targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const next = [...selected];
    const [moved] = next.splice(sourceIndex, 1);
    if (!moved) return;
    next.splice(targetIndex, 0, moved);
    onChange(next);
  };
  const move = (id: string, offset: -1 | 1) => {
    const index = selected.indexOf(id);
    const target = selected[index + offset];
    if (index < 0 || !target) return;
    reorder(id, target);
  };

  return (
    <section className="flex flex-col gap-2.5" data-square-card-picker={title}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-xs font-bold text-ink">{title}</h3>
        <span className="text-[11px] text-ink-soft">{shownCount}</span>
      </div>
      <SquareCardGrid className="grid grid-cols-3 gap-2" aria-label={t('squarePicker.selectedAria', { title })}>
        {selected.map((id, index) => {
          const item = byId.get(id);
          if (!item) return null;
          const draggable = mode === 'ordered-multi' && selected.length > 1;
          const isDragged = draggedId === id;
          const isDropTarget = dropTargetId === id && draggedId !== id;
          const isActive = activeId === id;
          return (
            <SquareOptionCard key={id}
              iconSrc={item.iconSrc}
              title={item.title}
              detail={item.selectedDetail ?? item.detail}
              badge={mode === 'ordered-multi' && selected.length > 1 ? index + 1 : undefined}
              selected={isActive}
              muted={muted}
              draggable={draggable}
              actionLabel={onActivate ? t('squarePicker.configure', { title: item.title }) : undefined}
              onActivate={onActivate ? () => onActivate(id) : undefined}
              onRemove={selected.length > minSelected ? () => remove(id) : undefined}
              removeLabel={t('squarePicker.remove', { title: item.title })}
              onMovePrevious={draggable ? () => move(id, -1) : undefined}
              onMoveNext={draggable ? () => move(id, 1) : undefined}
              canMovePrevious={index > 0}
              canMoveNext={index < selected.length - 1}
              movePreviousLabel={t('squarePicker.movePrevious', { title: item.title })}
              moveNextLabel={t('squarePicker.moveNext', { title: item.title })}
              onDragStart={(event) => {
                if (!draggable) return;
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', id);
                setDraggedId(id);
              }}
              onDragOver={(event) => {
                if (!draggable) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setDropTargetId(id);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const sourceId = draggedId ?? event.dataTransfer.getData('text/plain');
                if (sourceId) reorder(sourceId, id);
                setDraggedId(null);
                setDropTargetId(null);
              }}
              onDragEnd={() => { setDraggedId(null); setDropTargetId(null); }}
              rootProps={{
                title: draggable ? t('squarePicker.reorderHint') : undefined,
                'aria-label': mode === 'ordered-multi' ? t('squarePicker.priorityAria', { title: item.title, priority: index + 1 }) : undefined,
              }}
              className={`${isDragged ? 'is-dragged' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
            />
          );
        })}
        {canAdd && (
          <SquareAddCard label={addLabel} icon={addIcon} expanded={adding} onClick={() => setAdding((open) => !open)} />
        )}
      </SquareCardGrid>
      {adding && (
        <section className="mt-1 flex flex-col gap-2.5 pt-2" aria-label={t('squarePicker.addOptions', { label: addLabel })}>
          <div className="flex items-center gap-2">
            <TextField type="search" value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder={searchPlaceholder} autoFocus aria-label={searchPlaceholder}
              className="h-9 min-w-0 flex-1 px-3 text-xs text-ink placeholder:text-ink-soft/55" />
            <button type="button" onClick={() => { setAdding(false); setQuery(''); }}
              className="h-9 px-1 text-xs font-bold text-codex-maroon focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-codex-maroon/30">{t('squarePicker.done')}</button>
          </div>
          {candidates.length > 0 ? (
            <SquareCardGrid className="grid grid-cols-3 gap-2">
              {candidates.map((item) => (
                <SquareOptionCard key={item.id} iconSrc={item.iconSrc} title={item.title} detail={item.candidateDetail ?? item.detail}
                  actionLabel={t('squarePicker.add', { title: item.title })} onActivate={() => choose(item.id)} />
              ))}
            </SquareCardGrid>
          ) : (
            <div className="py-6 text-center text-xs text-ink-soft">{t('squarePicker.noMatches')}</div>
          )}
        </section>
      )}
    </section>
  );
}
