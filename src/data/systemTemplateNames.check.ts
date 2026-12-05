import type { FoldNodeData } from '../types';
import { readFileSync } from 'node:fs';
import {
  builtinSystemDefaultName,
  builtinSystemTemplateForDefaultName,
  integratedDriverDefaultName,
  localizedBuiltinSystemName,
  localizedSystemNodeName,
  SYSTEM_TEMPLATES,
} from './systemTemplates';
import { foldSystemContentRevision, withBuiltinSystemOrigin } from './userSystemTemplates';
import {
  buildEdgeSelectionPresentation,
  localizeEdgeSelectionPresentation,
} from '../explain/edgePresentation';

let failures = 0;
const han = /[\u3400-\u9fff]/u;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

const enDetail = JSON.parse(readFileSync(new URL('../i18n/locales/en/detail.json', import.meta.url), 'utf8')) as {
  selection: { integratedDriver: string };
};
const zhDetail = JSON.parse(readFileSync(new URL('../i18n/locales/zh-CN/detail.json', import.meta.url), 'utf8')) as {
  selection: { integratedDriver: string };
};
check('普通整合驱动默认名与中英界面资源一致', (
  integratedDriverDefaultName('en') === enDetail.selection.integratedDriver
  && integratedDriverDefaultName('zh-CN') === zhDetail.selection.integratedDriver
));

for (const template of SYSTEM_TEMPLATES) {
  const english = localizedBuiltinSystemName(template.name, template.id, 'en', 'default');
  check(`${template.id} 内置系统落图名无中文`, !!english && !han.test(english));
  check(`${template.id} 中文模式保持原名`, (
    localizedBuiltinSystemName(template.name, template.id, 'zh-CN', 'default') === template.name
  ));
  check(`${template.id} 默认名称支持中英往返`, (
    localizedBuiltinSystemName(english, template.id, 'zh-CN') === template.name
      && localizedBuiltinSystemName(template.name, template.id, 'en') === builtinSystemDefaultName(template, 'en')
  ));
  check(`${template.id} 旧画布英文默认名可凭名称恢复模板`, (
    builtinSystemTemplateForDefaultName(english)?.id === template.id
      && localizedBuiltinSystemName(english, undefined, 'zh-CN') === template.name
  ));
}

check('用户改名的内置系统不被覆盖', (
  localizedBuiltinSystemName('我的散热系统', SYSTEM_TEMPLATES[0].id, 'en', 'custom') === '我的散热系统'
    && localizedBuiltinSystemName('我的散热系统', SYSTEM_TEMPLATES[0].id, 'zh-CN', 'custom') === '我的散热系统'
));
check('用户主动采用默认中文字符也保持为自定义名称', (
  localizedBuiltinSystemName(SYSTEM_TEMPLATES[0].name, SYSTEM_TEMPLATES[0].id, 'en', 'custom')
    === SYSTEM_TEMPLATES[0].name
));
check('无来源的自定义系统不被猜译', (
  localizedBuiltinSystemName('自定义系统', undefined, 'en') === '自定义系统'
));

const genericDefaultFold: FoldNodeData = {
  kind: 'group',
  name: integratedDriverDefaultName('zh-CN'),
  foldNameMode: 'default',
  subgraph: { nodes: [], edges: [], boundaryNodeIds: [] },
};
check('普通整合驱动默认名支持中英往返', (
  localizedSystemNodeName(genericDefaultFold, 'en') === integratedDriverDefaultName('en')
  && localizedSystemNodeName(genericDefaultFold, 'zh-CN') === integratedDriverDefaultName('zh-CN')
));
check('旧画布的普通整合驱动默认中文名也能迁移显示', (
  localizedSystemNodeName({ ...genericDefaultFold, foldNameMode: undefined }, 'en')
    === integratedDriverDefaultName('en')
));
check('普通整合驱动的用户自定义名称不被翻译', (
  localizedSystemNodeName({ ...genericDefaultFold, foldNameMode: 'custom' }, 'en')
    === integratedDriverDefaultName('zh-CN')
));

const emptyFold = (name: string): FoldNodeData => ({
  kind: 'group',
  name,
  subgraph: { nodes: [], edges: [], boundaryNodeIds: [] },
});
const englishTemplate = SYSTEM_TEMPLATES[0];
const englishOrigin = withBuiltinSystemOrigin(
  emptyFold(builtinSystemDefaultName(englishTemplate, 'en')),
  englishTemplate.id,
);
check('英文默认名挂接稳定模板 ID 后不会立刻误判为已修改', (
  englishOrigin.systemOrigin?.nameMode === 'default'
    && foldSystemContentRevision(englishOrigin) === englishOrigin.systemOrigin.baselineRevision
    && localizedSystemNodeName(englishOrigin, 'zh-CN') === englishTemplate.name
));

const explicitlyCustomDefault: FoldNodeData = {
  ...englishOrigin,
  name: englishTemplate.name,
  systemOrigin: { ...englishOrigin.systemOrigin!, nameMode: 'custom' },
};
check('自定义语义进入内容指纹，即使字符恰好等于默认名', (
  foldSystemContentRevision(explicitlyCustomDefault) !== explicitlyCustomDefault.systemOrigin?.baselineRevision
));

const revisionFixture = withBuiltinSystemOrigin({
  kind: 'group',
  name: englishTemplate.name,
  subgraph: {
    nodes: [
      {
        id: 'revision-process', type: 'process', position: { x: 0, y: 0 },
        data: { kind: 'process', processId: 'revision-process', count: 1 },
      },
      {
        id: 'revision-heat', type: 'material', position: { x: 100, y: 0 },
        data: { kind: 'material', materialId: 'Heat', externalPort: { mode: 'pin', value: -10 } },
      },
    ],
    edges: [{
      id: 'revision-edge', source: 'revision-heat', target: 'revision-process', type: 'rate',
      data: { rate: 10, continuous: true, label: '10 MDTU/周期', priority: 3 },
    }],
    boundaryNodeIds: ['revision-heat'],
  },
}, englishTemplate.id);
const changedRevisionFixture = JSON.parse(JSON.stringify(revisionFixture)) as FoldNodeData;
const changedProcess = changedRevisionFixture.subgraph.nodes[0];
if (changedProcess.data.kind === 'process') {
  changedProcess.data.count = 2;
  (changedProcess.data as typeof changedProcess.data & { actualScale?: number }).actualScale = 2;
}
const changedHeat = changedRevisionFixture.subgraph.nodes[1];
if (changedHeat.data.kind === 'material') {
  changedHeat.data.externalPort = { mode: 'pin', value: -20 };
  (changedHeat.data as typeof changedHeat.data & { actualScale?: number }).actualScale = 20;
}
changedRevisionFixture.subgraph.edges[0].data = {
  ...changedRevisionFixture.subgraph.edges[0].data,
  rate: 20,
  label: '20 MDTU/周期',
};
check('实际规模、未固定台数、求解外部量与边显示回填不进入内容指纹', (
  foldSystemContentRevision(changedRevisionFixture) === revisionFixture.systemOrigin?.baselineRevision
));
if (changedProcess.data.kind === 'process') {
  changedProcess.data.pinned = true;
  changedProcess.data.count = 2;
}
check('用户固定的内部台数仍是系统语义配置', (
  foldSystemContentRevision(changedRevisionFixture) !== revisionFixture.systemOrigin?.baselineRevision
));
if (changedProcess.data.kind === 'process') {
  changedProcess.data.pinned = undefined;
  changedProcess.data.count = 2;
}
changedRevisionFixture.subgraph.edges[0].data = {
  ...changedRevisionFixture.subgraph.edges[0].data,
  priority: 9,
};
check('用户设置的边优先级仍是系统语义配置', (
  foldSystemContentRevision(changedRevisionFixture) !== revisionFixture.systemOrigin?.baselineRevision
));

const systemNode = {
  id: 'system-endpoint',
  type: 'foldnode',
  position: { x: 100, y: 0 },
  data: englishOrigin,
};
const heatNode = {
  id: 'heat-endpoint',
  type: 'material',
  position: { x: 0, y: 0 },
  data: { kind: 'material' as const, materialId: 'Heat' },
};
const foldEdge = {
  id: 'system-fold-edge',
  source: heatNode.id,
  target: systemNode.id,
  data: { fold: true },
};
const edgePresentation = buildEdgeSelectionPresentation([heatNode, systemNode], [foldEdge], {
  edgeId: foldEdge.id,
});
const englishEdgePresentation = edgePresentation
  ? localizeEdgeSelectionPresentation(edgePresentation, 'en')
  : null;
const chineseEdgePresentation = englishEdgePresentation
  ? localizeEdgeSelectionPresentation(englishEdgePresentation, 'zh-CN')
  : null;
check('连接证书保留模板 ID，解释端点可随语言中英往返', (
  edgePresentation?.localization?.target.systemTemplateId === englishTemplate.id
    && englishEdgePresentation?.targetName === builtinSystemDefaultName(englishTemplate, 'en')
    && chineseEdgePresentation?.targetName === englishTemplate.name
));

const storage = new Map<string, string>();
const localStorageShim = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); },
  clear: () => storage.clear(),
  key: (index: number) => [...storage.keys()][index] ?? null,
  get length() { return storage.size; },
};
(globalThis as { localStorage?: unknown }).localStorage = localStorageShim;
(globalThis as { window?: unknown }).window = { localStorage: localStorageShim };
const { useStore } = await import('../store');
const nodeId = 'builtin-system-name-check';
useStore.setState({
  nodes: [{
    id: nodeId,
    type: 'foldnode',
    position: { x: 0, y: 0 },
    data: withBuiltinSystemOrigin(emptyFold(englishTemplate.name), englishTemplate.id),
  }],
  edges: [],
});
useStore.getState().renameGroup(nodeId, '我的液冷方案');
const renamed = useStore.getState().nodes.find((node) => node.id === nodeId)?.data as FoldNodeData | undefined;
check('Store 主动改名会永久切换为 custom，中英切换均保留用户文本', (
  renamed?.systemOrigin?.nameMode === 'custom'
    && localizedSystemNodeName(renamed, 'en') === '我的液冷方案'
    && localizedSystemNodeName(renamed, 'zh-CN') === '我的液冷方案'
));

const genericNodeId = 'generic-system-name-check';
useStore.setState({
  nodes: [{
    id: genericNodeId,
    type: 'foldnode',
    position: { x: 0, y: 0 },
    data: genericDefaultFold,
  }],
  edges: [],
});
useStore.getState().renameGroup(genericNodeId, integratedDriverDefaultName('zh-CN'));
const renamedGeneric = useStore.getState().nodes.find((node) => node.id === genericNodeId)?.data as FoldNodeData | undefined;
check('普通整合驱动主动改名会固定 custom，即使字符等于默认中文名', (
  renamedGeneric?.foldNameMode === 'custom'
  && localizedSystemNodeName(renamedGeneric, 'en') === integratedDriverDefaultName('zh-CN')
));

console.log(failures === 0 ? '\n内置系统英文名称 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
