// Sound effects, all synthesised with Web Audio: no audio files.
//
// Every sound is built from tone() (an oscillator sweep) and hiss() (filtered noise).
// Pass a world position {x, y} to place a sound on screen: it pans left or right and
// fades with distance from the middle of the view. Without one it plays centred.
// Uses Math.random, never the game's seeded random(), so sound can't change a battle.

const MASTER_VOLUME = 1;
const MAX_SOUNDS = 24;      // anything beyond this many at once is dropped

let audio = null;           // {context, master, echo, noise} once started
let soundsPlaying = 0;

function startAudio(context) {
  const master = context.createGain();
  master.gain.value = option('sound') ? MASTER_VOLUME : 0;
  const limiter = context.createDynamicsCompressor(); // keeps a big firefight from distorting
  limiter.threshold.value = -9;
  limiter.knee.value = 6;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  master.connect(limiter);
  const output = context.createGain();
  output.gain.value = 1.1; // a dozen blasts at once still peak just under 1
  limiter.connect(output);
  output.connect(context.destination);

  // Echo used by the laser: a short delay feeding back into itself.
  const echo = context.createDelay(), feedback = context.createGain();
  echo.delayTime.value = 0.12;
  feedback.gain.value = 0.3;
  echo.connect(feedback);
  feedback.connect(echo);
  feedback.connect(master);

  const noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  audio = { context, master, echo, noise };
  soundsPlaying = 0;
}

// Browsers only allow sound after a click or key press, so start on the first one.
function unlockAudio() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return;
  if (!audio) startAudio(new Context());
  if (audio.context.state !== 'running') audio.context.resume();
}
addEventListener('click', unlockAudio, true);
addEventListener('keydown', unlockAudio, true);
optionsPanel.addEventListener('change', () => { if (audio) audio.master.gain.value = option('sound') ? MASTER_VOLUME : 0; });

// ---- Building blocks -----------------------------------------------------------

// Where a world position sits in the stereo field, and how loud it is there.
function placeSound(at) {
  if (!at) return { pan: 0, volume: 1 };
  const [sx, sy] = toScreen(at.x, at.y);
  const [w, h] = viewSpan();
  const dx = (sx - camera.x) / w - 0.5, dy = (sy - camera.y) / h - 0.5; // 0 is the middle, ±0.5 the edge
  return { pan: clamp(dx * 2, -1, 1) * 0.8, volume: clamp((1.5 - Math.hypot(dx, dy)) / 1.1, 0, 1) };
}

// Sends `source` through an optional filter, a volume envelope and the panner.
// The envelope rises over `attack` seconds, then dies away by `duration`.
function play(source, { at, volume, duration, attack = 0.002, delay = 0, filter, echo = false }) {
  const place = placeSound(at);
  if (place.volume <= 0 || soundsPlaying >= MAX_SOUNDS) return;
  const { context, master } = audio, start = context.currentTime + delay, end = start + duration;

  const gain = context.createGain(), panner = context.createStereoPanner();
  const peak = Math.max(0.001, volume * place.volume);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(peak, start + attack);
  gain.gain.exponentialRampToValueAtTime(peak * 0.01, end); // quiet enough to stop without a click
  panner.pan.value = place.pan;

  if (filter) {
    const node = context.createBiquadFilter();
    node.type = filter.type;
    node.Q.value = filter.q ?? 0.7;
    sweep(node.frequency, filter.from, filter.to ?? filter.from, start, end);
    source.connect(node);
    node.connect(gain);
  } else source.connect(gain);
  gain.connect(panner);
  panner.connect(master);
  if (echo) panner.connect(audio.echo);

  soundsPlaying++;
  source.onended = () => { soundsPlaying--; panner.disconnect(); };
  source.start(start);
  source.stop(end);
}

function sweep(param, from, to, start, end) {
  param.setValueAtTime(from, start);
  param.exponentialRampToValueAtTime(to, end);
}

// An oscillator gliding from one pitch (Hz) to another.
function tone(wave, from, to, settings) {
  if (!canPlay()) return;
  const oscillator = audio.context.createOscillator(), start = audio.context.currentTime + (settings.delay || 0);
  oscillator.type = wave;
  sweep(oscillator.frequency, from, to, start, start + settings.duration);
  play(oscillator, settings);
}

// White noise through a filter, starting at a random spot so repeats differ.
function hiss(filter, settings) {
  if (!canPlay()) return;
  const source = audio.context.createBufferSource();
  source.buffer = audio.noise;
  source.loop = true;
  source.loopStart = Math.random() * 0.5;
  play(source, { ...settings, filter });
}

const canPlay = () => audio && option('sound') && audio.context.state === 'running';
const vary = (value, amount = 0.1) => value * (1 + (Math.random() * 2 - 1) * amount);

// ---- The sounds ------------------------------------------------------------------
// A low filter removes most of the noise's energy, so those volumes go well above 1.

const SOUNDS = {
  // Called as each foot lands, so it keeps the mech's own pace. Heavier mechs thud lower and louder.
  footstep(u, size) {
    const weight = clamp((size - 11) / 5, 0, 1); // Hare 0, Bulwark 1
    hiss({ type: 'lowpass', from: vary(300 - 180 * weight) }, { at: u, volume: 1.8 + 1.8 * weight, duration: 0.08 + 0.06 * weight });
    if (weight > 0.5) tone('sine', 70, 40, { at: u, volume: 0.4 * weight, duration: 0.14 });
  },

  mg(at) {
    hiss({ type: 'bandpass', from: vary(2000), q: 1 }, { at, volume: 1.6, duration: 0.05 });
    tone('square', vary(220), 90, { at, volume: 0.08, duration: 0.04 });
  },
  cannon(at) {
    hiss({ type: 'lowpass', from: vary(900), to: 300 }, { at, volume: 2, duration: 0.2 });
    tone('square', vary(160), 60, { at, volume: 0.25, duration: 0.18 });
  },
  laser(at) {
    tone('sawtooth', vary(1800, 0.05), 300, { at, volume: 0.7, duration: 0.25, filter: { type: 'bandpass', from: 2000, to: 500, q: 1 }, echo: true });
  },
  mortar(at) {
    tone('triangle', 130, 45, { at, volume: 0.8, duration: 0.3 });
    hiss({ type: 'lowpass', from: 500, to: 150 }, { at, volume: 0.4, duration: 0.2 });
  },
  rocket(at) {
    hiss({ type: 'bandpass', from: vary(500), to: 1800, q: 0.8 }, { at, volume: 1.3, duration: 0.5 });
  },
  countermeasure(at, kind) {
    if (kind === 'flare') {
      hiss({ type: 'highpass', from: vary(2400) }, { at, volume: 0.7, duration: 0.18 });
      tone('sine', vary(1400), 700, { at, volume: 0.18, duration: 0.16 });
    } else if (kind === 'chaff') {
      hiss({ type: 'bandpass', from: vary(3200), q: 0.7 }, { at, volume: 0.85, duration: 0.22 });
    } else {
      hiss({ type: 'lowpass', from: vary(700), to: 220 }, { at, volume: 1.1, duration: 0.35 });
    }
  },
  // Swells as the shell falls and stops as it lands, `flightTime` seconds later.
  whistle(at, flightTime) {
    tone('sine', 1400, 600, { at, volume: 0.07, duration: flightTime, attack: flightTime * 0.9 });
  },

  impact(at) {
    hiss({ type: 'highpass', from: vary(3000) }, { at, volume: 0.25, duration: 0.03 });
  },
  explosion(at, size) {
    const power = clamp(size / 30, 0.35, 1), duration = 0.5 + 0.7 * power;
    hiss({ type: 'lowpass', from: vary(3000), to: 200 }, { at, volume: 0.9 + 0.9 * power, duration });
    tone('triangle', 90, 35, { at, volume: 0.8 * power, duration: duration * 0.7 });
  },

  crate(at) {
    tone('sine', 660, 660, { at, volume: 0.25, duration: 0.1 });
    tone('sine', 990, 990, { at, volume: 0.25, duration: 0.14, delay: 0.08 });
  },
  alarm(at) {
    for (let i = 0; i < 6; i++) {
      const pitch = i % 2 ? 800 : 600;
      tone('square', pitch, pitch, { at, volume: 0.1, duration: 0.24, delay: i * 0.25, attack: 0.02 });
    }
  },

  // Interface sounds, not tied to a place.
  moveOrder() { tone('sine', 1200, 1200, { volume: 0.4, duration: 0.07 }); },
  attackOrder() { tone('sine', 800, 800, { volume: 0.45, duration: 0.09 }); },
  power(at) {
    tone('sawtooth', 160, 640, { at, volume: 0.3, duration: 0.35 });
    tone('sine', 640, 960, { at, volume: 0.3, duration: 0.25, delay: 0.2 });
  },
  victory() { [262, 330, 392, 523].forEach((f, i) => tone('triangle', f, f, { volume: 0.35, duration: i === 3 ? 0.9 : 0.25, delay: i * 0.14 })); },
  defeat() { [440, 349, 294, 220].forEach((f, i) => tone('triangle', f, f, { volume: 0.35, duration: i === 3 ? 1.1 : 0.35, delay: i * 0.24 })); },
};
