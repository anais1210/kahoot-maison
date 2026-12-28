import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientMessage, GameView, HostMessage, HostSession, HostView, PlayerMessage, PlayerSession, PlayerView, RequestMessage, ServerMessage,
} from '../shared/protocol.js';

/** Types propres à chaque rôle : session, vue reçue, messages autorisés. */
interface Roles {
  host: { session: HostSession; view: HostView; message: HostMessage };
  player: { session: PlayerSession; view: PlayerView; message: PlayerMessage };
}
/** `offset` : écart entre l'horloge du serveur et celle du navigateur. */
export type Live<V extends GameView> = V & { offset: number };
export type LiveHost = Live<HostView>;
export type LivePlayer = Live<PlayerView>;
export type Send<R extends keyof Roles> = (message: Roles[R]['message']) => boolean;

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const parse = (event: MessageEvent<string>) => JSON.parse(event.data) as ServerMessage;

const url = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws`;

/** Envoie une demande unique (créer ou rejoindre) et attend la session. */
export function request(message: Extract<RequestMessage, { type: 'create' }>): Promise<HostSession>;
export function request(message: Extract<RequestMessage, { type: 'join' }>): Promise<PlayerSession>;
export function request(message: RequestMessage): Promise<HostSession | PlayerSession> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url());
    const fail = (text: string) => {
      clearTimeout(timer);
      reject(new Error(text));
      socket.close();
    };
    const timer = setTimeout(() => fail('Le serveur ne répond pas, réessayez.'), 15_000);
    socket.onopen = () => socket.send(JSON.stringify(message));
    socket.onclose = () => fail('Connexion au serveur impossible, réessayez.');
    socket.onmessage = (event) => {
      const reply = parse(event);
      if (reply.type === 'error') return fail(reply.message);
      if (reply.type === 'session') {
        const { type: _, ...data } = reply;
        clearTimeout(timer);
        resolve(data);
        socket.close();
      }
    };
  });
}

/**
 * Suit une partie en direct. Vercel coupe chaque connexion au bout de 5 minutes :
 * on se reconnecte aussitôt et le serveur renvoie l'état complet.
 */
export function useGame<R extends keyof Roles>(role: R, session: Roles[R]['session'] | null, onLost: (message: string) => void) {
  const [view, setView] = useState<Live<GameView> | null>(null);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState('');
  const socketRef = useRef<WebSocket | null>(null);
  const lostRef = useRef(onLost);
  lostRef.current = onLost;

  useEffect(() => {
    if (!session) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;

    function connect() {
      const socket = new WebSocket(url());
      socketRef.current = socket;
      socket.onopen = () => socket.send(JSON.stringify({ ...session!, type: 'resume', role } satisfies ClientMessage));
      socket.onmessage = (event) => {
        const message = parse(event);
        if (message.type === 'state') {
          failures = 0;
          setOnline(true);
          setError('');
          setView({ ...message, offset: message.now - Date.now() });
          // Partie finie côté joueur : inutile de garder une connexion ouverte.
          if (message.phase === 'final' && role === 'player') {
            stopped = true;
            socket.close();
          }
        } else if (message.type === 'answers') {
          setView((v) => (v?.role === 'host' && v.index === message.index ? { ...v, answered: Math.max(v.answered, message.answered) } : v));
        } else if (message.type === 'answered') {
          setView((v) => (v?.role === 'player' && v.phase === 'question' && v.index === message.index ? { ...v, choice: message.choice } : v));
        } else if (message.type === 'error') {
          if (message.code === 'session' || message.code === 'config') {
            stopped = true;
            socket.close();
            lostRef.current(message.message);
          } else setError(message.message);
        }
      };
      socket.onclose = () => {
        if (stopped) return;
        setOnline(false);
        const delay = failures === 0 ? 100 : Math.min(500 * 2 ** failures, 8000);
        failures++;
        timer = setTimeout(connect, delay + Math.random() * 300);
      };
    }

    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socketRef.current?.close();
    };
  }, [role, session]);

  const send: Send<R> = useCallback((message) => {
    const socket = socketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) return false;
    setError('');
    socket.send(JSON.stringify(message));
    return true;
  }, []);

  // Le serveur renvoie toujours la vue du rôle demandé.
  return { view: view as Live<Roles[R]['view']> | null, online, error, send };
}

/** Heure du serveur, rafraîchie dix fois par seconde pendant une question. */
export function useServerNow(view: Live<GameView>) {
  const [, tick] = useState(0);
  const running = view.phase === 'question';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(timer);
  }, [running]);
  return Date.now() + view.offset;
}
