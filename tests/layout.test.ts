// The head is measured, so the cells have to match the numbers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carve, scatter, type Point } from '../src/core/layout';

const SQUARE: Point[] = [[0, 0], [1000, 0], [1000, 1000], [0, 1000]];
const CUT = { gap: 0, round: 0, detail: 120, rounds: 80 };

/** Area of a closed loop of points. */
function area(loop: Point[]): number {
   return Math.abs(loop.reduce((sum, [x, y], i) => {
      const [u, v] = loop[(i + 1) % loop.length];
      return sum + x * v - u * y;
   }, 0)) / 2;
}

test('bigger shares get bigger cells, in proportion', () => {
   const shares = [1, 2, 3, 6];
   const spots = scatter(SQUARE, shares.length);
   const cells = carve(SQUARE, shares.map((share, i) =>
      ({ share, at: spots[i] })), CUT);
   const total = shares.reduce((a, b) => a + b, 0);
   cells.forEach((cell, i) => {
      const got = area(cell.loop) / 1e6;
      const want = shares[i] / total;
      assert.ok(Math.abs(got - want) < 0.03, `${got} is not ${want}`);
   });
});

test('the same numbers always give the same picture', () => {
   const plots = scatter(SQUARE, 5).map((at, i) => ({ share: i + 1, at }));
   assert.deepEqual(carve(SQUARE, plots, CUT), carve(SQUARE, plots, CUT));
});

test('every cell stays inside the outline and has a usable centre', () => {
   const plots = scatter(SQUARE, 9).map((at) => ({ share: 1, at }));
   for (const cell of carve(SQUARE, plots, CUT)) {
      assert.ok(cell.room > 0);
      for (const [x, y] of cell.loop) {
         assert.ok(x > -20 && x < 1020 && y > -20 && y < 1020);
      }
   }
});
