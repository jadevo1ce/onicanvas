import rocket from './locales/zh-CN/rocket.json';

export type RocketDiagnosticTranslationKey = keyof typeof rocket.diagnostics;

/** Keep persisted or future unknown diagnostics readable without displaying an internal key. */
export function rocketDiagnosticTranslationKey(code: string): RocketDiagnosticTranslationKey {
  return Object.hasOwn(rocket.diagnostics, code) ? code as RocketDiagnosticTranslationKey : 'unknown';
}
