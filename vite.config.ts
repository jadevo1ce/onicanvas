import { defineConfig, loadEnv, type Plugin, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createDocumentationSnapshot } from './scripts/docs/document-assets';

import { isEngineSource } from './scripts/flow-adapters.mjs';

function installedEngine(installed: string): Plugin {
  const source = fileURLToPath(new URL('./', import.meta.url)).replaceAll('\\', '/');
  return {
    name: 'installed-flow-engine',
    apply: 'build',
    generateBundle(_, bundle) {
      const entry = installed.replaceAll('\\', '/');
      const inputs = new Set(Object.values(bundle).flatMap(file =>
        file.type === 'chunk' ? file.moduleIds.map(id => id.replaceAll('\\', '/').split('?')[0]) : []));
      if (!inputs.has(entry)) this.error('The application must use the installed rattle-flow-engine package');
      for (const id of inputs) {
        if (isEngineSource(id.startsWith(source) ? id.slice(source.length) : id)) {
          this.error('Direct dependency on a private solver module: ' + id);
        }
      }
    },
  };
}

export default defineConfig(async ({ command, mode }): Promise<UserConfig> => {
  // pnpm verifies the release archive against its lockfile. Check the installed
  // entry and notice against the published engine manifest before either build.
  const fingerprint = JSON.parse(readFileSync(new URL('./vendor/rattle-flow-engine.json', import.meta.url), 'utf8'));
  const digest = (file: URL | string) => createHash('sha256').update(readFileSync(file)).digest('hex');
  const app = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  // Vite's config runner does not provide import.meta.resolve. Read the
  // installed package's public ESM export and follow pnpm's symlink so
  // both build graphs are checked against exactly the file we hashed.
  const directory = new URL('./node_modules/rattle-flow-engine/', import.meta.url);
  const pkg = JSON.parse(readFileSync(new URL('package.json', directory), 'utf8'));
  const entry = realpathSync(new URL(pkg.exports['.'].import, directory));
  const notices = new URL('./dist/NOTICE.txt', directory);
  if (pkg.license !== 'MIT' || !/^\d+\.\d+\.\d+$/.test(pkg.version)
    || fingerprint.archive !== 'rattle-flow-engine-' + pkg.version + '.tgz'
    || app.dependencies['rattle-flow-engine'] !==
       'https://github.com/jadevo1ce/rattle-flow-engine/releases/download/v' + pkg.version + '/' + fingerprint.archive
    || digest(notices) !== fingerprint.notice
    || digest(entry) !== fingerprint.entry) {
    throw new Error('Mismatched rattle-flow-engine installation. Reinstall from the frozen lockfile in a clean directory.');
  }
  const streams = loadEnv(mode, process.cwd(), 'VITE_RATTLE_STREAMS').VITE_RATTLE_STREAMS;
  const docs = command === 'build'
    ? await createDocumentationSnapshot(fileURLToPath(new URL('./public/docs', import.meta.url))) : undefined;
  return {
    // The application has one solver for both development and distribution.
    define: {
      __DOCUMENTATION_ASSET_BASE__: JSON.stringify(docs?.base ?? '/docs'),
      'import.meta.env.VITE_RATTLE_STREAMS': JSON.stringify(streams === '1' ? '1' : '0'),
      'import.meta.env.VITE_RATTLE_KERNEL': JSON.stringify('1'),
      'import.meta.env.VITE_RATTLE_ONLY': JSON.stringify('1'),
    },
    plugins: [react(), tailwindcss(), installedEngine(entry), {
      name: 'flow-engine-notices',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'licenses/rattle-flow-engine-' + pkg.version + '.txt',
          source: readFileSync(notices) });
      },
    }, {
      name: 'versioned-documentation-assets',
      apply: 'build',
      generateBundle() {
        for (const file of docs?.files ?? []) this.emitFile({ type: 'asset', ...file });
      },
    }],
    worker: { format: 'es', plugins: () => [installedEngine(entry)] },
    server: {
      proxy: {
        '/api': 'http://127.0.0.1:8787',
      },
    },
  };
});
