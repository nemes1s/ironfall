// Talk art must be near-future industrial sci-fi, not medieval or historic costume.
// These SHA-256s are the 2026-12-26 Firefly plates that shipped as Georgian,
// Napoleonic, medieval, Victorian, and sailing-ship scenes. A match means the
// off-fiction file is still on disk.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

const OFF_FICTION = {
  'assets/portraits/empire.png': '585bfc870e3499f280b50c733e7718b31c5d119cd8dbb3b31b8db02fb3c75c51',
  'assets/portraits/vesper.png': '154b45285d13b0d1185b6fc369ed6fbfd00dfbba9d1e04ad488fb3dd69624564',
  'assets/portraits/kade.png': 'cedb8562f05610eb232b49b4a31dc3cdbafe866b39273e456e8645570d0da347',
  'assets/portraits/orun.png': 'f0fe75ba536dc725ae14b0d155df1426138931c2b204b0898e97a9ac1f18597b',
  'assets/portraits/quill.png': '702e7df795415086114f8611094bef90912263ad09998603cbae162359056649',
  'assets/portraits/hale.png': '256dd1ee5ac77b68771756fb0c8fb31d161b6d20db5130ea66b666ecdd8871e8',
  'assets/portraits/cinder.png': 'aa50abc6281f73bea5e8cacc1480127ffbb5ab909a9b7a2798d91f1f91f20dcb',
  'assets/portraits/riven.png': 'e3508b6b38be2ef7b3cdbfb75d9315112d5ae02b30563dc0c9b161f3f4c81c8d',
  'assets/portraits/glasswater.png': 'c1f70139d5e5c1cd4a149ae2adf84e6855bf683997089dfac30d56fabcca0257',
  'assets/portraits/pilgrim.png': '66aa68ed95331f1623aa4bca9e9e375ba866fdf8914487494c30e072c5449347',
  'assets/scenes/vesper.png': 'cc3d1b2b38a140c6883c3d576980fee38b9d75d641ed897d8435457643eef460',
  'assets/scenes/quill.png': 'b39371548c646d74b8ad0e60b4b93f1c0dca26489a49f20139443b408974b99e',
  'assets/scenes/hale.png': 'ed53b98bea5925db0145f265d7d5037c48882c4e3f1ccfc0ec810a2759bf6fad',
  'assets/scenes/riven.png': '67179ae6e68a6af16fb744ac66e87c346a76d8c4161f689b9747f36d628f2d56',
  'assets/scenes/ash.png': 'c53e57ab1fd326c601770c282fd29a5b35fbb7d67085bab6e6c33160d3b80190',
  'assets/scenes/debt.png': '714cfc9a3e44f04a02e555ffc0c0f8af2298af75fc6b0b2dab53db789b510115',
  'assets/scenes/survey.png': '5f4bcc0571ec6736feea2727c281ef05362f18b58ddb4dbf68b2385c0bc302a4',
  'assets/scenes/reef.png': '6f1f5a3c23dabe107f5dff62dd7c7c2acdf0869ea6b23153ff704238e889b8f2',
};

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('talk portraits and scenes are not the medieval or historic Firefly plates', () => {
  const hits = [];
  for (const [rel, bad] of Object.entries(OFF_FICTION)) {
    const file = path.join(root, rel);
    assert.ok(fs.existsSync(file), 'missing ' + rel);
    if (sha256(file) === bad) hits.push(rel);
  }
  assert.deepEqual(hits, [], 'off-fiction historic/medieval talk art still shipped: ' + hits.join(', '));
});
