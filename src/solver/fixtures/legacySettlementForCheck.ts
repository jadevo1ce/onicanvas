import { useStore } from '../../store';
import { defaultMaterialSettlement } from '../../utils/materialSurplusPolicy';
import { isServiceRequestResource } from '../../data/virtualResources';

/** Exercise the retained low-level legacy solver contract, independently of
 * the app's new stock defaults. This is a test fixture, never an app setting. */
export function useLegacySettlementForSolverCheck(): void {
  useStore.setState({ nodes: useStore.getState().nodes.map(node => {
    if (node.data.kind !== 'material') return node;
    const { surplusPolicy: _default, settlement: _catalogDefault, ...data } = node.data;
    return { ...node, data };
  }) });
}

/** Isolate heat/feeding/lifecycle regressions from the newly mandatory egg
 * disposal task. Only newly created, unconnected egg ports opt out; authored
 * changes on existing nodes and eggs with a real destination remain intact.
 * This fixture is never imported by the application. */
export function allowUnusedEggsForUnrelatedSolverCheck(): void {
  useStore.subscribe((state, previous) => {
    const oldIds = new Set(previous.nodes.map(node => node.id));
    const eggs = new Set(state.nodes.flatMap(node => node.data.kind === 'material'
      && !oldIds.has(node.id) && node.data.settlement === 'all'
      && defaultMaterialSettlement(node.data) === 'all' && !isServiceRequestResource(node.data.materialId)
      && !state.edges.some(edge => edge.source === node.id) ? [node.id] : []));
    if (eggs.size) useStore.setState({ nodes: state.nodes.map(node => node.data.kind === 'material' && eggs.has(node.id)
      ? { ...node, data: { ...node.data, settlement: 'normal' } } : node) });
  });
}
