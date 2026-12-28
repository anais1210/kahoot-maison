// Règles communes au navigateur et au serveur.
export interface Question {
  text: string;
  choices: string[];
  /** Positions des bonnes réponses dans `choices`. */
  correct: number[];
  image: string;
  duration: number;
  points: number;
}

export interface Quiz {
  title: string;
  questions: Question[];
}

export type ParseResult = { quiz: Quiz; error?: undefined } | { quiz?: undefined; error: string };

export const LIMITS = { title: 80, question: 200, choice: 90, questions: 50, name: 16, players: 200 };
export const DURATIONS = [5, 10, 20, 30, 45, 60, 90, 120];
export const POINTS = [1, 2, 0];
export const AVATARS = ['🦊', '🐸', '🐙', '🦉', '🐝', '🦄', '🐢', '🐧', '🦖', '🐌', '🦀', '🐨'];
/** Marge laissée aux réponses parties à temps mais ralenties par le réseau. */
export const GRACE_MS = 600;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** Renvoie { quiz } nettoyé, ou { error } avec un message affichable. */
export function parseQuiz(input: unknown): ParseResult {
  const source = isRecord(input) ? input : {};
  const title = text(source.title);
  if (!title) return { error: 'Donnez un titre au quiz.' };
  if (title.length > LIMITS.title) return { error: 'Le titre est trop long.' };
  if (!Array.isArray(source.questions) || !source.questions.length) {
    return { error: 'Ajoutez au moins une question.' };
  }
  if (source.questions.length > LIMITS.questions) {
    return { error: `Un quiz contient ${LIMITS.questions} questions au maximum.` };
  }

  const questions: Question[] = [];
  for (const [i, item] of source.questions.entries()) {
    const raw: Record<string, unknown> = isRecord(item) ? item : {};
    const fail = (message: string) => ({ error: `Question ${i + 1} : ${message}` });
    const label = text(raw.text);
    if (!label) return fail('écrivez l’énoncé.');
    if (label.length > LIMITS.question) return fail('l’énoncé est trop long.');

    const rawChoices: unknown[] = Array.isArray(raw.choices) ? raw.choices.slice(0, 4) : [];
    const choices: string[] = [];
    const correct: number[] = [];
    rawChoices.forEach((choice, index) => {
      const value = text(choice);
      if (!value) return;
      if (Array.isArray(raw.correct) && raw.correct.includes(index)) correct.push(choices.length);
      choices.push(value);
    });
    if (choices.length < 2) return fail('il faut au moins deux réponses.');
    if (choices.some((c) => c.length > LIMITS.choice)) return fail('une réponse est trop longue.');
    if (!correct.length) return fail('cochez au moins une bonne réponse.');

    const image = text(raw.image);
    if (image && (!/^https:\/\//i.test(image) || image.length > 1000)) {
      return fail('l’adresse de l’image doit commencer par https://');
    }
    questions.push({
      text: label,
      choices,
      correct,
      image,
      duration: DURATIONS.find((d) => d === raw.duration) ?? 20,
      points: POINTS.find((p) => p === raw.points) ?? 1,
    });
  }
  return { quiz: { title, questions } };
}
