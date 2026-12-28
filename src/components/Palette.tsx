import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store';
import { processes, groupByEntity, type EntityGroup } from '../data/processes';
import { SWEEPY_DOCK_ID } from '../data/robotEnergyModel';
import { SAP_TREE_ID } from '../data/sapTreeModel';
import { foods, iconUrl as materialIconUrl } from '../data/database';
import { SYSTEM_TEMPLATES, type SystemTemplateId } from '../data/systemTemplates';
import { isPaletteItem, isPaletteSolid } from '../data/itemCatalog';
import { localizedGameName, localizedProcessTitle, officialGameName, type GameCatalogDomain } from '../i18n/game';
import type { SupportedLocale } from '../i18n';
import { CATS, type CatKey } from './CategoryBar';
import { glass } from './detail/chrome';
import { SpacedOutMark } from './rocket/SpacedOutMark';

type DragKind = 'material' | 'process' | 'system';
type SystemSource = 'builtin' | 'user';

// 元素三态走物质库，建筑/动物/植物/复制人走过程库
const PROC_CATS = new Set<CatKey>(['building', 'critter', 'plant', 'duplicant', 'geyser', 'rocket']);

// 过程类瓦片 = 一个实体（含其多个配方）；物质类瓦片无 group
type PItem = {
  id: string;
  category: CatKey;
  name: string;
  nameEn?: string;
  iconUrl: string;
  drag: DragKind;
  group?: EntityGroup;
  systemSource?: SystemSource;
  searchNames?: readonly string[];
};

const PALETTE_GAME_DOMAIN: Partial<Record<CatKey, GameCatalogDomain>> = {
  building: 'recipes',
  solid: 'materials',
  liquid: 'materials',
  gas: 'materials',
  critter: 'critters',
  plant: 'plants',
  food: 'foods',
  duplicant: 'duplicants',
  geyser: 'geysers',
  rocket: 'recipes',
};

// 玩家常用的机器人名称和 52B 写法只用于检索，保留目录原名和现有配方。
const processSearchAliases = new Map<string, readonly string[]>([
  [SWEEPY_DOCK_ID, ['扫扫机']],
  [SAP_TREE_ID, ['实验体52B', '实验体 52B', '试验体 52B']],
]);

export function localizePaletteItem(it: PItem, cat: CatKey, locale: SupportedLocale): PItem {
  if (it.systemSource === 'user') return it;
  if (cat === 'system') {
    const safeExistingEnglish = it.nameEn && it.nameEn !== it.id ? it.nameEn : null;
    return {
      ...it,
      name: locale === 'en' ? safeExistingEnglish ?? it.name : it.name,
      searchNames: [it.name, safeExistingEnglish].filter((value): value is string => !!value),
    };
  }
  if (it.group) {
    const representative = it.group.recipes[0];
    const localizedName = localizedProcessTitle(representative, it.name, { locale });
    const englishName = localizedProcessTitle(representative, it.name, { locale: 'en' });
    return {
      ...it,
      name: localizedName,
      nameEn: englishName !== it.name ? englishName : it.nameEn,
      searchNames: [it.name, it.nameEn, localizedName, englishName, ...(processSearchAliases.get(it.group.entityId) ?? [])]
        .filter((value): value is string => !!value),
    };
  }
  const domain = PALETTE_GAME_DOMAIN[cat];
  const officialZh = officialGameName(it.id, { domain, locale: 'zh-CN' });
  const officialEn = officialGameName(it.id, { domain, locale: 'en' });
  const safeExistingEnglish = it.nameEn && it.nameEn !== it.id ? it.nameEn : null;
  const localizedName = localizedGameName(it.id, it.name, {
    domain,
    locale,
    existingEnglish: safeExistingEnglish,
  });
  return {
    ...it,
    name: localizedName,
    nameEn: officialEn ?? safeExistingEnglish ?? undefined,
    searchNames: [it.name, it.nameEn, officialZh, officialEn, safeExistingEnglish]
      .filter((value): value is string => !!value),
  };
}

const GridIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    <rect x="1" y="1" width="6" height="6" rx="1.2" /><rect x="9" y="1" width="6" height="6" rx="1.2" />
    <rect x="1" y="9" width="6" height="6" rx="1.2" /><rect x="9" y="9" width="6" height="6" rx="1.2" />
  </svg>
);
const ListIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    <rect x="1" y="2.4" width="14" height="2.4" rx="1.2" /><rect x="1" y="6.8" width="14" height="2.4" rx="1.2" /><rect x="1" y="11.2" width="14" height="2.4" rx="1.2" />
  </svg>
);
const SearchIcon = () => (
  <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="h-8 w-8 shrink-0 text-ink-soft" aria-hidden>
    <circle cx="13" cy="13" r="8" /><path d="m19 19 8 8" />
  </svg>
);
const catIcon = (c: (typeof CATS)[number]) => `/oni-icons/ui/cat/${c.key}.png`;

/** 拖拽放置：DataTransfer 载荷（mime 见 DND_MIME）。过程拖的是实体代表配方(定身份)+entityId，物质拖物质 id。 */
export const DND_MIME = 'application/oni-node';
export type DndPayload =
  | { kind: 'process'; id: string; entityId: string }
  | { kind: 'material'; id: string }
  | { kind: 'system'; source: 'builtin'; id: SystemTemplateId }
  | { kind: 'system'; source: 'user'; id: string };

export type PlacementSelection = {
  payload: DndPayload;
  name: string;
  iconUrl: string;
};

const payloadForItem = (it: PItem): DndPayload => (
  it.drag === 'material'
    ? { kind: 'material', id: it.id }
    : it.drag === 'system'
      ? it.systemSource === 'user'
        ? { kind: 'system', source: 'user', id: it.id }
        : { kind: 'system', source: 'builtin', id: it.id as SystemTemplateId }
      : { kind: 'process', id: it.group!.recipes[0].id, entityId: it.group!.entityId }
);

export function Palette({ cat, setCat, mobile, onClose, onPlace }: {
  cat: CatKey;
  setCat: (cat: CatKey) => void;
  mobile: boolean;
  onClose?: () => void;
  onPlace: (selection: PlacementSelection) => void;
}) {
  const { t, i18n } = useTranslation('canvas');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const library = useStore((s) => s.library);
  const userSystemTemplates = useStore((s) => s.userSystemTemplates);
  const deleteUserSystemTemplate = useStore((s) => s.deleteUserSystemTemplate);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [mobileLevel, setMobileLevel] = useState<'categories' | 'items'>('categories');
  const [itemsScrolled, setItemsScrolled] = useState(false);
  const itemsScrollRef = useRef<HTMLDivElement>(null);
  const itemPointer = useRef({ type: 'mouse', startX: 0, startY: 0, moved: false });

  // 切换分类（来自外部浮动分类栏）时清空搜索
  useEffect(() => setQuery(''), [cat]);

  // 分类、层级、视图或筛选条件变化后从列表顶部重新开始，固定区分隔线也同步复位。
  useEffect(() => {
    if (itemsScrollRef.current) itemsScrollRef.current.scrollTop = 0;
    setItemsScrolled(false);
  }, [cat, mobileLevel, query, view]);

  const active = CATS.find((c) => c.key === cat)!;
  const activeLabel = t(`categories.${active.key}`);

  // 目录与翻译只在数据或语言变化时重建；输入关键词不再受当前分类限制。
  const base: PItem[] = useMemo(() => {
    const categoryItems = (cat: CatKey): Omit<PItem, 'category'>[] => {
      // 食物 = 数据库食物实体（67 种），当物质节点
      if (cat === 'food') {
        return (foods as { id: string; name: string; nameEn?: string }[])
          .map((f) => ({ id: f.id, name: f.name, nameEn: f.nameEn, iconUrl: `/oni-icons/${f.id}.png`, drag: 'material' as const }));
      }
      if (cat === 'system') {
        const userItems = [...userSystemTemplates]
          .sort((a, b) => b.createdAt - a.createdAt)
          .map((template) => ({
            id: template.id,
            name: template.name,
            iconUrl: template.iconUrl,
            drag: 'system' as const,
            systemSource: 'user' as const,
          }));
        const builtinItems = SYSTEM_TEMPLATES.map((template) => ({
          id: template.id,
          name: template.name,
          nameEn: template.nameEn,
          iconUrl: template.iconUrl,
          drag: 'system' as const,
          systemSource: 'builtin' as const,
        }));
        return [...userItems, ...builtinItems];
      }
      if (cat === 'item') {
        return Object.values(library.materials)
          .filter(isPaletteItem)
          .sort((a, b) => a.name.localeCompare(b.name, 'zh') || a.id.localeCompare(b.id))
          .map((m) => ({ id: m.id, name: m.name, nameEn: m.nameEn, iconUrl: materialIconUrl(m.id), drag: 'material' as const }));
      }
      if (PROC_CATS.has(cat)) {
        // 按实体分组：一个霸王鹦 / 一个脱水机（点开后再选配方），而不是一条一条配方
        return groupByEntity(processes.filter((p) => (p.paletteKind ?? p.kind) === cat))
          .map((g) => ({ id: g.entityId, name: g.entityName, iconUrl: g.iconUrl, drag: 'process' as const, group: g }));
      }
      return Object.values(library.materials)
        .filter((m) => (cat === 'solid' ? isPaletteSolid(m) : m.category === cat))
        .map((m) => ({ id: m.id, name: m.name, nameEn: m.nameEn, iconUrl: materialIconUrl(m.id), drag: 'material' as const }));
    };
    return CATS.flatMap(({ key }) => categoryItems(key)
      .map((item) => localizePaletteItem({ ...item, category: key }, key, locale)));
  }, [library, userSystemTemplates, locale]);

  const q = query.trim().toLowerCase();
  const searching = q.length > 0;
  const items = useMemo(() => {
    if (!q) return base.filter((item) => item.category === cat);
    const seen = new Set<string>();
    return base.filter((item) => (
      item.name.toLowerCase().includes(q)
      || item.id.toLowerCase().includes(q)
      || (item.nameEn?.toLowerCase().includes(q) ?? false)
      || item.searchNames?.some((name) => name.toLowerCase().includes(q))
    )).filter((item) => {
      // 同一物质可能出现在多个目录，只展示一次；不同种类／来源仍可分别放置。
      const key = `${item.systemSource ?? item.drag}:${item.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a, b) => {
      const exact = (item: PItem) => [item.name, item.id, item.nameEn, ...(item.searchNames ?? [])]
        .some((name) => name?.toLowerCase() === q);
      return Number(exact(b)) - Number(exact(a));
    });
  }, [base, cat, q]);

  // 拖拽放置：拖瓦片到画布松手即放（Canvas 的 onDrop 读载荷建节点）。驱动节点放下是**裸节点**,配方在详情里再选。
  const onDragStart = (e: React.DragEvent, it: PItem) => {
    const payload = payloadForItem(it); // 过程 id=实体代表配方(定身份)
    e.dataTransfer.setData(DND_MIME, JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'copy';
    // 拖拽影像只用图标(透明底 PNG)：否则浏览器会把整张瓦片(含白卡底)截进 ghost，
    // 抓取点落在卡片留白上时尤其明显。图标加载失败(naturalWidth=0)时退回默认。
    const icon = e.currentTarget.querySelector('img');
    if (icon && icon.complete && icon.naturalWidth > 0) {
      // 统一拖拽影像 = 56px 图标(与方格模式一致),不随列表/方格里图标实际大小变(列表图标小,直接用会糊小)。
      const ghost = icon.cloneNode(true) as HTMLImageElement;
      ghost.style.cssText = 'position:fixed; top:-1000px; left:-1000px; width:56px; height:56px; object-fit:contain; pointer-events:none;';
      document.body.appendChild(ghost);
      e.dataTransfer.setDragImage(ghost, 28, 28);
      setTimeout(() => ghost.remove(), 0);
    }
  };

  // 大屏触摸设备仍使用桌面布局，但原生 HTML 拖放在触屏上并不可靠。
  // 鼠标维持拖拽；手指、触控笔或键盘激活卡片时，进入一次性点击画布放置。
  const onItemPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    itemPointer.current = { type: event.pointerType, startX: event.clientX, startY: event.clientY, moved: false };
    if (event.pointerType !== 'mouse') event.currentTarget.draggable = false;
  };
  const onItemPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const pointer = itemPointer.current;
    if (pointer.type === 'mouse' || pointer.moved) return;
    if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) >= 8) pointer.moved = true;
  };
  const onItemPointerEnd = (event: React.PointerEvent<HTMLButtonElement>) => {
    event.currentTarget.draggable = true;
  };
  const onItemPointerCancel = (event: React.PointerEvent<HTMLButtonElement>) => {
    itemPointer.current.moved = true;
    event.currentTarget.draggable = true;
  };
  const onItemActivate = (event: React.MouseEvent<HTMLButtonElement>, it: PItem) => {
    const keyboardActivation = event.detail === 0;
    if (!keyboardActivation && (itemPointer.current.type === 'mouse' || itemPointer.current.moved)) return;
    onPlace({ payload: payloadForItem(it), name: it.name, iconUrl: it.iconUrl });
  };

  const onItemsScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const nextScrolled = event.currentTarget.scrollTop > 0;
    setItemsScrolled((current) => current === nextScrolled ? current : nextScrolled);
  };

  const removeUserSystem = (templateId: string, name: string) => {
    if (window.confirm(t('palette.removeCustomSystemConfirm', { name }))) {
      deleteUserSystemTemplate(templateId);
    }
  };

  if (mobile) {
    const showingItems = mobileLevel === 'items' || searching;
    const chooseCategory = (next: CatKey) => {
      setCat(next);
      setQuery('');
      setMobileLevel('items');
    };
    const chooseItem = (it: PItem) => {
      onPlace({ payload: payloadForItem(it), name: it.name, iconUrl: it.iconUrl });
    };

    return (
      <section className="oni-mobile-page relative" aria-label={searching ? t('palette.searchTitle') : mobileLevel === 'categories' ? t('palette.add') : t('palette.addCategory', { category: activeLabel })}>
        {/* 与桌面节点面板一致：固定控制区初始无边界，列表滚动后才显示底部分隔阴影。 */}
        <div className={`oni-mobile-palette-controls relative z-10 shrink-0 transition-shadow ${itemsScrolled ? 'shadow-[inset_0_-1px_0_var(--color-divider)]' : ''}`}>
          <header className="oni-mobile-page-header">
            {showingItems ? (
              <button type="button" onClick={() => { setQuery(''); if (!searching) setMobileLevel('categories'); }} className="oni-mobile-back" aria-label={t(searching ? 'palette.clearSearch' : 'palette.backToCategories')}>←</button>
            ) : <span className="h-11 w-11" aria-hidden />}
            <div className="min-w-0 flex-1 text-center">
              <div className="text-[17px] font-bold text-ink">{searching ? t('palette.searchTitle') : mobileLevel === 'categories' ? t('palette.add') : activeLabel}</div>
              {showingItems && <div className="text-[10px] font-semibold text-ink-soft">{t('palette.itemCount', { count: items.length })}</div>}
            </div>
            <span className="h-11 w-11" aria-hidden />
          </header>

          <div className="px-4 py-3">
            <div className="relative">
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('palette.searchAll')} aria-label={t('palette.searchAll')}
                className="h-11 w-full border border-border bg-control px-3 pr-10 text-[14px] text-fg outline-none placeholder:text-fg-subtle focus:border-accent focus:ring-2 focus:ring-focus-ring/25" />
              {query && (
                <button type="button" onClick={() => setQuery('')} className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center text-ink-soft" aria-label={t('palette.clearSearch')}>✕</button>
              )}
            </div>
          </div>
        </div>

        {!showingItems ? (
          <div ref={itemsScrollRef} onScroll={onItemsScroll} className="oni-mobile-add-grid oni-scroll flex-1 overflow-y-auto px-3 pb-28 pt-5">
            {CATS.map((category) => (
              <button key={category.key} type="button" onClick={() => chooseCategory(category.key)}
                className="oni-mobile-category-card oni-mobile-add-tile flex flex-col items-center justify-center gap-2 px-2 py-3">
                <img src={catIcon(category)} alt="" className="h-14 w-14 object-contain drop-shadow-sm" />
                <span className="line-clamp-2 w-full text-center text-[13px] font-bold leading-tight text-ink">{t(`categories.${category.key}`)}</span>
              </button>
            ))}
          </div>
        ) : (
          <div ref={itemsScrollRef} onScroll={onItemsScroll} className="oni-mobile-add-grid oni-scroll flex-1 overflow-y-auto px-3 pb-28 pt-3">
            {items.map((it) => (
              <button key={`${it.systemSource ?? it.drag}:${it.id}`} type="button" onClick={() => chooseItem(it)}
                className={`oni-mobile-add-tile oni-plan-tile relative flex flex-col items-center justify-center overflow-hidden px-1.5 ${searching ? 'gap-0.5 py-1.5' : 'gap-1.5 py-2'}`}
                aria-label={t('palette.selectAndReturnToCanvas', { name: it.name })}>
                <img src={it.iconUrl} alt="" className={`${searching ? 'h-10 w-10 max-[360px]:h-8 max-[360px]:w-8' : 'h-14 w-14'} shrink-0 object-contain drop-shadow-sm`}
                  onError={(event) => (event.currentTarget.style.visibility = 'hidden')} />
                <span className="line-clamp-2 w-full shrink-0 text-center text-[11px] font-semibold leading-tight text-ink">{it.name}</span>
                {searching && <span className="shrink-0 text-[9px] leading-tight text-ink-soft">{t(`categories.${it.category}`)}</span>}
                {it.systemSource === 'builtin' && <span className="absolute left-1 top-1 bg-black/[0.055] px-1 py-0.5 text-[9px] font-bold text-ink-soft">{t('palette.builtIn')}</span>}
              </button>
            ))}
            {items.length === 0 && <p className="col-span-full mt-10 text-center text-sm text-ink-soft">{t('palette.noMatches')}</p>}
          </div>
        )}

        {onClose && (
          <button type="button" onClick={onClose} className="oni-mobile-primary-action oni-mobile-page-action">
            {t('palette.backToCanvas')}
          </button>
        )}
        {cat === 'rocket' && mobileLevel === 'items' && !searching && (
          <SpacedOutMark className="pointer-events-none absolute bottom-24 right-4 z-20 w-28 opacity-25" />
        )}
      </section>
    );
  }

  return (
    <>
    <aside
      className="oni-floating-panel absolute bottom-[108px] left-3 top-16 z-20 flex w-[396px] flex-col overflow-hidden border border-border"
      style={glass}
    >
      {/* 固定控制区初始无边界；候选列表滚动后才在提示文字下方显示分隔线。 */}
      <div className={`relative z-10 shrink-0 transition-shadow ${itemsScrolled ? 'shadow-[inset_0_-1px_0_var(--color-divider)]' : ''}`}>
        {/* 安静标题栏:分类图标作主角、墨色名,无 maroon 实条(与详情面板统一) */}
        <div className="oni-detail-panel-header flex min-h-11 items-center gap-2 bg-surface-subtle px-3">
          {searching ? <SearchIcon /> : <img src={catIcon(active)} alt="" className="oni-icon h-8 w-8 shrink-0 object-contain"
            onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />}
          <span className="min-w-0 truncate text-[15px] font-semibold text-ink">{searching ? t('palette.searchTitle') : activeLabel}</span>
          <span className="shrink-0 text-[10px] font-semibold tabular-nums text-ink-soft">{items.length}</span>
          {/* 关闭菜单(也可在底栏再次点该分类图标关闭) */}
          {onClose && (
            <button onClick={onClose} title={t('palette.closeHint')}
              className="oni-desktop-panel-close oni-floating-close ml-auto flex h-6 w-6 items-center justify-center text-ink-soft transition-colors hover:text-codex-maroon">✕</button>
          )}
        </div>

        {/* 工具条：网格 / 列表切换 + 搜索 + 清除 */}
        <div className="flex items-center gap-2 px-3 py-1">
          <div className="flex shrink-0 overflow-hidden border border-border">
            {([['grid', <GridIcon key="g" />, 'palette.gridView'], ['list', <ListIcon key="l" />, 'palette.listView']] as const).map(([k, icon, labelKey]) => (
              <button key={k} onClick={() => setView(k)} title={t(labelKey)}
                className={`flex h-7 w-7 items-center justify-center transition ${view === k ? 'bg-accent-surface text-accent' : 'bg-control text-fg-muted hover:bg-surface-hover hover:text-fg'}`}>
                {icon}
              </button>
            ))}
          </div>
          <div className="relative flex-1">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('palette.searchAll')} aria-label={t('palette.searchAll')}
              className="h-7 w-full border border-border bg-control px-2.5 pr-7 text-sm text-fg outline-none placeholder:text-fg-subtle focus:border-accent focus:ring-2 focus:ring-focus-ring/25" />
            {query && (
              <button onClick={() => setQuery('')} title={t('palette.clearSearch')} aria-label={t('palette.clearSearch')}
                className="absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center text-fg-muted transition hover:bg-surface-hover hover:text-accent">✕</button>
            )}
          </div>
        </div>

        <p className="px-3 pb-2 pt-1 text-[10px] leading-snug text-ink-soft">
          {cat === 'system' && !searching
            ? t('palette.systemPlacementHelp')
            : t('palette.placementHelp')}
        </p>
      </div>

      {/* 候选项：网格瓦片 / 紧凑列表 */}
      {view === 'grid' ? (
        <div ref={itemsScrollRef} onScroll={onItemsScroll} key={cat} className="oni-scroll grid flex-1 grid-cols-3 content-start gap-2 overflow-y-auto p-2.5">
          {items.map((it) => (
            <div key={`${it.systemSource ?? it.drag}:${it.id}`} className="relative">
              <button draggable onDragStart={(e) => onDragStart(e, it)} onPointerDown={onItemPointerDown} onPointerMove={onItemPointerMove}
                onPointerUp={onItemPointerEnd} onPointerCancel={onItemPointerCancel}
                onClick={(event) => onItemActivate(event, it)} onContextMenu={(event) => event.preventDefault()}
                className={`oni-plan-tile oni-touch-place-item relative flex ${searching ? 'h-[128px]' : 'h-[115px]'} w-full cursor-grab flex-col items-center justify-center gap-1.5 overflow-hidden px-1 py-2 active:cursor-grabbing`}
                title={t('palette.itemPlacementTitle', { name: `${it.name}${it.nameEn ? ' · ' + it.nameEn : ''}` })}>
                <img src={it.iconUrl} alt="" draggable={false} className="h-14 w-14 shrink-0 object-contain drop-shadow-sm"
                  onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
                <span className="line-clamp-2 w-full text-center text-[11px] font-semibold leading-tight text-ink">{it.name}</span>
                {searching && <span className="text-[9px] leading-tight text-ink-soft">{t(`categories.${it.category}`)}</span>}
                {it.systemSource === 'builtin' && (
                  <span className="absolute left-1 top-1 bg-black/[0.055] px-1 py-0.5 text-[9px] font-bold text-ink-soft">{t('palette.builtIn')}</span>
                )}
              </button>
              {it.systemSource === 'user' && (
                <button type="button" onClick={() => removeUserSystem(it.id, it.name)} title={t('palette.deleteTitle', { name: it.name })}
                  aria-label={t('palette.deleteCustomSystemAria', { name: it.name })}
                  className="absolute right-1 top-1 z-10 grid h-5 w-5 place-items-center border-0 bg-transparent text-[11px] text-fg-muted shadow-none transition hover:text-danger focus:text-danger">
                  ✕
                </button>
              )}
            </div>
          ))}
          {items.length === 0 && <p className="col-span-3 mt-8 text-center text-sm text-ink-soft">{t('palette.noMatches')}</p>}
        </div>
      ) : (
        <div ref={itemsScrollRef} onScroll={onItemsScroll} key={cat} className="oni-scroll flex flex-1 flex-col gap-0.5 overflow-y-auto p-2">
          {items.map((it) => (
            <div key={`${it.systemSource ?? it.drag}:${it.id}`} className="relative flex">
              <button draggable onDragStart={(e) => onDragStart(e, it)} onPointerDown={onItemPointerDown} onPointerMove={onItemPointerMove}
                onPointerUp={onItemPointerEnd} onPointerCancel={onItemPointerCancel}
                onClick={(event) => onItemActivate(event, it)} onContextMenu={(event) => event.preventDefault()}
                className="oni-touch-place-item flex min-w-0 flex-1 cursor-grab items-center gap-2.5 border border-border bg-surface-subtle px-3 py-2 pr-9 text-left text-sm text-fg transition hover:border-accent/45 hover:bg-surface-hover active:cursor-grabbing"
                title={t('palette.itemPlacementTitle', { name: `${it.name}${it.nameEn ? ' · ' + it.nameEn : ''}` })}>
                <img src={it.iconUrl} alt="" draggable={false} className="h-9 w-9 shrink-0 object-contain"
                  onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
                <span className="min-w-0 flex-1 truncate">{it.name}</span>
                {searching && <span className="shrink-0 text-[10px] text-ink-soft">{t(`categories.${it.category}`)}</span>}
                {it.systemSource === 'builtin' && <span className="shrink-0 text-[9px] font-bold text-ink-soft">{t('palette.builtIn')}</span>}
              </button>
              {it.systemSource === 'user' && (
                <button type="button" onClick={() => removeUserSystem(it.id, it.name)} title={t('palette.deleteTitle', { name: it.name })}
                  aria-label={t('palette.deleteCustomSystemAria', { name: it.name })}
                  className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center border-0 bg-transparent text-[11px] text-fg-muted shadow-none transition hover:text-danger focus:text-danger">
                  ✕
                </button>
              )}
            </div>
          ))}
          {items.length === 0 && <p className="mt-8 text-center text-sm text-ink-soft">{t('palette.noMatches')}</p>}
        </div>
      )}

      {cat === 'rocket' && !searching && (
        <SpacedOutMark className="pointer-events-none absolute bottom-3 right-3 z-10 w-32 opacity-25" />
      )}

    </aside>
    </>
  );
}
