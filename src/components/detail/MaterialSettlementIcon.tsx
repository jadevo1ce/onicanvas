import type { MaterialSettlement } from '../../types';

type SettlementIconMode = Exclude<MaterialSettlement, 'normal'>;

/** Original game props: keep material in storage, or pass it through a dispenser. */
export function MaterialSettlementIcon({ mode, className }: {
  mode: SettlementIconMode;
  className?: string;
}) {
  return (
    <img
      src={mode === 'breakpoint' ? '/oni-icons/boundary/storage-solid.png' : '/oni-icons/ObjectDispenser.png'}
      className={`object-contain ${className ?? ''}`}
      alt=""
      aria-hidden="true"
      draggable={false}
      data-settlement-icon={mode}
    />
  );
}
