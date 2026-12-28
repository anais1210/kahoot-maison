import type { HostSession, PlayerSession } from '../shared/protocol.js';
import { parseQuiz, type Quiz } from '../shared/quiz.js';
import { PHOTO_SAMPLE, SAMPLE } from './samples.js';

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

const OLD_QUIZZES = 'quiz-maison:quizzes';
const newId = () => Math.random().toString(36).slice(2, 10);

// IndexedDB plutôt que localStorage : les photos dépasseraient vite ses 5 Mo.
interface Row extends SavedQuiz { createdAt: number }

let database: Promise<IDBDatabase> | undefined;
const openDatabase = () => (database ??= new Promise<IDBDatabase>((resolve, reject) => {
  const opening = indexedDB.open('quiz-maison', 3);
  opening.onupgradeneeded = ({ oldVersion }) => {
    const store = oldVersion < 1
      ? opening.result.createObjectStore('quizzes', { keyPath: 'id' })
      : opening.transaction!.objectStore('quizzes');
    if (oldVersion < 1) {
      // Première ouverture : reprend les quiz déjà enregistrés, ou l'exemple.
      read<SavedQuiz[]>(localStorage, OLD_QUIZZES, [SAMPLE]).forEach((quiz, i) => {
        store.put({ ...quiz, createdAt: -i } satisfies Row);
      });
    }
    // Le quiz en photos est ajouté, ou remis en tête de liste s'il a été supprimé.
    const sample = store.get(PHOTO_SAMPLE.id);
    sample.onsuccess = () => {
      if (!sample.result) store.put({ ...PHOTO_SAMPLE, createdAt: oldVersion < 1 ? 1 : Date.now() } satisfies Row);
    };
  };
  opening.onsuccess = () => {
    // Un onglet resté ouvert ne doit pas bloquer la mise à jour lancée par un autre.
    opening.result.onversionchange = () => {
      opening.result.close();
      database = undefined;
    };
    resolve(opening.result);
  };
  opening.onblocked = () => reject(new Error('Fermez les autres onglets de Quiz Maison, puis rechargez la page.'));
  opening.onerror = () => reject(new Error('Ce navigateur bloque l’enregistrement des quiz.'));
}));

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await openDatabase()).transaction('quizzes', mode);
  const request = action(transaction.objectStore('quizzes'));
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(new Error('Enregistrement impossible : l’espace du navigateur est peut-être plein.'));
  });
}

export async function listQuizzes(): Promise<SavedQuiz[]> {
  const rows = await run<Row[]>('readonly', (store) => store.getAll());
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export const getQuiz = (id: string) => run<Row | undefined>('readonly', (store) => store.get(id));

export async function saveQuiz(quiz: Quiz & { id?: string }): Promise<SavedQuiz> {
  const previous = quiz.id ? await getQuiz(quiz.id) : undefined;
  const row: Row = { ...quiz, id: quiz.id ?? newId(), createdAt: previous?.createdAt ?? Date.now() };
  await run('readwrite', (store) => store.put(row));
  return row;
}

export const deleteQuiz = (id: string) => run('readwrite', (store) => store.delete(id));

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
    throw new Error('Ce fichier n’est pas un quiz exporté depuis ce site.');
  }
  const { quiz, error } = parseQuiz(data);
  if (!quiz) throw new Error(error);
  return saveQuiz(quiz);
}
