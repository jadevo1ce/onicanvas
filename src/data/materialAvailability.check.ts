// 公开材料边界回归：pnpm exec tsx src/data/materialAvailability.check.ts
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { materials, materialClasses, iconUrl, transitionsFrom, transitionsTo } from './database';
import { library } from './library';
import { EXCLUDED_PUBLIC_MATERIAL_IDS } from './materialAvailability';
import { processes } from './processes';
import { SPACE_TREE_NECTAR_FEED_ID } from './specialMaterials';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};

const excluded = new Set<string>(EXCLUDED_PUBLIC_MATERIAL_IDS);
const databaseIds = new Set(materials.map((material) => material.id));
const leakedProcesses = processes.filter((process) => [...process.inputs, ...process.outputs]
  .some((port) => excluded.has(port.materialId)));
const leakedClassMembers = materialClasses.flatMap((materialClass) => (
  (materialClass.materials ?? []).filter((material: { id: string }) => excluded.has(material.id))
));

check('丙烷三相、沥青与中子质不进入公开数据库',
  EXCLUDED_PUBLIC_MATERIAL_IDS.every((id) => !databaseIds.has(id)),
  EXCLUDED_PUBLIC_MATERIAL_IDS.filter((id) => databaseIds.has(id)));
check('排除元素不进入画布材料库',
  EXCLUDED_PUBLIC_MATERIAL_IDS.every((id) => !library.materials[id]),
  EXCLUDED_PUBLIC_MATERIAL_IDS.filter((id) => library.materials[id]));
check('排除元素不进入建造材料分类', leakedClassMembers.length === 0, leakedClassMembers);
check('排除元素不生成任何公开过程端口', leakedProcesses.length === 0,
  leakedProcesses.map((process) => process.id));
check('排除元素不能从相变查询重新出现', EXCLUDED_PUBLIC_MATERIAL_IDS.every((id) => (
  transitionsTo(id).length === 0 && transitionsFrom(id).length === 0
)));

const mercury = readFileSync(new URL('../../public/oni-icons/Mercury.png', import.meta.url));
const solidMercury = readFileSync(new URL('../../public/oni-icons/SolidMercury.png', import.meta.url));
check('固态汞保留为可计算精炼金属', !!library.materials.SolidMercury);
check('固态汞图标不再复用液态汞文件', !solidMercury.equals(mercury));

const iconExists = (path: string): boolean => existsSync(join(process.cwd(), 'public', path));
const missingMaterialIcons = Object.values(library.materials)
  .filter((material) => !iconExists(iconUrl(material.id)))
  .map((material) => `${material.name}(${material.id})`);
const missingProcessIcons = [...new Map(processes
  .filter((process) => !iconExists(process.iconSrc ?? iconUrl(process.entityId)))
  .map((process) => [process.entityId, `${process.entityName}(${process.entityId})`])).values()];
const fixedNodeIcons = [
  '/oni-icons/ui/tool/box.png',
  '/oni-icons/boundary/input.png',
  '/oni-icons/boundary/output.png',
  // MaterialNode/MaterialDetail 只区分气、液；其它相态统一使用实体仓储图标。
  ...['gas', 'liquid', 'solid'].map((phase) => `/oni-icons/boundary/storage-${phase}.png`),
];
const missingFixedNodeIcons = [...new Set(fixedNodeIcons.filter((path) => !iconExists(path)))];
check('糖心树直饮复用糖心树本体图标',
  iconUrl(SPACE_TREE_NECTAR_FEED_ID) === '/oni-icons/SpaceTree.png'
  && iconExists(iconUrl(SPACE_TREE_NECTAR_FEED_ID)));
check('全部画布物质节点都有图标', missingMaterialIcons.length === 0, missingMaterialIcons);
check('全部画布过程节点都有图标', missingProcessIcons.length === 0, missingProcessIcons);
check('分组与边界节点的固定图标齐全', missingFixedNodeIcons.length === 0, missingFixedNodeIcons);

console.log(failures === 0 ? '\n公开材料边界检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
