import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Message } from './components.jsx';
import { readPhoto } from './photo.js';
import { errorText } from './socket.js';

const SIZE = 320;

interface SelfiePickerProps {
  photo: string;
  /** Mascotte affichée tant qu'il n'y a pas de photo. */
  fallback: string;
  onChange: (photo: string) => void;
}

/** Photo du joueur : prise sur le moment ou choisie dans l'appareil. */
export function SelfiePicker({ photo, fallback, onChange }: SelfiePickerProps) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  // Sur téléphone, on ouvre l'appareil photo habituel, côté selfie. La caméra dans la page
  // ne sert que sur ordinateur, où un champ de fichier ne permet pas de se photographier.
  const live = Boolean(navigator.mediaDevices?.getUserMedia) && !matchMedia('(pointer: coarse)').matches;

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setError('');
    try {
      onChange(await readPhoto(file, SIZE, true));
    } catch (problem) {
      setError(errorText(problem));
    }
    input.value = '';
  }

  const shoot = photo ? 'Refaire le selfie' : 'Prendre un selfie';
  return (
    <div className="selfie">
      <div className="selfie-frame">{photo ? <img src={photo} alt="Votre photo" /> : <span aria-hidden="true">{fallback}</span>}</div>
      <div className="stack">
        {live ? (
          <button type="button" className="button accent" onClick={() => { setError(''); setOpen(true); }}>{shoot}</button>
        ) : (
          <label className="button accent">{shoot}
            <input type="file" accept="image/*" capture="user" className="visually-hidden" onChange={pick} />
          </label>
        )}
        <label className="button">Choisir une photo
          <input type="file" accept="image/*" className="visually-hidden" onChange={pick} />
        </label>
      </div>
      <Message>{error}</Message>
      {open && (
        <Camera onClose={(problem) => { setOpen(false); setError(problem ?? ''); }}
          onPhoto={(taken) => { setOpen(false); onChange(taken); }} />
      )}
    </div>
  );
}

const cameraError = (error: unknown) => {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') return 'L’accès à l’appareil photo est refusé. Autorisez-le dans le navigateur, ou choisissez une photo.';
  if (name === 'NotFoundError') return 'Aucun appareil photo trouvé. Choisissez une photo.';
  return 'L’appareil photo ne répond pas. Choisissez une photo.';
};

function Camera({ onClose, onPhoto }: { onClose: (error?: string) => void; onPhoto: (photo: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    let stream: MediaStream | undefined;
    let closed = false;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    dialog.current?.showModal();
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } }, audio: false })
      .then((opened) => {
        stream = opened;
        if (closed) stop(); // fenêtre fermée pendant la demande d'autorisation
        else if (video.current) video.current.srcObject = opened;
      })
      .catch((error: unknown) => { if (!closed) close.current(cameraError(error)); });
    return () => {
      closed = true;
      stop();
    };
  }, []);

  async function capture() {
    try {
      onPhoto(await readPhoto(video.current!, SIZE, true));
    } catch (problem) {
      onClose(errorText(problem));
    }
  }

  return (
    <dialog ref={dialog} className="camera" aria-label="Appareil photo" onClose={() => onClose()}>
      <video ref={video} autoPlay playsInline muted onLoadedData={() => setReady(true)} />
      <p>{ready ? 'Souriez !' : 'Autorisez l’appareil photo si le navigateur le demande.'}</p>
      <div className="actions">
        <button type="button" className="button quiet" onClick={() => onClose()}>Annuler</button>
        <button type="button" className="button primary big" disabled={!ready} onClick={capture}>Prendre la photo</button>
      </div>
    </dialog>
  );
}
