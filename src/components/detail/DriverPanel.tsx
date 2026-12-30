import { automaticBatchDurationFactor, automaticBatchSupportOf } from '../../data/automaticBatchSupport';
import { OXYLITE_REFINERY_RECIPE_ID, OXYLITE_FORGE_RATE_FACTOR } from '../../data/oxyliteRefineryModel';
import { useUnitPreferences } from '../../units/useUnitPreferences';
import { hasSavedBiologicalHeat } from '../../data/retiredBiologicalHeat';
import { RetiredBiologicalHeatNotice } from '../RetiredBiologicalHeatNotice';
import { SquareCardGrid, SquareOptionCard } from './SquareOptionCard';
import { acceptsStudyTools, normalizeStudyToolsCount } from '../../data/researchModel';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { findNodeDeep, useStore } from '../../store';
import { isServiceVisitProcess, processById, processes, recipeOptionsForProcess, processScaleUnitLabel, recipeIdsOf, recipeOrderOf, recipeVariantLabel, usesBuildingScale, type Process } from '../../data/processes';
import { COMPOST_BUILDING_ID } from '../../data/compostModel';
import { recipePickerPresentationOf } from '../../data/recipePickerPresentation';
import type { ManualWorkConfig, ProcessNodeData } from '../../types';
import { RecipePicker, type RecipePickerItem } from '../recipe/RecipePicker';
import { RecipeFlow } from '../recipe/RecipeFlow';
import { DetailPanel } from './DetailPanel';
import { Row, Seg, CountField, OneCardSettingRow, TwoCardSettingRow, CalculationDisclosure, MetricRows, DraftNumberInput } from './primitives';
import { GeneratorTuneControl, REGISTRY, driverKindOf, type DriverActions, type DriverCtx, type DriverSpec, type FieldSpec } from './driverRegistry';
import { iconUrl, nameOf } from '../../data/database';
import { recipeCardPowerForProcess } from './recipePower';
import { formatPowerW, powerContributionForProcessNode } from '../../data/powerModel';
import { formatEnergyKJPerCycle } from '../../units/powerPresentation';
import {
  effectiveManualRecipePorts,
  manualWorkAttributeLabel,
  manualWorkProfileOf,
  manualWorkStats,
  fabricatorSupportOf,
  isManualFabricatorProcess,
  manualWorkUnitLabel,
} from '../../data/manualFabricatorModel';
import { OIL_WELL_ENTITY_ID } from '../../data/oilWellModel';
import { FOOD_DEHYDRATOR_ENTITY_ID, SMOKER_ENTITY_ID } from '../../data/smokerModel';
import { TestDriverPanel } from './TestDriverPanel';
import { useLocalPlacementViewport } from '../useLocalPlacementViewport';
import { localizedProcessTitle } from '../../i18n/game';
import type { SupportedLocale } from '../../i18n';
import { localizedProcessUnit } from '../../i18n/processUnit';
import { SpacedOutMark } from '../rocket/SpacedOutMark';
import { projectProcessNodeProviderPorts } from '../../calculation/integration/providerProjection';
import { isProcessPortIgnored, processPortKey } from '../../processPortState';
import type { IgnoredProcessPort } from '../../types';

// 选中驱动节点(建筑/小动物/植物/复制人/仿生人)时的统一配置面板。
//  按 driverKindOf 查 REGISTRY 拿声明式配置 → 渲染「警告 → 数量 → 字段 → 预览 → 附加」。
//  building 走 T1 配方式(RecipeSection,搬自旧 ProcessDetail);其余走配置式(搬自旧
//  Critter/Plant/DuplicantDetail,逐字保持)。心智:每个驱动面板都是「配置它的输入输出」。
export function DriverPanel({ nodeId, onClose, embedded = false }: {
  nodeId: string;
  onClose?: () => void;
  /** 折叠系统在自己的详情面板内展开时，复用配置正文而不再嵌套浮动面板。 */
  embedded?: boolean;
}) {
  useUnitPreferences();
  const { t, i18n } = useTranslation('detail');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const node = useStore((s) => findNodeDeep(s.nodes, nodeId));
  const setProcessCount = useStore((s) => s.setProcessCount);

  const data = node && node.data.kind === 'process' ? (node.data as ProcessNodeData) : undefined;
  const proc = data ? processById.get(data.processId) : undefined;
  const kind = proc ? driverKindOf(proc) : undefined;
  const spec: DriverSpec<any> | undefined = kind ? REGISTRY[kind] : undefined;
  const config = data && spec ? spec.readConfig(data) : undefined;

  // 首开无配置 → 写入 defaults(仅小动物/植物 autoInit;复制人/仿生人用默认显示、不落配置)。
  useEffect(() => {
    if (data && proc && spec?.autoInit && config === undefined && spec.defaults) {
      spec.writeConfig(useStore.getState() as unknown as DriverActions, nodeId, spec.defaults(proc));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId, config === undefined, kind]);

  if (data?.testDriver) {
    return <TestDriverPanel nodeId={nodeId} onClose={onClose} embedded={embedded} />;
  }
  if (!data || !proc || !spec || !kind) return null;
  if (spec.hasRecipeSection) return <RecipeSection nodeId={nodeId} onClose={onClose} embedded={embedded} />;

  const cfg = config ?? spec.defaults?.(proc);
  const N = data.count ?? 0;
  const ports = spec.ports ? spec.ports(proc, cfg) : { inputs: [], outputs: [] };
  const update = (patch: any) => {
    const merged = { ...cfg, ...patch };
    const norm = spec.normalize ? spec.normalize(merged, proc) : merged;
    spec.writeConfig(useStore.getState() as unknown as DriverActions, nodeId, norm);
  };
  const ctx: DriverCtx<any> = {
    nodeId, proc, entityId: proc.entityId, cfg, count: N, ports, update,
    getState: () => useStore.getState() as unknown as DriverActions,
  };
  const processIcon = proc.iconSrc ?? `/oni-icons/${proc.entityId}.png`;
  const fields = spec.fields ? spec.fields(ctx) : [];
  const unitWord = typeof spec.unitWord === 'function' ? spec.unitWord(ctx) : spec.unitWord ?? '';
  const showRecipeOverview = typeof spec.showRecipeOverview === 'function'
    ? spec.showRecipeOverview(ctx)
    : spec.showRecipeOverview ?? true;
  const countOneCardWidth = typeof spec.countOneCardWidth === 'function'
    ? spec.countOneCardWidth(ctx)
    : spec.countOneCardWidth;

  const content = (
    <>
      <div className="flex flex-col gap-2.5">
        {spec.warnings?.(ctx)}
        {!spec.hideCount && (
          <Row label={spec.countLabel ?? t('driver.quantity')} align={spec.countAlign} prominent>
            <CountField value={data.count} pinned={!!data.pinned} unit={unitWord}
              oneCardWidth={countOneCardWidth} max={spec.maxCount} countInput={data.countInput}
              onChange={(v, raw) => setProcessCount(nodeId, v, raw)} />
          </Row>
        )}
        {showRecipeOverview && <DriverRecipeOverview nodeId={nodeId} data={data} entityIcon={processIcon} ports={ports} />}
        {fields.map((f, i) => <FieldView key={i} f={f} ctx={ctx} />)}
        <PowerAccountingSection nodeId={nodeId} proc={proc} data={data} />
      </div>
      <FooterNote ctx={ctx} spec={spec} />
      {spec.extra?.(ctx)}
      {hasSavedBiologicalHeat(data) && <RetiredBiologicalHeatNotice />}
    </>
  );
  if (embedded) return <div className="oni-embedded-driver-panel">{content}</div>;
  return (
    <DetailPanel icon={processIcon} name={localizedProcessTitle(proc, proc.entityName, { locale })} onClose={onClose ?? (() => {})} bodyClass={spec.bodyClass}
      watermark={kind === 'rocket' ? <SpacedOutMark className="w-32 opacity-20" /> : undefined}>
      {content}
    </DetailPanel>
  );
}

// 驱动节点的当前输入输出卡：直接复用配方卡内部的流向图，以当前配置端口为唯一数据源。
function DriverRecipeOverview({ nodeId, data, entityIcon, ports }: {
  nodeId: string;
  data: ProcessNodeData;
  entityIcon: string;
  ports?: DriverCtx<any>['ports'];
}) {
  const { t } = useTranslation('detail');
  const setIgnored = useStore((s) => s.setProcessPortIgnored);
  const current = new Map<string, IgnoredProcessPort & { rate: number }>();
  try {
    for (const { port, rate } of projectProcessNodeProviderPorts(data)) {
      const key = processPortKey(port);
      const existing = current.get(key);
      if (!existing || Math.abs(rate) > Math.abs(existing.rate)) current.set(key, {
        materialId: port.materialId, itemMaterial: port.itemMaterial, direction: port.direction, rate,
      });
    }
  } catch { /* Incomplete drafts can still preview their configured domain ports. */ }
  if (current.size === 0 && ports) {
    for (const port of ports.inputs) current.set(`input:${port.materialId}`, { ...port, direction: 'input' });
    for (const port of ports.outputs) current.set(`output:${port.materialId}`, { ...port, direction: 'output' });
  }
  const visible = (port: { rate: number }) => Number.isFinite(port.rate) && Math.abs(port.rate) > 1e-9;
  const interactive = [...current.values()].filter(visible).map((port) => {
    const ignored = isProcessPortIgnored(data, port);
    const configured = (port.direction === 'input' ? ports?.inputs : ports?.outputs)
      ?.find((entry) => entry.materialId === port.materialId);
    return { ...port, ignored,
      maxAlternative: configured?.maxAlternative,
      toggleLabel: t(ignored ? 'driver.restorePort' : 'driver.ignorePort', { material: nameOf(port.materialId) }),
      onToggle: () => setIgnored(nodeId, port, !ignored),
    };
  });
  const order = (direction: 'input' | 'output') => {
    const configured = direction === 'input' ? ports?.inputs : ports?.outputs;
    const index = (materialId: string) => {
      const found = configured?.findIndex((port) => port.materialId === materialId) ?? -1;
      return found < 0 ? Infinity : found;
    };
    return interactive.filter((port) => port.direction === direction)
      .sort((left, right) => index(left.materialId) - index(right.materialId));
  };
  const inputs = order('input');
  const outputs = order('output');
  if (inputs.length === 0 && outputs.length === 0) return null;

  return (
    <section className="overflow-hidden border border-border bg-surface-subtle py-1.5 -mt-1.5" aria-label={t('driver.nodePorts')} title={t('driver.ignorePortHint')} data-driver-recipe-overview>
      <RecipeFlow entityIcon={entityIcon} inputs={inputs} outputs={outputs} active maxPortsPerRow={3} minPortRows={2} />
    </section>
  );
}

// 单个字段:node = 逃生舱直接渲染;group = 可折叠分区;seg = 标准单选(可选 width 包裹 / align)。
function FieldView({ f, ctx }: { f: FieldSpec<any>; ctx: DriverCtx<any> }) {
  if (f.show && !f.show(ctx)) return null;
  if (f.t === 'node') return <>{f.render(ctx)}</>;
  if (f.t === 'group') return <GroupView f={f} ctx={ctx} />;
  const seg = <Seg value={f.get(ctx.cfg) as any} options={f.options as any} wrap={f.wrap} onChange={(v) => ctx.update(f.set(v))} />;
  // 所有声明式选项默认进入统一的两卡宽控制轨；仅显式声明 standard 时保留兼容布局。
  // 这样新增节点不会因为忘写 layout 而退回旧的窄标签列。
  if (f.layout !== 'standard') {
    return <TwoCardSettingRow label={f.label}>{seg}</TwoCardSettingRow>;
  }
  return <Row label={f.label} align={f.align}>{f.width ? <div className={f.width}>{seg}</div> : seg}</Row>;
}

// 可折叠分区:把次要字段收进一个默认折叠的区域(▶/▼ 切换),保持主面板安静。空(子项全被 show 过滤掉)则不渲染。
function GroupView({ f, ctx }: { f: Extract<FieldSpec<any>, { t: 'group' }>; ctx: DriverCtx<any> }) {
  const { t } = useTranslation('detail');
  const [open, setOpen] = useState(f.defaultOpen ?? false);
  const visible = f.fields.filter((sf) => !sf.show || sf.show(ctx));
  if (visible.length === 0) return null;
  return (
    <section className="py-0.5">
      <button type="button" onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-9 w-full items-center gap-1.5 text-xs font-bold text-ink transition hover:text-accent">
        <span aria-hidden="true" className={`grid h-5 w-5 place-items-center text-ink-soft transition-transform ${open ? 'rotate-90' : ''}`}>
          <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none">
            <path d="m6 3.5 4.5 4.5L6 12.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>{f.label}
        {!open && <span className="ml-1 font-normal text-ink-soft/55">· {t('common.itemCount', { count: visible.length })}</span>}
      </button>
      {open && <div className="mt-2 flex flex-col gap-2.5">{visible.map((sf, i) => <FieldView key={i} f={sf} ctx={ctx} />)}</div>}
    </section>
  );
}

// 产出预览行已删(数量留空=0 时恒为 0、无意义,且与画布边的真实流量/食物卡重复)。
//  只保留「随配置而非数量」的机理脚注(繁殖间隔/一辈子蛋/占栏/台数 等)——这才是计算器的独有价值。
function FooterNote({ ctx, spec }: { ctx: DriverCtx<any>; spec: DriverSpec<any> }) {
  const { t } = useTranslation('detail');
  if (!spec.footer) return null;
  const content = spec.footer(ctx);
  if (content == null || content === false) return null;
  return (
    <CalculationDisclosure summary={t('driver.modelingNotes')} className="mt-2">
      {content}
    </CalculationDisclosure>
  );
}

const accountingNumber = (value: number, digits = 2): string => {
  const rounded = Math.round(value * (10 ** digits)) / (10 ** digits);
  return String(Object.is(rounded, -0) ? 0 : rounded);
};

function PowerAccountingSection({ nodeId, proc, data, className = '' }: {
  nodeId: string;
  proc: Process;
  data: ProcessNodeData;
  className?: string;
}) {
  const { t } = useTranslation('detail');
  const solved = useStore((state) => state.solveTrace.processes[nodeId]);
  const contribution = powerContributionForProcessNode(proc, data, solved);
  if (!contribution) return null;

  const { profile } = contribution;
  const exact = contribution.status === 'exact';
  const unit = proc.unitLabel ? localizedProcessUnit(proc.unitLabel, 1) : t('driver.unit');
  const rawScaleUnit = processScaleUnitLabel(proc);
  const scaleUnit = rawScaleUnit ? localizedProcessUnit(rawScaleUnit, contribution.scale ?? 1) : unit;
  const activeTimeUnit = isServiceVisitProcess(proc) ? t('driver.device') : unit;
  const basisWord = profile.basis === 'peak'
    ? t('driver.peak')
    : profile.basis === 'cycle-average'
      ? t('driver.average')
      : t('driver.operating');
  const value = (label: string, display: string, tone = 'text-ink') => (
    <div key={label} className="flex items-baseline justify-between gap-3 text-[11px]">
      <span className="text-ink-soft">{label}</span>
      <span className={`text-right font-mono font-semibold tabular-nums ${tone}`}>{display}</span>
    </div>
  );
  const headlinePower = profile.generatedW > 0
    ? t('driver.powerGenerated', { value: formatPowerW(profile.generatedW), unit })
    : t('driver.powerConsumed', { value: formatPowerW(profile.consumedW), unit });
  const headlineEnergy = exact
    ? profile.generatedW > 0 && contribution.generatedKJPerCycle != null
      ? formatEnergyKJPerCycle(contribution.generatedKJPerCycle)
      : profile.consumedW > 0 && contribution.consumedKJPerCycle != null
        ? formatEnergyKJPerCycle(contribution.consumedKJPerCycle)
        : t('driver.cycleEnergyPending')
    : t('driver.cycleEnergyPending');

  return (
    <CalculationDisclosure summary={`${headlinePower} · ${headlineEnergy}`} className={className}>
      <div className="flex flex-col gap-0.5">
        {profile.generatedW > 0 && value(t('driver.unitGeneratedPower', { basis: basisWord }), `${formatPowerW(profile.generatedW)}/${unit}`, 'text-success')}
        {profile.consumedW > 0 && value(t('driver.unitConsumedPower', { basis: basisWord }), `${formatPowerW(profile.consumedW)}/${unit}`, 'text-danger')}
        <div className="my-1 border-t border-divider" />
        {value(t(isServiceVisitProcess(proc) ? 'driver.totalService' : 'driver.effectiveScale'), exact && contribution.scale != null ? `${accountingNumber(contribution.scale, 3)} ${scaleUnit}` : t('common.pending'), exact ? 'text-ink' : 'text-warning')}
        {exact && contribution.activeUnitSecondsPerCycle != null
          ? value(t('driver.totalRuntime'), t('driver.runtimeValue', { value: accountingNumber(contribution.activeUnitSecondsPerCycle), unit: activeTimeUnit }))
          : null}
        {profile.generatedW > 0 && (exact && contribution.generatedKJPerCycle != null
          ? value(t('driver.cycleGeneration'), formatEnergyKJPerCycle(contribution.generatedKJPerCycle), 'text-success')
          : value(t('driver.cycleGeneration'), t('common.pending'), 'text-warning'))}
        {profile.consumedW > 0 && (exact && contribution.consumedKJPerCycle != null
          ? value(t('driver.cycleConsumption'), formatEnergyKJPerCycle(contribution.consumedKJPerCycle), 'text-danger')
          : value(t('driver.cycleConsumption'), t('common.pending'), 'text-warning'))}
        {profile.generatedW > 0 && (exact && contribution.averageGeneratedW != null
          ? value(t('driver.averageGeneration'), formatPowerW(contribution.averageGeneratedW), 'text-success')
          : value(t('driver.averageGeneration'), t('common.pending'), 'text-warning'))}
        {profile.consumedW > 0 && (exact && contribution.averageConsumedW != null
          ? value(t('driver.averageConsumption'), formatPowerW(contribution.averageConsumedW), 'text-danger')
          : value(t('driver.averageConsumption'), t('common.pending'), 'text-warning'))}
      </div>
      {profile.detail && <div className="mt-1.5 border-t border-divider pt-1.5 text-[10px] leading-snug text-ink-soft">{profile.detail}</div>}
      {!exact && <div className="mt-1.5 text-[10px] leading-snug text-warning">{t('driver.powerPendingHint')}</div>}
    </CalculationDisclosure>
  );
}

const manualNumber = (value: number, digits = 2): string => {
  const rounded = Math.round(value * (10 ** digits)) / (10 ** digits);
  return String(Object.is(rounded, -0) ? 0 : rounded);
};

export type ManualRecipeWorkControlProps = {
  entityId: string;
  config?: ManualWorkConfig;
  recipes: readonly Process[];
  selectedRecipeIds?: readonly string[];
  onChange: (config: ManualWorkConfig) => void;
};

function WorkConditionCard({ label, bonus, icon, active, onToggle }: {
  label: string;
  bonus: string;
  icon: string;
  active: boolean;
  onToggle: () => void;
}) {
  return (
    <SquareOptionCard
      iconSrc={icon} title={label} detail={bonus} selected={active}
      badge={active ? <span aria-hidden="true">✓</span> : undefined}
      onActivate={onToggle} buttonProps={{ 'aria-pressed': active }}
      titleClassName={active ? 'text-codex-maroon' : 'text-ink'}
      detailClassName={active ? 'text-accent tabular-nums' : 'text-ink-soft tabular-nums'} />
  );
}

export function OxyliteForgeWorkControl({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  const { t } = useTranslation('detail');
  return (
    <section className="mb-3 flex flex-col gap-2">
      <h3 className="text-xs font-bold text-ink">{t('driver.oxyliteWorkConditions')}</h3>
      <SquareCardGrid className="oni-work-condition-grid" role="group" aria-label={t('driver.oxyliteWorkConditions')}>
        <WorkConditionCard icon={iconUrl('ForgeTools')} label={t('driver.forgeTools')}
          bonus={t('driver.oxyliteForgeEffect', { factor: OXYLITE_FORGE_RATE_FACTOR })} active={active} onToggle={onToggle} />
      </SquareCardGrid>
    </section>
  );
}

export function AutomaticBatchSupportControl({ recipe, active, onToggle }: {
  recipe: Pick<Process, 'id' | 'entityId' | 'batchSeconds'>; active: boolean; onToggle: () => void;
}) {
  const { t } = useTranslation('detail');
  const support = automaticBatchSupportOf(recipe);
  if (!support || recipe.batchSeconds == null) return null;
  const tool = support === 'forge' ? t('driver.forgeTools') : t('driver.workshopTools');
  const duration = recipe.batchSeconds * automaticBatchDurationFactor(recipe, { fabricatorSupport: true });
  return (
    <section className="mb-3 flex flex-col gap-2">
      <h3 className="text-xs font-bold text-ink">{t('driver.oxyliteWorkConditions')}</h3>
      <SquareCardGrid className="oni-work-condition-grid" role="group" aria-label={t('driver.oxyliteWorkConditions')}>
        <WorkConditionCard icon={support === 'forge' ? iconUrl('ForgeTools') : iconUrl('WorkshopTools')}
          label={tool} bonus={t('driver.automaticBatchSupportEffect', { base: recipe.batchSeconds, duration })}
          active={active} onToggle={onToggle} />
      </SquareCardGrid>
    </section>
  );
}

function StudyToolsConditionCard({ count, onChange }: { count: number; onChange: (count: number) => void }) {
  const { t } = useTranslation('detail');
  const [draft, setDraft] = useState<string | null>(null);
  const previousCount = useRef(1);
  const active = count > 0;
  const update = (value: number) => {
    const next = normalizeStudyToolsCount(value);
    if (next > 0) previousCount.current = next;
    else if (count > 0) previousCount.current = count;
    if (next !== count) onChange(next);
  };
  const finishEditing = () => {
    if (draft != null && draft.trim() !== '' && Number.isFinite(Number(draft))) update(Number(draft));
    setDraft(null);
  };
  return <SquareOptionCard
    iconSrc={iconUrl('ResearchArchives')} title={t('driver.studyTools')}
    detail={t('driver.studyToolsRate')} selected={active}
    badge={active ? <span aria-hidden="true">✓</span> : undefined}
    onActivate={() => update(active ? 0 : previousCount.current)}
    buttonProps={{ 'aria-pressed': active }}
    className="oni-study-tools-tile"
    titleClassName={active ? 'text-codex-maroon' : 'text-ink'}
    detailClassName={active ? 'text-accent' : 'text-ink-soft'}
    footer={<div className="oni-study-tools-stepper">
      <button type="button" aria-label={t('driver.studyToolsDecrease')} disabled={count === 0}
        onClick={() => update(count - 1)}>−</button>
      <input type="number" inputMode="numeric" min={0} step={1} max={Number.MAX_SAFE_INTEGER}
        aria-label={t('driver.studyToolsCount')} value={draft ?? count}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={finishEditing}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
          if (event.key === 'Escape') { event.stopPropagation(); setDraft(null); }
        }} />
      <button type="button" aria-label={t('driver.studyToolsIncrease')} disabled={count === Number.MAX_SAFE_INTEGER}
        onClick={() => update(count + 1)}>+</button>
    </div>} />;
}

/**
 * 人工配方共享的复制人工作条件。保持为纯展示组件，便于静态检查；真正落盘和端口刷新
 * 由 RecipeSection 注入的 store action 完成。
 */
export function ManualRecipeWorkControl({
  entityId,
  config = {},
  recipes,
  selectedRecipeIds = [],
  onChange,
}: ManualRecipeWorkControlProps) {
  const { t } = useTranslation('detail');
  const profile = manualWorkProfileOf(entityId);
  if (!profile) return null;
  const selected = new Set(selectedRecipeIds);
  const manualRecipes = recipes.filter((recipe) => manualWorkStats(recipe, config).applicable);
  const recipe = manualRecipes.find((entry) => selected.has(entry.id)) ?? manualRecipes[0];
  if (!recipe) return null;
  const stats = manualWorkStats(recipe, config);
  const normalized = stats.normalized;
  const attributeLabel = manualWorkAttributeLabel(profile);
  const studyToolsCount = normalized.studyToolsCount ?? 0;
  const support = isManualFabricatorProcess(recipe) ? fabricatorSupportOf(entityId) : undefined;
  const supportName = support === 'workshop' ? t('driver.workshopTools')
    : support === 'forge' ? t('driver.forgeTools') : t('driver.cookingTools');
  const supportIcon = support === 'workshop' ? iconUrl('WorkshopTools')
    : support === 'forge' ? iconUrl('ForgeTools') : iconUrl('KitchenTools');
  const localizedWorkUnit = manualWorkUnitLabel(profile);
  const selectedManualCount = manualRecipes.filter((entry) => selected.has(entry.id)).length;
  const update = (patch: Partial<ManualWorkConfig>) => onChange({ ...config, ...patch });
  const commitAttribute = (raw: string) => {
    const value = Number(raw);
    if (Number.isFinite(value)) update({ attributeLevel: value });
  };
  const signedPercent = (value: number): string => {
    if (Math.abs(value) <= 1e-9) return '+ 0%';
    return `${value > 0 ? '+' : '−'} ${manualNumber(Math.abs(value) * 100)}%`;
  };
  const secondsLabel = (value: number, unit = t('driver.batchUnit')): string => t('driver.secondsPerUnit', { value: manualNumber(value, 2), unit });
  const formula = [
    t('driver.baseEfficiency'),
    profile.noAttribute ? '' : t('driver.attributeBonus', { attribute: attributeLabel, level: manualNumber(normalized.attributeLevel, 2), bonus: signedPercent(stats.attributeBonus) }),
    stats.lightBonus > 0 ? t('driver.lightBonus', { bonus: signedPercent(stats.lightBonus) }) : '',
    stats.laboratoryBonus > 0 ? t('driver.laboratoryBonus', { bonus: signedPercent(stats.laboratoryBonus) }) : '',
    stats.fabricatorDurationFactor != null ? t(stats.periodicDowntime?.nominalActiveSeconds != null ? 'driver.stagedSupportContribution' : 'driver.fabricatorSupportContribution', { tool: supportName, factor: manualNumber(stats.fabricatorDurationFactor, 2) }) : '',
    stats.studyToolsBonus > 0 ? t('driver.studyToolsContribution', { count: studyToolsCount, bonus: signedPercent(stats.studyToolsBonus) }) : '',
    stats.flatEfficiencyBonus > 0 ? t('driver.facilityBonus', { bonus: signedPercent(stats.flatEfficiencyBonus) }) : '',
  ].filter(Boolean).join(' · ');
  const workUnit = localizedWorkUnit ?? t('driver.batchUnit');
  const longTermLimited = stats.pipeLimited || stats.periodicDowntime != null;
  const calculationSummary = stats.workSeconds != null && selectedManualCount === 1
    ? t('driver.workSummary', { speed: manualNumber(stats.efficiencyMultiplier, 3), time: secondsLabel(stats.workSeconds, workUnit) })
    : t('driver.workSummaryCards', { speed: manualNumber(stats.efficiencyMultiplier, 3) });
  const metricRows = [
    { label: t('driver.workSpeed'), value: `×${manualNumber(stats.efficiencyMultiplier, 3)}` },
    stats.baseSeconds != null && stats.workSeconds != null && selectedManualCount === 1
      ? { label: t('driver.netWorkTime'), value: t('driver.netWorkValue', { time: secondsLabel(stats.workSeconds, workUnit), base: manualNumber(stats.baseSeconds, 2), unit: workUnit }) }
      : { label: t('driver.netWorkTime'), value: t('driver.seeRecipeCards') },
    ...((longTermLimited && stats.batchIntervalSeconds != null)
      ? [{ label: t(stats.periodicDowntime ? 'driver.longTermCycle' : 'driver.longTermBatchInterval'), value: secondsLabel(stats.batchIntervalSeconds, t(stats.periodicDowntime ? 'driver.cycleUnit' : 'driver.batchUnit')), tone: 'warning' as const }]
      : []),
    ...(longTermLimited
      ? [
          { label: t('driver.longTermThroughput'), value: `×${manualNumber(stats.throughputMultiplier, 3)}`, tone: 'warning' as const },
          { label: t('driver.activeDuty'), value: `${manualNumber(stats.activeDuty * 100, 1)}%`, tone: 'warning' as const },
        ]
      : []),
    ...(stats.periodicDowntime
      ? [{ label: t('driver.duplicantLabor'), value: secondsLabel(stats.periodicDowntime.laborSecondsPerCycle, t('driver.cycleMachineUnit')), tone: 'warning' as const }]
      : []),
  ];
  const modelNote = entityId === 'MetalRefinery'
    ? t('driver.modelNote.metalRefinery')
    : entityId === COMPOST_BUILDING_ID
      ? t('driver.modelNote.compost')
      : entityId === OIL_WELL_ENTITY_ID
        ? t('driver.modelNote.oilWell')
        : entityId === SMOKER_ENTITY_ID
          ? t('driver.modelNote.smoker')
          : entityId === FOOD_DEHYDRATOR_ENTITY_ID ? t('driver.modelNote.dehydrator') : t('driver.modelNote.default');

  return (
    <section className="mb-3 flex flex-col gap-2.5" data-manual-work-control={entityId}>
      <h3 className="text-xs font-bold text-ink">{t('driver.duplicantWork')}</h3>
      <div className="flex flex-col gap-2.5">
        {!profile.noAttribute && <OneCardSettingRow label={t('driver.operator')} labelClassName="text-xs font-bold text-ink">
          <div className="flex items-center gap-1.5">
            <DraftNumberInput value={normalized.attributeLevel} step={1}
              onCommit={commitAttribute}
              className="min-w-0 flex-1" />
            <span className="text-[11px] text-ink-soft">{t('driver.attribute', { attribute: attributeLabel })}</span>
          </div>
        </OneCardSettingRow>}
        {profile.forcedLit && (
          <div className="flex min-h-11 items-center gap-2 rounded-md bg-surface-subtle px-2 py-1.5 text-xs font-semibold text-ink-soft">
            <img src="/oni-icons/FloorLamp.png" alt="" width={28} height={28} className="h-7 w-7 shrink-0 object-contain" />
            {t('driver.ruinLit')}
          </div>
        )}
        {(!profile.forcedLit || profile.laboratoryBonusEligible || support || acceptsStudyTools(entityId)) && (
          <SquareCardGrid className="oni-work-condition-grid"
            role="group" aria-label={t('driver.duplicantWork')} data-work-condition-grid="">
            {!profile.forcedLit && (
              <WorkConditionCard icon="/oni-icons/FloorLamp.png" label={t('driver.litWorkspace')} bonus="+15%"
                active={normalized.lit} onToggle={() => update({ lit: !normalized.lit })} />
            )}
            {profile.laboratoryBonusEligible && (
              <WorkConditionCard icon="/oni-icons/AdvancedResearchCenter.png" label={t('driver.laboratory')} bonus="+10%"
                active={normalized.inLaboratory} onToggle={() => update({ inLaboratory: !normalized.inLaboratory })} />
            )}
            {support && (
              <WorkConditionCard icon={supportIcon}
                label={supportName} bonus={t(stats.periodicDowntime?.nominalActiveSeconds != null ? 'driver.stagedSupportDuration' : 'driver.fabricatorSupportDuration')}
                active={normalized.fabricatorSupport === true}
                onToggle={() => update({ fabricatorSupport: normalized.fabricatorSupport !== true })} />
            )}
            {acceptsStudyTools(entityId) && (
              <StudyToolsConditionCard count={studyToolsCount} onChange={(count) => update({ studyToolsCount: count })} />
            )}
          </SquareCardGrid>
        )}
        <CalculationDisclosure summary={calculationSummary}>
          <div className="mb-1 font-semibold text-ink">{formula}</div>
          <MetricRows rows={metricRows} />
          <p className="mt-2 leading-relaxed">{modelNote}</p>
        </CalculationDisclosure>
      </div>
    </section>
  );
}

// ── T1 配方式面板(建筑/泉/相变/蛋加工):选「这个节点跑哪些配方」+ 多配方溢出优先级 ──
//  搬自旧 ProcessDetail,行为逐字不变。点未加入的配方卡 → 合并进该节点。
function RecipeSection({ nodeId, onClose, embedded = false }: {
  nodeId: string;
  onClose?: () => void;
  embedded?: boolean;
}) {
  const { t, i18n } = useTranslation('detail');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const processData = useStore((s) => {
    const n = findNodeDeep(s.nodes, nodeId);
    return n && n.data.kind === 'process' ? (n.data as ProcessNodeData) : undefined;
  });
  const processId = useStore((s) => {
    const n = findNodeDeep(s.nodes, nodeId);
    return n && n.data.kind === 'process' ? (n.data as ProcessNodeData).processId : null;
  });
  const currentKey = useStore((s) => {
    const n = findNodeDeep(s.nodes, nodeId);
    return n && n.data.kind === 'process' ? recipeIdsOf(n.data as ProcessNodeData).join(',') : '';
  });
  const addRecipeToProcess = useStore((s) => s.addRecipeToProcess);
  const removeRecipeFromProcess = useStore((s) => s.removeRecipeFromProcess);
  const setRecipeOrder = useStore((s) => s.setRecipeOrder);
  const setProcessCount = useStore((s) => s.setProcessCount);
  const setRecipeHeatMode = useStore((s) => s.setRecipeHeatMode);
  const setManualWorkConfig = useStore((s) => s.setManualWorkConfig);
  const runPlacementAction = useLocalPlacementViewport(nodeId);

  if (!processId) return null;
  const proc = processById.get(processId);
  if (!proc) return null;
  const secondsLabel = (value: number, unit = t('driver.batchUnit')): string => t('driver.secondsPerUnit', { value: manualNumber(value, 2), unit });
  const current = new Set(currentKey ? currentKey.split(',') : []);
  const recipes = recipeOptionsForProcess(proc);
  const recipePresentation = recipePickerPresentationOf(proc.entityId);
  const orderedRecipeIds = processData ? recipeOrderOf(processData).filter((id) => current.has(id)) : [];
  const orderedRecipes = orderedRecipeIds.map((id) => processById.get(id)).filter((p): p is Process => !!p);
  const orderedSet = new Set(orderedRecipes.map((p) => p.id));
  const selectedRecipes = [
    ...orderedRecipes,
    ...recipes.filter((p) => current.has(p.id) && !orderedSet.has(p.id)),
  ];
  const selectedRecipeIds = selectedRecipes.map((p) => p.id);
  const hasHeatInput = selectedRecipes.some((recipe) => (
    effectiveManualRecipePorts(recipe, processData?.manualWork).inputs.some((port) => port.materialId === 'Heat')
  ));
  const heatMode = processData?.heatMode === 'ignore' ? 'ignore' : 'normal';
  const recipeItems: RecipePickerItem[] = recipes.map((p) => {
    const power = recipeCardPowerForProcess(p, processData);
    const effective = effectiveManualRecipePorts(p, processData?.manualWork);
    const workBadge = effective.stats.applicable && effective.stats.workSeconds != null
      ? (effective.stats.pipeLimited || effective.stats.periodicDowntime) && effective.stats.batchIntervalSeconds != null
        ? t('driver.workInterval', { work: manualNumber(effective.stats.workSeconds, 2), interval: manualNumber(effective.stats.batchIntervalSeconds, 2) })
        : secondsLabel(
            effective.stats.workSeconds,
            (effective.stats.profile && manualWorkUnitLabel(effective.stats.profile)) ?? t('driver.batchUnit'),
          )
      : undefined;
    return {
      id: p.id,
      title: recipeVariantLabel(p, recipes),
      ...recipePresentation?.itemMeta?.(effective.inputs),
      ...power,
      entityIcon: p.iconSrc ?? `/oni-icons/${p.entityId}.png`,
      inputs: effective.inputs,
      outputs: effective.outputs,
      badge: workBadge,
    };
  });
  const name = localizedProcessTitle(proc, proc.entityName, { locale });
  const processIcon = proc.iconSrc ?? `/oni-icons/${proc.entityId}.png`;
  const add = (pid: string) => {
    if (!current.has(pid)) runPlacementAction(() => addRecipeToProcess(nodeId, pid));
  };
  const remove = (pid: string) => runPlacementAction(() => removeRecipeFromProcess(nodeId, pid));
  const hasBuildingScale = usesBuildingScale(proc);
  const serviceVisits = isServiceVisitProcess(proc);
  const rawUnitWord = processScaleUnitLabel(proc);
  const unitWord = rawUnitWord
    ? localizedProcessUnit(rawUnitWord, processData?.count ?? 1)
    : t('driver.machineUnit');
  const countLabel = serviceVisits ? t('driver.serviceAmount') : t('driver.quantity');
  const manualProfile = manualWorkProfileOf(proc.entityId);
  const manualPreviewRecipe = recipes.find((entry) => manualWorkStats(entry, processData?.manualWork).applicable);
  const manualPreviewStats = manualPreviewRecipe
    ? manualWorkStats(manualPreviewRecipe, processData?.manualWork)
    : undefined;

  const fixedSingleRecipe = proc.entityId === OIL_WELL_ENTITY_ID;
  const content = (
    <>
      {hasBuildingScale && processData && (
        <section className="mb-3 flex flex-col gap-2.5">
          <h3 className="text-xs font-bold text-ink">{t('driver.quantity')}</h3>
          <div className="flex flex-col gap-2.5">
            <Row label={countLabel} prominent>
              <CountField value={processData.count} pinned={!!processData.pinned} unit={unitWord} oneCardWidth
                countInput={processData.countInput} onChange={(v, raw) => setProcessCount(nodeId, v, raw)} />
            </Row>
            <DriverRecipeOverview nodeId={nodeId} data={processData} entityIcon={processIcon} />
            <CalculationDisclosure summary={t('driver.quantitySummary')}>
              {t(serviceVisits ? 'driver.fixedServiceHint' : 'driver.quantityHint')}
            </CalculationDisclosure>
          </div>
        </section>
      )}
      {!hasBuildingScale && processData && <DriverRecipeOverview nodeId={nodeId} data={processData} entityIcon={processIcon} />}
      {processData && proc.id === OXYLITE_REFINERY_RECIPE_ID && (
        <OxyliteForgeWorkControl active={processData.manualWork?.fabricatorSupport === true}
          onToggle={() => setManualWorkConfig(nodeId, { fabricatorSupport: processData.manualWork?.fabricatorSupport !== true })} />
      )}
      {processData && automaticBatchSupportOf(proc) && (
        <AutomaticBatchSupportControl recipe={proc} active={processData.manualWork?.fabricatorSupport === true}
          onToggle={() => setManualWorkConfig(nodeId, { fabricatorSupport: processData.manualWork?.fabricatorSupport !== true })} />
      )}
      {processData && manualProfile && (
        <ManualRecipeWorkControl
          key={nodeId}
          entityId={proc.entityId}
          config={processData.manualWork}
          recipes={recipes}
          selectedRecipeIds={selectedRecipeIds}
          onChange={(config) => setManualWorkConfig(nodeId, config)}
        />
      )}
      {processData && hasHeatInput && (
        <section className="mb-3 flex flex-col gap-2.5">
          <h3 className="text-xs font-bold text-ink">{t('driver.heatAccounting')}</h3>
          <TwoCardSettingRow label={t('driver.heatInput')}>
            <Seg value={heatMode} onChange={(value) => setRecipeHeatMode(nodeId, value)}
              options={[{ v: 'normal', label: t('driver.includeHeat') }, { v: 'ignore', label: t('driver.ignoreHeat') }]} />
          </TwoCardSettingRow>
          <CalculationDisclosure summary={t(heatMode === 'normal' ? 'driver.heatIncludedSummary' : 'driver.heatIgnoredSummary')}>
            {t('driver.heatIgnoredHint')}
          </CalculationDisclosure>
        </section>
      )}
      {fixedSingleRecipe && (
        <CalculationDisclosure summary={t('driver.singleOilProcess')} className="mb-3">
          {t('driver.singleOilHint')}
        </CalculationDisclosure>
      )}
      <GeneratorTuneControl nodeId={nodeId} entityId={proc.entityId} framed />
      {processData && <PowerAccountingSection nodeId={nodeId} proc={proc} data={processData} className="mb-3" />}
      <RecipePicker
        title={t('driver.recipeCount', { count: recipes.length })}
        summary={manualPreviewStats ? t('driver.workSpeedValue', { value: manualNumber(manualPreviewStats.efficiencyMultiplier, 3) }) : undefined}
        items={recipeItems}
        selectedIds={selectedRecipeIds}
        mode="ordered-multi"
        minSelected={fixedSingleRecipe ? 1 : 0}
        onAdd={add}
        onRemove={remove}
        onReorder={(ids) => setRecipeOrder(nodeId, ids)}
        searchable={recipePresentation?.searchable}
        searchPlaceholder={recipePresentation?.searchPlaceholder}
        groups={recipePresentation?.groups}
      />
    </>
  );
  if (embedded) return <div className="oni-embedded-driver-panel">{content}</div>;
  return (
    <DetailPanel icon={processIcon} name={name} bodyClass="p-2.5" onClose={onClose ?? (() => {})}
      badge={current.size > 1 ? <span className="bg-accent-surface px-1.5 text-[11px] font-bold text-accent">{t('driver.recipeBadge', { count: current.size })}</span> : undefined}>
      {content}
    </DetailPanel>
  );
}
