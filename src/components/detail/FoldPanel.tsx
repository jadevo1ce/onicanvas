import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../../store';
import { processById, processScaleUnitLabel } from '../../data/processes';
import { iconUrl } from '../../data/database';
import type { FoldNodeData, MaterialNodeData } from '../../types';
import { DetailPanel } from './DetailPanel';
import { DriverPanel } from './DriverPanel';
import { hideOnErr } from './chrome';
import {
  builtinSystemDefaultNames,
  builtinSystemTemplateForDefaultName,
  localizedSystemNodeName,
  SYSTEM_TEMPLATES,
} from '../../data/systemTemplates';
import { foldSystemContentRevision } from '../../data/userSystemTemplates';
import { OneCardSettingRow, TextField } from './primitives';
import { SquareCardGrid, SquareOptionCard } from './SquareOptionCard';
import { RecipeFlow, type IOPort } from '../recipe/RecipeFlow';
import { materialNodeDisplayName } from '../../data/itemMaterialDisplay';
import type { SupportedLocale } from '../../i18n';
import { localizedProcessUnit } from '../../i18n/processUnit';
import { localizedFoldMemberName } from './foldMemberPresentation';
import { foldGraphAtPath, foldProcessMembers } from '../foldGraphContext';

function NaturalSectionHeader({ title, summary }: { title: string; summary?: string }) {
  return (
    <div className="mb-2 mt-4 flex min-h-7 items-center gap-2 first:mt-0">
      <h3 className="text-[13px] font-bold text-ink">{title}</h3>
      {summary && <span className="text-[11px] text-ink-soft">{summary}</span>}
    </div>
  );
}

// 整合驱动(折叠卡片)详情面板:改名 + 内部各驱动(图标·名·台数) + 对外 I/O 物质 + 画中画/展开。
// 成员存放在真实子图中；求解时透明展开，详情操作必须使用完整 groupPath。见 docs/fold-model.md。
export function FoldPanel({ nodeId, groupPath = [], onClose, focusNodeId }: {
  nodeId: string;
  /** 包含该系统卡片的祖先路径；根画布卡片为空。 */
  groupPath?: readonly string[];
  onClose: () => void;
  /** 从画中画点击内部节点时，定位并展开同一张方卡的配置。 */
  focusNodeId?: string;
}) {
  const { t, i18n } = useTranslation('detail');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const nodes = useStore((s) => s.nodes);
  const edges = useStore((s) => s.edges);
  const unfoldGroup = useStore((s) => s.unfoldGroup);
  const renameGroup = useStore((s) => s.renameGroup);
  const saveFoldAsUserSystem = useStore((s) => s.saveFoldAsUserSystem);
  const userSystemTemplates = useStore((s) => s.userSystemTemplates);
  const setPreviewGroup = useStore((s) => s.setPreviewGroup);
  const setFoldMemberCanvasVisible = useStore((s) => s.setFoldMemberCanvasVisible);
  const previewGroup = useStore((s) => s.previewGroup);
  const [expandedNodeId, setExpandedNodeId] = useState<string | null>(focusNodeId ?? null);
  const expandedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!focusNodeId) return;
    setExpandedNodeId(focusNodeId);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      expandedRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }));
  }, [focusNodeId]);

  const containingGraph = foldGraphAtPath(nodes, edges, groupPath);
  if (!containingGraph) return null;
  const g = containingGraph.nodes.find((n) => n.id === nodeId);
  if (!g || g.data.kind !== 'group') return null;
  const d = g.data as FoldNodeData;
  const subgraphNodes = d.subgraph.nodes;
  const previewRootGroupId = groupPath[0] ?? nodeId;
  const previewing = previewGroup === previewRootGroupId;
  const explicitBuiltin = d.systemOrigin?.source === 'builtin'
    ? SYSTEM_TEMPLATES.find((template) => template.id === d.systemOrigin?.templateId)
    : undefined;
  // 旧存档没有 systemOrigin；名称与内置模板完全一致时仍按未修改内置节点处理。
  const legacyBuiltin = !d.systemOrigin
    ? builtinSystemTemplateForDefaultName(d.name)
    : undefined;
  const builtinTemplate = explicitBuiltin ?? legacyBuiltin;
  const displayName = localizedSystemNodeName(d, locale);
  const builtinModified = d.systemOrigin?.source === 'builtin'
    ? foldSystemContentRevision(d) !== d.systemOrigin.baselineRevision
    : false;
  const pristineBuiltin = !!builtinTemplate && !builtinModified;
  const normalizedName = d.name.trim().toLocaleLowerCase('zh-CN');
  const nameConflicts = [
    ...SYSTEM_TEMPLATES.flatMap(builtinSystemDefaultNames),
    ...userSystemTemplates.map((template) => template.name),
  ].some((name) => name.trim().toLocaleLowerCase('zh-CN') === normalizedName);

  const drivers = foldProcessMembers(d, nodeId)
    .map((member) => {
      const n = member.node;
      const pd = n.data;
      const proc = processById.get(pd.processId);
      return {
        id: n.id,
        ownerGroupId: member.ownerGroupId,
        icon: pd.testDriver ? undefined : proc?.iconSrc ?? iconUrl(proc?.entityId ?? ''),
        name: localizedFoldMemberName(pd, proc, locale),
        count: pd.count,
        unit: pd.testDriver
          ? t('selection.portionUnit')
          : localizedProcessUnit(processScaleUnitLabel(proc), pd.count ?? 1),
        isHeatProcess: proc?.kind === 'transition'
          || proc?.inputs.some((port) => port.materialId === 'Heat') === true
          || proc?.outputs.some((port) => port.materialId === 'Heat') === true,
        canvasVisible: member.canvasVisible,
      };
    })
    .filter((driver) => !!driver.name);
  const driverRows = Array.from(
    { length: Math.ceil(drivers.length / 3) },
    (_, index) => drivers.slice(index * 3, index * 3 + 3),
  );

  // 对外 I/O:本组的 fold 视觉边 → 另一端的物质。source===组=输出,target===组=输入。
  const materialInfo = (mid: string) => {
    const n = containingGraph.nodes.find((x) => x.id === mid) ?? subgraphNodes.find((x) => x.id === mid);
    if (n?.data.kind !== 'material') return null;
    const data = n.data as MaterialNodeData;
    return { materialId: data.materialId, name: materialNodeDisplayName(data) };
  };
  const ioEdges = containingGraph.edges.filter((e) => (e.data as { fold?: boolean })?.fold && (e.source === nodeId || e.target === nodeId));
  const inputs = ioEdges.filter((e) => e.target === nodeId).map((e) => materialInfo(e.source)).filter((m): m is { materialId: string; name: string } => !!m);
  const outputs = ioEdges.filter((e) => e.source === nodeId).map((e) => materialInfo(e.target)).filter((m): m is { materialId: string; name: string } => !!m);

  const flowInputs: IOPort[] = inputs.map(({ materialId, name }) => ({ materialId, amountLabel: name }));
  const flowOutputs: IOPort[] = outputs.map(({ materialId, name }) => ({ materialId, amountLabel: name }));

  return (
    <DetailPanel icon="/oni-icons/ui/tool/box.png" name={displayName} onClose={onClose} bodyClass="p-2.5">
      {builtinTemplate && (
        <div className="mb-2 flex min-h-9 items-center gap-2 bg-surface-subtle px-2.5 py-1.5">
          <span className="shrink-0 text-xs font-bold text-ink">{t('fold.builtinSystem')}</span>
          <span className="min-w-0 text-[10px] leading-snug text-ink-soft">
            {builtinModified
              ? (nameConflicts ? t('fold.modifiedRename') : t('fold.modifiedSave'))
              : t('fold.modifyToSave')}
          </span>
        </div>
      )}
      <OneCardSettingRow label={t('fold.name')} labelClassName="text-xs font-bold text-ink">
        <TextField key={`${locale}:${displayName}`} defaultValue={displayName} placeholder={t('selection.integratedDriver')}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          onBlur={(e) => {
            const nextName = e.target.value.trim();
            if (!nextName || nextName === displayName) return;
            renameGroup(nodeId, nextName);
          }}
          aria-label={t('fold.systemName')}
          className="h-12 w-full px-3 text-center text-sm font-bold text-ink" />
      </OneCardSettingRow>

      <NaturalSectionHeader title={t('fold.internalNodes')} summary={t('common.itemCount', { count: drivers.length })} />
      <div className="flex flex-col gap-2" data-fold-driver-cards>
        {driverRows.map((row) => {
          const expanded = row.find((driver) => driver.id === expandedNodeId);
          return (
            <div key={row[0]?.id} className="flex flex-col gap-2">
              <SquareCardGrid className="oni-fold-driver-grid">
                {row.map((driver) => {
                  const countLabel = driver.isHeatProcess
                    ? t('fold.heatProcess')
                    : driver.count != null
                      ? `× ${Math.round(driver.count * 100) / 100} ${driver.unit}`
                      : t('common.pending');
                  const detail = driver.canvasVisible ? countLabel : `${countLabel} · ${t('fold.canvasHidden')}`;
                  return (
                    <SquareOptionCard
                      key={driver.id}
                      iconSrc={driver.icon}
                      iconAlt={driver.name}
                      icon={driver.icon ? undefined : <span className="grid h-10 w-10 place-items-center text-[10px] font-black text-ink-soft">{t('common.test')}</span>}
                      title={driver.name}
                      detail={detail}
                      expanded={expandedNodeId === driver.id}
                      muted={!driver.canvasVisible}
                      onActivate={() => setExpandedNodeId((current) => current === driver.id ? null : driver.id)}
                      actionLabel={t('fold.driverAction', {
                        name: driver.name,
                        visibility: t(driver.canvasVisible ? 'fold.canvasShown' : 'fold.canvasHidden'),
                        action: t(expandedNodeId === driver.id ? 'fold.collapse' : 'fold.expand'),
                      })}
                      buttonProps={{ title: driver.name }}
                      className="oni-fold-driver-card"
                      iconClassName="h-10 w-10"
                      titleClassName={expandedNodeId === driver.id ? 'text-accent' : ''}
                    />
                  );
                })}
              </SquareCardGrid>
              {expanded && (
                <div ref={expandedRef} className="oni-fold-driver-editor px-1 py-2" data-fold-driver-editor={expanded.id}>
                  <div className="mb-2.5 flex items-center gap-2">
                    {expanded.icon ? (
                      <img src={expanded.icon} alt="" className="oni-icon h-8 w-8 shrink-0 object-contain" onError={hideOnErr} />
                    ) : (
                      <span className="grid h-8 w-8 shrink-0 place-items-center text-[9px] font-black text-ink-soft">{t('common.test')}</span>
                    )}
                    <div className="min-w-0 flex-1 text-[13px] font-bold text-accent">{expanded.name}</div>
                    <button type="button" onClick={() => setExpandedNodeId(null)}
                      className="flex h-7 w-7 items-center justify-center text-ink-soft transition hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/30"
                      aria-label={t('fold.collapseConfig', { name: expanded.name })}>
                      <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden="true">
                        <path d="m3.5 10 4.5-4.5 4.5 4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                    <button type="button" role="switch" aria-checked={expanded.canvasVisible}
                      aria-label={t(expanded.canvasVisible ? 'fold.hideFromCanvas' : 'fold.showOnCanvas', { name: expanded.name })}
                      title={t(expanded.canvasVisible ? 'fold.hideInFold' : 'fold.showInFold')}
                      data-fold-canvas-switch={expanded.id}
                      onClick={() => setFoldMemberCanvasVisible(expanded.ownerGroupId, expanded.id, !expanded.canvasVisible)}
                      className={`relative h-6 w-10 shrink-0 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/30 ${expanded.canvasVisible ? 'border-accent-fill bg-accent-fill' : 'border-divider bg-surface-hover'}`}>
                      <span aria-hidden="true"
                        className={`absolute left-[3px] top-[3px] h-4 w-4 rounded-full shadow-sm transition-transform ${expanded.canvasVisible ? 'translate-x-4 bg-on-accent' : 'translate-x-0 bg-surface-raised'}`} />
                    </button>
                  </div>
                  <DriverPanel nodeId={expanded.id} embedded />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {(inputs.length > 0 || outputs.length > 0) && (
        <>
          <NaturalSectionHeader title={t('fold.externalFlow')} summary={t('fold.flowSummary', { inputs: inputs.length, outputs: outputs.length })} />
          <div className="border border-divider bg-surface-glass">
            <RecipeFlow
              entityIcon="/oni-icons/ui/tool/box.png"
              entitySubLabel={t('fold.system')}
              inputs={flowInputs}
              outputs={flowOutputs}
              maxPortsPerRow={3}
            />
          </div>
        </>
      )}

      <NaturalSectionHeader title={t('fold.displayAndActions')} />
      <SquareCardGrid role="group" aria-label={t('fold.systemActions')}>
        <SquareOptionCard
          icon={(
            <svg viewBox="0 0 48 48" className="h-11 w-11 text-ink-soft" fill="none" aria-hidden="true">
              <rect x="7" y="11" width="34" height="25" stroke="currentColor" strokeWidth="2" />
              <rect x="26" y="25" width="15" height="12" fill="var(--color-surface-raised)" stroke="currentColor" strokeWidth="2" />
              <path d="M12 17h17M12 22h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          )}
          title={t(previewing ? 'fold.closePreview' : 'fold.openPreview')}
          detail={t(previewing ? 'fold.showing' : 'fold.viewInternal')}
          selected={previewing}
          onActivate={() => setPreviewGroup(previewing ? null : previewRootGroupId)}
          actionLabel={t(previewing ? 'fold.closePreview' : 'fold.openPreview')}
        />
        <SquareOptionCard
          icon={(
            <svg viewBox="0 0 48 48" className="h-11 w-11 text-ink-soft" fill="none" aria-hidden="true">
              <path d="M10 8h24l5 5v27H10z" stroke="currentColor" strokeWidth="2" />
              <path d="M17 8v11h15V8M17 40V27h15v13" stroke="currentColor" strokeWidth="2" />
            </svg>
          )}
          title={t('fold.saveToSystems')}
          detail={t(pristineBuiltin ? 'fold.availableAfterChanges' : nameConflicts ? 'fold.nameExists' : 'fold.saveAsCustom')}
          disabled={pristineBuiltin}
          onActivate={() => saveFoldAsUserSystem(nodeId, groupPath)}
          actionLabel={t('fold.saveToSystems')}
        />
        <SquareOptionCard
          icon={(
            <svg viewBox="0 0 48 48" className="h-11 w-11 text-ink-soft" fill="none" aria-hidden="true">
              <path d="M24 9v24M24 9l-7 7m7-7 7 7M10 29v10h28V29" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
          title={t('fold.unpack')}
          detail={t('fold.restoreNodes')}
          onActivate={() => unfoldGroup(nodeId, groupPath)}
          actionLabel={t('fold.unpack')}
        />
      </SquareCardGrid>
    </DetailPanel>
  );
}
