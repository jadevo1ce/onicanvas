import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store';
import { processById, processScaleUnitLabel } from '../data/processes';
import { iconUrl } from '../data/database';
import type { FoldNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import { DetailPanel } from './detail/DetailPanel';
import { hideOnErr } from './detail/chrome';
import { materialNodeDisplayName } from '../data/itemMaterialDisplay';
import { processNodeDisplayName } from '../data/testNodes';
import { localizedProcessTitle, officialGameName } from '../i18n/game';
import type { SupportedLocale } from '../i18n';
import { localizedProcessUnit } from '../i18n/processUnit';
import { localizedSystemNodeName } from '../data/systemTemplates';

function localizedMaterialName(materialId: string, current: string, locale: SupportedLocale): string {
  if (locale !== 'en') return current;
  const officialZh = officialGameName(materialId, { locale: 'zh-CN' });
  return officialZh === current ? officialGameName(materialId, { locale: 'en' }) ?? current : current;
}

// 多选(框选 ≥2 个节点)侧栏:列出所有被选中的节点(驱动显名+台数、物质显名)。
//  单选时仍由 LeftPanel 走各自的详情面板;这里只在多选时出现。
//  (后续「折叠为卡片」操作的入口也会放在这个面板,见 docs/折叠图讨论。)
export function SelectionPanel({ nodeIds, onClose }: { nodeIds: string[]; onClose: () => void }) {
  const { t, i18n } = useTranslation('detail');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const nodes = useStore((s) => s.nodes);
  const foldSelection = useStore((s) => s.foldSelection);
  const [name, setName] = useState('');
  const sel = nodeIds.map((id) => nodes.find((n) => n.id === id)).filter((n): n is NonNullable<typeof n> => !!n);

  type Row = { id: string; icon?: string; name: string; sub: string; kind: 'process' | 'material' | 'group' };
  const rows: Row[] = sel.map((n) => {
    if (n.data.kind === 'process') {
      const pd = n.data as ProcessNodeData;
      const proc = processById.get(pd.processId);
      const sub = pd.count != null
        ? `× ${Math.round(pd.count * 100) / 100} ${pd.testDriver
          ? t('selection.portionUnit')
          : localizedProcessUnit(processScaleUnitLabel(proc), pd.count)}`
        : t('common.pending');
      const currentName = processNodeDisplayName(pd, proc);
      return {
        id: n.id,
        icon: pd.testDriver ? undefined : proc?.iconSrc ?? `/oni-icons/${proc?.entityId}.png`,
        name: proc ? localizedProcessTitle(proc, currentName, { locale, userAuthored: !!pd.testDriver }) : currentName,
        sub: pd.testDriver ? `${sub} · ${t(pd.testDriver.discrete ? 'selection.integer' : 'selection.continuous')}` : sub,
        kind: 'process',
      };
    }
    if (n.data.kind === 'material') {
      const md = n.data as MaterialNodeData;
      return {
        id: n.id,
        icon: md.testMaterial ? undefined : iconUrl(md.materialId),
        name: md.testMaterial ? materialNodeDisplayName(md) : localizedMaterialName(md.materialId, materialNodeDisplayName(md), locale),
        sub: t(md.testMaterial ? 'selection.testMaterial' : 'selection.material'),
        kind: 'material',
      };
    }
    if (n.data.kind === 'group') {
      return { id: n.id, icon: '/oni-icons/ui/tool/box.png', name: localizedSystemNodeName(n.data as FoldNodeData, locale), sub: t('selection.integratedDriver'), kind: 'group' };
    }
    return { id: n.id, icon: '/oni-icons/ui/tool/box.png', name: t('selection.integratedDriver'), sub: t('selection.integratedDriver'), kind: 'group' };
  });
  const nProc = rows.filter((r) => r.kind === 'process').length;
  const nMat = rows.filter((r) => r.kind === 'material').length;

  return (
    <DetailPanel icon="/oni-icons/ui/tool/box.png" name={t('selection.title', { count: sel.length })} onClose={onClose} bodyClass="p-2.5">
      <div className="mb-2 text-[11px] text-ink-soft">
        {[nProc > 0 ? t('selection.driverCount', { count: nProc }) : null, nMat > 0 ? t('selection.materialCount', { count: nMat }) : null].filter(Boolean).join(' · ')}
      </div>

      {/* 整合为驱动:把这套节点聚合成一个命名的大驱动卡片(纯视觉聚合,见 docs/fold-model.md)。需 ≥1 个驱动。 */}
      <div className="mb-3 flex items-center gap-1.5">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('selection.namePlaceholder')}
          onKeyDown={(e) => { if (e.key === 'Enter' && nProc > 0) foldSelection(name); }}
          className="flex-1 border border-border bg-control px-2 py-1 text-[12px] font-bold text-fg outline-none placeholder:text-fg-subtle focus:border-accent focus:ring-2 focus:ring-focus-ring/25" />
        <button onClick={() => nProc > 0 && foldSelection(name)} disabled={nProc === 0}
          title={t(nProc === 0 ? 'selection.requiresDriver' : 'selection.foldHint')}
          className="shrink-0 border border-accent/45 bg-accent-surface px-3 py-1 text-[12px] font-bold text-accent transition enabled:hover:bg-accent-surface/80 disabled:cursor-not-allowed disabled:opacity-40">
          {t('selection.foldAction')}
        </button>
      </div>

      <div className="flex flex-col gap-1">
        {rows.map((r) => (
          <div key={r.id} className="flex items-center gap-2 border border-border bg-surface-subtle px-2 py-1.5">
            {r.icon
              ? <img src={r.icon} alt="" className="oni-icon h-7 w-7 shrink-0 object-contain" onError={hideOnErr} />
              : <span className="grid h-7 w-7 shrink-0 place-items-center text-[10px] font-black text-ink-soft">{t('common.test')}</span>}
            <span className="flex-1 truncate text-[12px] font-semibold text-ink">{r.name}</span>
            <span className="shrink-0 text-[11px] font-medium text-ink-soft">{r.sub}</span>
          </div>
        ))}
      </div>
    </DetailPanel>
  );
}
