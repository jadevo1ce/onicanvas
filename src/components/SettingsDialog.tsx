import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LOCALE_AUTONYMS,
  localePreference,
  setLocalePreference,
  type LocalePreference,
  type SupportedLocale,
} from '../i18n';
import { useStore } from '../store';
import { UnitSettings } from './UnitSettings';
import { SettingSwitch } from './SettingSwitch';
import {
  setThemePreference,
  useThemePreference,
  type ThemePreference,
} from '../theme';

function CloseIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <path d="m5 5 10 10M15 5 5 15" strokeLinecap="round" />
    </svg>
  );
}

function ThemeOptionIcon({ preference }: { preference: ThemePreference }) {
  if (preference === 'light') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
        <circle cx="12" cy="12" r="3.5" />
        <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (preference === 'dark') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
        <path d="M19.6 15.1A8.3 8.3 0 0 1 8.9 4.4 8.4 8.4 0 1 0 19.6 15.1Z" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <rect x="3" y="4" width="18" height="13" rx="1.5" />
      <path d="M8.5 21h7M12 17v4M12 4v13" strokeLinecap="round" />
      <path d="M15.1 8.2a2.8 2.8 0 0 0 3.3 3.3 3.3 3.3 0 1 1-3.3-3.3Z" strokeLinejoin="round" />
    </svg>
  );
}

function SettingRow({ title, description, checked, onChange }: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex min-h-[76px] items-center gap-5 border-b border-divider py-4 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold text-fg">{title}</div>
        <div className="mt-1 text-[12px] font-normal leading-5 text-fg-subtle">{description}</div>
      </div>
      <SettingSwitch checked={checked} onChange={onChange} label={title} />
    </div>
  );
}

type LanguageOption =
  | { value: 'system'; labelKey: 'language.system' }
  | { value: SupportedLocale; label: string };

const LANGUAGE_OPTIONS: LanguageOption[] = [
  { value: 'system', labelKey: 'language.system' },
  { value: 'zh-CN', label: LOCALE_AUTONYMS['zh-CN'] },
  { value: 'en', label: LOCALE_AUTONYMS.en },
];

const THEME_OPTIONS: Array<{
  value: ThemePreference;
  labelKey: 'theme.system' | 'theme.light' | 'theme.dark';
}> = [
  { value: 'system', labelKey: 'theme.system' },
  { value: 'light', labelKey: 'theme.light' },
  { value: 'dark', labelKey: 'theme.dark' },
];

export function SettingsDialog({ open, onOpenChange }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('settings');
  const dialogRef = useRef<HTMLElement>(null);
  const [language, setLanguage] = useState<LocalePreference>(() => localePreference());
  const theme = useThemePreference();
  const autoSolve = useStore((state) => state.autoSolve);
  const showAutoSolveControl = useStore((state) => state.showAutoSolveControl);
  const showUsageHints = useStore((state) => state.showUsageHints);
  const setAutoSolve = useStore((state) => state.setAutoSolve);
  const setShowAutoSolveControl = useStore((state) => state.setShowAutoSolveControl);
  const setShowUsageHints = useStore((state) => state.setShowUsageHints);

  const changeLanguage = (preference: LocalePreference) => {
    setLanguage(preference);
    void setLocalePreference(preference);
  };

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      // Do not steal focus from a switch between Space down and Space up.
      const dialog = dialogRef.current;
      if (dialog && !dialog.contains(document.activeElement)) dialog.focus();
    }, 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onOpenChange(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onOpenChange, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[108] flex items-center justify-center bg-overlay p-4 backdrop-blur-[1px] max-md:p-0"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onOpenChange(false); }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-dialog-title"
        data-escape-layer="settings-modal"
        className="oni-floating-window oni-mobile-fullscreen flex max-h-[calc(100vh-2rem)] w-full max-w-[560px] flex-col overflow-hidden border border-border bg-surface shadow-[var(--shadow-dialog)] outline-none max-md:h-full max-md:max-h-none max-md:border-0 max-md:shadow-none"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-center px-7 pb-4 pt-6 max-md:px-5 max-md:pb-3 max-md:pt-5">
          <h2 id="settings-dialog-title" className="text-[18px] font-semibold tracking-[-0.01em] text-fg">{t('title')}</h2>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={t('close')}
            className="oni-floating-close ml-auto grid h-9 w-9 place-items-center text-fg-subtle transition-colors hover:text-fg focus-visible:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40"
          >
            <CloseIcon />
          </button>
        </header>
        <div className="mx-7 shrink-0 border-t border-divider max-md:mx-5" />

        <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-7 pt-2 max-md:px-5 max-md:pb-6">
          <div className="border-b border-divider py-4">
            <div id="settings-theme-title" className="text-[14px] font-semibold text-fg">{t('theme.title')}</div>
            <div id="settings-theme-description" className="mt-1 text-[12px] font-normal leading-5 text-fg-subtle">{t('theme.description')}</div>
            <div
              className="mt-3 grid grid-cols-3 gap-2"
              role="radiogroup"
              aria-labelledby="settings-theme-title"
              aria-describedby="settings-theme-description"
            >
              {THEME_OPTIONS.map((option) => {
                const selected = theme === option.value;
                return (
                  <label
                    key={option.value}
                    data-theme-setting-option={option.value}
                    className={`relative flex min-h-[68px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-center text-[12px] font-semibold transition-colors ${selected
                      ? 'border-accent/45 bg-accent-surface text-accent'
                      : 'border-border bg-control text-fg-muted hover:bg-surface-hover hover:text-fg'
                    }`}
                  >
                    <input
                      className="peer sr-only"
                      type="radio"
                      name="oni-theme-preference"
                      value={option.value}
                      checked={selected}
                      onChange={() => setThemePreference(option.value)}
                    />
                    <span className="pointer-events-none absolute inset-0 rounded-lg peer-focus-visible:ring-2 peer-focus-visible:ring-focus-ring peer-focus-visible:ring-offset-1 peer-focus-visible:ring-offset-surface" aria-hidden />
                    <span className="relative" aria-hidden><ThemeOptionIcon preference={option.value} /></span>
                    <span className="relative">{t(option.labelKey)}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="border-b border-divider py-4">
            <div className="text-[14px] font-semibold text-fg">{t('language.title')}</div>
            <div className="mt-1 text-[12px] font-normal leading-5 text-fg-subtle">{t('language.description')}</div>
            <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label={t('language.title')}>
              {LANGUAGE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  data-language-menu-option={option.value}
                  aria-pressed={language === option.value}
                  onClick={() => changeLanguage(option.value)}
                  className={`min-h-9 rounded-lg border px-2 py-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-1 focus-visible:ring-offset-surface ${language === option.value
                    ? 'border-accent/45 bg-accent-surface text-accent'
                    : 'border-border bg-control text-fg-muted hover:bg-surface-hover hover:text-fg'
                  }`}
                >
                  {'label' in option ? option.label : t(option.labelKey)}
                </button>
              ))}
            </div>
          </div>
          <UnitSettings />
          <SettingRow
            title={t('showAutoSolveControl.title')}
            description={t('showAutoSolveControl.description')}
            checked={showAutoSolveControl}
            onChange={setShowAutoSolveControl}
          />
          <SettingRow
            title={t('autoSolve.title')}
            description={showAutoSolveControl
              ? t('autoSolve.visibleDescription')
              : t('autoSolve.hiddenDescription')}
            checked={autoSolve}
            onChange={setAutoSolve}
          />
          <SettingRow
            title={t('showUsageHints.title')}
            description={t('showUsageHints.description')}
            checked={showUsageHints}
            onChange={setShowUsageHints}
          />
        </div>
      </section>
    </div>
  );
}
