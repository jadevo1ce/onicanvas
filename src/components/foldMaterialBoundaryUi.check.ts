// 折叠内部系统接口 UI 静态回归：
// pnpm exec tsx src/components/foldMaterialBoundaryUi.check.ts
import { readFileSync } from 'node:fs';

const leftPanel = readFileSync(new URL('./LeftPanel.tsx', import.meta.url), 'utf8');
const materialDetail = readFileSync(new URL('./MaterialDetail.tsx', import.meta.url), 'utf8');
const materialNode = readFileSync(new URL('./nodes/MaterialNode.tsx', import.meta.url), 'utf8');
const store = readFileSync(new URL('../store.ts', import.meta.url), 'utf8');
const zhDetail = readFileSync(new URL('../i18n/locales/zh-CN/detail.json', import.meta.url), 'utf8');
const enDetail = readFileSync(new URL('../i18n/locales/en/detail.json', import.meta.url), 'utf8');
const zhInteraction = readFileSync(new URL('../i18n/locales/zh-CN/interaction.json', import.meta.url), 'utf8');
const enInteraction = readFileSync(new URL('../i18n/locales/en/interaction.json', import.meta.url), 'utf8');

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('左侧面板把画中画的完整 groupPath 传给物质详情',
  leftPanel.includes('selectedNodeContextsDeep')
  && leftPanel.includes('foldGroupPath={selectedContext?.groupPath}'));

check('折叠内部把系统接口与全画布物质结算分成两个独立区域',
  materialDetail.includes('function SystemInterfaceSection')
  && materialDetail.includes('data-system-interface')
  && materialDetail.includes('data-material-settlement')
  && materialDetail.includes("name: t('material.boundary.externalInput')")
  && materialDetail.includes("name: t('material.boundary.fixedInput')"));

check('系统接口可独立切回跟随连接且不写固定数量',
  materialDetail.includes("onSet: (direction: 'input' | 'output' | null) => void")
  && materialDetail.includes("onClick={() => onSet(card.direction)}")
  && materialDetail.includes("direction ? { mode: 'interface', direction } : null"));

check('折叠接口按 groupPath 精确写入并与固定数值语义分离',
  store.includes('setFoldMaterialBoundary: (groupPath, materialNodeId, setting) =>')
  && store.includes("setting?.mode === 'interface' ? setting.direction : undefined")
  && store.includes('updateFoldMaterialBoundaryAtPath')
  && store.includes('系统接口方向只写入指定 groupPath 的子图副本'));

check('画中画物质节点直接显示外部输入或外部输出接口标识',
  materialNode.includes('const foldInterfaceDirection = d.foldPortDirection')
  && materialNode.includes("'material.systemInput'")
  && materialNode.includes("'material.systemOutput'"));

check('中英文都说明系统接口只声明方向、不固定数量',
  zhDetail.includes('"externalInput": "外部输入"')
  && zhDetail.includes('不固定数量')
  && enDetail.includes('"externalOutput": "External Output"')
  && enDetail.includes('without fixing an amount')
  && zhInteraction.includes('"systemInput": "外部输入"')
  && enInteraction.includes('"systemOutput": "External Output"'));

if (failures > 0) process.exit(1);
console.log('\n折叠内部系统接口 UI 回归全部通过 ✅');
