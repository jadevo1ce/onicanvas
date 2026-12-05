import { foods } from '../data/database';
import { isPaletteItem, isPaletteSolid } from '../data/itemCatalog';
import { library } from '../data/library';
import { groupByEntity, processes, type Process } from '../data/processes';
import { SYSTEM_TEMPLATES } from '../data/systemTemplates';
import type { GameCatalogDomain } from './game';

/** Static, game-backed palette categories. User-authored systems are intentionally excluded. */
export const PALETTE_COVERAGE_CATEGORIES = [
  'building',
  'solid',
  'liquid',
  'gas',
  'critter',
  'plant',
  'food',
  'item',
  'duplicant',
  'geyser',
  'rocket',
  'system',
] as const;

export type PaletteCoverageCategory = (typeof PALETTE_COVERAGE_CATEGORIES)[number];
export type PaletteCoverageNodeKind = 'material' | 'process' | 'system';

export type PaletteCoverageCandidate = Readonly<{
  category: PaletteCoverageCategory;
  nodeKind: PaletteCoverageNodeKind;
  id: string;
  sourceName: string;
  sourceNameEn?: string;
  source: 'library.materials' | 'database.foods' | 'processes/groupByEntity' | 'SYSTEM_TEMPLATES';
  catalogDomain?: GameCatalogDomain;
  /** The exact process created when this grouped palette tile is placed. */
  placementProcess?: Process;
}>;

const PROCESS_CATEGORIES = new Set<PaletteCoverageCategory>([
  'building',
  'critter',
  'plant',
  'duplicant',
  'geyser',
  'rocket',
]);

const CATALOG_DOMAIN: Readonly<Partial<Record<PaletteCoverageCategory, GameCatalogDomain>>> = {
  building: 'recipes',
  solid: 'materials',
  liquid: 'materials',
  gas: 'materials',
  critter: 'critters',
  plant: 'plants',
  food: 'foods',
  item: 'items',
  duplicant: 'duplicants',
  geyser: 'geysers',
  rocket: 'recipes',
};

/**
 * Enumerate every built-in tile produced by Palette's category data sources.
 *
 * Keep this intentionally free of translation calls: a coverage test can pass each
 * candidate through the same public resolvers used by Palette and the placed node,
 * then report the original data source when either surface falls back to Chinese.
 */
export function builtInPaletteCoverageCandidates(): PaletteCoverageCandidate[] {
  const candidates: PaletteCoverageCandidate[] = [];

  for (const category of PALETTE_COVERAGE_CATEGORIES) {
    const catalogDomain = CATALOG_DOMAIN[category];
    if (category === 'food') {
      for (const food of foods as { id: string; name: string; nameEn?: string }[]) {
        candidates.push({
          category,
          nodeKind: 'material',
          id: food.id,
          sourceName: food.name,
          sourceNameEn: food.nameEn,
          source: 'database.foods',
          catalogDomain,
        });
      }
      continue;
    }

    if (category === 'system') {
      for (const template of SYSTEM_TEMPLATES) {
        candidates.push({
          category,
          nodeKind: 'system',
          id: template.id,
          sourceName: template.name,
          sourceNameEn: template.nameEn,
          source: 'SYSTEM_TEMPLATES',
        });
      }
      continue;
    }

    if (category === 'item') {
      for (const material of Object.values(library.materials).filter(isPaletteItem)) {
        candidates.push({
          category,
          nodeKind: 'material',
          id: material.id,
          sourceName: material.name,
          sourceNameEn: material.nameEn,
          source: 'library.materials',
          catalogDomain,
        });
      }
      continue;
    }

    if (PROCESS_CATEGORIES.has(category)) {
      const groups = groupByEntity(processes.filter((process) => (
        (process.paletteKind ?? process.kind) === category
      )));
      for (const group of groups) {
        candidates.push({
          category,
          nodeKind: 'process',
          id: group.entityId,
          sourceName: group.entityName,
          source: 'processes/groupByEntity',
          catalogDomain,
          placementProcess: group.recipes[0],
        });
      }
      continue;
    }

    const materials = Object.values(library.materials).filter((material) => (
      category === 'solid' ? isPaletteSolid(material) : material.category === category
    ));
    for (const material of materials) {
      candidates.push({
        category,
        nodeKind: 'material',
        id: material.id,
        sourceName: material.name,
        sourceNameEn: material.nameEn,
        source: 'library.materials',
        catalogDomain,
      });
    }
  }

  return candidates;
}

const HAN_SCRIPT = /[\u3400-\u9fff\uf900-\ufaff]/u;

export function containsHanScript(value: string): boolean {
  return HAN_SCRIPT.test(value);
}

/**
 * Detect a raw implementation identifier masquerading as English. Single-word
 * IDs such as Water and Oxygen are valid official names, so only identifier-like
 * separators/camel case are rejected here.
 */
export function looksLikeInternalIdentifier(value: string, id: string): boolean {
  return value === id && (/[\/_]/u.test(id) || /[a-z\d][A-Z]/u.test(id));
}

export type EnglishTitleCoverageProblem = 'empty' | 'han-script' | 'internal-id';

export function englishTitleCoverageProblem(
  title: string,
  id: string,
): EnglishTitleCoverageProblem | null {
  if (title.trim() === '') return 'empty';
  if (containsHanScript(title)) return 'han-script';
  if (looksLikeInternalIdentifier(title, id)) return 'internal-id';
  return null;
}
