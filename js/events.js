// A tiny event bus. The simulation announces what happens; features subscribe
// to it instead of being wired into game.js.
//   missionStart {mission}           fire {unit, target}
//   damage {target, amount, source}  destroy {unit}
//   objective {objective}            missionEnd {mission, won}
//   option {key, value}              director {event}

const eventListeners = new Map(); // type -> [fn]

const on = (type, fn) => { eventListeners.set(type, [...(eventListeners.get(type) ?? []), fn]); };
const off = (type, fn) => { eventListeners.set(type, (eventListeners.get(type) ?? []).filter(f => f !== fn)); };

// A broken listener is reported but never stops the battle or the other listeners.
function emit(type, payload) {
  for (const fn of eventListeners.get(type) ?? []) {
    try { fn(payload); } catch (e) { console.error(`'${type}' listener failed:`, e); }
  }
}
