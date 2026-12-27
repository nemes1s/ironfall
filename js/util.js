// Small shared helpers: seeded randomness, angles and 3D vectors.

// Seeded generator, so the same seed always builds the same map.
let rngSeed = 1;
const seedRandom = seed => { rngSeed = seed; };
const random = () => (rngSeed = rngSeed * 16807 % 2147483647) / 2147483647;
const jitter = amount => (random() - 0.5) * amount; // uniform in ±amount/2
// An independent generator, for cosmetic work that must not shift the battle's random().
const seededRandom = seed => {
  let s = (Math.imul(seed, 2654435761) >>> 0) % 2147483646 + 1;
  return () => (s = s * 16807 % 2147483647) / 2147483647;
};

const hashSeed = (...parts) => {
  let h = 2166136261;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return (h >>> 0) % 2147483646 + 1;
};

// Bound once: looking Math up on every call took half of each headless game's start.
const clamp = (({ max, min }) => (v, lo, hi) => max(lo, min(hi, v)))(Math);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Rotate angle `from` toward `to` by at most `maxStep` radians, the short way round.
function turnToward(from, to, maxStep) {
  const diff = ((to - from) % (2 * PI) + 3 * PI) % (2 * PI) - PI;
  return from + clamp(diff, -maxStep, maxStep);
}

const vAdd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vScale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const vDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vNormalize = a => vScale(a, 1 / (Math.hypot(...a) || 1));

const formatTime = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

// `a` shifted the share `t` of the way to `b`, both '#rrggbb'.
const mixHex = (a, b, t) => '#' + [1, 3, 5].map(i =>
  Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
