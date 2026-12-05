export type LogisticsChannel = {
  id: string;
  /** Stable presentation key. Persisted graphs continue to store only `id`. */
  localizationKey?: LogisticsChannelColorKey;
  label: string;
  name: string;
  color: string;
  soft: string;
  text: string;
};

export type LogisticsChannelColorKey =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'cyan'
  | 'blue'
  | 'purple'
  | 'gray'
  | 'custom';

export const DEFAULT_LOGISTICS_CHANNEL = '#58a65c';
export const DEFAULT_LOGISTICS_PRIORITY = 5;

export const LOGISTICS_CHANNELS: LogisticsChannel[] = [
  { id: '#e85f5c', localizationKey: 'red', label: '红', name: '红色', color: '#e85f5c', soft: '#fde8e6', text: '#7a1f1b' },
  { id: '#f08a35', localizationKey: 'orange', label: '橙', name: '橙色', color: '#f08a35', soft: '#fff0df', text: '#7c3b09' },
  { id: '#d8ad22', localizationKey: 'yellow', label: '黄', name: '黄色', color: '#d8ad22', soft: '#fff6d8', text: '#6a5100' },
  { id: '#58a65c', localizationKey: 'green', label: '绿', name: '绿色', color: '#58a65c', soft: '#e9f6e8', text: '#225626' },
  { id: '#27a0a6', localizationKey: 'cyan', label: '青', name: '青色', color: '#27a0a6', soft: '#e2f6f7', text: '#07575c' },
  { id: '#3f8fd8', localizationKey: 'blue', label: '蓝', name: '蓝色', color: '#3f8fd8', soft: '#e6f1fc', text: '#164f86' },
  { id: '#7868d8', localizationKey: 'purple', label: '紫', name: '紫色', color: '#7868d8', soft: '#eceafd', text: '#362d83' },
  { id: '#68737d', localizationKey: 'gray', label: '灰', name: '灰色', color: '#68737d', soft: '#edf0f2', text: '#333c44' },
];

const CHANNEL_BY_ID = new Map(LOGISTICS_CHANNELS.map((channel) => [channel.id, channel]));

const HEX_COLOR_RE = /^#?[0-9a-fA-F]{6}$/;

function normalizeHexColor(value: string): string | undefined {
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return undefined;
  return `#${trimmed.replace(/^#/, '').toLowerCase()}`;
}

export function normalizeLogisticsChannel(channel?: string): string {
  const trimmed = channel?.trim();
  if (!trimmed) return DEFAULT_LOGISTICS_CHANNEL;
  return normalizeHexColor(trimmed) ?? trimmed;
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function channelIdFromColor(color: string): string {
  return normalizeHexColor(color) ?? DEFAULT_LOGISTICS_CHANNEL;
}

export function logisticsChannelMeta(channel?: string): LogisticsChannel {
  const id = normalizeLogisticsChannel(channel);
  const customColor = normalizeHexColor(id);
  if (customColor) {
    const knownColor = CHANNEL_BY_ID.get(customColor);
    if (knownColor) return knownColor;
    return {
      id: customColor,
      localizationKey: 'custom',
      label: '自',
      name: '自定义色',
      color: customColor,
      soft: `${customColor}24`,
      text: customColor,
    };
  }
  const known = CHANNEL_BY_ID.get(id);
  if (known) return known;
  const fallback = LOGISTICS_CHANNELS[hashString(id) % LOGISTICS_CHANNELS.length];
  return {
    id,
    label: '自',
    name: id,
    color: fallback.color,
    soft: fallback.soft,
    text: fallback.text,
  };
}
