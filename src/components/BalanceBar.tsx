import { useUnitPreferences } from '../units/useUnitPreferences';
// 顶部「画布净流」纯图标展示:用白口(输入)/绿口(输出)游戏图标作段标 + 物质图标 + 带色数值(无卡片边框)。
// 汇总两类外部接口,按「物质 + 物品主要材料」净额合一（多材料物品不会互相抵消）:
//   ① 自动开口(无外部节点的开口物质):balance 的 net(<0 缺口=输入、>0 盈余=输出)。
//   ② 用白口/绿口(外部节点)显式创建的输入输出:value<0=输入、value>0=输出(auto 节点 value 由求解回填)。
// 例:肉食吃硬肉(食物节点 net −2.07)+ 屠宰产硬肉(产物节点 net +4.04)→ 合成净 +1.97,只在「输出」显示一次。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store';
import { iconUrl } from '../data/database';
import { flowLabel, flowDisplayValue, flowUnitLabel } from '../units/flowPresentation';
import { formatPowerW, powerSummaryForNodes, type PowerSummary } from '../data/powerModel';
import { formatEnergyKJPerCycle } from '../units/powerPresentation';
import type { ItemMaterialBinding } from '../types';
import { itemMaterialIdentityKey } from '../data/itemPhaseModel';
import { itemMaterialDisplayName } from '../data/itemMaterialDisplay';
import { selectionBalanceScope } from './balanceScope';
import { canvasMaterialFlowSummary } from './balanceSummary';
import { isTestMaterialId } from '../data/testNodes';

const halo = { textShadow: '0 1px 2px var(--color-paper), 0 0 3px var(--color-paper)' };
const EPS = 1e-3;
const splitFormattedValueUnit = (formatted: string) => {
  const separator = formatted.indexOf(' ');
  return separator < 0
    ? { value: formatted, unit: '' }
    : { value: formatted.slice(0, separator), unit: formatted.slice(separator + 1) };
};

// 段标:白口=输入、绿口=输出(直接用外部节点同款游戏图标)
function PortMarker({ dir }: { dir: 'in' | 'out' }) {
  const { t } = useTranslation('balance');
  return (
    <span className="oni-balance-entry oni-balance-marker flex shrink-0 flex-col items-center gap-0.5 leading-tight">
      <img src={dir === 'in' ? '/oni-icons/boundary/input.png' : '/oni-icons/boundary/output.png'} alt=""
        className="h-8 w-8 object-contain drop-shadow-sm" />
      <span className="text-[11px] font-bold text-ink-soft" style={halo}>{dir === 'in' ? t('flow.input') : t('flow.output')}</span>
    </span>
  );
}

function SelectionScopeMarker({ className = '' }: { className?: string }) {
  const { t } = useTranslation('balance');
  return (
    <span
      className={`oni-balance-entry oni-balance-scope flex shrink-0 flex-col items-center gap-0.5 leading-tight ${className}`}
      title={t('scope.title')}
      aria-label={t('scope.ariaLabel')}
    >
      <img src="/oni-icons/ui/tool/box.png" alt="" className="h-8 w-8 object-contain drop-shadow-sm" />
      <span className="text-[10px] font-black text-codex-maroon" style={halo}>{t('scope.label')}</span>
    </span>
  );
}

function HoverMaterialLabel({
  name,
  children,
  tone,
}: {
  name: string;
  children: ReactNode;
  tone: string;
}) {
  return (
    <span className="oni-balance-hover-label relative grid min-h-[22px] w-full place-items-center">
      <span
        className={`[grid-area:1/1] min-w-0 w-full text-[11px] font-bold transition-opacity duration-100 group-hover/balance-item:opacity-0 ${tone}`}
        style={halo}
      >
        {children}
      </span>
      <span
        className={`pointer-events-none [grid-area:1/1] line-clamp-2 min-w-0 w-full px-0.5 text-center text-[10px] font-bold leading-[1.05] [overflow-wrap:anywhere] opacity-0 transition-opacity duration-100 group-hover/balance-item:opacity-100 ${tone}`}
        style={halo}
      >
        {name}
      </span>
    </span>
  );
}

function FlowValueUnit({ materialId, amt, dir }: { materialId: string; amt: number; dir: 'in' | 'out' }) {
  return (
    <span className="oni-balance-value-unit flex flex-col items-center gap-px w-full min-w-0 text-center">
      <span className="oni-balance-value text-[11px] font-bold leading-none line-clamp-2 w-full [overflow-wrap:anywhere]">{dir === 'in' ? '−' : '+'}{flowDisplayValue(materialId, amt)}</span>
      <span className="oni-balance-unit text-[8px] font-semibold leading-tight text-ink-soft line-clamp-2 w-full [overflow-wrap:anywhere]">{flowUnitLabel(materialId)}</span>
    </span>
  );
}

function Item({ materialId, itemMaterial, displayName: explicitDisplayName, amt, dir }: { materialId: string; itemMaterial?: ItemMaterialBinding; displayName?: string; amt: number; dir: 'in' | 'out' }) {
  const displayName = explicitDisplayName ?? itemMaterialDisplayName(materialId, itemMaterial);
  const testMaterial = isTestMaterialId(materialId);
  return (
    <span className="oni-balance-entry oni-balance-item group/balance-item flex w-[52px] min-w-0 shrink-0 flex-col items-center gap-0.5 leading-tight" title={`${displayName} ${flowLabel(materialId, amt)}`}>
      {testMaterial
        ? <span className="grid h-8 w-full place-items-center overflow-hidden px-1 text-center text-[10px] font-black leading-tight text-ink-soft"><span className="line-clamp-2 w-full [overflow-wrap:anywhere]">{displayName}</span></span>
        : <img src={iconUrl(materialId)} alt="" className="h-8 w-8 shrink-0 object-contain"
            style={{ filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.18))' }} onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />}
      <HoverMaterialLabel name={displayName} tone={dir === 'in' ? 'text-danger' : 'text-success'}>
        <FlowValueUnit materialId={materialId} amt={amt} dir={dir} />
      </HoverMaterialLabel>
    </span>
  );
}

function PowerMetric({ label, value, unit, tone }: { label: string; value: string; unit: string; tone: string }) {
  return (
    <span
      className="oni-balance-entry oni-balance-power-metric group/balance-item flex w-[52px] min-w-0 shrink-0 flex-col items-center gap-0.5 leading-tight"
      title={`${label} ${value} ${unit}`.trim()}
    >
      <img src="/oni-icons/LogicWattageSensor.png" alt="" className="h-8 w-8 shrink-0 object-contain drop-shadow-sm" />
      <HoverMaterialLabel name={label} tone={tone}>
        <span className="oni-balance-value-unit flex flex-col items-center gap-px w-full min-w-0 text-center">
          <span className="oni-balance-value text-[11px] font-bold leading-none line-clamp-2 w-full [overflow-wrap:anywhere]">{value}</span>
          <span className="oni-balance-unit text-[8px] font-semibold leading-tight text-ink-soft line-clamp-2 w-full [overflow-wrap:anywhere]">{unit}</span>
        </span>
      </HoverMaterialLabel>
    </span>
  );
}

function PowerBlock({ summary, className = '' }: { summary: PowerSummary; className?: string }) {
  const { t } = useTranslation('balance');
  const unknownTooltip = summary.unknownCount
    ? t('power.unknownTooltipSuffix', { count: summary.unknownCount })
    : '';
  const net = splitFormattedValueUnit(formatEnergyKJPerCycle(Math.abs(summary.netKJPerCycle)));
  const generated = splitFormattedValueUnit(formatEnergyKJPerCycle(summary.generatedKJPerCycle));
  const consumed = splitFormattedValueUnit(formatEnergyKJPerCycle(summary.consumedKJPerCycle));
  const average = splitFormattedValueUnit(formatPowerW(Math.abs(summary.netW)));
  const powerMetrics = [
    { label: summary.unknownCount ? t('power.knownNetValue') : t('power.netValue'), value: `${summary.netKJPerCycle >= 0 ? '+' : '−'}${net.value}`, unit: net.unit, tone: summary.netKJPerCycle >= 0 ? 'text-success' : 'text-danger' },
    { label: t('power.generated'), value: `+${generated.value}`, unit: generated.unit, tone: 'text-success' },
    { label: t('power.consumed'), value: `−${consumed.value}`, unit: consumed.unit, tone: 'text-danger' },
    { label: t('power.averagePower'), value: `${summary.netW >= 0 ? '+' : '−'}${average.value}`, unit: average.unit, tone: summary.netW >= 0 ? 'text-success' : 'text-danger' },
  ];
  return (
    <div className={`oni-balance-power flex shrink-0 items-start gap-3 leading-tight ${className}`}
      title={`${t('power.tooltip', {
        generated: formatEnergyKJPerCycle(summary.generatedKJPerCycle),
        consumed: formatEnergyKJPerCycle(summary.consumedKJPerCycle),
        net: formatPowerW(summary.netW),
      })}${unknownTooltip}`}>
      <span className="oni-balance-entry oni-balance-power-marker flex shrink-0 flex-col items-center gap-0.5">
        <img src="/oni-icons/Power.png" alt="" className="h-8 w-8 object-contain drop-shadow-sm" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
        <span className="text-[11px] font-bold text-ink-soft" style={halo}>{t('power.label')}</span>
      </span>
      {powerMetrics.map((metric) => <PowerMetric key={metric.label} {...metric} />)}
    </div>
  );
}

type MobileFlowEntry = {
  key: string;
  materialId: string;
  itemMaterial?: ItemMaterialBinding;
  displayName?: string;
  amt: number;
  dir: 'in' | 'out';
};

function MobileSquareMetricTile({
  icon,
  name,
  value,
  unit,
  tone,
}: {
  icon: ReactNode;
  name: string;
  value: string;
  unit: string;
  tone: string;
}) {
  return (
    <div className="oni-mobile-square-tile flex min-w-0 flex-col items-center justify-center overflow-hidden text-center">
      <span className="grid h-9 place-items-center">{icon}</span>
      <span className="mt-0.5 w-full truncate px-0.5 text-[9px] font-semibold leading-tight text-ink" title={name}>{name}</span>
      <span className={`mt-0.5 max-w-full truncate whitespace-nowrap text-[11px] font-extrabold leading-tight ${tone}`}>{value}</span>
      <span className="mt-0.5 max-w-full truncate text-[8px] font-semibold leading-tight text-ink-soft">{unit}</span>
    </div>
  );
}

function MobileFlowTile({ entry }: { entry: MobileFlowEntry }) {
  const { materialId, itemMaterial, displayName: explicitDisplayName, amt, dir } = entry;
  const sign = dir === 'in' ? '−' : '+';
  const name = explicitDisplayName ?? itemMaterialDisplayName(materialId, itemMaterial);
  const icon = isTestMaterialId(materialId)
    ? <span className="grid h-9 max-w-[72px] place-items-center px-1 text-center text-[9px] font-black leading-tight text-ink-soft">{name}</span>
    : <img src={iconUrl(materialId)} alt="" className="h-9 w-9 object-contain drop-shadow-sm" />;

  return <MobileSquareMetricTile
    icon={icon}
    name={name}
    value={`${sign}${flowDisplayValue(materialId, amt)}`}
    unit={flowUnitLabel(materialId)}
    tone={dir === 'in' ? 'text-danger' : 'text-success'}
  />;
}

function MobileFlowSection({ dir, entries }: { dir: 'in' | 'out'; entries: MobileFlowEntry[] }) {
  const { t } = useTranslation('balance');
  return (
    <section className="py-6">
      <div className="mb-5 flex items-center gap-3">
        <img src={dir === 'in' ? '/oni-icons/boundary/input.png' : '/oni-icons/boundary/output.png'} alt="" className="h-12 w-12 object-contain drop-shadow-sm" />
        <div>
          <h2 className="m-0 text-[17px] font-bold text-ink">{dir === 'in' ? t('flow.input') : t('flow.output')}</h2>
          <p className="m-0 mt-0.5 text-[11px] font-semibold text-ink-soft">{t('flow.itemCount', { count: entries.length })}</p>
        </div>
      </div>
      {entries.length > 0 ? (
        <div className="oni-mobile-square-grid">
          {entries.map((entry) => <MobileFlowTile key={entry.key} entry={entry} />)}
        </div>
      ) : (
        <div className="grid min-h-24 place-items-center border border-dashed border-divider text-[12px] text-fg-muted">
          {dir === 'in' ? t('flow.emptyInput') : t('flow.emptyOutput')}
        </div>
      )}
    </section>
  );
}

function MobilePowerSection({ summary }: { summary: PowerSummary }) {
  const { t } = useTranslation('balance');
  const generated = splitFormattedValueUnit(formatEnergyKJPerCycle(summary.generatedKJPerCycle));
  const consumed = splitFormattedValueUnit(formatEnergyKJPerCycle(summary.consumedKJPerCycle));
  const net = splitFormattedValueUnit(formatEnergyKJPerCycle(Math.abs(summary.netKJPerCycle)));
  const average = splitFormattedValueUnit(formatPowerW(Math.abs(summary.netW)));
  const powerItems = [
    { label: summary.unknownCount ? t('power.knownNetValue') : t('power.netValue'), value: `${summary.netKJPerCycle >= 0 ? '+' : '−'}${net.value}`, unit: net.unit, tone: summary.netKJPerCycle >= 0 ? 'text-success' : 'text-danger' },
    { label: t('power.generated'), value: `+${generated.value}`, unit: generated.unit, tone: 'text-success' },
    { label: t('power.consumed'), value: `−${consumed.value}`, unit: consumed.unit, tone: 'text-danger' },
    { label: t('power.averagePower'), value: `${summary.netW >= 0 ? '+' : '−'}${average.value}`, unit: average.unit, tone: summary.netW >= 0 ? 'text-success' : 'text-danger' },
  ];
  return (
    <section className="border-t border-divider py-6">
      <div className="mb-5 flex items-center gap-3">
        <img src="/oni-icons/Power.png" alt="" className="h-12 w-12 object-contain drop-shadow-sm" />
        <div>
          <h2 className="m-0 text-[17px] font-bold text-ink">{t('power.label')}</h2>
          <p className="m-0 mt-0.5 text-[11px] font-semibold text-ink-soft">
            {t('power.average', { value: `${summary.netW >= 0 ? '+' : ''}${formatPowerW(summary.netW)}` })}{summary.unknownCount ? ` · ${t('power.unresolvedItems', { count: summary.unknownCount })}` : ''}
          </p>
        </div>
      </div>
      <div className="oni-mobile-square-grid">
        {powerItems.map((item) => (
          <MobileSquareMetricTile
            key={item.label}
            icon={<img src="/oni-icons/LogicWattageSensor.png" alt="" className="h-9 w-9 object-contain drop-shadow-sm" />}
            name={item.label}
            value={item.value}
            unit={item.unit}
            tone={item.tone}
          />
        ))}
      </div>
    </section>
  );
}

function DesktopBalanceDialog({
  inputs,
  outputs,
  power,
  selectionActive,
  onClose,
}: {
  inputs: MobileFlowEntry[];
  outputs: MobileFlowEntry[];
  power: PowerSummary;
  selectionActive: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation('balance');
  const { t: tCommon } = useTranslation('common');

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const title = selectionActive ? t('mobile.selectionTitle') : t('mobile.title');
  return createPortal(
    <div
      data-escape-layer="balance-details-modal"
      className="oni-desktop-only fixed inset-0 z-[95] flex items-center justify-center bg-overlay/55 p-6 backdrop-blur-[1px]"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="desktop-balance-dialog-title"
        className="oni-desktop-balance-dialog oni-system-card oni-floating-window flex max-h-[calc(100vh-3rem)] w-full max-w-[820px] flex-col overflow-hidden border"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-center gap-3 bg-surface-glass px-5 py-3">
          <h2 id="desktop-balance-dialog-title" className="min-w-0 flex-1 truncate text-[17px] font-semibold text-fg">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="oni-floating-close flex h-8 w-8 shrink-0 items-center justify-center text-3xl leading-none text-fg-muted transition-colors hover:text-fg"
            aria-label={tCommon('actions.close')}
          >
            ×
          </button>
        </header>
        <div className="mx-5 shrink-0 border-t border-divider" />
        <main className="oni-scroll flex-1 overflow-y-auto px-5 pb-5">
          <MobileFlowSection dir="in" entries={inputs} />
          <div className="border-t border-divider"><MobileFlowSection dir="out" entries={outputs} /></div>
          <MobilePowerSection summary={power} />
        </main>
      </section>
    </div>,
    document.body,
  );
}

export function BalanceBar() {
  useUnitPreferences();
  const { t } = useTranslation('balance');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopOpen, setDesktopOpen] = useState(false);
  const desktopStripRef = useRef<HTMLDivElement>(null);
  const tool = useStore((s) => s.tool);
  const balance = useStore((s) => s.balance);
  const poolBalance = useStore((s) => s.poolBalance);
  const materialSummaryPending = useStore((s) => (
    s.solveDirty || s.solveStatus !== 'idle' || s.solveIncomplete != null
  ));
  const nodes = useStore((s) => s.nodes);
  const edges = useStore((s) => s.edges);
  const solvedProcesses = useStore((s) => s.solveTrace.processes);
  const solveTrace = useStore((s) => s.solveTrace);
  const selectedScope = selectionBalanceScope(nodes, edges, solveTrace);
  const power = powerSummaryForNodes(selectedScope.active ? selectedScope.powerNodes : nodes, solvedProcesses);

  // 同一物质身份跨节点净额合一；多材料物品按主要材料分开。
  const netMap = new Map<string, { materialId: string; itemMaterial?: ItemMaterialBinding; displayName?: string; net: number }>();
  const add = (mid: string, itemMaterial: ItemMaterialBinding | undefined, signed: number, displayName?: string) => {
    const key = itemMaterialIdentityKey(mid, itemMaterial);
    const current = netMap.get(key);
    netMap.set(key, { materialId: mid, itemMaterial, displayName: current?.displayName ?? displayName, net: (current?.net ?? 0) + signed });
  };
  // 排队、运行或取消后待求时，旧账本和边 trace 都不属于当前配置。
  // 只暂停物质汇总；已完成求解中的独立健康分量与现有功率显示不受影响。
  if (!materialSummaryPending && selectedScope.active) {
    for (const entry of selectedScope.flowEntries) {
      if (Math.abs(entry.net) > EPS) add(entry.materialId, entry.itemMaterial, entry.net, entry.displayName);
    }
  } else if (!materialSummaryPending) {
    for (const entry of canvasMaterialFlowSummary(nodes, balance, poolBalance, solveTrace)) {
      if (Math.abs(entry.net) > EPS) {
        add(entry.materialId, entry.itemMaterial, entry.net, entry.displayName);
      }
    }
  }
  // 净 <−EPS = 输入(取正幅值)、净 >EPS = 输出;|净|≈0 = 已平衡(不显示)。同物质至多出现在一边。
  const inputs = [...netMap.values()].filter((entry) => entry.net < -EPS).map((entry) => ({ ...entry, amt: -entry.net })).sort((a, b) => b.amt - a.amt);
  const outputs = [...netMap.values()].filter((entry) => entry.net > EPS).map((entry) => ({ ...entry, amt: entry.net })).sort((a, b) => b.amt - a.amt);
  const hasInputs = inputs.length > 0;
  const hasOutputs = outputs.length > 0;
  const showPower = Math.abs(power.netW) > EPS || power.consumedW > EPS || power.generatedW > EPS || power.unknownCount > 0;
  const hasSummary = selectedScope.active || hasInputs || hasOutputs || showPower;
  const mobileInputs: MobileFlowEntry[] = [
    ...inputs.map((entry) => ({ ...entry, key: `i:${itemMaterialIdentityKey(entry.materialId, entry.itemMaterial)}`, dir: 'in' as const })),
  ];
  const mobileOutputs: MobileFlowEntry[] = [
    ...outputs.map((entry) => ({ ...entry, key: `o:${itemMaterialIdentityKey(entry.materialId, entry.itemMaterial)}`, dir: 'out' as const })),
  ];

  useEffect(() => {
    if (!hasSummary) return;
    const strip = desktopStripRef.current;
    if (!strip) return;
    const scrollHorizontally = (event: WheelEvent) => {
      if (strip.scrollWidth <= strip.clientWidth + 1) return;
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
        event.stopPropagation();
        return;
      }
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? strip.clientWidth : 1;
      event.preventDefault();
      event.stopPropagation();
      strip.scrollLeft += event.deltaY * scale;
    };
    strip.addEventListener('wheel', scrollHorizontally, { passive: false });
    return () => strip.removeEventListener('wheel', scrollHorizontally);
  }, [hasSummary]);

  useEffect(() => {
    if (!mobileOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setMobileOpen(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [mobileOpen]);

  // 顶部纯图标浮条,无外框。桌面端给左上角品牌水印留出一段空间;小屏仍从汉堡菜单右侧开始。
  //  对齐+滚动:第一段挂 `ml-auto` → 条目少时整体靠右(原药丸位置);条目多到撑满时 ml-auto 塌缩、内容左起、
  //  横向可滚(`overflow-x-auto`,避开 justify-end 溢出被裁的坑);滚动条用 `oni-hide-scroll` 隐藏(触控板/Shift+滚轮仍可滚)。
  return (
    <>
    {hasSummary && <div
      className={`oni-mobile-balance-strip oni-hide-scroll oni-mobile-only nopan nowheel ${tool === 'box' ? 'pointer-events-none' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={selectedScope.active ? t('mobile.openSelectionDetails') : t('mobile.openDetails')}
      onClick={() => setMobileOpen(true)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        setMobileOpen(true);
      }}
    >
      {selectedScope.active && <SelectionScopeMarker className="ml-auto" />}
      {hasInputs && (
        <div className={`${selectedScope.active ? '' : 'ml-auto'} flex shrink-0 items-start gap-3`}>
          <PortMarker dir="in" />
          {inputs.map((entry) => <Item key={`mi:${itemMaterialIdentityKey(entry.materialId, entry.itemMaterial)}`} materialId={entry.materialId} itemMaterial={entry.itemMaterial} displayName={entry.displayName} amt={entry.amt} dir="in" />)}
        </div>
      )}
      {hasOutputs && (
        <div className={`flex shrink-0 items-start gap-3 ${!selectedScope.active && !hasInputs ? 'ml-auto' : ''}`}>
          <PortMarker dir="out" />
          {outputs.map((entry) => <Item key={`mo:${itemMaterialIdentityKey(entry.materialId, entry.itemMaterial)}`} materialId={entry.materialId} itemMaterial={entry.itemMaterial} displayName={entry.displayName} amt={entry.amt} dir="out" />)}
        </div>
      )}
      {showPower && <PowerBlock summary={power} className={!selectedScope.active && !hasInputs && !hasOutputs ? 'ml-auto' : ''} />}
    </div>}

    {mobileOpen && (
      <section className="oni-mobile-page" aria-labelledby="mobile-balance-page-title">
        <header className="flex shrink-0 items-center px-5 pb-3 pt-5">
          <h1 id="mobile-balance-page-title" className="m-0 text-[18px] font-semibold tracking-[-0.01em] text-ink/84">
            {selectedScope.active ? t('mobile.selectionTitle') : t('mobile.title')}
          </h1>
        </header>
        <div className="mx-5 shrink-0 border-t border-divider" />
        <div className="oni-scroll flex-1 overflow-y-auto px-5 pb-28">
          <MobileFlowSection dir="in" entries={mobileInputs} />
          <div className="border-t border-divider"><MobileFlowSection dir="out" entries={mobileOutputs} /></div>
          <MobilePowerSection summary={power} />
        </div>
        <button type="button" onClick={() => setMobileOpen(false)} className="oni-mobile-primary-action oni-mobile-page-action">{t('mobile.done')}</button>
      </section>
    )}

    {desktopOpen && (
      <DesktopBalanceDialog
        inputs={mobileInputs}
        outputs={mobileOutputs}
        power={power}
        selectionActive={selectedScope.active}
        onClose={() => setDesktopOpen(false)}
      />
    )}

    {hasSummary && <div
      ref={desktopStripRef}
      className={`oni-desktop-only oni-balance-bar oni-hide-scroll nopan nowheel absolute left-16 right-2 top-3 z-20 flex cursor-pointer items-start gap-x-5 overflow-x-auto py-1 sm:left-[340px] ${tool === 'box' ? 'pointer-events-none' : ''}`}
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      aria-expanded={desktopOpen}
      aria-label={selectedScope.active ? t('mobile.openSelectionDetails') : t('mobile.openDetails')}
      title={selectedScope.active ? t('mobile.openSelectionDetails') : t('mobile.openDetails')}
      onClick={() => setDesktopOpen(true)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        setDesktopOpen(true);
      }}
    >
      {selectedScope.active && <SelectionScopeMarker className="ml-auto" />}
      {hasInputs && (
        <div className={`${selectedScope.active ? '' : 'ml-auto'} flex shrink-0 items-start gap-3`}>
          <PortMarker dir="in" />
          {inputs.map((entry) => <Item key={`i:${itemMaterialIdentityKey(entry.materialId, entry.itemMaterial)}`} materialId={entry.materialId} itemMaterial={entry.itemMaterial} displayName={entry.displayName} amt={entry.amt} dir="in" />)}
        </div>
      )}
      {hasOutputs && (
        <div className={`flex shrink-0 items-start gap-3 ${!selectedScope.active && !hasInputs ? 'ml-auto' : ''}`}>
          <PortMarker dir="out" />
          {outputs.map((entry) => <Item key={`o:${itemMaterialIdentityKey(entry.materialId, entry.itemMaterial)}`} materialId={entry.materialId} itemMaterial={entry.itemMaterial} displayName={entry.displayName} amt={entry.amt} dir="out" />)}
        </div>
      )}
      {showPower && <PowerBlock summary={power} className={!selectedScope.active && !hasInputs && !hasOutputs ? 'ml-auto' : ''} />}
    </div>}
    </>
  );
}
