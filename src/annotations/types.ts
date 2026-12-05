export type AnnotationTone = 'neutral' | 'positive' | 'negative' | 'warning';

export type GameIconRef =
  | { kind: 'entity'; id: string }
  | { kind: 'material'; id: string }
  | { kind: 'asset'; src: string };

export type StatusAnnotation = {
  kind: 'status';
  id: string;
  label: string;
  title?: string;
  tone?: AnnotationTone;
  /** 此状态会阻断节点运行；画布用红框和红色状态标签提示。 */
  blocking?: boolean;
  section?: 'state' | 'setting';
  order: number;
  gameTag?: string;
};

export type IconAnnotation = {
  kind: 'icon';
  id: string;
  icon: GameIconRef;
  label: string;
  value?: string;
  group: 'facility' | 'material' | 'creature' | 'equipment';
  order: number;
};

export type OrderAnnotationItem = {
  id: string;
  icon: GameIconRef;
  label: string;
};

export type OrderAnnotation = {
  kind: 'order';
  id: string;
  label: string;
  title: string;
  items: OrderAnnotationItem[];
  order: number;
};

export type GraphAnnotation = StatusAnnotation | IconAnnotation | OrderAnnotation;

export type NodeAnnotationSet = {
  statuses: StatusAnnotation[];
  visuals: Array<IconAnnotation | OrderAnnotation>;
};

export type AnnotationContext<C> = {
  config: C;
  entityId: string;
  count?: number;
  /** 多配方节点的求解后逐配方规模；用于只对特定食物分支生效的设施负荷。 */
  recipeScales?: readonly { key: string; value: number; determined: boolean }[];
};

export type AnnotationBinding<C> = {
  id: string;
  fields: readonly (keyof C & string)[];
  build: (ctx: AnnotationContext<C>) => GraphAnnotation[];
};

export type GraphFieldBinding =
  | { kind: 'bindings'; ids: readonly string[] }
  | { kind: 'implicit' | 'internal' | 'pending'; reason: string };

export const bindGraphAnnotations = (...ids: string[]): GraphFieldBinding => ({ kind: 'bindings', ids });

export function splitAnnotations(items: GraphAnnotation[]): NodeAnnotationSet {
  const sorted = [...items].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return {
    statuses: sorted.filter((item): item is StatusAnnotation => item.kind === 'status'),
    visuals: sorted.filter((item): item is IconAnnotation | OrderAnnotation => item.kind !== 'status'),
  };
}
