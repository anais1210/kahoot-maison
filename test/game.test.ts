import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import type { HostSession, HostView, Phase, PlayerSession, PlayerView, RankedPlayer, Role } from '../shared/protocol.js';
import { WebSocket, WebSocketServer } from 'ws';
import { attachGameServer } from '../server/connection.js';
import { scoreAnswer } from '../server/game.js';
import { serveImage } from '../server/images.js';
import { MemoryStore, RedisStore, createStore } from '../server/store.js';
import { parseQuiz } from '../shared/quiz.js';
import { gapOf } from '../shared/ranking.js';
import { readText } from '../src/textImport.js';

const quiz = {
  title: 'Test',
  questions: [
    { text: 'Un ?', choices: ['a', 'b'], correct: [1], duration: 5, points: 1 },
    { text: 'Deux ?', choices: ['a', 'b', 'c'], correct: [0, 2], duration: 5, points: 2 },
  ],
};

// Deux serveurs sur un même stockage, comme deux instances Vercel.
const url = process.env.TEST_REDIS_URL;
const shared = new MemoryStore();
const stores = url ? [new RedisStore(url), new RedisStore(url)] : [shared, shared];
const servers: http.Server[] = [];
const sockets: WebSocketServer[] = [];

/** Vue large d'un message reçu : les assertions vérifient les champs présents. */
type Received = Omit<HostView, 'type' | 'role' | 'phase'> & Omit<PlayerView, 'type' | 'role' | 'phase' | 'me' | 'result'> & {
  type: string; phase: Phase; code: string; message: string; id: string; token: string;
  startsAt: number; correct?: number[]; question: { correct?: number[] };
  me: NonNullable<PlayerView['me']>; result: NonNullable<PlayerView['result']>;
};
type Match = (message: Received) => boolean;

before(async () => {
  for (const store of stores) {
    const server = http.createServer((req, res) => void serveImage(store, req, res));
    const wss = new WebSocketServer({ server });
    attachGameServer(wss, store);
    sockets.push(wss);
    await new Promise<void>((resolve) => server.listen(0, () => resolve()));
    servers.push(server);
  }
});
after(() => {
  for (const wss of sockets) for (const ws of wss.clients) ws.terminate();
  for (const server of servers) server.close();
  for (const store of stores) store.close();
});

async function open(instance: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${(servers[instance].address() as AddressInfo).port}`);
  const messages: Received[] = [];
  const waiting = new Set<() => void>();
  ws.on('message', (data) => {
    messages.push(JSON.parse(data.toString()) as Received);
    for (const check of waiting) check();
  });
  await new Promise<void>((resolve, reject) => ws.once('open', () => resolve()).once('error', reject));
  return {
    ws,
    messages,
    send: (message: object) => ws.send(JSON.stringify(message)),
    next: (match: Match) => new Promise<Received>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Rien reçu : ${JSON.stringify(messages.at(-1))}`)), 12_000);
      const check = () => {
        const index = messages.findIndex(match);
        if (index === -1) return;
        clearTimeout(timer);
        waiting.delete(check);
        resolve(messages.splice(0, index + 1).at(-1)!);
      };
      waiting.add(check);
      check();
    }),
  };
}

async function ask(instance: number, message: object) {
  const client = await open(instance);
  client.send(message);
  const reply = await client.next(() => true);
  client.ws.close();
  return reply;
}
async function resume(instance: number, role: Role, session: HostSession | PlayerSession) {
  const client = await open(instance);
  client.send({ ...session, type: 'resume', role });
  return client;
}
const phase = (name: Phase, index?: number): Match => (m) => m.type === 'state' && m.phase === name && (index === undefined || m.index === index);

test('une partie complète répartie sur deux instances', { timeout: 60_000 }, async () => {
  const hostSession = await ask(0, { type: 'create', quiz });
  const { pin } = hostSession;
  const host = await resume(0, 'host', hostSession);
  const lobby = await host.next(phase('lobby'));
  host.send({ type: 'advance', from: lobby });
  assert.match((await host.next((m) => m.type === 'error')).message, /au moins un joueur/);

  const anaSession = await ask(1, { type: 'join', pin, name: 'Ana', avatar: '🐸' });
  const boSession = await ask(0, { type: 'join', pin, name: 'Bo' });
  assert.match((await ask(1, { type: 'join', pin, name: ' ana ' })).message, /déjà pris/);
  assert.equal((await ask(1, { ...anaSession, type: 'resume', role: 'host' })).code, 'session');
  let ana = await resume(1, 'player', anaSession);
  const bo = await resume(0, 'player', boSession);
  await host.next((m) => m.players?.length === 2);

  // Un double clic ne doit pas sauter d'étape.
  host.send({ type: 'advance', from: lobby });
  host.send({ type: 'advance', from: lobby });
  const question = await ana.next(phase('question', 0));
  assert.equal(question.correct, undefined);
  assert.equal(question.question.correct, undefined);
  ana.send({ type: 'answer', index: 0, choice: 1 });
  assert.equal((await ana.next((m) => m.type === 'error')).code, 'late');

  await new Promise((resolve) => setTimeout(resolve, question.startsAt - question.now + 50));
  ana.send({ type: 'answer', index: 0, choice: 1 });
  await ana.next((m) => m.type === 'answered');
  ana.send({ type: 'answer', index: 0, choice: 0 });
  assert.equal((await ana.next((m) => m.type === 'answered')).choice, 1, 'la première réponse compte');

  // Coupure puis reprise sur l'autre instance.
  ana.ws.close();
  ana = await resume(0, 'player', anaSession);
  assert.equal((await ana.next(phase('question', 0))).choice, 1);

  bo.send({ type: 'answer', index: 0, choice: 0 });
  const reveal = await host.next(phase('reveal', 0));
  assert.deepEqual(reveal.counts, [1, 1]);
  assert.deepEqual(reveal.correct, [1]);
  assert.equal((await bo.next(phase('reveal', 0))).result.correct, false);
  const { result } = await ana.next(phase('reveal', 0));
  assert.ok(result.gained > 900 && result.gained <= 1000);

  host.send({ type: 'advance', from: reveal });
  const board = await host.next(phase('leaderboard', 0));
  assert.equal(board.players[0].name, 'Ana');
  host.send({ type: 'advance', from: board });
  const second = await bo.next(phase('question', 1));
  host.send({ type: 'kick', id: anaSession.id });
  assert.equal((await ana.next((m) => m.type === 'error')).code, 'session');
  await new Promise((resolve) => setTimeout(resolve, second.startsAt - second.now + 50));
  bo.send({ type: 'answer', index: 1, choice: 2 });
  const last = await host.next(phase('reveal', 1));
  host.send({ type: 'advance', from: last });
  const final = await host.next(phase('final'));
  assert.equal(final.players.length, 1);
  assert.ok(final.players[0].score > 1800);
  assert.equal((await bo.next(phase('final'))).me.rank, 1);
});

test('messages invalides et code inconnu', async () => {
  assert.match((await ask(0, { type: 'join', pin: '000000', name: 'X' })).message, /Aucune partie/);
  assert.equal((await ask(0, { type: 'create', quiz: null })).type, 'error');
  const client = await open(0);
  client.ws.send('{{');
  assert.match((await client.next(() => true)).message, /illisible/);
  client.ws.close();
});

test('le score baisse avec le temps et récompense les séries', () => {
  const question = { correct: [0], duration: 10, points: 1 };
  assert.equal(scoreAnswer(question, { choice: 0, elapsed: 0 }).gained, 1000);
  assert.equal(scoreAnswer(question, { choice: 0, elapsed: 10_000 }).gained, 500);
  assert.equal(scoreAnswer(question, { choice: 0, elapsed: 0 }, { score: 50, streak: 1 }).score, 1150);
  assert.equal(scoreAnswer(question, null, { score: 50, streak: 3 }).streak, 0);
});

test('parseQuiz retire les réponses vides sans décaler les bonnes', () => {
  const parsed = parseQuiz({ title: 'T', questions: [{ text: 'Q', choices: ['', 'x', '', 'y'], correct: [3] }] });
  assert.deepEqual(parsed.quiz?.questions[0].choices, ['x', 'y']);
  assert.deepEqual(parsed.quiz?.questions[0].correct, [1]);
  assert.ok(parseQuiz({ title: 'T', questions: [{ text: 'Q', choices: ['x', 'y'], correct: [] }] }).error);
});

test('sur Vercel, Redis est obligatoire', () => {
  assert.equal(createStore({ VERCEL: '1' }), null);
});

test('les photos envoyées sont servies par une autre instance', async () => {
  const bytes = Buffer.from('fausse photo');
  const data = `data:image/jpeg;base64,${bytes.toString('base64')}`;
  const question = { text: 'Q', choices: ['', 'b'], choiceImages: ['photo:0', ''], correct: [0] };
  const client = await open(0);
  client.send({ type: 'image', data });
  client.send({ type: 'create', quiz: { title: 'T', questions: [question] } });
  const host = await client.next((m) => m.type === 'session');
  client.ws.close();
  const player = await ask(0, { type: 'join', pin: host.pin, name: 'Ana' });
  const screen = await resume(1, 'host', host);
  screen.send({ type: 'advance', from: await screen.next(phase('lobby')) });
  const view = await screen.next(phase('question'));
  const address = (view.question as { choiceImages?: string[] }).choiceImages![0];
  screen.ws.close();
  assert.ok(player.id);

  const base = `http://127.0.0.1:${(servers[1].address() as AddressInfo).port}`;
  const response = await fetch(base + address);
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.equal((await fetch(`${base}/api/ws?image=${'0'.repeat(36)}`)).status, 404);

  assert.match((await ask(0, { type: 'image', data: 'data:image/svg+xml;base64,AAAA' })).message, /pas valide/);
  assert.match((await ask(0, { type: 'create', quiz: { title: 'T', questions: [question] } })).message, /pas été reçue/);
});

test('un joueur peut utiliser sa photo', async () => {
  const session = await ask(0, { type: 'create', quiz });
  const client = await open(0);
  client.send({ type: 'image', data: 'data:image/jpeg;base64,AAAA' });
  client.send({ type: 'join', pin: session.pin, name: 'Ana', avatar: '' });
  await client.next((m) => m.type === 'session');
  client.ws.close();
  await ask(0, { type: 'join', pin: session.pin, name: 'Bo', avatar: 'https://exemple.fr/pistage.jpg' });
  const host = await resume(1, 'host', session);
  const { players } = await host.next(phase('lobby'));
  host.ws.close();
  assert.match(players[0].avatar, /^\/api\/ws\?image=[0-9a-f-]{36}$/);
  assert.equal(players[1].avatar, '🦊', 'une adresse externe est refusée');
});

test('import de questions collées', () => {
  const read = (source: string) => readText(source).map((q) => [q.text, q.choices, q.correct, q.problem === '']);
  assert.deepEqual(read('1. Capitale ?\r\nMilan\r\n* Rome\r\n\r\n\r\nPremiers ?\n- *2\n- 4\n* - 5\nc) 7 ✅\n'), [
    ['Capitale ?', ['Milan', 'Rome'], [1], true],
    ['Premiers ?', ['2', '4', '5', '7'], [0, 2, 3], true],
  ]);
  assert.deepEqual(read('Un ?\ta\t*b\nDeux ?\t*c\td\t\t'), [
    ['Un ?', ['a', 'b'], [1], true],
    ['Deux ?', ['c', 'd'], [0], true],
  ]);
  const [bon, sansEtoile, tropLong, seule] = readText('A ?\n*a\nb\n\nB ?\na\nb\n\nC ?\n*a\nb\nc\nd\ne\n\nD ?');
  assert.equal(bon.problem, '');
  assert.match(sansEtoile.problem, /étoile/);
  assert.match(tropLong.problem, /4 réponses/);
  assert.match(seule.problem, /deux réponses/);
  assert.deepEqual(readText(''), []);
});

test('écart avec le joueur voisin au classement', () => {
  const ranking = [['Ana', 900, 1], ['Bo', 700, 2], ['Cy', 700, 2], ['Di', 0, 4], ['Ed', 0, 4]]
    .map(([name, score, rank]) => ({ id: String(name), name, score, rank, avatar: '', gained: 0 }) as RankedPlayer);
  assert.deepEqual(gapOf(ranking, 0), { name: 'Bo', rank: 2, points: 200, position: 'ahead' });
  assert.deepEqual(gapOf(ranking, 1), { name: 'Ana', rank: 1, points: 200, position: 'behind' });
  assert.equal(gapOf(ranking, 2)?.position, 'tied');
  assert.equal(gapOf(ranking, 3)?.points, 700);
  assert.equal(gapOf(ranking, 4), null, 'pas d’égalité affichée à zéro point');
  assert.equal(gapOf(ranking.slice(0, 1), 0), null);
});
