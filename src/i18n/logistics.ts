import type { TFunction } from 'i18next';
import type { LogisticsChannel } from '../logisticsChannels';

const HAN_TEXT = /[\u3400-\u9fff\uf900-\ufaff]/;

export type LocalizedLogisticsChannel = Readonly<{
  name: string;
  label: string;
}>;

/**
 * Present a logistics channel from its stable color key. The same result is
 * used by visible labels, tooltips, and accessible names across the canvas.
 */
export function localizedLogisticsChannel(
  channel: LogisticsChannel,
  t: TFunction<'common'>,
  language?: string,
): LocalizedLogisticsChannel {
  if (channel.localizationKey) {
    return Object.freeze({
      name: t(`logistics.channels.${channel.localizationKey}.name`),
      label: t(`logistics.channels.${channel.localizationKey}.short`),
    });
  }

  // Very old canvases may contain a free-form channel ID. Preserve safe user
  // text, but do not leak a Chinese legacy label into an English interface.
  const english = language?.toLowerCase().startsWith('en') ?? false;
  if (english && HAN_TEXT.test(`${channel.name}${channel.label}`)) {
    return Object.freeze({
      name: t('logistics.channels.custom.name'),
      label: t('logistics.channels.custom.short'),
    });
  }
  return Object.freeze({ name: channel.name, label: channel.label });
}
