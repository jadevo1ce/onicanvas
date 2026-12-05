/** A hidden React Flow handle measures the material body independently of side annotations. */
export const MATERIAL_BODY_HANDLE_ID = 'oni-material-body';
export const MATERIAL_BODY_HORIZONTAL_PADDING = 4;

/** Coordinates relative to the outer node; never persisted into graph data. */
export type MaterialBodyBounds = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

export function validMaterialBodyBounds(bounds: MaterialBodyBounds | undefined): bounds is MaterialBodyBounds {
  return !!bounds && Number.isFinite(bounds.x) && Number.isFinite(bounds.y)
    && Number.isFinite(bounds.width) && bounds.width > 0
    && Number.isFinite(bounds.height) && bounds.height > 0;
}

/** Handle bounds belong to the current ReactFlowProvider, including nested previews. */
export function materialBodyBoundsFromHandles(
  handles: readonly (MaterialBodyBounds & { id?: string | null })[] | null | undefined,
): MaterialBodyBounds | undefined {
  const body = handles?.find((handle) => handle.id === MATERIAL_BODY_HANDLE_ID);
  return validMaterialBodyBounds(body)
    ? { x: body.x, y: body.y, width: body.width, height: body.height }
    : undefined;
}
