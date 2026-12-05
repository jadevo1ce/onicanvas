import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { createDocumentationSnapshot } from './scripts/docs/document-assets';

export default defineConfig(async ({ command }): Promise<UserConfig> => {
  const docs = command === 'build'
    ? await createDocumentationSnapshot(fileURLToPath(new URL('./public/docs', import.meta.url))) : undefined;
  return {
    define: { __DOCUMENTATION_ASSET_BASE__: JSON.stringify(docs?.base ?? '/docs') },
    plugins: [react(), tailwindcss(), {
      name: 'versioned-documentation-assets',
      apply: 'build',
      generateBundle() {
        for (const file of docs?.files ?? []) this.emitFile({ type: 'asset', ...file });
      },
    }],
    worker: { format: 'es' },
    server: {
      proxy: {
        '/api': 'http://127.0.0.1:8787',
      },
    },
  };
});
