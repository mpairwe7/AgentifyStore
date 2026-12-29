import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  publicDir: false,
  build: {
    emptyOutDir: false,
    outDir: 'public',
    target: 'es2022',
    minify: true,
    sourcemap: false,
    rollupOptions: {
      input: resolve(import.meta.dirname, 'src/runtime/standalone.ts'),
      preserveEntrySignatures: 'strict',
      external: [],
      output: {
        format: 'es',
        entryFileNames: 'runtime.js',
        codeSplitting: false,
      },
    },
  },
});
