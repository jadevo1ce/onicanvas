import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LanguageIcon } from './CanvasMenuIcons';

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

const defaultIcon = renderToStaticMarkup(createElement(LanguageIcon));
const resizedIcon = renderToStaticMarkup(createElement(LanguageIcon, { size: 20, className: 'menu-language-icon' }));

check('语言图标遵循 CanvasMenu 的 16px 线性图标栅格',
  defaultIcon.includes('viewBox="0 0 16 16"')
    && defaultIcon.includes('width="16"')
    && defaultIcon.includes('height="16"')
    && defaultIcon.includes('stroke="currentColor"')
    && defaultIcon.includes('stroke-width="1.4"'));

check('地球轮廓同时包含外框、赤道与经线，能作为通用语言图标',
  defaultIcon.includes('<circle cx="8" cy="8" r="5.75"></circle>')
    && defaultIcon.includes('d="M2.25 8h11.5"')
    && defaultIcon.includes('M8 2.25C6.5 3.7'));

check('菜单文字负责朗读，装饰图标不会产生重复的辅助技术名称',
  defaultIcon.includes('aria-hidden="true"')
    && defaultIcon.includes('focusable="false"'));

check('语言图标允许菜单外按需调整尺寸和样式',
  resizedIcon.includes('width="20"')
    && resizedIcon.includes('height="20"')
    && resizedIcon.includes('class="menu-language-icon"'));

if (failures > 0) process.exit(1);
console.log('CanvasMenu 语言图标检查全部通过 ✅');
