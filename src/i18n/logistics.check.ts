import { LOGISTICS_CHANNELS, logisticsChannelMeta } from '../logisticsChannels';
import { i18n, initializeI18n } from './index';
import { localizedLogisticsChannel } from './logistics';

const HAN_TEXT = /[\u3400-\u9fff\uf900-\ufaff]/;
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}`, condition ? '' : detail ?? '');
  if (!condition) failures += 1;
};

await initializeI18n();
await i18n.changeLanguage('en');
const tCommonEn = i18n.getFixedT('en', 'common');
const tDetailEn = i18n.getFixedT('en', 'detail');
const english = LOGISTICS_CHANNELS.map((channel) => ({
  channel,
  text: localizedLogisticsChannel(channel, tCommonEn, 'en'),
}));

check('all stable channel IDs resolve to English visible and accessible labels',
  english.every(({ text }) => !HAN_TEXT.test(`${text.name}${text.label}`)),
  english.map(({ channel, text }) => `${channel.id}:${text.name}/${text.label}`));

const carriers = ['Gas Pipe', 'Liquid Pipe', 'Conveyor Rail'];
check('gas, liquid, and solid color controls share Han-free title and aria text',
  english.every(({ text }) => carriers.every((line) => {
    const title = tDetailEn('material.channelHint', { channel: text.name, line });
    const aria = tDetailEn('material.channelAria', { channel: text.name, line });
    return !HAN_TEXT.test(`${title}${aria}`);
  })));

const oldChineseChannel = logisticsChannelMeta('历史频道');
const safeLegacy = localizedLogisticsChannel(oldChineseChannel, tCommonEn, 'en');
check('a legacy free-form Chinese channel ID cannot leak into English UI',
  safeLegacy.name === 'Custom Color' && safeLegacy.label === 'C', safeLegacy);

await i18n.changeLanguage('zh-CN');
const tCommonZh = i18n.getFixedT('zh-CN', 'common');
check('Chinese mode preserves the existing short color labels',
  LOGISTICS_CHANNELS.every((channel) => {
    const text = localizedLogisticsChannel(channel, tCommonZh, 'zh-CN');
    return text.name === channel.name && text.label === channel.label;
  }));

if (failures > 0) process.exitCode = 1;
else console.log('\n物流颜色展示本地化检查全部通过 ✅');
