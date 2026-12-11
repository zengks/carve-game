import assert from 'node:assert/strict';
import {loadGame} from './harness.mjs';

const el = id => document.getElementById(id);

// Volume defaults to full, persists, and rejects stored nonsense.
{
  const local = new Map();
  let g = loadGame({local});
  assert.equal(el('volume').value, '100');
  assert.equal(g.Sfx.volume, 1);
  el('volume').value = '35'; el('volume').oninput();
  assert.equal(g.Sfx.volume, 0.35);
  assert.equal(local.get('carve.audio.volume.v1'), '35');
  g = loadGame({local});
  assert.equal(el('volume').value, '35');
  assert.equal(g.Sfx.volume, 0.35);
  local.set('carve.audio.volume.v1', 'loud');
  g = loadGame({local});
  assert.equal(g.Sfx.volume, 1);
}

// Reduced motion follows the system until the player chooses, then persists and stops particles.
{
  const local = new Map();
  let g = loadGame({local, coarse: true}); // harness matchMedia reports every query as matching
  assert.equal(g.Particles.off, true);
  assert(document.body.classList.contains('reduce-motion'));
  el('controls-motion').onclick();
  assert.equal(g.Particles.off, false);
  assert.equal(local.get('carve.motion.reduced.v1'), 'false');
  g = loadGame({local, coarse: true});
  assert.equal(g.Particles.off, false, 'an explicit choice beats the system preference');
  g.Particles.burst(0, 0, 5, '#fff');
  assert(g.Particles.pool.some(p => p.a));
  el('controls-motion').onclick();
  assert(g.Particles.pool.every(p => !p.a));
  g.Particles.burst(0, 0, 5, '#fff');
  assert(g.Particles.pool.every(p => !p.a));
  assert.equal(el('controls-motion')['aria-pressed'], 'true');
}

console.log('PASS settings: volume persists and validates; reduced motion follows the system, persists and stops particles');
