import { readFileSync } from 'node:fs';
import { expandStaticTranslations } from '../../i18n/staticSourceCheck';

const source = expandStaticTranslations(
  readFileSync(new URL('./FoldPanel.tsx', import.meta.url), 'utf8'),
  'detail',
  ['t'],
);
const driverPanel = readFileSync(new URL('./DriverPanel.tsx', import.meta.url), 'utf8');
const leftPanel = readFileSync(new URL('../LeftPanel.tsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
const foldNode = readFileSync(new URL('../nodes/FoldNode.tsx', import.meta.url), 'utf8');
const store = readFileSync(new URL('../../store.ts', import.meta.url), 'utf8');
const types = readFileSync(new URL('../../types.ts', import.meta.url), 'utf8');
let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('显示与操作继续使用三张标准方形按钮',
  source.includes('<SquareCardGrid role="group" aria-label="系统操作">')
    && source.includes("title={t(previewing ? 'fold.closePreview' : 'fold.openPreview')}")
    && source.includes('title="保存到系统"')
    && source.includes('title="展开还原"'));
check('三个操作语义明确且画中画按钮可反向关闭',
  source.includes("title={t(previewing ? 'fold.closePreview' : 'fold.openPreview')}")
    && source.includes('title="保存到系统"')
    && source.includes('title="展开还原"'));
check('内置节点显示来源提示且原版禁用保存',
  source.includes('系统内置节点')
    && source.includes('foldSystemContentRevision(d) !== d.systemOrigin.baselineRevision')
    && source.includes('disabled={pristineBuiltin}'));
check('全部可编辑内部节点（含热过程）使用标准方卡，并在所在行下展开原配置',
  source.includes('foldProcessMembers(d, nodeId)')
    && source.includes('<SquareCardGrid className="oni-fold-driver-grid">')
    && source.includes('isHeatProcess: proc?.kind === \'transition\'')
    && source.includes('<DriverPanel nodeId={expanded.id} embedded />')
    && source.includes('data-fold-driver-editor={expanded.id}')
    && driverPanel.includes('if (embedded) return <div className="oni-embedded-driver-panel">'));
check('方卡点击只展开配置，独立胶囊开关控制折叠卡片摘要可见性',
  source.includes('onActivate={() => setExpandedNodeId')
    && source.includes('role="switch" aria-checked={expanded.canvasVisible}')
    && source.includes('setFoldMemberCanvasVisible(expanded.ownerGroupId, expanded.id, !expanded.canvasVisible)')
    && types.includes('canvasHiddenNodeIds?: string[]')
    && store.includes('setFoldMemberCanvasVisible: (groupId, nodeId, visible)')
    && foldNode.includes('foldProcessMembers(d, id)')
    && foldNode.includes('.filter((member) => member.canvasVisible)'));
check('画中画选择内部驱动后，手机先停留在操作栏，点配置才定位对应方卡',
  leftPanel.includes('focusedPreviewProcess')
    && leftPanel.includes('focusNodeId={focusedPreviewProcess.id}')
    && leftPanel.includes('groupPath={containingGroupPath}')
    && leftPanel.indexOf('if (mobile && selected.length > 0 && !mobileDetailOpen)') < leftPanel.indexOf('if (previewGroup && focusedPreviewProcess && focusedPreviewGroupId)')
    && app.includes('selectedNodesDeep(state.nodes).map((node) => node.id)')
    && app.includes('onConfigureSelected={() => setMobileNodeDetailOpen(true)}'));

console.log(failures === 0 ? '\n折叠详情操作 UI 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
