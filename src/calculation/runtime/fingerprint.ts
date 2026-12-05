function normalize(value: unknown, seen: WeakSet<object>): unknown {
  if (value == null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Calculation fingerprints cannot contain non-finite numbers');
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) return value.map((item) => normalize(item, seen));
  if (typeof value === 'object') {
    if (seen.has(value)) throw new Error('Calculation fingerprints cannot contain cycles');
    seen.add(value);
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const item = (value as Record<string, unknown>)[key];
      if (item !== undefined) output[key] = normalize(item, seen);
    }
    seen.delete(value);
    return output;
  }
  throw new Error(`Unsupported fingerprint value: ${typeof value}`);
}

export function calculationFingerprint(value: unknown): string {
  return JSON.stringify(normalize(value, new WeakSet<object>()));
}

/** Compact deterministic digest for review baselines; not a security primitive. */
export function calculationHash(value: unknown): string {
  const input = calculationFingerprint(value);
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    left = Math.imul(left ^ code, 0x01000193);
    right = Math.imul(right ^ code, 0x85ebca6b);
    right ^= right >>> 13;
  }
  return `${(left >>> 0).toString(16).padStart(8, '0')}${(right >>> 0).toString(16).padStart(8, '0')}`;
}
