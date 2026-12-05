import type { Edge, Node } from '@xyflow/react';
import type { CritterConfig, PlantConfig, ThermalPluginNodeData } from '../types';
import type { AppNode } from '../store';
import { processById } from './processes';
import { normalizeBiologicalTemperature } from './biologicalTemperature';

/** Read-only compatibility for drafts from the discarded plugin UI. */
export function migrateLegacyThermalPlugins(nodes: AppNode[], edges: Edge[]): { nodes: AppNode[]; edges: Edge[] } {
  const plugins = nodes.filter(n => n.data.kind === 'plugin');
  if (!plugins.length) return { nodes, edges };
  const removed = new Set(plugins.map(n => n.id));
  // Generated environment nodes belonged to the old cards and had no production connections.
  for (const node of nodes) if (node.autoPlacement?.anchorId && removed.has(node.autoPlacement.anchorId)
    && !edges.some(e => e.type !== 'association' && (e.source === node.id || e.target === node.id))) removed.add(node.id);
  return {
    nodes: nodes.filter(n => !removed.has(n.id)).map(node => {
      if (node.data.kind !== 'process') return node;
      const process = processById.get(node.data.processId);
      if (process?.kind !== 'critter' && process?.kind !== 'plant') return node;
      const kind = process.kind;
      const current = (kind === 'critter' ? node.data.critter : node.data.plant) as CritterConfig | PlantConfig | undefined;
      const attached = plugins.filter(p => edges.some(e => e.source === node.id && e.target === p.id
        && (e.data?.association as { role?: string })?.role === 'subject'));
      const plugin = attached.find(p => p.data.kind === 'plugin' && p.data.config.mode === 'temperature') ?? attached[0];
      if (plugin?.data.kind !== 'plugin') return node;
      const old = plugin.data.config;
      const temperature = current?.temperature ?? normalizeBiologicalTemperature({
        enabled: true, mode: old.mode === 'temperature' ? 'rough' : 'precise', fromC: old.fromC, toC: old.toC,
        environmentId: old.environment.materialId, environmentC: old.environment.temperatureC, cellMassKg: old.environment.cellMassKg,
        replacementCycles: old.durationCycles,
      });
      const archive = attached.map((entry) => ({
        node: entry as Node<ThermalPluginNodeData>,
        links: edges.filter((edge) => edge.target === entry.id || edge.source === entry.id)
          .map(({ selected: _selected, ...edge }) => edge),
      }));
      return { ...node, data: {
        ...node.data,
        [kind]: { ...current, temperature },
        retiredThermalPlugins: [...(node.data.retiredThermalPlugins ?? []), ...archive],
      } };
    }),
    edges: edges.filter(e => !removed.has(e.source) && !removed.has(e.target) && e.type !== 'association'),
  };
}
