import { useState, type FormEvent } from 'react';
import { LIMITS } from '../../shared/quiz.js';
import { Link, Logo, Message, Shape, plural } from '../components.jsx';
import { CheckIcon, FileIcon } from '../icons.jsx';
import { navigate } from '../router.js';
import { errorText } from '../socket.js';
import { importQuiz, saveQuiz } from '../storage.js';
import { readText, type TextQuestion } from '../textImport.js';

const EXAMPLE = `Quelle est la capitale de l’Italie ?
Milan
* Rome
Naples

La Terre est plate.
Vrai
* Faux`;

export default function ImportPage() {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const questions = readText(text);
  const ready = questions.flatMap(({ question }) => question ?? []);
  const complete = questions.length > 0 && ready.length === questions.length;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return setError('Donnez un titre au quiz.');
    if (ready.length > LIMITS.questions) return setError(`Un quiz contient ${LIMITS.questions} questions au maximum.`);
    try {
      navigate(`/quiz/${(await saveQuiz({ title: title.trim(), questions: ready })).id}`);
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  async function open(file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      if (/\.txt$/i.test(file.name)) setText(await file.text());
      else navigate(`/quiz/${(await importQuiz(file)).id}`);
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  return (
    <div className="page import">
      <header className="topbar">
        <Logo />
        <Link to="/quiz" className="button quiet">Mes quiz</Link>
      </header>
      <main>
        <h1>Importer un quiz</h1>
        <Message>{error}</Message>

        <label className={`photo empty ${over ? 'over' : ''}`}
          onDragOver={(event) => { event.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => { event.preventDefault(); setOver(false); open(event.dataTransfer.files[0]); }}>
          <FileIcon />
          <span><strong>Ouvrir un quiz exporté</strong><span className="on-desktop"> ou glissez le fichier ici</span></span>
          <input type="file" accept=".json,.txt,application/json,text/plain" className="visually-hidden" aria-label="Ouvrir un quiz exporté"
            onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; open(file); }} />
        </label>

        <h2>Ou collez vos questions</h2>
        <form className="import-text" onSubmit={submit}>
          <div className="stack">
            <label>Titre
              <input value={title} maxLength={LIMITS.title} placeholder="Le grand quiz de Noël" onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label>Questions et réponses
              <textarea rows={13} value={text} placeholder={EXAMPLE} onChange={(e) => setText(e.target.value)} />
            </label>
            <p className="aside">
              Une réponse par ligne, une étoile <strong>*</strong> devant la bonne, une ligne vide entre deux questions.
              Vous pouvez aussi coller des cellules Excel ou Google Sheets.
            </p>
          </div>
          <section aria-label="Aperçu">
            {questions.length ? (
              <ol className="previews">{questions.map((question, i) => <Preview key={i} question={question} number={i + 1} />)}</ol>
            ) : (
              <div className="previews-empty">
                <p>L’aperçu de vos questions s’affichera ici.</p>
                <button type="button" className="button" onClick={() => setText(EXAMPLE)}>Voir un exemple</button>
              </div>
            )}
          </section>
          <div className="actions import-submit">
            <button className="button primary big" disabled={!complete}>
              {complete ? `Importer ${plural(ready.length, 'question')}` : 'Importer'}
            </button>
            <p className="aside">Vous ajouterez les photos juste après, dans l’éditeur.</p>
          </div>
        </form>
      </main>
    </div>
  );
}

const Preview = ({ question, number }: { question: TextQuestion; number: number }) => (
  <li>
    <strong>{number}. {question.text}</strong>
    <ul>
      {question.choices.slice(0, 4).map((choice, i) => (
        <li key={i} className={`c${i}`}>
          <Shape index={i} /><span>{choice}</span>
          {question.correct.includes(i) && <span className="good" role="img" aria-label="Bonne réponse"><CheckIcon /></span>}
        </li>
      ))}
    </ul>
    {question.problem && <p className="message">À corriger : {question.problem}</p>}
  </li>
);
