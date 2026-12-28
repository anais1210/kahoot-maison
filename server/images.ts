import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isPhoto } from '../shared/quiz.js';
import type { Store } from './store.js';

const key = (id: string) => `image:${id}`;

/** Enregistre une photo et renvoie son adresse, difficile à deviner. */
export async function saveImage(store: Store, dataUrl: string): Promise<string> {
  const id = randomUUID();
  await store.setnx(key(id), dataUrl);
  return `/api/ws?image=${id}`;
}

export async function serveImage(store: Store | null, req: IncomingMessage, res: ServerResponse) {
  const reply = (status: number, text: string) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(text);
  };
  const id = new URL(req.url ?? '/', 'http://localhost').searchParams.get('image');
  if (id === null) return reply(426, 'Ce point d’accès attend une connexion WebSocket.');
  if (!store || !/^[0-9a-f-]{36}$/.test(id)) return reply(404, 'Photo introuvable.');
  try {
    const photo = await store.get(key(id));
    if (!isPhoto(photo)) return reply(404, 'Photo introuvable.');
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'X-Content-Type-Options': 'nosniff',
      // s-maxage : le CDN de Vercel sert la photo sans solliciter Redis à chaque joueur.
      'Cache-Control': 'public, max-age=14400, s-maxage=14400, immutable',
    });
    res.end(Buffer.from(photo.slice(photo.indexOf(',') + 1), 'base64'));
  } catch (error) {
    console.error('Photo :', error);
    reply(500, 'Photo indisponible.');
  }
}
