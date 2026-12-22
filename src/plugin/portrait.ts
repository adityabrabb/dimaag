// What a head is made of, so that any face can hold the brain.
import { MODEL_KINDS } from '../core/constants';
import type { Point } from '../core/layout';
import { readJson } from '../core/model';
import type { Kind } from '../core/types';

/** A head, drawn in flat layers. Every path is SVG path data. */
export interface Portrait {
   w: number;
   h: number;
   /** Black line work, above everything else. */
   ink: string;
   /** Flat colour under the ink. */
   skin: string;
   /** Colour of the skin, or none for bare paper. */
   tone?: string;
   /** Hair, seen where the ink leaves a strand open. */
   hair?: string;
   /** Whatever the shoulders wear. */
   cloth?: string;
   /** Small things that stay white. */
   light?: string;
   /** Printed dots for the shaded side. */
   shade?: string;
   /** The part of the head that holds the cells. */
   skull: Point[];
   eye: Point[];
   /** The dark of the eye, which follows the pointer. */
   iris: { x: number; y: number; w: number; h: number };
   /** Where speech comes from. */
   mouth: Point;
   /** Where the cell of each kind starts out. */
   home: Record<Kind, Point>;
}

const PATH = /^[MLHVCSQTAZ\d\s.,-]+$/i;
const TONE = /^#[\da-f]{6}$/i;
const MIN_WALL = 8;
const MIN_EYE = 4;

/** True for a pair of plain numbers. */
function isPoint(value: unknown): value is Point {
   return Array.isArray(value) && value.length === 2
      && value.every((n) => Number.isFinite(n));
}

/** Read a head somebody made. Anything odd means it is not used. */
export function readPortrait(text: string | null): Portrait | null {
   const head = text ? readJson<Partial<Portrait>>(text) : null;
   if (!head) return null;
   const { w, h, ink, skin, skull, eye, iris, mouth, home } = head;
   const paths = [ink, skin, head.hair ?? 'M0 0Z', head.cloth ?? 'M0 0Z',
      head.light ?? 'M0 0Z', head.shade ?? 'M0 0Z'];
   const spots = [mouth, ...[...MODEL_KINDS, 'day' as const]
      .map((kind) => home?.[kind])];
   const good = Number(w) > 0 && Number(h) > 0
      && paths.every((path) => typeof path === 'string' && PATH.test(path))
      && (head.tone === undefined || TONE.test(head.tone))
      && Array.isArray(skull) && skull.length >= MIN_WALL
      && skull.every(isPoint)
      && Array.isArray(eye) && eye.length >= MIN_EYE && eye.every(isPoint)
      && [iris?.x, iris?.y, iris?.w, iris?.h].every(Number.isFinite)
      && spots.every(isPoint);
   return good ? head as Portrait : null;
}
