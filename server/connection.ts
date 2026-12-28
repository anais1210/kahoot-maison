import type { WebSocket, WebSocketServer } from 'ws';
import { isPhoto } from '../shared/quiz.js';
import type { ClientMessage, ServerMessage, Untrusted } from '../shared/protocol.js';
import { GameError, GameService, type Client, type GameEvent } from './game.js';
import { saveImage } from './images.js';
import type { Store } from './store.js';

interface Room {
  clients: Map<WebSocket, Client>;
  queue: Promise<void>;
  ready: Promise<() => Promise<void>>;
}
interface Session { client: Client | null; ready: boolean; photos: string[]; photoChars: number }

const reason = (error: unknown) => (error instanceof Error ? error.message : error);

const PING_MS = 25_000;
const MAX_MESSAGES = 40; // par tranche de 10 s et par connexion
const MAX_PHOTOS_CHARS = 16_000_000; // total envoyé pour une partie

const send = (ws: WebSocket, message: ServerMessage) => {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
};

export function attachGameServer(wss: WebSocketServer, store: Store | null) {
  if (store) return serve(wss, store);
  wss.on('connection', (ws) => {
    send(ws, { type: 'error', code: 'config', message: 'Redis n’est pas configuré sur le serveur (REDIS_URL).' });
    ws.close(1011);
  });
}

function serve(wss: WebSocketServer, store: Store) {
  const game = new GameService(store);
  const rooms = new Map<string, Room>(); // par code de partie

  function openRoom(pin: string): Room {
    const existing = rooms.get(pin);
    if (existing) return existing;
    const onEvent = (raw: string) => {
      // File d'attente : les événements d'une partie sont diffusés dans l'ordre.
      room.queue = room.queue
        .then(() => broadcast(pin, room, JSON.parse(raw) as GameEvent))
        .catch((error: unknown) => console.error('Diffusion :', error));
    };
    const room: Room = { clients: new Map(), queue: Promise.resolve(), ready: store.subscribe(pin, onEvent) };
    rooms.set(pin, room);
    return room;
  }

  async function leaveRoom(ws: WebSocket, pin: string) {
    const room = rooms.get(pin);
    if (!room) return;
    room.clients.delete(ws);
    if (room.clients.size) return;
    rooms.delete(pin);
    const unsubscribe = await room.ready;
    await unsubscribe();
  }

  async function broadcast(pin: string, room: Room, event: GameEvent) {
    const clients = [...room.clients];
    if (event.type === 'answers') {
      for (const [ws, client] of clients) if (client.role === 'host') send(ws, event);
      return;
    }
    if (event.type === 'removed') {
      for (const [ws, client] of clients) {
        if (client.id === event.id) {
          send(ws, { type: 'error', code: 'session', message: 'Vous avez quitté la partie.' });
          ws.close(1000);
        }
      }
    }
    // Une arrivée ou un départ n'intéresse que l'écran de l'animateur.
    const targets = clients.filter(([, c]) => event.type === 'state' || c.role === 'host');
    if (!targets.length) return;
    const snapshot = await game.snapshot(pin);
    for (const [ws, client] of targets) send(ws, game.view(snapshot, client));
  }

  async function handle(ws: WebSocket, session: Session, message: Untrusted<ClientMessage>): Promise<void> {
    if (message.type === 'image') {
      if (!isPhoto(message.data)) throw new GameError('Une photo n’est pas valide.');
      session.photoChars += message.data.length;
      if (session.photoChars > MAX_PHOTOS_CHARS) throw new GameError('Ce quiz contient trop de photos.');
      session.photos.push(await saveImage(store, message.data));
      return;
    }
    if (message.type === 'create') {
      return send(ws, { type: 'session', ...(await game.create(message.quiz, session.photos)) });
    }
    if (message.type === 'join') return send(ws, { type: 'session', ...(await game.join(message, session.photos.at(-1))) });
    if (message.type === 'resume') {
      if (session.client) return;
      const client = await game.authenticate(message);
      if (ws.readyState !== ws.OPEN) return;
      session.client = client;
      const room = openRoom(client.pin);
      room.clients.set(ws, client);
      await room.ready;
      send(ws, game.view(await game.snapshot(client.pin), client));
      session.ready = true;
      return;
    }

    const { client } = session;
    if (!client) throw new GameError('Session absente.', 'session');
    if (client.role === 'host') {
      if (message.type === 'advance') return game.advance(client.pin, message.from);
      if (message.type === 'kick') return game.remove(client.pin, message.id);
    } else {
      if (message.type === 'answer') {
        return send(ws, { type: 'answered', ...(await game.answer(client.pin, client.id, message)) });
      }
      if (message.type === 'leave') return game.remove(client.pin, client.id);
    }
  }

  wss.on('connection', (ws) => {
    const session: Session = { client: null, ready: false, photos: [], photoChars: 0 };
    let queue = Promise.resolve();
    let alive = true;
    let windowStart = Date.now();
    let received = 0;

    const ping = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, PING_MS);

    ws.on('pong', () => { alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('message', (data) => {
      if (Date.now() - windowStart > 10_000) {
        windowStart = Date.now();
        received = 0;
      }
      queue = queue.then(async () => {
        try {
          let message: Untrusted<ClientMessage> | null | undefined;
          try {
            message = JSON.parse(data.toString());
          } catch { /* signalé plus bas */ }
          if (message?.type !== 'image' && ++received > MAX_MESSAGES) return ws.close(1008);
          if (!message || typeof message !== 'object') throw new GameError('Message illisible.');
          await handle(ws, session, message);
        } catch (error) {
          const known = error instanceof GameError;
          if (!known) console.error(error);
          send(ws, {
            type: 'error',
            code: known ? error.code : 'server',
            message: known ? error.message : 'Le serveur a rencontré un problème, réessayez.',
          });
          // Échec de reprise : on ferme pour que le navigateur retente proprement.
          if (!known && !session.ready) ws.close(1011);
        }
      });
    });
    ws.on('close', () => {
      clearInterval(ping);
      if (session.client) {
        leaveRoom(ws, session.client.pin).catch((error: unknown) => console.error('Départ :', reason(error)));
      }
    });
  });
}
