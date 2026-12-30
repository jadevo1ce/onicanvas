// Canvas includes its own process and transport adapters under src/calculation.
// The entire solver source tree and proof workspace are private to the engine.
// Input is a project-relative path, as in Vite's resolved module inventory.
export function isEngineSource(path) {
  const file = path.replaceAll('\\', '/');
  return /^(?:src\/solver|kernel)(?:\/|$)/.test(file)
    || /(?:^|\/)node_modules\/(?:rattle-flow-engine\/src|highs)(?:\/|$)/.test(file);
}
