type StorageShim = Storage & { values: Map<string, string>; writes: string[] };

const values = new Map<string, string>([
  ['oni-canvas-theme', 'sepia'],
  ['oni-canvas', '{"state":{"nodes":[]},"version":8}'],
]);
const writes: string[] = [];
const storage: StorageShim = {
  values,
  writes,
  get length() { return values.size; },
  clear: () => values.clear(),
  getItem: (key) => values.get(key) ?? null,
  key: (index) => [...values.keys()][index] ?? null,
  removeItem: (key) => { values.delete(key); },
  setItem: (key, value) => {
    writes.push(key);
    values.set(key, String(value));
  },
};

let systemPrefersDark = true;
const mediaListeners: Array<(event: MediaQueryListEvent) => void> = [];
const mediaQueryList = {
  get matches() { return systemPrefersDark; },
  media: '(prefers-color-scheme: dark)',
  onchange: null,
  addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
    if (type === 'change') mediaListeners.push(listener as (event: MediaQueryListEvent) => void);
  },
  removeEventListener: () => undefined,
  dispatchEvent: () => true,
  addListener: (listener: (event: MediaQueryListEvent) => void) => mediaListeners.push(listener),
  removeListener: () => undefined,
} as unknown as MediaQueryList;

const windowListeners = new Map<string, EventListener[]>();
const fakeWindow = {
  localStorage: storage,
  matchMedia: () => mediaQueryList,
  addEventListener: (type: string, listener: EventListener) => {
    const registered = windowListeners.get(type) ?? [];
    registered.push(listener);
    windowListeners.set(type, registered);
  },
};

const rootAttributes = new Map<string, string>();
const rootStyle = {} as CSSStyleDeclaration;
const themeColor = { content: '' } as HTMLMetaElement;
const fakeDocument = {
  documentElement: {
    style: rootStyle,
    setAttribute: (name: string, value: string) => rootAttributes.set(name, value),
  },
  head: {},
  querySelector: () => themeColor,
} as unknown as Document;

Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });
Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });

const {
  THEME_STORAGE_KEY,
  getResolvedTheme,
  getThemePreference,
  initializeTheme,
  normalizeThemePreference,
  resolveThemePreference,
  setThemePreference,
} = await import('./index');

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

initializeTheme();
check('无效存储值回退为跟随系统', (
  normalizeThemePreference('sepia') === 'system'
  && getThemePreference() === 'system'
  && getResolvedTheme() === 'dark'
));
check('跟随系统可以稳定解析为浅色或深色', (
  resolveThemePreference('system', 'light') === 'light'
  && resolveThemePreference('system', 'dark') === 'dark'
  && resolveThemePreference('light', 'dark') === 'light'
));
check('初始化同步根节点、原生控件配色与浏览器主题色', (
  rootAttributes.get('data-theme') === 'dark'
  && rootStyle.colorScheme === 'dark'
  && themeColor.content === '#202124'
));

const canvasBefore = storage.getItem('oni-canvas');
setThemePreference('light');
check('设置主题只写入独立键且不改变画布存档', (
  storage.getItem(THEME_STORAGE_KEY) === 'light'
  && storage.getItem('oni-canvas') === canvasBefore
  && writes.every((key) => key === THEME_STORAGE_KEY)
));

setThemePreference('system');
systemPrefersDark = false;
mediaListeners.forEach((listener) => listener({ matches: false } as MediaQueryListEvent));
check('系统配色变化会实时更新跟随系统主题', (
  getThemePreference() === 'system'
  && getResolvedTheme() === 'light'
  && rootAttributes.get('data-theme') === 'light'
));

storage.setItem(THEME_STORAGE_KEY, 'dark');
windowListeners.get('storage')?.forEach((listener) => listener({
  key: THEME_STORAGE_KEY,
  newValue: 'dark',
} as StorageEvent));
check('其他标签页的主题选择会同步到当前页面', (
  getThemePreference() === 'dark'
  && getResolvedTheme() === 'dark'
));

storage.setItem(THEME_STORAGE_KEY, 'light');
windowListeners.get('pageshow')?.forEach((listener) => listener({} as PageTransitionEvent));
check('页面从往返缓存恢复时会重新读取主题', (
  getThemePreference() === 'light'
  && getResolvedTheme() === 'light'
  && themeColor.content === '#fcfcfa'
));

Object.defineProperty(fakeWindow, 'localStorage', {
  configurable: true,
  get: () => { throw new Error('storage denied'); },
});
let storageReadWasSafe = true;
try {
  windowListeners.get('pageshow')?.forEach((listener) => listener({} as PageTransitionEvent));
} catch {
  storageReadWasSafe = false;
}
check('本地存储读取异常不会阻断主题初始化', (
  storageReadWasSafe
  && getThemePreference() === 'system'
  && getResolvedTheme() === 'light'
));

console.log(failures === 0 ? '\n主题运行时检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
