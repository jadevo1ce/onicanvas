// 配方卡端口悬停名称回归：node --import tsx src/components/recipe/recipeCardHover.check.ts
import { readFileSync } from 'node:fs';
import { compactPortRate } from './RecipeFlow';

const cardSource = readFileSync(new URL('./RecipeCard.tsx', import.meta.url), 'utf8');
const flowSource = readFileSync(new URL('./RecipeFlow.tsx', import.meta.url), 'utf8');

let failures = 0;
const check = (label: string, ok: boolean) => {
  if (ok) console.log(`✅ ${label}`);
  else {
    failures += 1;
    console.error(`❌ ${label}`);
  }
};

check('配方流程区接收指针事件，使单个端口可以进入 hover 状态',
  cardSource.includes('className="pointer-events-auto relative z-[1]"'));
check('未选配方点击流程区时仍会触发整卡选择',
  cardSource.includes('onClick={interactive ? onClick : undefined}'));
check('端口悬停时隐藏数值并显示物质名称',
  flowSource.includes('group-hover/port:opacity-0')
  && flowSource.includes('group-hover/port:opacity-100">{nameOf(materialId)}</span>'));
check('紧凑预览区分相邻的制冰量和排热量，小流量不舍入为零',
  compactPortRate(0.635102848952) === '0.6351'
  && compactPortRate(16) === '16' && compactPortRate(381.06) === '381.06'
  && Number(compactPortRate(0.000001234)) > 0);

if (failures) {
  console.error(`\n${failures} recipe card hover checks failed.`);
  process.exit(1);
}

console.log('\nRecipe card hover checks passed.');
