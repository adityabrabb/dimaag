// The form each reply must take, for models that can be held to one.
// Small models running on a laptop repeat themselves without this.
import { MODEL_KINDS } from './constants';

const MAX_FACTS = 30;
const MAX_LINES = 5;
const MAX_PAIRS = 10;

const TEXT = { type: 'string' };
const NUMBER = { type: 'integer' };
const KIND = { type: 'string', enum: MODEL_KINDS };

/** An object in which every listed field has to be there. */
function object(properties: Record<string, object>): object {
   return { type: 'object', properties, required: Object.keys(properties) };
}

/** A list that ends. */
function list(items: object, maxItems: number): object {
   return { type: 'array', items, maxItems };
}

/** Facts found in raw material. */
export const FACTS_SHAPE = list(object({
   k: KIND, n: TEXT,
   t: { type: 'string',
      enum: ['about', 'did', 'decided', 'learned', 'open', 'due'] },
   d: TEXT, s: TEXT,
}), MAX_FACTS);

/** The tops of a few pages. */
export const PAGES_SHAPE = object({
   pages: list(object({ id: NUMBER, now: TEXT,
      open: list(TEXT, MAX_LINES), decided: list(TEXT, MAX_LINES),
      due: list(object({ d: TEXT, s: TEXT }), MAX_LINES),
   }), MAX_PAIRS),
});

/** Saved things matched with current work. */
export const PAIRS_SHAPE = object({
   pairs: list(object({ a: NUMBER, b: NUMBER, why: TEXT,
      quoteA: TEXT, quoteB: TEXT }), MAX_PAIRS),
});
