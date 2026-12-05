// 状态标签及阻断态画布表现回归：pnpm exec tsx src/components/annotations/NodeAnnotations.check.ts
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { steamTurbineAnnotations } from '../../annotations/operationalAnnotations';
import type { StatusAnnotation } from '../../annotations/types';
import { hasBlockingStatus, StatusList } from './NodeAnnotations';

let fails = 0;
const check = (name: string, condition: boolean, extra = '') => {
  if (!condition) fails++;
  console.log(`${condition ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
};

const statuses = steamTurbineAnnotations({
  entityId: 'SteamTurbine2',
  config: { steamTempC: 124, openInlets: 5 },
}).filter((item): item is StatusAnnotation => item.kind === 'status');
const markup = renderToStaticMarkup(createElement(StatusList, { items: statuses }));
const source = readFileSync(new URL('./NodeAnnotations.tsx', import.meta.url), 'utf8');

check('低温状态会让过程节点使用阻断态红框', hasBlockingStatus(statuses));
check('阻断错误标签只用红色文字，不增加描边、底色或额外内边距',
  markup.includes('text-danger')
  && !markup.includes('border-red-300')
  && !markup.includes('bg-red-50')
  && !markup.includes('px-1')
  && !markup.includes('py-0.5'), markup);
check('低温状态标签显示当前温度并在说明中保留125°C阈值',
  markup.includes('蒸汽温度：124°C') && markup.includes('蒸汽温度至少需要 125°C'), markup);
check('单个标签限制最大宽度并允许内部换行',
  markup.includes('max-w-[200px]')
    && markup.includes('whitespace-normal')
    && markup.includes('break-words')
    && markup.includes('[overflow-wrap:anywhere]'), markup);

const ordinaryNegative: StatusAnnotation[] = [{
  kind: 'status', id: 'negative', label: '负面状态', tone: 'negative', order: 1,
}];
const negativeMarkup = renderToStaticMarkup(createElement(StatusList, { items: ordinaryNegative }));
check('通用negative annotation实际显示红色文字', negativeMarkup.includes('text-danger'), negativeMarkup);
check('非阻断negative annotation不会触发节点红框', !hasBlockingStatus(ordinaryNegative));
check('底部顺序与辅助图标受卡片宽度约束并允许换行',
  (source.match(/min-w-0 max-w-full flex-wrap/g) ?? []).length >= 4);
console.log(fails === 0 ? '\n节点状态标签 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
