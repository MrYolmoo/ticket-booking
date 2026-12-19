import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Same origin as in production, where the web server forwards /api too.
    proxy: { '/api': 'http://localhost:3000' },
  },
});
