import { useUnitPreferences } from '../../units/useUnitPreferences';
import type { SyntheticEvent } from 'react';
import { iconUrl, nameOf } from '../../data/database';
import { flowDisplayValue, flowUnitLabel } from '../../units/flowPresentation';

export type IOPort = {
  materialId: string; rate?: number; amountLabel?: string; maxAlternative?: boolean;
  ignored?: boolean; toggleLabel?: string; onToggle?: () => void;
};

const hideOnErr = (e: SyntheticEvent<HTMLImageElement>) => {
  e.currentTarget.style.visibility = 'hidden';
};

// The compact preview gives each icon 40px. Keep per-second decimals from
// running into the next output, without rounding the underlying flow.
export function compactPortRate(value: number): string {
  const full = String(value);
  if (full.length <= 6) return full;
  const rounded = String(Number(value.toPrecision(4)));
  return rounded.length <= 6 ? rounded : value.toExponential(1);
}

export function Port({
  materialId,
  rate,
  amountLabel,
  maxAlternative,
  highlight,
  lit,
  compact = false,
  ignored,
  toggleLabel,
  onToggle,
}: {
  materialId: string;
  rate?: number;
  amountLabel?: string;
  maxAlternative?: boolean;
  highlight?: boolean;
  lit?: boolean;
  compact?: boolean;
  ignored?: boolean;
  toggleLabel?: string;
  onToggle?: () => void;
}) {
  useUnitPreferences();
  const displayRate = rate == null ? undefined : flowDisplayValue(materialId, rate);
  const icon = <img src={iconUrl(materialId)} alt="" className={`oni-icon h-8 w-8 object-contain ${lit && !ignored ? 'lit' : ''}`} onError={hideOnErr} />;
  const className = `group/port relative flex ${compact ? 'w-10' : 'w-[52px]'} shrink-0 flex-col items-center py-0.5 transition-opacity ${ignored ? 'opacity-35 grayscale' : ''} ${highlight ? 'bg-codex-maroon/10 ring-1 ring-codex-maroon/40' : ''}`;
  const content = (
    <>
      {icon}
      {amountLabel != null ? (
        <div className="relative mt-0.5 w-full">
          <div className="flex items-center justify-center leading-none transition-opacity duration-100 group-hover/port:opacity-0">
            <span className="text-[11px] font-semibold text-ink">{amountLabel}</span>
          </div>
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center px-0.5 text-center text-[10px] font-bold leading-tight text-ink opacity-0 transition-opacity duration-100 group-hover/port:opacity-100">{nameOf(materialId)}</span>
        </div>
      ) : displayRate != null ? (
        <div className="relative mt-0.5 w-full">
          <div className="flex flex-col items-center leading-none transition-opacity duration-100 group-hover/port:opacity-0">
            <span className="whitespace-nowrap text-[11px] font-semibold text-ink">
              {maxAlternative && <span className="mr-0.5 text-[8px] font-bold">max</span>}
              {compact ? compactPortRate(displayRate) : displayRate}
            </span>
            <span className="text-[8px] text-ink-soft">{flowUnitLabel(materialId)}</span>
          </div>
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center px-0.5 text-center text-[10px] font-bold leading-tight text-ink opacity-0 transition-opacity duration-100 group-hover/port:opacity-100">{nameOf(materialId)}</span>
        </div>
      ) : (
        <span className="pointer-events-none absolute inset-x-0 top-full z-10 flex items-center justify-center px-0.5 text-center text-[10px] font-bold leading-tight text-ink opacity-0 transition-opacity duration-100 group-hover/port:opacity-100">{nameOf(materialId)}</span>
      )}
    </>
  );
  return onToggle ? (
    <button type="button" onClick={onToggle} aria-pressed={!!ignored} aria-label={toggleLabel}
      title={compact && displayRate != null && compactPortRate(displayRate) !== String(displayRate)
        ? `${toggleLabel} · ${displayRate} ${flowUnitLabel(materialId)}` : toggleLabel}
      data-ignored={ignored || undefined}
      className={`${className} rounded-sm cursor-pointer hover:bg-ink/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}>
      {content}
    </button>
  ) : <div data-ignored={ignored || undefined} className={className}>{content}</div>;
}

export function RecipeFlow({
  entityIcon,
  entitySubLabel,
  entitySubClass,
  inputs,
  outputs,
  active,
  highlightMaterialId,
  maxPortsPerRow,
  minPortRows = 1,
}: {
  entityIcon: string;
  entitySubLabel?: string;
  entitySubClass?: string;
  inputs: IOPort[];
  outputs: IOPort[];
  active?: boolean;
  highlightMaterialId?: string;
  maxPortsPerRow?: number;
  minPortRows?: number;
}) {
  const arrow = (show: boolean) => <span className={`shrink-0 text-[12px] text-ink-soft/50 ${show ? '' : 'invisible'}`}>▸</span>;
  const portGroup = (ports: IOPort[], direction: 'i' | 'o') => {
    if (!maxPortsPerRow) {
      return (
        <div className="flex min-w-0 flex-wrap items-center justify-center gap-1">
          {ports.map((p, i) => <Port key={direction + i} {...p} highlight={p.materialId === highlightMaterialId} lit={active} />)}
        </div>
      );
    }
    const rows = Array.from({ length: Math.ceil(ports.length / maxPortsPerRow) }, (_, row) => (
      ports.slice(row * maxPortsPerRow, (row + 1) * maxPortsPerRow)
    ));
    // 紧凑项为 57px 高、行距 4px；预留两排时，一排和两排保持等高，第三排自然撑开。
    const reservedHeight = Math.max(1, minPortRows) * 57 + Math.max(0, minPortRows - 1) * 4;
    return (
      <div className="flex min-w-0 flex-col items-center justify-center gap-1" style={{ minHeight: reservedHeight }}>
        {rows.map((row, rowIndex) => (
          <div key={rowIndex} className="flex items-center justify-center gap-1">
            {row.map((p, i) => <Port key={direction + (rowIndex * maxPortsPerRow + i)} {...p} highlight={p.materialId === highlightMaterialId} lit={active} compact />)}
          </div>
        ))}
      </div>
    );
  };
  return (
    <div className="grid grid-cols-[1fr_auto_auto_auto_1fr] items-center gap-1 px-2.5 py-2">
      {portGroup(inputs, 'i')}
      {arrow(inputs.length > 0)}
      <div className="flex shrink-0 flex-col items-center gap-0.5">
        <img src={entityIcon} alt="" className={`oni-icon h-11 w-11 object-contain ${active ? 'lit' : ''}`} onError={hideOnErr} />
        {entitySubLabel && <span className={`text-[10px] font-bold leading-none ${entitySubClass ?? 'text-ink-soft'}`}>{entitySubLabel}</span>}
      </div>
      {arrow(outputs.length > 0)}
      {portGroup(outputs, 'o')}
    </div>
  );
}
