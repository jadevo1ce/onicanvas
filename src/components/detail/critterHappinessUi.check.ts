// 小动物幸福度面板静态回归：node --import tsx src/components/detail/critterHappinessUi.check.ts
import { readFileSync } from 'node:fs';
import { critterFoods } from '../../data/critterModel';
import { i18n, initializeI18n } from '../../i18n';
import { fixedHappinessBracketKey } from './critter/CritterHappinessCardSection';
import { usesCritterCardPanel } from './critter/panelProfile';

const source = readFileSync(new URL('./driverRegistry.tsx', import.meta.url), 'utf8');
const driverPanel = readFileSync(new URL('./DriverPanel.tsx', import.meta.url), 'utf8');
const primitives = readFileSync(new URL('./primitives.tsx', import.meta.url), 'utf8');
const cycleEditor = readFileSync(new URL('./critterHappinessCycle/CritterHappinessCycleEditor.tsx', import.meta.url), 'utf8');
const cardHappiness = readFileSync(new URL('./critter/CritterHappinessCardSection.tsx', import.meta.url), 'utf8');
const cardFood = readFileSync(new URL('./critter/CritterFoodCardSection.tsx', import.meta.url), 'utf8');
const morphSettings = readFileSync(new URL('./critter/CritterEggChanceSection.tsx', import.meta.url), 'utf8');
const squarePicker = readFileSync(new URL('./SquareCardPicker.tsx', import.meta.url), 'utf8');
const squareCard = readFileSync(new URL('./SquareOptionCard.tsx', import.meta.url), 'utf8');
const panelProfile = readFileSync(new URL('./critter/panelProfile.ts', import.meta.url), 'utf8');
const happinessStart = source.indexOf('function CritterHappiness');
const happinessEnd = source.indexOf('// ── 小动物:站台劳动负荷', happinessStart);
const happinessPanel = source.slice(happinessStart, happinessEnd);
const critterStart = source.indexOf('// ── 小动物:野生/驯化');
const critterEnd = source.indexOf('// ── 复制人:', critterStart);
const critterFields = source.slice(critterStart, critterEnd);
const feedStart = source.indexOf('function CritterFeed');
const feedEnd = source.indexOf('// ── 小动物:处死年龄', feedStart);
const feedPanel = source.slice(feedStart, feedEnd);
const cullStart = source.indexOf('function CritterCull');
const cullEnd = source.indexOf('function CritterCountMode', cullStart);
const cullPanel = source.slice(cullStart, cullEnd);
const countModeStart = cullEnd;
const countModeEnd = source.indexOf('function CritterMilking', countModeStart);
const countModePanel = source.slice(countModeStart, countModeEnd);
const milkingStart = countModeEnd;
const milkingEnd = source.indexOf('function CritterMooRepro', milkingStart);
const milkingPanel = source.slice(milkingStart, milkingEnd);
let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

const fixedBracketCases = [
  { happiness: 10, zhCN: '快乐', en: 'Happy' },
  { happiness: 0, zhCN: '满足', en: 'Content' },
  { happiness: -1, zhCN: '郁闷', en: 'Glum' },
  { happiness: -10, zhCN: '痛苦', en: 'Miserable' },
] as const;
await initializeI18n();
await i18n.changeLanguage('en');
const englishFixedBrackets = fixedBracketCases.map(({ happiness }) => (
  String(i18n.t(fixedHappinessBracketKey(happiness), { ns: 'detail' }))
));
check('英文固定幸福度四档使用本地化名称且不含中文',
  englishFixedBrackets.every((label, index) => (
    label === fixedBracketCases[index].en && !/[\u3400-\u9fff]/u.test(label)
  )));
await i18n.changeLanguage('zh-CN');
check('中文固定幸福度四档保持原有名称', fixedBracketCases.every(({ happiness, zhCN }) => (
  i18n.t(fixedHappinessBracketKey(happiness), { ns: 'detail' }) === zhCN
)));

check('被叮咬作为幸福度 −1 的可切换选项',
  cardHappiness.includes("label={t('happiness.bitten')}")
  && cardHappiness.includes('value={-1}')
  && cardHappiness.includes('onToggle={(receiveBites) => ctx.update({ receiveBites })}'));
check('蚋虱自身不显示被叮咬幸福选项',
  cardHappiness.includes("ctx.entityId !== 'Mosquito'"));
check('物种专属食物幸福卡常驻灰显并随实际食物选择只读高亮',
  cardHappiness.includes('critterFoodHappinessBonus(ctx.entityId)')
  && cardHappiness.includes('critterFoodHappinessBonusActive(cfg, ctx.entityId)')
  && cardHappiness.includes("detail={t('happiness.foodEffect')}")
  && cardHappiness.includes('iconId={foodBonus.foodId}')
  && cardHappiness.includes('active={foodBonusActive}')
  && cardHappiness.includes('muted={readOnly && !active}')
  && cardHappiness.includes('readOnly'));
check('小动物主字段不再保留独立被叮咬分段',
  !critterFields.includes("label: '被蚋虱叮咬'")
  && !critterFields.includes("label: '消耗叮咬'"));
check('全部动物共享输入输出总览，蜂巢与疫病章鱼保留专用参数界面',
  critterFields.includes('showRecipeOverview: true')
  && ['Squirrel', 'HatchVeggie', 'Drecko', 'Pacu', 'Moo', 'Puft', 'Snail', 'CrabWood', 'Mosquito', 'Chameleon', 'PacuCleaner']
    .every((id) => usesCritterCardPanel(id))
  && ['BeeHive', 'Glom'].every((id) => !usesCritterCardPanel(id))
  && panelProfile.includes("const SPECIAL_CRITTER_PANEL_IDS = new Set(['BeeHive', 'Glom'])")
  && driverPanel.includes("typeof spec.showRecipeOverview === 'function'")
  && driverPanel.includes('spec.showRecipeOverview(ctx)')
  && driverPanel.includes('showRecipeOverview && <DriverRecipeOverview'));
check('全部有食谱动物使用三列添加式卡片，支持搜索、移除最后一项与拖拽优先级',
  feedPanel.includes('<CritterFoodCardSection ctx={ctx} foodRecipes={foodRecipes} />')
  && !feedPanel.includes('<RecipePicker')
  && cardFood.includes('data-critter-card-foods')
  && cardFood.includes('<SquareCardPicker')
  && squarePicker.includes("event.dataTransfer.effectAllowed = 'move'")
  && squarePicker.includes('reorder(sourceId, id)')
  && squarePicker.includes('grid grid-cols-3 gap-2')
  && cardFood.includes("selected.length > 1 ? 'max ' : ''")
  && cardFood.includes("ctx.update({ foodIds: next, ...(next.length === 0 ? { fed: false } : {}) })")
  && cardFood.includes("addLabel={t('critterFood.add')}"));
check('动物食物区在不喂时常驻并使用轻灰态，空列表无法切换为喂食',
  feedPanel.includes('const cardSelected = cfg.foodIds === undefined ? [...validFoods].slice(0, 1) : selected')
  && feedPanel.includes('fed: fed && cardSelected.length > 0')
  && feedPanel.includes('{foodRecipes.length > 0 && <CritterFoodCardSection')
  && cardFood.includes('muted={!ctx.cfg.fed}')
  && squarePicker.includes('muted={muted}')
  && squareCard.includes("${muted ? 'is-muted' : ''}")
  && source.includes('normalizeCritterFeeding(special)'));
check('哈奇大型食物目录继续完整支持搜索添加与优先级',
  critterFoods('Hatch').length > 12
  && new Set(critterFoods('Hatch').map((food) => food.id)).size === critterFoods('Hatch').length
  && usesCritterCardPanel('Hatch')
  && squarePicker.includes('{candidates.map((item) => (')
  && !squarePicker.includes('SEARCH_FIRST_THRESHOLD'));
check('中小目录及水生、飞行、挤奶和特殊产物动物均接入卡片面板',
  [
    ['HatchHard', 14],
    ['HatchVeggie', 74],
    ['HatchMetal', 9],
  ].every(([id, foodCount]) => critterFoods(String(id)).length === foodCount)
  && ['HatchHard', 'HatchVeggie', 'HatchMetal', 'Pacu', 'Drecko', 'Moo', 'Squid', 'SeaHorse'].every(usesCritterCardPanel));
check('动物状态与喂食切换统一靠右，并与两张方形食物卡同宽',
  critterFields.includes("layout: 'two-card'")
  && feedPanel.includes("<TwoCardSettingRow label={driverText('text.t022')}>")
  && driverPanel.includes("if (f.layout !== 'standard')")
  && primitives.includes('export function TwoCardSettingRow')
  && primitives.includes('export function DetailSettingRow')
  && primitives.includes("labelClassName = 'text-xs font-bold text-ink'")
  && primitives.includes('<DetailSettingRow label={label} labelClassName={labelClassName} controlSpan={2}>'));
check('动物后续二选与三选按钮统一使用两张方形卡片总宽度',
  ['text.t440', 'text.t442', 'text.t447', 'text.t450'].every((key) => {
    const start = critterFields.indexOf(`label: driverText('${key}')`);
    const field = critterFields.slice(start, start + 520);
    return start >= 0
      && field.includes("layout: 'two-card'");
  })
  && morphSettings.includes("<TwoCardSettingRow label={t('text.t065')}>")
  && source.includes("<TwoCardSettingRow label={driverText('text.t032')}>")
  && source.includes("{ v: 'auto', label: driverText('text.t033') }, { v: 'frac', label: driverText('text.t034') }, { v: 'int', label: driverText('text.t035') }"));
check('全部动物数量与常规提前处死输入统一为一张方形卡片宽度',
  critterFields.includes('countOneCardWidth: true')
  && driverPanel.includes("typeof spec.countOneCardWidth === 'function'")
  && driverPanel.includes('oneCardWidth={countOneCardWidth}')
  && primitives.includes("oneCardWidth ? 'oni-one-card-width' : 'w-24'")
  && source.includes("<OneCardSettingRow label={driverText('text.t025')} labelClassName=\"text-xs font-bold text-ink\">")
  && source.includes("placeholder={driverText('text.t026')}")
  && source.includes("driverText('text.t024')")
  && !source.includes('right-2 flex items-center text-[10px] text-ink-soft">成体周期'));
check('常规动物取整与提前处死说明从面板左侧起排并使用结果语义',
  source.includes("driverText('text.t031')")
  && source.includes("driverText('text.t028')")
  && source.includes("driverText('dynamic.d009'")
  && cullPanel.includes('<p className="text-[10px] leading-relaxed text-ink-soft">{note}</p>')
  && countModePanel.includes('<p className="text-[10px] leading-relaxed text-ink-soft">{note}</p>')
  && !cullPanel.includes('<CalculationDisclosure')
  && !countModePanel.includes('<CalculationDisclosure')
  && !source.includes('ml-auto text-[10px] leading-snug text-ink-soft'));
check('挤奶只常驻核心产量或状态，其余条件与种群假设折叠',
  milkingPanel.includes('<CalculationDisclosure summary={summary}>')
  && milkingPanel.includes("driverText('text.t036')")
  && milkingPanel.includes("driverText('text.t037')")
  && milkingPanel.includes("driverText('text.t038')")
  && milkingPanel.includes("driverText('jsx.j011')"));
check('植物与动物警告依赖 Callout 语义并使用安静文字操作',
  source.includes("<Callout tone=\"error\" title={driverText('text.t408')}>")
  && source.includes("driverText('jsx.j113')")
  && source.includes('<button type="button" onClick={() => ctx.getState().switchCritterEntity')
  && source.includes('border-0 bg-transparent p-0 font-bold text-accent')
  && !source.includes('🪤')
  && !source.includes('⚠ 当前主食')
  && !source.includes('ℹ 野生混合种群'));
check('常规动物进阶标题使用标准分区字样且空 footer 不生成下方分割线',
  driverPanel.includes('text-xs font-bold text-ink transition')
  && driverPanel.includes('const content = spec.footer(ctx)')
  && driverPanel.includes('if (content == null || content === false) return null'));
check('挤奶、繁殖、剪毛与物种专属开关统一使用两卡宽配置行',
  source.includes("<TwoCardSettingRow label={driverText('text.t040')}>")
  && (source.match(/<TwoCardSettingRow label=\{driverText\('text\.t015'\)\}>/g)?.length ?? 0) >= 2
  && source.includes("<TwoCardSettingRow label={driverText('text.t428')}>")
  && source.includes("<TwoCardSettingRow label={driverText('text.t431')}>")
  && source.includes("<TwoCardSettingRow label={driverText('text.t136')}>")
  && source.includes("<TwoCardSettingRow label={driverText('text.t143')}>")
  && ['text.t423', 'text.t425', 'text.t434', 'text.t437'].every((key) => {
    const start = critterFields.indexOf(`label: driverText('${key}')`);
    const field = critterFields.slice(start, start + 420);
    return start >= 0
      && field.includes("layout: 'two-card'");
  }));
check('幸福度节点同时声明幸福构成与被叮咬图覆盖',
  critterFields.includes('graph: [CRITTER_GRAPH_COVERAGE.happinessMode, CRITTER_GRAPH_COVERAGE.happinessCycle, CRITTER_GRAPH_COVERAGE.happyMods, CRITTER_GRAPH_COVERAGE.feeder, CRITTER_GRAPH_COVERAGE.receiveBites]'));
check('幸福度面板提供固定与变化切换',
  cardHappiness.includes("{ v: 'fixed', label: t('happiness.fixed') }")
  && cardHappiness.includes("{ v: 'cycle', label: t('happiness.cycle') }")
  && cardHappiness.includes('<CritterHappinessCycleEditor'));
check('全部常规动物幸福度使用与状态、喂食相同的两卡宽模式切换',
  happinessPanel.includes('return <CritterHappinessCardSection ctx={ctx} />')
  && cardHappiness.includes("<TwoCardSettingRow label={t('happiness.title')}>")
  && cardHappiness.includes('data-critter-card-happiness'));
check('动物正面与负面加成使用三列方卡并完整换行展示',
  cardHappiness.includes("<HappinessCardRail label={t('happiness.positive')}>")
  && cardHappiness.includes("<HappinessCardRail label={t('happiness.negative')}>")
  && cardHappiness.includes('<SquareCardGrid role="group" aria-label={label}>')
  && cardHappiness.includes('<SquareOptionCard')
  && !cardHappiness.includes('<SquareCardRail')
  && !cardHappiness.includes('w-[30%]')
  && !cardHappiness.includes('gap-2.5 border-t border-black/10 pt-2.5')
  && cardHappiness.includes("if (source === 'groomed')")
  && cardHappiness.includes("if (source === 'condo')")
  && cardHappiness.includes("'UnderwaterRanchStation'")
  && cardHappiness.includes("'AirBorneCritterCondo'"));
check('未生效负面卡保持中性，只有生效状态显示红色结果',
  cardHappiness.includes("value < 0 && active ? 'text-danger'")
  && !cardHappiness.includes("value < 0 ? 'text-danger'"));
check('固有驯化状态保持正常白卡，仅通过不可点击语义表达只读',
  cardHappiness.includes("onActivate={readOnly ? undefined")
  && cardHappiness.includes("className={readOnly ? 'cursor-default' : ''}")
  && !cardHappiness.includes('cursor-default opacity-70'));
check('动物幸福卡保留直饮器、叮咬、温度、拥挤与目标反推能力',
  cardHappiness.includes("isAquatic(ctx.entityId) ? 'UnderwaterMilkFeeder' : 'MilkFeeder'")
  && cardHappiness.includes('badgeIconId="Milk"')
  && cardHappiness.includes('badgeIconId="Ink"')
  && cardHappiness.includes('badgeIconId && (')
  && cardHappiness.includes('absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center')
  && !cardHappiness.includes('border border-black/10 bg-white/90 shadow-sm')
  && cardHappiness.includes('iconId="Mosquito"')
  && cardHappiness.includes('iconId="ui/temperature/heat_sink_blue"')
  && cardHappiness.includes('<HappinessCrowdingCard')
  && cardHappiness.includes('<HappinessCrowdingEditor')
  && cardHappiness.includes('data-crowding-editor')
  && cardHappiness.includes("<OneCardSettingRow label={t('happiness.overCapacity')}>")
  && cardHappiness.includes("<OneCardSettingRow label={t('happiness.deriveCrowding')}>")
  && cardHappiness.includes("value=\"\" placeholder={t('happiness.placeholder')}")
  && cardHappiness.includes('pointer-events-none absolute inset-y-0 right-2.5')
  && primitives.includes('export function OneCardSettingRow')
  && primitives.includes('controlSpan={1}')
  && cardHappiness.includes('text-2xl font-bold leading-none')
  && !cardHappiness.includes('HappinessCrowdingCard({ value, onChange'));
check('拥挤卡分别表达配置展开与负面加成生效',
  cardHappiness.includes('const effective = value > 0')
  && cardHappiness.includes('icon={<span className="flex h-12 w-14 items-center justify-center"')
  && cardHappiness.includes('selected={effective}')
  && cardHappiness.includes('expanded={expanded}')
  && cardHappiness.includes('onActivate={onClick}')
  && cardHappiness.includes("actionLabel={t('happiness.crowdingAction'")
  && squareCard.includes("aria-pressed={buttonProps?.['aria-pressed'] ?? (selected || undefined)}")
  && squareCard.includes("aria-expanded={expanded || buttonProps?.['aria-expanded']}"));
check('变化模式只显示繁殖与代谢倍率，不显示平均幸福度',
  cardHappiness.includes("t('happiness.breedingMetabolism'")
  && !cardHappiness.includes("cycleMode ? '平均 '"));
check('变化模式提供全局设施与消耗开关，并把区间勾选同步到全局配置',
  cardHappiness.includes("<HappinessCardRail label={t('happinessCycle.globalUses')} mutedLabel>")
  && cardHappiness.includes("mutedLabel ? 'text-ink-soft' : 'text-ink'")
  && cardHappiness.includes("cycleUseOptions.filter((option) => option.key !== 'condo')")
  && cardHappiness.includes("{ key: 'bitten' as const, label: t('happiness.bitten') }")
  && cardHappiness.includes("if (use === 'bitten') return cfg.receiveBites === true")
  && cardHappiness.includes("ctx.update({ receiveBites: active })")
  && cardHappiness.includes('MOSQUITO_BITE_VISITS_REQUIRED_PER_CYCLE')
  && cardHappiness.includes('MILK_FEEDER_KG_PER_CYCLE')
  && cardHappiness.includes('PARROT_FISH_FRESH_AIR_OXYGEN_KG_PER_CYCLE')
  && cardHappiness.includes('onToggleAllowedUse={toggleSegmentUse}')
  && cardHappiness.includes("patch.feeder = use")
  && cardHappiness.includes("patch.happyMods = { ...(cfg.happyMods ?? {}), [use]: true }"));
check('变化模式先配置区间允许使用，再显示全局设施与消耗',
  cardHappiness.indexOf('<CritterHappinessCycleEditor')
    < cardHappiness.indexOf("<HappinessCardRail label={t('happinessCycle.globalUses')} mutedLabel>"));
check('小动物公寓只保留在区间允许使用中，并由区间状态同步隐藏配置',
  cardHappiness.includes("{ key: 'condo' as const, label: t('happiness.critterCondo') }")
  && cardHappiness.includes("segments.some((segment) => segment.allowedUses?.condo === true)")
  && cardHappiness.includes('onChange={applyCyclePatch}'));
check('单一区间允许使用设置默认折叠并保留明确的开关状态',
  cycleEditor.includes('const [allowedUsesOpen, setAllowedUsesOpen] = useState(false)')
  && cycleEditor.includes("t('happinessCycle.allowedUsesSummary'")
  && cycleEditor.includes('selected.allowedUses?.[option.key] === true')
  && cycleEditor.includes('aria-pressed={active}')
  && cycleEditor.includes("allowedUsesOpen ? 'rotate-90' : ''")
  && cycleEditor.includes('text-xs font-bold text-ink-soft')
  && cycleEditor.includes('<SquareCardGrid role="group"')
  && squareCard.includes('grid grid-cols-3 gap-2'));
check('变化条宽度严格按区间时长分配',
  cycleEditor.includes('gridTemplateColumns: weighted.map((segment) => `${segment.durationSeconds}fr`).join(\' \')'));
check('正幸福度使用连续绿色深度，非正值恢复状态色',
  cycleEditor.includes('const positiveHappinessVisual = (happiness: number)')
  && cycleEditor.includes('happiness / 10')
  && cycleEditor.includes('const successShare = Math.round(10 + level * 18)')
  && cycleEditor.includes("color: 'var(--color-success)'")
  && cycleEditor.includes('color-mix(in srgb, var(--color-success-surface)')
  && cycleEditor.includes('bg-info-surface text-info')
  && cycleEditor.includes('bg-warning-surface text-warning')
  && cycleEditor.includes('bg-danger-surface text-danger'));
check('变化轨道使用低密度选中态并保留可读时间副文字',
  cycleEditor.includes("ring-1 ring-inset ring-accent")
  && cycleEditor.includes('text-[10px] tabular-nums opacity-80')
  && !cycleEditor.includes('text-[9px] tabular-nums'));
check('轨道按幸福度自动显示快乐、满足、郁闷和痛苦',
  cycleEditor.includes("return 'happinessCycle.miserable'")
  && cycleEditor.includes("return 'happinessCycle.glum'")
  && cycleEditor.includes("return 'happinessCycle.content'")
  && cycleEditor.includes("return 'happinessCycle.happy'")
  && cycleEditor.includes('t(trackSegmentTitleKey(segment))')
  && cycleEditor.includes('segment.happiness < 0')
  && cycleEditor.includes('trackSegmentDetail(segment, displaySeconds(segment.durationSeconds))'));
check('时间段作为可键盘切换的标签页并保留按时长分配的可视化',
  cycleEditor.includes('role="tablist"')
  && cycleEditor.includes('role="tab"')
  && cycleEditor.includes('aria-selected={active}')
  && cycleEditor.includes('tabIndex={active ? 0 : -1}')
  && cycleEditor.includes("event.key === 'ArrowRight'")
  && cycleEditor.includes("event.key === 'ArrowLeft'")
  && cycleEditor.includes('role="tabpanel"'));
check('添加与删除时间段均为变化条上方的安静文字操作',
  cycleEditor.indexOf("aria-label={t('happinessCycle.addSegment')}") < cycleEditor.indexOf("aria-label={t('happinessCycle.segmentsAria')}")
  && cycleEditor.indexOf("aria-label={t('happinessCycle.removeSegment')}") < cycleEditor.indexOf("aria-label={t('happinessCycle.segmentsAria')}")
  && cycleEditor.includes('hover:underline focus-visible:outline-none focus-visible:underline')
  && !cycleEditor.includes('＋ 添加区间')
  && !cycleEditor.includes('border border-black/15 bg-white px-2 py-1'));
check('变化编辑器只保留两条标准单行设置与必要操作',
  cycleEditor.includes("<OneCardSettingRow label={t('happinessCycle.happiness')}>")
  && cycleEditor.includes("<OneCardSettingRow label={t('happinessCycle.segmentDuration')}>")
  && cycleEditor.includes("aria-label={t('happinessCycle.removeSegment')}")
  && !cycleEditor.includes('selected.label')
  && !cycleEditor.includes('名称')
  && !cycleEditor.includes('说明（不参与计算）')
  && !cycleEditor.includes('食物仍由上方'));
check('编辑器不再生成或使用区间名称',
  !cycleEditor.includes('maxDefaultName')
  && !cycleEditor.includes('segment.label'));
check('区间数值复用详情面板草稿输入，不再维护本地输入实现',
  cycleEditor.includes('DraftNumberInput, OneCardSettingRow')
  && cycleEditor.match(/<DraftNumberInput/g)?.length === 2
  && !cycleEditor.includes('function DraftNumberField')
  && !cycleEditor.includes('h-9 w-full border border-black/15 bg-white/80')
  && !cycleEditor.includes('Number(event.target.value) || 0')
  && !cycleEditor.includes('Number(event.target.value) || 1'));
check('变化区间幸福度限制在 -10 到 +10',
  cycleEditor.includes('min={CRITTER_HAPPINESS_MIN}')
  && cycleEditor.includes('max={CRITTER_HAPPINESS_MAX}')
  && cycleEditor.includes('happiness: clampCritterHappiness(parsed)'));

if (failures) process.exit(1);
console.log('\n小动物幸福度 UI 全部通过 ✅');
