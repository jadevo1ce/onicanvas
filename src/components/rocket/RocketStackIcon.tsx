import { rocketEngineById, rocketModuleById } from '../../data/rocketCatalog';
import iconSizes from '../../data/rocketIconSizes.json';
import type { RocketConfig } from '../../data/rocketModel';

type IconSize = { width: number; height: number };
const sizes: Readonly<Record<string, IconSize>> = iconSizes;

/** Game UI sprites share a centerline and cell-width scale. Keep their native
 * aspect ratios and overlap the small connector feet with the next module. */
export function RocketStackIcon({ config }: { config: Pick<RocketConfig, 'engineId' | 'modules'> }) {
  const parts = [
    { id: config.engineId, instanceId: undefined, definition: rocketEngineById.get(config.engineId) },
    ...config.modules.map((module) => ({
      id: module.moduleId, instanceId: module.instanceId, definition: rocketModuleById.get(module.moduleId),
    })),
  ];
  let stackHeight = 0;
  const layers = parts.map((part, index) => {
    const size = Object.hasOwn(sizes, part.id) ? sizes[part.id] : undefined;
    const width = part.definition?.width ?? 3;
    const height = size ? width * size.height / size.width : 2;
    const overlap = index === 0 ? 0 : Math.min(width * 0.085, height * 0.15);
    const bottom = stackHeight - overlap;
    stackHeight = bottom + height;
    return { ...part, width, height, bottom, hasIcon: !!size };
  });
  const stackWidth = Math.max(...layers.map((layer) => layer.width));
  // A bare engine keeps the existing icon size. Assembled craft grow with each
  // module, then scale as a whole to stay inside a readable, bounded node.
  const scale = config.modules.length === 0
    ? 36 / Math.max(stackWidth, stackHeight)
    : Math.min(14, 64 / stackWidth, 180 / stackHeight);

  return (
    <svg viewBox={`0 0 ${stackWidth} ${stackHeight}`} width={stackWidth * scale} height={stackHeight * scale}
      className="oni-mat-icon block shrink-0 overflow-visible" aria-hidden="true" focusable="false"
      data-rocket-preview data-rocket-engine={config.engineId}>
      {layers.map((layer, index) => {
        const x = (stackWidth - layer.width) / 2;
        const y = stackHeight - layer.bottom - layer.height;
        return layer.hasIcon ? (
          <image key={index === 0 ? 'engine' : `module:${layer.instanceId}`} href={`/oni-icons/${layer.id}.png`}
            x={x} y={y} width={layer.width} height={layer.height} preserveAspectRatio="xMidYMid meet"
            data-rocket-part={layer.id} data-rocket-instance={layer.instanceId} />
        ) : (
          <g key={index === 0 ? 'engine' : `module:${layer.instanceId}`} transform={`translate(${x} ${y})`}
            data-rocket-part={layer.id} data-rocket-instance={layer.instanceId}>
            <rect width={layer.width} height={layer.height} fill="var(--color-paper)" stroke="var(--color-danger)" strokeWidth="0.1" strokeDasharray="0.2" />
            <text x={layer.width / 2} y={layer.height / 2} dominantBaseline="central" textAnchor="middle" fill="var(--color-danger)" fontSize="1.5">?</text>
          </g>
        );
      })}
    </svg>
  );
}
