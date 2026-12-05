// 物质实际主体框接线回归，不改变存档/求解器边数据。
import { readFileSync } from 'node:fs';

const canvas = readFileSync(new URL('../Canvas.tsx', import.meta.url), 'utf8');
const rateEdge = readFileSync(new URL('./RateEdge.tsx', import.meta.url), 'utf8');
const materialNode = readFileSync(new URL('../nodes/MaterialNode.tsx', import.meta.url), 'utf8');
const autoPlacement = readFileSync(new URL('../../graph/autoPlacement.ts', import.meta.url), 'utf8');
const presentation = readFileSync(new URL('../nodes/closedMaterialLedgerPresentation.ts', import.meta.url), 'utf8');
const preview = canvas.slice(canvas.indexOf('const preview = useMemo('), canvas.indexOf('const onPreviewNodesChange'));
const main = canvas.slice(canvas.indexOf('const displayEdges = useMemo('), canvas.indexOf('const displayNodes = nodes;'));

let failures = 0;
const check = (name: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}`);
};
check('物质主体用单独的非交互 handle 提供真实宽高，右侧标记仍在外部',
  materialNode.includes('id={MATERIAL_BODY_HANDLE_ID} type="target"')
  && materialNode.includes('data-oni-material-body={id}')
  && materialNode.includes('!pointer-events-none !border-0 !opacity-0')
  && materialNode.indexOf('data-oni-material-body={id}') < materialNode.indexOf('{showFoldOnRight ? foldIndicator'));
check('主体独立变化时刷新当前 React Flow 内部测量，即使外框没变',
  materialNode.includes('useUpdateNodeInternals()')
  && materialNode.includes('const { getState: getFlowState } = useStoreApi()')
  && materialNode.includes('return observeMaterialBody(getFlowState, body, id, updateNodeInternals)'));
for (const [name, section] of [['主图', main], ['画中画', preview]]) {
  check(`${name}不再按闭合状态生成连接几何标记`,
    !section.includes('closedMaterialLedgerNodeIds(') && !section.includes('closedMaterialLedgerEdgeFlags('));
}
check('RateEdge读取当前图层的主体 handle，忽略导入的旧几何标记',
  rateEdge.includes('materialBodyBoundsFromHandles(node.internals.handleBounds?.target)')
  && rateEdge.includes('box(s)') && rateEdge.includes('box(t)')
  && !rateEdge.includes('sourceClosedLedger') && !rateEdge.includes('targetClosedLedger'));
check('自动放置只在主图测同一个主体元素，且主体未就绪时不清除放置标记',
  canvas.includes("document.querySelector<HTMLElement>('.oni-main-flow')")
  && canvas.includes("flowRoot?.querySelectorAll<HTMLElement>('[data-oni-material-body]')")
  && canvas.includes('!materialBodies.has(node.id))) return;')
  && canvas.indexOf('!materialBodies.has(node.id))) return;') < canvas.indexOf('layoutAutoPlacedNodes(nodes, edges, measuredLabelWidths, materialBodies)'));
check('自动放置的锚点、同侧既有节点和新节点均使用实际主体框',
  autoPlacement.includes('materialBodies.get(anchor.id)')
  && autoPlacement.includes('materialBodies.get(sibling.id)')
  && autoPlacement.includes('materialBodies.get(node.id)')
  && autoPlacement.includes('width: occupiedSize.width') && autoPlacement.includes('height: occupiedSize.height'));
check('闭合账本诊断继续保留外部接口排除和真实边判据',
  presentation.includes('materialLedgerIsClosed(data, hasInternalSource, hasInternalSink)')
  && presentation.includes('isRealMaterialLedgerEdge(edge)'));

console.log(failures === 0 ? '\n物质主体几何 UI 接线回归全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
