import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { resources } from '../../i18n/resources';
import './breakpointCutDemo.css';

type Point = { x: number; y: number };
type DemoKey = keyof typeof resources['zh-CN']['calculation']['balanceBreakpoint']['cutDemo'];

/** A teaching view of the hatch example. Splitting only changes this illustration. */
export function BreakpointCutDemo() {
  const { t } = useTranslation('calculation');
  const [cut, setCut] = useState(false);
  const [compact, setCompact] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, '');
  const text = (key: DemoKey) => t(`balanceBreakpoint.cutDemo.${key}`);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const update = () => setCompact(element.clientWidth < 580);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const source: Point = compact ? { x: 180, y: 60 } : { x: 80, y: 153 };
  const outlet: Point = compact
    ? { x: 180, y: cut ? 164 : 238 }
    : { x: cut ? 215 : 290, y: 153 };
  const inlet: Point = compact
    ? { x: 180, y: cut ? 354 : 238 }
    : { x: cut ? 415 : 290, y: 153 };
  const hatch: Point = compact ? { x: 180, y: 453 } : { x: cut ? 545 : 460, y: 153 };
  const diner: Point = compact ? { x: 180, y: 568 } : { x: 690, y: 153 };
  const line = (from: Point, to: Point, key: string) => (
    <path key={key} className="breakpoint-cut-demo__edge" markerEnd={`url(#${id}-arrow)`}
      d={compact
        ? `M ${from.x} ${from.y + 60} V ${to.y - 28}`
        : `M ${from.x + 46} ${from.y} H ${to.x - 35}`} />
  );
  const node = (point: Point, icon: string, label: string, detail: string, kind = '', hidden = false) => (
    <g className={`breakpoint-cut-demo__node ${kind}`} style={{
      transform: `translate(${point.x}px, ${point.y}px)`, opacity: hidden ? 0 : 1,
    }} aria-hidden={hidden}>
      <image className="oni-mat-icon" href={icon} x="-21" y="-23" width="42" height="42" />
      <text y={compact ? 32 : 38} className="breakpoint-cut-demo__name">{label}</text>
      <text y={compact ? 50 : 59} className="breakpoint-cut-demo__detail">{detail}</text>
    </g>
  );

  return (
    <figure className="my-6" data-breakpoint-cut-demo data-cut={cut}>
      <div ref={container} className="breakpoint-cut-demo overflow-hidden rounded-lg border border-divider">
        <div className="flex items-center justify-between gap-3 px-4 pt-4 text-[13px] leading-5 sm:px-5">
          <span className="font-semibold text-ink/85">{text(cut ? 'splitTitle' : 'joinedTitle')}</span>
          <span className="text-ink/50">{text('unit')}</span>
        </div>
        <svg viewBox={compact ? '0 0 360 675' : '0 0 780 305'} className="block w-full" role="img"
          aria-labelledby={`${id}-title ${id}-description`}>
          <title id={`${id}-title`}>{text(cut ? 'splitTitle' : 'joinedTitle')}</title>
          <desc id={`${id}-description`}>{text(cut ? 'splitDescription' : 'joinedDescription')}</desc>
          <defs>
            <marker id={`${id}-arrow`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 1 1 L 7 4 L 1 7" fill="none" stroke="var(--color-canvas-line)" strokeWidth="1.3" />
            </marker>
            <pattern id={`${id}-dots`} x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="0.7" fill="var(--color-canvas-line)" opacity="0.25" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#${id}-dots)`} />

          <g className="breakpoint-cut-demo__split" style={{ opacity: cut ? 1 : 0 }} aria-hidden={!cut}>
            <rect x={compact ? 10 : 12} y={compact ? 12 : 25} width={compact ? 340 : 265} height={compact ? 238 : 234}
              rx="10" className="breakpoint-cut-demo__region" />
            <rect x={compact ? 10 : 357} y={compact ? 309 : 25} width={compact ? 340 : 411} height={compact ? 348 : 234}
              rx="10" className="breakpoint-cut-demo__region" />
            <text x={compact ? 65 : 144} y="48" className="breakpoint-cut-demo__region-title">{text('left')}</text>
            <text x={compact ? 65 : 561} y={compact ? 338 : 48} className="breakpoint-cut-demo__region-title">{text('right')}</text>
            <path className="breakpoint-cut-demo__cut-line" d={compact ? 'M 28 278 H 332' : 'M 317 30 V 270'} />
            <rect x={compact ? 161 : 298} y={compact ? 259 : 127} width="38" height="38" rx="19" fill="var(--color-canvas)" />
            <image href="/oni-icons/ui/tool/scissors.png" x={compact ? 166 : 303} y={compact ? 264 : 132} width="28" height="28" />
            <text x={compact ? 252 : 317} y={compact ? 283 : 199} className="breakpoint-cut-demo__cut-label">{text('cutHere')}</text>
          </g>

          {line(source, outlet, 'production')}
          {line(inlet, hatch, 'consumption')}
          {line(hatch, diner, 'food')}
          {node(source, '/oni-icons/geyser/big_volcano.png', text('volcano'), text('fixedVolcano'), 'breakpoint-cut-demo__fixed')}
          {node(outlet, '/oni-icons/IgneousRock.png', text('rock'), cut ? text('production') : text('connected'), 'breakpoint-cut-demo__outlet')}
          {node(inlet, '/oni-icons/IgneousRock.png', text('rock'), text('consumption'), 'breakpoint-cut-demo__inlet', !cut)}
          {node(hatch, '/oni-icons/HatchHard.png', text('hatch'), text(cut ? 'twoHatches' : 'fiveHatches'))}
          {node(diner, '/oni-icons/MinionStandard.png', text('duplicant'), text('fixedDuplicant'), 'breakpoint-cut-demo__fixed')}
          <g className="breakpoint-cut-demo__node" style={{
            transform: `translate(${compact ? 225 : (hatch.x + diner.x) / 2}px, ${compact ? 522 : 118}px)`,
          }}>
            <image className="oni-mat-icon" href="/oni-icons/CookedMeat.png" x="-12" y="-15" width="24" height="24" />
          </g>
          <g className="breakpoint-cut-demo__split" style={{ opacity: cut ? 1 : 0 }} aria-hidden={!cut}>
            <text x={compact ? 180 : 145} y="236" className="breakpoint-cut-demo__surplus">{text('surplus')}</text>
            <text x={compact ? 180 : 562} y={compact ? 646 : 236} className="breakpoint-cut-demo__region-note">{text('ownDemand')}</text>
          </g>
        </svg>
        {!cut && <p className="mx-auto mb-4 max-w-[600px] px-5 text-center text-[14px] leading-6 text-ink/75">{text('prompt')}</p>}
        <div className="flex justify-center px-4 pb-5">
          <button type="button" aria-pressed={cut} onClick={() => setCut((value) => !value)}
            className="inline-flex min-h-11 items-center gap-2 rounded-md border border-accent/50 bg-accent/10 px-5 py-2 text-[14px] font-semibold text-accent transition-colors hover:bg-accent/15 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
            {!cut && <img src="/oni-icons/ui/tool/scissors.png" alt="" className="h-5 w-5 object-contain" />}
            {text(cut ? 'rejoin' : 'cut')}
          </button>
        </div>
      </div>
      <figcaption className="mt-3 space-y-1 text-[14px] leading-6">
        <p aria-live="polite" className="font-medium text-ink/85">{text(cut ? 'splitSummary' : 'joinedSummary')}</p>
      </figcaption>
    </figure>
  );
}
