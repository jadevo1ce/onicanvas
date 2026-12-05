import { materialNodeDisplayName } from '../data/itemMaterialDisplay';
import { localizedBuiltinSystemName } from '../data/systemTemplates';
import type { MaterialNodeData } from '../types';
import { i18n, initializeI18n } from './index';
import { localizedGameName, localizedProcessTitle } from './game';
import {
  PALETTE_COVERAGE_CATEGORIES,
  builtInPaletteCoverageCandidates,
  englishTitleCoverageProblem,
  type EnglishTitleCoverageProblem,
  type PaletteCoverageCandidate,
} from './paletteCoverage';

type Surface = 'palette' | 'placed-node';
type Failure = Readonly<{
  surface: Surface;
  candidate: PaletteCoverageCandidate;
  title: string;
  problem: EnglishTitleCoverageProblem;
}>;

let failures = 0;

function check(label: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(`✅ ${label}`);
    return;
  }
  failures += 1;
  console.error(`❌ ${label}${detail ? `：${detail}` : ''}`);
}

function paletteEnglishTitle(candidate: PaletteCoverageCandidate): string {
  if (candidate.nodeKind === 'system') {
    return localizedBuiltinSystemName(candidate.sourceName, candidate.id, 'en');
  }
  if (candidate.nodeKind === 'process') {
    const process = candidate.placementProcess;
    if (!process) return '';
    return localizedProcessTitle(process, candidate.sourceName, { locale: 'en' });
  }
  return localizedGameName(candidate.id, candidate.sourceName, {
    domain: candidate.catalogDomain,
    locale: 'en',
    existingEnglish: candidate.sourceNameEn,
  });
}

function placedNodeEnglishTitle(candidate: PaletteCoverageCandidate): string {
  if (candidate.nodeKind === 'system') {
    return localizedBuiltinSystemName(candidate.sourceName, candidate.id, 'en');
  }
  if (candidate.nodeKind === 'process') {
    const process = candidate.placementProcess;
    if (!process) return '';
    return localizedProcessTitle(process, process.entityName, { locale: 'en' });
  }
  return materialNodeDisplayName({
    kind: 'material',
    materialId: candidate.id,
  } as MaterialNodeData);
}

function describeFailure(failure: Failure): string {
  const { candidate } = failure;
  return [
    `${failure.surface}/${candidate.category}/${candidate.id}`,
    JSON.stringify(failure.title),
    `problem=${failure.problem}`,
    `source=${candidate.source}`,
    `sourceName=${JSON.stringify(candidate.sourceName)}`,
  ].join(' ');
}

// Importing the data-driven candidate collector above intentionally mirrors the
// app's module order: process source names are constructed before i18n initializes,
// then the public display resolvers must translate those persisted Chinese names.
await initializeI18n();
await i18n.changeLanguage('en');

const candidates = builtInPaletteCoverageCandidates();
const uniqueKeys = new Set(candidates.map((candidate) => `${candidate.category}:${candidate.id}`));
check('覆盖清单中的内置 Palette 瓦片没有重复', uniqueKeys.size === candidates.length);

const missingCategories = PALETTE_COVERAGE_CATEGORIES.filter((category) => (
  !candidates.some((candidate) => candidate.category === category)
));
check('覆盖清单包含每个 Palette 分类', missingCategories.length === 0, missingCategories.join(', '));

const titleFailures: Failure[] = [];
for (const candidate of candidates) {
  const paletteTitle = paletteEnglishTitle(candidate);
  const paletteProblem = englishTitleCoverageProblem(paletteTitle, candidate.id);
  if (paletteProblem) {
    titleFailures.push({
      surface: 'palette',
      candidate,
      title: paletteTitle,
      problem: paletteProblem,
    });
  }

  const placedNodeTitle = placedNodeEnglishTitle(candidate);
  const placedNodeProblem = englishTitleCoverageProblem(placedNodeTitle, candidate.id);
  if (placedNodeProblem) {
    titleFailures.push({
      surface: 'placed-node',
      candidate,
      title: placedNodeTitle,
      problem: placedNodeProblem,
    });
  }
}

const paletteFailures = titleFailures.filter((failure) => failure.surface === 'palette');
const placedNodeFailures = titleFailures.filter((failure) => failure.surface === 'placed-node');
check(
  `英文模式下 ${candidates.length} 个内置 Palette 瓦片均无中文或内部 ID 回退`,
  paletteFailures.length === 0,
  paletteFailures.map(describeFailure).join('\n'),
);
check(
  `英文模式下 ${candidates.length} 个瓦片落图后的主标题均无中文或内部 ID 回退`,
  placedNodeFailures.length === 0,
  placedNodeFailures.map(describeFailure).join('\n'),
);

const titleFor = (category: PaletteCoverageCandidate['category'], id: string, surface: Surface) => {
  const candidate = candidates.find((item) => item.category === category && item.id === id);
  if (!candidate) return null;
  return surface === 'palette'
    ? paletteEnglishTitle(candidate)
    : placedNodeEnglishTitle(candidate);
};

// Screenshot regression plus representative official game terminology from each
// previously uncovered source shape (alias, prefixed ID, seed, DLC supplement).
check('复制人瓦片与节点使用官方 Duplicant 名称',
  titleFor('duplicant', 'MinionStandard', 'palette') === 'Duplicant'
  && titleFor('duplicant', 'MinionStandard', 'placed-node') === 'Duplicant');
check('仿生复制人瓦片与节点使用官方 Bionic Duplicant 名称',
  titleFor('duplicant', 'MinionBionic', 'palette') === 'Bionic Duplicant'
  && titleFor('duplicant', 'MinionBionic', 'placed-node') === 'Bionic Duplicant');
check('间歇泉前缀 ID 使用官方 Cool Steam Vent 名称',
  titleFor('geyser', 'geyser/steam', 'palette') === 'Cool Steam Vent'
  && titleFor('geyser', 'geyser/steam', 'placed-node') === 'Cool Steam Vent');
check('植物种子瓦片与物质节点使用官方 Tranquil Toe Seed 名称',
  titleFor('item', 'ToePlantSeed', 'palette') === 'Tranquil Toe Seed'
  && titleFor('item', 'ToePlantSeed', 'placed-node') === 'Tranquil Toe Seed');
check('补充小动物瓦片与养殖节点使用官方 Gnit Ranching 名称',
  titleFor('critter', 'Mosquito', 'palette') === 'Gnit Ranching'
  && titleFor('critter', 'Mosquito', 'placed-node') === 'Gnit Ranching');

await i18n.changeLanguage('zh-CN');

if (failures > 0) process.exitCode = 1;
else console.log('\nPalette 与落图节点英文名称覆盖检查全部通过 ✅');
