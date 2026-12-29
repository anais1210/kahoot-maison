import { useEffect, useState, type CSSProperties } from 'react';
import type { RankedPlayer } from '../shared/protocol.js';
import { gapOf } from '../shared/ranking.js';
import { Avatar, formatScore, gapText } from './components.jsx';
import { play } from './sound.js';

const LANES = 5;
const START_MS = 700; // on voit l'ancien classement avant le départ
const RACE_MS = 2600;

/** Avancement de la course, de 0 à 1. */
function useRace() {
  const [progress, setProgress] = useState(() => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0));
  // Une seule course par affichage : l'effet ne dépend de rien.
  useEffect(() => {
    if (progress === 1) return;
    let frame: number;
    let silence = () => {};
    const sound = setTimeout(() => { silence = play('race', RACE_MS / 1000); }, START_MS);
    const start = performance.now() + START_MS;
    const tick = (now: number) => {
      const next = Math.min(1, Math.max(0, (now - start) / RACE_MS));
      setProgress(next);
      if (next < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(sound);
      silence();
    };
  }, []);
  return progress;
}

/** Chaque joueur part de son ancien score et avance jusqu'au nouveau ; les dépassements se font en direct. */
export function Race({ players }: { players: RankedPlayer[] }) {
  const progress = useRace();
  const longest = Math.max(...players.map((player) => player.gained));
  const travelled = longest * (1 - (1 - progress) ** 2);
  const max = Math.max(1, players[0]?.score ?? 0);

  // Tous avancent à la même vitesse : ceux qui ont gagné moins de points s'arrêtent plus tôt.
  const runners = players.map((player, finish) => ({
    ...player,
    finish,
    before: player.score - player.gained,
    points: Math.round(player.score - player.gained + Math.min(player.gained, travelled)),
  }));
  const starters = new Set([...runners].sort((a, b) => b.before - a.before || a.finish - b.finish).slice(0, LANES).map((r) => r.id));
  const position = new Map(
    [...runners].sort((a, b) => b.points - a.points || a.finish - b.finish).map((runner, i) => [runner.id, i]),
  );

  return (
    <ol className="race" style={{ '--lanes': Math.min(LANES, players.length) } as CSSProperties}>
      {runners.filter((runner) => runner.finish < LANES || starters.has(runner.id)).map((runner) => {
        const place = position.get(runner.id)!;
        const gap = progress === 1 ? gapOf(players, runner.finish) : null;
        return (
          <li key={runner.id} className={place < LANES ? '' : 'out'}
            style={{ '--place': Math.min(place, LANES), '--run': runner.points / max } as CSSProperties}>
            <span className="rank">{progress === 1 ? runner.rank : place + 1}</span>
            <span className="who">{runner.name}{gap && <small>{gapText(gap)}</small>}</span>
            <span className="track">
              <i className={`c${runner.finish % 4}`} />
              <b><Avatar value={runner.avatar} /></b>
            </span>
            <span className="points">
              <strong>{formatScore(runner.points)}</strong>
              {runner.gained > 0 && <span className="gain">+{formatScore(runner.gained)}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
