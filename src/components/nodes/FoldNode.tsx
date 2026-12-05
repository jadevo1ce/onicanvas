import { useUnitPreferences } from '../../units/useUnitPreferences';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../../store';
import type { FoldNodeData } from '../../types';
import { processById, processScaleUnitLabel } from '../../data/processes';
import { iconUrl } from '../../data/database';
import { formatPowerW, powerSummaryForNodes } from '../../data/powerModel';
import { formatEnergyKJPerCycle } from '../../units/powerPresentation';
import { PowerNodeBadge, type PowerNodeBadgeModel } from './PowerNodeBadge';
import { processAnnotations } from '../../annotations/processAnnotations';
import { StatusList } from '../annotations/NodeAnnotations';
import { localizedSystemNodeName } from '../../data/systemTemplates';
import { localizedProcessUnit } from '../../i18n/processUnit';
import { withSolverStatusTitle } from '../../i18n/solverStatus';
import { mergeIndeterminateReasons } from '../../solver/determination';
import { localizedFoldMemberName } from '../detail/foldMemberPresentation';
import { CANVAS_COLOR_TOKENS as canvasColor } from '../../theme/canvasPalette';
import { foldDescendantNodeIds, foldProcessMembers } from '../foldGraphContext';

const handleCls = 'nodrag !h-2 !w-2 !min-w-0 !border-0 !bg-transparent !opacity-0';
const halo = { textShadow: '0 1px 3px var(--color-paper), 0 0 2px var(--color-paper)' };

// 驱动整合卡片(折叠,见 docs/fold-model.md):统一的圆角卡片(同其它画布节点)。
//  **上**:内部各驱动图标(不带名)+ 台数,横向排开;**下**:用户填入的名称。对外 I/O 经 data.fold 视觉边连边界物质。
//  内部实现存于 group.subgraph;求解时临时 flatten,这里只读子图驱动实时的 data.count。改名/画中画查看在详情面板。
export function FoldNode({ id, data, selected }: NodeProps) {
  useUnitPreferences();
  const { t, i18n } = useTranslation('interaction');
  const d = data as FoldNodeData;
  const locale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const displayName = localizedSystemNodeName(d, locale);
  const subgraphNodes = d.subgraph.nodes;
  const descendantNodeIds = new Set(foldDescendantNodeIds(d));
  const conflicted = useStore((s) => s.conflict?.nodeIds.some((nid) => descendantNodeIds.has(nid)) ?? false);
  const undet = useStore((s) => s.undetermined.some((nid) => descendantNodeIds.has(nid)));
  const solveDirty = useStore((s) => s.solveDirty);
  const solvedProcesses = useStore((s) => s.solveTrace.processes);
  const nodeReasons = useStore((s) => s.solveTrace.nodeReasons);
  const reason = !solveDirty && !conflicted && undet
    ? mergeIndeterminateReasons([...descendantNodeIds].map((nodeId) => nodeReasons?.[nodeId]))
    : undefined;

  // 内部驱动摘要：折叠后仍保留关键配置与附属设施，截图无需再展开画中画。
  const drivers = foldProcessMembers(d, id)
    .filter((member) => member.canvasVisible)
    .map(({ node: n }) => {
      const pd = n.data;
      const proc = processById.get(pd.processId);
      const annotations = proc ? processAnnotations(pd, proc, solvedProcesses[n.id]) : { statuses: [], visuals: [] };
      return {
        id: n.id,
        icon: pd.testDriver ? undefined : proc?.iconSrc ?? iconUrl(proc?.entityId ?? ''),
        name: localizedFoldMemberName(pd, proc, locale),
        count: solveDirty && !pd.pinned ? undefined : pd.count,
        unit: pd.testDriver ? '份' : processScaleUnitLabel(proc),
        pinned: !!pd.pinned,
        annotations,
      };
    })
    .filter((dr) => dr.name !== '');
  const driverColumns = Math.min(2, Math.max(1, drivers.length));
  const power = powerSummaryForNodes(subgraphNodes, solvedProcesses);
  const hasPower = Math.abs(power.netKJPerCycle) > 0.01 || power.consumedKJPerCycle > 0.01 || power.generatedKJPerCycle > 0.01 || power.unknownCount > 0;
  const powerLabel = power.unknownCount > 0 && Math.abs(power.netKJPerCycle) <= 0.01
    ? t('fold.energyPending')
    : `${power.unknownCount ? t('fold.knownPrefix') : ''}${power.netKJPerCycle >= 0 ? '+' : '-'}${formatEnergyKJPerCycle(Math.abs(power.netKJPerCycle))}${power.unknownCount ? t('fold.pendingSuffix') : ''}`;
  const powerBadge: PowerNodeBadgeModel | null = hasPower ? {
    label: powerLabel,
    secondary: power.unknownCount > 0
      ? t('fold.averagePower', { value: Math.abs(power.netW) > 0.01 ? t('fold.knownValue', { value: formatPowerW(power.netW) }) : t('nodes.pending') })
      : t('fold.averageNetPower', { value: formatPowerW(power.netW) }),
    tone: power.netKJPerCycle >= 0 ? 'positive' : 'negative',
    title: t('fold.powerTitle', {
      generated: formatEnergyKJPerCycle(power.generatedKJPerCycle),
      consumed: formatEnergyKJPerCycle(power.consumedKJPerCycle),
      average: formatPowerW(power.netW),
      pending: power.unknownCount ? t('fold.powerUnknownSuffix', { count: power.unknownCount }) : '',
    }),
  } : null;

  const border = conflicted ? canvasColor.danger : undet ? canvasColor.warning : selected ? canvasColor.selected : canvasColor.line;
  return (
    <div className="group relative">
      {selected && <img src="/oni-icons/select-marker.png" alt="" className="oni-select-caret" />}
      <Handle type="target" position={Position.Left} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
      <div className="oni-ranch-block flex flex-col items-center gap-1 rounded-[10px] px-2 py-2"
        style={{ border: `${selected || conflicted || undet ? 2 : 1.5}px solid ${border}`, background: 'transparent' }}
        title={withSolverStatusTitle(t('fold.openDetails'), reason)}>
        {/* 每个内部驱动是一个完整单元；一行最多两个驱动，折叠卡不重复内部辅助图标。 */}
        <div className="grid w-fit max-w-[324px] auto-rows-auto gap-x-2 gap-y-1"
          style={{ gridTemplateColumns: `repeat(${driverColumns}, max-content)` }}>
          {drivers.map((dr, index) => {
            const countLabel = dr.unit
              ? dr.count != null ? t('nodes.count', {
                value: Math.round(dr.count * 100) / 100,
                unit: localizedProcessUnit(dr.unit, dr.count),
              }) : t('nodes.pending')
              : '';
            const statuses = dr.annotations.statuses.filter((item) => item.id !== 'power.nameplate' && item.id !== 'power.average');
            const centerLast = drivers.length > 1 && drivers.length % 2 === 1 && index === drivers.length - 1;
            return (
              <div key={dr.id} className={`flex min-h-[60px] w-fit max-w-[158px] items-center gap-1.5 leading-tight ${centerLast ? 'col-span-2 justify-self-center' : ''}`}
                title={withSolverStatusTitle(`${dr.name}${countLabel ? ` ${countLabel}` : ''}`, !solveDirty ? nodeReasons?.[dr.id] : undefined)}>
                <div className="flex w-[64px] min-w-0 shrink-0 flex-col items-center justify-center">
                  {dr.icon
                    ? <img src={dr.icon} alt={dr.name} className="oni-mat-icon h-9 w-9 shrink-0 object-contain" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
                    : <span className="grid h-9 max-w-[64px] place-items-center px-1 text-center text-[10px] font-black leading-tight text-ink-soft">{t('fold.test')}</span>}
                  <span className="max-w-full break-words text-center text-[11px] font-bold text-ink" style={halo}>{dr.name}</span>
                  {countLabel && <span className={`whitespace-nowrap text-[10px] font-bold ${dr.pinned ? 'text-info' : 'text-accent'}`} style={halo}>{countLabel}</span>}
                </div>
                {statuses.length > 0 && (
                  <div className="flex w-fit max-w-[88px] min-w-0 items-center justify-center overflow-hidden">
                    <StatusList items={statuses} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {/* 下:用户填入的名称 */}
        <span className="text-center text-[14px] font-bold text-ink" style={halo}>{displayName}</span>
        {powerBadge && <PowerNodeBadge badge={powerBadge} />}
      </div>
      <Handle type="source" position={Position.Right} className={handleCls} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
    </div>
  );
}
