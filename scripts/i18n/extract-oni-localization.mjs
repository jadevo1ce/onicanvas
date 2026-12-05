#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '../..');
const OUTPUT_DIR = path.join(REPO_ROOT, 'src/data/oni/localization');
const DEFAULT_SOURCE = path.join(
  process.env.HOME ?? '',
  'Library/Application Support/Steam/steamapps/common/OxygenNotIncluded',
  'OxygenNotIncluded.app/Contents/Resources/Data/StreamingAssets/strings',
  'strings_preinstalled_zh_klei.po',
);

function usage() {
  return [
    'Usage: node scripts/i18n/extract-oni-localization.mjs [--source <path>]',
    '',
    'Extracts official Oxygen Not Included English and Simplified Chinese strings',
    'from Klei\'s preinstalled PO file into src/data/oni/localization/.',
  ].join('\n');
}

function parseArgs(argv) {
  let source = DEFAULT_SOURCE;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      process.stdout.write(`${usage()}\n`);
      process.exit(0);
    }
    if (arg === '--source') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--source requires a PO file path.');
      source = value;
      index += 1;
      continue;
    }
    if (arg.startsWith('--source=')) {
      source = arg.slice('--source='.length);
      if (!source) throw new Error('--source requires a PO file path.');
      continue;
    }
    throw new Error(`Unknown argument: ${arg}\n\n${usage()}`);
  }
  return { source: path.resolve(source) };
}

function decodePoString(token, lineNumber) {
  try {
    return JSON.parse(token);
  } catch (error) {
    throw new Error(`Invalid PO string at line ${lineNumber}: ${error.message}`);
  }
}

function parsePo(sourceText) {
  const entries = [];
  const diagnostics = {
    headerEntries: 0,
    entriesWithoutContext: 0,
    fuzzyEntries: 0,
    obsoleteEntries: 0,
  };
  let current = null;
  let activeField = null;

  const reset = () => {
    current = {
      msgctxt: undefined,
      msgid: undefined,
      msgstr: undefined,
      fuzzy: false,
    };
    activeField = null;
  };

  const finish = () => {
    if (!current || (current.msgctxt == null && current.msgid == null && current.msgstr == null)) {
      reset();
      return;
    }
    if (current.fuzzy) {
      diagnostics.fuzzyEntries += 1;
    } else if (current.msgctxt == null) {
      if (current.msgid === '') diagnostics.headerEntries += 1;
      else diagnostics.entriesWithoutContext += 1;
    } else {
      if (current.msgid == null || current.msgstr == null) {
        throw new Error(`Incomplete PO entry for context ${JSON.stringify(current.msgctxt)}.`);
      }
      entries.push({
        key: current.msgctxt,
        msgctxt: current.msgctxt,
        msgid: current.msgid,
        msgstr: current.msgstr,
      });
    }
    reset();
  };

  reset();
  const lines = sourceText.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const lineNumber = index + 1;

    if (line.startsWith('#~')) {
      if (/^#~\s+msgctxt(?:\s|$)/.test(line)) diagnostics.obsoleteEntries += 1;
      continue;
    }
    if (line.trim() === '') {
      finish();
      continue;
    }
    if (line.startsWith('#,')) {
      if (line.slice(2).split(',').some((flag) => flag.trim() === 'fuzzy')) current.fuzzy = true;
      continue;
    }
    if (line.startsWith('#')) continue;

    const fieldMatch = line.match(/^(msgctxt|msgid|msgstr)\s+(".*")\s*$/);
    if (fieldMatch) {
      activeField = fieldMatch[1];
      current[activeField] = decodePoString(fieldMatch[2], lineNumber);
      continue;
    }
    const continuationMatch = line.match(/^(".*")\s*$/);
    if (continuationMatch && activeField) {
      current[activeField] += decodePoString(continuationMatch[1], lineNumber);
      continue;
    }
    if (/^(msgid_plural|msgstr\[\d+\])(?:\s|$)/.test(line)) {
      throw new Error(`Plural PO entries are not supported (line ${lineNumber}).`);
    }
    throw new Error(`Unsupported PO syntax at line ${lineNumber}: ${line}`);
  }
  finish();

  entries.sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0));
  for (let index = 1; index < entries.length; index += 1) {
    if (entries[index - 1].key === entries[index].key) {
      throw new Error(`Duplicate official localization key: ${entries[index].key}`);
    }
  }
  if (entries.length === 0) throw new Error('No active PO entries with msgctxt keys were found.');

  return { entries, diagnostics };
}

function stableJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

const DATASET_SPECS = [
  {
    domain: 'materials',
    file: 'materials.json',
    select: (data) => data,
    allowedKey: (key) => /^STRINGS\.ELEMENTS\.[^.]+\.NAME$/.test(key),
    templates: (form) => [`STRINGS.ELEMENTS.${form}.NAME`],
  },
  {
    domain: 'recipes',
    file: 'recipes.json',
    select: (data) => data.recipes,
    extraEntries: [
      ['FossilDig', 'STRINGS.BUILDINGS.PREFABS.FOSSILDIG.NAME'],
      ['GeothermalControllerEntity', 'STRINGS.BUILDINGS.PREFABS.GEOTHERMALCONTROLLER.NAME'],
    ],
    allowedKey: (key) => /^STRINGS\.BUILDINGS\.PREFABS\.[^.]+\.NAME$/.test(key),
    templates: (form) => [`STRINGS.BUILDINGS.PREFABS.${form}.NAME`],
  },
  {
    domain: 'critters',
    file: 'critters.json',
    select: (data) => data,
    extraEntries: [
      ['Mosquito', 'STRINGS.CREATURES.SPECIES.MOSQUITO.NAME'],
      ['Bee', 'STRINGS.CREATURES.SPECIES.BEE.NAME'],
      ['BeeBaby', 'STRINGS.CREATURES.SPECIES.BEE.BABY.NAME'],
      ['BeeHive', 'STRINGS.BUILDINGS.PREFABS.BEEHIVE.NAME'],
      ['Glom', 'STRINGS.CREATURES.SPECIES.GLOM.NAME'],
    ],
    allowedKey: (key) => /^STRINGS\.CREATURES\.SPECIES\..+\.NAME$/.test(key),
    templates: (form) => [`STRINGS.CREATURES.SPECIES.${form}.NAME`],
  },
  {
    domain: 'plants',
    file: 'plants.json',
    select: (data) => data,
    extraEntries: [
      ['OxyCoral', 'STRINGS.CREATURES.SPECIES.OXYCORAL.NAME'],
      ['Oxyfern', 'STRINGS.CREATURES.SPECIES.OXYFERN.NAME'],
      ['ColdBreather', 'STRINGS.CREATURES.SPECIES.COLDBREATHER.NAME'],
      ['VineMother', 'STRINGS.CREATURES.SPECIES.VINEMOTHER.NAME'],
      ['SapTree', 'STRINGS.CREATURES.SPECIES.SAPTREE.NAME'],
      // The runtime material uses the branch prefab ID while Klei stores its
      // official noun under the Arbor Tree species branch key.
      ['ForestTreeBranch', 'STRINGS.CREATURES.SPECIES.WOOD_TREE_BRANCH.NAME'],
    ],
    allowedKey: (key) => /^STRINGS\.CREATURES\.SPECIES\..+\.NAME$/.test(key),
    templates: (form) => [`STRINGS.CREATURES.SPECIES.${form}.NAME`],
  },
  {
    domain: 'foods',
    file: 'foods.json',
    select: (data) => data,
    allowedKey: (key) => /^STRINGS\.ITEMS\.FOOD\.[^.]+\.NAME$/.test(key),
    templates: (form) => [`STRINGS.ITEMS.FOOD.${form}.NAME`],
  },
  {
    // Recipe ports also contain stable item/tag IDs that are neither elements nor
    // finished foods (eggs, fibers, seeds and industrial products). Keep these in
    // a separate display-only domain so persisted material IDs remain unchanged.
    domain: 'items',
    file: 'recipes.json',
    select: (data) => data.extraMaterials,
    includePlantSeeds: true,
    includePrefabSeeds: true,
    extraEntries: [
      ['Electrobank', 'STRINGS.ITEMS.INDUSTRIAL_PRODUCTS.ELECTROBANK.NAME'],
      ['EmptyElectrobank', 'STRINGS.ITEMS.INDUSTRIAL_PRODUCTS.ELECTROBANK_EMPTY.NAME'],
      ['OrbitalResearchDatabank', 'STRINGS.ITEMS.INDUSTRIAL_PRODUCTS.ORBITAL_RESEARCH_DATABANK.NAME'],
      ['FetchDrone', 'STRINGS.CODEX.FETCHDRONE.TITLE'],
      ['Electrum', 'STRINGS.ELEMENTS.ELECTRUM.NAME'],
      ['Worn_Lead_Suit', 'STRINGS.EQUIPMENT.PREFABS.LEAD_SUIT.WORN_NAME'],
      ['MosquitoEgg', 'STRINGS.CREATURES.SPECIES.MOSQUITO.EGG_NAME'],
      ['OxyCoralSeed', 'STRINGS.CREATURES.SPECIES.SEEDS.OXYCORAL.NAME'],
      ['OxyfernSeed', 'STRINGS.CREATURES.SPECIES.SEEDS.OXYFERN.NAME'],
      ['ColdBreatherSeed', 'STRINGS.CREATURES.SPECIES.SEEDS.COLDBREATHER.NAME'],
      ['VineMotherSeed', 'STRINGS.CREATURES.SPECIES.SEEDS.VINEMOTHER.NAME'],
      // These stable planner IDs map to a prefab alias and a tag key rather
      // than the usual item-name templates.
      ['GravitasPosterSeed', 'STRINGS.BUILDINGS.PREFABS.PROPGRAVITASPOSTERSEED.NAME'],
      ['PlastifiableLiquid', 'STRINGS.MISC.TAGS.PLASTIFIABLELIQUID'],
    ],
    allowedKey: (key) => (
      /^STRINGS\.ITEMS\..+\.NAME$/.test(key)
      || /^STRINGS\.CREATURES\.SPECIES\..+\.(?:EGG_NAME|NAME)$/.test(key)
      || /^STRINGS\.CREATURES\.SPECIES\.SEEDS\..+\.NAME$/.test(key)
      || /^STRINGS\.EQUIPMENT\.PREFABS\..+\.(?:NAME|WORN_NAME)$/.test(key)
      || /^STRINGS\.MISC\.TAGS\.[^.]+$/.test(key)
    ),
    templates: (form) => [
      `STRINGS.ITEMS.FOOD.${form}.NAME`,
      `STRINGS.ITEMS.INDUSTRIAL_PRODUCTS.${form}.NAME`,
      `STRINGS.EQUIPMENT.PREFABS.${form}.NAME`,
      `STRINGS.CREATURES.SPECIES.${form}.EGG_NAME`,
      `STRINGS.CREATURES.SPECIES.SEEDS.${form}.NAME`,
    ],
  },
  {
    domain: 'geysers',
    file: 'geysers.json',
    select: (data) => data,
    allowedKey: (key) => /^STRINGS\.CREATURES\.SPECIES\..+\.NAME$/.test(key),
    templates: (form) => [
      `STRINGS.CREATURES.SPECIES.GEYSER.${form}.NAME`,
      `STRINGS.CREATURES.SPECIES.${form}.NAME`,
    ],
  },
  {
    domain: 'equipment',
    file: 'equipment.json',
    select: (data) => data,
    allowedKey: (key) => /^STRINGS\.EQUIPMENT\.PREFABS\.[^.]+\.NAME$/.test(key),
    templates: (form) => [`STRINGS.EQUIPMENT.PREFABS.${form}.NAME`],
  },
  {
    domain: 'rooms',
    file: 'rooms.json',
    select: (data) => data,
    allowedKey: (key) => /^STRINGS\.ROOMS\.TYPES\.[^.]+\.NAME$/.test(key),
    templates: (form) => [`STRINGS.ROOMS.TYPES.${form}.NAME`],
  },
  {
    domain: 'diseases',
    file: 'diseases.json',
    select: (data) => data,
    allowedKey: (key) => /^STRINGS\.DUPLICANTS\.DISEASES\.[^.]+\.NAME$/.test(key),
    templates: (form) => [`STRINGS.DUPLICANTS.DISEASES.${form}.NAME`],
  },
  {
    domain: 'materialClasses',
    file: 'material-classes.json',
    select: (data) => data,
    allowedKey: (key) => /^STRINGS\.MISC\.TAGS\.[^.]+$/.test(key),
    templates: (form) => [`STRINGS.MISC.TAGS.${form}`],
  },
  {
    domain: 'duplicants',
    file: 'duplicants.json',
    select: (data) => data,
    extraEntries: [
      ['MinionBionic', 'STRINGS.DUPLICANTS.MODEL.BIONIC.NAME'],
    ],
    allowedKey: (key) => key === 'STRINGS.DUPLICANTS.RACE',
    // MinionConfig is the Prefab ID; Klei exposes its player-facing species name
    // through this canonical singular key rather than a Prefab NAME key.
    templates: () => ['STRINGS.DUPLICANTS.RACE'],
  },
];

function stripOniMarkup(value) {
  return value.replace(/<[^>]*>/g, '').trim();
}

function normalizedId(value) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function idForms(value) {
  const upper = value.toUpperCase();
  const snake = value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
  return [...new Set([upper, normalizedId(value), snake])];
}

function linkTargets(value) {
  return [...value.matchAll(/<link\s*=\s*["']([^"']+)["'][^>]*>/gi)]
    .map((match) => normalizedId(match[1]));
}

function plantSeedCatalogItems(plants, names) {
  const bySeedId = new Map();
  for (const plant of plants) {
    if (!plant?.seedId) continue;
    const seedId = String(plant.seedId);
    const lookupIds = [
      seedId,
      seedId.replace(/Seed$/, ''),
      plant.id,
      plant.species,
      plant.codexId,
      ...(Array.isArray(plant.aliases) ? plant.aliases : []),
    ].filter((value) => typeof value === 'string' && value !== '');
    const existing = bySeedId.get(seedId);
    if (existing) {
      existing.lookupIds = [...new Set([...existing.lookupIds, ...lookupIds])];
      continue;
    }
    bySeedId.set(seedId, {
      id: seedId,
      name: names[normalizedId(seedId)] ?? seedId,
      lookupIds,
    });
  }
  return [...bySeedId.values()];
}

function prefabSeedCatalogItems(prefabNames) {
  return Object.entries(prefabNames)
    .filter(([id]) => !id.startsWith('Compost') && id.endsWith('Seed'))
    .map(([id, rawName]) => ({
      id,
      name: stripOniMarkup(rawName),
      lookupIds: [id, id.replace(/Seed$/, ''), ...linkTargets(rawName)],
    }));
}

function candidateSummary(key, english, simplifiedChinese) {
  return {
    key,
    en: stripOniMarkup(english[key]),
    'zh-CN': stripOniMarkup(simplifiedChinese[key]),
  };
}

function resolveCatalogEntry(item, spec, english, simplifiedChinese, domainKeys) {
  if (item.key) {
    if (!(item.key in english) || !(item.key in simplifiedChinese) || stripOniMarkup(english[item.key]) === '') {
      return { status: 'missing', triedKeys: [item.key] };
    }
    return { status: 'matched', method: 'official-key', key: item.key };
  }
  const expectedZh = item.name;
  const hasExactOfficialName = (key) => (
    key in english
    && key in simplifiedChinese
    && stripOniMarkup(simplifiedChinese[key]) === expectedZh
    && stripOniMarkup(english[key]) !== ''
  );
  const lookupIds = [...new Set([
    item.id,
    item.id.replace(/Seed$/, ''),
    ...(item.lookupIds ?? []),
  ])];
  const directKeys = [...new Set(lookupIds.flatMap((id) => idForms(id).flatMap((form) => spec.templates(form))))]
    .filter(hasExactOfficialName);
  if (directKeys.length === 1) return { status: 'matched', method: 'official-key', key: directKeys[0] };
  if (directKeys.length > 1) {
    const localizedPairs = new Set(directKeys.map((key) => (
      `${stripOniMarkup(english[key])}\u0000${stripOniMarkup(simplifiedChinese[key])}`
    )));
    if (localizedPairs.size === 1) return { status: 'matched', method: 'official-key', key: directKeys[0] };
    return { status: 'ambiguous', candidates: directKeys };
  }

  const normalizedItemIds = new Set(lookupIds.map(normalizedId));
  const linkedKeys = domainKeys.filter((key) => (
    hasExactOfficialName(key)
    && [...linkTargets(english[key]), ...linkTargets(simplifiedChinese[key])]
      .some((target) => normalizedItemIds.has(target))
  ));
  if (linkedKeys.length === 1) return { status: 'matched', method: 'official-link-target', key: linkedKeys[0] };
  if (linkedKeys.length > 1) return { status: 'ambiguous', candidates: linkedKeys };

  const exactChineseKeys = domainKeys.filter(hasExactOfficialName);
  if (exactChineseKeys.length === 1) {
    return { status: 'matched', method: 'exact-official-chinese', key: exactChineseKeys[0] };
  }
  if (exactChineseKeys.length > 1) return { status: 'ambiguous', candidates: exactChineseKeys };

  return {
    status: 'missing',
    triedKeys: [...new Set(lookupIds.flatMap((id) => idForms(id).flatMap((form) => spec.templates(form))))],
  };
}

async function buildRuntimeCatalog(english, simplifiedChinese) {
  const catalogDomains = {};
  const coverageDomains = {};
  let total = 0;
  let matched = 0;
  let ambiguous = 0;
  let missing = 0;

  for (const spec of DATASET_SPECS) {
    const datasetPath = path.join(REPO_ROOT, 'src/data/oni', spec.file);
    let data;
    try {
      data = JSON.parse(await readFile(datasetPath, 'utf8'));
    } catch (error) {
      throw new Error(`Unable to read catalog dataset ${datasetPath}: ${error.message}`);
    }
    const selectedById = new Map(spec.select(data).map((item) => [item.id, { ...item }]));
    if (spec.includePlantSeeds) {
      const [plants, names] = await Promise.all([
        readFile(path.join(REPO_ROOT, 'src/data/oni/plants.json'), 'utf8').then(JSON.parse),
        readFile(path.join(REPO_ROOT, 'src/data/oni/names.json'), 'utf8').then(JSON.parse),
      ]);
      for (const item of plantSeedCatalogItems(plants, names)) {
        const existing = selectedById.get(item.id);
        selectedById.set(item.id, existing ? {
          ...existing,
          lookupIds: [...new Set([...(existing.lookupIds ?? []), ...item.lookupIds])],
        } : item);
      }
    }
    if (spec.includePrefabSeeds) {
      const prefabNames = JSON.parse(await readFile(
        path.join(REPO_ROOT, 'src/data/oni/dump/prefab-names.json'),
        'utf8',
      ));
      for (const item of prefabSeedCatalogItems(prefabNames)) {
        const existing = selectedById.get(item.id);
        selectedById.set(item.id, existing ? {
          ...existing,
          lookupIds: [...new Set([...(existing.lookupIds ?? []), ...item.lookupIds])],
        } : item);
      }
    }
    for (const [id, key] of spec.extraEntries ?? []) {
      selectedById.set(id, {
        ...(selectedById.get(id) ?? {}),
        id,
        name: selectedById.get(id)?.name ?? stripOniMarkup(simplifiedChinese[key] ?? id),
        key,
      });
    }
    const selected = [...selectedById.values()];
    if (!Array.isArray(selected)) throw new Error(`Catalog dataset ${spec.file} did not contain the expected array.`);
    const items = [...selected].sort((left, right) => (
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0
    ));
    const ids = new Set();
    for (const item of items) {
      if (!item || typeof item.id !== 'string' || typeof item.name !== 'string') {
        throw new Error(`Catalog dataset ${spec.file} contains an entry without a string id and name.`);
      }
      if (ids.has(item.id)) throw new Error(`Duplicate stable ID ${item.id} in ${spec.file}.`);
      ids.add(item.id);
    }

    const domainKeys = Object.keys(simplifiedChinese).filter(spec.allowedKey);
    const entries = {};
    const missingEntries = [];
    const ambiguousEntries = [];
    const matchedBy = {
      'official-key': 0,
      'official-link-target': 0,
      'exact-official-chinese': 0,
    };

    for (const item of items) {
      const result = resolveCatalogEntry(item, spec, english, simplifiedChinese, domainKeys);
      if (result.status === 'matched') {
        entries[item.id] = candidateSummary(result.key, english, simplifiedChinese);
        matchedBy[result.method] += 1;
      } else {
        entries[item.id] = { key: null, en: null, 'zh-CN': null };
        if (result.status === 'ambiguous') {
          ambiguousEntries.push({
            id: item.id,
            sourceZh: item.name,
            candidates: result.candidates.map((key) => candidateSummary(key, english, simplifiedChinese)),
          });
        } else {
          missingEntries.push({ id: item.id, sourceZh: item.name, triedKeys: result.triedKeys });
        }
      }
    }

    const domainMatched = Object.values(matchedBy).reduce((sum, count) => sum + count, 0);
    const domainAmbiguous = ambiguousEntries.length;
    const domainMissing = missingEntries.length;
    catalogDomains[spec.domain] = entries;
    coverageDomains[spec.domain] = {
      total: items.length,
      matched: domainMatched,
      ambiguous: domainAmbiguous,
      missing: domainMissing,
      coverage: items.length > 0 ? Number((domainMatched / items.length).toFixed(6)) : 1,
      matchedBy,
      ambiguousEntries,
      missingEntries,
    };
    total += items.length;
    matched += domainMatched;
    ambiguous += domainAmbiguous;
    missing += domainMissing;
  }

  return {
    catalog: {
      schemaVersion: 1,
      domains: catalogDomains,
    },
    coverage: {
      schemaVersion: 1,
      total,
      matched,
      ambiguous,
      missing,
      coverage: total > 0 ? Number((matched / total).toFixed(6)) : 1,
      domains: coverageDomains,
    },
  };
}

async function main() {
  const { source } = parseArgs(process.argv.slice(2));
  try {
    await access(source, fsConstants.R_OK);
  } catch {
    throw new Error([
      `Official Klei localization source not found or unreadable: ${source}`,
      'Install Oxygen Not Included through Steam or provide the file explicitly:',
      '  node scripts/i18n/extract-oni-localization.mjs --source /path/to/strings_preinstalled_zh_klei.po',
    ].join('\n'));
  }

  const sourceBuffer = await readFile(source);
  const sourceSha256 = createHash('sha256').update(sourceBuffer).digest('hex');
  const { entries, diagnostics } = parsePo(sourceBuffer.toString('utf8'));
  const english = Object.fromEntries(entries.map(({ key, msgid }) => [key, msgid]));
  const simplifiedChinese = Object.fromEntries(entries.map(({ key, msgstr }) => [key, msgstr]));
  const { catalog, coverage } = await buildRuntimeCatalog(english, simplifiedChinese);
  const manifest = {
    schemaVersion: 1,
    source: {
      file: path.basename(source),
      sha256: sourceSha256,
    },
    keyField: 'msgctxt',
    locales: {
      en: { file: 'en.json', valueField: 'msgid' },
      'zh-CN': { file: 'zh-CN.json', valueField: 'msgstr' },
    },
    catalog: {
      file: 'catalog.json',
      coverageFile: 'catalog-coverage.json',
      entryCount: coverage.total,
      matchedCount: coverage.matched,
    },
    entryCount: entries.length,
    skipped: diagnostics,
  };

  await mkdir(OUTPUT_DIR, { recursive: true });
  await Promise.all([
    writeFile(path.join(OUTPUT_DIR, 'en.json'), stableJson(english)),
    writeFile(path.join(OUTPUT_DIR, 'zh-CN.json'), stableJson(simplifiedChinese)),
    writeFile(path.join(OUTPUT_DIR, 'catalog.json'), stableJson(catalog)),
    writeFile(path.join(OUTPUT_DIR, 'catalog-coverage.json'), stableJson(coverage)),
    writeFile(path.join(OUTPUT_DIR, 'manifest.json'), stableJson(manifest)),
  ]);

  process.stdout.write(
    `Extracted ${entries.length} official localization entries and matched ${coverage.matched}/${coverage.total} catalog IDs to ${path.relative(REPO_ROOT, OUTPUT_DIR)}.\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`ONI localization extraction failed:\n${error.message}\n`);
  process.exitCode = 1;
});
