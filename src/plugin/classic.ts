// The head everybody starts with, measured on the 1842 engraving.
import { smooth } from '../core/layout';
import { EYE, HOME, SKIN, SKULL } from '../core/skull';
import { FACE } from './art';
import type { Portrait } from './portrait';

/** The printed shade: where it runs, and its screen of dots. */
const SHADE = { left: 300, right: 3700, top: 3150, bottom: 5905,
   step: 82, dot: 47, angle: 0.4 };

/** Printed shade: dots that grow toward the nape, away from the light. */
function shadeDots(): string {
   const { left, right, top, bottom, step, dot, angle } = SHADE;
   const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
   const far = Math.hypot(right - left, bottom - top);
   let path = '';
   for (let u = -far; u < far; u += step) {
      for (let v = -far; v < far; v += step) {
         const x = Math.round(left + u * cos - v * sin);
         const y = Math.round(top + u * sin + v * cos);
         if (x < left || x > right || y < top || y > bottom) continue;
         const back = (right - x) / (right - left);
         const down = (y - top) / (bottom - top);
         const tone = Math.min(1, back * 0.72 + down * 0.62 - 0.34);
         if (tone <= 0) continue;
         const size = Math.round(dot * Math.sqrt(tone));
         path += `M${x - size} ${y}a${size} ${size} 0 1 0 ${size * 2} 0`
            + `a${size} ${size} 0 1 0 ${-size * 2} 0Z`;
      }
   }
   return path;
}

/** "The Symbolical Head", 1842, ready to be filled. */
export const CLASSIC: Portrait = {
   w: 4583, h: 5905, ink: FACE, skin: smooth(SKIN), shade: shadeDots(),
   skull: SKULL, eye: EYE, iris: { x: 3812, y: 2546, w: 52, h: 104 },
   mouth: [4110, 3800], home: HOME,
};
