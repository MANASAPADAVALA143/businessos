import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'path';

export default defineConfig(({ mode }) => {
  const isSingleFile = mode === 'singlefile';
  return {
    plugins: [react(), ...(isSingleFile ? [viteSingleFile()] : [])],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      outDir: isSingleFile ? 'dist-singlefile' : 'dist',
      emptyOutDir: true,
    },
  };
});
