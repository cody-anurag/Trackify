import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // The API runs on :3001. Same-origin proxy keeps the login cookie simple.
    proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: false } },
  },
});
