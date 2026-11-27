import { defineConfig } from 'vite';

// Relative base keeps asset URLs valid for the /moles/ Pages subdirectory and plain `npm run dev`.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts'],
  },
});
