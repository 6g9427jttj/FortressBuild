/**
 * Sound effects. All sounds are synthesised with the Web Audio API, so there are no audio files:
 * a sound is a few oscillators (`tone`) and filtered noise (`hiss`) shaped by a volume envelope.
 *
 * Browsers only allow audio after the person has interacted with the page, so nothing is created
 * until `unlock()` runs (main.js calls it on the first tap or key press). Until then, `play()`
 * quietly does nothing. The mute setting is remembered in localStorage.
 *
 * Imported by main.js. It does not know about the game: callers pass the name of a sound.
 */
let ctx;
let master;
let noise;
let muted = false;
try {
  muted = localStorage.getItem('fb-muted') === '1';
} catch {}
const last = {};

// Browsers only allow sound after the player has interacted with the page.
export function unlock() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  try {
    localStorage.setItem('fb-muted', muted ? '1' : '0');
  } catch {}
  return muted;
}

/**
 * A gain node that starts at `volume` and fades out exponentially, wired to the master volume.
 * @param {number} volume Starting gain, 0..1.
 * @param {number} start Audio-clock time in seconds when the sound starts.
 * @param {number} length Fade-out time in seconds.
 * @returns {GainNode} Connect a sound source to it.
 */
function envelope(volume, start, length) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(volume, start);
  g.gain.exponentialRampToValueAtTime(0.001, start + length);
  g.connect(master);
  return g;
}

/**
 * Play one oscillator whose pitch glides from `from` to `to` hertz.
 * @param {OscillatorType} type 'sine', 'square', 'triangle' or 'sawtooth'.
 * @param {number} from Starting frequency in Hz.
 * @param {number} to Ending frequency in Hz.
 * @param {number} length Duration in seconds.
 * @param {number} volume Starting gain, 0..1.
 * @param {number} [delay] Seconds to wait before it starts (used to play short melodies).
 */
function tone(type, from, to, length, volume, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + length);
  o.connect(envelope(volume, t, length));
  o.start(t);
  o.stop(t + length);
}

/**
 * Play low-pass filtered white noise: wind, explosions and the thud of a hit.
 * @param {number} frequency Low-pass cut-off in Hz. Low is a rumble, high is a crackle.
 * @param {number} length Duration in seconds.
 * @param {number} volume Starting gain, 0..1.
 */
function hiss(frequency, length, volume) {
  const t = ctx.currentTime;
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = frequency;
  s.connect(f);
  f.connect(envelope(volume, t, length));
  s.start(t);
  s.stop(t + length);
}

const SOUNDS = {
  fire: () => { hiss(900, 0.5, 0.9); tone('sine', 130, 40, 0.5, 0.8); },
  boom: () => { hiss(600, 0.9, 1); tone('sine', 90, 30, 0.8, 0.9); },
  break: () => { hiss(1400, 0.25, 0.5); tone('square', 160, 60, 0.15, 0.15); },
  hit: () => hiss(3500, 0.07, 0.18),
  arrow: () => tone('triangle', 900, 300, 0.12, 0.12),
  place: () => tone('square', 220, 150, 0.08, 0.12),
  deny: () => tone('sawtooth', 140, 90, 0.18, 0.15),
  deploy: () => { tone('sawtooth', 220, 220, 0.12, 0.12); tone('sawtooth', 330, 330, 0.2, 0.12, 0.1); },
  stolen: () => [0, 0.18, 0.36].forEach((d) => tone('square', 660, 440, 0.16, 0.18, d)),
  returned: () => { tone('triangle', 440, 440, 0.15, 0.25); tone('triangle', 660, 660, 0.3, 0.25, 0.14); },
  capture: () => { tone('triangle', 520, 520, 0.12, 0.22); tone('triangle', 780, 780, 0.22, 0.22, 0.1); },
  sudden: () => [0, 0.3].forEach((d) => tone('sawtooth', 110, 110, 0.28, 0.3, d)),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.35, 0.3, i * 0.16)),
  lose: () => [392, 330, 262].forEach((f, i) => tone('triangle', f, f * 0.97, 0.45, 0.3, i * 0.25)),
};

/**
 * Play a named sound effect: one of the keys of SOUNDS (fire, boom, break, hit, arrow, place,
 * deny, deploy, stolen, returned, capture, sudden, win, lose). Unknown names are ignored, so the
 * event names that come from the game can be passed straight in.
 * @param {string} name Sound name.
 */
export function play(name) {
  if (muted || !ctx || ctx.state !== 'running' || !SOUNDS[name]) return;
  // many soldiers hit at once: don't stack identical sounds
  if (ctx.currentTime - (last[name] ?? -1) < 0.07) return;
  last[name] = ctx.currentTime;
  SOUNDS[name]();
}
