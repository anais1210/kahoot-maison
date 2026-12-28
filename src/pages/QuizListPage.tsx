import { useState, type ChangeEvent } from 'react';
import { Link, Logo, Message, formatPin, plural } from '../components.jsx';
import { navigate } from '../router.js';
import { errorText, request } from '../socket.js';
import { deleteQuiz, exportQuiz, hostSession, importQuiz, listQuizzes, type SavedQuiz } from '../storage.js';

export default function QuizListPage() {
  const [quizzes, setQuizzes] = useState(listQuizzes);
  const [error, setError] = useState('');
  const [launching, setLaunching] = useState<string | null>(null);
  const current = hostSession.get();

  async function launch(quiz: SavedQuiz) {
    setLaunching(quiz.id);
    setError('');
    try {
      hostSession.set(await request({ type: 'create', quiz }));
      navigate('/animer');
    } catch (problem) {
      setError(errorText(problem));
      setLaunching(null);
    }
  }

  async function onImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      await importQuiz(file);
      setQuizzes(listQuizzes());
      setError('');
    } catch (problem) {
      setError(errorText(problem));
    }
  }

  function remove(quiz: SavedQuiz) {
    if (!confirm(`Supprimer « ${quiz.title} » ? Cette action est définitive.`)) return;
    deleteQuiz(quiz.id);
    setQuizzes(listQuizzes());
  }

  return (
    <div className="page">
      <header className="topbar">
        <Logo />
        <Link to="/" className="button quiet">Rejoindre une partie</Link>
      </header>
      <main>
        <div className="heading">
          <h1>Mes quiz</h1>
          <div className="actions">
            <label className="button">Importer
              <input type="file" accept="application/json,.json" className="visually-hidden" onChange={onImport} />
            </label>
            <Link to="/quiz/nouveau" className="button primary">Nouveau quiz</Link>
          </div>
        </div>
        {current && (
          <p className="resume">Partie {formatPin(current.pin)} en cours. <Link to="/animer">Reprendre l’animation</Link></p>
        )}
        <Message>{error}</Message>
        {quizzes.length === 0 && <p>Aucun quiz pour l’instant. Créez le premier !</p>}
        <ul className="quizzes">
          {quizzes.map((quiz) => (
            <li key={quiz.id}>
              <div>
                <h2>{quiz.title}</h2>
                <p>{plural(quiz.questions.length, 'question')}</p>
              </div>
              <div className="actions">
                <button className="button quiet" onClick={() => remove(quiz)}>Supprimer</button>
                <button className="button quiet" onClick={() => exportQuiz(quiz)}>Exporter</button>
                <Link to={`/quiz/${quiz.id}`} className="button">Modifier</Link>
                <button className="button primary" disabled={launching !== null} onClick={() => launch(quiz)}>
                  {launching === quiz.id ? 'Ouverture…' : 'Lancer'}
                </button>
              </div>
            </li>
          ))}
        </ul>
        <p className="aside">Les quiz sont enregistrés dans ce navigateur. Exportez-les pour les garder ou les partager.</p>
      </main>
    </div>
  );
}
