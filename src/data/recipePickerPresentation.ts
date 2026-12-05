import {
  COMPOST_BUILDING_ID,
  compostCategories,
  compostCategoryOfMaterialId,
  compostSourceMaterialId,
} from './compostModel';

export type RecipePickerPresentationGroup = {
  id: string;
  label: string;
  defaultOpen?: boolean;
};

export type RecipePickerPresentation = {
  searchable?: boolean;
  searchPlaceholder?: string;
  groups?: RecipePickerPresentationGroup[];
  itemMeta?: (inputs: Array<{ materialId: string }>) => { groupId?: string; searchText?: string };
};

/**
 * 大配方集只在这里声明浏览方式；配方选择器和各入口不感知具体建筑。
 * 后续实体需要搜索或分组时，只需新增展示元数据，不需要新增 UI 分支。
 */
const presentationByEntity: Record<string, RecipePickerPresentation> = {
  [COMPOST_BUILDING_ID]: {
    searchable: true,
    searchPlaceholder: '搜索可堆肥物…',
    groups: compostCategories,
    itemMeta: (inputs) => {
      const materialId = inputs[0]?.materialId ?? '';
      return {
        groupId: compostCategoryOfMaterialId(materialId),
        searchText: compostSourceMaterialId(materialId),
      };
    },
  },
};

export function recipePickerPresentationOf(entityId: string): RecipePickerPresentation | undefined {
  return presentationByEntity[entityId];
}
