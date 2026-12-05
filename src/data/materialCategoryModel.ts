import rawMaterials from './oni/materials.json';

/**
 * 游戏转换器可以用标签/材料类别作为输入，但计算图中的物质节点必须保持具体物质身份。
 * 这里以当前 U59 元素表为真值，把四类建筑输入展开成可实际连接的元素。
 */
export const ABSTRACT_CATEGORY_INPUT_IDS = [
  'BuildingWood',
  'CombustibleLiquid',
  'Filter',
  'PlastifiableLiquid',
] as const;

export type AbstractCategoryInputId = (typeof ABSTRACT_CATEGORY_INPUT_IDS)[number];

type RawMaterialMembership = {
  id: string;
  tags?: string[] | null;
  materialCategory?: string | null;
};

const abstractIds = new Set<string>(ABSTRACT_CATEGORY_INPUT_IDS);
export const ABSTRACT_CATEGORY_INPUT_ID_SET: ReadonlySet<string> = abstractIds;

const preferredOrder: Record<AbstractCategoryInputId, readonly string[]> = {
  BuildingWood: ['WoodLog', 'PalmWood', 'FabricatedWood'],
  CombustibleLiquid: ['Petroleum', 'Ethanol', 'RefinedLipid'],
  Filter: ['Sand', 'Regolith'],
  PlastifiableLiquid: ['Petroleum', 'NaturalResin', 'SugarWater'],
};

const rows = rawMaterials as RawMaterialMembership[];
const matchesCategory = (row: RawMaterialMembership, categoryId: AbstractCategoryInputId): boolean => (
  categoryId === 'Filter'
    ? row.materialCategory === categoryId
    : (row.tags ?? []).includes(categoryId)
);

const membersOf = (categoryId: AbstractCategoryInputId): string[] => {
  const discovered = rows.filter((row) => matchesCategory(row, categoryId)).map((row) => row.id);
  const discoveredSet = new Set(discovered);
  const preferred = preferredOrder[categoryId].filter((id) => discoveredSet.has(id));
  const extra = discovered.filter((id) => !preferred.includes(id)).sort();
  return [...preferred, ...extra];
};

export const CATEGORY_INPUT_MEMBERS: Readonly<Record<AbstractCategoryInputId, readonly string[]>> = {
  BuildingWood: membersOf('BuildingWood'),
  CombustibleLiquid: membersOf('CombustibleLiquid'),
  Filter: membersOf('Filter'),
  PlastifiableLiquid: membersOf('PlastifiableLiquid'),
};

export const isAbstractCategoryInputId = (materialId: string): materialId is AbstractCategoryInputId =>
  abstractIds.has(materialId);

export type CategoryInputAssignment = {
  categoryId: AbstractCategoryInputId;
  materialId: string;
};

/** 对含类别端口的输入做笛卡尔展开；当前七个建筑都只有一个类别输入。 */
export function expandCategoryInputPorts<T extends { materialId: string }>(ports: readonly T[]): Array<{
  ports: T[];
  assignments: CategoryInputAssignment[];
}> {
  let variants: Array<{ ports: T[]; assignments: CategoryInputAssignment[] }> = [{
    ports: ports.map((port) => ({ ...port })),
    assignments: [],
  }];

  ports.forEach((port, portIndex) => {
    const categoryId = port.materialId;
    if (!isAbstractCategoryInputId(categoryId)) return;
    const members = CATEGORY_INPUT_MEMBERS[categoryId];
    variants = variants.flatMap((variant) => members.map((materialId) => {
      const assignment: CategoryInputAssignment = { categoryId, materialId };
      const expandedPorts = variant.ports.map((candidate, index) => (
        index === portIndex ? { ...candidate, materialId } as T : candidate
      ));
      return {
        ports: expandedPorts,
        assignments: [...variant.assignments, assignment],
      };
    }));
  });

  return variants;
}

export function categoryVariantProcessId(baseProcessId: string, assignments: readonly CategoryInputAssignment[]): string {
  if (!assignments.length) return baseProcessId;
  return `${baseProcessId}:${assignments.map((assignment) => assignment.materialId).join('+')}`;
}
