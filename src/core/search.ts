// Finds notes by words. Runs on this computer, needs no model.
import * as C from './constants';
import { daysBetween, plain, sentences, words } from './text';
import type { Hit, Kind, Page } from './types';

/** Word counts for one page. */
interface Entry {
   page: Page;
   counts: Map<string, number>;
   title: Set<string>;
   length: number;
}

/** Words that ask for whatever is new, and not for a subject. */
const NEWEST = new RegExp('\\b(?:last|latest|lately|new|newest|recent|recently'
   + '|today|yesterday)\\b', 'gi');
/** Words that only ask. */
const ASKING = /\b(?:tell|show|list|give|find|know|called|remember|notes?)\b/gi;

/** A name written as one word, such as RainyKites. */
const JOINED = /\p{L}*\p{Ll}\p{Lu}\p{L}*/gu;

/**
 * Every word in the forms that somebody may ask for: "Node.js" is found by
 * "node", "RainyKites" by "kites", and "pricing" by "price".
 */
export function terms(text: string): string[] {
   const apart = (text.match(JOINED) ?? []).join(' ')
      .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
   return words(`${text} ${apart}`, 1).flatMap((word) => {
      const parts = word.split(/[_.'’-]+/).filter(Boolean);
      const root = /^(\p{L}{4,})(?:ing|ed|e)$/u.exec(word)?.[1]
         .replace(/([bdgkmnprt])\1$/, '$1');
      return [word, ...parts.length > 1 ? parts : [], ...root ? [root] : []];
   });
}

/** What a question is after. */
interface Wish {
   /** Every word in it. */
   words: string[];
   /** The words that name its subject. "What are my projects?" has none. */
   subject: string[];
   /** The kinds of page it asks for. */
   kinds: Kind[];
   newest: boolean;
}

/** Tell the subject of a question from the kind of answer that it wants. */
function understand(question: string): Wish {
   const parts = C.PARTS.filter(({ asked }) => question.search(asked) >= 0);
   const subject = [NEWEST, ASKING, ...parts.map(({ asked }) => asked)]
      .reduce((rest, aside) => rest.replace(aside, ' '), question);
   return { words: [...new Set(terms(question))],
      subject: [...new Set(terms(subject))],
      kinds: parts.map(({ kind }) => kind),
      newest: question.search(NEWEST) >= 0 };
}

/** A page that may answer, and how much of the subject is on it. */
interface Candidate {
   page: Page;
   score: number;
   covers: number;
}

/** The newest page first. */
const byDate = (a: Candidate, b: Candidate): number =>
   b.page.last.localeCompare(a.page.last);

/** A word index over the vault. Build once, ask many times. */
export class Index {
   private entries: Entry[];
   private spread = new Map<string, number>();
   private average = 1;

   constructor(pages: Page[]) {
      this.entries = pages.map((page) => {
         const counts = new Map<string, number>();
         const list = terms(`${page.title} ${page.aliases.join(' ')} `
            + plain(page.text));
         for (const w of list) counts.set(w, (counts.get(w) ?? 0) + 1);
         const title = new Set(
            terms(`${page.title} ${page.aliases.join(' ')}`));
         return { page, counts, title, length: list.length };
      });
      for (const entry of this.entries) {
         for (const w of entry.counts.keys()) {
            this.spread.set(w, (this.spread.get(w) ?? 0) + 1);
         }
      }
      const total = this.entries.reduce((sum, e) => sum + e.length, 0);
      this.average = Math.max(1, total / Math.max(1, pages.length));
   }

   /** Rarer words say more about what a page is about. */
   private weight(word: string): number {
      const n = this.spread.get(word) ?? 0;
      return Math.log(1 + (this.entries.length - n + 0.5) / (n + 0.5));
   }

   /** How well the words of a question fit a page. */
   private fit(entry: Entry, wanted: string[]): number {
      const size = 1 - C.BM25_B + C.BM25_B * entry.length / this.average;
      return wanted.reduce((score, word) => {
         const count = entry.counts.get(word) ?? 0;
         return score + this.weight(word) * (count * (C.BM25_K + 1)
            / (count + C.BM25_K * size)
            + (entry.title.has(word) ? C.TITLE_BOOST : 0));
      }, 0);
   }

   /** Every page about the subject, the best fit first. */
   private about(wish: Wish, today: string): Candidate[] {
      return this.entries.map((entry) => {
         const { page } = entry;
         const boost = wish.kinds.includes(page.kind) ? C.KIND_BOOST : 1;
         // ----- A diary page mentions everything, so it ranks lower.
         const rank = page.kind === 'day' ? 0.6 : 1;
         const age = today && page.last
            ? Math.max(0, daysBetween(page.last, today)) : Infinity;
         return { page,
            covers: boost * wish.subject.reduce((sum, word) => sum
               + (entry.counts.has(word) ? this.weight(word) : 0), 0),
            score: boost * rank * this.fit(entry, wish.words)
               * (1 + 0.35 * Math.exp(-age / C.RECENCY_DAYS)) };
      }).filter(({ covers }) => covers > 0)
         .sort((a, b) => b.score - a.score);
   }

   /** Every page of some kinds, or of any, the newest first. */
   private list({ kinds, newest }: Wish): Candidate[] {
      return this.entries.filter(({ page }) =>
         kinds.length ? kinds.includes(page.kind) : newest)
         .map(({ page }) => ({ page, score: 1, covers: 1 })).sort(byDate);
   }

   /** Best pages for a question, each with the sentence that fits. */
   find(question: string, limit = 6, today = ''): Hit[] {
      const wish = understand(question);
      let found = wish.subject.length ? this.about(wish, today)
         : this.list(wish);
      if (wish.newest) {
         const least = C.NEWEST_FIT
            * Math.max(...found.map(({ covers }) => covers));
         found = [
            ...found.filter(({ covers }) => covers >= least).sort(byDate),
            ...found.filter(({ covers }) => covers < least)];
      }
      return found.slice(0, limit).map(({ page, score }) =>
         ({ page, score, quote: this.quote(page, wish.words) }));
   }

   /** The sentence on a page that covers most of the wanted words. */
   private quote(page: Page, wanted: string[]): string {
      let best = '';
      let top = -1;
      for (const sentence of sentences(plain(page.text))) {
         const have = new Set(terms(sentence));
         const score = wanted.reduce((sum, w) =>
            sum + (have.has(w) ? this.weight(w) : 0), 0);
         if (score > top) {
            top = score;
            best = sentence;
         }
      }
      return best;
   }
}
