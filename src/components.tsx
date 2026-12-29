import { useEffect, type AnchorHTMLAttributes, CSSProperties, MouseEvent, ReactNode } from 'react';
import type { RankedPlayer, VisibleQuestion } from '../shared/protocol.js';
import type { Gap } from '../shared/ranking.js';
import { choiceLabel, isPhotoAddress } from '../shared/quiz.js';
import { MuteIcon, SoundIcon } from './icons.jsx';
import { navigate } from './router.js';
import { useSoundSetting } from './sound.js';

const SHAPES = [
  { name: 'Triangle', path: <path d="M12 3 22 21H2z" /> },
  { name: 'Losange', path: <path d="M12 1 23 12 12 23 1 12z" /> },
  { name: 'Rond', path: <circle cx="12" cy="12" r="10" /> },
  { name: 'Carré', path: <rect x="3" y="3" width="18" height="18" /> },
];

export const Shape = ({ index }: { index: number }) => (
  <svg className="shape" viewBox="0 0 24 24" role="img" aria-label={SHAPES[index].name}>
    {SHAPES[index].path}
  </svg>
);

export function Link({ to, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  const onClick = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    event.preventDefault();
    navigate(to);
  };
  return <a href={to} onClick={onClick} {...props}>{children}</a>;
}

export const Logo = () => (
  <Link to="/" className="logo"><img src="/icon.svg" alt="" width="32" height="32" />Quiz Maison</Link>
);

export const Message = ({ children }: { children?: ReactNode }) => (children ? <p className="message" role="alert">{children}</p> : null);

export const Connection = ({ online }: { online: boolean }) =>
  online ? null : <p className="connection" role="status">Reconnexion en cours…</p>;

export const formatPin = (pin: string) => `${pin.slice(0, 3)} ${pin.slice(3)}`;
export const formatScore = (score: number) => score.toLocaleString('fr-FR');
export const ordinal = (rank: number) => (rank === 1 ? '1er' : `${rank}e`);
/** « 120 points derrière Malik (2e) », « 40 points d’avance sur Inès », « À égalité avec Tom ». */
export function gapText({ name, rank, points, position }: Gap) {
  if (position === 'tied') return `À égalité avec ${name}`;
  const distance = `${formatScore(points)} point${points > 1 ? 's' : ''}`;
  return position === 'behind' ? `${distance} derrière ${name} (${ordinal(rank)})` : `${distance} d’avance sur ${name}`;
}

export const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;

export function SoundToggle() {
  const { on, toggle } = useSoundSetting();
  const label = on ? 'Couper le son' : 'Activer le son';
  return <button type="button" className="round" title={label} aria-label={label} onClick={toggle}>{on ? <SoundIcon /> : <MuteIcon />}</button>;
}

export const Countdown = ({ seconds }: { seconds: number }) => (
  <div className="countdown" role="timer"><span key={seconds}>{seconds}</span></div>
);

/** Emoji ou photo du joueur ; la taille suit celle du texte. */
export const Avatar = ({ value }: { value: string }) =>
  isPhotoAddress(value) ? <img className="avatar" src={value} alt="" /> : <span>{value}</span>;

export function Ranking({ players }: { players: RankedPlayer[] }) {
  return (
    <ol className="ranking">
      {players.map((player, i) => (
        <li key={player.id} style={{ '--i': i } as CSSProperties}>
          <span className="rank">{player.rank}</span>
          <span className="who"><Avatar value={player.avatar} /> {player.name}</span>
          <strong>{formatScore(player.score)}</strong>
        </li>
      ))}
    </ol>
  );
}

/** Contenu d'une réponse : sa forme, son texte et sa photo éventuelle. */
export function Choice({ question, index }: { question: VisibleQuestion; index: number }) {
  const photo = question.choiceImages?.[index];
  return (
    <>
      {photo && <img className="choice-photo" src={photo} alt={question.choices[index] ? '' : choiceLabel(question, index)} />}
      <span className="choice-text"><Shape index={index} />{question.choices[index]}</span>
    </>
  );
}

export const answersClass = (question: VisibleQuestion, extra = '') =>
  `answers ${extra} ${question.choiceImages?.some(Boolean) ? 'photos' : ''}`;

/** Charge les photos des réponses pendant le décompte, pour qu'elles s'affichent sans attendre. */
export function usePreload(question: VisibleQuestion) {
  useEffect(() => {
    for (const photo of question.choiceImages ?? []) if (photo) new Image().src = photo;
  }, [question]);
}
