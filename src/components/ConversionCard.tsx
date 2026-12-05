import { useTranslation } from 'react-i18next';
import { RecipeCard, type RecipeCardAction } from './recipe/RecipeCard';
import { Port, type IOPort } from './recipe/RecipeFlow';

export { Port };
export type { IOPort };

export function ConversionCard({
  title,
  power,
  powerGenerated,
  powerBasis,
  active = false,
  clickable = true,
  entityIcon,
  entitySubLabel,
  entitySubClass,
  inputs,
  outputs,
  badge,
  highlightMaterialId,
  orderIndex,
  onMoveUp,
  onMoveDown,
  moveUpDisabled,
  moveDownDisabled,
  onClick,
  onRemove,
  removeTitle,
}: {
  title: string;
  power?: number;
  powerGenerated?: number;
  powerBasis?: 'active' | 'cycle-average' | 'peak';
  active?: boolean;
  clickable?: boolean;
  entityIcon: string;
  entitySubLabel?: string;
  entitySubClass?: string;
  inputs: IOPort[];
  outputs: IOPort[];
  badge?: string;
  highlightMaterialId?: string;
  orderIndex?: number;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  moveUpDisabled?: boolean;
  moveDownDisabled?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
  removeTitle?: string;
}) {
  const { t } = useTranslation('interaction');
  const actions: RecipeCardAction[] = [];
  if (onMoveUp || onMoveDown) {
    actions.push(
      { label: t('cards.moveUp'), title: t('cards.moveUp'), disabled: !onMoveUp || moveUpDisabled, onClick: () => onMoveUp?.() },
      { label: t('cards.moveDown'), title: t('cards.moveDown'), disabled: !onMoveDown || moveDownDisabled, onClick: () => onMoveDown?.() },
    );
  }
  if (onRemove) actions.push({ label: t('cards.remove'), title: removeTitle ?? t('cards.remove'), onClick: onRemove });

  return (
    <RecipeCard
      title={title}
      power={power}
      powerGenerated={powerGenerated}
      powerBasis={powerBasis}
      active={active}
      clickable={clickable}
      entityIcon={entityIcon}
      entitySubLabel={entitySubLabel}
      entitySubClass={entitySubClass}
      inputs={inputs}
      outputs={outputs}
      badge={badge}
      highlightMaterialId={highlightMaterialId}
      orderIndex={orderIndex}
      actions={actions}
      onClick={onClick}
    />
  );
}
