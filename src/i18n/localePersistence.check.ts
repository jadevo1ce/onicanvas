type StorageShim = Storage & { values: Map<string, string> };

const values = new Map<string, string>();
const localStorageShim: StorageShim = {
  values,
  get length() { return values.size; },
  clear: () => values.clear(),
  getItem: (key) => values.get(key) ?? null,
  key: (index) => [...values.keys()][index] ?? null,
  removeItem: (key) => { values.delete(key); },
  setItem: (key, value) => { values.set(key, String(value)); },
};

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    localStorage: localStorageShim,
    addEventListener: () => undefined,
  },
});
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: localStorageShim,
});
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    language: 'en-US',
    languages: ['en-US'],
  },
});

const {
  LOCALE_PREFERENCE_KEY,
  localePreference,
  saveLocalePreference,
} = await import('./locale');
const {
  i18n,
  initializeI18n,
  setLocalePreference,
} = await import('./index');

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('未保存语言时保留跟随系统偏好', localePreference() === 'system');

saveLocalePreference('zh-CN');
check('语言偏好使用稳定键写入本地存储', (
  localStorageShim.getItem(LOCALE_PREFERENCE_KEY) === 'zh-CN'
  && localePreference() === 'zh-CN'
));

await initializeI18n();
await setLocalePreference('en');
check('切换英文同时更新 i18next 与持久化偏好', (
  i18n.resolvedLanguage === 'en'
  && localStorageShim.getItem(LOCALE_PREFERENCE_KEY) === 'en'
  && localePreference() === 'en'
));

await setLocalePreference('zh-CN');
check('切回简体中文同时更新 i18next 与持久化偏好', (
  i18n.resolvedLanguage === 'zh-CN'
  && localStorageShim.getItem(LOCALE_PREFERENCE_KEY) === 'zh-CN'
  && localePreference() === 'zh-CN'
));

await setLocalePreference('system');
check('跟随系统保留偏好本身并解析当前系统语言', (
  i18n.resolvedLanguage === 'en'
  && localStorageShim.getItem(LOCALE_PREFERENCE_KEY) === 'system'
  && localePreference() === 'system'
));

console.log(failures === 0 ? '\n语言偏好持久化检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
