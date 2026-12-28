import { useEffect, useRef, useState } from 'react';
import { LIMITS } from '../../shared/quiz.js';
import { PhotoIcon, PlusIcon } from '../icons.jsx';
import { problemOf, type Draft } from './draft.js';
import { PhotoInput } from './PhotoInput.jsx';
import { useDrop } from './useDrop.js';

interface RailProps {
  questions: Draft[];
  selected: number;
  showProblems: boolean;
  onSelect: (key: number) => void;
  onMove: (key: number, to: number) => void;
  onAdd: () => void;
  onAddPhotos: (files: File[]) => void;
}

/** Liste des questions en miniature : on clique pour ouvrir, on glisse pour réordonner. */
export function Rail({ questions, selected, showProblems, onSelect, onMove, onAdd, onAddPhotos }: RailProps) {
  const { over, handlers } = useDrop(onAddPhotos);
  const [dragged, setDragged] = useState<number | null>(null);
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => { current.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [selected]);
  const full = questions.length >= LIMITS.questions;

  return (
    <nav className={`rail ${over ? 'over' : ''}`} aria-label="Questions" {...handlers}>
      <ol>
        {questions.map((question, index) => {
          const problem = showProblems && problemOf(question);
          return (
            <li key={question.key} className={dragged === question.key ? 'dragged' : ''} draggable
              onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; setDragged(question.key); }}
              onDragEnd={() => setDragged(null)}
              onDragEnter={() => { if (dragged !== null && dragged !== question.key) onMove(dragged, index); }}
              onDragOver={(event) => { if (dragged !== null) event.preventDefault(); }}>
              <button type="button" ref={question.key === selected ? current : null} aria-current={question.key === selected}
                aria-label={`Question ${index + 1} : ${question.text || 'sans énoncé'}${problem ? ', à compléter' : ''}`}
                onClick={() => onSelect(question.key)}>
                <span className="number">{index + 1}</span>
                <span className="mini">
                  <span className="mini-text">{question.text || 'Nouvelle question'}</span>
                  {question.image && <img src={question.image} alt="" draggable={false} />}
                  <span className="mini-choices">
                    {question.choices.map((choice, i) => <i key={i} className={choice || question.choiceImages[i] ? `c${i}` : ''} />)}
                  </span>
                </span>
                {problem && <span className="todo">À compléter</span>}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="rail-actions">
        <button type="button" className="button" disabled={full} onClick={onAdd}><PlusIcon />Question</button>
        <label className="button" title="Une question sera créée pour chaque photo"><PhotoIcon />Depuis des photos
          <PhotoInput multiple label="Créer une question par photo" onFiles={onAddPhotos} />
        </label>
      </div>
    </nav>
  );
}
