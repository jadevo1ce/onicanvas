import { activeLocale, type SupportedLocale } from './index';

const intlLocale = (locale: SupportedLocale): string => locale === 'en' ? 'en-US' : 'zh-CN';

export function formatLocalizedNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  locale = activeLocale(),
): string {
  return new Intl.NumberFormat(intlLocale(locale), options).format(value);
}

export function formatLocalizedDate(
  value: Date | number,
  options?: Intl.DateTimeFormatOptions,
  locale = activeLocale(),
): string {
  return new Intl.DateTimeFormat(intlLocale(locale), options).format(value);
}

export function localizedCollator(
  options?: Intl.CollatorOptions,
  locale = activeLocale(),
): Intl.Collator {
  return new Intl.Collator(intlLocale(locale), options);
}
