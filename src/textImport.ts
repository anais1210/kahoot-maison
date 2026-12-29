import { parseQuiz, type Question } from '../shared/quiz.js';

export interface TextQuestion {
  text: string;
  choices: string[];
  correct: number[];
  /** Ce qu'il faut corriger, ou une chaîne vide. */
  problem: string;
  /** Question prête à enregistrer, quand il n'y a pas de problème. */
  question: Question | null;
}

const STAR = /^\s*[*✓✔✅]\s*|\s*[*✓✔✅]\s*$/gu;
const QUESTION_PREFIX = /^(?:question\s*)?\d{1,3}\s*[.):]\s+/i;
const CHOICE_PREFIX = /^(?:[-•–]|[a-d1-4][.)])\s+/i;

/**
 * Lit des questions collées : l'énoncé, une réponse par ligne, une étoile devant les bonnes
 * et une ligne vide entre deux questions. Accepte aussi des cellules de tableur (une question par ligne).
 */
export function readText(source: string): TextQuestion[] {
  const blocks: string[][] = [[]];
  for (const line of source.split(/\r?\n/)) {
    const cells = line.split('\t').map((cell) => cell.trim()).filter(Boolean);
    if (cells.length > 1) blocks.push(cells, []);
    else if (cells.length === 1) blocks.at(-1)!.push(cells[0]);
    else blocks.push([]);
  }
  return blocks.filter((block) => block.length).map(([first, ...lines]) => {
    const text = first.replace(QUESTION_PREFIX, '');
    const correct: number[] = [];
    const choices = lines.map((line, index) => {
      // L'étoile peut se trouver avant ou après le tiret : « * - Rome », « - *Rome ».
      const clean = line.replace(STAR, '').replace(CHOICE_PREFIX, '').replace(STAR, '');
      if (clean !== line.replace(CHOICE_PREFIX, '').trim()) correct.push(index);
      return clean;
    });
    const { quiz, error } = parseQuiz({ title: 'Quiz', questions: [{ text, choices, correct }] });
    let problem = error?.replace(/^Question 1 : /, '') ?? '';
    if (choices.length > 4) problem = '4 réponses au maximum. Laissez une ligne vide entre deux questions.';
    else if (choices.length > 1 && !correct.length) problem = 'mettez une étoile * devant la bonne réponse.';
    return { text, choices, correct, problem, question: problem ? null : quiz!.questions[0] };
  });
}
