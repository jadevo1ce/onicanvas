// 来源/去处选择器：列出产出/消耗某物质的转化过程，按种类分组（建筑/小动物/植物/间歇泉/相变）
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { iconUrl } from '../data/database';
import { flowLabel } from '../units/flowPresentation';
import {
  defaultCritterPortsForProcess, processesProducing, processesConsuming, groupByKind,
  KIND_EMOJI, type Process,
} from '../data/processes';
import { effectiveManualRecipePorts } from '../data/manualFabricatorModel';
import {
  DEFAULT_PLANT_CONFIG,
  carnivorePlantPreyForMaterial,
  defaultCarnivorePlantPrey,
  plantCalculationRecord,
} from '../data/plantModel';
import {
  materialCapabilityPortMatchesItemMaterial,
  materialPlacementIntents,
  type MaterialPlacementIntent,
} from '../calculation/capabilities/materialCapabilities';
import type { ItemMaterialBinding } from '../types';
import { officialGameName, type GameCatalogDomain } from '../i18n/game';
import type { SupportedLocale } from '../i18n';

const Icon = ({ id, src, size = 18 }: { id: string; src?: string; size?: number }) => (
  <img src={src ?? iconUrl(id)} alt="" width={size} height={size} className="shrink-0 object-contain"
    onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
);

// 速率小标签：来源看输出该物质的速率，去处看输入
const rateOf = (p: Process, materialId: string, side: 'out' | 'in', transitionLabel: string) => {
  const prey = side === 'in'
    ? carnivorePlantPreyForMaterial(p.entityId, materialId) ?? defaultCarnivorePlantPrey(p.entityId)
    : defaultCarnivorePlantPrey(p.entityId);
  const effective = p.kind === 'plant' && prey
    ? plantCalculationRecord(p.entityId, { ...DEFAULT_PLANT_CONFIG, prey }).ports
    : defaultCritterPortsForProcess(p) ?? effectiveManualRecipePorts(p);
  const ports = side === 'out' ? effective.outputs : effective.inputs;
  const r = ports.find((x) => x.materialId === materialId)?.rate ?? 0;
  if (!p.continuous) return transitionLabel;
  return flowLabel(materialId, r);
};

const PICKER_GAME_DOMAIN: Partial<Record<Process['kind'], GameCatalogDomain>> = {
  building: 'recipes', critter: 'critters', plant: 'plants', geyser: 'geysers', duplicant: 'duplicants',
};

function localizedPickerName(process: Process, locale: SupportedLocale): string {
  if (locale !== 'en') return process.name;
  const domain = PICKER_GAME_DOMAIN[process.kind];
  if (!domain) return process.name;
  const catalogId = process.kind === 'geyser' ? process.entityId.replace(/^geyser\//, '')
    : process.kind === 'duplicant' && process.entityId === 'MinionStandard' ? 'MinionConfig' : process.entityId;
  const officialZh = officialGameName(catalogId, { domain, locale: 'zh-CN' });
  return officialZh === process.name ? officialGameName(catalogId, { domain, locale: 'en' }) ?? process.name : process.name;
}

export function ProcessPicker({
  materialId, itemMaterial, side, onPick, onExternal, onClose,
}: {
  materialId: string;
  /** Effective binding for multi-primary-element items; omitted means unlocked. */
  itemMaterial?: ItemMaterialBinding;
  side: 'source' | 'dest';
  onPick: (processId: string, intent?: MaterialPlacementIntent) => void;
  /** 选了「外部节点」：填负=输入、正=输出、自动=缓冲 */
  onExternal?: () => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation('detail');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const [q, setQ] = useState('');
  const list = useMemo(
    () => (side === 'source' ? processesProducing(materialId) : processesConsuming(materialId)),
    [materialId, side],
  );
  const capabilities = useMemo(
    () => materialPlacementIntents(materialId, side === 'source' ? 'output' : 'input')
      .filter((intent) => materialCapabilityPortMatchesItemMaterial(intent.anchor, itemMaterial)),
    [itemMaterial, materialId, side],
  );
  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const filtered = s ? list.filter((p) => `${p.name} ${localizedPickerName(p, locale)}`.toLowerCase().includes(s)) : list;
    return groupByKind(filtered);
  }, [list, locale, q]);
  const visibleCapabilities = useMemo(() => {
    const search = q.trim().toLowerCase();
    if (!search) return capabilities;
    return capabilities.filter((intent) => (
      `${intent.process.name} ${intent.process.entityName} ${intent.label}`.toLowerCase().includes(search)
    ));
  }, [capabilities, q]);

  return (
    <div className="oni-floating-panel nodrag absolute z-50 max-h-80 w-72 overflow-y-auto border border-border bg-surface-raised text-fg shadow-[var(--shadow-panel)]"
      style={{ top: '100%', marginTop: 8, ...(side === 'source' ? { left: 0 } : { right: 0 }) }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="sticky top-0 flex items-center gap-2 border-b border-divider bg-surface-raised p-2">
        <span className="text-xs font-bold text-accent">{t(side === 'source' ? 'processPicker.addSource' : 'processPicker.addDestination')}</span>
        <button onClick={onClose} aria-label={t('processPicker.close')} title={t('processPicker.close')} className="ml-auto text-fg-muted hover:text-fg">✕</button>
      </div>
      <div className="p-2">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('processPicker.search')}
          className="mb-2 w-full rounded-none border border-border bg-control px-2 py-1 text-xs text-fg outline-none placeholder:text-fg-subtle focus:border-accent focus:ring-2 focus:ring-focus-ring/25" />
        {/* 外部节点：一个节点、填负=输入 / 正=输出 / 自动=缓冲 */}
        {onExternal && (
          <div className="mb-1.5 border-b border-divider pb-1.5">
            <div className="px-1 py-0.5 text-[11px] font-medium text-fg-muted">⊕ {t('processPicker.external')}</div>
            <button onClick={() => onExternal()}
              className="flex w-full items-center gap-2 rounded-none px-1.5 py-1 text-left text-xs hover:bg-accent-surface">
              <span className="text-accent">⊡</span>
              <span>{t('processPicker.externalNode')}<span className="text-fg-muted">{t('processPicker.externalHint')}</span></span>
            </button>
          </div>
        )}
        {visibleCapabilities.length > 0 && (
          <div className="mb-1.5 border-b border-divider pb-1.5">
            <div className="px-1 py-0.5 text-[11px] font-medium text-fg-muted">
              ◇ {t('processPicker.capabilities', { count: visibleCapabilities.length })}
            </div>
            {visibleCapabilities.map((intent) => (
              <button key={intent.intentId} onClick={() => onPick(intent.process.id, intent)}
                className="flex w-full items-center gap-2 rounded-none px-1.5 py-1 text-left text-xs hover:bg-accent-surface">
                <Icon id={intent.process.entityId} src={intent.process.iconSrc} />
                <span className="min-w-0 truncate">
                  {intent.process.name}
                  <span className="ml-1 text-accent">· {intent.label}</span>
                </span>
                <span className="ml-auto shrink-0 text-[11px] text-fg-muted">
                  {intent.anchor.rate == null ? t('processPicker.configure') : flowLabel(materialId, intent.anchor.rate)}
                </span>
              </button>
            ))}
          </div>
        )}
        {groups.length === 0 && visibleCapabilities.length === 0
          && <div className="py-4 text-center text-xs text-fg-muted">{t(side === 'source' ? 'processPicker.noSource' : 'processPicker.noDestination')}</div>}
        {groups.map((g) => (
          <div key={g.kind} className="mb-1">
            <div className="px-1 py-0.5 text-[11px] font-medium text-fg-muted">{KIND_EMOJI[g.kind]} {t(`processPicker.kind.${g.kind}`)} · {g.items.length}</div>
            {g.items.map((p) => (
              <button key={p.id} onClick={() => onPick(p.id)}
                className="flex w-full items-center gap-2 rounded-none px-1.5 py-1 text-left text-xs hover:bg-accent-surface">
                <Icon id={p.entityId} src={p.iconSrc} />
                <span className="truncate">{localizedPickerName(p, locale)}</span>
                <span className="ml-auto shrink-0 text-[11px] text-fg-muted">{rateOf(p, materialId, side === 'source' ? 'out' : 'in', t('processPicker.transition'))}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
