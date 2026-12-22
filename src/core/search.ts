// Finds notes by words. Runs on this computer, needs no model.
import * as C from './constants';
import { daysBetween, plain, sentences, words } from './text';
import type { Hit, Page } from './types';

/** Word counts for one page. */
interface Entry {
   page: Page;
   counts: Map<string, number>;
   title: Set<string>;
   length: number;
}

/** A word index over the vault. Build once, ask many times. */
export class Index {
   private entries: Entry[];
   private spread = new Map<string, number>();
   private average = 1;

   constructor(pages: Page[]) {
      this.entries = pages.map((page) => {
         const counts = new Map<string, number>();
         const list = words(`${page.title} ${page.aliases.join(' ')} `
            + plain(page.text));
         for (const w of list) counts.set(w, (counts.get(w) ?? 0) + 1);
         const title = new Set(
            words(`${page.title} ${page.aliases.join(' ')}`));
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

   /** Best pages for a question, each with the sentence that fits. */
   find(question: string, limit = 6, today = ''): Hit[] {
      const wanted = [...new Set(words(question))];
      const hits: Hit[] = [];
      for (const entry of this.entries) {
         let score = 0;
         for (const word of wanted) {
            const count = entry.counts.get(word) ?? 0;
            if (!count) continue;
            const size = 1 - C.BM25_B
               + C.BM25_B * entry.length / this.average;
            const weight = this.weight(word);
            score += weight * count * (C.BM25_K + 1)
               / (count + C.BM25_K * size);
            if (entry.title.has(word)) score += weight * C.TITLE_BOOST;
         }
         if (!score) continue;
         // ----- A diary page mentions everything, so it ranks lower.
         if (entry.page.kind === 'day') score *= 0.6;
         if (today && entry.page.last) {
            const age = Math.max(0, daysBetween(entry.page.last, today));
            score *= 1 + 0.35 * Math.exp(-age / C.RECENCY_DAYS);
         }
         hits.push({ page: entry.page, score, quote: '' });
      }
      const best = hits.sort((a, b) => b.score - a.score).slice(0, limit);
      for (const hit of best) hit.quote = this.quote(hit.page, wanted);
      return best;
   }

   /** The sentence on a page that covers most of the wanted words. */
   private quote(page: Page, wanted: string[]): string {
      let best = '';
      let top = -1;
      for (const sentence of sentences(plain(page.text))) {
         const have = new Set(words(sentence));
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
