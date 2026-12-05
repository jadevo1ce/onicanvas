import catalogRaw from '../data/oni/localization/catalog.json';
import u60CatalogRaw from '../data/oni/localization/u60-catalog.json';
import { activeLocale } from './index';
import type { SupportedLocale } from './locale';

export const GAME_CATALOG_DOMAINS = [
  'materials',
  'recipes',
  'critters',
  'plants',
  'foods',
  'items',
  'geysers',
  'equipment',
  'rooms',
  'diseases',
  'materialClasses',
  'duplicants',
] as const;

export type GameCatalogDomain = (typeof GAME_CATALOG_DOMAINS)[number];

export type OfficialGameNameEntry = Readonly<{
  key: string | null;
  en: string | null;
  'zh-CN': string | null;
}>;

type OfficialGameCatalog = Readonly<{
  domains: Record<GameCatalogDomain, Record<string, OfficialGameNameEntry>>;
}>;

const catalog = (catalogRaw as unknown as OfficialGameCatalog).domains;
// Selected names verified against the installed U60 PO, until the full catalog is regenerated.
const u60Catalog = u60CatalogRaw as Partial<OfficialGameCatalog['domains']>;
const catalogEntry = (domain: GameCatalogDomain, id: string) => (
  catalog[domain][id] ?? u60Catalog[domain]?.[id]
);

const GAME_CATALOG_ID_ALIASES: Readonly<Partial<Record<GameCatalogDomain, Readonly<Record<string, string>>>>> = {
  // Canvas models the standard and bionic Duplicants separately. Klei exposes
  // the standard palette noun through the canonical MinionConfig/RACE entry.
  duplicants: { MinionStandard: 'MinionConfig' },
};

const GAME_CATALOG_DOMAIN_FALLBACKS: Readonly<Partial<Record<GameCatalogDomain, readonly GameCatalogDomain[]>>> = {
  // Item tiles can originate from element, food, equipment, seed, or critter
  // datasets while retaining one stable material ID on the canvas.
  items: ['items', 'materials', 'foods', 'equipment', 'critters', 'plants'],
};

function catalogId(id: string, domain: GameCatalogDomain): string {
  return GAME_CATALOG_ID_ALIASES[domain]?.[id] ?? id;
}

export function officialGameNameEntry(
  id: string,
  domain?: GameCatalogDomain,
): OfficialGameNameEntry | null {
  if (!id) return null;
  if (domain) {
    const candidates = GAME_CATALOG_DOMAIN_FALLBACKS[domain] ?? [domain];
    for (const candidate of candidates) {
      const entry = catalogEntry(candidate, catalogId(id, candidate));
      if (entry) return entry;
    }
    return null;
  }
  for (const candidate of GAME_CATALOG_DOMAINS) {
    const entry = catalogEntry(candidate, catalogId(id, candidate));
    if (entry) return entry;
  }
  return null;
}

export function officialGameName(
  id: string,
  options: Readonly<{
    domain?: GameCatalogDomain;
    locale?: SupportedLocale;
  }> = {},
): string | null {
  const entry = officialGameNameEntry(id, options.domain);
  if (!entry) return null;
  return entry[options.locale ?? activeLocale()] ?? null;
}

/**
 * Resolve a trusted game-backed entity name without ever treating an internal
 * stable ID as a translation. Official catalog text wins; an explicit English
 * dataset name is only used when it is human-readable and differs from the ID.
 */
export function localizedGameName(
  id: string,
  currentName: string,
  options: Readonly<{
    domain?: GameCatalogDomain;
    locale?: SupportedLocale;
    existingEnglish?: string | null;
    userAuthored?: boolean;
  }> = {},
): string {
  if (options.userAuthored) return currentName;
  const locale = options.locale ?? activeLocale();
  const official = officialGameName(id, { domain: options.domain, locale });
  if (official) return official;
  if (locale === 'en') {
    const existingEnglish = options.existingEnglish?.trim();
    if (existingEnglish && existingEnglish !== id) return existingEnglish;
  }
  return currentName;
}

export type ProcessTitleSource = Readonly<{
  kind: string;
  entityId: string;
  entityName: string;
}>;

const PROCESS_GAME_DOMAIN: Readonly<Partial<Record<string, GameCatalogDomain>>> = {
  building: 'recipes',
  critter: 'critters',
  plant: 'plants',
  geyser: 'geysers',
  rocket: 'recipes',
  duplicant: 'duplicants',
};

const CUSTOM_PROCESS_ENGLISH_NAMES: Readonly<Record<string, string>> = Object.freeze({
  TemperatureChange: 'Temperature Change',
  TemperatureHeating: 'Heating',
  TemperatureCooling: 'Cooling',
});

function processCatalogId(process: ProcessTitleSource): string {
  if (process.kind === 'geyser') return process.entityId.replace(/^geyser\//, '');
  return process.entityId;
}

/**
 * Localize a persisted process title only when the catalog can prove its origin.
 * User-authored titles and all unrecognized composites remain byte-for-byte intact.
 */
export function localizedProcessTitle(
  process: ProcessTitleSource,
  currentTitle = process.entityName,
  options: Readonly<{
    locale?: SupportedLocale;
    userAuthored?: boolean;
  }> = {},
): string {
  const locale = options.locale ?? activeLocale();
  if (locale !== 'en' || options.userAuthored) return currentTitle;
  const customName = CUSTOM_PROCESS_ENGLISH_NAMES[process.entityId];
  if (customName && currentTitle === process.entityName) return customName;
  if (process.entityId === 'OilWellCap' && currentTitle === process.entityName) {
    const well = officialGameName('OilWellCap', { domain: 'recipes', locale });
    const reservoir = officialGameName('OilWell', { domain: 'geysers', locale });
    if (well && reservoir) return `${well} (${reservoir})`;
  }
  // Flydo's energy process lives in the building palette, but its official
  // entity name belongs to the item catalog rather than building recipes.
  const domain = process.entityId === 'FetchDrone' ? 'items' : PROCESS_GAME_DOMAIN[process.kind];
  if (!domain) return currentTitle;
  const entry = officialGameNameEntry(processCatalogId(process), domain);
  const officialZh = entry?.['zh-CN'];
  const officialEn = entry?.en;
  if (!officialZh || !officialEn) return currentTitle;
  if (process.kind === 'critter' && currentTitle === `${officialZh}养殖`) {
    return `${officialEn} Ranching`;
  }
  if (currentTitle === process.entityName || currentTitle === officialZh) return officialEn;
  return currentTitle;
}
