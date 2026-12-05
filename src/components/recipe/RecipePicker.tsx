import type { ReactNode } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RecipeCard, type RecipeCardAction, type RecipeCardProps } from './RecipeCard';
import { TextField } from '../detail/primitives';

export type RecipePickerMode = 'ordered-multi' | 'single';

export type RecipePickerItem = Omit<RecipeCardProps, 'active' | 'clickable' | 'actions' | 'onClick' | 'orderIndex' | 'clickLabel'> & {
  id: string;
  groupId?: string;
  searchText?: string;
};

export type RecipePickerGroup = {
  id: string;
  label: string;
  defaultOpen?: boolean;
};

export function visibleRecipePickerGroups(
  items: Array<{ groupId?: string }>,
  groups: RecipePickerGroup[],
): RecipePickerGroup[] {
  const configuredIds = new Set(groups.map((group) => group.id));
  // 分组是展示增强，不能因为元数据缺失而吞掉配方；不完整时安全降级为平铺。
  if (items.some((item) => !item.groupId || !configuredIds.has(item.groupId))) return [];
  const visibleIds = new Set(items.map((item) => item.groupId));
  return groups.filter((group) => visibleIds.has(group.id));
}

export function shouldGroupRecipePickerItems(
  items: Array<{ groupId?: string }>,
  groups: RecipePickerGroup[],
): boolean {
  return visibleRecipePickerGroups(items, groups).length > 1;
}

export type RecipePickerProps = {
  title?: ReactNode;
  summary?: ReactNode;
  hint?: ReactNode;
  items: RecipePickerItem[];
  selectedIds: string[];
  mode: RecipePickerMode;
  minSelected?: number;
  showToggle?: boolean;
  className?: string;
  listClassName?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  groups?: RecipePickerGroup[];
  onAdd?: (id: string) => void;
  onSelect?: (id: string) => void;
  onRemove?: (id: string) => void;
  onReorder?: (ids: string[]) => void;
};

export function RecipePicker({
  title,
  summary,
  hint,
  items,
  selectedIds,
  mode,
  minSelected = 0,
  showToggle = true,
  className = '',
  listClassName = 'flex flex-col gap-2',
  searchable = false,
  searchPlaceholder,
  groups = [],
  onAdd,
  onSelect,
  onRemove,
  onReorder,
}: RecipePickerProps) {
  const { t, i18n } = useTranslation('detail');
  const shownSearchPlaceholder = searchPlaceholder ?? t('recipePicker.searchPlaceholder');
  const [viewAll, setViewAll] = useState(false);
  const [query, setQuery] = useState('');
  const [openGroups, setOpenGroups] = useState<Set<string>>(
    () => new Set(groups.filter((group) => group.defaultOpen).map((group) => group.id)),
  );
  const byId = new Map(items.map((item) => [item.id, item]));
  const selected = selectedIds.filter((id) => byId.has(id));
  const active = new Set(selected);
  const selectedItems = selected.map((id) => byId.get(id)).filter((item): item is RecipePickerItem => !!item);
  const normalizedQuery = query.trim().toLocaleLowerCase(i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN');
  const effectiveViewAll = viewAll || selected.length === 0 || normalizedQuery.length > 0;
  const unfiltered = effectiveViewAll
    ? [...selectedItems, ...items.filter((item) => !active.has(item.id))]
    : selectedItems;
  const shown = normalizedQuery
    ? unfiltered.filter((item) => `${item.title} ${item.id} ${item.searchText ?? ''}`.toLocaleLowerCase('zh-CN').includes(normalizedQuery))
    : unfiltered;
  const canToggle = showToggle && items.length > 1;
  const visibleGroups = visibleRecipePickerGroups(shown, groups);
  // 只有一个有效分类时，额外的折叠层没有导航价值，还可能藏住唯一的候选配方。
  const showGroups = shouldGroupRecipePickerItems(shown, groups) && effectiveViewAll;
  const move = (id: string, dir: -1 | 1) => {
    if (!onReorder) return;
    const idx = selected.indexOf(id);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= selected.length) return;
    const next = [...selected];
    [next[idx], next[nextIdx]] = [next[nextIdx], next[idx]];
    onReorder(next);
  };

  const actionsFor = (item: RecipePickerItem, selectedIndex: number): RecipeCardAction[] => {
    const isSelected = selectedIndex >= 0;
    if (isSelected) {
      const actions: RecipeCardAction[] = [];
      if (mode === 'ordered-multi' && selected.length > 1) {
        actions.push(
          { label: t('recipePicker.moveUp'), title: t('recipePicker.moveUp'), disabled: selectedIndex === 0, onClick: () => move(item.id, -1) },
          { label: t('recipePicker.moveDown'), title: t('recipePicker.moveDown'), disabled: selectedIndex === selected.length - 1, onClick: () => move(item.id, 1) },
        );
      }
      if (onRemove) {
        actions.push({
          label: t('recipePicker.remove'),
          title: selected.length <= minSelected ? t('recipePicker.minimumItems', { count: minSelected }) : t('recipePicker.remove'),
          disabled: selected.length <= minSelected,
          onClick: () => onRemove(item.id),
        });
      }
      return actions;
    }
    // 未选卡片本身就是唯一的“选择/添加”操作。保持整卡可点击，避免同一卡片里
    // 再放一个重复按钮；RecipeCard 会提供标准 button 与键盘语义。
    return [];
  };

  const renderItem = (item: RecipePickerItem) => {
    const selectedIndex = selected.indexOf(item.id);
    const isSelected = selectedIndex >= 0;
    const showOrder = mode === 'ordered-multi' && isSelected && selected.length > 1;
    const clickAction = isSelected ? undefined : mode === 'single' ? onSelect : onAdd;
    return (
      <RecipeCard
        key={item.id}
        {...item}
        active={isSelected}
        clickable={!!clickAction}
        orderIndex={showOrder ? selectedIndex + 1 : undefined}
        actions={actionsFor(item, selectedIndex)}
        onClick={clickAction ? () => clickAction(item.id) : undefined}
        clickLabel={clickAction ? t(mode === 'single' ? 'recipePicker.selectRecipe' : 'recipePicker.addRecipe', { title: item.title }) : undefined}
      />
    );
  };

  const toggleGroup = (id: string) => {
    if (normalizedQuery) return;
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className={className}>
      {(title || summary || canToggle) && (
        <div className="mb-2 flex min-h-8 items-center gap-2">
          {title && (
            <div className="min-w-0 truncate text-[13px] font-bold text-ink">{title}</div>
          )}
          {summary && <span className="min-w-0 truncate text-[11px] text-ink-soft">{summary}</span>}
          {canToggle && (
            <div className="ml-auto flex shrink-0 items-center gap-3 text-[11px] font-semibold" aria-label={t('recipePicker.displayScope')}>
              {[{ v: false, label: t('recipePicker.selected') }, { v: true, label: t('recipePicker.all') }].map((o) => (
                <button
                  key={String(o.v)}
                  type="button"
                  aria-pressed={effectiveViewAll === o.v}
                  onClick={() => { setViewAll(o.v); if (!o.v) setQuery(''); }}
                  className={`min-h-8 transition focus-visible:outline-none focus-visible:underline ${effectiveViewAll === o.v ? 'text-codex-maroon' : 'text-ink-soft/50 hover:text-ink-soft'}`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {hint && <div className="mb-2 text-[11px] leading-snug text-ink-soft">{hint}</div>}
      {searchable && (
        <div className="mb-2">
          <TextField
            type="search"
            value={query}
            onChange={(event) => { setQuery(event.target.value); if (event.target.value) setViewAll(true); }}
            placeholder={shownSearchPlaceholder}
            className="h-10 w-full px-3 text-xs text-ink placeholder:text-ink-soft/45"
          />
        </div>
      )}
      {shown.length === 0 ? (
        <div className="px-2 py-5 text-center text-xs text-ink-soft">{t('recipePicker.noMatches')}</div>
      ) : showGroups ? (
        <div className="flex flex-col gap-2">
          {visibleGroups.map((group) => {
            const groupItems = shown.filter((item) => item.groupId === group.id);
            if (groupItems.length === 0) return null;
            const selectedCount = groupItems.filter((item) => active.has(item.id)).length;
            const open = normalizedQuery.length > 0 || openGroups.has(group.id);
            return (
              <section key={group.id}>
                <button type="button" onClick={() => toggleGroup(group.id)}
                  aria-expanded={open}
                  className="flex min-h-9 w-full items-center gap-1.5 text-left text-xs font-bold text-ink transition hover:text-codex-maroon focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-codex-maroon/35">
                  <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center text-ink-soft transition-transform ${open ? 'rotate-90' : ''}`}>
                    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none">
                      <path d="m6 3.5 4.5 4.5L6 12.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <span>{group.label}</span>
                  <span className="font-bold text-ink">({groupItems.length})</span>
                  {selectedCount > 0 && <span className="ml-auto text-[11px] font-semibold text-codex-maroon">{t('recipePicker.selectedCount', { count: selectedCount })}</span>}
                </button>
                {open && <div className={`${listClassName} mt-1`}>{groupItems.map(renderItem)}</div>}
              </section>
            );
          })}
        </div>
      ) : (
        <div className={listClassName}>{shown.map(renderItem)}</div>
      )}
    </div>
  );
}
