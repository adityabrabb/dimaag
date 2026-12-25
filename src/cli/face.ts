// The head in the terminal. Every part of the skull has the room that its
// notes take up, as in Obsidian, and stays grey until it has some.
import { PARTS } from '../core/constants';
import { carve, signedEdge, type Point } from '../core/layout';
import { EYE, plotsFor, SKIN, SKULL } from '../core/skull';
import type { Kind } from '../core/types';
import { CREAM, EMPTY, INK, paint, PART_COLOUR } from './paint';

/** The part of the engraving that is shown: it is cut off at the neck. */
const VIEW = { left: 230, right: 4430, top: 380, bottom: 5000 };
/** The brow and the lips, as thick lines. */
const LINES: Point[][] = [
   [[3420, 2330], [3950, 2230]], [[3900, 3790], [4080, 3770]],
];
const LINE_WIDTH = 60;

/** Draw the head this many characters wide. Each one holds two dots. */
export function drawHead(
   sizes: Partial<Record<Kind, number>>, width: number,
): string[] {
   const step = (VIEW.right - VIEW.left) / width;
   const cells = carve(SKULL, plotsFor(sizes),
      { gap: 0, round: 0, detail: 120, rounds: 90 });
   const colourAt = (col: number, row: number): number | null => {
      const x = VIEW.left + (col + 0.5) * step;
      const y = VIEW.top + (row + 0.5) * step;
      if (signedEdge(x, y, EYE) > -step / 3) return INK;
      if (signedEdge(x, y, SKULL) > 0) {
         const deep = cells.map(({ loop }) => signedEdge(x, y, loop));
         const { kind } = PARTS[deep.indexOf(Math.max(...deep))];
         return sizes[kind] ? PART_COLOUR[kind] : EMPTY;
      }
      if (LINES.some((line) => -signedEdge(x, y, line) < LINE_WIDTH)) {
         return INK;
      }
      return signedEdge(x, y, SKIN) > 0 ? CREAM : null;
   };
   const rows = Math.floor((VIEW.bottom - VIEW.top) / step / 2);
   return Array.from({ length: rows }, (_, row) =>
      Array.from({ length: width }, (__, col) => {
         const upper = colourAt(col, row * 2);
         const lower = colourAt(col, row * 2 + 1);
         if (upper === null) return lower === null ? ' ' : paint('▄', lower);
         return lower === null ? paint('▀', upper)
            : paint('▀', upper, lower);
      }).join(''));
}
