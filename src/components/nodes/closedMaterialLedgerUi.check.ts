// F-13 闭合账本结果有效性静态回归：
// pnpm exec tsx src/components/nodes/closedMaterialLedgerUi.check.ts
import { readFileSync } from 'node:fs';

const materialNode = readFileSync(new URL('./MaterialNode.tsx', import.meta.url), 'utf8');
const rateEdge = readFileSync(new URL('../edges/RateEdge.tsx', import.meta.url), 'utf8');
const zhInteraction = readFileSync(new URL('../../i18n/locales/zh-CN/interaction.json', import.meta.url), 'utf8');
const enInteraction = readFileSync(new URL('../../i18n/locales/en/interaction.json', import.meta.url), 'utf8');
const zhCalculation = readFileSync(new URL('../../i18n/locales/zh-CN/calculation.json', import.meta.url), 'utf8');
const enCalculation = readFileSync(new URL('../../i18n/locales/en/calculation.json', import.meta.url), 'utf8');

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('物质节点不再生成有效、待求或冲突的闭合说明文字',
  !materialNode.includes('closedLedgerLabel')
  && !materialNode.includes('material.closedLedger.')
  && !materialNode.includes('closedMaterialLedgerState('));

check('移除闭合说明的整行容器，不残留占位高度',
  !materialNode.includes('data-oni-closed-ledger')
  && !materialNode.includes('className="relative mt-1 h-[10px] w-0 shrink-0"'));

check('节点仍保留冲突与欠定高亮，不以删除文字掩盖状态',
  materialNode.includes('s.conflict?.nodeIds.includes(id)')
  && materialNode.includes('s.undetermined.includes(id)')
  && materialNode.includes('canvasColor.dangerSurface')
  && materialNode.includes('canvasColor.warningSurface'));

check('物质名称、温度和折叠系统输入输出标记保持显示',
  materialNode.includes('{mainTitle}</span>')
  && materialNode.includes('{tempLabel && <span')
  && materialNode.includes("'material.systemInput' : 'material.systemOutput'"));

check('冲突闭合账本的相邻边保留数值但明确降级为局部值',
  rateEdge.includes('edgeTouchesConflictedClosedLedger(')
  && rateEdge.includes("translate('edge.localResult')")
  && rateEdge.includes("data-oni-edge-result={localResultOnly ? 'local' : 'final'}"));

check('同步移除中英文不再使用的闭合说明文案',
  JSON.parse(zhInteraction).material.closedLedger === undefined
  && JSON.parse(enInteraction).material.closedLedger === undefined);

check('中英文继续保留冲突连线的局部值提示',
  zhCalculation.includes('"localResult": "局部值"')
  && enCalculation.includes('"localResult": "Local value"'));

console.log(failures === 0
  ? '\n闭合账本 UI 回归全部通过 ✅'
  : `\n闭合账本 UI 回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
