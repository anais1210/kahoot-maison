import { parseQuiz } from '../shared/quiz.js';

const read = (storage, key, fallback) => {
  try {
    return JSON.parse(storage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const slot = (storage, key) => ({
  get: () => read(storage, key, null),
  set: (value) => storage.setItem(key, JSON.stringify(value)),
  clear: () => storage.removeItem(key),
});

// L'animateur retrouve sa partie même après avoir fermé l'onglet ; côté joueur,
// chaque onglet a sa propre session.
export const hostSession = slot(localStorage, 'quiz-maison:host');
export const playerSession = slot(sessionStorage, 'quiz-maison:player');

const QUIZZES = 'quiz-maison:quizzes';
const newId = () => Math.random().toString(36).slice(2, 10);

const q = (text, choices, correct, extra) => ({
  text, choices, correct, image: '', duration: 20, points: 1, ...extra,
});
const SAMPLE = {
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
export const getQuiz = (id) => listQuizzes().find((quiz) => quiz.id === id);

export function saveQuiz(quiz) {
  const saved = { ...quiz, id: quiz.id ?? newId() };
  const quizzes = listQuizzes();
  const index = quizzes.findIndex((item) => item.id === saved.id);
  if (index === -1) quizzes.unshift(saved);
  else quizzes[index] = saved;
  localStorage.setItem(QUIZZES, JSON.stringify(quizzes));
  return saved;
}

export function deleteQuiz(id) {
  localStorage.setItem(QUIZZES, JSON.stringify(listQuizzes().filter((quiz) => quiz.id !== id)));
}

export function exportQuiz({ title, questions }) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ title, questions }, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importQuiz(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('Ce fichier n’est pas un quiz exporté (JSON attendu).');
  }
  const { quiz, error } = parseQuiz(data);
  if (error) throw new Error(error);
  return saveQuiz(quiz);
}
