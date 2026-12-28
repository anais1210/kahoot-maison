import type { ReactNode } from 'react';
import { DURATIONS, LIMITS } from '../../shared/quiz.js';
import { Shape } from '../components.jsx';
import { CheckIcon, CloseIcon, PhotoIcon } from '../icons.jsx';
import type { Draft, Patch } from './draft.js';
import { PhotoInput } from './PhotoInput.jsx';
import { useDrop } from './useDrop.js';

interface CanvasProps {
  question: Draft;
  problem: string;
  /** Boutons propres à la question : déplacer, dupliquer, supprimer. */
  toolbar: ReactNode;
  onChange: (patch: Patch) => void;
  onPhoto: (files: File[]) => void;
  onChoicePhotos: (index: number, files: File[]) => void;
}

const POINT_LABELS: [number, string][] = [[1, 'Normaux'], [2, 'Doublés'], [0, 'Aucun']];
const replaceAt = (values: string[], index: number, value: string) => values.map((v, i) => (i === index ? value : v));

/** La question telle qu'elle s'affichera en jeu, modifiable directement. */
export function Canvas({ question, problem, toolbar, onChange, onPhoto, onChoicePhotos }: CanvasProps) {
  const { over, handlers } = useDrop(onPhoto);
  const empty = ![...question.choices, ...question.choiceImages].some(Boolean);

  return (
    <section className="canvas" aria-label="Question en cours" {...handlers}>
      {toolbar}
      {problem && <p className="message" role="alert">{problem}</p>}
      <textarea className="canvas-question" rows={2} maxLength={LIMITS.question} aria-label="Énoncé de la question"
        placeholder="Écrivez votre question" value={question.text} onChange={(e) => onChange({ text: e.target.value })} />

      {question.image ? (
        <div className={`photo ${over ? 'over' : ''}`}>
          <img src={question.image} alt="Photo de la question" />
          <div className="actions">
            <label className="button"><PhotoIcon />Changer<PhotoInput label="Photo de la question" onFiles={onPhoto} /></label>
            <button type="button" className="button" onClick={() => onChange({ image: '' })}><CloseIcon />Retirer</button>
          </div>
        </div>
      ) : (
        <label className={`photo empty ${over ? 'over' : ''}`}>
          <PhotoIcon />
          <span><strong>Ajouter une photo</strong><span className="on-desktop"> ou glissez-la ici</span></span>
          <PhotoInput label="Photo de la question" onFiles={onPhoto} />
        </label>
      )}

      <div className="heading">
        <p className="aside">{question.correct.length ? 'Une réponse peut être un texte, une photo ou les deux.' : 'Écrivez les réponses, puis cochez la bonne.'}</p>
        {empty && (
          <button type="button" className="button" onClick={() => onChange({ choices: ['Vrai', 'Faux', '', ''], correct: [] })}>Vrai ou faux</button>
        )}
      </div>
      <div className="tiles">
        {question.choices.map((_, index) => (
          <Tile key={index} index={index} question={question} onChange={onChange} onPhotos={(files) => onChoicePhotos(index, files)} />
        ))}
      </div>

      <div className="settings">
        <Chips legend="Temps pour répondre" name={`duree-${question.key}`} value={question.duration}
          options={DURATIONS.map((duration) => [duration, `${duration} s`])} onChange={(duration) => onChange({ duration })} />
        <Chips legend="Points" name={`points-${question.key}`} value={question.points} options={POINT_LABELS} onChange={(points) => onChange({ points })} />
      </div>
    </section>
  );
}

interface TileProps {
  index: number;
  question: Draft;
  onChange: (patch: Patch) => void;
  onPhotos: (files: File[]) => void;
}

function Tile({ index, question, onChange, onPhotos }: TileProps) {
  const { over, handlers } = useDrop(onPhotos);
  const photo = question.choiceImages[index];
  const correct = question.correct.includes(index);
  const number = index + 1;

  return (
    <div className={`tile c${index} ${over ? 'over' : ''} ${correct ? 'correct' : ''}`} data-choice={index} {...handlers}>
      {photo && (
        <div className="tile-photo">
          <img src={photo} alt={`Photo de la réponse ${number}`} />
          <button type="button" className="round" aria-label={`Retirer la photo de la réponse ${number}`}
            onClick={() => onChange((q) => ({ choiceImages: replaceAt(q.choiceImages, index, '') }))}><CloseIcon /></button>
        </div>
      )}
      <div className="tile-row">
        <Shape index={index} />
        <textarea rows={1} aria-label={`Réponse ${number}`} maxLength={LIMITS.choice} value={question.choices[index]}
          placeholder={index > 1 || photo ? `Réponse ${number} (facultatif)` : `Réponse ${number}`}
          onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
          onChange={(event) => { const { value } = event.target; onChange((q) => ({ choices: replaceAt(q.choices, index, value) })); }} />
        <label className="round" title="Ajouter une photo"><PhotoIcon /><PhotoInput multiple label={`Photo de la réponse ${number}`} onFiles={onPhotos} /></label>
        <label className="round check" title="Bonne réponse">
          <input type="checkbox" aria-label={`La réponse ${number} est bonne`} checked={correct}
            onChange={() => onChange((q) => ({
              correct: q.correct.includes(index) ? q.correct.filter((c) => c !== index) : [...q.correct, index],
            }))} />
          <CheckIcon />
        </label>
      </div>
    </div>
  );
}

interface ChipsProps {
  legend: string;
  name: string;
  value: number;
  options: [number, string][];
  onChange: (value: number) => void;
}

const Chips = ({ legend, name, value, options, onChange }: ChipsProps) => (
  <fieldset className="chips">
    <legend>{legend}</legend>
    {options.map(([option, label]) => (
      <label key={option}>
        <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} />
        <span>{label}</span>
      </label>
    ))}
  </fieldset>
);
