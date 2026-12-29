import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientMessage, GameView, HostMessage, HostSession, HostView, PlayerMessage, PlayerSession, PlayerView, RequestMessage, ServerMessage,
} from '../shared/protocol.js';
import { isPhoto, type Quiz } from '../shared/quiz.js';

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

/** `avatar` : un emoji, ou la photo du joueur en data URL. */
export const joinGame = (message: Omit<Extract<RequestMessage, { type: 'join' }>, 'type'>) =>
  request<PlayerSession>([
    ...(isPhoto(message.avatar) ? [{ type: 'image', data: message.avatar } as const] : []),
    { type: 'join', ...message, avatar: isPhoto(message.avatar) ? '' : message.avatar },
  ], 30_000);

/** Envoie d'abord les photos une à une, puis le quiz qui les désigne par leur numéro. */
export function createGame(quiz: Quiz): Promise<HostSession> {
  const photos: RequestMessage[] = [];
  const detach = (image: string) => (isPhoto(image) ? `photo:${photos.push({ type: 'image', data: image }) - 1}` : image);
  const light: Quiz = {
    title: quiz.title,
    questions: quiz.questions.map((question) => ({
      ...question,
      image: detach(question.image),
      choiceImages: (question.choiceImages ?? []).map(detach),
    })),
  };
  return request<HostSession>([...photos, { type: 'create', quiz: light }], photos.length ? 90_000 : 15_000);
}

function request<T extends HostSession>(messages: RequestMessage[], timeout = 15_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url());
    const fail = (text: string) => {
      clearTimeout(timer);
      reject(new Error(text));
      socket.close();
    };
    const timer = setTimeout(() => fail('Le serveur ne répond pas, réessayez.'), timeout);
    socket.onopen = () => messages.forEach((message) => socket.send(JSON.stringify(message)));
    socket.onclose = () => fail('Connexion au serveur impossible, réessayez.');
    socket.onmessage = (event) => {
      const reply = parse(event);
      if (reply.type === 'error') return fail(reply.message);
      if (reply.type === 'session') {
        const { type: _, ...data } = reply;
        clearTimeout(timer);
        resolve(data as unknown as T); // le serveur répond selon la demande
        socket.close();
      }
    };
  });
}

/**
 * Page ouverte avant une mise à jour du site : on la recharge, la partie reprend où elle en était.
 * Jamais pendant une question, et une seule fois par version.
 */
function isOutdated({ version, phase }: GameView) {
  const key = 'quiz-maison:reloaded';
  if (!version || !__VERSION__ || version === __VERSION__ || phase === 'question') return false;
  if (sessionStorage.getItem(key) === version) return false;
  sessionStorage.setItem(key, version);
  return true;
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
          if (isOutdated(message)) return location.reload();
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
