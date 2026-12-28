import type { Question } from '../shared/quiz.js';
import type { SavedQuiz } from './storage.js';

const q = (text: string, choices: string[], correct: number[], extra?: Partial<Question>): Question => ({
  text, choices, correct, image: '', choiceImages: choices.map(() => ''), duration: 20, points: 1, ...extra,
});
export const SAMPLE: SavedQuiz = {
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

const photo = (number: number) => `/exemples/photo-${String(number).padStart(2, '0')}.jpg`;

/** Les noms de fichiers sont neutres pour ne pas trahir les réponses. Sources : CREDITS.md. */
export const PHOTO_SAMPLE: SavedQuiz = {
  id: 'exemple-photos',
  title: 'L’échauffement en photos',
  questions: [
    q('Comment s’appelle cet animal ?', ['Salamandre géante', 'Axolotl', 'Triton crêté', 'Protée'], [1], { image: photo(1) }),
    q('Laquelle de ces planètes est Jupiter ?', ['', '', '', ''], [1], { choiceImages: [2, 3, 4, 5].map(photo) }),
    q('Combien de présidents américains sont sculptés sur cette montagne ?', ['Trois', 'Quatre', 'Cinq', 'Six'], [1], { image: photo(6), duration: 10 }),
    q('Quel est le drapeau de l’Irlande ?', ['', '', '', ''], [3], { choiceImages: [7, 8, 9, 10].map(photo), duration: 10 }),
    q('Qui a créé cette célèbre estampe ?', ['Hiroshige', 'Utamaro', 'Hokusai', 'Kuniyoshi'], [2], { image: photo(11) }),
    q('Les loutres de mer se tiennent parfois par la patte en dormant, pour ne pas dériver.', ['Vrai', 'Faux'], [0], { image: photo(12) }),
    q('Dans quel pays se trouve ce site inca ?', ['Mexique', 'Bolivie', 'Chili', 'Pérou'], [3], { image: photo(13) }),
    q('Où était Van Gogh quand il a peint « La Nuit étoilée » ?', ['Dans un asile, à Saint-Rémy', 'Chez son frère, à Paris', 'Dans un café, à Arles', 'Dans son atelier, à Amsterdam'], [0], { image: photo(14), points: 2 }),
  ],
};
