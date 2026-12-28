import { parseQuiz, type Question } from '../../shared/quiz.js';

/** `key` identifie la question à l'écran quand on la déplace. */
export type Draft = Question & { key: number };

/** Une fonction permet de partir de la version la plus récente de la question. */
export type Patch = Partial<Draft> | ((question: Draft) => Partial<Draft>);

let nextKey = 0;
const four = (values: string[] = []) => [...values, '', '', '', ''].slice(0, 4);

export const blank = (values: Partial<Question> = {}): Draft => ({
  text: '', choices: four(), choiceImages: four(), correct: [], image: '', duration: 20, points: 1, ...values, key: nextKey++,
});

export const toDraft = (question: Question): Draft => blank({
  ...question, choices: four(question.choices), choiceImages: four(question.choiceImages),
});

export const isBlank = (question: Draft) =>
  !question.text.trim() && !question.image && ![...question.choices, ...question.choiceImages].some((value) => value.trim());

/** Ce qui manque à une question, ou une chaîne vide si elle est complète. */
export function problemOf(question: Draft): string {
  const message = parseQuiz({ title: 'Quiz', questions: [question] }).error?.replace(/^Question 1 : /, '') ?? '';
  return message.charAt(0).toUpperCase() + message.slice(1);
}
