// Bot players. Each persona plays through a Driver (see driver.js), so it sees and
// does only what a person at the screen could.
//   thinkEvery  seconds between decisions (reaction time / APM)
//   screen(d, v)  act on a dialog (briefing, lab, debrief)
//   think(d, v)   act in battle
// Add a persona: add an entry; run.js picks it up by name.

const { ENEMY } = require('./driver');

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const centroid = units => ({ x: units.reduce((s, u) => s + u.x, 0) / units.length, y: units.reduce((s, u) => s + u.y, 0) / units.length });
const nearest = (list, from) => list.reduce((best, o) => (!best || dist(o, from) < dist(best, from) ? o : best), null);
const button = (v, action) => v.buttons.find(b => b.action === action && !b.disabled)
  ?? (action === 'starmap' ? button(v, 'surface') : undefined); // the list sits under the Surface tab
const takeJob = v => v.buttons.find(b => b.action === 'take' && !b.disabled);
const talkPick = v => v.buttons.find(b => b.action === 'talk-choice' && !b.disabled && b.choice !== 'talk-leave');
const onStarMap = v => !!takeJob(v) || v.buttons.some(b => b.action === 'travel' || b.action === 'petition');
const leaveScreen = v => button(v, 'deploy') ?? (takeJob(v) ? null : button(v, 'starmap')) ?? button(v, 'brief') ?? button(v, 'restart-now') ?? button(v, 'resume') ?? talkPick(v) ?? takeJob(v);

// Upgrade wish list for a careful player: armour the tank, then sharpen the damage dealers.
const LAB_PLAN = [
  ['bulwark', 'armor'], ['lancer', 'weapons'], ['mortar', 'weapons'], ['hare', 'armor'],
  ['lancer', 'cooling'], ['bulwark', 'weapons'], ['mortar', 'targeting'], ['hare', 'weapons'],
  ['bulwark', 'armor'], ['lancer', 'targeting'], ['mortar', 'cooling'], ['bulwark', 'cooling'],
];

// Goes for the nearest unexplored area it hasn't given up on; gives up on one after
// `patience` seconds without getting closer (it may be unreachable).
class Explorer {
  constructor(patience = 25) { this.patience = patience; this.skip = new Set(); this.goal = null; }
  next(v, from) {
    if (this.goal && v.unexplored.some(w => w.tile === this.goal.tile)) {
      const d = dist(from, this.goal);
      if (d < this.bestDist - 40) { this.bestDist = d; this.since = v.time; }
      else if (v.time - this.since > this.patience) { this.skip.add(this.goal.tile); this.goal = null; }
      if (this.goal) return this.goal;
    }
    this.goal = nearest(v.unexplored.filter(w => !this.skip.has(w.tile)), from);
    this.bestDist = this.goal ? dist(from, this.goal) : 0;
    this.since = v.time;
    return this.goal;
  }
}

const tactician = () => ({
  name: 'tactician',
  thinkEvery: 0.5,
  explorer: new Explorer(),
  intent: null,
  hung: false,
  crewed: false,
  seated: false,
  dressed: false,
  healing: new Map(), // mech id -> crate it is walking to
  crates: [],         // every crate seen and not yet walked over

  screen(d, v) {
    if (talkPick(v)) { d.press(talkPick(v)); return; }
    const onHangar = v.buttons.some(b => b.action === 'deploy-mech');
    const onStore = v.buttons.some(b => b.action === 'buy-skin' || b.action === 'buy-holo' || b.action === 'wear-skin');
    const onCrew = !onStore && !onStarMap(v) && button(v, 'starmap') && !button(v, 'lab') && !button(v, 'deploy')
      && !v.buttons.some(b => b.action === 'buy');
    if (v.buttons.some(b => b.action === 'ship-mount') && button(v, 'crew') && !this.crewed) {
      this.crewed = true; d.press(button(v, 'crew')); return;
    }
    if (onHangar) {
      if (this.toLab) { this.toLab = false; this.shopped = true; d.press(button(v, 'lab')); return; }
      const deploy = v.buttons.find(b => b.action === 'deploy-mech' && /deploy/i.test(b.label) && !b.disabled);
      if (deploy) { d.press(deploy); return; }
      const buy = v.buttons.find(b => b.action === 'buy-mech' && !b.disabled);
      if (buy) { d.press(buy); return; }
      d.press(button(v, 'starmap'));
      return;
    }
    if (onCrew) {
      const hire = v.buttons.find(b => b.action === 'hire-crew' && !b.disabled);
      if (hire) { d.press(hire); return; }
      const seat = v.buttons.find(b => b.action === 'assign-pilot' && !b.disabled);
      if (seat && !this.seated) { this.seated = true; d.press(seat); return; }
      d.press(button(v, 'starmap'));
      return;
    }
    if (onStore) {
      const skin = v.buttons.find(b => b.action === 'buy-skin' && !b.disabled);
      if (skin) { d.press(skin); return; }
      d.press(button(v, 'starmap') ?? button(v, 'brief') ?? button(v, 'modes'));
      return;
    }
    if (onStarMap(v)) {
      const buy = v.buttons.find(b => b.action === 'buy-mech' && !b.disabled);
      if (buy) { d.press(buy); return; }
      if (button(v, 'hangar') && !this.hung) { this.hung = true; d.press(button(v, 'hangar')); return; }
      // Crew sits under the Ship tab, the lab under Hangar.
      if (button(v, 'yard') && !this.crewed) { d.press(button(v, 'yard')); return; }
      if (!this.shopped && button(v, 'hangar')) { this.toLab = true; d.press(button(v, 'hangar')); return; }
      const job = takeJob(v);
      if (job) { d.press(job); return; }
    }
    if (button(v, 'starmap') && button(v, 'lab') && !button(v, 'deploy') && !onStarMap(v)
      && !v.buttons.some(b => b.action === 'buy' || b.action === 'refit' || b.action === 'deploy-mech')) {
      this.shopped = false; this.hung = false; this.crewed = false; this.seated = false; this.dressed = false;
      d.press(button(v, 'starmap'));
      return;
    }
    if (button(v, 'lab') && !this.shopped) { this.shopped = true; d.press(button(v, 'lab')); return; }
    if (v.buttons.some(b => b.action === 'buy')) {
      for (const [mech, upgrade] of LAB_PLAN) {
        const b = v.buttons.find(b => b.action === 'buy' && b.mech === mech && b.upgrade === upgrade && !b.disabled);
        if (b) { d.press(b); return; }
      }
      for (const upgrade of ['armor', 'weapons', 'targeting', 'cooling']) {
        const b = v.buttons.find(b => b.action === 'buy' && b.upgrade === upgrade && !b.disabled);
        if (b) { d.press(b); return; }
      }
      if (!this.dressed && button(v, 'heraldry')) { this.dressed = true; d.press(button(v, 'heraldry')); return; }
      d.press(button(v, 'starmap') ?? button(v, 'brief'));
      return;
    }
    this.shopped = false;
    d.press(leaveScreen(v));
    this.intent = null; this.healing.clear(); this.crates = []; this.explorer = new Explorer();
  },

  think(d, v) {
    if (!v.mine.length) return;
    const order = (ids, key, act) => {
      if (this.intent === key + ids.join()) return;
      d.select(ids, v);
      if (act()) this.intent = key + ids.join();
    };

    // Badly hurt mechs walk to a repair crate nearby; mechs without a gun, to any they know of.
    const same = a => b => a.x === b.x && a.y === b.y;
    for (const c of v.crates) if (!this.crates.some(same(c))) this.crates.push(c);
    this.crates = this.crates.filter(c => !v.mine.some(m => dist(m, c) < 20)); // picked up
    for (const [id, crate] of this.healing)
      if (!v.mine.some(m => m.id === id) || !this.crates.some(same(crate))) this.healing.delete(id);
    for (const m of v.mine) {
      if (this.healing.has(m.id) || (m.hp > m.maxHp * 0.35 && !m.disarmed)) continue;
      const crate = nearest(this.crates, m);
      if (crate && (m.disarmed || dist(crate, m) < 700)) {
        this.healing.set(m.id, crate);
        d.select([m.id], v);
        d.move(crate.x, crate.y);
        this.intent = null;
      }
    }
    const lance = v.mine.filter(m => !this.healing.has(m.id)), ids = lance.map(m => m.id);
    if (!lance.length) return;
    const center = centroid(lance);
    const enemies = v.seen.filter(e => e.team === ENEMY);
    const shooters = enemies.filter(e => e.weapon && e.kind !== 'structure' && dist(e, center) < 480);

    // Powers, one a decision: shells and the beam into the fight, cover once the shooting is close,
    // the drone at whatever blip or enemy is nearest.
    const armed = enemies.filter(e => e.weapon), ready = type => v.mine.find(m => m.type === type && m.power);
    const clearOf = (e, r) => v.mine.every(m => dist(m, e) > r);
    const use = (m, at) => { d.power(m.id, v, at.x, at.y); this.intent = null; };
    const [hare, bulwark, lancer, mortar] = ['hare', 'bulwark', 'lancer', 'mortar'].map(ready);
    const near = m => nearest(armed.filter(e => dist(e, m) < 460), m);
    if (mortar && armed.some(e => dist(e, mortar) < 480 && clearOf(e, 160))) return use(mortar, nearest(armed.filter(e => dist(e, mortar) < 480 && clearOf(e, 160)), mortar));
    if (lancer && near(lancer)) { // not through a friend
      const e = near(lancer), len = dist(e, lancer) || 1, off = m => Math.abs((m.x - lancer.x) * (e.y - lancer.y) - (m.y - lancer.y) * (e.x - lancer.x)) / len;
      if (v.mine.every(m => m === lancer || off(m) > 30)) return use(lancer, e);
    }
    if (bulwark && armed.filter(e => dist(e, bulwark) < 260).length >= 2) return use(bulwark, bulwark);
    const blip = hare && nearest([...v.contacts, ...armed].filter(e => dist(e, hare) < 600), hare);
    if (blip) return use(hare, blip);

    // Fire through the heat limit while fighting; back to holding once any mech shows a hot module.
    const fighting = shooters.length > 0 || enemies.some(e => e.weapon && e.kind === 'structure' && dist(e, center) < 520);
    const surge = fighting && !v.mine.some(m => m.hot);
    if (surge !== v.mine.every(m => m.override)) {
      d.select(v.mine.map(m => m.id), v);
      d.heatOverride();
      this.intent = null;
    }

    // Scout with the radars off; fight with them on.
    if (v.mine.some(m => m.silent === fighting)) {
      d.select(v.mine.map(m => m.id), v);
      d.silent();
      this.intent = null;
    }

    // A barrel with two or more enemies next to it is the best shot on the field.
    const barrel = v.seen.find(b => b.blast && b.team !== ENEMY && dist(b, center) < 420 &&
      enemies.filter(e => dist(e, b) < b.blast.radius * 0.8).length >= 2 && v.mine.every(m => dist(m, b) > b.blast.radius));
    if (barrel) return order(ids, 'barrel' + barrel.id, () => d.attack(barrel));

    // Focus fire: the weakest nearby shooter, nudged toward the closest.
    if (shooters.length) {
      const target = shooters.reduce((best, e) => (e.hp + dist(e, center) * 0.4 < best.hp + dist(best, center) * 0.4 ? e : best));
      // On contracts, a target hugging a squadmate can hold everyone's fire: step off and come again.
      if (v.contract) {
        if (this.stall?.id !== target.id || target.hp < this.stall.hp) this.stall = { id: target.id, hp: target.hp, t: v.time };
        if (v.time < (this.stall.until ?? 0)) return;
        if (v.time - this.stall.t > 10) {
          Object.assign(this.stall, { t: v.time, until: v.time + 4 });
          return order(ids, 'unstall' + v.time, () => d.move(target.x + (center.y - target.y), target.y - (center.x - target.x)));
        }
      }
      return order(ids, 'attack' + target.id, () => d.attack(target));
    }
    // Then turrets in the way, then objective targets in sight.
    const turret = nearest(enemies.filter(e => e.weapon && e.kind === 'structure' && dist(e, center) < 520), center);
    const primaryOpen = v.objectives.some(o => o.primary && o.status === 'open');
    const goalTarget = nearest(enemies.filter(e => e.primary), center)
      ?? (primaryOpen ? null : nearest(enemies.filter(e => e.objective), center));
    const target = turret ?? goalTarget;
    if (target) return order(ids, 'attack' + target.id, () => d.attack(target));

    // Otherwise go to an open objective spot, or explore.
    const task = v.objectives.find(o => o.spots.length && !(o.radius > 48 && !o.primary));
    const spot = task && nearest(task.spots, center);
    // Reach needs a mech within 1.5 tiles. A click on the cache can hit a barrel; once
    // that order ends the lance may sit idle just outside. Re-issue until someone is on it.
    if (spot && !lance.some(m => dist(m, spot) < task.radius * (task.radius > 48 ? 0.7 : 1))) this.intent = null;
    const lead = !spot && nearest(v.intel, center);
    if (lead && v.time - (this.leadAt ?? -99) > 8) { this.leadAt = v.time; this.intent = null; }
    const goal = spot ?? (lead || null) ?? this.explorer.next(v, center) ?? nearest(enemies, center);
    if (goal) order(ids, `move${Math.round(goal.x)},${Math.round(goal.y)}`, () => d.move(goal.x, goal.y));
  },
});

// A new player: whole lance in one blob, shoots the nearest thing, never visits the lab,
// and leaves heat override on from the start.
const rusher = () => ({
  name: 'rusher',
  thinkEvery: 1.5,
  explorer: new Explorer(40),
  intent: null,

  screen(d, v) {
    if (talkPick(v)) { d.press(talkPick(v)); this.intent = null; this.explorer = new Explorer(40); return; }
    d.press(leaveScreen(v));
    this.intent = null; this.explorer = new Explorer(40);
  },

  think(d, v) {
    if (!v.mine.length) return;
    if (!v.mine.every(m => m.override)) { d.key('q'); d.heatOverride(); }
    const center = centroid(v.mine);
    const armed = v.mine.some(m => !m.disarmed); // with no gun left, go and find a repair
    const target = armed ? nearest(v.seen.filter(e => e.team === ENEMY && dist(e, center) < 420), center) : null;
    const marked = v.objectives.some(o => o.primary && o.spots.length && o.type !== 'reach') ? nearest(v.objectives.filter(o => o.primary).flatMap(o => o.spots), center) : null;
    const goal = target ? null : (armed ? null : nearest(v.crates, center)) ?? marked ?? this.explorer.next(v, center) ?? nearest(v.seen.filter(e => e.team === ENEMY), center);
    const key = target ? 'attack' + target.id : goal && `move${Math.round(goal.x)},${Math.round(goal.y)}`;
    if (!key || key === this.intent) return;
    d.key('q');
    if (target ? d.attack(target) : d.move(goal.x, goal.y)) this.intent = key;
  },
});

// Fuzzer: random input of every kind, fast. Finds crashes and broken states, not wins.
const monkey = () => ({
  name: 'monkey',
  thinkEvery: 0.15,
  randomFrames: true,

  screen(d, v) {
    const enabled = v.buttons.filter(b => !b.disabled);
    const forward = leaveScreen(v);
    const pick = d.rng() < 0.55 && forward ? forward : enabled[Math.floor(d.rng() * enabled.length)];
    if (pick) d.press(pick);
    if (d.rng() < 0.05) d.key('Escape');
  },

  think(d, v) {
    const r = d.rng, w = v.viewW, h = v.viewH;
    const point = () => ({ x: r() * w, y: r() * h });
    const anyone = () => { const all = [...v.mine, ...v.seen]; return all[Math.floor(r() * all.length)]; };
    const actions = [
      [6, () => d.leftClick(point(), r() < 0.2)],
      [6, () => d.rightClick(point(), r() < 0.2)],
      [3, () => d.dragBox(point(), point(), r() < 0.3)],
      [4, () => { const u = anyone(); if (u) d.attack(u); }],
      [3, () => { const u = anyone(); if (u) d.move(u.x + (r() - 0.5) * 300, u.y + (r() - 0.5) * 300); }],
      [4, () => d.key(String(1 + Math.floor(r() * 4)), { shift: r() < 0.3 })],
      [2, () => d.key('q')],
      [2, () => d.stop()],
      [1, () => d.silent()],
      [1, () => d.countermeasures()],
      [1, () => { d.key('f'); if (r() < 0.8) d.leftClick(point()); }],
      [1, () => d.key('v')],
      [2, () => d.key('wasd'[Math.floor(r() * 4)])],
      [2, () => d.lookAt(r() * 2048, r() * 1536)],
      [2, () => d.clickCard(Math.floor(r() * 4), r() < 0.3)],
      [1, () => { d.pause(); if (r() < 0.8) d.pause(); }],
      [0.5, () => d.setOption('difficulty', ['easy', 'normal', 'hard'][Math.floor(r() * 3)])],
      [0.5, () => d.setOption('sound', r() < 0.7)],
      [0.5, () => d.setOption('showRange', r() < 0.5)],
    ];
    let roll = r() * actions.reduce((s, [wt]) => s + wt, 0);
    for (const [wt, act] of actions) if ((roll -= wt) <= 0) { act(); return; }
  },
});

// Fits random legal modules from the shop and inventory, then fights like the tactician.
const refitter = () => {
  const fight = tactician();
  const bot = {
    name: 'refitter',
    thinkEvery: fight.thinkEvery,
    explorer: fight.explorer,
    intent: null,
    shopped: false,
    tried: new Set(),
    mech: 0,
    screen(d, v) {
      const onBrief = !!button(v, 'deploy'), onLab = v.buttons.some(b => b.action === 'buy'), onRefit = v.buttons.some(b => b.action === 'rack');
      if (talkPick(v)) { d.press(talkPick(v)); return; }
      if (button(v, 'brief') && !onBrief && !onLab && !onRefit) { this.shopped = false; this.mech = 0; this.tried.clear(); }
      if (!this.shopped && onBrief) { d.press(button(v, 'lab')); return; }
      if (!this.shopped && onLab) {
        const type = ['hare', 'bulwark', 'lancer', 'mortar'][this.mech];
        const open = type && v.buttons.find(b => b.action === 'refit' && b.mech === type);
        if (open) { d.press(open); return; }
        this.shopped = true;
      }
      if (!this.shopped && onRefit) {
        const shops = v.buttons.filter(b => (b.action === 'shop' || b.action === 'scrap-build') && !b.disabled && !this.tried.has('shop' + b.item));
        if (shops.length && d.rng() < 0.45) {
          const pick = shops[Math.floor(d.rng() * shops.length)];
          this.tried.add('shop' + pick.item); d.press(pick); return;
        }
        const fits = v.buttons.filter(b => b.action === 'fit' && !b.disabled && !this.tried.has('fit' + b.mech + b.mount + b.uid));
        if (fits.length && d.rng() < 0.8) {
          const pick = fits[Math.floor(d.rng() * fits.length)];
          this.tried.add('fit' + pick.mech + pick.mount + pick.uid); d.press(pick); return;
        }
        const tabs = v.buttons.filter(b => b.action === 'rack' && !this.tried.has('rack' + b.item)); // every tab once per mount
        if (tabs.length) {
          const pick = tabs[Math.floor(d.rng() * tabs.length)];
          this.tried.add('rack' + pick.item); d.press(pick); return;
        }
        for (const id of [...this.tried]) if (id.startsWith('rack')) this.tried.delete(id);
        const mounts = v.buttons.filter(b => b.action === 'pick-mount' && !this.tried.has('mount' + b.mech + b.mount));
        if (mounts.length) {
          const pick = mounts[Math.floor(d.rng() * mounts.length)];
          this.tried.add('mount' + pick.mech + pick.mount); d.press(pick); return;
        }
        d.press(button(v, 'lab'));
        this.mech++;
        return;
      }
      fight.screen(d, v);
    },
    think(d, v) { fight.think(d, v); },
  };
  return bot;
};

const PERSONAS = { tactician, rusher, monkey, refitter };
module.exports = { PERSONAS, LAB_PLAN, Explorer, dist, centroid };
