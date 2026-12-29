import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Version de l'interface, comparée à celle du serveur pour repérer les pages périmées.
  define: { __VERSION__: JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA ?? '') },
});
