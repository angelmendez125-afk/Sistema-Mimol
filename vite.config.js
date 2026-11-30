import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));
const fecha = new Date().toISOString().slice(0, 10).replaceAll('-', '.');

// En GitHub Pages la app vive en /Sistema-Mimol/
export default defineConfig({
  plugins: [react()],
  base: process.env.BASE_PATH || '/',
  define: { __APP_VERSION__: JSON.stringify(`${version} (${fecha})`) },
});
