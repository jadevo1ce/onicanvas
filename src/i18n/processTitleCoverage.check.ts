import { groupByEntity, processes } from '../data/processes';
import { localizedProcessTitle } from './game';

const han = /[\u3400-\u9fff]/u;
const groups = groupByEntity(processes.filter((process) => (
  ['building', 'geyser', 'rocket'].includes(process.paletteKind ?? process.kind)
)));
const unresolved = groups
  .map((group) => ({
    entityId: group.entityId,
    title: localizedProcessTitle(group.recipes[0], group.entityName, { locale: 'en' }),
  }))
  .filter(({ title }) => han.test(title));

if (unresolved.length > 0) {
  console.error('❌ 英文模式仍有建筑/间歇泉落图标题含中文：');
  for (const item of unresolved) console.error(`  ${item.entityId}: ${item.title}`);
  process.exit(1);
}

console.log(`✅ ${groups.length} 个建筑/间歇泉落图实体标题均已英文化`);
