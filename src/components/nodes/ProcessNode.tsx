import { temperatureFromC, temperatureSymbol } from '../../units/temperature';
import { useUnitPreferences } from '../../units/useUnitPreferences';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useCanvasPresentationStore as useStore } from '../canvasPresentationStore';
import type { ProcessNodeData } from '../../types';
import {
  processById,
  isServiceVisitProcess,
  processScaleUnitLabel,
  usesBuildingScale,
} from '../../data/processes';
import { iconUrl } from '../../data/database';
import { defaultRocketConfig } from '../../data/rocketModel';
import { RocketStackIcon } from '../rocket/RocketStackIcon';
import { SAP_TREE_ID } from '../../data/sapTreeModel';
import {
  defaultTransitionTemperatureC,
  hasCompleteTemperatureChange,
  isTemperatureChangeProcessId,
  normalizeTemperatureChangeNodeConfig,
  TEMPERATURE_CHANGE,
  TEMPERATURE_COOLING,
  TEMPERATURE_HEATING,
  temperatureChangeProcessDirection,
  transitionForProcessId,
} from '../../data/heatModel';
import { formatPowerW, powerContributionForProcessNode, type NodePowerContribution } from '../../data/powerModel';
import { formatEnergyKJPerCycle } from '../../units/powerPresentation';
import { PowerNodeBadge, type PowerNodeBadgeModel } from './PowerNodeBadge';
import { processAnnotations } from '../../annotations/processAnnotations';
import { hasBlockingStatus, StatusList, VisualStrip } from '../annotations/NodeAnnotations';
import { localizedProcessTitle } from '../../i18n/game';
import { localizedProcessUnit } from '../../i18n/processUnit';
import { withSolverStatusTitle } from '../../i18n/solverStatus';
import { CANVAS_COLOR_TOKENS as canvasColor } from '../../theme/canvasPalette';

const rnd = (n: number) => Math.round(n * 10) / 10;
// 连线 handle 保留(浮动边需要 source/target)但始终隐形 —— 不显示灰圆点
const handleCls = 'nodrag !h-2 !w-2 !min-w-0 !border-0 !bg-transparent !opacity-0';
const halo = { textShadow: '0 1px 3px var(--color-paper), 0 0 2px var(--color-paper)' };
// 食物按热量密度（kcal/kg）从高到低排序，越靠前越省食物

type InteractionT = TFunction<'interaction'>;

function powerBadge(
  contribution: NodePowerContribution | null,
  unitLabel: string,
  t: InteractionT,
  scaleUnitLabel = unitLabel,
  activeTimeUnit = unitLabel,
): PowerNodeBadgeModel | null {
  if (!contribution) return null;
  const profile = contribution.profile;
  const unit = localizedProcessUnit(unitLabel || '台', 1);
  const basis = profile.basis === 'peak' ? t('nodes.power.peak')
    : profile.basis === 'cycle-average' ? t('nodes.power.cycleAverage')
      : t('nodes.power.runtime');
  const unitParts = [
    profile.generatedW > 0 ? t('nodes.power.generated', { value: formatPowerW(profile.generatedW) }) : '',
    profile.consumedW > 0 ? t('nodes.power.consumed', { value: formatPowerW(profile.consumedW) }) : '',
  ].filter(Boolean).join(t('nodes.power.listSeparator'));
  const baseTitle = t('nodes.power.perUnit', {
    unit,
    basis,
    summary: unitParts,
    detail: profile.detail ? t('nodes.power.detailSuffix', { detail: profile.detail }) : '',
  });
  if (contribution.status !== 'exact') {
    const displayNet = profile.generatedW - profile.consumedW;
    return {
      label: t('nodes.power.energyPending'),
      tone: displayNet >= 0 ? 'positive' : 'negative',
      title: t('nodes.power.pendingTitle', { base: baseTitle }),
    };
  }
  const netEnergy = contribution.netKJPerCycle ?? 0;
  if (Math.abs(netEnergy) <= 1e-9
    && (contribution.generatedKJPerCycle ?? 0) <= 1e-9
    && (contribution.consumedKJPerCycle ?? 0) <= 1e-9) return null;
  const activity = contribution.scale != null ? t('nodes.power.actualScale', {
    value: rnd(contribution.scale),
    unit: localizedProcessUnit(scaleUnitLabel || unit, contribution.scale),
  }) : '';
  const runtime = contribution.activeUnitSecondsPerCycle != null
    ? t('nodes.power.totalRuntime', {
      value: rnd(contribution.activeUnitSecondsPerCycle),
      unit: localizedProcessUnit(activeTimeUnit || unit, contribution.activeUnitSecondsPerCycle),
    })
    : '';
  const energy = [
    (contribution.generatedKJPerCycle ?? 0) > 0 ? t('nodes.power.cycleGenerated', { value: formatEnergyKJPerCycle(contribution.generatedKJPerCycle ?? 0) }) : '',
    (contribution.consumedKJPerCycle ?? 0) > 0 ? t('nodes.power.cycleConsumed', { value: formatEnergyKJPerCycle(contribution.consumedKJPerCycle ?? 0) }) : '',
  ].filter(Boolean).join(t('nodes.power.listSeparator'));
  const average = t('nodes.power.averageNet', { value: formatPowerW(contribution.netAverageW ?? 0) });
  return {
    label: `${netEnergy >= 0 ? '+' : '-'}${formatEnergyKJPerCycle(Math.abs(netEnergy))}`,
    tone: netEnergy >= 0 ? 'positive' : 'negative',
    title: [baseTitle, activity, runtime, energy, average].filter(Boolean).join(t('nodes.power.sectionSeparator')),
  };
}

export function ProcessNode({ id, data, selected }: NodeProps) {
  useUnitPreferences();
  const { t, i18n } = useTranslation('interaction');
  const d = data as ProcessNodeData;
  const proc = processById.get(d.processId);
  const conflicted = useStore((s) => s.conflict?.nodeIds.includes(id) ?? false);
  const undet = useStore((s) => s.undetermined.includes(id)); // 台数尚未确认为唯一结果 → 琥珀
  const solveDirty = useStore((s) => s.solveDirty);
  const nodeReason = useStore((s) => s.solveTrace.nodeReasons?.[id]);
  const statusTitle = (title: string) => withSolverStatusTitle(title, !solveDirty && !conflicted && undet ? nodeReason : undefined);
  const solvedPowerState = useStore((s) => s.solveTrace.processes[id]);
  // 待配(pending)连接边 → 爆红:从物质目录加进来、还没选配方/配置覆盖该连接边的驱动节点。局部红,不阻断求解。
  const isInvalid = useStore((s) => s.edges.some((e) => (e.data as { pending?: boolean })?.pending && (e.source === id || e.target === id)));
  if (d.testDriver) {
    const visibleCount = solveDirty && !d.pinned ? undefined : d.count;
    const countText = visibleCount == null
      ? t('nodes.pending')
      : t('nodes.count', {
        value: Math.round(visibleCount * 100) / 100,
        unit: localizedProcessUnit('份', visibleCount),
      });
    const border = conflicted || isInvalid
      ? canvasColor.danger
      : undet
        ? canvasColor.warning
        : selected
          ? canvasColor.selected
          : canvasColor.line;
    return (
      <div className="group relative" data-test-driver>
        <Handle type="target" position={Position.Left} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
        <div className="oni-ranch-block relative flex min-w-[126px] flex-col items-center rounded-[10px] px-4 py-2 leading-tight"
          style={{ border: `${selected || conflicted || isInvalid || undet ? 2 : 1.5}px solid ${border}`, background: 'transparent' }}
          title={statusTitle(t('nodes.configureTestDriver'))}>
          {selected && <img src="/oni-icons/select-marker.png" alt="" className="oni-select-caret" />}
          <span className="max-w-[220px] break-words text-center text-[14px] font-bold text-ink" style={halo}>{d.testDriver.name}</span>
          <span className={`mt-1 whitespace-nowrap text-[11px] font-bold ${d.pinned ? 'text-info' : 'text-accent'}`} style={halo}>{countText}</span>
          <span className="mt-0.5 text-[10px] font-semibold text-ink-soft" style={halo}>{d.testDriver.discrete ? t('nodes.discrete') : t('nodes.continuous')}</span>
        </div>
        <Handle type="source" position={Position.Right} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
      </div>
    );
  }
  if (!proc) return null;
  const entityTitle = localizedProcessTitle(proc, proc.entityName, {
    locale: i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN',
  });

  // 注:蛋转化(孵化屠宰/自然失活)不再建过程节点 —— 改为从蛋直接拉 group 驱动边(见 store.addEggConversion)。
  const hasBuildingScale = usesBuildingScale(proc);
  const isDuplicantServiceBuilding = isServiceVisitProcess(proc);
  const scaleUnitLabel = processScaleUnitLabel(proc);
  const solvedActualScale = solvedPowerState?.actualScale;
  const annotations = processAnnotations(d, proc, solvedPowerState);
  const operationallyBlocked = hasBlockingStatus(annotations.statuses);
  const nodePower = powerContributionForProcessNode(proc, d, solvedPowerState);

  // 推动(吃满)算出的是分数台数(实际通量)；离散单位要建整数台，故显示「建⌈n⌉」+利用率
  const isDiscrete = !isDuplicantServiceBuilding
    && !(proc.kind === 'plant' && d.plant?.fractional === true)
    && (hasBuildingScale || ['critter', 'plant', 'duplicant'].includes(proc.kind));
  // 未计算不是“欠定”。关闭自动计算且配置已变化时，只隐藏求解器回填值；用户钉死的输入仍照常显示。
  const visibleCount = solveDirty && !d.pinned ? undefined : d.count;
  const fractional = visibleCount != null && Math.abs(visibleCount - Math.round(visibleCount)) > 1e-4;
  const displayCount = (unit: string) => visibleCount != null
    ? t('nodes.count', {
      value: Math.round(visibleCount * 100) / 100,
      unit: localizedProcessUnit(unit, visibleCount),
    })
    : t('nodes.pending');
  const countText = (() => {
    if (proc.kind === 'rocket') {
      const unit = localizedProcessUnit(scaleUnitLabel || '艘', 1);
      return visibleCount == null
        ? t('nodes.rocketUtilizationPending', { count: 1, unit })
        : t('nodes.rocketUtilization', {
          count: 1,
          unit,
          utilization: Math.max(0, Math.min(100, Math.round(visibleCount * 100))),
        });
    }
    if (visibleCount == null) return d.pinned ? null : t('nodes.pending');
    if (isDiscrete && fractional && !d.pinned) {
      const build = Math.ceil(visibleCount - 1e-6);
      return t('nodes.buildUtilization', {
        build,
        unit: localizedProcessUnit(scaleUnitLabel, build),
        utilization: Math.round((visibleCount / build) * 100),
      });
    }
    return t('nodes.count', {
      value: Math.round(visibleCount * 100) / 100,
      unit: localizedProcessUnit(scaleUnitLabel, visibleCount),
    }); // 固定值靠蓝色表示,求解值靠紫色表示,不另加 📌
  })();
  const hasCountUnit = !!scaleUnitLabel;

  // 裸过程节点：纯游戏图标 + 名，直接落在连线上。配置统一在左侧详情面板。
  // 升温(温度计+火)红、降温(温度计+雪花)蓝，与数据库 codex 一致
  const heating = proc.iconSrc?.includes('temp_up') || proc.iconSrc?.includes('sublimation');
  // 状态环:冲突/待配=红(有问题)、欠定=琥珀(解不唯一)。配合顶部 ConflictBanner。
  const statusRing = conflicted || isInvalid ? { boxShadow: `0 0 0 2px ${canvasColor.danger}`, borderRadius: 6, background: canvasColor.dangerSurface }
    : undet ? { boxShadow: `0 0 0 2px ${canvasColor.warning}`, borderRadius: 6, background: canvasColor.warningSurface }
    : undefined;

  // 温度相变：照搬数据库——温度计图标在上、相变温度在下；温度显示可用数据库默认值，热账仍按用户配置是否完整决定。
  if (proc.kind === 'transition' || isTemperatureChangeProcessId(proc.id)) {
    const isTemperatureChange = isTemperatureChangeProcessId(proc.id);
    const temperatureProcessDirection = temperatureChangeProcessDirection(proc.id);
    const tempReady = isTemperatureChange && hasCompleteTemperatureChange(d.temperatureChange);
    const cfg = isTemperatureChange ? normalizeTemperatureChangeNodeConfig(d.temperatureChange) : undefined;
    const transition = !isTemperatureChange && proc.kind === 'transition' ? transitionForProcessId(proc.id) : undefined;
    const hasDisplayTransitionTemp = transition?.temp != null;
    const tempDelta = cfg && tempReady ? cfg.toC - cfg.fromC : 0;
    const iconSrc = isTemperatureChange
      ? temperatureProcessDirection === 'heating'
        ? TEMPERATURE_HEATING.icon
        : temperatureProcessDirection === 'cooling'
          ? TEMPERATURE_COOLING.icon
          : !tempReady
        ? TEMPERATURE_CHANGE.icon
        : tempDelta < -1e-6
        ? '/oni-icons/transition/crew_state_temp_down.png'
        : '/oni-icons/transition/crew_state_temp_up.png'
      : proc.iconSrc ?? iconUrl(proc.entityId);
    const note = isTemperatureChange
      ? undefined
      : hasDisplayTransitionTemp
        ? t(proc.id.startsWith('tf:') ? 'nodes.forcedTransitionAt' : 'nodes.transitionAt', { value: Number(temperatureFromC(defaultTransitionTemperatureC(proc.id)).toFixed(2)), unit: temperatureSymbol() })
        : proc.note;
    const hot = isTemperatureChange
      ? temperatureProcessDirection === 'heating'
        || (temperatureProcessDirection === 'legacy' && tempDelta >= 0)
      : heating;
    return (
      <div className="group relative flex flex-col items-center px-1" title={statusTitle(entityTitle)} style={statusRing}>
        <Handle type="target" position={Position.Left} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
        <div className="relative">
          {selected && <img src="/oni-icons/select-marker.png" alt="" className="oni-select-caret" />}
          <img src={iconSrc} alt="" className="oni-mat-icon h-9 w-9 shrink-0 object-contain"
            onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
        </div>
        {note && <span className={`whitespace-nowrap text-[12px] font-bold ${hot ? 'text-codex-hot' : 'text-codex-cool'}`} style={halo}>{note}</span>}
        <Handle type="source" position={Position.Right} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
      </div>
    );
  }

  // 小动物 = 「养殖区块」：圈养设施图标 + ·状态标签（照搬游戏小动物状态面板）。点击节点开详情面板配置。
  if (proc.kind === 'critter' && d.critter) {
    // Excalidraw 线条卡片：描边、无白底；边色随状态(冲突=琥珀/选中=酒红/常态=铅笔灰，与连线同色)
    const ranchBorder = conflicted || isInvalid ? canvasColor.danger : undet ? canvasColor.warning : selected ? canvasColor.selected : canvasColor.line;
    const pwr = powerBadge(nodePower, proc.unitLabel, t, scaleUnitLabel, isDuplicantServiceBuilding ? '设备' : proc.unitLabel);
    return (
      <div className="group relative">
        <Handle type="target" position={Position.Left} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
        <div className="oni-ranch-block flex w-max max-w-[280px] flex-col gap-1.5 rounded-[10px] px-2.5 py-2"
          style={{ border: `${selected || conflicted || isInvalid || undet ? 2 : 1.5}px solid ${ranchBorder}`, background: 'transparent' }}
          title={statusTitle(t('nodes.openDetails'))}>
          {/* 上：左 图标+名+只数 ｜ 右 ·状态（无分隔线，游戏式纯文字列表） */}
          <div className="flex items-center gap-3">
            {/* 左：图标 + 名 + 只数（竖排居中，与物质/其它节点统一） */}
            <div className="flex w-[88px] shrink-0 flex-col items-center pt-0.5 leading-tight">
              <div className="relative">
                {selected && <img src="/oni-icons/select-marker.png" alt="" className="oni-select-caret" />}
                <img src={iconUrl(proc.entityId)} alt="" className="oni-mat-icon h-9 w-9 shrink-0 object-contain" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
              </div>
              <span className="mt-0.5 text-center text-[13px] font-bold leading-tight text-ink" style={halo}>{entityTitle}</span>
              <span className={`whitespace-nowrap text-[11px] font-bold ${d.pinned ? 'text-info' : 'text-accent'}`} style={halo}>{displayCount('只')}</span>
            </div>
            {/* 右：统一 Annotation 状态区。游戏原词与精确数值均由翻译器提供。 */}
            <StatusList items={annotations.statuses} />
          </div>
          {/* 下：统一 Annotation 图形区。顺序和设施由设置 binding 生成。 */}
          {(annotations.visuals.length > 0 || pwr) && (
            <div className="flex w-full max-w-full flex-wrap items-center gap-2 pl-0.5">
              {pwr && <PowerNodeBadge badge={pwr} />}
              <div className="min-w-0 flex-1 basis-0">
                <VisualStrip items={annotations.visuals} />
              </div>
            </div>
          )}
        </div>
        <Handle type="source" position={Position.Right} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
      </div>
    );
  }

  if (proc.entityId === SAP_TREE_ID) {
    const border = conflicted || isInvalid ? canvasColor.danger : undet ? canvasColor.warning : selected ? canvasColor.selected : canvasColor.line;
    return (
      <div className="group relative">
        <Handle type="target" position={Position.Left} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
        <div className="oni-ranch-block flex w-max max-w-[280px] flex-col gap-1.5 rounded-[10px] px-2.5 py-2"
          style={{ border: `${selected || conflicted || isInvalid || undet ? 2 : 1.5}px solid ${border}`, background: 'transparent' }}
          title={statusTitle(t('nodes.configureSapTree'))}>
          <div className="flex items-center gap-3">
            <div className="flex w-[88px] shrink-0 flex-col items-center leading-tight">
              <div className="relative">
                {selected && <img src="/oni-icons/select-marker.png" alt="" className="oni-select-caret" />}
                <img src={iconUrl(proc.entityId)} alt="" className="oni-mat-icon h-9 w-9 shrink-0 object-contain" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
              </div>
              <span className="mt-0.5 text-center text-[13px] font-bold leading-tight text-ink" style={halo}>{entityTitle}</span>
              <span className="text-[11px] font-bold text-info" style={halo}>{t('nodes.count', { value: 1, unit: localizedProcessUnit('棵', 1) })}</span>
            </div>
            <StatusList items={annotations.statuses} />
          </div>
          <VisualStrip items={annotations.visuals} />
        </div>
        <Handle type="source" position={Position.Right} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
      </div>
    );
  }

  // 植物 = 「种植区块」：Excalidraw 线条卡片。左=图标+名+株数，右=·种植状态。点击节点开详情面板配置。
  if (proc.kind === 'plant' && d.plant) {
    const plantBorder = conflicted || isInvalid ? canvasColor.danger : undet ? canvasColor.warning : selected ? canvasColor.selected : canvasColor.line;
    return (
      <div className="group relative">
        <Handle type="target" position={Position.Left} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
        <div className="oni-ranch-block flex w-max max-w-[280px] flex-col gap-1.5 rounded-[10px] px-2.5 py-2"
          style={{ border: `${selected || conflicted || isInvalid || undet ? 2 : 1.5}px solid ${plantBorder}`, background: 'transparent' }}
          title={statusTitle(t('nodes.openDetails'))}>
          <div className="flex items-center gap-3">
            <div className="flex w-[88px] shrink-0 flex-col items-center pt-0.5 leading-tight">
              <div className="relative">
                {selected && <img src="/oni-icons/select-marker.png" alt="" className="oni-select-caret" />}
                <img src={iconUrl(proc.entityId)} alt="" className="oni-mat-icon h-9 w-9 shrink-0 object-contain" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
              </div>
              <span className="mt-0.5 text-center text-[13px] font-bold leading-tight text-ink" style={halo}>{entityTitle}</span>
              <span className={`whitespace-nowrap text-[11px] font-bold ${d.pinned ? 'text-info' : 'text-accent'}`} style={halo}>{displayCount('株')}</span>
            </div>
            <StatusList items={annotations.statuses} />
          </div>
          <VisualStrip items={annotations.visuals} />
        </div>
        <Handle type="source" position={Position.Right} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
      </div>
    );
  }

  // 复制人 = 「驱动卡」：照搬养殖卡样式（描边盒 + 头像/名/人数 + ·只读状态）。配置(饥饿/电池/润滑)在详情面板里改。
  if (proc.kind === 'duplicant') {
    const dupeBorder = conflicted || isInvalid ? canvasColor.danger : undet ? canvasColor.warning : selected ? canvasColor.selected : canvasColor.line;
    return (
      <div className="group relative">
        <Handle type="target" position={Position.Left} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
        <div className="oni-ranch-block flex w-max max-w-[280px] flex-col gap-1.5 rounded-[10px] px-2.5 py-2"
          style={{ border: `${selected || conflicted || isInvalid || undet ? 2 : 1.5}px solid ${dupeBorder}`, background: 'transparent' }}
          title={statusTitle(t('nodes.openDetails'))}>
          <div className="flex items-center gap-3">
            <div className="flex w-[88px] shrink-0 flex-col items-center leading-tight">
              <div className="relative">
                {selected && <img src="/oni-icons/select-marker.png" alt="" className="oni-select-caret" />}
                <img src={iconUrl(proc.entityId)} alt="" className="oni-mat-icon h-9 w-9 shrink-0 object-contain" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
              </div>
              <span className="mt-0.5 whitespace-nowrap text-center text-[13px] font-bold leading-tight text-ink" style={halo}>{entityTitle}</span>
              <span className={`whitespace-nowrap text-[11px] font-bold ${d.pinned ? 'text-info' : 'text-accent'}`} style={halo}>{displayCount('人')}</span>
            </div>
            <StatusList items={annotations.statuses} />
          </div>
          <VisualStrip items={annotations.visuals} />
        </div>
        <Handle type="source" position={Position.Right} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
      </div>
    );
  }

  // 建筑 / 转化器 = 「驱动卡」：照搬养殖/种植卡的 Excalidraw 线条卡片（描边盒、无白底，边色随状态)。
  //  左=图标+建筑名+台数/运行模式（与小动物、植物、复制人数量同位），右=吞吐与状态摘要。
  const bldgBorder = conflicted || isInvalid || operationallyBlocked ? canvasColor.danger : undet ? canvasColor.warning : selected ? canvasColor.selected : canvasColor.line;
  const pwr = powerBadge(nodePower, proc.unitLabel, t, scaleUnitLabel, isDuplicantServiceBuilding ? '设备' : proc.unitLabel);
  return (
    <div className="group relative">
      <Handle type="target" position={Position.Left} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
      <div className="oni-ranch-block flex w-max max-w-[280px] flex-col gap-1.5 rounded-[10px] px-2.5 py-2"
        style={{ border: `${selected || conflicted || isInvalid || operationallyBlocked || undet ? 2 : 1.5}px solid ${bldgBorder}`, background: operationallyBlocked ? canvasColor.dangerSurface : 'transparent' }}
        title={statusTitle(t('nodes.openDetails'))}>
        <div className="flex items-center gap-3">
        {/* 左：图标 + 名 + 数量（竖排居中，与养殖/种植卡统一） */}
        <div className="flex w-[88px] shrink-0 flex-col items-center leading-tight">
          <div className="relative">
            {selected && <img src="/oni-icons/select-marker.png" alt="" className="oni-select-caret" />}
            {proc.kind === 'rocket' ? <RocketStackIcon config={d.rocket ?? defaultRocketConfig(proc.entityId)} /> : (
              <img src={proc.iconSrc ?? iconUrl(proc.entityId)} alt="" className="oni-mat-icon h-9 w-9 shrink-0 object-contain"
                onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
            )}
          </div>
          <span className="mt-0.5 text-center text-[13px] font-bold leading-tight text-ink" style={halo}>{entityTitle}</span>
          <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
            {hasCountUnit && countText && (
              <span className={`whitespace-nowrap text-[11px] font-bold ${d.pinned ? 'text-info' : 'text-accent'}`} style={halo}>{countText}</span>
            )}
          </div>
        </div>
        {/* 右：运行状态。物质流量统一只在线上显示，避免与边标签重复。 */}
        <div className="flex flex-col items-start gap-0.5 leading-tight">
          <StatusList items={annotations.statuses} />
        </div>
        </div>
        {(annotations.visuals.length > 0 || pwr) && (
          <div className="flex w-full max-w-full flex-wrap items-center gap-2 pl-0.5">
            {pwr && <PowerNodeBadge badge={pwr} />}
            <div className="min-w-0 flex-1 basis-0">
              <VisualStrip items={annotations.visuals} />
            </div>
          </div>
        )}
      </div>
      <Handle type="source" position={Position.Right} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
    </div>
  );
}
