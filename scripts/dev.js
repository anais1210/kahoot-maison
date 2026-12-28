// Lance le serveur WebSocket (le même fichier que sur Vercel) et Vite ensemble.
import { existsSync } from 'node:fs';
import { createServer } from 'vite';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const { default: wsServer } = await import('../api/ws.js');
await new Promise((resolve) => wsServer.listen(0, '127.0.0.1', resolve));

const vite = await createServer({
  server: {
    host: true, // accessible depuis les téléphones du même Wi-Fi
    proxy: { '/api/ws': { target: `ws://127.0.0.1:${wsServer.address().port}`, ws: true } },
  },
});
await vite.listen();
vite.printUrls();
