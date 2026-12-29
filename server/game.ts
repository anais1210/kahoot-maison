import { randomInt, randomUUID } from 'node:crypto';
import type {
  AnswerResult, BaseView, ErrorCode, GameView, HostSession, Phase, PhaseView, PlayerSession, RankedPlayer, Step,
} from '../shared/protocol.js';
import { AVATARS, GRACE_MS, LIMITS, PHOTO_REF, parseQuiz, type Question, type Quiz } from '../shared/quiz.js';
import { gapOf } from '../shared/ranking.js';
import type { Store } from './store.js';

export const READY_MS = 4000; // temps de lecture avant l'ouverture des réponses

type State =
  | { phase: Exclude<Phase, 'question'>; index: number }
  | { phase: 'question'; index: number; startsAt: number; endsAt: number };
interface Meta { token: string; quiz: Quiz }
interface StoredPlayer { name: string; avatar: string; token: string }
interface StoredAnswer { choice: number; elapsed: number }
type Results = Record<string, AnswerResult>;

export type Client = { role: 'host'; pin: string; id?: undefined } | { role: 'player'; pin: string; id: string };

/** Événements diffusés entre les instances. */
export type GameEvent =
  | { type: 'state' }
  | { type: 'players' }
  | { type: 'removed'; id: string }
  | { type: 'answers'; index: number; answered: number };

export interface Snapshot {
  pin: string;
  state: State;
  quiz: Quiz;
  answers: Record<string, string>;
  results: Results | null;
  ranking: RankedPlayer[];
}

type Unknowns<K extends string> = Partial<Record<K, unknown>>;

/** Erreur dont le message peut être montré au joueur. */
export class GameError extends Error {
  code: ErrorCode;

  constructor(message: string, code: ErrorCode = 'invalid') {
    super(message);
    this.code = code;
  }
}

const keys = (pin: string) => ({
  state: `${pin}:state`, // { phase, index, startsAt, endsAt }
  meta: `${pin}:meta`, // { token, quiz }, ne change jamais
  players: `${pin}:players`,
  names: `${pin}:names`,
  answers: (index: number) => `${pin}:answers:${index}`,
  results: (index: number) => `${pin}:results:${index}`,
});

export function scoreAnswer(
  question: Pick<Question, 'correct' | 'duration' | 'points'>,
  answer: StoredAnswer | null,
  previous?: Pick<AnswerResult, 'score' | 'streak'>,
): AnswerResult {
  const correct = answer !== null && question.correct.includes(answer.choice);
  const streak = correct ? (previous?.streak ?? 0) + 1 : 0;
  let gained = 0;
  if (correct && question.points) {
    const elapsed = Math.min(1, answer.elapsed / (question.duration * 1000));
    gained = Math.round(1000 * (1 - elapsed / 2)) * question.points + 100 * Math.min(streak - 1, 5);
  }
  return { choice: answer?.choice ?? null, correct, streak, gained, score: (previous?.score ?? 0) + gained };
}

export class GameService {
  store: Store;
  now: () => number;

  constructor(store: Store, now: () => number = Date.now) {
    this.store = store;
    this.now = now;
  }

  async #json<T>(key: string): Promise<T | null> {
    const raw = await this.store.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  }

  /** `photos` : adresses des photos déjà enregistrées, désignées par `photo:N` dans le quiz. */
  async create(input: unknown, photos: string[] = []): Promise<HostSession> {
    const { quiz, error } = parseQuiz(input);
    if (!quiz) throw new GameError(error);
    const resolve = (image: string) => {
      const ref = PHOTO_REF.exec(image);
      if (!ref) return image;
      const address = photos[Number(ref[1])];
      if (!address) throw new GameError('Une photo n’a pas été reçue, réessayez.');
      return address;
    };
    for (const question of quiz.questions) {
      question.image = resolve(question.image);
      question.choiceImages = question.choiceImages.map(resolve);
    }
    const token = randomUUID();
    for (let attempt = 0; attempt < 10; attempt++) {
      const pin = String(randomInt(100000, 1000000));
      if (await this.store.setnx(keys(pin).meta, JSON.stringify({ token, quiz }))) {
        await this.store.setnx(keys(pin).state, JSON.stringify({ phase: 'lobby', index: -1 }));
        return { pin, token };
      }
    }
    throw new GameError('Impossible de créer la partie, réessayez.');
  }

  /** `photo` : adresse de la photo du joueur, si elle vient d'être reçue. */
  async join({ pin, name, avatar }: Unknowns<'pin' | 'name' | 'avatar'>, photo?: string): Promise<PlayerSession> {
    const cleanPin = String(pin ?? '').replace(/\D/g, '');
    const cleanName = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
    if (!cleanName) throw new GameError('Choisissez un pseudo.');
    if (cleanName.length > LIMITS.name) throw new GameError(`${LIMITS.name} caractères maximum pour le pseudo.`);

    const k = keys(cleanPin);
    const state = await this.#json<State>(k.state);
    if (!state) throw new GameError('Aucune partie ne correspond à ce code.');
    if (state.phase === 'final') throw new GameError('Cette partie est terminée.');
    if ((await this.store.hlen(k.players)) >= LIMITS.players) throw new GameError('La partie est complète.');

    const id = randomUUID();
    if (!(await this.store.hsetnx(k.names, cleanName.toLowerCase(), id))) {
      throw new GameError('Ce pseudo est déjà pris.');
    }
    const token = randomUUID();
    const player: StoredPlayer = { name: cleanName, avatar: photo ?? AVATARS.find((a) => a === avatar) ?? AVATARS[0], token };
    await this.store.hsetnx(k.players, id, JSON.stringify(player));
    await this.#publish(cleanPin, { type: 'players' });
    return { pin: cleanPin, id, token };
  }

  async authenticate({ role, pin, id, token }: Unknowns<'role' | 'pin' | 'id' | 'token'>): Promise<Client> {
    const lost = new GameError('Cette partie n’existe plus.', 'session');
    if (typeof pin !== 'string' || !/^\d{6}$/.test(pin) || typeof token !== 'string') throw lost;
    if (role === 'host') {
      if ((await this.#json<Meta>(keys(pin).meta))?.token !== token) throw lost;
      return { role, pin };
    }
    if (typeof id !== 'string') throw lost;
    const raw = await this.store.hget(keys(pin).players, id);
    if (!raw || (JSON.parse(raw) as StoredPlayer).token !== token) throw lost;
    return { role: 'player', pin, id };
  }

  /** Passe à l'étape suivante. `from` évite qu'un double clic saute une étape. */
  async advance(pin: string, from: unknown): Promise<void> {
    const k = keys(pin);
    const raw = await this.store.get(k.state);
    if (!raw) throw new GameError('Cette partie n’existe plus.', 'session');
    const state = JSON.parse(raw) as State;
    const seen = from as Partial<Step> | null | undefined;
    if (state.phase !== seen?.phase || state.index !== seen.index) return;

    const meta = await this.#json<Meta>(k.meta);
    if (!meta) throw new GameError('Cette partie n’existe plus.', 'session');
    const { quiz } = meta;
    const isLast = state.index === quiz.questions.length - 1;
    let next: State;
    if (state.phase === 'question') {
      if (this.now() < state.startsAt) return;
      await this.#computeResults(pin, quiz, state);
      next = { phase: 'reveal', index: state.index };
    } else if (state.phase === 'reveal') {
      next = { phase: isLast ? 'final' : 'leaderboard', index: state.index };
    } else if (state.phase === 'lobby' || state.phase === 'leaderboard') {
      if (state.phase === 'lobby' && !(await this.store.hlen(k.players))) {
        throw new GameError('Attendez au moins un joueur.');
      }
      const index = state.index + 1;
      const startsAt = this.now() + READY_MS;
      next = { phase: 'question', index, startsAt, endsAt: startsAt + quiz.questions[index].duration * 1000 };
    } else return;

    if (await this.store.replace(k.state, raw, JSON.stringify(next))) {
      await this.#publish(pin, { type: 'state' });
    }
  }

  async #computeResults(pin: string, quiz: Quiz, { index }: Step): Promise<void> {
    const k = keys(pin);
    const [players, answers, previous] = await Promise.all([
      this.store.hgetall(k.players),
      this.store.hgetall(k.answers(index)),
      index > 0 ? this.#json<Results>(k.results(index - 1)) : null,
    ]);
    const results: Results = {};
    for (const id of Object.keys(players)) {
      const answer = answers[id] ? (JSON.parse(answers[id]) as StoredAnswer) : null;
      results[id] = scoreAnswer(quiz.questions[index], answer, previous?.[id]);
    }
    await this.store.setnx(k.results(index), JSON.stringify(results));
  }

  async answer(pin: string, id: string, { index, choice }: Unknowns<'index' | 'choice'>): Promise<{ index: number; choice: number }> {
    const k = keys(pin);
    const now = this.now();
    const [state, meta] = await Promise.all([this.#json<State>(k.state), this.#json<Meta>(k.meta)]);
    if (!meta || state?.phase !== 'question' || state.index !== index) throw new GameError('Trop tard !', 'late');
    if (now < state.startsAt || now > state.endsAt + GRACE_MS) throw new GameError('Trop tard !', 'late');
    if (typeof choice !== 'number' || meta.quiz.questions[state.index].choices[choice] === undefined) {
      throw new GameError('Réponse inconnue.');
    }

    const answersKey = k.answers(state.index);
    const answer: StoredAnswer = { choice, elapsed: now - state.startsAt };
    const added = await this.store.hsetnx(answersKey, id, JSON.stringify(answer));
    const existing = added ? null : await this.store.hget(answersKey, id);
    const saved = existing ? (JSON.parse(existing) as StoredAnswer).choice : choice;
    if (added) {
      const [answered, total] = await Promise.all([
        this.store.hlen(answersKey),
        this.store.hlen(k.players),
      ]);
      await this.#publish(pin, { type: 'answers', index: state.index, answered });
      if (answered >= total) await this.advance(pin, state);
    }
    return { index: state.index, choice: saved };
  }

  async remove(pin: string, id: unknown): Promise<void> {
    if (typeof id !== 'string') return;
    const k = keys(pin);
    const raw = await this.store.hget(k.players, id);
    if (!raw) return;
    const state = await this.#json<State>(k.state);
    await this.store.hdel(k.players, id);
    await this.store.hdel(k.names, (JSON.parse(raw) as StoredPlayer).name.toLowerCase());
    if (state?.phase === 'question') await this.store.hdel(k.answers(state.index), id);
    await this.#publish(pin, { type: 'removed', id });
  }

  #publish(pin: string, event: GameEvent) {
    return this.store.publish(pin, JSON.stringify(event));
  }

  /** Charge une seule fois de quoi construire la vue de tous les participants. */
  async snapshot(pin: string): Promise<Snapshot> {
    const k = keys(pin);
    const [state, meta, rawPlayers] = await Promise.all([
      this.#json<State>(k.state),
      this.#json<Meta>(k.meta),
      this.store.hgetall(k.players),
    ]);
    if (!state || !meta) throw new GameError('Cette partie n’existe plus.', 'session');
    const inQuestion = state.phase === 'question';
    const resultsIndex = inQuestion ? state.index - 1 : state.index;
    const [answers, results] = await Promise.all([
      inQuestion ? this.store.hgetall(k.answers(state.index)) : {},
      resultsIndex >= 0 ? this.#json<Results>(k.results(resultsIndex)) : null,
    ]);

    const ranking = Object.entries(rawPlayers)
      .map(([id, raw]) => {
        const { name, avatar } = JSON.parse(raw) as StoredPlayer;
        const result = results?.[id];
        return { id, name, avatar, score: result?.score ?? 0, gained: result?.gained ?? 0, rank: 0 };
      })
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'fr'));
    ranking.forEach((player, i) => {
      const tied = i > 0 && ranking[i - 1].score === player.score;
      player.rank = tied ? ranking[i - 1].rank : i + 1;
    });
    return { pin, state, quiz: meta.quiz, answers, results, ranking };
  }

  view({ pin, state, quiz, answers, results, ranking }: Snapshot, client: Client): GameView {
    const base: BaseView = {
      type: 'state',
      version: process.env.VERCEL_GIT_COMMIT_SHA ?? '',
      pin,
      now: this.now(),
      title: quiz.title,
      total: quiz.questions.length,
      playerCount: ranking.length,
      index: state.index,
    };
    const phase = this.#phaseView(state, quiz);

    if (client.role === 'host') {
      const choices = phase.phase === 'reveal' ? phase.question.choices : [];
      return {
        ...base,
        ...phase,
        role: 'host',
        players: ranking,
        answered: Object.keys(answers).length,
        counts: choices.map((_, choice) => Object.values(results ?? {}).filter((r) => r.choice === choice).length),
      };
    }
    const answer = answers[client.id];
    const index = ranking.findIndex((player) => player.id === client.id);
    return {
      ...base,
      ...phase,
      role: 'player',
      me: ranking[index] ?? null,
      gap: gapOf(ranking, index),
      choice: answer ? (JSON.parse(answer) as StoredAnswer).choice : null,
      result: state.phase === 'question' ? null : (results?.[client.id] ?? null),
    };
  }

  #phaseView(state: State, quiz: Quiz): PhaseView {
    if (state.phase !== 'question' && state.phase !== 'reveal') return { phase: state.phase };
    // Les bonnes réponses ne quittent jamais le serveur avant la correction.
    const { correct, ...question } = quiz.questions[state.index];
    if (state.phase === 'question') {
      return { phase: 'question', question, startsAt: state.startsAt, endsAt: state.endsAt };
    }
    return { phase: 'reveal', question, correct };
  }
}
