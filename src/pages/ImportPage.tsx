import { useState, type ChangeEvent, type FormEvent } from 'react';
import { LIMITS } from '../../shared/quiz.js';
import { parseText } from '../../shared/text.js';
import { Link, Logo, Message, plural } from '../components.jsx';
import { navigate } from '../router.js';
import { errorText } from '../socket.js';
import { importQuiz, saveQuiz } from '../storage.js';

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
  const preview = text.trim() ? parseText(title.trim() || 'Sans titre', text) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const { quiz, error: problem } = parseText(title, text);
    if (!quiz) return setError(problem);
    try {
      navigate(`/quiz/${(await saveQuiz(quiz)).id}`);
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  async function open(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setError('');
    try {
      if (/\.json$/i.test(file.name)) {
        await importQuiz(file);
        navigate('/quiz');
      } else {
        setText(await file.text());
        if (!title) setTitle(file.name.replace(/\.[^.]+$/, '').slice(0, LIMITS.title));
      }
    } catch (failure) {
      setError(errorText(failure));
    }
    input.value = '';
  }

  return (
    <div className="page">
      <header className="topbar">
        <Logo />
        <Link to="/quiz" className="button quiet">Mes quiz</Link>
      </header>
      <main>
        <div className="heading">
          <h1>Importer un quiz</h1>
          <label className="button">Ouvrir un fichier
            <input type="file" accept=".txt,.json,text/plain,application/json" className="visually-hidden" onChange={open} />
          </label>
        </div>
        <ul className="rules">
          <li>Écrivez la question, puis <strong>une réponse par ligne</strong> (2 à 4).</li>
          <li>Mettez une <strong>étoile *</strong> devant la bonne réponse.</li>
          <li>Laissez une <strong>ligne vide</strong> entre deux questions.</li>
        </ul>
        <form className="stack" onSubmit={submit}>
          <label>Titre
            <input value={title} maxLength={LIMITS.title} placeholder="Le grand quiz de Noël" onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>Questions
            <textarea rows={14} value={text} placeholder={EXAMPLE} onChange={(e) => setText(e.target.value)} />
          </label>
          <p className="aside" role="status">
            {preview?.quiz && `${plural(preview.quiz.questions.length, 'question')} prête${preview.quiz.questions.length > 1 ? 's' : ''} à importer.`}
            {preview?.error}
            {!preview && 'Vous pouvez aussi coller des cellules Excel ou Google Sheets : une question par ligne, puis ses réponses dans les colonnes suivantes.'}
          </p>
          <Message>{error}</Message>
          <div className="actions">
            <button className="button primary big">Importer</button>
            {!text && <button type="button" className="button quiet" onClick={() => setText(EXAMPLE)}>Remplir avec l’exemple</button>}
          </div>
        </form>
        <p className="aside">L’éditeur s’ouvrira ensuite pour ajouter vos photos : il suffira de les glisser sur les questions et les réponses.</p>
      </main>
    </div>
  );
}
