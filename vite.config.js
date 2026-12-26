import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    target: 'es2022',
    cssMinify: false,
    rolldownOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        try: resolve(import.meta.dirname, 'try.html'),
      },
    },
  },
});
