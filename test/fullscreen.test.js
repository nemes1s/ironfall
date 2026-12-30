// The Full screen button in the Options panel. The browser's part is faked here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

// A browser that can go full screen, and tells the game as a real one does.
function setup() {
  const calls = [];
  const change = to => { page.fullscreenElement = to; g.sandbox.document.fullscreenElement = to; g.dispatchWindow('fullscreenchange', {}); };
  const page = {
    fullscreenEnabled: true, fullscreenElement: null,
    documentElement: { style: { setProperty() {} }, async requestFullscreen() { calls.push('enter'); change(this); } },
    async exitFullscreen() { calls.push('exit'); change(null); },
  };
  const g = loadGame({ page });
  return { g, calls, change, button: g.elements.fullscreen };
}

test('the button enters full screen and leaves again', () => {
  const { g, calls, button } = setup();
  assert.equal(button.hidden, false);
  g.dispatch('fullscreen', 'click', {});
  assert.deepEqual(calls, ['enter']);
  assert.equal(button.textContent, 'Leave full screen');
  g.dispatch('fullscreen', 'click', {});
  assert.deepEqual(calls, ['enter', 'exit']);
  assert.equal(button.textContent, 'Full screen');
});

test('leaving by the browser\'s own way puts the label back', () => {
  const { g, change, button } = setup();
  g.dispatch('fullscreen', 'click', {});
  change(null);
  assert.equal(button.textContent, 'Full screen');
});

test('no button where the browser has no full screen (iPhone, some frames)', () => {
  assert.equal(loadGame().elements.fullscreen?.hidden, true);
});
