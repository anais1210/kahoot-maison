import { parseQuiz, type ParseResult } from './quiz.js';

const STAR = /^\s*[*✓✔✅]\s*|\s*[*✓✔✅]\s*$/gu;
const QUESTION_PREFIX = /^(?:question\s*)?\d{1,3}\s*[.):]\s+/i;
const CHOICE_PREFIX = /^(?:[-•–]|[a-d1-4][.)])\s+/i;

/**
 * Lit un quiz écrit en texte simple : la question, puis une réponse par ligne,
 * une ligne vide entre deux questions et une étoile devant les bonnes réponses.
 * Accepte aussi des cellules collées depuis un tableur (une question par ligne).
 */
export function parseText(title: string, source: string): ParseResult {
  const blocks: string[][] = [[]];
  for (const line of source.split(/\r?\n/)) {
    const cells = line.split('\t').map((cell) => cell.trim()).filter(Boolean);
    if (cells.length > 1) blocks.push(cells, []);
    else if (cells.length === 1) blocks.at(-1)!.push(cells[0]);
    else blocks.push([]);
  }

  const questions = [];
  for (const [text, ...lines] of blocks.filter((block) => block.length)) {
    const number = questions.length + 1;
    if (lines.length > 4) {
      return { error: `Question ${number} : 4 réponses au maximum. Laissez une ligne vide entre deux questions.` };
    }
    const correct: number[] = [];
    const choices = lines.map((line, index) => {
      // L'étoile peut se trouver avant ou après le tiret : « * - Rome », « - *Rome ».
      const bare = line.replace(STAR, '').replace(CHOICE_PREFIX, '');
      const clean = bare.replace(STAR, '');
      if (clean !== line.replace(CHOICE_PREFIX, '').trim()) correct.push(index);
      return clean;
    });
    if (lines.length > 1 && !correct.length) {
      return { error: `Question ${number} : mettez une étoile * devant la bonne réponse.` };
    }
    questions.push({ text: text.replace(QUESTION_PREFIX, ''), choices, correct });
  }
  if (!questions.length) return { error: 'Écrivez au moins une question.' };
  return parseQuiz({ title, questions });
}
