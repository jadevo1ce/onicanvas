// 画布外部端口视觉语言静态回归：
// pnpm exec tsx src/components/nodes/materialExternalPortUi.check.ts
import { existsSync, readFileSync } from 'node:fs';

const materialNode = readFileSync(new URL('./MaterialNode.tsx', import.meta.url), 'utf8');
const materialDetail = readFileSync(new URL('../MaterialDetail.tsx', import.meta.url), 'utf8');
const canvas = readFileSync(new URL('../Canvas.tsx', import.meta.url), 'utf8');
const priorityUpdate = readFileSync(new URL('../../utils/materialPriorityUpdate.ts', import.meta.url), 'utf8');
const balanceBar = readFileSync(new URL('../BalanceBar.tsx', import.meta.url), 'utf8');
const zh = readFileSync(new URL('../../i18n/locales/zh-CN/interaction.json', import.meta.url), 'utf8');
const en = readFileSync(new URL('../../i18n/locales/en/interaction.json', import.meta.url), 'utf8');

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('物质节点通过统一 presentation 选择普通端口与平衡断点视觉',
  materialNode.includes("import { materialExternalPortPresentation } from '../../utils/materialExternalPortPresentation'")
  && materialNode.includes('const externalPresentation = materialExternalPortPresentation({\n    externalPort: ep,\n    settlement,')
  && materialNode.includes('src={externalPresentation.iconSrc}')
  && materialNode.includes('externalPresentation.valueClassName'));

check('平衡断点主标签与流量数值统一使用橙色语义色',
  materialNode.includes("balance ? externalPresentation.valueClassName : 'text-ink'")
  && (materialNode.match(/externalPresentation\.valueClassName/g) ?? []).length >= 2);

check('已确定的外部流量只显示数值，不再追加自动后缀',
  !materialNode.includes('material.automaticSuffix')
  && !zh.includes('"automaticSuffix"')
  && !en.includes('"automaticSuffix"'));

check('空闲断点按配置方向保留标记，但不发布正负零流量',
  materialNode.includes("const showExternalOnLeft = showExt && externalPresentation.placementDirection === 'in'")
  && materialNode.includes("const showExternalOnRight = showExt && externalPresentation.placementDirection === 'out'")
  && materialNode.includes("externalPresentation.idle ? 'h-8 w-8' : 'h-9 w-9'")
  && materialNode.includes('{(isInput || isOutput) && ('));

check('平衡断点和全部处理使用标准方卡与名称颜色',
  materialDetail.includes('data-material-settlement-option={mode}')
  && materialDetail.includes('<DetailTile name={name} active={active}')
  && materialNode.includes('oni-material-name'));

check('顶部总输入输出仍使用普通白色输入与绿色输出图标',
  balanceBar.includes("'/oni-icons/boundary/input.png'")
  && balanceBar.includes("'/oni-icons/boundary/output.png'")
  && !balanceBar.includes('balance-input.svg')
  && !balanceBar.includes('balance-output.svg')
  && !balanceBar.includes('balance-idle.svg'));

for (const asset of ['balance-input.svg', 'balance-output.svg']) {
  const url = new URL(`../../assets/boundary/${asset}`, import.meta.url);
  check(`${asset} 资产存在`, existsSync(url));
  const svg = readFileSync(url, 'utf8');
  check(`${asset} 使用统一橙色填充与深墨底`, svg.includes('#f59e0b') && svg.includes('#2b2b29'));
}

check('空闲断点不再使用黄色断开图标',
  !materialDetail.includes('balance-idle.svg')
  && !materialNode.includes('balance-idle.svg'));

check('断点完整语义保留在中英文无障碍文案中',
  zh.includes('"breakpointIdle": "{{name}} 平衡断点，当前没有外部流量"')
  && zh.includes('"breakpointInput": "{{name}} 平衡断点，当前从图外输入"')
  && zh.includes('"breakpointOutput": "{{name}} 平衡断点，当前向图外输出"')
  && en.includes('"breakpointIdle": "{{name}} balance breakpoint; no external flow"'));

check('固定口与普通自动口删掉可见后缀后仍保留完整无障碍语义',
  materialNode.includes("externalPresentation.tone === 'fixed'")
  && materialNode.includes("t('material.fixedInputPort'")
  && materialNode.includes("t('material.fixedOutputPort'")
  && materialNode.includes("t('material.automaticInputPort'")
  && materialNode.includes("t('material.automaticOutputPort'")
  && zh.includes('"fixedInputPort": "{{name}} 供给量"')
  && zh.includes('"automaticOutputPort": "{{name}} 自动输出"')
  && en.includes('"fixedOutputPort": "{{name}} demand"')
  && en.includes('"automaticInputPort": "{{name}} automatic input"'));

check('运输设置独立于全画布结算，可同时保留固定口或平衡断点',
  materialDetail.includes('data-material-settlement')
  && materialDetail.includes('data-material-transport')
  && materialDetail.includes('setMaterialTransport(nodeId, transport)')
  && materialDetail.includes('setExternalPort(nodeId, port,')
  && !materialDetail.includes("mode: 'pool'"));

check('运输用独立方卡提供关闭/送入/取自和颜色，旧档缺失方向显示待选',
  materialDetail.includes("const selectedRole = transport ? transport.role ?? 'pending' : 'off'")
  && materialDetail.includes('<SquareCardGrid role="group" aria-label={t(\'material.transport.title\')}>')
  && materialDetail.includes('visibleChannels.map')
  && materialDetail.includes("role: 'deposit', name: t('material.boundary.deposit', { line: lineNoun })")
  && materialDetail.includes("role: 'withdraw', name: t('material.boundary.withdraw', { line: lineNoun })")
  && materialDetail.includes("t('material.transport.directionRequired')")
  && materialDetail.includes("t('material.transport.priority')"));

const transportBadge = materialNode.slice(materialNode.indexOf('const transportBadge ='), materialNode.indexOf('// 外部开口指示器'));
check('运输方向读取源配置，流量另读本地端点，不依赖池净额',
  materialNode.includes('normalizeTransportData(d).transport')
  && materialNode.includes('logisticsPortIcon(phase, transportRole)')
  && transportBadge.includes('data-material-transport={transport.id}')
  && materialNode.includes('s.poolPorts')
  && materialNode.includes('port.matNodeId === id && port.role === transportRole')
  && !materialNode.includes('s.poolBalance')
  && transportBadge.includes('data-material-priority-target="transport"'));

check('优先级工具分开更新运输与显式输入口，不为输出断点写优先级',
  canvas.includes('meaningfulEdgePriorityIds(nodes, edges)')
  && canvas.includes('materialPriorityUpdate(node.data as MaterialNodeData, priorityLevel, target)')
  && canvas.includes('setMaterialTransport(node.id, update.transport)')
  && canvas.includes('setExternalPort(node.id, update.externalPort)')
  && priorityUpdate.includes("externalPort?.mode === 'balance' && externalPort.dir === 'in'")
  && materialNode.includes("balance && ep?.mode === 'balance' && ep.dir === 'in'")
  && !canvas.includes("ep?.mode === 'pool'")
  && materialNode.includes('data-material-priority-target="external"'));

if (failures > 0) process.exit(1);
console.log('\n画布外部端口视觉语言全部通过 ✅');
