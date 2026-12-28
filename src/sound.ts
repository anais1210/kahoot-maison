import { useEffect, useRef, useSyncExternalStore } from 'react';

/** Effets sonores synthétisés dans le navigateur : aucun fichier audio à charger. */
interface Tone { at?: number; length: number; type?: OscillatorType; volume?: number; slideTo?: number }
interface Noise { at?: number; length: number; volume?: number; tone?: number; attack?: number }

class Synth {
  constructor(readonly context: BaseAudioContext, readonly output: AudioNode, readonly start: number) {}

  tone(frequency: number, { at = 0, length, type = 'triangle', volume = 0.3, slideTo }: Tone) {
    const begin = this.start + at;
    const oscillator = this.context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, begin);
    if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, begin + length);
    oscillator.connect(this.#envelope(begin, length, volume, 0.008));
    oscillator.start(begin);
    oscillator.stop(begin + length);
  }

  noise({ at = 0, length, volume = 0.3, tone = 1200, attack = 0.005 }: Noise) {
    const begin = this.start + at;
    const buffer = this.context.createBuffer(1, Math.ceil(this.context.sampleRate * length), this.context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const filter = this.context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = tone;
    filter.Q.value = 0.6;
    source.connect(filter).connect(this.#envelope(begin, length, volume, attack));
    source.start(begin);
  }

  #envelope(begin: number, length: number, volume: number, attack: number) {
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0.0001, begin);
    gain.gain.exponentialRampToValueAtTime(volume, begin + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, begin + length);
    gain.connect(this.output);
    return gain;
  }
}

const notes = (synth: Synth, frequencies: number[], gap: number, tone: Tone) =>
  frequencies.forEach((frequency, i) => synth.tone(frequency, { ...tone, at: (tone.at ?? 0) + i * gap }));

/** `seconds` : durée voulue, pour les sons calés sur une animation. */
export const SOUNDS = {
  join: (s: Synth) => s.tone(520, { length: 0.16, slideTo: 1040 }),
  tick: (s: Synth) => s.tone(740, { length: 0.12, volume: 0.35 }),
  go: (s: Synth) => notes(s, [784, 1175], 0.09, { length: 0.35 }),
  hurry: (s: Synth) => { s.tone(1100, { length: 0.07, type: 'square', volume: 0.1 }); s.tone(1100, { at: 0.13, length: 0.07, type: 'square', volume: 0.07 }); },
  answer: (s: Synth) => s.tone(1250, { length: 0.09, type: 'sine', volume: 0.22 }),
  reveal: (s: Synth) => { s.tone(196, { length: 1, volume: 0.3 }); notes(s, [392, 494, 587], 0.07, { length: 0.8, volume: 0.18 }); },
  race: (s: Synth, seconds: number) => {
    // Un galop qui accélère, puis l'arrivée.
    for (let at = 0, gap = 0.2; at < seconds; at += gap, gap = Math.max(0.09, gap * 0.95)) {
      s.tone(260 + (at / seconds) * 420, { at, length: 0.08, type: 'square', volume: 0.09 });
      s.noise({ at, length: 0.05, volume: 0.16, tone: 900 });
    }
    notes(s, [784, 988, 1319], 0.08, { at: seconds, length: 0.4, volume: 0.24 });
  },
  step: (s: Synth, place: number) => {
    s.tone(140, { length: 0.4, slideTo: 55, type: 'sine', volume: 0.7 });
    const root = [392, 330, 262][place - 2] ?? 262;
    notes(s, [root, root * 1.25, root * 1.5], 0.06, { at: 0.45, length: 0.7, volume: 0.2 });
  },
  drumroll: (s: Synth, seconds: number) => {
    for (let at = 0; at < seconds; at += 0.055) {
      s.noise({ at, length: 0.08, volume: 0.25 + 1.4 * (at / seconds) ** 2, tone: 320 });
    }
  },
  win: (s: Synth) => {
    s.noise({ length: 1.4, volume: 0.35, tone: 5000 }); // cymbale
    notes(s, [523, 523, 523], 0.13, { length: 0.14, type: 'sawtooth', volume: 0.13 });
    for (const frequency of [523, 659, 784, 1047]) s.tone(frequency, { at: 0.42, length: 1.6, type: 'sawtooth', volume: 0.09 });
    // Applaudissements : une foule de petits claquements qui s'éteint.
    for (let i = 0; i < 170; i++) {
      const at = 0.5 + Math.random() ** 1.4 * 3.4;
      s.noise({ at, length: 0.045, volume: 0.2 * (1 - at / 4.2), tone: 1100 + Math.random() * 1400 });
    }
  },
  good: (s: Synth) => notes(s, [659, 784, 1047], 0.09, { length: 0.35 }),
  bad: (s: Synth) => notes(s, [294, 208], 0.18, { length: 0.35, type: 'sawtooth', volume: 0.13 }),
};

export type SoundName = keyof typeof SOUNDS;
export const createSynth = (context: BaseAudioContext, output: AudioNode, start: number) => new Synth(context, output, start);

// Réglage : son actif chez l'animateur, coupé par défaut sur les téléphones
// pour éviter la cacophonie quand tout le monde joue dans la même pièce.
const settingKey = () => (location.pathname === '/jouer' ? 'quiz-maison:sound-player' : 'quiz-maison:sound-host');
const isOn = () => (localStorage.getItem(settingKey()) ?? (location.pathname === '/jouer' ? 'off' : 'on')) === 'on';

const VOLUME = 1.4;
let context: AudioContext | undefined;
let master: GainNode | undefined;
const watchers = new Set<() => void>();

/** Les navigateurs n'autorisent le son qu'après une action de l'utilisateur. */
function unlock() {
  if (!context) {
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = VOLUME;
    // Limite le volume quand plusieurs sons se superposent.
    master.connect(context.createDynamicsCompressor()).connect(context.destination);
  }
  if (context.state !== 'running') context.resume().catch(() => {});
}
window.addEventListener('pointerdown', unlock);
window.addEventListener('keydown', unlock);

/** Joue un son et renvoie de quoi l'interrompre. */
export function play(name: SoundName, value = 0): () => void {
  // Sans son autorisé, on ne met rien en attente : tout partirait d'un coup au premier clic.
  if (!isOn() || !context || !master || context.state !== 'running') return () => {};
  const { currentTime } = context;
  const output = context.createGain();
  output.connect(master);
  SOUNDS[name](new Synth(context, output, currentTime + 0.01), value);
  return () => {
    output.gain.setTargetAtTime(0, context!.currentTime, 0.04);
    setTimeout(() => output.disconnect(), 300);
  };
}

export function useSoundSetting() {
  const on = useSyncExternalStore((notify) => {
    watchers.add(notify);
    return () => watchers.delete(notify);
  }, isOn);
  const toggle = () => {
    localStorage.setItem(settingKey(), on ? 'off' : 'on');
    if (master && context) master.gain.setTargetAtTime(on ? 0 : VOLUME, context.currentTime, 0.02);
    watchers.forEach((notify) => notify());
    if (!on) play('good');
  };
  return { on, toggle };
}

/** Joue un son à chaque fois que `count` augmente. */
export function useSoundOnIncrease(name: SoundName, count: number) {
  const previous = useRef(count);
  useEffect(() => {
    if (count > previous.current) play(name);
    previous.current = count;
  }, [name, count]);
}

/** Vibration courte, sur les téléphones qui la proposent. */
export const vibrate = (pattern: number | number[]) => { navigator.vibrate?.(pattern); };
