import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Saat build (Vercel), Portal Admin disajikan di /admin; saat dev di root localhost:5173.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/admin/' : '/',
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000' } },
}));
