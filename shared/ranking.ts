import type { RankedPlayer } from './protocol.js';

/** Écart avec le joueur juste devant ou, pour le premier, avec son poursuivant. */
export interface Gap {
  name: string;
  rank: number;
  points: number;
  position: 'behind' | 'ahead' | 'tied';
}

/** `ranking` est trié du meilleur au moins bon. */
export function gapOf(ranking: RankedPlayer[], index: number): Gap | null {
  const me = ranking[index];
  const other = ranking[index - 1] ?? ranking[index + 1];
  if (!me || !other) return null;
  const points = Math.abs(other.score - me.score);
  if (!points && !me.score) return null; // personne n'a encore marqué
  const position = !points ? 'tied' : index > 0 ? 'behind' : 'ahead';
  return { name: other.name, rank: other.rank, points, position };
}
