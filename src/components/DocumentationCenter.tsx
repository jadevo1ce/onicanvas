import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LearningDocumentDialog } from './LearningDocumentDialog';
import { QuickStartDocument, type QuickStartDevice } from './docs/QuickStartDocument';
import { BalanceBreakpointDocument, BALANCE_BREAKPOINT_SECTIONS } from './docs/BalanceBreakpointDocument';
import { IgnoredPortsDocument, IGNORED_PORTS_SECTIONS } from './docs/IgnoredPortsDocument';
import { documentationHash, type DocumentId } from './docs/documentRoutes';
import { DocumentCanvasViewer } from './docs/DocumentCanvasViewer';
import { ProcessAllDocument, PROCESS_ALL_SECTIONS } from './docs/ProcessAllDocument';

type Props = {
  documentId: DocumentId;
  onExit: () => void;
};

const DOCUMENTS = [
  {
    id: 'quick-start-desktop',
    titleKey: 'documentation.desktopQuickStart',
    device: 'desktop',
    group: 'gettingStarted',
  },
  {
    id: 'quick-start-mobile',
    titleKey: 'documentation.mobileQuickStart',
    device: 'mobile',
    group: 'gettingStarted',
  },
  {
    id: 'balance-breakpoint',
    titleKey: 'documentation.balanceBreakpoint',
    group: 'features',
  },
  {
    id: 'process-all',
    titleKey: 'documentation.processAll',
    group: 'features',
  },
  {
    id: 'ignored-ports',
    titleKey: 'documentation.ignoredPorts',
    group: 'features',
  },
] as const satisfies ReadonlyArray<{
  id: DocumentId;
  titleKey: 'documentation.desktopQuickStart' | 'documentation.mobileQuickStart' | 'documentation.balanceBreakpoint' | 'documentation.ignoredPorts' | 'documentation.processAll';
  device?: QuickStartDevice;
  group: 'gettingStarted' | 'features';
}>;

function MenuIcon() {
  return (
    <svg viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <path d="M3.5 5.25h13M3.5 10h13M3.5 14.75h13" strokeLinecap="round" />
    </svg>
  );
}

function CollapseIcon() {
  return (
    <svg viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="m11.5 5-5 5 5 5M16 5l-5 5 5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function DocumentIcon() {
  return (
    <svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.35" aria-hidden>
      <path d="M4 2.25h6.25L14 6v9.75H4z" strokeLinejoin="round" />
      <path d="M10 2.5V6h3.5M6.25 9h5.5M6.25 11.5h5.5" strokeLinecap="round" />
    </svg>
  );
}

export function DocumentationCenter({ documentId, onExit }: Props) {
  const { t } = useTranslation('interaction');
  const { t: tCalculation } = useTranslation('calculation');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const activeDocument = DOCUMENTS.find((document) => document.id === documentId) ?? DOCUMENTS[0];

  useEffect(() => setMobileNavigationOpen(false), [documentId]);

  useEffect(() => {
    if (!mobileNavigationOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setMobileNavigationOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape, true);
    return () => window.removeEventListener('keydown', closeOnEscape, true);
  }, [mobileNavigationOpen]);

  const sectionLinks = activeDocument.id === 'balance-breakpoint'
    ? BALANCE_BREAKPOINT_SECTIONS.map(({ id, titleKey }) => ({ id, title: tCalculation(titleKey) }))
    : activeDocument.id === 'process-all'
      ? PROCESS_ALL_SECTIONS.map(({ id, titleKey }) => ({ id, title: tCalculation(titleKey) }))
    : activeDocument.id === 'ignored-ports'
      ? IGNORED_PORTS_SECTIONS.map(({ id, titleKey }) => ({ id, title: tCalculation(titleKey) }))
    : [
    { id: 'place-node', title: tCalculation('quickStart.steps.place.nav') },
    { id: 'configure-node', title: tCalculation('quickStart.steps.configure.nav') },
    { id: 'solve-graph', title: tCalculation('quickStart.steps.solve.nav') },
  ];

  const scrollToSection = (id: string, mobile: boolean) => {
    if (mobile) setMobileNavigationOpen(false);
    requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const documentLinks = (group: 'gettingStarted' | 'features', mobile = false) => DOCUMENTS.filter((document) => document.group === group).map((document) => {
    const selected = document.id === documentId;
    return (
      <div key={document.id}>
        <a
          href={documentationHash(document.id)}
          aria-current={selected ? 'page' : undefined}
          onClick={() => {
            if (mobile) setMobileNavigationOpen(false);
          }}
          className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2.5 text-left text-[14px] transition-colors ${
            selected
              ? 'bg-ink/[0.07] font-medium text-ink/88'
              : 'font-normal text-ink/55 hover:bg-ink/[0.045] hover:text-ink/82'
          }`}
        >
          <span className={selected ? 'text-accent/85' : 'text-ink/42'}><DocumentIcon /></span>
          <span className="min-w-0 truncate">{t(document.titleKey)}</span>
        </a>
        {selected && (
          <div className="ml-[18px] mt-1 border-l border-divider pl-3">
            {sectionLinks.map((section) => (
              <button
                key={section.id}
                type="button"
                onClick={() => scrollToSection(section.id, mobile)}
                className="block w-full rounded-md px-2 py-1.5 text-left text-[12px] leading-5 text-ink/48 transition-colors hover:bg-ink/[0.045] hover:text-ink/78 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/30"
              >
                {section.title}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  });

  const documentNavigation = (mobile = false) => (
    <nav id={mobile ? 'oni-mobile-document-navigation' : undefined} aria-label={t('documentation.selector')} className="space-y-6">
      {(['gettingStarted', 'features'] as const).map((group) => (
        <div key={group}>
          <div className="mb-1.5 px-2.5 text-[12px] font-medium text-ink/42">{t(`documentation.${group}`)}</div>
          <div className="space-y-0.5">{documentLinks(group, mobile)}</div>
        </div>
      ))}
    </nav>
  );

  return (
    <LearningDocumentDialog title={t('documentation.title')} onClose={onExit}>
      <DocumentCanvasViewer key={documentId}>
      <div className="relative flex min-h-0 flex-1">
        {mobileNavigationOpen && (
          <div className="absolute inset-0 z-30 md:hidden">
            <button
              type="button"
              onClick={() => setMobileNavigationOpen(false)}
              aria-label={t('documentation.collapseNavigation')}
              className="absolute inset-y-0 right-0 left-[min(84vw,320px)] bg-black/75"
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label={t('documentation.selector')}
              className="absolute inset-y-0 left-0 z-10 flex w-[min(84vw,320px)] flex-col border-r border-divider bg-surface-raised shadow-[var(--shadow-dialog)]"
            >
              <div className="flex items-center gap-2 px-4 py-4">
                <div className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink/88">{t('documentation.title')}</div>
                <button
                  type="button"
                  onClick={() => setMobileNavigationOpen(false)}
                  aria-label={t('documentation.collapseNavigation')}
                  title={t('documentation.collapseNavigation')}
                  className="grid h-9 w-9 flex-none place-items-center rounded-md text-ink/48 transition-colors hover:bg-ink/[0.07] hover:text-ink/82 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/30"
                >
                  <CollapseIcon />
                </button>
              </div>
              <div className="oni-scroll overflow-y-auto px-4 pb-4 pt-5">
                {documentNavigation(true)}
              </div>
            </aside>
          </div>
        )}

        {sidebarOpen ? (
          <aside className="hidden w-[264px] flex-none border-r border-divider bg-surface-raised/35 px-3.5 py-4 md:block">
            <div className="sticky top-0">
              <div className="flex items-center gap-2 px-2 py-1.5">
                <div className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink/82">{t('documentation.title')}</div>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label={t('documentation.collapseNavigation')}
                  title={t('documentation.collapseNavigation')}
                  className="grid h-8 w-8 flex-none place-items-center rounded-md text-ink/42 transition-colors hover:bg-ink/[0.07] hover:text-ink/78 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/30"
                >
                  <CollapseIcon />
                </button>
              </div>
              <div className="mt-7">{documentNavigation()}</div>
            </div>
          </aside>
        ) : (
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label={t('documentation.expandNavigation')}
            title={t('documentation.expandNavigation')}
            className="absolute left-4 top-4 z-20 hidden h-9 w-9 place-items-center rounded-md text-ink/42 transition-colors hover:bg-ink/[0.07] hover:text-ink/78 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/30 md:grid"
          >
            <MenuIcon />
          </button>
        )}

        <div key={documentId} className="oni-scroll min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="border-b border-divider px-4 py-3 pr-14 md:hidden">
            <button
              type="button"
              onClick={() => setMobileNavigationOpen((open) => !open)}
              aria-expanded={mobileNavigationOpen}
              aria-controls="oni-mobile-document-navigation"
              className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] font-medium text-ink/78 transition-colors hover:bg-ink/[0.045] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/30"
            >
              <span className="text-ink/48"><MenuIcon /></span>
              <span className="min-w-0 flex-1 truncate">{t(activeDocument.titleKey)}</span>
            </button>
          </div>
          {activeDocument.id === 'balance-breakpoint'
            ? <BalanceBreakpointDocument />
            : activeDocument.id === 'process-all'
              ? <ProcessAllDocument />
            : activeDocument.id === 'ignored-ports'
              ? <IgnoredPortsDocument />
            : <QuickStartDocument device={activeDocument.device} />}
        </div>
      </div>
      </DocumentCanvasViewer>
    </LearningDocumentDialog>
  );
}
