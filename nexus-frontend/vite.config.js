import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the React client runs on port 3000 and forwards /api to the Express server on port 8080,
// so the browser sees one origin (no CORS setup is needed while developing).
export default defineConfig({
  plugins: [react()],
  server: { port: 3000, proxy: { '/api': 'http://localhost:8080' } },
  build: { outDir: 'dist' },
});
