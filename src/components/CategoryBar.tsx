// 底部分类栏：从建造菜单面板里分离出来，做成游戏建造菜单底栏式的「悬浮按钮」浮在画布上。
// 分类状态 cat 提升到 App，本组件与 Palette 共用。
import { useMemo } from 'react';
import { useReactFlow } from '@xyflow/react';
import { useTranslation } from 'react-i18next';
import { selectedNodesDeep, useStore } from '../store';
import { iconUrl, nameOf } from '../data/database';
import { localizedProcessTitle } from '../i18n/game';
import { processById } from '../data/processes';
import { buildEdgeSelectionPresentation } from '../explain/edgePresentation';
import { EdgeEndpointIcon } from './EdgeEndpointIcon';
import { materialNodeDisplayName } from '../data/itemMaterialDisplay';
import { processNodeDisplayName } from '../data/testNodes';
import { localizedSystemNodeName } from '../data/systemTemplates';
import { AutoSolveToggle } from './AutoSolveToggle';

export const CATS = [
  { key: 'building' },
  { key: 'solid' },
  { key: 'liquid' },
  { key: 'gas' },
  { key: 'critter' },
  { key: 'plant' },
  { key: 'food' },
  { key: 'item' },
  { key: 'duplicant' },
  { key: 'geyser' },
  { key: 'rocket' },
  { key: 'system' },
] as const;
export type CatKey = (typeof CATS)[number]['key'];

const halo = { textShadow: '0 1px 2px var(--color-paper), 0 0 2px var(--color-paper)' };
const catIcon = (c: (typeof CATS)[number]) => `/oni-icons/ui/cat/${c.key}.png`;

export function CategoryBar({ cat, setCat, paletteOpen, setPaletteOpen, onConfigureSelected }: {
  cat: CatKey;
  setCat: (c: CatKey) => void;
  paletteOpen: boolean;
  setPaletteOpen: (b: boolean) => void;
  onConfigureSelected: () => void;
}) {
  const { t: tCanvas, i18n } = useTranslation('canvas');
  const { t: tCommon } = useTranslation('common');
  const locale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  // 选中的节点：单选显示对应节点图标；框选多个节点时统一显示框选图标，避免误导成只选中了其中一个节点。
  const nodes = useStore((s) => s.nodes);
  const edges = useStore((s) => s.edges);
  const inspectedEdge = useStore((s) => s.inspectedEdge);
  const selectedNodes = useMemo(() => selectedNodesDeep(nodes).filter((node) => (
    node.data.kind === 'material'
    || node.data.kind === 'process'
    || node.data.kind === 'group'
  )), [nodes]);
  const selectedNode = selectedNodes[0];
  const selectedNodeInfo = useMemo(() => {
    if (selectedNodes.length > 1) {
      return { icon: '/oni-icons/ui/tool/box.png', name: tCanvas('selection.count', { count: selectedNodes.length }) };
    }
    const n = selectedNode;
    if (!n) return null;
    if (n.data.kind === 'material') {
      const id = n.data.materialId;
      return n.data.testMaterial
        ? { icon: null, name: materialNodeDisplayName(n.data) }
        : { icon: iconUrl(id), name: nameOf(id) };
    }
    if (n.data.kind === 'process') {
      const proc = processById.get(n.data.processId);
      return n.data.testDriver
        ? { icon: null, name: processNodeDisplayName(n.data, proc) }
        : proc ? {
          icon: proc.iconSrc ?? `/oni-icons/${proc.entityId}.png`,
          name: localizedProcessTitle(proc),
        } : null;
    }
    if (n.data.kind === 'group') return { icon: '/oni-icons/ui/tool/box.png', name: localizedSystemNodeName(n.data, locale) };
    return null;
  }, [locale, selectedNode, selectedNodes.length, tCanvas]);
  const selectedEdgeInfo = useMemo(() => (
    inspectedEdge ? buildEdgeSelectionPresentation(nodes, edges, inspectedEdge) : null
  ), [edges, inspectedEdge, nodes]);
  const deselectAll = useStore((s) => s.deselectAll);
  const { deleteElements } = useReactFlow();
  const hasSelection = !!selectedEdgeInfo || !!selectedNodeInfo;
  const selectedNodeIds = useMemo(() => selectedNodes.map((node) => node.id), [selectedNodes]);
  const configureLabel = selectedNodes.length > 1
    ? tCommon('actions.view')
    : selectedNode?.data.kind === 'material'
      ? tCommon('actions.connect')
      : tCommon('actions.configure');

  const deleteSelectedNodes = async () => {
    if (selectedNodeIds.length === 0) return;
    const result = await deleteElements({ nodes: selectedNodeIds.map((id) => ({ id })) });
    if (result.deletedNodes.length > 0) deselectAll();
  };

  return (
    <>
    <button type="button" onClick={() => { deselectAll(); setPaletteOpen(true); }}
      className="oni-mobile-add-button oni-mobile-only" aria-label={tCanvas('selection.openAddMenu')}>
      <span className="oni-mobile-add-disc" aria-hidden>＋</span>
      <span className="oni-mobile-add-label">{tCommon('actions.add')}</span>
    </button>
    {selectedNodeIds.length > 0 && (
      <div className="oni-mobile-selection-actions oni-mobile-only" role="toolbar" aria-label={tCanvas('selection.actionsLabel')}>
        <div className="oni-mobile-selection-action-group oni-mobile-selection-leading-actions">
          <button type="button" onClick={() => void deleteSelectedNodes()} className="oni-mobile-selection-action danger">{tCommon('actions.delete')}</button>
          <AutoSolveToggle className="oni-mobile-selection-auto-solve" />
        </div>
        <div className="oni-mobile-selection-action-group oni-mobile-selection-trailing-actions">
          <button type="button" onClick={deselectAll} className="oni-mobile-selection-action">{tCommon('actions.cancel')}</button>
          <button type="button" onClick={onConfigureSelected} className="oni-mobile-selection-action primary">{configureLabel}</button>
        </div>
      </div>
    )}
    {/* 照搬游戏：底部左侧一排「方形键帽」密排（不拉伸、不铺满整宽），图标 + 下方标签 */}
    <div className="oni-desktop-category-bar oni-desktop-only absolute bottom-3 left-3 z-20 flex items-end gap-2">
      {CATS.map((c) => {
        const label = tCanvas(`categories.${c.key}`);
        const on = cat === c.key && paletteOpen && !hasSelection; // 高亮=该分类菜单正打开着(关了/看节点或连线时不高亮)
        // 点分类:在看节点详情→回建造菜单并打开;同分类且开着→关闭(再次点同图标);否则切换并打开。
        const onClick = () => {
          if (hasSelection) { deselectAll(); setCat(c.key); setPaletteOpen(true); }
          else if (cat === c.key && paletteOpen) { setPaletteOpen(false); }
          else { setCat(c.key); setPaletteOpen(true); }
        };
        return (
          <button key={c.key} onClick={onClick} title={on ? tCanvas('category.activeTitle', { label }) : label}
            className="flex flex-col items-center gap-1.5">
            <span className={`oni-cat-float ${on ? 'on' : ''} flex h-16 w-16 items-center justify-center`}>
              <img src={catIcon(c)} alt="" className="h-12 w-12 object-contain" />
            </span>
            <span className={`text-[11px] font-bold leading-none ${on ? 'text-codex-maroon' : 'text-ink'}`} style={halo}>{label}</span>
          </button>
        );
      })}

      {/* 选中连线 → 用两端图标+方向箭头表示这条连线。 */}
      {selectedEdgeInfo && (
        <button onClick={deselectAll} title={tCanvas('selection.returnToBuildMenuTitle', { route: selectedEdgeInfo.route })}
            aria-label={tCanvas('selection.returnToBuildMenuAria', { name: selectedEdgeInfo.shortName })}
            className="flex flex-col items-center gap-1.5">
          <span className="oni-cat-float on flex h-16 w-16 items-center justify-center">
            <EdgeEndpointIcon sourceIcon={selectedEdgeInfo.sourceIcon} targetIcon={selectedEdgeInfo.targetIcon} size="bar" />
          </span>
          <span className="line-clamp-1 max-w-[84px] text-[11px] font-bold leading-none text-codex-maroon" style={halo}>{selectedEdgeInfo.shortName}</span>
        </button>
      )}

      {/* 单选显示节点图标；框选多个节点显示框选图标，点它取消选择。 */}
      {!selectedEdgeInfo && selectedNodeInfo && (
        <button onClick={deselectAll} title={tCanvas('selection.clearSelectionTitle', { name: selectedNodeInfo.name })}
            aria-label={tCanvas('selection.clearSelectionAria', { name: selectedNodeInfo.name })}
            className="flex flex-col items-center gap-1.5">
          <span className="oni-cat-float on flex h-16 w-16 items-center justify-center">
            {selectedNodeInfo.icon
              ? <img src={selectedNodeInfo.icon} alt="" className="h-11 w-11 object-contain"
                  onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
              : <span className="px-1 text-center text-[12px] font-black leading-tight text-codex-maroon">{tCanvas('selection.testNode')}</span>}
          </span>
          <span className="line-clamp-1 max-w-[72px] text-[11px] font-bold leading-none text-codex-maroon" style={halo}>{selectedNodeInfo.name}</span>
        </button>
      )}
    </div>
    </>
  );
}
