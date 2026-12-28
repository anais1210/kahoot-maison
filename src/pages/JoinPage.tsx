import { useState, type ChangeEvent, type FormEvent } from 'react';
import { AVATARS, LIMITS } from '../../shared/quiz.js';
import { Link, Logo, Message } from '../components.jsx';
import { readPhoto } from '../photo.js';
import { navigate } from '../router.js';
import { errorText, joinGame } from '../socket.js';
import { playerSession } from '../storage.js';

export default function JoinPage() {
  const [pin, setPin] = useState(() => new URLSearchParams(location.search).get('pin') ?? '');
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(() => AVATARS[Math.floor(Math.random() * AVATARS.length)]);
  const [photo, setPhoto] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const invited = new URLSearchParams(location.search).has('pin');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      playerSession.set(await joinGame({ pin, name, avatar: photo || avatar }));
      navigate('/jouer');
    } catch (problem) {
      setError(errorText(problem));
      setBusy(false);
    }
  }

  async function pickPhoto(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setError('');
    try {
      setPhoto(await readPhoto(file, 320, true));
    } catch (problem) {
      setError(errorText(problem));
    }
    input.value = '';
  }

  return (
    <div className="page join">
      <header className="topbar">
        <Logo />
        <Link to="/quiz" className="button quiet">Mes quiz</Link>
      </header>
      <main>
        <h1>À vous de jouer&nbsp;!</h1>
        <form className="panel stack" onSubmit={submit}>
          <label>
            Code de la partie
            <input className="pin-input" inputMode="numeric" autoComplete="off" maxLength={7} required
              placeholder="000 000" autoFocus={!invited} value={pin} onChange={(e) => setPin(e.target.value)} />
          </label>
          <label>
            Pseudo
            <input maxLength={LIMITS.name} autoComplete="nickname" required autoFocus={invited}
              value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="photo-picker">
            {photo && <img className="avatar" src={photo} alt="Votre photo" />}
            <label className="button">{photo ? 'Changer la photo' : 'Jouer avec ma photo'}
              <input type="file" accept="image/*" className="visually-hidden" onChange={pickPhoto} />
            </label>
            {photo && <button type="button" className="button" onClick={() => setPhoto('')}>Retirer</button>}
          </div>
          {!photo && <fieldset className="avatars">
            <legend>Ou choisissez une mascotte</legend>
            {AVATARS.map((item) => (
              <label key={item}>
                <input type="radio" name="avatar" checked={item === avatar} onChange={() => setAvatar(item)} />
                <span>{item}</span>
              </label>
            ))}
          </fieldset>}
          {photo && <p className="aside">Votre photo sera visible par les participants, puis effacée après 4 heures.</p>}
          <Message>{error}</Message>
          <button className="button primary big" disabled={busy}>{busy ? 'Connexion…' : 'Rejoindre'}</button>
        </form>
        <p className="aside">Vous animez la soirée ? <Link to="/quiz">Créez votre quiz</Link></p>
      </main>
    </div>
  );
}
