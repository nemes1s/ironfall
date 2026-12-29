// The referee of one duel: runs the game's own scripts with nothing to draw on, and is the only one
// that knows the whole battle. What each side may know is decided in js/duel.js; this is the clock
// and the wire. duel.go starts one of these per duel, with the game's folder as its argument.
//   in:  a line of JSON from the room: { seat, order } | { seat, here: true or false } | { seat, quit: true }
//   out: "<seat> <message for that player's page>"
// Leaves with 0 once the result is out. Closing its input ends it too.
const fs = require('fs'), path = require('path'), { randomInt } = require('crypto');

const TICK_MS = 1000 / 60, WAKE_MS = 50, WAKES_PER_REPORT = 2;
const BEHIND_MS = 500; // held up longer than this, the battle waits instead of racing to catch up

function load(root) {
  const nothing = () => {};
  const context = new Proxy({}, { get: (own, key) => own[key] ?? (key === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => ({ addColorStop: nothing })) });
  const element = () => ({ getContext: () => context, addEventListener: nothing, querySelector: () => null, querySelectorAll: () => [], matches: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }), classList: { toggle: nothing }, style: {}, dataset: {}, width: 1, height: 1 });
  const page = { document: { getElementById: element, createElement: element, querySelector: () => null }, localStorage: { getItem: () => null, setItem: nothing, removeItem: nothing },
    addEventListener: nothing, innerWidth: 1, innerHeight: 1, devicePixelRatio: 1, window: {} };
  const scripts = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<script src="([^"?]+)/g)].map(m => m[1]).filter(s => s !== 'js/main.js'); // the page's own loop
  // One function instead of a vm context: globals are then plain variables, three times as fast.
  return new Function(...Object.keys(page), scripts.map(s => fs.readFileSync(path.join(root, s), 'utf8')).join('\n;\n')
    + '\n;return { beReferee, startDuel, applyOrder, duelTick, duelReport, reportsDone, duelResult, duelDone, throwDice: n => { rngSeed = n; }, state: () => duel };')(...Object.values(page));
}

const game = load(process.argv.at(-1)), seed = randomInt(1, 2 ** 31 - 1);
const say = (seat, text, then) => process.stdout.write(`${seat} ${text}\n`, then);
game.beReferee();
game.startDuel(seed);
const duel = game.state(), orders = [];

const LINES = {
  order(seat, order) { orders.push([seat, order]); },
  // A page that has just come in has nothing yet: the ground's seed, then everything its side knows.
  here(seat, here) {
    duel.here[seat] = here;
    if (!here) return;
    say(seat, JSON.stringify({ t: 'begin', duel: true, seed }));
    say(seat, game.duelReport(seat, true));
  },
  quit(seat) { duel.quit[seat] = true; },
};
let rest = '';
process.stdin.setEncoding('utf8').on('data', text => {
  const lines = (rest + text).split('\n');
  rest = lines.pop();
  for (const line of lines) { const { seat, ...what } = JSON.parse(line); for (const [k, v] of Object.entries(what)) LINES[k]?.(seat, v); }
}).on('end', () => process.exit(1));

let due = performance.now(), wakes = 0;
const clock = setInterval(() => {
  const now = performance.now();
  if (now - due > BEHIND_MS) due = now - WAKE_MS;
  for (const [seat, order] of orders.splice(0)) try { game.applyOrder(order, seat); } catch (e) { console.error('order refused:', e.message); } // made up by a page
  for (; due + TICK_MS <= now; due += TICK_MS) {
    game.throwDice(randomInt(1, 2 ** 31 - 1)); // the game's dice can be worked out from what they gave: new ones each tick
    game.duelTick(TICK_MS / 1000);
  }
  if (++wakes % WAKES_PER_REPORT) return;
  for (const seat of [0, 1]) if (duel.here[seat]) say(seat, game.duelReport(seat)); else duel.fx[seat] = [];
  game.reportsDone();
  if (!game.duelDone()) return;
  clearInterval(clock);
  say(0, game.duelResult(0));
  say(1, game.duelResult(1), () => process.exit(0));
}, WAKE_MS);
