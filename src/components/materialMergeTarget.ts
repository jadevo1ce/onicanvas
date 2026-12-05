type Rect = { x: number; y: number; width: number; height: number };
export type MaterialMergeBody = { id: string; materialId: string; rect: Rect };

/** Side annotations and another canvas's cached node bounds are not drop targets. */
export function materialMergeTarget(sourceId: string, bodies: readonly MaterialMergeBody[]): string | undefined {
  const source = bodies.find(body => body.id === sourceId);
  if (!source) return;
  let best: { id: string; overlap: number; distance: number } | undefined;
  for (const candidate of bodies) {
    if (candidate.id === sourceId || candidate.materialId !== source.materialId) continue;
    const a = source.rect, b = candidate.rect;
    const area = Math.min(a.width * a.height, b.width * b.height);
    if (!(area > 0)) continue;
    const overlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
      * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)) / area;
    if (overlap < 0.5) continue;
    const distance = Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2);
    if (!best || overlap > best.overlap || (overlap === best.overlap && distance < best.distance)) {
      best = { id: candidate.id, overlap, distance };
    }
  }
  return best?.id;
}
