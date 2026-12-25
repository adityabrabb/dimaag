// Puts slips of the finger in a question right, with the words of the notes
// themselves as the dictionary. Works in every language that has letters.
import { PARTS } from './constants';
import { stem } from './text';
import type { Page } from './types';

/** Words that people ask with, whether or not they are in a note. */
const ASKED_WITH = ['what', 'when', 'where', 'which', 'about', 'have', 'know',
   'learn', 'learned', 'latest', 'recent', 'yesterday', ...PARTS.map(
      ({ folder }) => folder.toLowerCase())];
/** Shorter words are too easy to mistake for one another. */
const SHORTEST = 4;
/** From here on a wrong letter is a slip, and not another word. */
const WRONG_LETTER = 6;
/** From here on two slips are allowed. */
const TWO_SLIPS = 8;

/** How many letters are missing, extra, swapped or wrong. */
function slips(typed: string, word: string): number {
   const wrong = typed.length < WRONG_LETTER ? 2 : 1;
   let before: number[] = [];
   let row = Array.from({ length: word.length + 1 }, (_, i) => i);
   for (let i = 1; i <= typed.length; i++) {
      const next = [i];
      for (let j = 1; j <= word.length; j++) {
         const same = typed[i - 1] === word[j - 1];
         next[j] = Math.min(row[j] + 1, next[j - 1] + 1,
            row[j - 1] + (same ? 0 : wrong));
         if (i > 1 && j > 1 && typed[i - 1] === word[j - 2]
            && typed[i - 2] === word[j - 1]) {
            next[j] = Math.min(next[j], before[j - 2] + 1);
         }
      }
      [before, row] = [row, next];
   }
   return row[word.length];
}

/** The question as it was probably meant. */
export function putRight(question: string, pages: Page[]): string {
   const known = new Map(ASKED_WITH.map((word) => [word, 1]));
   for (const { title, text } of pages) {
      for (const [word] of `${title} ${text}`.toLowerCase()
         .matchAll(/\p{L}[\p{L}\p{M}]*/gu)) {
         known.set(word, (known.get(word) ?? 0) + 1);
      }
   }
   const has = (word: string): boolean =>
      known.has(word) || known.has(stem(word));
   const joined = question.replace(/(\p{L}+) (?=(\p{L}+))/gu,
      (all, one: string, two: string) => {
         const [a, b] = [one.toLowerCase(), two.toLowerCase()];
         return !(has(a) && has(b)) && known.has(a + b) ? one : all;
      });
   return joined.replace(/\p{L}[\p{L}\p{M}]*/gu, (typed) => {
      const low = typed.toLowerCase();
      if (low.length < SHORTEST || has(low)) return typed;
      const most = low.length < TWO_SLIPS ? 1 : 2;
      // ----- people rarely miss the first letter, so "rust" is not "trust"
      const near = [...known.keys()].filter((word) => word[0] === low[0]
         && word.length >= SHORTEST
         && Math.abs(word.length - low.length) <= most)
         .map((word) => ({ word, off: slips(low, word) }))
         .filter(({ off }) => off <= most)
         .sort((a, b) => a.off - b.off
            || known.get(b.word)! - known.get(a.word)!);
      return near[0]?.word ?? typed;
   });
}
