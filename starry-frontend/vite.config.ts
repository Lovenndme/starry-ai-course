import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  // Prebundle the lazy chat and preview dependencies with the same React instance.
  // Do not scan standalone course exports as Vite entry points.
  optimizeDeps: {
    entries: ['index.html'],
    include: ['marked', 'cmdk', 'sonner', 'react-dropzone', 'embla-carousel-react',
      '@tanstack/react-table', '@floating-ui/react-dom', '@number-flow/react'],
  },
  // Only the offline exporter needs one self-contained JavaScript file.
  build: mode === 'single' ? {
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  } : {},
}));
