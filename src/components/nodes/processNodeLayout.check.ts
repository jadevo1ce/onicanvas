// 建筑节点布局静态回归：node --import tsx src/components/nodes/processNodeLayout.check.ts
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./ProcessNode.tsx', import.meta.url), 'utf8');
const start = source.indexOf('// 建筑 / 转化器');
const building = source.slice(start);
const rightColumn = building.indexOf('{/* 右：运行状态。物质流量统一只在线上显示，避免与边标签重复。 */}');
let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('建筑主视觉列明确包含图标、名称和数量',
  building.includes('左：图标 + 名 + 数量'));
check('台数渲染位于右侧摘要列之前',
  building.indexOf('hasCountUnit && countText') > 0
    && building.indexOf('hasCountUnit && countText') < rightColumn);
check('火箭节点固定显示一艘，并把求解小数单独显示为利用率',
  source.includes("if (proc.kind === 'rocket')")
    && source.includes("t('nodes.rocketUtilization'")
    && source.includes('Math.round(visibleCount * 100)'));
check('建筑节点不再显示运行模式', !building.includes("t('nodes.capacity')") && !building.includes("t('nodes.fullLoad')"));
check('数量位于居中的横排容器', building.includes(
  '<div className="flex items-center justify-center gap-1.5 whitespace-nowrap">',
));
check('建筑节点移除与边标签重复的吞吐量，只在右侧保留状态',
  rightColumn > 0
    && building.indexOf('<StatusList items={annotations.statuses} />') > rightColumn
    && !building.includes('throughput')
    && !building.includes('basePort')
    && !building.includes('flowLabel('));
check('动物与植物Tag组相对左侧身份区垂直居中',
  (source.match(/<div className="flex items-center gap-3">/g) ?? []).length >= 5
    && !source.includes('<div className="flex items-start gap-3">'));
check('普通过程卡片统一限制为最大 280px',
  (source.match(/oni-ranch-block flex w-max max-w-\[280px\]/g) ?? []).length === 5);
check('相变节点恢复专用轻量样式，不进入通用外框与 Tag 卡片',
  source.includes("if (proc.kind === 'transition' || isTemperatureChangeProcessId(proc.id))")
    && source.includes('<div className="group relative flex flex-col items-center px-1"')
    && source.includes('style={statusRing}>')
    && source.includes("? t(proc.id.startsWith('tf:') ? 'nodes.forcedTransitionAt' : 'nodes.transitionAt'")
    && source.includes('temperatureFromC(defaultTransitionTemperatureC(proc.id))')
    && source.includes('unit: temperatureSymbol()')
    && source.includes("{note && <span className={`whitespace-nowrap text-[12px] font-bold ${hot ? 'text-codex-hot' : 'text-codex-cool'}`"));
check('普通与强制相变的画布标签保留完整类型语义',
  source.includes("t(proc.id.startsWith('tf:') ? 'nodes.forcedTransitionAt' : 'nodes.transitionAt'")
    && !source.includes("t('nodes.transitionTemperature'"));
check('带电力的底部视觉区域允许整项换行',
  (source.match(/flex w-full max-w-full flex-wrap items-center gap-2 pl-0.5/g) ?? []).length === 2);
check('电力徽标固定排在底部辅助图标之前',
  (source.match(/\{pwr && <PowerNodeBadge badge=\{pwr\} \/>\}\s*<div className="min-w-0 flex-1 basis-0">/g) ?? []).length === 2);
check('辅助图标使用电力右侧剩余空间，只有放不下的单项才换行',
  (source.match(/<div className="min-w-0 flex-1 basis-0">\s*<VisualStrip items=\{annotations\.visuals\} \/>\s*<\/div>/g) ?? []).length === 2);

console.log(failures === 0 ? '\n建筑节点布局 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
