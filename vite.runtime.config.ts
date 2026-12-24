import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  publicDir: false,
  build: {
    emptyOutDir: false,
    outDir: 'public',
    target: 'es2022',
    minify: 'esbuild',
    sourcemap: false,
    lib: {
      entry: resolve(import.meta.dirname, 'src/runtime/standalone.ts'),
      formats: ['es'],
      fileName: () => 'runtime.js',
    },
    rollupOptions: {
      external: [],
      output: {
        codeSplitting: false,
      },
    },
  },
});
