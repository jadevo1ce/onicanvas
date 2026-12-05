import { useSyncExternalStore } from 'react';

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = Exclude<ThemePreference, 'system'>;

export const THEME_STORAGE_KEY = 'oni-canvas-theme';
export const THEME_MEDIA_QUERY = '(prefers-color-scheme: dark)';
export const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: '#fcfcfa',
  dark: '#202124',
};

type ThemeListener = () => void;

let preference: ThemePreference = 'system';
let resolvedTheme: ResolvedTheme = 'light';
let initialized = false;
let mediaQueryList: MediaQueryList | null = null;
const listeners = new Set<ThemeListener>();

export function normalizeThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

function themeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readThemePreference(): ThemePreference {
  try {
    return normalizeThemePreference(themeStorage()?.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

function persistThemePreference(nextPreference: ThemePreference): void {
  try {
    themeStorage()?.setItem(THEME_STORAGE_KEY, nextPreference);
  } catch {
    // Storage can be unavailable in private or restricted browser contexts.
  }
}

function systemTheme(): ResolvedTheme {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light';
    mediaQueryList ??= window.matchMedia(THEME_MEDIA_QUERY);
    return mediaQueryList.matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function resolveThemePreference(
  nextPreference: ThemePreference,
  systemPreference: ResolvedTheme = systemTheme(),
): ResolvedTheme {
  return nextPreference === 'system' ? systemPreference : nextPreference;
}

function applyDocumentTheme(theme: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  try {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;

    let themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!themeColor && document.head) {
      themeColor = document.createElement('meta');
      themeColor.name = 'theme-color';
      document.head.append(themeColor);
    }
    if (themeColor) themeColor.content = THEME_COLORS[theme];
  } catch {
    // A partial/custom DOM should not prevent the application from rendering.
  }
}

function publishTheme(nextPreference: ThemePreference, nextResolvedTheme: ResolvedTheme): void {
  const changed = preference !== nextPreference || resolvedTheme !== nextResolvedTheme;
  preference = nextPreference;
  resolvedTheme = nextResolvedTheme;
  applyDocumentTheme(nextResolvedTheme);
  if (changed) listeners.forEach((listener) => listener());
}

function synchronizeTheme(nextPreference: ThemePreference): void {
  publishTheme(nextPreference, resolveThemePreference(nextPreference));
}

function listenForRuntimeChanges(): void {
  if (typeof window === 'undefined') return;

  const onSystemThemeChange = (event: MediaQueryListEvent) => {
    if (preference !== 'system') return;
    publishTheme('system', event.matches ? 'dark' : 'light');
  };

  try {
    mediaQueryList ??= typeof window.matchMedia === 'function'
      ? window.matchMedia(THEME_MEDIA_QUERY)
      : null;
    if (mediaQueryList) {
      if (typeof mediaQueryList.addEventListener === 'function') {
        mediaQueryList.addEventListener('change', onSystemThemeChange);
      } else {
        mediaQueryList.addListener(onSystemThemeChange);
      }
    }
  } catch {
    mediaQueryList = null;
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
    const nextPreference = event.key === THEME_STORAGE_KEY
      ? normalizeThemePreference(event.newValue)
      : readThemePreference();
    synchronizeTheme(nextPreference);
  });

  window.addEventListener('pageshow', () => {
    synchronizeTheme(readThemePreference());
  });
}

/**
 * Synchronizes the persisted preference with the document and installs the
 * browser listeners once. Call before React renders; index.html also applies
 * the same values inline so the very first paint has the correct scheme.
 */
export function initializeTheme(): void {
  synchronizeTheme(readThemePreference());
  if (initialized) return;
  initialized = true;
  listenForRuntimeChanges();
}

export function setThemePreference(nextPreference: ThemePreference): void {
  const normalizedPreference = normalizeThemePreference(nextPreference);
  persistThemePreference(normalizedPreference);
  synchronizeTheme(normalizedPreference);
}

export function getThemePreference(): ThemePreference {
  return preference;
}

export function getResolvedTheme(): ResolvedTheme {
  return resolvedTheme;
}

export function subscribeTheme(listener: ThemeListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribeTheme, getThemePreference, () => 'system');
}

export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribeTheme, getResolvedTheme, () => 'light');
}
