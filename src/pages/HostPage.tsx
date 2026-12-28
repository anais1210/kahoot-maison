import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { VisibleQuestion } from '../../shared/protocol.js';
import { GRACE_MS } from '../../shared/quiz.js';
import { Avatar, Connection, Countdown, Link, Logo, Message, Choice, Ranking, answersClass, formatPin, formatScore, plural, usePreload } from '../components.jsx';
import { navigate } from '../router.js';
import { useGame, useServerNow, type LiveHost, type Send } from '../socket.js';
import { hostSession } from '../storage.js';

export default function HostPage() {
  const [session] = useState(hostSession.get);
  const [lost, setLost] = useState('');
  const { view, online, error, send } = useGame('host', session, (message) => {
    hostSession.clear();
    setLost(message);
  });

  // Fin du temps : l'écran de l'animateur déclenche la correction.
  useEffect(() => {
    if (!online || view?.phase !== 'question') return;
    const wait = view.endsAt + GRACE_MS + 100 - (Date.now() + view.offset);
    const from = { phase: view.phase, index: view.index };
    const timer = setTimeout(() => send({ type: 'advance', from }), Math.max(0, wait));
    return () => clearTimeout(timer);
  }, [online, view, send]);

  if (!session || lost) {
    return (
      <div className="page"><header className="topbar"><Logo /></header>
        <main><h1>Aucune partie en cours</h1><Message>{lost}</Message><Link to="/quiz" className="button primary">Choisir un quiz</Link></main>
      </div>
    );
  }
  if (!view) return <div className="page center"><p>Connexion à la partie…</p></div>;

  const { phase, index } = view;
  const advance = () => send({ type: 'advance', from: { phase, index } });
  function quit() {
    if (phase === 'final') hostSession.clear();
    else if (!confirm('Quitter l’animation ? Vous pourrez la reprendre depuis « Mes quiz ».')) return;
    navigate('/quiz');
  }
  return (
    <div className="page host">
      <header className="topbar">
        <span>{view.phase === 'lobby' ? view.title : `Question ${view.index + 1} sur ${view.total}`}</span>
        <div className="actions">
          {view.phase !== 'lobby' && view.phase !== 'final' && <span>Code <strong>{formatPin(view.pin)}</strong></span>}
          <button className="button quiet" onClick={quit}>Quitter</button>
        </div>
      </header>
      <Connection online={online} />
      <Message>{error}</Message>
      <Screen key={`${phase}${index}`} view={view} online={online} advance={advance} send={send} />
    </div>
  );
}

interface ScreenProps<V = LiveHost> {
  view: V;
  online: boolean;
  advance: () => void;
}
type LobbyProps = ScreenProps & { send: Send<'host'> };
type During<P extends LiveHost['phase']> = Extract<LiveHost, { phase: P }>;

function Screen({ view, ...props }: LobbyProps) {
  switch (view.phase) {
    case 'lobby': return <Lobby view={view} {...props} />;
    case 'question': return <Question view={view} {...props} />;
    case 'reveal': return <Reveal view={view} {...props} />;
    case 'leaderboard': return <Leaderboard view={view} {...props} />;
    case 'final': return <Final view={view} />;
  }
}

function Lobby({ view, online, advance, send }: LobbyProps) {
  const [qr, setQr] = useState('');
  const joinUrl = `${location.origin}/?pin=${view.pin}`;
  useEffect(() => {
    QRCode.toString(joinUrl, { type: 'svg', margin: 0, color: { dark: '#211c33', light: '#ffffff' } }).then(setQr);
  }, [joinUrl]);

  return (
    <main className="lobby">
      <section className="invite">
        <div>
          <p>Rendez-vous sur <strong>{location.host}</strong> avec le code</p>
          <p className="pin">{formatPin(view.pin)}</p>
        </div>
        <img className="qr" alt="QR code pour rejoindre la partie" src={`data:image/svg+xml,${encodeURIComponent(qr)}`} />
      </section>
      <div className="heading">
        <h1>{view.players.length ? plural(view.players.length, 'joueur') : 'En attente des joueurs…'}</h1>
        <button className="button primary big" disabled={!online || !view.players.length} onClick={advance}>Commencer</button>
      </div>
      <ul className="players">
        {view.players.map((player) => (
          <li key={player.id}>
            <button title={`Exclure ${player.name}`} aria-label={`Exclure ${player.name}`}
              onClick={() => confirm(`Exclure ${player.name} ?`) && send({ type: 'kick', id: player.id })}>
              <Avatar value={player.avatar} /> {player.name}
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}

const Picture = ({ question }: { question: VisibleQuestion }) => (question.image ? <img className="picture" src={question.image} alt="" /> : null);

function Question({ view, online, advance }: ScreenProps<During<'question'>>) {
  const now = useServerNow(view);
  const { question } = view;
  usePreload(question);
  const ready = now >= view.startsAt;
  const remaining = Math.max(0, view.endsAt - now);

  return (
    <main className="stage">
      <h1 className="question">{question.text}</h1>
      {!ready ? (
        <>
          {question.points !== 1 && <p className="badge">{question.points ? 'Points doublés !' : 'Question sans points'}</p>}
          <Picture question={question} />
          <Countdown seconds={Math.ceil((view.startsAt - now) / 1000)} />
        </>
      ) : (
        <>
          <div className="timer-bar"><i style={{ transform: `scaleX(${remaining / (question.duration * 1000)})` }} /></div>
          <div className="stage-middle">
            <p className="figure"><strong>{Math.ceil(remaining / 1000)}</strong>secondes</p>
            <Picture question={question} />
            <p className="figure"><strong>{view.answered}/{view.playerCount}</strong>réponses</p>
          </div>
          <div className={answersClass(question)}>
            {question.choices.map((_, i) => (
              <div key={i} className={`answer c${i}`}><Choice question={question} index={i} /></div>
            ))}
          </div>
          <button className="button end" disabled={!online} onClick={advance}>Terminer la question</button>
        </>
      )}
    </main>
  );
}

function Reveal({ view, online, advance }: ScreenProps<During<'reveal'>>) {
  const { question, counts, correct } = view;
  const max = Math.max(1, ...counts);
  return (
    <main className="stage">
      <h1 className="question">{question.text}</h1>
      <div className="results">
        {question.choices.map((_, i) => (
          <div key={i} className={`result ${correct.includes(i) ? 'good' : 'bad'}`}>
            <div className={`answer c${i}`}><Choice question={question} index={i} />{correct.includes(i) && <b>Bonne réponse</b>}</div>
            <div className="bar"><i className={`c${i}`} style={{ width: `${(counts[i] / max) * 100}%` }} /></div>
            <strong>{counts[i]}</strong>
          </div>
        ))}
      </div>
      <button className="button primary big end" disabled={!online} onClick={advance}>
        {view.index === view.total - 1 ? 'Voir le podium' : 'Voir le classement'}
      </button>
    </main>
  );
}

const Leaderboard = ({ view, online, advance }: ScreenProps) => (
  <main className="stage">
    <h1>Classement</h1>
    <Ranking players={view.players.slice(0, 5)} showGain />
    <button className="button primary big end" disabled={!online} onClick={advance}>Question suivante</button>
  </main>
);

function Final({ view }: { view: LiveHost }) {
  const [first, second, third] = view.players;
  return (
    <main className="stage">
      <h1>{first ? `Bravo ${first.name} !` : 'Partie terminée'}</h1>
      <div className="podium">
        {([[second, 2], [first, 1], [third, 3]] as const).map(([player, place]) => player && (
          <div key={place} className={`step p${place}`}>
            <span className="mascot"><Avatar value={player.avatar} /></span>
            <strong>{player.name}</strong>
            <span>{formatScore(player.score)} points</span>
            <div>{player.rank}</div>
          </div>
        ))}
      </div>
      {view.players.length > 3 && <Ranking players={view.players.slice(3)} />}
    </main>
  );
}
