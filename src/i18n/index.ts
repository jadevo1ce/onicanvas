import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { defaultNamespace, resources } from './resources';
import {
  initialLocale,
  localePreference,
  resolveLocalePreference,
  saveLocalePreference,
  type LocalePreference,
  type SupportedLocale,
} from './locale';

let initialization: Promise<typeof i18n> | null = null;

function applyDocumentLocale(locale: SupportedLocale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.documentElement.dir = 'ltr';
  document.title = i18n.t('app.title', { ns: 'common', lng: locale });
}

export function initializeI18n(): Promise<typeof i18n> {
  if (initialization) return initialization;
  initialization = i18n
    .use(initReactI18next)
    .init({
      resources,
      lng: initialLocale(),
      fallbackLng: 'zh-CN',
      supportedLngs: ['zh-CN', 'en'],
      defaultNS: defaultNamespace,
      fallbackNS: defaultNamespace,
      interpolation: { escapeValue: false },
      returnNull: false,
      react: { useSuspense: false },
    })
    .then(() => {
      applyDocumentLocale(i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN');
      i18n.on('languageChanged', (language) => {
        applyDocumentLocale(language === 'en' ? 'en' : 'zh-CN');
      });
      if (typeof window !== 'undefined') {
        window.addEventListener('languagechange', () => {
          if (localePreference() === 'system') {
            void i18n.changeLanguage(resolveLocalePreference('system'));
          }
        });
      }
      return i18n;
    });
  return initialization;
}

export async function setLocalePreference(preference: LocalePreference): Promise<void> {
  saveLocalePreference(preference);
  await i18n.changeLanguage(resolveLocalePreference(preference));
}

export function activeLocale(): SupportedLocale {
  return i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
}

export { default as i18n } from 'i18next';
export * from './locale';
