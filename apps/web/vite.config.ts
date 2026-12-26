import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // pustaka jarang berubah, jadi berkasnya tetap dipakai dari cache browser setelah rilis baru
  build: { rollupOptions: { output: { manualChunks: (id) => (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id) ? 'pustaka' : undefined) } } },
  server: { port: 5174, strictPort: true, proxy: { '/api': 'http://localhost:4000' } },
});
