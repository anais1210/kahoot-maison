// Messages échangés par WebSocket, communs au navigateur et au serveur.
import type { Question, Quiz } from './quiz.js';
import type { Gap } from './ranking.js';

export type Role = 'host' | 'player';
export type Phase = 'lobby' | 'question' | 'reveal' | 'leaderboard' | 'final';

export interface HostSession { pin: string; token: string }
export interface PlayerSession extends HostSession { id: string }

/** Étape affichée au moment du clic : évite d'en sauter une par double clic. */
export interface Step { phase: Phase; index: number }

export type RequestMessage =
  | { type: 'image'; data: string }
  | { type: 'create'; quiz: Quiz }
  | { type: 'join'; pin: string; name: string; avatar: string };

export type HostMessage = { type: 'advance'; from: Step } | { type: 'kick'; id: string };
export type PlayerMessage = { type: 'answer'; index: number; choice: number } | { type: 'leave' };
export type ResumeMessage = { type: 'resume'; role: Role } & HostSession & Partial<PlayerSession>;
export type ClientMessage = RequestMessage | ResumeMessage | HostMessage | PlayerMessage;

/** Contenu non fiable : le type est annoncé, chaque champ reste à vérifier. */
export type Untrusted<T> = T extends unknown
  ? { [K in keyof T]?: K extends 'type' ? T[K] : unknown }
  : never;

export interface RankedPlayer {
  id: string;
  name: string;
  avatar: string;
  score: number;
  gained: number;
  rank: number;
}

export interface AnswerResult {
  choice: number | null;
  correct: boolean;
  streak: number;
  gained: number;
  score: number;
}

export type VisibleQuestion = Omit<Question, 'correct'>;

export type PhaseView =
  | { phase: 'lobby' | 'leaderboard' | 'final' }
  | { phase: 'question'; question: VisibleQuestion; startsAt: number; endsAt: number }
  | { phase: 'reveal'; question: VisibleQuestion; correct: number[] };

export interface BaseView {
  type: 'state';
  /** Commit déployé côté serveur, ou chaîne vide en local. */
  version: string;
  pin: string;
  now: number;
  title: string;
  total: number;
  playerCount: number;
  index: number;
}

export interface HostFields {
  role: 'host';
  players: RankedPlayer[];
  answered: number;
  /** Nombre de réponses par choix, rempli pendant la correction. */
  counts: number[];
}

export interface PlayerFields {
  role: 'player';
  me: RankedPlayer | null;
  gap: Gap | null;
  /** Réponse déjà enregistrée pour la question en cours. */
  choice: number | null;
  result: AnswerResult | null;
}

export type HostView = BaseView & HostFields & PhaseView;
export type PlayerView = BaseView & PlayerFields & PhaseView;
export type GameView = HostView | PlayerView;

export type ErrorCode = 'invalid' | 'late' | 'session' | 'config' | 'server';

export type ServerMessage =
  | GameView
  | { type: 'session'; pin: string; token: string; id?: string }
  | { type: 'answers'; index: number; answered: number }
  | { type: 'answered'; index: number; choice: number }
  | { type: 'error'; code: ErrorCode; message: string };
