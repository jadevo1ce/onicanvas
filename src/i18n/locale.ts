import { readCanvasCache } from '../persistence/canvasStorageKey';

export const SUPPORTED_LOCALES = ['zh-CN', 'en'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export type LocalePreference = 'system' | SupportedLocale;

// Language names are autonyms: they stay recognizable even before the user
// understands the currently selected interface language.
export const LOCALE_AUTONYMS: Record<SupportedLocale, string> = {
  'zh-CN': '简体中文',
  en: 'English',
};

export const LOCALE_PREFERENCE_KEY = 'oni-canvas-locale';

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function normalizeLocale(value: unknown): SupportedLocale | null {
  if (typeof value !== 'string') return null;
  const normalized = value.replace('_', '-').toLowerCase();
  if (normalized === 'zh' || normalized.startsWith('zh-')) return 'zh-CN';
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  return null;
}

export function systemLocale(): SupportedLocale {
  if (typeof navigator === 'undefined') return 'zh-CN';
  for (const value of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const locale = normalizeLocale(value);
    if (locale) return locale;
  }
  return 'en';
}

export function localePreference(): LocalePreference {
  const raw = storage()?.getItem(LOCALE_PREFERENCE_KEY);
  if (raw === 'system' || raw === 'zh-CN' || raw === 'en') return raw;
  return 'system';
}

export function initialLocale(): SupportedLocale {
  const persisted = storage();
  const raw = persisted?.getItem(LOCALE_PREFERENCE_KEY);
  if (raw === 'zh-CN' || raw === 'en') return raw;
  if (raw === 'system') return systemLocale();
  // 保持老用户原有的中文界面；新用户才默认跟随系统。
  if (persisted && readCanvasCache(persisted) != null) return 'zh-CN';
  return systemLocale();
}

export function resolveLocalePreference(preference: LocalePreference): SupportedLocale {
  return preference === 'system' ? systemLocale() : preference;
}

export function saveLocalePreference(preference: LocalePreference): void {
  storage()?.setItem(LOCALE_PREFERENCE_KEY, preference);
}
