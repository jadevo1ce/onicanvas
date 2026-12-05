import { iconUrl } from '../data/database';
import { gameTagOf } from './gameTags';
import type { AnnotationTone, GameIconRef, IconAnnotation, OrderAnnotation, OrderAnnotationItem, StatusAnnotation } from './types';

export const entityIcon = (id: string): GameIconRef => ({ kind: 'entity', id });
export const materialIcon = (id: string): GameIconRef => ({ kind: 'material', id });
export const assetIcon = (src: string): GameIconRef => ({ kind: 'asset', src });

export function gameIconSrc(ref: GameIconRef): string {
  return ref.kind === 'asset' ? ref.src : iconUrl(ref.id);
}

export function statusAnnotation(args: Omit<StatusAnnotation, 'kind'>): StatusAnnotation {
  return { kind: 'status', ...args };
}

export function gameStatusAnnotation(args: {
  id: string;
  gameTag: string;
  order: number;
  label?: string;
  title?: string;
  value?: string;
  fallbackLabel?: string;
  tone?: AnnotationTone;
  blocking?: boolean;
}): StatusAnnotation {
  const gameTag = gameTagOf(args.gameTag);
  const label = args.label ?? `${gameTag?.label ?? args.fallbackLabel ?? args.gameTag}${args.value ? `：${args.value}` : ''}`;
  return statusAnnotation({
    id: args.id,
    label,
    title: args.title,
    tone: args.tone ?? gameTag?.tone,
    blocking: args.blocking,
    order: args.order,
    gameTag: args.gameTag,
  });
}

export function iconAnnotation(args: Omit<IconAnnotation, 'kind'>): IconAnnotation {
  return { kind: 'icon', ...args };
}

export function orderAnnotation(args: Omit<OrderAnnotation, 'kind'>): OrderAnnotation {
  return { kind: 'order', ...args };
}

export function materialOrderItems(ids: string[], nameOf: (id: string) => string): OrderAnnotationItem[] {
  return ids.map((id) => ({ id, icon: materialIcon(id), label: nameOf(id) }));
}
