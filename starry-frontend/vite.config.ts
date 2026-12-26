import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  // Only the offline exporter needs one self-contained JavaScript file.
  build: mode === 'single' ? {
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  } : {},
}));
