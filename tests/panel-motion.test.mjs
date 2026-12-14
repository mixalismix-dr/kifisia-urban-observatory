import assert from 'node:assert/strict';
import test from 'node:test';
import { panelMotion } from '../src/panel-motion.js';

test('a panel can reopen during its closing animation', async () => {
  globalThis.matchMedia = () => ({ matches: false });
  const animations = [];
  const panel = {
    hidden: true,
    inert: false,
    attributes: new Map(),
    setAttribute(name, value) { this.attributes.set(name, value); },
    removeAttribute(name) { this.attributes.delete(name); },
    animate() {
      let finish;
      let reject;
      const animation = {
        finished: new Promise((resolve, fail) => { finish = resolve; reject = fail; }),
        cancel() { reject(new Error('cancelled')); },
        finish() { finish(); },
      };
      animations.push(animation);
      return animation;
    },
  };
  const motion = panelMotion(panel);
  motion.show();
  motion.hide();
  assert.equal(panel.inert, true);
  motion.show();
  await Promise.resolve();
  assert.equal(panel.hidden, false);
  assert.equal(panel.inert, false);
  assert.equal(panel.attributes.has('aria-hidden'), false);
  motion.hide();
  animations.at(-1).finish();
  await Promise.resolve();
  assert.equal(panel.hidden, true);
});
