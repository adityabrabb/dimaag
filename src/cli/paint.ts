// Colour and links for the terminal. The numbers are from the palette of 256
// that nearly every terminal has.
import { pathToFileURL } from 'node:url';
import type { Kind } from '../core/types';

export const PAPER = 220;
export const CREAM = 230;
export const PINK = 198;
export const INK = 234;
export const FAINT = 245;
export const EMPTY = 239;

/** One colour for each part, in the head and in every list. */
export const PART_COLOUR: Record<Kind, number> = {
   project: 220, person: 217, idea: 208, lesson: 198, tool: 39, save: 99,
   event: 196, money: 77, taste: 213, goal: 43, day: 250,
};

/** Everything that moves the cursor or gives orders, but not a new line. */
const CONTROL = /[^\P{Cc}\n]/gu;

/** True when the terminal has colours, and nobody asked for none. */
function hasColour(): boolean {
   return process.stdout.isTTY && process.stdout.hasColors(256);
}

/** Text in a colour, on a colour. */
export function paint(text: string, front: number, back?: number): string {
   if (!hasColour()) return text;
   return `\x1b[38;5;${front}${back === undefined ? '' : `;48;5;${back}`}m`
      + `${text}\x1b[39;49m`;
}

/** Text that stands out. */
export function bold(text: string): string {
   return hasColour() ? `\x1b[1m${text}\x1b[22m` : text;
}

/** Text that opens a file with a click, where the terminal knows how. */
export function link(text: string, file: string): string {
   return hasColour()
      ? `\x1b]8;;${pathToFileURL(file).href}\x1b\\${text}\x1b]8;;\x1b\\` : text;
}

/** Text out of a note, which must never give the terminal an order. */
export function harmless(text: string): string {
   return text.replace(CONTROL, ' ');
}
