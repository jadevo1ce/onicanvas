// 边标签可见信息回归：node --import tsx src/components/edges/RateEdge.check.ts
import { readFileSync } from 'node:fs';
import { thermalEdgeTone } from './thermalTone';

const source = readFileSync(new URL('./RateEdge.tsx', import.meta.url), 'utf8');
const canvasSource = readFileSync(new URL('../Canvas.tsx', import.meta.url), 'utf8');
let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('热量边优先依据真实流向着色',
  thermalEdgeTone({ kind: 'process' }, { kind: 'material', materialId: 'Heat' }) === 'hot'
  && thermalEdgeTone({ kind: 'material', materialId: 'Heat' }, { kind: 'process' }) === 'cool'
  && source.includes("thermalTone === 'hot' ? 'text-codex-hot' : 'text-codex-cool'"));
check('所有现有热量语义均保持放热红、吸热蓝',
  ['放热', '液体加热器产热', '涡轮废热', '热端放热', '反应堆直接反应热']
    .every((thermalSide) => thermalEdgeTone(undefined, undefined, thermalSide) === 'hot')
  && ['吸热', '冷端吸热']
    .every((thermalSide) => thermalEdgeTone(undefined, undefined, thermalSide) === 'cool'));
check('非热量端口的说明元数据不会被误染成冷热色',
  thermalEdgeTone(undefined, undefined, '反应堆入口冷却水') == null
  && thermalEdgeTone(undefined, undefined, '反应堆排放蒸汽') == null
  && thermalEdgeTone(undefined, undefined, '地热热泵入口液体') == null);
check('热量边只渲染数值与单位，不拼接解释性前缀',
  source.includes('>{label}</span>')
  && !source.includes('{thermalSide} {label}')
  && !source.includes('>{thermalSide}</span>'));
check('驱动边图标、动作说明和数值副标签保持可见',
  source.includes('{drvIcon && (')
  && source.includes('{drvNote && <span')
  && source.includes('{sub && <span'));
check('备选输入的 max 语义保持不变',
  source.includes("d?.maxAlternative ? translate('edge.maximum', { label }) : label"));
check('旧存档的标签、驱动副标签与注记都只在显示层本地化',
  source.includes('buildLegacyEdgeTextTerms(translate)')
  &&
  source.includes('localizeLegacyText(d?.label)')
  && source.includes('localizeLegacyText(d?.driver?.sub)')
  && source.includes('localizeLegacyText(d?.driver?.note)'));
check('主画布与折叠预览的无障碍边名复用可见标签本地化结果',
  canvasSource.includes('buildLegacyEdgeTextTerms(tCalculation)')
  && canvasSource.includes('edgeDisplayLabel(e, edgeLocale, legacyTextTerms)')
  && !canvasSource.includes("label: edgeDisplayLabel(e)"));

console.log(failures === 0
  ? '\n边标签可见信息检查全部通过 ✅'
  : `\n边标签可见信息检查 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
