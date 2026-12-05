import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Background, BackgroundVariant, Panel, ReactFlow, ReactFlowProvider,
  useReactFlow, useStore as useFlowStore,
} from '@xyflow/react';
import { useTranslation } from 'react-i18next';
import { createStore } from 'zustand';
import type { ProcessNodeData } from '../../types';
import { canvasFlowThemeStyle } from '../../theme/canvasPalette';
import { useResolvedTheme } from '../../theme/themePreference';
import { CanvasPresentationContext } from '../canvasPresentationStore';
import { RateEdge } from '../edges/RateEdge';
import { MaterialNode } from '../nodes/MaterialNode';
import { ProcessNode } from '../nodes/ProcessNode';
import { IGNORED_PORTS_COMPACT_BOUNDS, IGNORED_PORTS_PREVIEW_BOUNDS, ignoredPortsPreview, type ExamplePort } from './ignoredPortsPreview';
import { ExpandableDocumentCanvas } from './DocumentCanvasViewer';

const nodeTypes = { material: MaterialNode, process: ProcessNode };
const edgeTypes = { rate: RateEdge };

function PreviewViewport({ compact }: { compact: boolean }) {
  const { t } = useTranslation('canvas');
  const { t: tGuide } = useTranslation('calculation');
  const { fitBounds, zoomIn, zoomOut } = useReactFlow();
  const width = useFlowStore((state) => state.width);
  const height = useFlowStore((state) => state.height);
  const bounds = compact ? IGNORED_PORTS_COMPACT_BOUNDS : IGNORED_PORTS_PREVIEW_BOUNDS;
  const fit = () => fitBounds(bounds, { padding: 0.08, duration: 0 });
  useEffect(() => {
    if (width && height) void fitBounds(bounds, { padding: 0.08, duration: 0 });
  }, [width, height, fitBounds, bounds]);
  return (
    <Panel position="bottom-right" className="!m-2 flex overflow-hidden rounded border border-border bg-surface shadow-sm">
      <button type="button" className="h-8 w-9 text-ink hover:bg-surface-hover" aria-label={t('controls.zoomOut')}
        title={t('controls.zoomOut')} onClick={() => void zoomOut({ duration: 0 })}>−</button>
      <button type="button" className="h-8 border-x border-border px-2 text-[11px] text-ink hover:bg-surface-hover"
        onClick={() => void fit()}>{tGuide('ignoredPortsGuide.example.fitGraph')}</button>
      <button type="button" className="h-8 w-9 text-ink hover:bg-surface-hover" aria-label={t('controls.zoomIn')}
        title={t('controls.zoomIn')} onClick={() => void zoomIn({ duration: 0 })}>+</button>
    </Panel>
  );
}

export function IgnoredPortsGraph({ process, ports, ignored }: {
  process: ProcessNodeData;
  ports: readonly ExamplePort[];
  ignored: ReadonlySet<string>;
}) {
  const { t } = useTranslation('calculation');
  return (
    <ExpandableDocumentCanvas title={t('ignoredPortsGuide.example.canvas')}>
      {(expanded) => <IgnoredPortsCanvas process={process} ports={ports} ignored={ignored} expanded={expanded} />}
    </ExpandableDocumentCanvas>
  );
}

function IgnoredPortsCanvas({ process, ports, ignored, expanded }: {
  process: ProcessNodeData;
  ports: readonly ExamplePort[];
  ignored: ReadonlySet<string>;
  expanded: boolean;
}) {
  const theme = useResolvedTheme();
  const container = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const update = () => setCompact(element.clientWidth < 600);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const state = useMemo(() => ignoredPortsPreview(process, ports, ignored, compact), [process, ports, ignored, compact]);
  const presentationStore = useMemo(() => createStore(() => state), [state]);
  return (
    <div ref={container} className={`relative overflow-hidden ${expanded ? 'h-full' : compact ? 'h-[720px]' : 'h-[560px]'}`} data-ignored-ports-graph>
      <CanvasPresentationContext.Provider value={presentationStore}>
        <ReactFlowProvider>
          <ReactFlow nodes={state.nodes} edges={state.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
            colorMode={theme} style={canvasFlowThemeStyle(theme)}
            minZoom={0.25} maxZoom={2} nodesDraggable={false} nodesConnectable={false}
            nodesFocusable={false} edgesFocusable={false} elementsSelectable={false}
            deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null}
            zoomOnScroll={expanded} zoomOnDoubleClick={false} preventScrolling={expanded}
            proOptions={{ hideAttribution: true }}>
            <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="var(--color-grid)" />
            <PreviewViewport compact={compact} />
          </ReactFlow>
        </ReactFlowProvider>
      </CanvasPresentationContext.Provider>
    </div>
  );
}
