import { randomInt, randomUUID } from 'node:crypto';
import { AVATARS, GRACE_MS, LIMITS, parseQuiz } from '../shared/quiz.js';

export const READY_MS = 4000; // temps de lecture avant l'ouverture des réponses

/** Erreur dont le message peut être montré au joueur. */
export class GameError extends Error {
  constructor(message, code = 'invalid') {
    super(message);
    this.code = code;
  }
}

const keys = (pin) => ({
  state: `${pin}:state`, // { phase, index, startsAt, endsAt }
  meta: `${pin}:meta`, // { token, quiz }, ne change jamais
  players: `${pin}:players`,
  names: `${pin}:names`,
  answers: (index) => `${pin}:answers:${index}`,
  results: (index) => `${pin}:results:${index}`,
});

export function scoreAnswer(question, answer, previous) {
  const correct = Boolean(answer) && question.correct.includes(answer.choice);
  const streak = correct ? (previous?.streak ?? 0) + 1 : 0;
  let gained = 0;
  if (correct && question.points) {
    const elapsed = Math.min(1, answer.elapsed / (question.duration * 1000));
    gained = Math.round(1000 * (1 - elapsed / 2)) * question.points + 100 * Math.min(streak - 1, 5);
  }
  return { choice: answer?.choice ?? null, correct, streak, gained, score: (previous?.score ?? 0) + gained };
}

export class GameService {
  constructor(store, now = Date.now) {
    this.store = store;
    this.now = now;
  }

  async #json(key) {
    const raw = await this.store.get(key);
    return raw ? JSON.parse(raw) : null;
  }

  async create(input) {
    const { quiz, error } = parseQuiz(input);
    if (error) throw new GameError(error);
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

  async join({ pin, name, avatar }) {
    const cleanPin = String(pin ?? '').replace(/\D/g, '');
    const cleanName = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
    if (!cleanName) throw new GameError('Choisissez un pseudo.');
    if (cleanName.length > LIMITS.name) throw new GameError(`${LIMITS.name} caractères maximum pour le pseudo.`);

    const k = keys(cleanPin);
    const state = await this.#json(k.state);
    if (!state) throw new GameError('Aucune partie ne correspond à ce code.');
    if (state.phase === 'final') throw new GameError('Cette partie est terminée.');
    if ((await this.store.hlen(k.players)) >= LIMITS.players) throw new GameError('La partie est complète.');

    const id = randomUUID();
    if (!(await this.store.hsetnx(k.names, cleanName.toLowerCase(), id))) {
      throw new GameError('Ce pseudo est déjà pris.');
    }
    const token = randomUUID();
    const player = { name: cleanName, avatar: AVATARS.includes(avatar) ? avatar : AVATARS[0], token };
    await this.store.hsetnx(k.players, id, JSON.stringify(player));
    await this.#publish(cleanPin, { type: 'players' });
    return { pin: cleanPin, id, token };
  }

  async authenticate({ role, pin, id, token }) {
    const lost = new GameError('Cette partie n’existe plus.', 'session');
    if (typeof pin !== 'string' || !/^\d{6}$/.test(pin) || typeof token !== 'string') throw lost;
    if (role === 'host') {
      if ((await this.#json(keys(pin).meta))?.token !== token) throw lost;
      return { role, pin };
    }
    if (typeof id !== 'string') throw lost;
    const raw = await this.store.hget(keys(pin).players, id);
    if (!raw || JSON.parse(raw).token !== token) throw lost;
    return { role: 'player', pin, id };
  }

  /** Passe à l'étape suivante. `from` évite qu'un double clic saute une étape. */
  async advance(pin, from) {
    const k = keys(pin);
    const raw = await this.store.get(k.state);
    if (!raw) throw new GameError('Cette partie n’existe plus.', 'session');
    const state = JSON.parse(raw);
    if (state.phase !== from?.phase || state.index !== from?.index) return;

    const { quiz } = await this.#json(k.meta);
    const isLast = state.index === quiz.questions.length - 1;
    let next;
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

  async #computeResults(pin, quiz, { index }) {
    const k = keys(pin);
    const [players, answers, previous] = await Promise.all([
      this.store.hgetall(k.players),
      this.store.hgetall(k.answers(index)),
      index > 0 ? this.#json(k.results(index - 1)) : null,
    ]);
    const results = {};
    for (const id of Object.keys(players)) {
      const answer = answers[id] ? JSON.parse(answers[id]) : null;
      results[id] = scoreAnswer(quiz.questions[index], answer, previous?.[id]);
    }
    await this.store.setnx(k.results(index), JSON.stringify(results));
  }

  async answer(pin, id, { index, choice }) {
    const k = keys(pin);
    const now = this.now();
    const [state, meta] = await Promise.all([this.#json(k.state), this.#json(k.meta)]);
    if (state?.phase !== 'question' || state.index !== index) throw new GameError('Trop tard !', 'late');
    if (now < state.startsAt || now > state.endsAt + GRACE_MS) throw new GameError('Trop tard !', 'late');
    if (!Number.isInteger(choice) || !meta.quiz.questions[index].choices[choice]) {
      throw new GameError('Réponse inconnue.');
    }

    const value = JSON.stringify({ choice, elapsed: now - state.startsAt });
    const added = await this.store.hsetnx(k.answers(index), id, value);
    const saved = added ? choice : JSON.parse(await this.store.hget(k.answers(index), id)).choice;
    if (added) {
      const [answered, total] = await Promise.all([
        this.store.hlen(k.answers(index)),
        this.store.hlen(k.players),
      ]);
      await this.#publish(pin, { type: 'answers', index, answered });
      if (answered >= total) await this.advance(pin, state);
    }
    return { index, choice: saved };
  }

  async remove(pin, id) {
    const k = keys(pin);
    const raw = typeof id === 'string' ? await this.store.hget(k.players, id) : null;
    if (!raw) return;
    const state = await this.#json(k.state);
    await this.store.hdel(k.players, id);
    await this.store.hdel(k.names, JSON.parse(raw).name.toLowerCase());
    if (state?.phase === 'question') await this.store.hdel(k.answers(state.index), id);
    await this.#publish(pin, { type: 'removed', id });
  }

  #publish(pin, event) {
    return this.store.publish(pin, JSON.stringify(event));
  }

  /** Charge une seule fois de quoi construire la vue de tous les participants. */
  async snapshot(pin) {
    const k = keys(pin);
    const [state, meta, rawPlayers] = await Promise.all([
      this.#json(k.state),
      this.#json(k.meta),
      this.store.hgetall(k.players),
    ]);
    if (!state || !meta) throw new GameError('Cette partie n’existe plus.', 'session');
    const inQuestion = state.phase === 'question';
    const resultsIndex = inQuestion ? state.index - 1 : state.index;
    const [answers, results] = await Promise.all([
      inQuestion ? this.store.hgetall(k.answers(state.index)) : {},
      resultsIndex >= 0 ? this.#json(k.results(resultsIndex)) : null,
    ]);

    const ranking = Object.entries(rawPlayers)
      .map(([id, raw]) => {
        const { name, avatar } = JSON.parse(raw);
        const result = results?.[id];
        return { id, name, avatar, score: result?.score ?? 0, gained: result?.gained ?? 0 };
      })
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'fr'));
    ranking.forEach((player, i) => {
      const tied = i > 0 && ranking[i - 1].score === player.score;
      player.rank = tied ? ranking[i - 1].rank : i + 1;
    });
    return { pin, state, quiz: meta.quiz, answers, results, ranking };
  }

  view({ pin, state, quiz, answers, results, ranking }, { role, id }) {
    const question = quiz.questions[state.index];
    const revealed = state.phase === 'reveal';
    const view = {
      type: 'state',
      role,
      pin,
      now: this.now(),
      title: quiz.title,
      total: quiz.questions.length,
      playerCount: ranking.length,
      ...state,
    };
    if (question && (state.phase === 'question' || revealed)) {
      // Les bonnes réponses ne quittent jamais le serveur avant la correction.
      const { correct, ...visible } = question;
      view.question = visible;
      if (revealed) view.correct = correct;
    }

    if (role === 'host') {
      view.players = ranking;
      view.answered = Object.keys(answers).length;
      if (revealed) {
        view.counts = question.choices.map(
          (_, choice) => Object.values(results ?? {}).filter((r) => r.choice === choice).length,
        );
      }
    } else {
      view.me = ranking.find((player) => player.id === id);
      if (state.phase === 'question') view.choice = answers[id] ? JSON.parse(answers[id]).choice : null;
      else view.result = results?.[id] ?? null;
    }
    return view;
  }
}
