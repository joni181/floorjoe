import { defineConfig } from 'vite';

const target = process.env.FLOORJOE_BACKEND ?? 'http://127.0.0.1:8080';
const proxy = { '/api': { target, ws: true }, '/healthz': { target } };

export default defineConfig({
  server: { host: true, proxy },
  preview: { host: true, proxy },
});
