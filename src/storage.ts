import type { HostSession, PlayerSession } from '../shared/protocol.js';
import { parseQuiz, type Question, type Quiz } from '../shared/quiz.js';

export interface SavedQuiz extends Quiz { id: string }

const read = <T,>(storage: Storage, key: string, fallback: T): T => {
  try {
    return (JSON.parse(storage.getItem(key) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
};
const slot = <T,>(storage: Storage, key: string) => ({
  get: () => read<T | null>(storage, key, null),
  set: (value: T) => storage.setItem(key, JSON.stringify(value)),
  clear: () => storage.removeItem(key),
});

// L'animateur retrouve sa partie même après avoir fermé l'onglet ; côté joueur,
// chaque onglet a sa propre session.
export const hostSession = slot<HostSession>(localStorage, 'quiz-maison:host');
export const playerSession = slot<PlayerSession>(sessionStorage, 'quiz-maison:player');

const QUIZZES = 'quiz-maison:quizzes';
const newId = () => Math.random().toString(36).slice(2, 10);

const q = (text: string, choices: string[], correct: number[], extra?: Partial<Question>): Question => ({
  text, choices, correct, image: '', duration: 20, points: 1, ...extra,
});
const SAMPLE: SavedQuiz = {
  id: 'exemple',
  title: 'Culture générale : l’échauffement',
  questions: [
    q('Quelle est la capitale de l’Australie ?', ['Sydney', 'Melbourne', 'Canberra', 'Perth'], [2]),
    q('Le homard a le sang bleu.', ['Vrai', 'Faux'], [0], { duration: 10 }),
    q('Lesquels de ces nombres sont premiers ? Une seule bonne réponse suffit.', ['21', '23', '27', '29'], [1, 3]),
    q('Qui a peint « La Jeune Fille à la perle » ?', ['Rembrandt', 'Vermeer', 'Monet', 'Van Gogh'], [1]),
    q('Combien de cœurs possède une pieuvre ?', ['Un', 'Deux', 'Trois', 'Huit'], [2], { points: 2 }),
  ],
};

export const listQuizzes = () => read(localStorage, QUIZZES, [SAMPLE]);
export const getQuiz = (id: string) => listQuizzes().find((quiz) => quiz.id === id);

export function saveQuiz(quiz: Quiz & { id?: string }): SavedQuiz {
  const saved = { ...quiz, id: quiz.id ?? newId() };
  const quizzes = listQuizzes();
  const index = quizzes.findIndex((item) => item.id === saved.id);
  if (index === -1) quizzes.unshift(saved);
  else quizzes[index] = saved;
  localStorage.setItem(QUIZZES, JSON.stringify(quizzes));
  return saved;
}

export function deleteQuiz(id: string) {
  localStorage.setItem(QUIZZES, JSON.stringify(listQuizzes().filter((quiz) => quiz.id !== id)));
}

export function exportQuiz({ title, questions }: Quiz) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ title, questions }, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importQuiz(file: File) {
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('Ce fichier n’est pas un quiz exporté (JSON attendu).');
  }
  const { quiz, error } = parseQuiz(data);
  if (!quiz) throw new Error(error);
  return saveQuiz(quiz);
}
