import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LIMITS, parseQuiz } from '../../shared/quiz.js';
import { Link, Logo, Message } from '../components.jsx';
import { Canvas } from '../editor/Canvas.jsx';
import { blank, isBlank, problemOf, toDraft, type Draft, type Patch } from '../editor/draft.js';
import { Rail } from '../editor/Rail.jsx';
import { imagesOf } from '../editor/useDrop.js';
import { BackIcon, CopyIcon, NextIcon, TrashIcon } from '../icons.jsx';
import { readPhoto } from '../photo.js';
import { navigate } from '../router.js';
import { errorText } from '../socket.js';
import { getQuiz, saveQuiz, type SavedQuiz } from '../storage.js';

const QUESTION_PHOTO = 1200;
const CHOICE_PHOTO = 640;

export default function EditorPage({ id }: { id: string }) {
  const isNew = id === 'nouveau';
  const [existing, setExisting] = useState<SavedQuiz | null | undefined>(isNew ? null : undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!isNew) getQuiz(id).then((quiz) => setExisting(quiz ?? null), (problem) => setError(errorText(problem)));
  }, [id, isNew]);

  if (existing === undefined) return <div className="page center"><p>{error || 'Ouverture du quiz…'}</p></div>;
  if (!isNew && !existing) {
    return (
      <div className="page"><header className="topbar"><Logo /></header>
        <main><h1>Quiz introuvable</h1><p>Il n’existe pas dans ce navigateur. <Link to="/quiz">Voir mes quiz</Link></p></main>
      </div>
    );
  }
  return <Editor existing={existing} />;
}

function Editor({ existing }: { existing: SavedQuiz | null }) {
  const [title, setTitle] = useState(existing?.title ?? '');
  const [questions, setQuestions] = useState<Draft[]>(() => existing?.questions.map(toDraft) ?? [blank()]);
  const [selected, setSelected] = useState(questions[0].key);
  const [error, setError] = useState('');
  const [showProblems, setShowProblems] = useState(false);
  const [reading, setReading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const titleField = useRef<HTMLInputElement>(null);

  const index = Math.max(0, questions.findIndex((question) => question.key === selected));
  const question = questions[index];

  const change = (next: (current: Draft[]) => Draft[]) => { setDirty(true); setQuestions(next); };
  const update = (key: number, patch: Patch) => change((current) => current.map((q) => (
    q.key === key ? { ...q, ...(typeof patch === 'function' ? patch(q) : patch) } : q
  )));
  const insertAfter = (key: number, draft: Draft) => {
    change((current) => current.flatMap((q) => (q.key === key ? [q, draft] : [q])));
    setSelected(draft.key);
  };
  const move = (key: number, to: number) => change((current) => {
    const rest = current.filter((q) => q.key !== key);
    rest.splice(to, 0, current.find((q) => q.key === key)!);
    return rest;
  });
  const remove = () => {
    if (!isBlank(question) && !confirm(`Supprimer la question ${index + 1} ?`)) return;
    if (questions.length === 1) {
      const draft = blank();
      change(() => [draft]);
      setSelected(draft.key);
      return;
    }
    change((current) => current.filter((q) => q.key !== question.key));
    setSelected((questions[index + 1] ?? questions[index - 1]).key);
  };

  /** Lit les photos une par une et confie chacune à `place`. */
  async function read(files: File[], maxSide: number, place: (photo: string, position: number) => void) {
    setReading(true);
    setError('');
    for (const [position, file] of files.entries()) {
      try {
        place(await readPhoto(file, maxSide), position);
      } catch (problem) {
        setError(`${file.name} : ${errorText(problem)}`);
      }
    }
    setReading(false);
  }

  const setPhoto = (key: number, [file]: File[]) => read([file], QUESTION_PHOTO, (image) => update(key, { image }));

  /** Plusieurs photos déposées sur une réponse remplissent aussi les suivantes. */
  const setChoicePhotos = (key: number, first: number, files: File[]) => (
    read(files.slice(0, 4 - first), CHOICE_PHOTO, (photo, position) => update(key, (q) => ({
      choiceImages: q.choiceImages.map((value, i) => (i === first + position ? photo : value)),
    })))
  );

  /** Crée une question par photo, en remplaçant la question vide du départ. */
  function addPhotos(files: File[]) {
    const kept = questions.filter((q) => !isBlank(q)).length;
    const room = LIMITS.questions - kept;
    read(files.slice(0, room), QUESTION_PHOTO, (image, position) => {
      const draft = blank({ image });
      change((current) => [...(position === 0 ? current.filter((q) => !isBlank(q)) : current), draft]);
      if (position === 0) setSelected(draft.key);
    });
  }

  // Un fichier déposé à côté d'une zone ne doit pas remplacer la page.
  useEffect(() => {
    const block = (event: DragEvent) => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); };
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => {
      window.removeEventListener('dragover', block);
      window.removeEventListener('drop', block);
    };
  }, []);

  // Coller une image : sur la réponse en cours de saisie, sinon sur la question.
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const files = imagesOf(event.clipboardData?.files);
      if (!files.length) return;
      event.preventDefault();
      const tile = document.activeElement?.closest<HTMLElement>('[data-choice]');
      if (tile) setChoicePhotos(question.key, Number(tile.dataset.choice), files);
      else setPhoto(question.key, files);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  });

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!title.trim()) {
      setError('Donnez un titre au quiz.');
      titleField.current?.focus();
      return;
    }
    // Les questions restées entièrement vides sont ignorées.
    const filled = questions.filter((q) => !isBlank(q));
    const incomplete = (filled.length ? filled : questions).find(problemOf);
    if (incomplete) {
      setShowProblems(true);
      setSelected(incomplete.key);
      return;
    }
    const { quiz, error: problem } = parseQuiz({ title, questions: filled });
    if (!quiz) return setError(problem);
    try {
      await saveQuiz({ ...quiz, id: existing?.id });
      navigate('/quiz');
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  function cancel() {
    if (!dirty || confirm('Abandonner les modifications ?')) navigate('/quiz');
  }

  const toolbar = (
    <div className="toolbar">
      <strong>Question {index + 1} sur {questions.length}</strong>
      <span>
        <button type="button" className="round" title="Avancer dans l’ordre" aria-label="Placer avant" disabled={index === 0} onClick={() => move(question.key, index - 1)}><BackIcon /></button>
        <button type="button" className="round" title="Reculer dans l’ordre" aria-label="Placer après" disabled={index === questions.length - 1} onClick={() => move(question.key, index + 1)}><NextIcon /></button>
        <button type="button" className="round" title="Dupliquer" aria-label="Dupliquer la question" disabled={questions.length >= LIMITS.questions} onClick={() => insertAfter(question.key, toDraft(question))}><CopyIcon /></button>
        <button type="button" className="round" title="Supprimer" aria-label="Supprimer la question" onClick={remove}><TrashIcon /></button>
      </span>
    </div>
  );

  return (
    <form className="editor" onSubmit={save} noValidate>
      <header className="editor-bar">
        <input ref={titleField} className="title-field" aria-label="Titre du quiz" value={title} maxLength={LIMITS.title} placeholder="Titre du quiz"
          onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
          onChange={(event) => { setDirty(true); setTitle(event.target.value); }} />
        <div className="actions">
          <button type="button" className="button quiet" onClick={cancel}>Annuler</button>
          <button className="button primary" disabled={reading}>{reading ? 'Ajout des photos…' : 'Enregistrer'}</button>
        </div>
        <Message>{error}</Message>
      </header>
      <Rail questions={questions} selected={question.key} showProblems={showProblems} onSelect={setSelected} onMove={move}
        onAdd={() => insertAfter(questions.at(-1)!.key, blank())} onAddPhotos={addPhotos} />
      <main>
        <Canvas key={question.key} question={question} problem={showProblems ? problemOf(question) : ''} toolbar={toolbar}
          onChange={(patch) => update(question.key, patch)} onPhoto={(files) => setPhoto(question.key, files)}
          onChoicePhotos={(first, files) => setChoicePhotos(question.key, first, files)} />
      </main>
    </form>
  );
}
