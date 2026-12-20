import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEITY_ANIMATION_LIST,
  generateBlessingParticles,
  resolveDeityAnimationForCategory,
} from './deityAnimations';

test('resolveDeityAnimationForCategory maps deity tabs accurately and ignores generic tabs', () => {
  assert.equal(resolveDeityAnimationForCategory('Devi'), 'devi');
  assert.equal(resolveDeityAnimationForCategory('Sri Lakshmi'), 'devi');
  assert.equal(resolveDeityAnimationForCategory('Shiva'), 'shiva');
  assert.equal(resolveDeityAnimationForCategory('Mahadev Stotram'), 'shiva');
  assert.equal(resolveDeityAnimationForCategory('Vishnu'), 'vishnu');
  assert.equal(resolveDeityAnimationForCategory('Bhagavad Gita'), 'vishnu');
  assert.equal(resolveDeityAnimationForCategory('Ganapathi'), 'ganesha');
  assert.equal(resolveDeityAnimationForCategory('Hanuman Chalisa'), 'surya');
  assert.equal(resolveDeityAnimationForCategory('All'), null);
  assert.equal(resolveDeityAnimationForCategory('Favorites'), null);
  assert.equal(resolveDeityAnimationForCategory('Custom Notes'), null);
});

test('generateBlessingParticles produces bounded particles using each deity palette', () => {
  for (const spec of DEITY_ANIMATION_LIST) {
    const particles = generateBlessingParticles(spec.key, 24, 7);
    assert.equal(particles.length, 24);
    for (const p of particles) {
      assert.ok(p.leftPct >= 3 && p.leftPct <= 96);
      assert.ok(p.durationMs >= 2000 && p.durationMs <= 4200);
      assert.ok(p.scale >= 0.7 && p.scale <= 1.45);
      assert.ok(spec.particleKinds.includes(p.kind));
    }
  }
});
