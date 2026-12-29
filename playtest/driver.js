// The player's eyes and hands. Bots see only what a player sees (fog of war, health
// bars, the objectives panel, minimap markers, dialog buttons) and act only through
// input events: clicks on the battlefield, keys, the minimap, cards and dialog buttons.
// If a bot needs something this file can't give it, the game UI is missing it.

const PLAYER = 0, ENEMY = 1;
const WAYPOINT_STEP = 6; // tiles between exploration waypoints

// Panels over the battlefield, where a click can't land; their boxes as the page lays them out.
const HUD_PANELS = {
  'options-button': 'options button', mfd: 'command panel', status: 'counters', window: 'map panel', cmds: 'order buttons',
  tasks: 'objectives', cards: 'unit cards',
};
const HUD_RECTS = `JSON.stringify(Object.keys(${JSON.stringify(HUD_PANELS)}).map(id => document.getElementById(id).getBoundingClientRect()))`;

// Everything a player can perceive right now, as plain JSON.
const VIEW = `JSON.stringify({
  phase, time: missionTime, overlay: !overlay.hidden, camera: { x: camera.x, y: camera.y, zoom: camera.zoom }, viewW, viewH,
  credits: campaign.credits, mission: campaign.mission, difficulty: option('difficulty'),
  dialog: dialog.innerHTML,
  mine: playerUnits().map(u => { const s = statsOf(u); return {
    id: u.id, slot: u.slot, type: u.type, x: u.x, y: u.y, hp: u.hp, maxHp: s.maxHp, range: s.range,
    sight: s.sight, weapon: s.weapon, size: s.size, top: unitTop(u), selected: selected.has(u.id),
    override: !!u.heatOverride, hot: Object.values(u.body.modules).some(m => m.hot), // OVR, hot pips on its card
    power: canUlt(u), // PWR lit on its card
    disarmed: disarmed(u), silent: !!u.silent, cmHold: !!u.cmHold, locked: warnedOf(u),
    cm: Object.fromEntries(modulesWith(u, 'cm').map(id => [moduleOf(u, id).kind, u.body.modules[id].ammo])) }; }), // no lit gun pip; SIL on the doll
  seen: units.filter(u => u.team !== PLAYER && u.hp > 0 && canSee(PLAYER, u)).map(u => { const s = statsOf(u); return {
    id: u.id, type: u.type, team: u.team, kind: s.kind, x: u.x, y: u.y, hp: u.hp, maxHp: s.maxHp,
    range: s.range || 0, weapon: s.weapon || null, blast: s.explodes || null, size: s.size, top: unitTop(u),
    objective: objectives.some(o => o.status === 'open' && OBJECTIVE_TYPES[o.type].count && countLeft(o) && (
      (o.tag && u.tag === o.tag) || (o.unitType && u.type === o.unitType))),
    primary: objectives.some(o => o.primary && objectiveLive(o) && ((o.tag && u.tag === o.tag) || (o.type === 'cull' && isHostile(u)))) }; }),
  intel: intelSpots(), // diamonds on the map
  contract: !!currentMission()?.intel,
  contacts: contacts().map(c => ({ x: c.x, y: c.y, err: c.err })), // blips
  crates: crates.filter(c => visible[tileIndexOf(c)]).map(c => ({ x: c.x, y: c.y })),
  objectives: objectives.map(o => ({ type: o.type, text: o.text, primary: !!o.primary, status: o.status,
    at: o.at && { x: (o.at[0] + 0.5) * TILE, y: (o.at[1] + 0.5) * TILE },
    locked: objectiveLocked(o), spots: objectiveSpots(o), radius: o.type === 'secure' ? secureRadius(o) : 48 })),
  explored: Array.from(explored),
})`;

class Driver {
  constructor(game, { rng, log = () => {} }) {
    this.g = game;
    this.rng = rng;
    this.log = log;
    this.stats = { actions: 0, attackClicks: 0, missedAttacks: 0, hudBlocked: 0 };
    this.waypoints = null;
  }

  // ---- Eyes -----------------------------------------------------------------

  view() {
    const v = JSON.parse(this.g.run(VIEW));
    if (!this.waypoints || this.waypointsMission !== v.mission) this.buildWaypoints(v.mission);
    v.unexplored = this.waypoints.filter(w => !v.explored[w.tile]);
    delete v.explored;
    v.buttons = parseButtons(v.dialog);
    delete v.dialog;
    return v;
  }

  // Walkable tiles on a coarse grid: where a player would scroll to look around.
  buildWaypoints(mission) {
    this.waypointsMission = mission;
    this.waypoints = JSON.parse(this.g.run(`JSON.stringify((() => {
      const out = [];
      for (let ty = ${WAYPOINT_STEP / 2}; ty < MAP_H; ty += ${WAYPOINT_STEP})
        for (let tx = ${WAYPOINT_STEP / 2}; tx < MAP_W; tx += ${WAYPOINT_STEP}) {
          const w = nearestWalkable(tx, ty);
          if (w) out.push({ x: (w[0] + 0.5) * TILE, y: (w[1] + 0.5) * TILE, tile: tileIndex(w[0], w[1]) });
        }
      return out;
    })())`));
  }

  // ---- Hands: keyboard, minimap, cards ----------------------------------------

  key(key, { shift = false, repeat = false } = {}) {
    this.stats.actions++;
    const e = { key, shiftKey: shift, repeat, target: {}, preventDefault() {} };
    this.g.dispatchWindow('keydown', e);
    this.g.dispatchWindow('keyup', e);
  }

  // Select exactly these mechs with the number keys (1 picks, shift+n adds).
  select(ids, view) {
    const slots = view.mine.filter(m => ids.includes(m.id)).map(m => m.slot);
    if (!slots.length) return;
    if (slots.length === view.mine.length) { this.key('q'); return; }
    slots.forEach((slot, i) => this.key(String(slot + 1), { shift: i > 0 }));
  }

  clickCard(slot, shift = false) {
    this.stats.actions++;
    this.g.dispatch('cards', 'click', { shiftKey: shift, target: { closest: () => ({ dataset: { slot: String(slot) } }) } });
  }

  // Click the minimap so the camera centres on world point (x, y).
  lookAt(x, y) {
    this.stats.actions++;
    const [sx, sy] = JSON.parse(this.g.run(`JSON.stringify(toScreen(${x}, ${y}))`));
    const { scale, left, rect, mw, mh } = JSON.parse(this.g.run(`JSON.stringify({ scale: MINIMAP_SCALE, left: CAMERA_BOUNDS.left,
      rect: minimap.getBoundingClientRect(), mw: minimap.width, mh: minimap.height })`));
    const e = { buttons: 1, pointerId: 1, preventDefault() {},
      clientX: rect.left + (sx - left) * scale * rect.width / mw, clientY: rect.top + sy * scale * rect.height / mh };
    this.g.dispatch('minimap', 'pointerdown', e);
  }

  // ---- Hands: the battlefield ---------------------------------------------------

  // Client position of world point (x, y, z), scrolling there first if it isn't comfortably
  // on screen. Null if a HUD panel covers it even then.
  aimAt(x, y, z = 0) {
    const project = () => {
      const [sx, sy, cx, cy, zoom, w, h] = JSON.parse(this.g.run(`JSON.stringify([...toScreen(${x}, ${y}, ${z}), camera.x, camera.y, camera.zoom, viewW, viewH])`));
      return { x: (sx - cx) * zoom, y: (sy - cy) * zoom, w, h };
    };
    const names = Object.values(HUD_PANELS), rects = JSON.parse(this.g.run(HUD_RECTS)).map((r, i) => ({ ...r, name: names[i] }));
    const margin = 60, under = p => rects.find(r => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom);
    let p = project();
    if (p.x < margin || p.y < margin || p.x > p.w - margin || p.y > p.h - margin || under(p)) { this.lookAt(x, y); p = project(); }
    const blocker = under(p);
    if (blocker || p.x < 0 || p.y < 0 || p.x > p.w || p.y > p.h) {
      this.stats.hudBlocked++;
      this.log(`blocked: (${Math.round(x)},${Math.round(y)}) is under ${blocker?.name ?? 'the screen edge'}`);
      return null;
    }
    return p;
  }

  pointer(type, p, extra = {}) {
    this.g.dispatch('view', type, { clientX: p.x, clientY: p.y, button: 0, pointerId: 1, shiftKey: false, ctrlKey: false, preventDefault() {}, ...extra });
  }

  rightClick(p, shift = false) {
    this.stats.actions++;
    this.pointer('pointermove', p);
    this.pointer('pointerdown', p, { button: 2, shiftKey: shift });
    this.pointer('pointerup', p, { button: 2, shiftKey: shift });
  }

  leftClick(p, shift = false) {
    this.stats.actions++;
    this.pointer('pointermove', p);
    this.pointer('pointerdown', p, { button: 0, shiftKey: shift });
    this.pointer('pointerup', p, { button: 0, shiftKey: shift });
  }

  dragBox(a, b, shift = false) {
    this.stats.actions++;
    this.pointer('pointerdown', a, { button: 0 });
    this.pointer('pointermove', b);
    this.pointer('pointerup', b, { button: 0, shiftKey: shift });
  }

  // Order the selection to attack `target`, clicking its body like a player would
  // (a little off-centre). Returns whether the game took it as an attack order.
  attack(target) {
    const p = this.aimAt(target.x, target.y, target.top * (0.35 + this.rng() * 0.3));
    if (!p) return false;
    p.x += (this.rng() - 0.5) * target.size * 0.8;
    this.rightClick(p);
    this.stats.attackClicks++;
    const took = this.g.run(`[...selected].some(id => { const u = liveUnit(id); return u && u.order === 'attack' && u.targetId === ${target.id}; })`);
    if (!took) {
      this.stats.missedAttacks++;
      this.log(`attack click on ${target.type}#${target.id} did not register`);
    }
    this.log(`attack ${target.type}#${target.id}`);
    return took;
  }

  move(x, y) {
    const p = this.aimAt(x, y);
    if (!p) return false;
    this.rightClick(p);
    this.log(`move (${Math.round(x)},${Math.round(y)})`);
    return true;
  }

  stop() { this.key('x'); }
  heatOverride() { this.key('h'); } // toggles it for the selection
  silent() { this.key('e'); } // toggles silent running for the selection
  countermeasures() { this.key('c'); } // toggles holding countermeasures for the selection
  // Use mech `id`'s power, on the spot (x, y) if it needs one.
  power(id, view, x, y) {
    this.select([id], view);
    this.key('f');
    if (this.g.run('aiming') < 0) return true; // needs no spot: gone off
    const p = this.aimAt(x, y);
    if (!p) { this.key('Escape'); return false; }
    this.leftClick(p);
    this.log(`power ${view.mine.find(m => m.id === id).type} at (${Math.round(x)},${Math.round(y)})`);
    return true;
  }
  pause() { this.key('Escape'); }

  // ---- Screens and options ------------------------------------------------------

  // Press a dialog button, as long as the dialog is on screen and the button enabled.
  press(button) {
    if (!button || this.g.run('overlay.hidden') || button.disabled) return false;
    this.stats.actions++;
    const el = { disabled: false, textContent: button.label, dataset: {
      action: button.action, mech: button.mech, upgrade: button.upgrade, mount: button.mount, uid: button.uid, item: button.item,
      contract: button.contract, world: button.world, faction: button.faction, ship: button.ship,
      choice: button.choice, crew: button.crew, stock: button.stock } };
    this.g.dispatch('dialog', 'click', { target: { closest: () => el } });
    this.log(`press ${button.action}${button.mech ? ' ' + button.mech + '/' + button.upgrade : ''}${button.contract ? ' ' + button.contract : ''}`);
    return true;
  }

  setOption(key, value) {
    this.stats.actions++;
    const target = typeof value === 'boolean' ? { type: 'checkbox', checked: value, dataset: { option: key } } : { type: 'select-one', value, dataset: { option: key } };
    this.g.dispatch('options', 'change', { target });
    this.log(`option ${key}=${value}`);
  }
}

function parseButtons(html) {
  return [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(([, attrs, label]) => {
    const attr = name => attrs.match(new RegExp(`data-${name}="([^"]*)"`))?.[1];
    return { action: attr('action'), mech: attr('mech'), upgrade: attr('upgrade'), mount: attr('mount'), uid: attr('uid'), item: attr('item'),
      contract: attr('contract'), world: attr('world'), faction: attr('faction'), ship: attr('ship'),
      choice: attr('choice'), crew: attr('crew'), stock: attr('stock'),
      disabled: /(^|\s)disabled(\s|=|$)/.test(attrs), label: label.replace(/<[^>]+>/g, '').trim() };
  }).filter(b => b.action);
}

module.exports = { Driver, parseButtons, PLAYER, ENEMY };
