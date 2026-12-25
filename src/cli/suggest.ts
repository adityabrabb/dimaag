// What to offer while somebody types, from their own notes and questions.
import type { Page } from '../core/types';
import type { Command } from './home';

const SHOWN = 5;
const PAST_SHOWN = 2;
/** A name is offered from this many letters on. */
const NAME_FROM = 2;
/** After these a name completes the question. Elsewhere it stands alone. */
const LEADS_ON = /\b(?:about|for|from|in|is|my|of|on|the|to|with)\s+$/i;

/** A line that can be picked in place of what was typed. */
export interface Suggestion {
   value: string;
   note: string;
}

/** Offers for what has been typed so far, the likeliest first. */
export function suggester(
   pages: Page[], past: string[], ideas: string[],
   commands: Record<string, Command>,
): (typed: string) => Suggestion[] {
   const names = [...pages].sort((a, b) => b.last.localeCompare(a.last))
      .filter(({ kind }) => kind !== 'day').map(({ title }) => title);
   const asked = past.map((value) => ({ value, note: 'asked before' }));
   const first = ideas.map((value) => ({ value, note: '' }));
   const offers = (typed: string): Suggestion[] => {
      if (!typed) return [...asked.slice(0, PAST_SHOWN), ...first];
      if (typed.startsWith('/')) {
         return Object.entries(commands).map(([name, { does }]) =>
            ({ value: `/${name}`, note: does }));
      }
      const [, before, last] = /^(.*?)(\S*)$/.exec(typed)!;
      const word = last.toLowerCase();
      const starts = (name: string): boolean =>
         name.toLowerCase().startsWith(word);
      const named = word.length < NAME_FROM ? [] : names
         .filter((name) => name.split(/[\s_-]+/).some(starts))
         .sort((a, b) => Number(starts(b)) - Number(starts(a)))
         .map((name) => ({ note: '',
            value: LEADS_ON.test(before) ? before + name : name }));
      return [...[...asked, ...first].filter(({ value }) =>
         value.toLowerCase().startsWith(typed.toLowerCase())), ...named];
   };
   return (typed) => {
      const seen = new Set([typed.toLowerCase()]);
      return offers(typed).filter(({ value }) => {
         const low = value.toLowerCase();
         const fresh = !seen.has(low)
            && (!typed.startsWith('/') || low.startsWith(typed.toLowerCase()));
         seen.add(low);
         return fresh;
      }).slice(0, typed.startsWith('/') ? Infinity : SHOWN);
   };
}
