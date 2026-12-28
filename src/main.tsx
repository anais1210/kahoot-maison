import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque';
import './styles.css';
import { usePath } from './router.js';
import JoinPage from './pages/JoinPage.jsx';
import QuizListPage from './pages/QuizListPage.jsx';
import ImportPage from './pages/ImportPage.jsx';
import EditorPage from './pages/EditorPage.jsx';
import HostPage from './pages/HostPage.jsx';
import PlayPage from './pages/PlayPage.jsx';

function App() {
  const path = usePath();
  if (path === '/quiz') return <QuizListPage />;
  if (path === '/quiz/importer') return <ImportPage />;
  if (path.startsWith('/quiz/')) return <EditorPage key={path} id={path.slice('/quiz/'.length)} />;
  if (path === '/animer') return <HostPage />;
  if (path === '/jouer') return <PlayPage />;
  return <JoinPage />;
}

createRoot(document.getElementById('root')!).render(<App />);
