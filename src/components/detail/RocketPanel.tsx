import { presentTemperatureText, temperatureLabel } from '../../units/temperature';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { iconUrl, nameOf } from '../../data/database';
import { flowLabel } from '../../units/flowPresentation';
import {
  ROCKET_MODULES, ROCKET_OXIDIZER_EFFICIENCIES,
  rocketEngineById, rocketModuleById, type RocketModule, type RocketModuleCategory,
} from '../../data/rocketCatalog';
import { rocketPorts, rocketStats, type RocketConfig } from '../../data/rocketModel';
import { canMoveRocketModule } from '../../data/rocketAssembly';
import { rocketEngineModelById, rocketModuleCompatibility, rocketOxidizerStorage } from '../../data/rocketEngineModels';
import { rocketDiagnosticTranslationKey } from '../../i18n/rocket';
import type { DriverCtx } from './driverRegistry';
import {
  Callout, CalculationDisclosure, DraftNumberUnitField, MetricRows,
  OneCardSettingRow, Seg, SelectSettingRow, TextField, TwoCardSettingRow,
} from './primitives';
import { SquareCardGrid, SquareOptionCard } from './SquareOptionCard';
import { hideOnErr } from './chrome';
import { appendRocketModule, moveRocketModule, patchRocketModuleLoad } from './rocketPanelModel';

const categories: readonly RocketModuleCategory[] = ['propellant', 'command', 'cargo', 'mission', 'power'];
const editableStorage = new Set(['fuel', 'solid-oxidizer', 'liquid-oxidizer', 'databank', 'diamond']);
const rowButton = 'flex h-8 min-w-8 items-center justify-center px-1 text-xs text-ink-soft transition hover:bg-accent-surface hover:text-accent disabled:opacity-25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40';
const number = (value: number, digits = 2): string => Number.isFinite(value)
  ? String(Math.round(value * 10 ** digits) / 10 ** digits)
  : '—';

/** One concrete SO rocket. Inventory is configuration; the graph receives nominal cruise rates. */
export function RocketPanel({ ctx }: { ctx: DriverCtx<RocketConfig> }) {
  const { t, i18n } = useTranslation('rocket');
  const english = i18n.resolvedLanguage === 'en';
  const cfg = ctx.cfg;
  const stats = rocketStats(cfg);
  const engine = rocketEngineById.get(cfg.engineId);
  const engineModel = rocketEngineModelById.get(cfg.engineId);
  const oxidizerStorage = rocketOxidizerStorage(cfg);
  const availableCategories = categories.filter((category) => category !== 'propellant'
    || engineModel?.allowsLiquidFuelTank || engineModel?.usesOxidizer);
  const ports = rocketPorts(cfg);
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState<RocketModuleCategory>('command');
  const activeCategory = availableCategories.includes(category) ? category : 'command';
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const localized = (entry: { name: string; nameEn: string }) => english ? entry.nameEn : entry.name;
  const heightText = t('units.heightValue', { value: stats.height, max: stats.maxHeight });
  const fuelUnit = engine?.fuelUnit === 'radbolt' ? t('units.radbolt') : t('units.kg');
  const capacityUnit = (module: RocketModule) => module.storageKind === 'battery'
    ? t('units.joule')
    : ['databank', 'critter', 'artifact'].includes(module.storageKind) ? t('units.count') : t('units.kg');
  const moduleSummary = (module: RocketModule) => [
    t('stack.heightBurden', { height: module.height, burden: module.burden }),
    ...(module.capacity > 0 ? [t('stack.capacityValue', { value: number(module.capacity), unit: capacityUnit(module) })] : []),
    ...(module.generationW ? [t('stack.solarGeneration', { value: number(module.generationW) })] : []),
  ].join(' · ');
  const showModule = (instanceId: string) => {
    setExpandedId(instanceId);
    requestAnimationFrame(() => rowRefs.current.get(instanceId)?.scrollIntoView({ block: 'nearest' }));
  };

  useEffect(() => {
    if (expandedId && !cfg.modules.some((module) => module.instanceId === expandedId)) setExpandedId(null);
  }, [cfg.modules, expandedId]);

  const addModule = (moduleId: string) => {
    if (rocketModuleCompatibility(cfg, moduleId)) return;
    const next = appendRocketModule(cfg.modules, moduleId);
    const added = next.find((module) => !cfg.modules.some((old) => old.instanceId === module.instanceId));
    ctx.update({ modules: next });
    setAdding(false);
    setQuery('');
    if (added) showModule(added.instanceId);
  };
  const search = query.trim().toLowerCase();
  const candidates = ROCKET_MODULES.filter((module) => module.category === activeCategory
    && !['fuel', 'no-oxidizer'].includes(rocketModuleCompatibility(cfg, module.id) ?? '')
    && (!search || `${module.name} ${module.nameEn} ${module.id}`.toLowerCase().includes(search)));
  const hasCommand = cfg.modules.some((module) => rocketModuleById.get(module.moduleId)?.command);
  const hasRobot = cfg.modules.some((module) => rocketModuleById.get(module.moduleId)?.robot);
  const hasTop = cfg.modules.some((module) => rocketModuleById.get(module.moduleId)?.topOnly);

  return (
    <div className="flex flex-col gap-4" data-rocket-panel>
      <section className="flex flex-col gap-2" aria-label={t('summary.title')}>
        <div className="grid grid-cols-3 gap-2" data-rocket-summary>
          {[
            { label: t('summary.height'), value: heightText },
            { label: t(cfg.loadMode === 'full' ? 'summary.fullRange' : 'summary.loadedRange'), value: t('units.hexValue', { value: number(stats.rangeHex) }) },
            { label: t('summary.endurance'), value: stats.enduranceCycles == null ? t('summary.unavailable') : t('units.cycleValue', { value: number(stats.enduranceCycles) }) },
          ].map((item) => (
            <div key={item.label} className="min-w-0 border border-border bg-surface-subtle px-1.5 py-2 text-center">
              <div className="text-[10px] leading-4 text-ink-soft">{item.label}</div>
              <div className="mt-1 text-[12px] font-bold tabular-nums text-ink">{item.value}</div>
            </div>
          ))}
        </div>
        <div className="text-[11px] text-ink-soft">{t('summary.singleRocket')}</div>
        {stats.diagnostics.filter((diagnostic) => diagnostic.severity !== 'info').map((diagnostic, index) => (
          <Callout key={`${diagnostic.code}:${diagnostic.moduleInstanceId ?? index}`} tone={diagnostic.severity === 'error' ? 'error' : 'warn'}>
            <span>{t(`diagnostics.${rocketDiagnosticTranslationKey(diagnostic.code)}`, diagnostic.params ?? {})}</span>
            {diagnostic.moduleInstanceId && (
              <button type="button" className="ml-2 font-semibold text-accent underline underline-offset-2"
                onClick={() => showModule(diagnostic.moduleInstanceId!)}>{t('stack.locate')}</button>
            )}
          </Callout>
        ))}
        {stats.valid && <div className="text-[11px] font-semibold text-success">{t('summary.structureValid')}</div>}
      </section>

      <section className="flex flex-col gap-2" data-rocket-stack>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-ink">{t('stack.title')}</h3>
          <button type="button" onClick={() => setAdding((value) => !value)} aria-expanded={adding}
            className="min-h-8 border border-border bg-surface-subtle px-2.5 text-xs font-bold text-accent hover:bg-accent-surface">
            {t(adding ? 'stack.closePicker' : 'stack.add')}
          </button>
        </div>
        {adding && (
          <div className="flex flex-col gap-2 border-l-2 border-divider pl-2" data-rocket-module-picker>
            <Seg value={activeCategory} onChange={setCategory} wrap ariaLabel={t('stack.categories')}
              options={availableCategories.map((value) => ({ v: value, label: t(`category.${value}`) }))} />
            <TextField value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('stack.search')}
              aria-label={t('stack.search')} className="w-full" />
            <SquareCardGrid className="grid grid-cols-3 gap-2">
              {candidates.map((module) => {
                const topUnavailable = module.topOnly && hasTop;
                const storageUnavailable = rocketModuleCompatibility(cfg, module.id) === 'oxidizer-storage';
                const unavailable = storageUnavailable || topUnavailable || (module.command && hasCommand) || (module.robot && hasRobot);
                return <SquareOptionCard key={module.id} title={localized(module)} iconSrc={`/oni-icons/${module.id}.png`}
                  detail={storageUnavailable ? t('stack.oxidizerStorageMismatch') : topUnavailable ? t('stack.uniqueTop') : unavailable ? t('stack.unique') : moduleSummary(module)} disabled={unavailable}
                  actionLabel={t('stack.addNamed', { name: localized(module) })} onActivate={() => addModule(module.id)} />;
              })}
            </SquareCardGrid>
            {candidates.length === 0 && <p className="py-2 text-center text-xs text-ink-soft">{t('stack.noMatches')}</p>}
          </div>
        )}
        <div className="text-[10px] text-ink-soft">{t('stack.direction')}</div>
        {cfg.modules.length === 0 && <p className="border-l-2 border-divider py-2 pl-2 text-xs text-ink-soft">{t('stack.empty')}</p>}
        {[...cfg.modules].reverse().map((instance) => {
          const module = rocketModuleById.get(instance.moduleId);
          const title = module ? localized(module) : t('stack.unknown');
          const expanded = expandedId === instance.instanceId;
          const loadEditable = module && editableStorage.has(module.storageKind) && module.capacity > 0;
          return (
            <div key={instance.instanceId} ref={(element) => { if (element) rowRefs.current.set(instance.instanceId, element); else rowRefs.current.delete(instance.instanceId); }}
              className="border border-border bg-paper" data-rocket-module={instance.instanceId} data-rocket-module-type={instance.moduleId}>
              <div className="flex min-h-14 items-center gap-1 px-1">
                <button type="button" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : instance.instanceId)}
                  className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40">
                  <img src={`/oni-icons/${instance.moduleId}.png`} alt="" className="oni-icon h-10 w-10 shrink-0 object-contain" onError={hideOnErr} />
                  <span className="min-w-0">
                    <span className="block text-[11px] font-bold leading-4 text-ink">{title}</span>
                    <span className="block text-[10px] leading-4 text-ink-soft">{module && moduleSummary(module)}</span>
                  </span>
                </button>
                <div className="flex shrink-0 items-center">
                  <button type="button" className={rowButton} disabled={!canMoveRocketModule(cfg.modules, instance.instanceId, 'up')}
                    aria-label={t('stack.moveUp', { name: title })} title={t('stack.moveUp', { name: title })}
                    onClick={() => ctx.update({ modules: moveRocketModule(cfg.modules, instance.instanceId, 'up') })}>↑</button>
                  <button type="button" className={rowButton} disabled={!canMoveRocketModule(cfg.modules, instance.instanceId, 'down')}
                    aria-label={t('stack.moveDown', { name: title })} title={t('stack.moveDown', { name: title })}
                    onClick={() => ctx.update({ modules: moveRocketModule(cfg.modules, instance.instanceId, 'down') })}>↓</button>
                  <button type="button" className={`${rowButton} hover:text-danger`} aria-label={t('stack.remove', { name: title })}
                    title={t('stack.remove', { name: title })}
                    onClick={() => ctx.update({ modules: cfg.modules.filter((item) => item.instanceId !== instance.instanceId) })}>×</button>
                </div>
              </div>
              {expanded && module && (
                <div className="flex flex-col gap-2 border-t border-divider bg-surface-subtle p-2" data-rocket-module-editor={instance.instanceId}>
                  {module.topOnly && <div className="text-[11px] text-ink-soft">{t('stack.topOnly')}</div>}
                  {module.storageKind === 'fuel' && engine && <MetricRows rows={[{ label: t('load.fuel'), value: nameOf(engine.fuelId) }]} />}
                  {module.storageKind === 'solid-oxidizer' && (
                    <>
                      <SelectSettingRow label={t('load.solidOxidizer')} value={cfg.oxidizerId}
                        onChange={(event) => ctx.update({ oxidizerId: event.target.value as RocketConfig['oxidizerId'] })}>
                        {cfg.oxidizerId === 'LiquidOxygen' && <option value="LiquidOxygen" disabled>{nameOf('LiquidOxygen')}</option>}
                        {(['OxyRock', 'Fertilizer'] as const).map((id) => <option key={id} value={id}>
                          {t('load.oxidizerOption', { name: nameOf(id), efficiency: ROCKET_OXIDIZER_EFFICIENCIES[id] })}
                        </option>)}
                      </SelectSettingRow>
                      <div className="text-[10px] text-ink-soft">{t('load.solidOxidizerShared')}</div>
                    </>
                  )}
                  {module.storageKind === 'liquid-oxidizer' && <MetricRows rows={[{ label: t('load.oxidizer'), value: nameOf('LiquidOxygen') }]} />}
                  {module.requiredDlc.includes('DLC3_ID') && <Callout tone="info">{t('stack.bionicPack')}</Callout>}
                  {loadEditable && cfg.loadMode === 'custom' ? (
                    <OneCardSettingRow label={t('load.moduleAmount')}>
                      <DraftNumberUnitField value={instance.loadAmount} min={0} step={module.storageKind === 'databank' ? 1 : 0.1}
                        unit={capacityUnit(module)} onCommit={(raw) => {
                          if (raw.trim() && Number.isFinite(Number(raw))) ctx.update({ modules: patchRocketModuleLoad(cfg.modules, instance.instanceId, Number(raw)) });
                        }} />
                    </OneCardSettingRow>
                  ) : loadEditable ? (
                    <MetricRows rows={[{ label: t('load.fullAmount'), value: `${number(module.capacity)} ${capacityUnit(module)}` }]} />
                  ) : <div className="text-[11px] text-ink-soft">{t('stack.staticOnly')}</div>}
                  {loadEditable && cfg.loadMode === 'full' && <div className="text-[10px] text-ink-soft">{t('load.customHint')}</div>}
                  {(module.category === 'mission' || module.category === 'cargo' || module.category === 'power') && <div className="text-[11px] text-ink-soft">{t('stack.taskNotModeled')}</div>}
                </div>
              )}
            </div>
          );
        })}
        <div className="flex items-center gap-2 border border-border bg-surface-subtle p-2" data-rocket-engine-base aria-label={t('engine.title')}>
          <img src={`/oni-icons/${cfg.engineId}.png`} alt="" className="oni-icon h-10 w-10 object-contain" onError={hideOnErr} />
          <div className="min-w-0 text-[11px]">
            <div className="font-bold text-ink">{engine ? localized(engine) : t('engine.unknown')}</div>
            <div className="text-ink-soft">{t('stack.engineAtBottom')}{engine && ` · ${t('engine.maxHeight', { value: engine.maxHeight })}`}</div>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-2.5" data-rocket-propulsion>
        <h3 className="text-xs font-bold text-ink">{t('load.title')}</h3>
        <TwoCardSettingRow label={t('load.mode')}>
          <Seg value={cfg.loadMode} onChange={(loadMode) => ctx.update({ loadMode })} options={[
            { v: 'full', label: t('load.full') }, { v: 'custom', label: t('load.custom') },
          ]} />
        </TwoCardSettingRow>
        {engine && <MetricRows rows={[{ label: t('load.fuel'), value: nameOf(engine.fuelId) }]} />}
        <div className="text-[10px] text-ink-soft">{t('load.fuelAutomatic')}</div>
        {engine && engine.fuelCapacity > 0 && cfg.loadMode === 'custom' && (
          <OneCardSettingRow label={t('load.engineAmount')}>
            <DraftNumberUnitField value={cfg.engineFuelAmount} min={0} step={engine.fuelUnit === 'radbolt' ? 1 : 0.1}
              unit={fuelUnit} onCommit={(raw) => { if (raw.trim() && Number.isFinite(Number(raw))) ctx.update({ engineFuelAmount: Number(raw) }); }} />
          </OneCardSettingRow>
        )}
        {engine?.requiresOxidizer && <MetricRows rows={[{ label: t('load.oxidizer'),
          value: oxidizerStorage === 'none' ? t('load.pendingOxidizerTank') : nameOf(cfg.oxidizerId),
        }]} />}
        <MetricRows rows={[
          { label: t('load.totalFuel'), value: `${number(stats.fuelLoaded)} / ${number(stats.fuelCapacity)} ${fuelUnit}` },
          ...(engine?.requiresOxidizer ? [{ label: t('load.totalOxidizer'), value: `${number(stats.oxidizerLoaded)} / ${number(stats.oxidizerCapacity)} ${t('units.kg')}` }] : []),
        ]} />
        {engine?.requiresOxidizer && <div className="text-[10px] text-ink-soft">{t('load.singleOxidizer')}</div>}
      </section>

      <section className="flex flex-col gap-2.5" data-rocket-pilot>
        <h3 className="text-xs font-bold text-ink">{t('pilot.title')}</h3>
        {hasCommand && <TwoCardSettingRow label={t('pilot.mode')}>
          <Seg value={cfg.pilotMode} onChange={(pilotMode) => ctx.update({ pilotMode })} options={[
            { v: 'piloted', label: t('pilot.piloted') }, { v: 'autopilot', label: t('pilot.autopilot') },
          ]} />
        </TwoCardSettingRow>}
        {!hasCommand && hasRobot && <div className="text-[11px] font-semibold text-ink">{t('pilot.robotPrimary')}</div>}
        {hasCommand && (
          <OneCardSettingRow label={t('pilot.skill')}>
            <DraftNumberUnitField value={cfg.pilotSkill} min={0} step={1} unit={t('units.skill')}
              onCommit={(raw) => { if (raw.trim() && Number.isFinite(Number(raw))) ctx.update({ pilotSkill: Number(raw) }); }} />
          </OneCardSettingRow>
        )}
        <TwoCardSettingRow label={t('pilot.missionControl')}>
          <Seg value={cfg.missionControl} onChange={(missionControl) => ctx.update({ missionControl })} options={[
            { v: false, label: t('pilot.inactive') }, { v: true, label: t('pilot.active') },
          ]} />
        </TwoCardSettingRow>
        {cfg.missionControl && <Callout tone="info">{t('diagnostics.temporary-control')}</Callout>}
        <CalculationDisclosure summary={t('pilot.missionControlDetails')}>
          <p>{t('pilot.missionControlActivation')}</p>
          <p className="mt-2">{t('pilot.missionControlLimits')}</p>
          <p className="mt-2">{t('pilot.missionControlFormula')}</p>
          <p className="mt-2">{t('pilot.missionControlModel')}</p>
        </CalculationDisclosure>
        <div className="text-[11px] leading-5 text-ink-soft">{t('pilot.fixedConditions')}</div>
        {hasRobot && <div className="text-[11px] leading-5 text-ink-soft">{t('pilot.robotConditions')}</div>}
      </section>

      <section className="flex flex-col gap-2.5" data-rocket-exhaust>
        <h3 className="text-xs font-bold text-ink">{t('exhaust.title')}</h3>
        <TwoCardSettingRow label={t('exhaust.recovery')}>
          <Seg value={cfg.exhaustRecovery} onChange={(exhaustRecovery) => ctx.update({ exhaustRecovery })} options={[
            { v: false, label: t('exhaust.disabled') }, { v: true, label: t('exhaust.enabled') },
          ]} />
        </TwoCardSettingRow>
        {!cfg.exhaustRecovery && <div className="text-[11px] leading-5 text-ink-soft">{t('exhaust.disabledHint')}</div>}
        {cfg.exhaustRecovery && (
          <div className="flex flex-col gap-2.5 border-l-2 border-divider pl-2" data-rocket-exhaust-settings>
            <TwoCardSettingRow label={t('exhaust.events')}>
              <Seg value={cfg.exhaustEventMode} onChange={(exhaustEventMode) => ctx.update({ exhaustEventMode })} wrap options={[
                { v: 'launch', label: t('exhaust.launch') },
                { v: 'landing', label: t('exhaust.landing') },
                { v: 'both', label: t('exhaust.both') },
              ]} />
            </TwoCardSettingRow>
            <OneCardSettingRow label={t('exhaust.travelDistance')}>
              <DraftNumberUnitField value={cfg.exhaustTravelDistance} min={0} step={1} unit={t('units.tile')}
                onCommit={(raw) => { if (raw.trim() && Number.isFinite(Number(raw))) ctx.update({ exhaustTravelDistance: Number(raw) }); }} />
            </OneCardSettingRow>
            <OneCardSettingRow label={t('exhaust.missionInterval')}>
              <DraftNumberUnitField value={cfg.exhaustMissionInterval} min={0.01} step={0.1} unit={t('units.cycle')}
                onCommit={(raw) => { if (raw.trim() && Number.isFinite(Number(raw))) ctx.update({ exhaustMissionInterval: Number(raw) }); }} />
            </OneCardSettingRow>
            <OneCardSettingRow label={t('exhaust.recoveryRate')}>
              <DraftNumberUnitField value={cfg.exhaustRecoveryRate * 100} min={0} max={100} step={1} unit="%"
                onCommit={(raw) => { if (raw.trim() && Number.isFinite(Number(raw))) ctx.update({ exhaustRecoveryRate: Number(raw) / 100 }); }} />
            </OneCardSettingRow>
            <div className="flex items-center gap-2 border border-border bg-surface-subtle p-2 text-[11px]">
              <img src={iconUrl(stats.exhaust.materialId)} alt="" className="h-8 w-8 shrink-0 object-contain" onError={hideOnErr} />
              <div className="min-w-0 flex-1">
                <div className="font-bold text-ink">{nameOf(stats.exhaust.materialId)}</div>
                <div className="text-ink-soft">{presentTemperatureText(t('exhaust.productAtTemperature', { value: number(stats.exhaust.temperatureC) }))}</div>
              </div>
              <div className="font-mono font-semibold text-success">{t('exhaust.kgPerCycle', { value: number(stats.exhaust.recoveredKgPerCycle) })}</div>
            </div>
            <MetricRows rows={[
              { label: t('exhaust.movementTime'), value: t('exhaust.seconds', { value: number(stats.exhaust.movementSeconds, 3) }) },
              { label: t('exhaust.launchBurn'), value: t('exhaust.seconds', { value: number(stats.exhaust.launchBurnSeconds, 3) }) },
              { label: t('exhaust.landingBurn'), value: t('exhaust.seconds', { value: number(stats.exhaust.landingBurnSeconds, 3) }) },
              { label: t('exhaust.generatedPerMission'), value: t('exhaust.kg', { value: number(stats.exhaust.generatedKgPerMission) }) },
              { label: t('exhaust.recoveredPerMission'), value: t('exhaust.kg', { value: number(stats.exhaust.recoveredKgPerMission) }) },
              { label: t('exhaust.pulseHeat'), value: t('exhaust.kdtuPerSecond', { value: number(stats.exhaust.dryHeatKDTUPerSecond) }) },
              { label: t('exhaust.averageHeat'), value: t('exhaust.kdtuPerSecond', { value: number(stats.exhaust.recoveredHeatKDTUPerSecond) }) },
              { label: t('exhaust.heatCap'), value: `${number(stats.exhaust.dryHeatTemperatureCapC)}°C` },
            ]} />
            <Callout tone="info">{t('exhaust.modelHint')}</Callout>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2" data-rocket-rates>
        <h3 className="text-xs font-bold text-ink">{t('rates.title')}</h3>
        <div className="text-[11px] leading-5 text-ink-soft">{t('rates.nominal')}</div>
        {ports.inputs.map((port) => (
          <div key={port.materialId} className="flex items-center gap-2 text-[11px]">
            <img src={iconUrl(port.materialId)} alt="" className="h-6 w-6 object-contain" onError={hideOnErr} />
            <span className="min-w-0 flex-1 text-ink-soft">{nameOf(port.materialId)}</span>
            <span className="font-mono font-semibold text-ink">{flowLabel(port.materialId, port.rate)}</span>
          </div>
        ))}
        {ports.outputs.filter((port) => port.portKey !== 'rocket/output/travel').map((port) => (
          <div key={port.portKey} className="flex items-center gap-2 text-[11px]">
            <img src={iconUrl(port.materialId)} alt="" className="h-6 w-6 object-contain" onError={hideOnErr} />
            <span className="min-w-0 flex-1 text-ink-soft">{nameOf(port.materialId)}{port.temperatureC != null ? ` · ${temperatureLabel(port.temperatureC)}` : ''}</span>
            <span className="font-mono font-semibold text-success">{flowLabel(port.materialId, port.rate)}</span>
          </div>
        ))}
        <MetricRows rows={[
          { label: t('rates.distance'), value: t('units.speedValue', { value: number(stats.speedHexPerCycle, 3) }) },
          ...(cfg.missionControl ? [{ label: t('rates.baseSpeed'), value: t('units.speedValue', { value: number(stats.baselineSpeedHexPerCycle, 3) }) }] : []),
        ]} />
      </section>

      <CalculationDisclosure summary={t('notes.title')}>
        <MetricRows rows={[
          { label: t('notes.burden'), value: number(stats.burden) },
          { label: t('notes.power'), value: number(stats.power) },
          { label: t('notes.engineGeneration'), value: `${number(stats.engineGenerationW)} W` },
          { label: t('notes.solarGeneration'), value: `${number(stats.solarGenerationW)} W` },
          { label: t('notes.totalFlightGeneration'), value: `${number(stats.inFlightGenerationW)} W` },
        ]} />
        <p className="mt-2">{t('notes.rateFormula')}</p>
        <p className="mt-2">{t('notes.enduranceFormula')}</p>
        <p className="mt-2">{t('notes.inventory')}</p>
        <p className="mt-2">{t('notes.flightGeneration')}</p>
        <p className="mt-2">{t('notes.launch')}</p>
        <p className="mt-2">{t('notes.taskScope')}</p>
        {stats.diagnostics.filter((diagnostic) => diagnostic.severity === 'info').map((diagnostic, index) => (
          <p className="mt-2" key={`${diagnostic.code}:${index}`}>{t(`diagnostics.${rocketDiagnosticTranslationKey(diagnostic.code)}`, diagnostic.params ?? {})}</p>
        ))}
        <p className="mt-2">{t('notes.version')}</p>
      </CalculationDisclosure>
    </div>
  );
}
