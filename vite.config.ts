import { defineConfig, loadEnv, type Plugin, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { createDocumentationSnapshot } from './scripts/docs/document-assets';

import { isEngineSource } from './scripts/flow-adapters.mjs';

function installedEngine(installed: string) {
  const source = fileURLToPath(new URL('./', import.meta.url)).replaceAll('\\', '/');
  const entry = installed.replaceAll('\\', '/');
  const workerChunks = new Map<string, string>();
  return (target: 'page' | 'worker'): Plugin => ({
    name: 'installed-flow-engine',
    apply: 'build',
    buildStart() {
      if (target === 'page') workerChunks.clear();
      // Vite builds module workers separately. Keep the public ESM signature
      // in both graphs so different imports don't duplicate the embedded Wasm.
      this.emitFile({ type: 'chunk', id: entry, name: 'rattle-flow-engine', preserveSignature: 'strict' });
    },
    outputOptions(options) {
      // Vite's in-memory worker build otherwise resolves map sources from
      // the project root, giving the same chunk two different source maps.
      if (target === 'worker' && options.sourcemap && !options.dir) {
        const { root, build } = this.environment.config;
        return { ...options, dir: resolve(root, build.outDir) };
      }
    },
    renderChunk(code, chunk, options) {
      // Group embedded Wasm strings by size to keep similar bytes within
      // gzip's window. Only lift literal values, leaving declarations and
      // execution order in place. Keep original offsets for source maps.
      const prefix = '__flowEngineWasm';
      if (chunk.facadeModuleId !== entry || options.sourcemap || code.includes(prefix)) return;
      const data: string[] = [];
      let offset = 0, body = '';
      for (const node of this.parse(code).body) {
        if (node.type !== 'VariableDeclaration') continue;
        for (const { init } of node.declarations) {
          if (init?.type !== 'Literal' || typeof init.value !== 'string' || init.value.length < 1024
            || !init.value.startsWith('AGFzbQ')) continue;
          const { start, end } = init as typeof init & { start: number; end: number };
          const value = code.slice(start, end);
          if (value !== JSON.stringify(init.value)) continue;
          const name = prefix + data.length;
          data.push(`const ${name}=${value};`);
          body += code.slice(offset, start) + name;
          offset = end;
        }
      }
      if (data.length < 2) return;
      data.sort((a, b) => a.length - b.length);
      return { code: data.join('') + body + code.slice(offset), map: null };
    },
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle).filter(file => file.type === 'chunk');
      const inputs = new Set(chunks.flatMap(file => file.moduleIds.map(id => id.replaceAll('\\', '/').split('?')[0])));
      for (const id of inputs) {
        if (isEngineSource(id.startsWith(source) ? id.slice(source.length) : id)) {
          this.error('Direct dependency on a private solver module: ' + id);
        }
      }
      // Emitting a chunk alone doesn't prove either entry actually uses it.
      // Vite merges identical worker assets when it assembles the page bundle.
      for (const name of ['rattle-flow-engine', 'oni-data']) {
        const shared = chunks.find(file => file.name === name);
        if (!shared || !chunks.some(file => file.isEntry && file.importedBindings[shared.fileName]?.length)) {
          this.error(`The ${target} must statically import ${name}`);
        }
        if (name === 'rattle-flow-engine' && (shared.facadeModuleId !== entry || shared.moduleIds.length !== 1
          || shared.moduleIds[0] !== entry || shared.imports.length || shared.dynamicImports.length)) {
          this.error('The application must use the self-contained installed rattle-flow-engine package');
        }
        if (target === 'worker') workerChunks.set(shared.fileName, shared.code);
        else if (workerChunks.get(shared.fileName) !== shared.code) {
          this.error(`Page and worker must share the same ${name} file`);
        }
      }
    },
  });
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
  const engine = installedEngine(entry);
  const data = fileURLToPath(new URL('./src/data/oni/', import.meta.url)).replaceAll('\\', '/');
  const rollupOptions = {
    output: {
      // Match Vite's page code generation in the worker, including JSON bindings.
      generatedCode: 'es2015' as const,
      manualChunks(id: string) {
        if (id.startsWith(data) && id.endsWith('.json')) return 'oni-data';
      },
    },
  };
  return {
    build: { rollupOptions },
    // The app consumes whole JSON documents through their default exports.
    json: command === 'build' ? { namedExports: false } : undefined,
    // The application has one solver for both development and distribution.
    define: {
      __DOCUMENTATION_ASSET_BASE__: JSON.stringify(docs?.base ?? '/docs'),
      'import.meta.env.VITE_RATTLE_STREAMS': JSON.stringify(streams === '1' ? '1' : '0'),
      'import.meta.env.VITE_RATTLE_KERNEL': JSON.stringify('1'),
      'import.meta.env.VITE_RATTLE_ONLY': JSON.stringify('1'),
    },
    plugins: [react(), tailwindcss(), engine('page'), {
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
    worker: { format: 'es', rollupOptions, plugins: () => [engine('worker')] },
    server: {
      proxy: {
        '/api': 'http://127.0.0.1:8787',
      },
    },
  };
});
