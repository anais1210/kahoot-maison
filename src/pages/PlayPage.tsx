import { useEffect, useRef, useState } from 'react';
import type { Gap } from '../../shared/ranking.js';
import { choiceLabel } from '../../shared/quiz.js';
import type { RankedPlayer } from '../../shared/protocol.js';
import { Avatar, Connection, Countdown, Link, Logo, Message, Choice, SoundToggle, answersClass, formatScore, gapText, ordinal, usePreload } from '../components.jsx';
import { useReveal } from '../podium.js';
import { navigate } from '../router.js';
import { play, vibrate } from '../sound.js';
import { useGame, useServerNow, type LivePlayer, type Send } from '../socket.js';
import { playerSession } from '../storage.js';

export default function PlayPage() {
  const [session] = useState(playerSession.get);
  const [lost, setLost] = useState('');
  const { view, online, error, send } = useGame('player', session, (message) => {
    playerSession.clear();
    setLost(message);
  });

  // Après un rechargement en fin de partie, inutile de rejouer l'attente du podium.
  const live = useRef(false);
  if (view && view.phase !== 'final') live.current = true;

  if (!session || lost) {
    return (
      <div className="page"><header className="topbar"><Logo /></header>
        <main><h1>Vous n’êtes dans aucune partie</h1><Message>{lost}</Message><Link to="/" className="button primary">Entrer un code</Link></main>
      </div>
    );
  }
  if (!view?.me) return <div className="page center"><p>Connexion à la partie…</p></div>;

  const { me } = view;
  const leave = () => {
    if (view.phase === 'final') {
      playerSession.clear();
      navigate('/');
    } else if (confirm('Quitter la partie ? Votre score sera perdu.')) send({ type: 'leave' });
  };

  return (
    <div className="page play">
      <header className="topbar">
        <strong><Avatar value={me.avatar} /> {me.name}</strong>
        <div className="actions">
          <span>{formatScore(me.score)} pts</span>
          <SoundToggle />
          <button className="button quiet" onClick={leave}>Quitter</button>
        </div>
      </header>
      {view.phase === 'question' && view.gap && <p className="gap strip">{gapText(view.gap)}</p>}
      <Connection online={online} />
      <Message>{error}</Message>
      <Screen key={`${view.phase}${view.index}`} view={view} me={me} suspense={live.current} online={online} send={send} />
    </div>
  );
}

interface ScreenProps<V = LivePlayer> {
  view: V;
  online: boolean;
  send: Send<'player'>;
}

function Screen({ view, me, suspense, online, send }: ScreenProps & { me: RankedPlayer; suspense: boolean }) {
  const { result, phase, gap } = view;
  const answered = phase === 'reveal' && result !== null && result.choice !== null;
  const correct = Boolean(result?.correct);
  useEffect(() => {
    if (!answered) return;
    play(correct ? 'good' : 'bad');
    vibrate(correct ? [40, 60, 40] : 200);
  }, [answered, correct]);
  if (view.phase === 'question') return <Question view={view} online={online} send={send} />;

  if (view.phase === 'reveal') {
    const status = !result || result.choice === null ? 'none' : result.correct ? 'good' : 'bad';
    return (
      <main className={`feedback ${status}`} aria-live="polite">
        <h1>{{ good: 'Bien joué !', bad: 'Raté…', none: 'Pas de réponse' }[status]}</h1>
        {status === 'good' && result && view.question.points > 0 && <p className="big-score">+{formatScore(result.gained)}</p>}
        {result && result.streak > 1 && <p>{result.streak} bonnes réponses d’affilée</p>}
        {status !== 'good' && (
          <p>Il fallait répondre : <strong>{view.correct.map((i) => choiceLabel(view.question, i)).join(' ou ')}</strong></p>
        )}
        <p>Vous êtes {ordinal(me.rank)} sur {view.playerCount}</p>
        {gap && <p className="gap">{gapText(gap)}</p>}
      </main>
    );
  }
  if (phase === 'final') return <Final me={me} gap={gap} playerCount={view.playerCount} suspense={suspense} />;
  return (
    <main className="feedback">
      <span className="mascot"><Avatar value={me.avatar} /></span>
      <h1>{phase === 'lobby' ? 'Vous êtes dans la partie !' : `Vous êtes ${ordinal(me.rank)}`}</h1>
      {phase === 'leaderboard' && gap && <p className="gap">{gapText(gap)}</p>}
      <p>{phase === 'lobby' ? 'Votre pseudo s’affiche sur l’écran de l’animateur.' : 'La prochaine question arrive…'}</p>
    </main>
  );
}

/** Le résultat s'affiche en même temps que le vainqueur sur le grand écran. */
function Final({ me, gap, playerCount, suspense }: { me: RankedPlayer; gap: Gap | null; playerCount: number; suspense: boolean }) {
  const revealed = useReveal(playerCount);
  const done = !suspense || revealed <= 1;
  const winner = suspense && done && me.rank === 1;
  useEffect(() => {
    if (!winner) return;
    vibrate([80, 60, 80, 60, 240]);
    return play('win');
  }, [winner]);
  return (
    <main className="feedback" aria-live="polite">
      <span className={`mascot ${done ? 'big' : 'waiting'}`}>{done && me.rank === 1 && <i className="crown">👑</i>}<Avatar value={me.avatar} /></span>
      {done ? (
        <>
          <h1>{me.rank === 1 ? 'Victoire !' : me.rank <= 3 ? 'Sur le podium !' : 'Partie terminée'}</h1>
          <p className="big-score">{ordinal(me.rank)} sur {playerCount}</p>
          <p>{formatScore(me.score)} points</p>
          {gap && <p className="gap">{gapText(gap)}</p>}
        </>
      ) : (
        <>
          <h1>Roulement de tambour…</h1>
          <p>Le podium se dévoile sur l’écran de l’animateur.</p>
        </>
      )}
    </main>
  );
}

function Question({ view, online, send }: ScreenProps<Extract<LivePlayer, { phase: 'question' }>>) {
  const now = useServerNow(view);
  const [pending, setPending] = useState<number | null>(null);
  const { question } = view;
  usePreload(question);
  const chosen = view.choice ?? pending;
  const remaining = view.endsAt - now;

  if (now < view.startsAt) {
    return (
      <main className="feedback">
        <p>Question {view.index + 1} sur {view.total}</p>
        <h1>{question.text}</h1>
        <Countdown seconds={Math.ceil((view.startsAt - now) / 1000)} />
      </main>
    );
  }
  if (view.choice !== null) {
    return (
      <main className="feedback">
        <div className={`answer c${view.choice}`}><Choice question={question} index={view.choice} /></div>
        <h1>C’est noté !</h1>
        <p>On attend les autres joueurs…</p>
      </main>
    );
  }
  if (remaining <= 0) return <main className="feedback"><h1>Temps écoulé !</h1></main>;

  function answer(choice: number) {
    if (!send({ type: 'answer', index: view.index, choice })) return;
    setPending(choice);
    play('answer');
    vibrate(25);
    setTimeout(() => setPending(null), 3000); // sans confirmation, on peut réessayer
  }

  return (
    <main className="stage">
      <h1 className="question">{question.text}</h1>
      <div className="timer-bar"><i style={{ transform: `scaleX(${remaining / (question.duration * 1000)})` }} /></div>
      <div className={answersClass(question, 'tall')}>
        {question.choices.map((_, i) => (
          <button key={i} className={`answer c${i}`} disabled={!online || chosen !== null} onClick={() => answer(i)}>
            <Choice question={question} index={i} />
          </button>
        ))}
      </div>
    </main>
  );
}
