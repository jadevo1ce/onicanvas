// 固定总标尺 + 动态可拖区回归：node --import tsx src/components/detail/rangeField.check.ts
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { RangeField } from './primitives';

const stylesheet = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

const ranged = renderToStaticMarkup(createElement(RangeField, {
  min: 0,
  max: 100,
  allowedMin: 20,
  allowedMax: 80,
  value: 50,
  'aria-label': '测试拖条',
  onChange: () => {},
}));
check('原生拖条只暴露当前可调范围，完整标尺保持在外层',
  ranged.includes('data-track-min="0"')
  && ranged.includes('data-track-max="100"')
  && ranged.includes('data-allowed-min="20"')
  && ranged.includes('data-allowed-max="80"')
  && ranged.includes('type="range"')
  && ranged.includes('min="20"')
  && ranged.includes('max="80"')
  && ranged.includes('value="50"'));
check('动态可调带与当前进度使用固定总标尺百分比',
  ranged.includes('--oni-range-allowed-start:20%')
  && ranged.includes('--oni-range-allowed-end:80%')
  && ranged.includes('--oni-range-progress:50%'));

const clamped = renderToStaticMarkup(createElement(RangeField, {
  min: 0,
  max: 100,
  allowedMin: -20,
  allowedMax: 140,
  value: 120,
  'aria-label': '边界拖条',
  onChange: () => {},
}));
check('可调区与当前值都不会越过固定总标尺',
  clamped.includes('data-allowed-min="0"')
  && clamped.includes('data-allowed-max="100"')
  && clamped.includes('value="100"'));

const fixed = renderToStaticMarkup(createElement(RangeField, {
  min: 0,
  max: 100,
  allowedMin: 40,
  allowedMax: 40,
  value: 40,
  'aria-label': '固定点拖条',
  onChange: () => {},
}));
check('退化为单点时保留可读语义并显示固定标记',
  fixed.includes('type="range"')
  && fixed.includes('disabled=""')
  && fixed.includes('oni-range-field__fixed-point'));
check('统一视觉使用细轨道与主题语义紫色圆形抓手',
  stylesheet.includes('.oni-range-field__track')
  && stylesheet.includes('height: 0.25rem')
  && stylesheet.includes('width: 1rem')
  && stylesheet.includes('background: var(--color-accent-fill)')
  && stylesheet.includes('border-radius: 999px'));

if (failures) process.exit(1);
console.log('\n统一拖条范围回归全部通过 ✅');
