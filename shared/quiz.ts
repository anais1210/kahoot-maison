// Règles communes au navigateur et au serveur.
export interface Question {
  text: string;
  choices: string[];
  /** Positions des bonnes réponses dans `choices`. */
  correct: number[];
  /** Adresse https, photo intégrée (data URL) ou chaîne vide. */
  image: string;
  /** Une photo par réponse, dans le même ordre ; chaîne vide s'il n'y en a pas. */
  choiceImages: string[];
  duration: number;
  points: number;
}

export interface Quiz {
  title: string;
  questions: Question[];
}

export type ParseResult = { quiz: Quiz; error?: undefined } | { quiz?: undefined; error: string };

export const LIMITS = { title: 80, question: 200, choice: 90, questions: 50, name: 16, players: 200 };
/** Taille maximale d'une photo encodée, soit environ 190 Ko. */
export const MAX_PHOTO_CHARS = 260_000;
export const DURATIONS = [5, 10, 20, 30, 45, 60, 90, 120];
export const POINTS = [1, 2, 0];
export const AVATARS = ['🦊', '🐸', '🐙', '🦉', '🐝', '🦄', '🐢', '🐧', '🦖', '🐌', '🦀', '🐨'];
/** Marge laissée aux réponses parties à temps mais ralenties par le réseau. */
export const GRACE_MS = 600;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

export const isPhoto = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_PHOTO_CHARS && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value);

/** `photo:3` désigne la quatrième photo envoyée avant la création de la partie. */
export const PHOTO_REF = /^photo:(\d+)$/;

/** Photos du quiz d'exemple, servies avec le site. */
const EXAMPLE_PHOTO = /^\/exemples\/[a-z0-9-]+\.jpg$/;

const image = (value: unknown): string | null => {
  if (value === undefined || value === null || value === '') return '';
  if (isPhoto(value)) return value;
  const address = text(value);
  if (EXAMPLE_PHOTO.test(address)) return address;
  if (address.length <= 1000 && (/^https:\/\//i.test(address) || PHOTO_REF.test(address))) return address;
  return null;
};

/** La mascotte d'un joueur est un emoji, ou l'adresse de sa photo. */
export const isPhotoAddress = (avatar: string) => avatar.startsWith('/api/ws?image=');

/** Texte d'une réponse, y compris quand elle se résume à une photo. */
export const choiceLabel = (question: Pick<Question, 'choices'>, index: number) =>
  question.choices[index] || `la photo ${index + 1}`;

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
    const rawImages: unknown[] = Array.isArray(raw.choiceImages) ? raw.choiceImages : [];
    const choices: string[] = [];
    const choiceImages: string[] = [];
    let badImage = false;
    const correct: number[] = [];
    rawChoices.forEach((choice, index) => {
      const value = text(choice);
      const photo = image(rawImages[index]);
      if (photo === null) badImage = true;
      if (!value && !photo) return;
      if (Array.isArray(raw.correct) && raw.correct.includes(index)) correct.push(choices.length);
      choices.push(value);
      choiceImages.push(photo ?? '');
    });
    if (choices.length < 2) return fail('il faut au moins deux réponses.');
    if (choices.some((c) => c.length > LIMITS.choice)) return fail('une réponse est trop longue.');
    if (!correct.length) return fail('cochez au moins une bonne réponse.');

    const picture = image(raw.image);
    if (picture === null || badImage) return fail('une photo n’est pas valide, ajoutez-la à nouveau.');
    questions.push({
      text: label,
      choices,
      correct,
      image: picture,
      choiceImages,
      duration: DURATIONS.find((d) => d === raw.duration) ?? 20,
      points: POINTS.find((p) => p === raw.points) ?? 1,
    });
  }
  return { quiz: { title, questions } };
}
