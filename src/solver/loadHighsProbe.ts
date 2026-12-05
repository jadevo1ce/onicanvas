import type { SystemSourceNode } from '../systems/systemGraph';
import { setNumericProbeSolver } from './numericProbeBackend';
import { setNativeIntegerSolver } from './nativeIntegerBackend';

let ready: Promise<void> | undefined;
/** One worker-local native backend for every graph size, loaded on first calculation. */
export function prepareNumericProbeSolver(_nodes: readonly SystemSourceNode[]): Promise<void> {
  ready ??= Promise.all([import('highs'), import('highs/runtime?url'), import('./highsProbeKernel'), import('./highsMipKernel')])
    .then(async ([{ default: loadHighs }, { default: wasmUrl }, { createHighsProbeKernel }, { createHighsMipKernel }]) => {
      const highs = await loadHighs({ locateFile: () => wasmUrl });
      setNumericProbeSolver(createHighsProbeKernel(highs).solve);
      setNativeIntegerSolver(createHighsMipKernel(highs).begin);
    })
    .catch(() => { /* A missing asset or unavailable Wasm keeps the original numeric kernel. */ });
  return ready;
}
