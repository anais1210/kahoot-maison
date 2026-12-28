import { useEffect, useState, type FormEvent } from 'react';
import { DURATIONS, LIMITS, parseQuiz, type Question as QuizQuestion } from '../../shared/quiz.js';
import { Link, Logo, Message, Shape } from '../components.jsx';
import { navigate } from '../router.js';
import { getQuiz, saveQuiz } from '../storage.js';

/** `key` identifie la question à l'écran quand on la déplace. */
type Draft = QuizQuestion & { key: number };

const blank = (): Draft => ({
  key: Math.random(), text: '', choices: ['', '', '', ''], correct: [], image: '', duration: 20, points: 1,
});
const toDraft = (question: QuizQuestion): Draft => ({
  ...blank(), ...question, choices: [...question.choices, '', '', '', ''].slice(0, 4),
});

export default function EditorPage({ id }: { id: string }) {
  const existing = id === 'nouveau' ? null : getQuiz(id);
  const [title, setTitle] = useState(existing?.title ?? '');
  const [questions, setQuestions] = useState(() => existing?.questions.map(toDraft) ?? [blank()]);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (id !== 'nouveau' && !existing) {
    return (
      <div className="page"><header className="topbar"><Logo /></header>
        <main><h1>Quiz introuvable</h1><p>Il n’existe pas dans ce navigateur. <Link to="/quiz">Voir mes quiz</Link></p></main>
      </div>
    );
  }

  const change = (next: Draft[]) => { setDirty(true); setQuestions(next); };
  const update = (index: number, patch: Partial<Draft>) => change(questions.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  const move = (index: number, step: number) => {
    const next = [...questions];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    change(next);
  };

  function save(event: FormEvent) {
    event.preventDefault();
    const { quiz, error: problem } = parseQuiz({ title, questions });
    if (!quiz) return setError(problem);
    saveQuiz({ ...quiz, id: existing?.id });
    navigate('/quiz');
  }

  function cancel() {
    if (!dirty || confirm('Abandonner les modifications ?')) navigate('/quiz');
  }

  return (
    <form className="page editor" onSubmit={save} noValidate>
      <header className="topbar sticky">
        <strong>{existing ? 'Modifier le quiz' : 'Nouveau quiz'}</strong>
        <div className="actions">
          <button type="button" className="button quiet" onClick={cancel}>Annuler</button>
          <button className="button primary">Enregistrer</button>
        </div>
        <Message>{error}</Message>
      </header>
      <main>
        <label className="title-field">Titre
          <input value={title} maxLength={LIMITS.title} placeholder="Le grand quiz de Noël"
            onChange={(e) => { setDirty(true); setTitle(e.target.value); }} />
        </label>
        {questions.map((question, index) => (
          <Question key={question.key} question={question} index={index} count={questions.length}
            onChange={(patch) => update(index, patch)} onMove={(step) => move(index, step)}
            onRemove={() => change(questions.filter((_, i) => i !== index))} />
        ))}
        {questions.length < LIMITS.questions && (
          <button type="button" className="button big add" onClick={() => change([...questions, blank()])}>
            Ajouter une question
          </button>
        )}
      </main>
    </form>
  );
}

interface QuestionProps {
  question: Draft;
  index: number;
  count: number;
  onChange: (patch: Partial<Draft>) => void;
  onMove: (step: number) => void;
  onRemove: () => void;
}

function Question({ question, index, count, onChange, onMove, onRemove }: QuestionProps) {
  const setChoice = (i: number, value: string) => onChange({ choices: question.choices.map((c, j) => (j === i ? value : c)) });
  const toggle = (i: number) => onChange({
    correct: question.correct.includes(i) ? question.correct.filter((c) => c !== i) : [...question.correct, i],
  });

  return (
    <section className="panel stack" aria-label={`Question ${index + 1}`}>
      <div className="heading">
        <h2>Question {index + 1}</h2>
        <div className="actions">
          <button type="button" className="button quiet" disabled={index === 0} onClick={() => onMove(-1)}>Monter</button>
          <button type="button" className="button quiet" disabled={index === count - 1} onClick={() => onMove(1)}>Descendre</button>
          <button type="button" className="button quiet" disabled={count === 1} onClick={onRemove}>Retirer</button>
        </div>
      </div>
      <label>Énoncé
        <textarea rows={2} maxLength={LIMITS.question} value={question.text} onChange={(e) => onChange({ text: e.target.value })} />
      </label>
      <fieldset>
        <legend>Au moins deux réponses, cochez les bonnes</legend>
        <div className="choices-edit">
          {question.choices.map((choice, i) => (
            <div key={i} className={`choice-edit c${i}`}>
              <Shape index={i} />
              <input aria-label={`Réponse ${i + 1}`} maxLength={LIMITS.choice} value={choice}
                placeholder={i > 1 ? 'Facultatif' : ''} onChange={(e) => setChoice(i, e.target.value)} />
              <input type="checkbox" aria-label={`La réponse ${i + 1} est bonne`}
                checked={question.correct.includes(i)} onChange={() => toggle(i)} />
            </div>
          ))}
        </div>
      </fieldset>
      <div className="options">
        <label>Temps
          <select value={question.duration} onChange={(e) => onChange({ duration: Number(e.target.value) })}>
            {DURATIONS.map((d) => <option key={d} value={d}>{d} secondes</option>)}
          </select>
        </label>
        <label>Points
          <select value={question.points} onChange={(e) => onChange({ points: Number(e.target.value) })}>
            <option value={1}>Normaux</option>
            <option value={2}>Doublés</option>
            <option value={0}>Aucun</option>
          </select>
        </label>
        <label className="grow">Adresse d’une image (facultatif)
          <input type="url" placeholder="https://" value={question.image} onChange={(e) => onChange({ image: e.target.value })} />
        </label>
      </div>
    </section>
  );
}
