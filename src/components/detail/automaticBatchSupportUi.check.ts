import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { processById } from '../../data/processes';
import { i18n, initializeI18n } from '../../i18n';
import { AutomaticBatchSupportControl } from './DriverPanel';

await initializeI18n();
const kiln = processById.get('cr:Kiln_I_Clay_WoodLog_O_Ceramic')!;
const rubber = processById.get('cr:RubberMaker_I_Latex_O_Rubber')!;
const render = (recipe: typeof kiln, active: boolean) =>
  renderToStaticMarkup(createElement(AutomaticBatchSupportControl, { recipe, active, onToggle() {} }));
await i18n.changeLanguage('zh-CN');
assert.match(render(kiln, true), /锻造工具/u);
assert.match(render(kiln, true), /每批 40 → 34 秒/u);
assert.match(render(kiln, true), /aria-pressed="true"/);
assert.match(render(kiln, true), /\/oni-icons\/u60-native-local-v1\/ForgeTools\.png/);
assert.doesNotMatch(render(kiln, true), /属性|光照/);
await i18n.changeLanguage('en');
assert.match(render(rubber, false), /Workshop Tools/);
assert.match(render(rubber, false), /40 → 34 s\/batch/);
assert.match(render(rubber, false), /aria-pressed="false"/);
assert.match(render(rubber, false), /\/oni-icons\/u60-native-local-v1\/WorkshopTools\.png/);
assert.equal(render({ ...rubber, batchSeconds: 30 }, true), '');
console.log('Automatic support square tiles: bilingual details and scope pass.');
