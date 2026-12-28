// Règles communes au navigateur et au serveur.
export const LIMITS = { title: 80, question: 200, choice: 90, questions: 50, name: 16, players: 200 };
export const DURATIONS = [5, 10, 20, 30, 45, 60, 90, 120];
export const POINTS = [1, 2, 0];
export const AVATARS = ['🦊', '🐸', '🐙', '🦉', '🐝', '🦄', '🐢', '🐧', '🦖', '🐌', '🦀', '🐨'];
/** Marge laissée aux réponses parties à temps mais ralenties par le réseau. */
export const GRACE_MS = 600;

const text = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** Renvoie { quiz } nettoyé, ou { error } avec un message affichable. */
export function parseQuiz(input) {
  const title = text(input?.title);
  if (!title) return { error: 'Donnez un titre au quiz.' };
  if (title.length > LIMITS.title) return { error: 'Le titre est trop long.' };
  if (!Array.isArray(input.questions) || !input.questions.length) {
    return { error: 'Ajoutez au moins une question.' };
  }
  if (input.questions.length > LIMITS.questions) {
    return { error: `Un quiz contient ${LIMITS.questions} questions au maximum.` };
  }

  const questions = [];
  for (const [i, raw] of input.questions.entries()) {
    const fail = (message) => ({ error: `Question ${i + 1} : ${message}` });
    const label = text(raw?.text);
    if (!label) return fail('écrivez l’énoncé.');
    if (label.length > LIMITS.question) return fail('l’énoncé est trop long.');

    const rawChoices = Array.isArray(raw.choices) ? raw.choices.slice(0, 4) : [];
    const choices = [];
    const correct = [];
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
      duration: DURATIONS.includes(raw.duration) ? raw.duration : 20,
      points: POINTS.includes(raw.points) ? raw.points : 1,
    });
  }
  return { quiz: { title, questions } };
}
