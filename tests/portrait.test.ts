// A home-made head is only used when every part of it makes sense.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLASSIC } from '../src/plugin/classic';
import { readPortrait } from '../src/plugin/portrait';

test('a complete head is accepted', () => {
   const head = readPortrait(JSON.stringify({ ...CLASSIC, tone: '#aa7744' }));
   assert.equal(head?.tone, '#aa7744');
   assert.equal(head?.skull.length, CLASSIC.skull.length);
});

test('anything odd falls back to the 1842 head', () => {
   const odd: object[] = [
      { ink: 'M0 0"/><script>' }, { tone: 'url(x)' }, { skull: [[1, 2]] },
      { home: {} }, { iris: { x: 1 } }, { mouth: ['a', 1] }, { w: 0 },
   ];
   for (const part of odd) {
      assert.equal(readPortrait(JSON.stringify({ ...CLASSIC, ...part })),
         null, JSON.stringify(part));
   }
   assert.equal(readPortrait('not json'), null);
   assert.equal(readPortrait(null), null);
});
