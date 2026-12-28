import { useCallback, useEffect, useRef, useState } from 'react';

const url = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws`;

/** Envoie une demande unique (créer ou rejoindre) et attend la session. */
export function request(message) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url());
    const fail = (text) => {
      clearTimeout(timer);
      reject(new Error(text));
      socket.close();
    };
    const timer = setTimeout(() => fail('Le serveur ne répond pas, réessayez.'), 15_000);
    socket.onopen = () => socket.send(JSON.stringify(message));
    socket.onclose = () => fail('Connexion au serveur impossible, réessayez.');
    socket.onmessage = (event) => {
      const { type, ...data } = JSON.parse(event.data);
      if (type === 'error') return fail(data.message);
      if (type === 'session') {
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
export function useGame(role, session, onLost) {
  const [view, setView] = useState(null);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState('');
  const socketRef = useRef(null);
  const lostRef = useRef(onLost);
  lostRef.current = onLost;

  useEffect(() => {
    if (!session) return;
    let stopped = false;
    let timer;
    let failures = 0;

    function connect() {
      const socket = new WebSocket(url());
      socketRef.current = socket;
      socket.onopen = () => socket.send(JSON.stringify({ ...session, type: 'resume', role }));
      socket.onmessage = (event) => {
        const message = JSON.parse(event.data);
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
          setView((v) => (v?.index === message.index ? { ...v, answered: Math.max(v.answered, message.answered) } : v));
        } else if (message.type === 'answered') {
          setView((v) => (v?.phase === 'question' && v.index === message.index ? { ...v, choice: message.choice } : v));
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

  const send = useCallback((message) => {
    const socket = socketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) return false;
    setError('');
    socket.send(JSON.stringify(message));
    return true;
  }, []);

  return { view, online, error, send };
}

/** Heure du serveur, rafraîchie dix fois par seconde pendant une question. */
export function useServerNow(view) {
  const [, tick] = useState(0);
  const running = view?.phase === 'question';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(timer);
  }, [running]);
  return Date.now() + (view?.offset ?? 0);
}
