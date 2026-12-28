import { useEffect, useState } from 'react';

const INTRO_MS = 1200;
const STEP_MS = 2000;
const SUSPENSE_MS = 1500; // attente supplémentaire avant de révéler le vainqueur
/** Temps entre la 2e place et le vainqueur, le temps d'un roulement de tambour. */
export const DRUMROLL_MS = STEP_MS + SUSPENSE_MS;

/** Moment où chaque place apparaît, de la 4e à la 1re : `[4e, 3e, 2e, 1re]`. */
function timeline(playerCount: number): number[] {
  const steps = Math.min(4, playerCount);
  return Array.from({ length: steps }, (_, i) => (
    INTRO_MS + i * STEP_MS + (i === steps - 1 && steps > 1 ? SUSPENSE_MS : 0)
  ));
}

/** Meilleure place déjà révélée : 5 au départ, puis 4, 3, 2 et 1. */
export function useReveal(playerCount: number): number {
  const steps = Math.min(4, playerCount);
  const [place, setPlace] = useState(steps + 1);
  useEffect(() => {
    const timers = timeline(playerCount).map((delay, i) => setTimeout(() => setPlace(steps - i), delay));
    return () => timers.forEach(clearTimeout);
  }, [playerCount, steps]);
  return place;
}
