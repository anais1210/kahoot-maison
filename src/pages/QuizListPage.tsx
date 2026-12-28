import { useEffect, useState, type ChangeEvent } from 'react';
import { Link, Logo, Message, formatPin, plural } from '../components.jsx';
import { PlusIcon } from '../icons.jsx';
import { navigate } from '../router.js';
import { createGame, errorText } from '../socket.js';
import { PHOTO_SAMPLE } from '../samples.js';
import { deleteQuiz, exportQuiz, hostSession, importQuiz, listQuizzes, saveQuiz, type SavedQuiz } from '../storage.js';

export default function QuizListPage() {
  const [quizzes, setQuizzes] = useState<SavedQuiz[] | null>(null);
  const [error, setError] = useState('');
  const [launching, setLaunching] = useState<string | null>(null);
  const current = hostSession.get();

  const refresh = () => listQuizzes().then(setQuizzes, (problem) => setError(errorText(problem)));
  useEffect(() => { refresh(); }, []);

  async function launch(quiz: SavedQuiz) {
    setLaunching(quiz.id);
    setError('');
    try {
      hostSession.set(await createGame(quiz));
      navigate('/animer');
    } catch (problem) {
      setError(errorText(problem));
      setLaunching(null);
    }
  }

  async function reopen(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setError('');
    try {
      await importQuiz(file);
      await refresh();
    } catch (problem) {
      setError(errorText(problem));
    }
    input.value = '';
  }

  async function remove(quiz: SavedQuiz) {
    if (!confirm(`Supprimer « ${quiz.title} » ? Cette action est définitive.`)) return;
    await deleteQuiz(quiz.id);
    await refresh();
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
          <Link to="/quiz/nouveau" className="button primary big"><PlusIcon />Créer un quiz</Link>
        </div>
        {current && (
          <p className="resume">Partie {formatPin(current.pin)} en cours. <Link to="/animer">Reprendre l’animation</Link></p>
        )}
        <Message>{error}</Message>
        {quizzes?.length === 0 && <p>Aucun quiz pour l’instant. Créez le premier !</p>}
        <ul className="quizzes">
          {quizzes?.map((quiz) => (
            <li key={quiz.id}>
              <div className="info">
                <Cover quiz={quiz} />
                <div>
                  <h2>{quiz.title}</h2>
                  <p>{plural(quiz.questions.length, 'question')}</p>
                </div>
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
        {quizzes && !quizzes.some((quiz) => quiz.id === PHOTO_SAMPLE.id) && (
          <button className="button" onClick={() => saveQuiz(PHOTO_SAMPLE).then(refresh, (problem) => setError(errorText(problem)))}>
            <PlusIcon />Remettre le quiz d’échauffement en photos
          </button>
        )}
        <p className="aside">
          Les quiz sont enregistrés dans ce navigateur. Exportez-les pour les garder ou les partager, puis{' '}
          <label className="link">rouvrez un quiz exporté
            <input type="file" accept="application/json,.json" className="visually-hidden" onChange={reopen} />
          </label>.
        </p>
      </main>
    </div>
  );
}

/** Première photo du quiz, ou les quatre couleurs du jeu. */
function Cover({ quiz }: { quiz: SavedQuiz }) {
  const photo = quiz.questions.flatMap((q) => [q.image, ...(q.choiceImages ?? [])]).find(Boolean);
  return (
    <span className="cover" aria-hidden="true">
      {photo ? <img src={photo} alt="" /> : [0, 1, 2, 3].map((i) => <i key={i} className={`c${i}`} />)}
    </span>
  );
}
