export type PowerBadgeTone = 'positive' | 'negative';

export interface PowerNodeBadgeModel {
  label: string;
  secondary?: string;
  title: string;
  tone: PowerBadgeTone;
}

const toneClass: Record<PowerBadgeTone, string> = {
  positive: 'text-success',
  negative: 'text-danger',
};

const halo = { textShadow: '0 1px 3px var(--color-paper), 0 0 3px var(--color-paper)' };

export function PowerNodeBadge({ badge, className = '' }: { badge: PowerNodeBadgeModel; className?: string }) {
  return (
    <div
      className={`flex select-none items-center gap-1.5 whitespace-nowrap leading-tight ${className}`}
      title={badge.title}
    >
      <img
        src="/oni-icons/Power.png"
        alt=""
        className="h-7 w-7 shrink-0 object-contain"
        style={{ filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.12))' }}
        onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
      />
      <span className="flex flex-col items-start gap-px">
        <span className={`whitespace-nowrap text-[11px] font-bold ${toneClass[badge.tone]}`} style={halo}>{badge.label}</span>
        {badge.secondary && <span className="whitespace-nowrap text-[10px] font-semibold text-ink-soft" style={halo}>{badge.secondary}</span>}
      </span>
    </div>
  );
}
