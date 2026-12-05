import type { CritterConfig } from '../../../types';
import { iconUrl, nameOf } from '../../../data/database';
import { flowLabel } from '../../../units/flowPresentation';
import { critterFoodIds, critterPorts } from '../../../data/critterModel';
import type { Process } from '../../../data/processes';
import type { DriverCtx } from '../driverRegistry';
import { SquareCardPicker } from '../SquareCardPicker';
import { useTranslation } from 'react-i18next';
import { officialGameName } from '../../../i18n/game';

// 动物新版添加式食物区域：三列方卡、移除、搜索添加与拖拽优先级。
// 显式空数组表示没有食物并自动关闭喂食；旧画布未记录 foodIds 时仍回退到首条食物。
export function CritterFoodCardSection({ ctx, foodRecipes }: {
  ctx: DriverCtx<CritterConfig>;
  foodRecipes: Process[];
}) {
  const { t, i18n } = useTranslation('detail');
  const foodOf = (recipe: Process) => recipe.inputs[0]?.materialId ?? '';
  const recipesByFood = new Map(foodRecipes.map((recipe) => [foodOf(recipe), recipe]));
  const validFoods = new Set(recipesByFood.keys());
  const explicit = critterFoodIds(ctx.cfg).filter((id) => validFoods.has(id));
  const selected = ctx.cfg.foodIds === undefined ? [...validFoods].slice(0, 1) : explicit;
  const setFoods = (ids: string[]) => {
    const next = [...new Set(ids.filter((id) => validFoods.has(id)))];
    ctx.update({ foodIds: next, ...(next.length === 0 ? { fed: false } : {}) });
  };
  const portFor = (foodId: string) => {
    const model = critterPorts(ctx.entityId, { ...ctx.cfg, fed: true, foodIds: [foodId] });
    return model.inputs.find((port) => port.materialId === foodId);
  };
  const amountFor = (foodId: string) => {
    const port = portFor(foodId);
    return port ? flowLabel(port.materialId, port.rate) : '';
  };
  const items = [...validFoods].map((foodId) => {
    const currentName = nameOf(foodId);
    const officialZh = officialGameName(foodId, { locale: 'zh-CN' });
    return {
      id: foodId,
      title: i18n.resolvedLanguage === 'en' && officialZh === currentName
        ? officialGameName(foodId, { locale: 'en' }) ?? currentName
        : currentName,
      iconSrc: iconUrl(foodId),
      detail: `${selected.length > 1 ? 'max ' : ''}${amountFor(foodId)}`,
    };
  });

  return (
    <div data-critter-card-foods>
      <SquareCardPicker
        title={t('critterFood.title')}
        items={items}
        selectedIds={selected}
        mode="ordered-multi"
        addLabel={t('critterFood.add')}
        searchPlaceholder={t('critterFood.search')}
        muted={!ctx.cfg.fed}
        onChange={setFoods}
      />
    </div>
  );
}
