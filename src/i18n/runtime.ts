import i18n from 'i18next';
import type { TranslationNamespace } from './resources';

type RuntimeInterpolation = Readonly<Record<string, string | number>>;

function interpolateFallback(template: string, values: RuntimeInterpolation): string {
  return template.replace(/{{\s*([^{}]+?)\s*}}/g, (match, rawKey: string) => {
    const value = values[rawKey.trim()];
    return value == null ? match : String(value);
  });
}

/**
 * Translate messages created outside React render functions while preserving
 * deterministic Chinese output for standalone model checks that do not boot i18next.
 */
export function runtimeT(
  namespace: TranslationNamespace,
  key: string,
  fallbackZhCN: string,
  values: RuntimeInterpolation = {},
): string {
  if (!i18n.isInitialized) return interpolateFallback(fallbackZhCN, values);
  return String(i18n.t(key, {
    ns: namespace,
    defaultValue: fallbackZhCN,
    ...values,
  }));
}
