declare const __DOCUMENTATION_ASSET_BASE__: string | undefined;

/** Production pages keep their own immutable documentation across deployments and rollbacks. */
export function documentationAssetUrl(relativePath: string): string {
  const base = typeof __DOCUMENTATION_ASSET_BASE__ === 'string' ? __DOCUMENTATION_ASSET_BASE__ : '/docs';
  return `${base}/${relativePath.replace(/^\/+/, '')}`;
}
