import type { SapTreeConfig } from '../types';
import { nameOf } from '../data/database';
import { sapTreeFoodIds } from '../data/sapTreeModel';
import { runtimeT } from '../i18n/runtime';
import { materialOrderItems, orderAnnotation } from './helpers';
import type { AnnotationBinding, AnnotationContext, GraphAnnotation, GraphFieldBinding } from './types';

export type SapTreeAnnotationConfig = SapTreeConfig;

export const SAP_TREE_BINDING_IDS = {
  foodOrder: 'sap-tree.food-order',
} as const;

export const SAP_TREE_ANNOTATION_BINDINGS: readonly AnnotationBinding<SapTreeAnnotationConfig>[] = [
  {
    id: SAP_TREE_BINDING_IDS.foodOrder,
    fields: ['foodIds'],
    build: ({ config }) => {
      const ids = sapTreeFoodIds(config);
      if (ids.length < 2) return [];
      return [orderAnnotation({
        id: 'sap-tree.food-order',
        label: runtimeT('annotations', 'common.foodPriority', '食物优先级'),
        title: runtimeT('annotations', 'common.foodPriorityTitle', '食物优先级：从左到右依次满足'),
        items: materialOrderItems(ids, nameOf),
        order: 200,
      })];
    },
  },
];

const bindings = (...ids: string[]): GraphFieldBinding => ({ kind: 'bindings', ids });

export const SAP_TREE_GRAPH_COVERAGE = {
  foodIds: bindings(SAP_TREE_BINDING_IDS.foodOrder),
} satisfies Record<keyof SapTreeConfig, GraphFieldBinding>;

export function sapTreeAnnotations(ctx: AnnotationContext<SapTreeAnnotationConfig>): GraphAnnotation[] {
  return SAP_TREE_ANNOTATION_BINDINGS.flatMap((binding) => binding.build(ctx));
}
