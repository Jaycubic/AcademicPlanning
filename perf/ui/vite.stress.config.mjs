// Vite dev server for UI testing against the STRESS API (clone databases), reached through an SSH tunnel:
//   ssh -N -L 5070:127.0.0.1:5070 jofrey@192.168.8.10
//   cd Code && npx vite --config ../perf/ui/vite.stress.config.mjs
// Same app config as Code/vite.config.js plus a proxy for /api and /socket.io. Never points at :5050 (live).
import { defineConfig, mergeConfig } from 'vite';
import base from '../../Code/vite.config.js';

const target = 'http://127.0.0.1:5070';
export default mergeConfig(base, defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target, changeOrigin: false },
      '/socket.io': { target, ws: true },
    },
  },
}));
