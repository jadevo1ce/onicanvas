import { shouldGroupRecipePickerItems, visibleRecipePickerGroups, type RecipePickerGroup } from './RecipePicker';

let failures = 0;
const check = (name: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${name}`);
};

const groups: RecipePickerGroup[] = [
  { id: 'waste', label: '废弃物', defaultOpen: true },
  { id: 'seed', label: '种子' },
  { id: 'food', label: '食物' },
];

check('物质入口只剩一个配方分类时直接平铺，唯一配方不会藏进折叠组',
  !shouldGroupRecipePickerItems([{ groupId: 'seed' }], groups));

check('完整配方目录仍保留多个有效分组',
  shouldGroupRecipePickerItems([{ groupId: 'waste' }, { groupId: 'seed' }], groups));

check('分组元数据不完整时降级平铺，不能吞掉未分组配方',
  visibleRecipePickerGroups([{ groupId: 'seed' }, {}], groups).length === 0);

console.log(failures === 0 ? '\n配方选择器分组回归 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
