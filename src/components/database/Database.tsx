import { presentQuantityText } from '../../units/presentation';
import { useUnitPreferences } from '../../units/useUnitPreferences';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  categories, getEntity, nameOf, iconUrl,
  critterFoodTable, perCycle,
  transitionsTo, transitionsFrom, producerCards, consumerCards, buildingCards,
  subCategoryOf, subCategories, critterBabyId,
  geyserAverageActiveSecondsPerCycle, geyserAverageEruptionSecondsPerCycle,
  geyserEruptionFraction, geyserIterationFraction, geyserYearActiveFraction,
  type EntityType, type Ref, type Transition, type RecipeCard, type IOPort,
} from '../../data/database';
import {
  OIL_WELL_CRUDE_OIL_MIN_TEMPERATURE_C,
  OIL_WELL_ENTITY_ID,
  OIL_WELL_METHANE_TEMPERATURE_C,
  OIL_WELL_NAMEPLATE_POWER_W,
  OIL_WELL_PRESSURIZE_SECONDS,
  OIL_WELL_RELEASE_BASE_SECONDS,
  OIL_WELL_RELEASE_THRESHOLD_FRACTION,
  OIL_WELL_RESERVOIR_ID,
  oilWellSteadyStats,
} from '../../data/oilWellModel';

const K = (k: number | null) => (k == null ? null : Math.round((k - 273.15) * 10) / 10);
const ALL_FILTER = '__all__';
const ENTITY_TYPE_KEYS = {
  element: 'database.entityTypes.element',
  building: 'database.entityTypes.building',
  critter: 'database.entityTypes.critter',
  plant: 'database.entityTypes.plant',
  food: 'database.entityTypes.food',
  geyser: 'database.entityTypes.geyser',
  equipment: 'database.entityTypes.equipment',
  disease: 'database.entityTypes.disease',
  materialClass: 'database.entityTypes.materialClass',
  room: 'database.entityTypes.room',
  duplicant: 'database.entityTypes.duplicant',
} as const;
const SUBCATEGORY_KEYS = {
  固体: 'database.subcategories.solid',
  液体: 'database.subcategories.liquid',
  气体: 'database.subcategories.gas',
  氧气: 'database.subcategories.oxygen',
  电力: 'database.subcategories.power',
  精炼: 'database.subcategories.refining',
  水管: 'database.subcategories.plumbing',
  食物: 'database.subcategories.food',
  医疗: 'database.subcategories.medicine',
  通风: 'database.subcategories.ventilation',
  家具: 'database.subcategories.furniture',
  运输: 'database.subcategories.shipping',
  站台: 'database.subcategories.stations',
  辐射: 'database.subcategories.radiation',
  装饰: 'database.subcategories.decor',
  信号: 'database.subcategories.automation',
  基地: 'database.subcategories.base',
  火箭: 'database.subcategories.rocketry',
  实用: 'database.subcategories.utilities',
  其他: 'database.subcategories.other',
} as const;
const ENTITY_BY_ID = new Map(categories.flatMap((category) => category.items.map((item) => [item.id, item])));
const entityName = (id: string, english: boolean): string => {
  const entity = ENTITY_BY_ID.get(id);
  if (english && entity?.nameEn) return entity.nameEn;
  return entity?.name || nameOf(id);
};
// wiki 回退字段可能是英文——含 3+ 连续英文字母或独立 no/yes 则隐藏，保证 UI 无英文
const zhOnly = (s: any): string | null =>
  typeof s === 'string' && s && !/[a-zA-Z]{3,}/.test(s) && !/^(no|yes|none|n\/a)$/i.test(s.trim()) ? s : null;
const localizedDataText = (s: any, english: boolean): string | null => (
  english ? (typeof s === 'string' && s ? s : null) : zhOnly(s)
);
// 温度范围里的 wiki "to" → "~"（如 "-55 to -14°C"）
const tempRange = (s: any): string | null => (typeof s === 'string' ? s.replace(/\s*\bto\b\s*/gi, ' ~ ') : s);
const Icon = ({ id, src, size = 24 }: { id: string; src?: string; size?: number }) => (
  <img
    src={src ?? iconUrl(id)}
    alt=""
    width={size}
    height={size}
    className="shrink-0 object-contain"
    onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
  />
);

type Sel = { type: EntityType; id: string };

export function Database() {
  const { t, i18n } = useTranslation('calculation');
  const english = i18n.resolvedLanguage === 'en';
  const [cat, setCat] = useState<EntityType>('element');
  const [q, setQ] = useState('');
  const [stateFilter, setStateFilter] = useState<string>(ALL_FILTER);
  const [sel, setSel] = useState<Sel | null>(null);

  const items = useMemo(() => categories.find((c) => c.type === cat)!.items, [cat]);
  // 子分类（元素按状态/建筑按 build 分类）
  const subs = useMemo(() => subCategories(cat, items), [cat, items]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    let arr = items;
    if (subs.length && stateFilter !== ALL_FILTER) arr = arr.filter((it) => subCategoryOf(cat, it) === stateFilter);
    return (s
      ? arr.filter(
          (it) => it.name?.toLowerCase().includes(s) || it.id?.toLowerCase().includes(s) || it.nameEn?.toLowerCase().includes(s),
        )
      : arr
    ).slice(0, 500);
  }, [items, q, cat, stateFilter, subs]);

  // 子分类数量角标
  const stateCounts = useMemo(() => {
    const c: Record<string, number> = { [ALL_FILTER]: items.length };
    for (const s of subs) c[s] = items.filter((it) => subCategoryOf(cat, it) === s).length;
    return c;
  }, [items, cat, subs]);

  const go = (r: Ref | Sel) => setSel({ type: r.type, id: r.id });

  return (
    <div className="flex h-full bg-surface text-fg">
      {/* 左：分类（游戏 codex 导航条：深 slate 底 + maroon 横条） */}
      <nav className="flex w-28 shrink-0 flex-col overflow-y-auto bg-codex-nav">
        {categories.map((c) => {
          const on = cat === c.type;
          return (
            <button
              key={c.type}
              onClick={() => { setCat(c.type); setSel(null); setStateFilter(ALL_FILTER); }}
              className={`flex items-center gap-1 border-b border-l-4 border-b-codex-well px-2 py-2 text-left text-sm text-white transition ${
                on
                  ? 'border-l-[#e6a6c6] bg-codex-maroon font-bold'
                  : 'border-l-transparent bg-codex-maroon-dark hover:bg-codex-maroon-deep'
              }`}
            >
              <span className={`text-[10px] ${on ? 'text-white' : 'text-white/40'}`}>▸</span>
              <span className="flex-1 leading-tight">{t(ENTITY_TYPE_KEYS[c.type])}</span>
              <span className="text-[10px] text-white/45">{c.items.length}</span>
            </button>
          );
        })}
      </nav>

      {/* 中：列表（游戏 codex 瓦片网格） */}
      <div className="flex w-72 shrink-0 flex-col bg-codex-nav">
        <div className="border-b border-codex-well p-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('database.searchPlaceholder')}
            className="w-full rounded border border-border-strong bg-control px-3 py-1.5 text-sm text-fg outline-none placeholder:text-fg-subtle focus:border-focus-ring"
          />
          {subs.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {[ALL_FILTER, ...subs].map((s) => {
                const subcategoryKey = SUBCATEGORY_KEYS[s as keyof typeof SUBCATEGORY_KEYS];
                return (
                <button
                  key={s}
                  onClick={() => setStateFilter(s)}
                  className={`rounded px-2 py-0.5 text-xs transition ${
                    stateFilter === s ? 'bg-codex-maroon text-white' : 'bg-codex-slate text-white/70 hover:bg-codex-lavender'
                  }`}
                >
                  {s === ALL_FILTER ? t('database.all') : subcategoryKey ? t(subcategoryKey) : s} {stateCounts[s] || 0}
                </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="grid flex-1 grid-cols-2 content-start gap-2 overflow-y-auto p-2">
          {list.map((it) => {
            const on = sel?.id === it.id && sel?.type === cat;
            const displayName = english && it.nameEn ? it.nameEn : it.name;
            return (
              <button
                key={it.id}
                title={displayName}
                onClick={() => go({ type: cat, id: it.id })}
                className={`flex flex-col items-center gap-1 rounded border-t p-2 transition ${
                  on ? 'border-white/20 bg-codex-lavender ring-2 ring-codex-link' : 'border-white/10 bg-codex-slate hover:bg-codex-lavender'
                }`}
              >
                <Icon id={it.id} src={it.iconSrc} size={46} />
                <span className="w-full truncate text-center text-xs text-white/90">{displayName}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 右：详情 */}
      <div className="flex-1 overflow-y-auto bg-surface p-6">
        {sel ? <Detail type={sel.type} id={sel.id} onNav={go} /> : (
          <div className="flex h-full items-center justify-center text-fg-subtle">{t('database.emptySelection')}</div>
        )}
      </div>
    </div>
  );
}

// ---- 详情页 ----
// 分组标题：游戏 codex 的「▼ 转换为」式无填充标题
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-6">
      <div className="mb-2 flex items-center gap-1.5 text-base font-bold text-fg">
        <span className="text-xs text-fg-muted">▼</span>{title}
      </div>
      {children}
    </div>
  );
}
// 物性：游戏 codex 用纯文字「label：value」行（不套面板）
function Stats({ rows }: { rows: [string, React.ReactNode][] }) {
  useUnitPreferences();
  const { t } = useTranslation('calculation');
  return (
    <div className="grid grid-cols-1 gap-x-8 gap-y-1 text-sm text-fg sm:grid-cols-2">
      {rows.filter(([, v]) => v != null && v !== '').map(([k, v]) => (
        <div key={k} className="flex gap-1.5">
          <span className="text-fg-muted">{t('database.statLabel', { label: k })}</span>
          <span className="font-medium">{typeof v === 'string' ? presentQuantityText(v) : v}</span>
        </div>
      ))}
    </div>
  );
}
function RefChips({ refs, onNav }: { refs: Ref[]; onNav: (r: Ref) => void }) {
  const { i18n } = useTranslation('calculation');
  const english = i18n.resolvedLanguage === 'en';
  if (!refs.length) return <span className="text-sm text-fg-subtle">—</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {refs.map((r) => (
        <button
          key={r.type + r.id}
          onClick={() => onNav(r)}
          className="flex items-center gap-1 rounded-full border border-border bg-control px-2 py-0.5 text-xs text-fg hover:border-accent hover:bg-accent-surface"
        >
          <Icon id={r.id} size={16} />
          <span>{entityName(r.id, english) || r.name}</span>
        </button>
      ))}
    </div>
  );
}

function Detail({ type, id, onNav }: { type: EntityType; id: string; onNav: (r: Ref) => void }) {
  const { t, i18n } = useTranslation('calculation');
  const english = i18n.resolvedLanguage === 'en';
  const e = getEntity(type, id);
  if (!e) return null;
  const typeLabel = t(ENTITY_TYPE_KEYS[type]);

  const sub = subCategoryOf(type, e);
  const subcategoryKey = sub ? SUBCATEGORY_KEYS[sub as keyof typeof SUBCATEGORY_KEYS] : undefined;
  const displayName = english && e.nameEn ? e.nameEn : e.name;
  const description = english && e.descEn ? e.descEn : e.desc;
  const babyId = type === 'critter' ? critterBabyId(id) : null; // 成体页并排显示幼体（游戏 codex 一同显示）
  return (
    <div className="mx-auto max-w-3xl">
      {/* 面包屑：索引 > 元素 > 液体 > 水 */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-sm">
        <span className="text-codex-link">{t('database.index')}</span>
        <span className="text-fg-subtle">›</span>
        <span className="text-codex-link">{typeLabel}</span>
        {sub && <><span className="text-fg-subtle">›</span><span className="text-codex-link">{subcategoryKey ? t(subcategoryKey) : sub}</span></>}
        <span className="text-fg-subtle">›</span>
        <span className="font-semibold text-fg">{displayName}</span>
      </div>
      {/* 标题 + 粗黑下划线（codex 标志） */}
      <h1 className="border-b-[3px] border-border-strong pb-1.5 text-3xl font-black text-fg">{displayName}</h1>
      {/* 图标（小动物并排显示幼体）+ 类型/英文名 + 描述 */}
      <div className="mt-4 flex items-start gap-4">
        <div className="flex shrink-0 items-end gap-1">
          <Icon id={id} size={88} />
          {babyId && <Icon id={babyId} size={56} />}
        </div>
        <div>
          <div className="text-sm text-fg-muted">{typeLabel} · {e.nameEn || id}</div>
          {description && <p className="mt-1 max-w-xl whitespace-pre-line text-sm italic text-fg-muted">{String(description).replace(/\\n/g, '\n')}</p>}
        </div>
      </div>

      {type === 'element' && <ElementDetail e={e} onNav={onNav} />}
      {type === 'building' && <BuildingDetail e={e} onNav={onNav} />}
      {type === 'critter' && <CritterDetail e={e} onNav={onNav} />}
      {type === 'plant' && <PlantDetail e={e} onNav={onNav} />}
      {type === 'food' && <FoodDetail e={e} onNav={onNav} />}
      {type === 'geyser' && <GeyserDetail e={e} onNav={onNav} />}
      {type === 'equipment' && <EquipmentDetail e={e} />}
      {type === 'disease' && <DiseaseDetail e={e} />}
      {type === 'materialClass' && <MaterialClassDetail e={e} onNav={onNav} />}
      {type === 'room' && <RoomDetail e={e} />}
      {type === 'duplicant' && <DuplicantDetail e={e} />}
    </div>
  );
}

// 相变卡：游戏 codex 式「A => B」maroon 头 + 图标→温度计→图标
function TransRow({ t, onNav }: { t: Transition; onNav: (r: Ref) => void }) {
  const { t: translate, i18n } = useTranslation('calculation');
  const english = i18n.resolvedLanguage === 'en';
  const condIcon = t.kind === 'sublimate' ? 'codex_sublimation' : t.over ? 'crew_state_temp_up' : 'crew_state_temp_down';
  const condText = t.kind === 'sublimate' ? translate('database.values.sublimation') : t.temp != null ? `${K(t.temp)}°C` : '';
  const outputIds = t.outputRates?.map((output) => output.materialId)
    ?? [t.toId, ...(t.secondaryId ? [t.secondaryId] : [])];
  const chip = (id: string, detail?: string) => {
    const type = categories.find((category) => category.items.some((item) => item.id === id))?.type;
    const content = <>
      <Icon id={id} size={36} />
      <span className="text-center text-[11px] leading-tight text-fg">{entityName(id, english)}</span>
      {detail && <span className="text-center text-[9px] leading-tight text-fg-muted">{detail}</span>}
    </>;
    return type ? (
      <button className="flex flex-col items-center gap-0.5 hover:opacity-80" onClick={() => onNav({ type, id, name: entityName(id, english) })}>{content}</button>
    ) : (
      <div className="flex flex-col items-center gap-0.5">{content}</div>
    );
  };
  return (
    <div className="overflow-hidden rounded border-2 border-border-strong bg-surface-raised">
      <div className="bg-codex-maroon px-3 py-1 text-sm font-bold text-white">
        {entityName(t.fromId, english)}{t.itemSource && t.primaryElementId ? translate('database.values.primaryElementParenthetical', { name: entityName(t.primaryElementId, english) }) : ''} =&gt; {outputIds.map((id) => entityName(id, english)).join(' + ')}
      </div>
      {/* 固定 5 列网格：from | ▸ | 温度计(恒居中) | ▸ | to，与配方卡列对齐 */}
      <div className="grid grid-cols-[1fr_auto_auto_auto_1fr] items-center gap-2 px-3 py-3">
        <div className="flex items-center justify-center">{chip(t.fromId, t.itemSource && t.primaryElementId ? translate('database.values.primaryElement', { name: entityName(t.primaryElementId, english) }) : undefined)}</div>
        <span className="shrink-0 text-fg-subtle">▸</span>
        <span className="flex flex-col items-center gap-0.5">
          <img src={`/oni-icons/transition/${condIcon}.png`} alt="" className="h-9 w-9 object-contain" />
          {condText && <span className={`text-xs font-bold ${t.over ? 'text-codex-hot' : 'text-codex-cool'}`}>{presentQuantityText(condText)}</span>}
        </span>
        <span className="shrink-0 text-fg-subtle">▸</span>
        <div className="flex items-center justify-center gap-3">
          {outputIds.map((id, index) => <div key={`${id}:${index}`} className="flex items-center gap-3">
            {index > 0 && <span className="shrink-0 text-fg-subtle">+</span>}
            {chip(id)}
          </div>)}
        </div>
      </div>
    </div>
  );
}

// 一个 I/O 端口：图标 + 速率（可点击跳转）
function Port({ p, onNav }: { p: IOPort; onNav: (r: Ref) => void }) {
  const { i18n } = useTranslation('calculation');
  const english = i18n.resolvedLanguage === 'en';
  const displayName = entityName(p.id, english);
  return (
    <button
      title={displayName}
      onClick={() => onNav({ type: 'element', id: p.id, name: displayName })}
      className="flex w-20 shrink-0 flex-col items-center gap-0.5 rounded p-1 hover:bg-codex-link/10"
    >
      <Icon id={p.id} size={34} />
      <span className="text-center text-[11px] leading-tight text-fg">{p.text}</span>
    </button>
  );
}
// 游戏 codex 式配方卡：maroon 标题栏 + 白底细黑边，输入 → 实体 → 输出（铺满卡宽）
function RecipeCardView({ card, highlight, onNav }: { card: RecipeCard; highlight: string; onNav: (r: Ref) => void }) {
  const { t, i18n } = useTranslation('calculation');
  const english = i18n.resolvedLanguage === 'en';
  const displayName = entityName(card.id, english) || card.name;
  return (
    <div className="overflow-hidden rounded border-2 border-border-strong bg-surface-raised">
      <button
        onClick={() => onNav({ type: card.kind, id: card.id, name: displayName })}
        className="flex w-full items-center gap-1.5 bg-codex-maroon px-3 py-1.5 text-left text-sm font-bold text-white hover:bg-codex-maroon-deep"
      >
        {displayName}
        {card.power ? <span className="ml-2 text-xs font-normal text-white/80">{t('database.values.powerConsumed', { power: card.power })}</span> : null}
        {card.powerGenerated ? <span className="ml-2 text-xs font-normal text-white/80">{t('database.values.powerGenerated', { power: card.powerGenerated })}</span> : null}
      </button>
      {/* 固定 5 列网格：输入区 | ▸ | 建筑(恒居中) | ▸ | 输出区，箭头位置固定、卡片堆叠对齐；无输入/输出时箭头占位隐藏保持居中 */}
      <div className="grid grid-cols-[1fr_auto_auto_auto_1fr] items-center gap-2 px-3 py-3">
        <div className="flex min-w-0 items-center justify-center gap-2 overflow-x-auto">
          {card.inputs.map((p, i) => <Port key={'i' + i} p={p} onNav={onNav} />)}
        </div>
        <span className={`shrink-0 text-fg-subtle ${card.inputs.length ? '' : 'invisible'}`}>▸</span>
        <button
          title={displayName}
          onClick={() => onNav({ type: card.kind, id: card.id, name: displayName })}
          className="shrink-0 rounded p-1 hover:bg-codex-link/10"
        >
          <Icon id={card.id} size={44} />
        </button>
        <span className={`shrink-0 text-fg-subtle ${card.outputs.length ? '' : 'invisible'}`}>▸</span>
        <div className="flex min-w-0 items-center justify-center gap-2 overflow-x-auto">
          {card.outputs.map((p, i) => (
            <div key={'o' + i} className={p.id === highlight ? 'rounded ring-2 ring-codex-maroon' : ''}>
              <Port p={p} onNav={onNav} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// 卡片列表容器：分组标题下多张卡之间的间距
function CardList({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-2">{children}</div>;
}

function ElementDetail({ e, onNav }: { e: any; onNav: (r: Ref) => void }) {
  const { t } = useTranslation('calculation');
  const tTo = transitionsTo(e.id);
  const tFrom = transitionsFrom(e.id);
  const producers = producerCards(e.id);
  const consumers = consumerCards(e.id);
  return (
    <>
      <Section title={t('database.sections.properties')}>
        <Stats rows={[
          [t('database.stats.state'), t(`database.states.${e.state === 'Solid' ? 'solid' : e.state === 'Liquid' ? 'liquid' : e.state === 'Gas' ? 'gas' : 'other'}`)],
          [t('database.stats.specificHeatCapacity'), e.specificHeatCapacity], [t('database.stats.thermalConductivity'), e.thermalConductivity], [t('database.stats.molarMass'), e.molarMass],
          [t('database.stats.toxicity'), e.toxicity], [t('database.stats.lightAbsorption'), e.lightAbsorptionFactor != null ? `${e.lightAbsorptionFactor * 100}%` : null],
          [t('database.stats.radiationAbsorption'), e.radiationAbsorptionFactor], [t('database.stats.maxMass'), e.maxMass ? `${e.maxMass}kg` : null],
        ]} />
      </Section>
      {tTo.length > 0 && (
        <Section title={t('database.sections.transitionsTo')}><CardList>{tTo.map((transition, i) => <TransRow key={i} t={transition} onNav={onNav} />)}</CardList></Section>
      )}
      {tFrom.length > 0 && (
        <Section title={t('database.sections.transitionsFrom')}><CardList>{tFrom.map((transition, i) => <TransRow key={i} t={transition} onNav={onNav} />)}</CardList></Section>
      )}
      {consumers.length > 0 && (
        <Section title={t('database.sections.uses')}>
          <CardList>{consumers.map((c, i) => <RecipeCardView key={i} card={c} highlight={e.id} onNav={onNav} />)}</CardList>
        </Section>
      )}
      {producers.length > 0 && (
        <Section title={t('database.sections.sources')}>
          <CardList>{producers.map((c, i) => <RecipeCardView key={i} card={c} highlight={e.id} onNav={onNav} />)}</CardList>
        </Section>
      )}
    </>
  );
}

function BuildingDetail({ e, onNav }: { e: any; onNav: (r: Ref) => void }) {
  const { t } = useTranslation('calculation');
  if (e.id === OIL_WELL_ENTITY_ID) return <OilWellDetail onNav={onNav} />;
  const cards = buildingCards(e); // ★ 每个转化器一张卡（脱盐器=3卡），与元素/食物页统一
  return (
    <>
      {cards.length > 0 && (
        <Section title={t('database.sections.conversion')}>
          <CardList>{cards.map((c, i) => <RecipeCardView key={i} card={c} highlight="" onNav={onNav} />)}</CardList>
        </Section>
      )}
      {(e.powerConsumed > 0 || e.powerGenerated > 0 || e.constructionTime_s) && (
        <Section title={t('database.sections.parameters')}>
          <Stats rows={[
            [t('database.stats.powerConsumed'), e.powerConsumed > 0 ? `${e.powerConsumed}W` : null],
            [t('database.stats.powerGenerated'), e.powerGenerated > 0 ? `${e.powerGenerated}W` : null],
            [t('database.stats.constructionTime'), e.constructionTime_s ? `${e.constructionTime_s}s` : null],
            [t('database.stats.selfHeat'), e.selfHeat_kW ? `${e.selfHeat_kW} kDTU/s` : null],
          ]} />
        </Section>
      )}
      {e.cost?.length > 0 && (
        <Section title={t('database.sections.buildCost')}>
          <Stats rows={e.cost.map((c: any) => [nameOf(c.material), `${c.massKg}kg`])} />
        </Section>
      )}
      {e.effects?.length > 0 && (
        <Section title={t('database.sections.effectsGameDatabase')}>
          <ul className="grid grid-cols-1 gap-x-8 gap-y-0.5 text-sm text-fg sm:grid-cols-2">
            {e.effects.map((x: string, i: number) => <li key={i}>• {x}</li>)}
          </ul>
        </Section>
      )}
    </>
  );
}

function CritterDetail({ e, onNav }: { e: any; onNav: (r: Ref) => void }) {
  const { t, i18n } = useTranslation('calculation');
  const english = i18n.resolvedLanguage === 'en';
  const food = critterFoodTable(e);
  // 食物 → 游戏 codex 式配方卡（头=食物名，食物 → 本动物 → 产物），不再用表格
  const dietCards: RecipeCard[] = food.map((r) => ({
    kind: 'critter' as const, id: e.id, name: entityName(r.food, english),
    inputs: [{ id: r.food, text: t('database.units.kgPerCycle', { value: r.eatKg }) }],
    outputs: r.product ? [{ id: r.product, text: t('database.units.kgPerCycle', { value: r.produceKg }) }] : [],
  }));
  const eatenBy = consumerCards(e.id); // 应用：谁吃本动物（捕食者）
  return (
    <>
      <Section title={t('database.sections.attributes')}>
        <Stats rows={[
          [t('database.stats.metabolism'), e.caloriesPerCycle ? t('database.units.kcalPerCycle', { value: e.caloriesPerCycle }) : null],
          [t('database.stats.lifespan'), e.maxAgeCycles ? t('database.units.cycles', { count: e.maxAgeCycles }) : (e.lifespanCycles ? t('database.units.cycles', { count: e.lifespanCycles }) : null)],
          [t('database.stats.comfortTemperature'), e.tempComfortC ? `${e.tempComfortC[0]} ~ ${e.tempComfortC[1]}°C` : (e.tempLivableC ? `${tempRange(e.tempLivableC)}°C` : null)],
          [t('database.stats.lethalTemperature'), e.tempLethalC ? `${e.tempLethalC[0]} ~ ${e.tempLethalC[1]}°C` : null],
          [t('database.stats.reproduction'), e.eggId ? `${entityName(e.eggId, english)}${e.fertileCycles ? t('database.values.everyCycles', { count: e.fertileCycles }) : ''}` : localizedDataText(e.reproduction, english)],
          [t('database.stats.decor'), e.decorVal != null ? t('database.values.decorRange', { value: `${e.decorVal > 0 ? '+' : ''}${e.decorVal}`, range: e.decorRange }) : localizedDataText(e.decor, english)],
          [t('database.stats.spaceRequired'), e.spaceRequired ? t('database.units.tiles', { count: e.spaceRequired }) : (e.spaceTiles ? t('database.units.tiles', { count: e.spaceTiles }) : null)],
        ]} />
      </Section>
      {e.drops?.length > 0 && (
        <Section title={t('database.sections.butcherDrops')}>
          <div className="flex flex-wrap gap-2">
            {e.drops.map((d: any, i: number) => (
              <button key={i} className="flex items-center gap-1 rounded-full border border-border bg-control px-2 py-0.5 text-sm text-fg hover:border-accent hover:bg-accent-surface"
                onClick={() => onNav({ type: 'element', id: d.id, name: entityName(d.id, english) })}>
                <Icon id={d.id} size={18} />{entityName(d.id, english)} {d.amount}kg
              </button>
            ))}
          </div>
        </Section>
      )}
      {dietCards.length > 0 && (
        <Section title={t('database.sections.foodConversion')}>
          <CardList>{dietCards.map((c, i) => <RecipeCardView key={i} card={c} highlight="" onNav={onNav} />)}</CardList>
        </Section>
      )}
      {eatenBy.length > 0 && (
        <Section title={t('database.sections.uses')}>
          <CardList>{eatenBy.map((c, i) => <RecipeCardView key={i} card={c} highlight={e.id} onNav={onNav} />)}</CardList>
        </Section>
      )}
    </>
  );
}

function PlantDetail({ e, onNav }: { e: any; onNav: (r: Ref) => void }) {
  const { t, i18n } = useTranslation('calculation');
  const english = i18n.resolvedLanguage === 'en';
  const crop = e.produces?.cropId;
  // 和元素/食物页一致：用配方卡呈现「生产源（含本植株生长）/应用（谁消耗产物）」
  const sources = crop ? producerCards(crop) : [];
  const uses = crop ? consumerCards(crop) : [];
  return (
    <>
      {e.seedId && (
        <Section title={t('database.sections.growsFrom')}>
          <button className="flex items-center gap-1.5 text-sm text-fg hover:text-accent"
            onClick={() => onNav({ type: 'element', id: e.seedId, name: entityName(e.seedId, english) })}>
            <Icon id={e.seedId} size={20} />{entityName(e.seedId, english)}
          </button>
        </Section>
      )}
      <Section title={t('database.sections.growthRequirements')}>
        <Stats rows={[
          [t('database.stats.irrigation'), (e.irrigation || []).map((x: any) => `${entityName(x.element, english)} ${t('database.units.kgPerCycle', { value: perCycle(x.rate_g_s) })}`).join(t('database.listSeparator')) || null],
          [t('database.stats.fertilization'), (e.fertilization || []).map((x: any) => `${entityName(x.element, english)} ${t('database.units.kgPerCycle', { value: perCycle(x.rate_g_s) })}`).join(t('database.listSeparator')) || null],
          [t('database.stats.growthTime'), e.growthTimeCycles ? t('database.units.cycles', { count: e.growthTimeCycles }) : null],
          [t('database.stats.livableTemperature'), e.tempLivableC ? `${tempRange(e.tempLivableC)}°C` : null],
          [t('database.stats.light'), localizedDataText(e.lightNeeded, english)], [t('database.stats.atmosphere'), localizedDataText(e.atmosphere, english)],
        ]} />
      </Section>
      {uses.length > 0 && (
        <Section title={t('database.sections.uses')}>
          <CardList>{uses.map((c, i) => <RecipeCardView key={i} card={c} highlight={crop} onNav={onNav} />)}</CardList>
        </Section>
      )}
      {sources.length > 0 && (
        <Section title={t('database.sections.sources')}>
          <CardList>{sources.map((c, i) => <RecipeCardView key={i} card={c} highlight={crop} onNav={onNav} />)}</CardList>
        </Section>
      )}
    </>
  );
}

function FoodDetail({ e, onNav }: { e: any; onNav: (r: Ref) => void }) {
  const { t } = useTranslation('calculation');
  const sources = producerCards(e.id); // 烹饪配方/产出来源
  const uses = consumerCards(e.id);
  return (
    <>
      <Section title={t('database.sections.attributes')}>
        <Stats rows={[
          [t('database.stats.calories'), `${e.calories} kcal`],
          [t('database.stats.quality'), e.qualityName || t('database.values.quality', { quality: e.quality })],
          [t('database.stats.freshness'), e.spoilCycles ? t('database.units.cycles', { count: e.spoilCycles }) : t('database.values.neverSpoils')],
        ]} />
      </Section>
      {e.effects?.length > 0 && (
        <Section title={t('database.sections.foodEffects')}>
          <ul className="text-sm text-fg">{e.effects.map((x: string, i: number) => <li key={i}>• {x}</li>)}</ul>
        </Section>
      )}
      {uses.length > 0 && (
        <Section title={t('database.sections.uses')}>
          <CardList>{uses.map((c, i) => <RecipeCardView key={i} card={c} highlight={e.id} onNav={onNav} />)}</CardList>
        </Section>
      )}
      {sources.length > 0 && (
        <Section title={t('database.sections.sources')}>
          <CardList>{sources.map((c, i) => <RecipeCardView key={i} card={c} highlight={e.id} onNav={onNav} />)}</CardList>
        </Section>
      )}
    </>
  );
}

function OilWellDetail({ onNav }: { onNav: (r: Ref) => void }) {
  const { t, i18n } = useTranslation('calculation');
  const english = i18n.resolvedLanguage === 'en';
  const stats = oilWellSteadyStats(1);
  const fmtRate = (rate: number) => rate >= 1000
    ? `${Math.round(rate / 10) / 100} kg/s`
    : `${Math.round(rate * 10) / 10} g/s`;
  const materialButton = (materialId: string) => (
    <button
      key={materialId}
      className="flex items-center gap-2 text-base font-medium text-fg hover:text-accent"
      onClick={() => onNav({ type: 'element', id: materialId, name: entityName(materialId, english) })}
    >
      <Icon id={materialId} size={28} />{entityName(materialId, english)}
    </button>
  );
  return (
    <>
      <Section title={t('database.sections.oilWellSteadyState')}>
        <div className="mb-3 flex flex-wrap gap-3">
          {['CrudeOil', 'Methane'].map(materialButton)}
        </div>
        <Stats rows={[
          [t('database.stats.averageOutput'), t('database.values.oilWellOutput', {
            crudeOil: entityName('CrudeOil', english),
            crudeOilRate: fmtRate(stats.crudeOilRateGs),
            naturalGas: entityName('Methane', english),
            naturalGasRate: fmtRate(stats.methaneRateGs),
            temperature: OIL_WELL_METHANE_TEMPERATURE_C,
          })],
          [t('database.stats.averageWaterConsumption'), fmtRate(stats.waterRateGs)],
          [t('database.stats.oilProductionUptime'), `${Math.round(stats.productionDuty * 1000) / 10}%`],
          [t('database.stats.averagePowerConsumption'), t('database.values.nameplatePower', { value: Math.round(stats.averagePowerW * 10) / 10, nameplate: OIL_WELL_NAMEPLATE_POWER_W })],
          [t('database.stats.duplicantReleaseLabor'), t('database.values.laborPerCyclePerWell', { value: Math.round(stats.laborSecondsPerCycle * 100) / 100 })],
        ]} />
      </Section>
      <Section title={t('database.sections.pressureRelease')}>
        <Stats rows={[
          [t('database.stats.releaseThreshold'), t('database.values.releaseThreshold', { mass: OIL_WELL_RELEASE_THRESHOLD_FRACTION * 80, percentage: OIL_WELL_RELEASE_THRESHOLD_FRACTION * 100 })],
          [t('database.stats.pressurizationTime'), t('database.units.seconds', { count: OIL_WELL_PRESSURIZE_SECONDS })],
          [t('database.stats.baseReleaseTime'), t('database.values.baseReleaseTime', { count: OIL_WELL_RELEASE_BASE_SECONDS })],
          [t('database.stats.oilProductionPhase'), t('database.values.oilProductionPhase', {
            water: entityName('Water', english),
            crudeOil: entityName('CrudeOil', english),
            naturalGas: entityName('Methane', english),
          })],
          [t('database.stats.temperatureSemantics'), t('database.values.oilWellTemperature', {
            naturalGas: entityName('Methane', english),
            naturalGasTemperature: OIL_WELL_METHANE_TEMPERATURE_C,
            crudeOil: entityName('CrudeOil', english),
            crudeOilTemperature: OIL_WELL_CRUDE_OIL_MIN_TEMPERATURE_C,
          })],
        ]} />
        <p className="mt-2 text-xs leading-relaxed text-fg-muted">
          {t('database.notes.oilWell')}
        </p>
      </Section>
    </>
  );
}

function GeyserDetail({ e, onNav }: { e: any; onNav: (r: Ref) => void }) {
  const { t, i18n } = useTranslation('calculation');
  const english = i18n.resolvedLanguage === 'en';
  if (e.id === OIL_WELL_RESERVOIR_ID) return <OilWellDetail onNav={onNav} />;
  const fmtPct = (pct: number) => `${Math.round(pct * 1000) / 10}%`;
  const fmtSec = (sec: number) => t('database.units.seconds', { count: sec >= 10 ? Math.round(sec) : Math.round(sec * 10) / 10 });
  const fmtRate = (materialId: string, rate: number) => {
    if (materialId === 'Power') return `${Math.round(rate * 10) / 10} W`;
    if (materialId === 'Heat') return `${Math.round(rate * 10) / 10} kDTU/s`;
    return rate >= 1000 ? `${Math.round(rate / 10) / 100} kg/s` : `${Math.round(rate * 10) / 10} g/s`;
  };
  const outputs = Array.isArray(e.outputs) && e.outputs.length > 0
    ? e.outputs.map((p: any) => ({ materialId: p.materialId ?? p.element, rate: p.rate, temperatureC: p.temperatureC }))
    : e.element
    ? [{ materialId: e.element, rate: e.avgRate, temperatureC: e.tempC }]
    : [];
  const inputs = Array.isArray(e.inputs)
    ? e.inputs.map((p: any) => ({ materialId: p.materialId ?? p.element, rate: p.rate }))
    : [];
  const primary = outputs[0] ?? { materialId: e.element, rate: e.avgRate };
  const portText = (p: { materialId: string; rate: number; temperatureC?: number }) =>
    `${entityName(p.materialId, english)} ${fmtRate(p.materialId, p.rate)}${Number.isFinite(p.temperatureC) ? ` @ ${p.temperatureC}°C` : ''}`;
  const iterPct = geyserIterationFraction(e);
  const yearPct = geyserYearActiveFraction(e);
  const eruptionPct = geyserEruptionFraction(e);
  return (
    <Section title={t('database.sections.output')}>
      <div className="mb-3 flex flex-wrap gap-2">
        {outputs.map((p: any) => {
          const canNav = !!getEntity('element', p.materialId);
          return (
            <button
              key={p.materialId}
              className={`flex items-center gap-2 text-base font-medium text-fg ${canNav ? 'hover:text-accent' : 'cursor-default'}`}
              onClick={() => canNav && onNav({ type: 'element', id: p.materialId, name: entityName(p.materialId, english) })}
            >
              <Icon id={p.materialId} size={28} />{entityName(p.materialId, english)}
            </button>
          );
        })}
      </div>
      <Stats rows={[
        [t('database.stats.averageOutput'), outputs.map(portText).join(t('database.listSeparator'))],
        [t('database.stats.maintenanceConsumption'), inputs.length ? inputs.map(portText).join(t('database.listSeparator')) : null],
        [t('database.stats.primaryEruptionAverage'), e.activeAvg != null ? fmtRate(primary.materialId, e.activeAvg) : null],
        [t('database.stats.primaryEruptionPeak'), e.peakRate != null ? fmtRate(primary.materialId, e.peakRate) : null],
        [t('database.stats.eruptionTemperature'), e.element !== 'Power' ? `${e.tempC}°C` : null],
        [t('database.stats.yearlyActiveFraction'), fmtPct(yearPct)],
        [t('database.stats.eruptionWindowFraction'), fmtPct(iterPct)],
        [t('database.stats.actualOutputFraction'), fmtPct(eruptionPct)],
        [t('database.stats.activeTimePerCycle'), t('database.values.perCycle', { value: fmtSec(geyserAverageActiveSecondsPerCycle(e)) })],
        [t('database.stats.eruptionTimePerCycle'), t('database.values.perCycle', { value: fmtSec(geyserAverageEruptionSecondsPerCycle(e)) })],
        [t('database.stats.singleEruption'), e.eruptCycles ? t('database.units.cycles', { count: e.eruptCycles }) : null],
      ]} />
      {e.note && <p className="mt-2 text-xs leading-relaxed text-fg-muted">{e.note}</p>}
      <p className="mt-2 text-xs text-fg-subtle">{t('database.notes.geyserAverage')}</p>
    </Section>
  );
}

function EquipmentDetail({ e }: { e: any }) {
  const { t } = useTranslation('calculation');
  return (
    <>
      <Section title={t('database.sections.attributes')}>
        <Stats rows={[[t('database.stats.slot'), e.slot], [t('database.stats.mass'), e.mass ? `${e.mass} kg` : null]]} />
      </Section>
      {e.modifiers?.length > 0 && (
        <Section title={t('database.sections.attributeBonuses')}>
          <ul className="grid grid-cols-1 gap-x-8 gap-y-0.5 text-sm text-fg sm:grid-cols-2">
            {e.modifiers.map((m: any, i: number) => (
              <li key={i} className="flex justify-between">
                <span className="text-fg-muted">{m.attr}</span>
                <span className={`font-medium ${m.value < 0 ? 'text-codex-hot' : 'text-emerald-600'}`}>{m.text || `${m.value > 0 ? '+' : ''}${m.value}`}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

function DiseaseDetail({ e }: { e: any }) {
  const { t } = useTranslation('calculation');
  return (
    <Section title={t('database.sections.survivalTemperature')}>
      <Stats rows={[
        [t('database.stats.minimumSurvival'), e.minTempC != null ? `${e.minTempC}°C` : null],
        [t('database.stats.maximumSurvival'), e.maxTempC != null ? `${e.maxTempC}°C` : null],
      ]} />
    </Section>
  );
}

function MaterialClassDetail({ e, onNav }: { e: any; onNav: (r: Ref) => void }) {
  const { t } = useTranslation('calculation');
  const refs: Ref[] = (e.materials || []).map((m: any) => ({ type: 'element' as const, id: m.id, name: m.name }));
  return (
    <Section title={t('database.sections.availableMaterials', { count: refs.length })}>
      <RefChips refs={refs} onNav={onNav} />
    </Section>
  );
}

function RoomDetail({ e }: { e: any }) {
  const { t } = useTranslation('calculation');
  if (!e.effect) return null;
  return (
    <Section title={t('database.sections.roomEffect')}>
      <p className="text-sm text-fg">{e.effect}</p>
    </Section>
  );
}

function DuplicantDetail({ e }: { e: any }) {
  const { t } = useTranslation('calculation');
  const b = e.biology;
  return (
    <>
      {b && (
        <Section title={t('database.sections.biologyPerDuplicant')}>
          <Stats rows={[
            [t('database.stats.oxygenConsumption'), t('database.units.gramsPerSecond', { value: Math.round(b.oxygenPerSec_g * 100) / 100 })],
            [t('database.stats.carbonDioxideOutput'), t('database.units.gramsPerSecond', { value: Math.round(b.co2PerSec_g * 100) / 100 })],
            [t('database.stats.foodRequirement'), t('database.units.kcalPerCycle', { value: Math.round(Math.abs(b.caloriesPerCycle) / 1000) })],
            [t('database.stats.bladder'), b.bladderIncreasePerSec ? t('database.values.cyclesUntilFull', { value: Math.round(100 / b.bladderIncreasePerSec / 600 * 10) / 10 }) : null],
          ]} />
        </Section>
      )}
      <Section title={t('database.sections.baseAttributes', { count: (e.attributes || []).length })}>
        <div className="grid grid-cols-1 gap-x-8 gap-y-1 text-sm text-fg sm:grid-cols-2">
          {(e.attributes || []).map((a: any, i: number) => (
            <div key={i} className="flex justify-between">
              <span className="text-fg-muted" title={a.desc}>{a.name}</span>
              <span className="font-medium">{a.baseValue}</span>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}
