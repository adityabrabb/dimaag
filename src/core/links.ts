// Finds notes that belong together but were never linked, with proof.
import * as C from './constants';
import type { Cache } from './digest';
import { readJson } from './model';
import { MATCH_SYSTEM } from './prompts';
import { MASK } from './secrets';
import { PAIRS_SHAPE } from './shapes';
import { clip, nameKey, plain, sentences, words } from './text';
import type { Entity, Lead, Model, Page } from './types';

const LENGTH_POWER = 0.35;
const LONE_WORD = 0.5;
const MIN_TERMS = 8;
const PER_PAGE = 2;
const PAIRS_CHECKED = 1500;
const MATCH_SIDE = 60;
const MATCH_CHARS = 420;

/** What the matching question returns. */
interface MatchReply {
   pairs?: { a: number; b: number; why: string; quoteA: string;
      quoteB: string }[];
}

/** A sentence and its meaningful words. */
interface Line {
   text: string;
   terms: Set<string>;
}

/** Key for an unordered pair of page numbers. */
function pairKey(a: number, b: number, size: number): number {
   return a < b ? a * size + b : b * size + a;
}

/** Titles a page already links to. */
function linked(page: Page): Set<string> {
   return new Set([...page.text.matchAll(/\[\[([^\]|#]+)/g)]
      .map((m) => nameKey(m[1].split('/').pop() ?? '')));
}

/**
 * Compare pages by the rare words they share. Copies of the same sentence
 * are ignored, because a copy is not a discovery.
 */
export function findLeads(pages: Page[], limit = C.LEADS_KEPT): Lead[] {
   const lines: Line[][] = pages.map((page) =>
      sentences(plain(page.text)).map((text) =>
         ({ text, terms: new Set(words(text.replaceAll(MASK, ' '))) })));
   const where = new Map<string, Set<number>>();
   lines.forEach((list, i) => list.forEach((line) => {
      for (const term of line.terms) {
         if (!where.has(term)) where.set(term, new Set());
         where.get(term)!.add(i);
      }
   }));
   const size = pages.length;
   const cap = Math.max(C.LEAD_MIN_CAP, Math.min(C.LEAD_MAX_CAP,
      Math.ceil(size * C.LEAD_MAX_SPREAD)));
   const rare = (term: string): number => {
      const n = where.get(term)?.size ?? 0;
      return n < 2 || n > cap ? 0 : Math.log((size + 1) / (n + 0.5));
   };
   const sums = new Map<number, number>();
   for (const [term, set] of where) {
      const weight = rare(term) ** 2;
      if (!weight) continue;
      const list = [...set];
      list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
         const key = pairKey(a, b, size);
         sums.set(key, (sums.get(key) ?? 0) + weight);
      }));
   }
   const links = pages.map(linked);
   const names = pages.map((p) => nameKey(p.title));
   const leads: Lead[] = [];
   const top = [...sums].sort((x, y) => y[1] - x[1])
      .slice(0, PAIRS_CHECKED);
   for (const [key] of top) {
      const a = Math.floor(key / size);
      const b = key % size;
      if (links[a].has(names[b]) || links[b].has(names[a])) continue;
      const proof = bestProof(lines[a], lines[b], rare);
      if (!proof) continue;
      leads.push({ a: pages[a].title, b: pages[b].title,
         why: `Both mention ${proof.shared.slice(0, 3).join(', ')}.`,
         quoteA: clip(proof.a, 220), quoteB: clip(proof.b, 220),
         score: proof.score });
   }
   return spreadOut(leads.sort((x, y) => y.score - x.score), limit);
}

/** The two sentences, one from each page, that share the most. */
function bestProof(
   left: Line[], right: Line[], rare: (term: string) => number,
): { a: string; b: string; shared: string[]; score: number } | null {
   let best = null;
   let top = 0;
   for (const a of left) {
      for (const b of right) {
         const shared = [...a.terms].filter((t) => b.terms.has(t));
         const strong = shared.filter((t) => rare(t) > 0);
         if (!strong.length) continue;
         const small = Math.min(a.terms.size, b.terms.size);
         if (small > 3 && shared.length / small > C.COPY_OVERLAP) continue;
         const length = Math.sqrt(Math.max(MIN_TERMS, a.terms.size)
            * Math.max(MIN_TERMS, b.terms.size));
         let score = strong.reduce((sum, t) => sum + rare(t), 0)
            / length ** LENGTH_POWER;
         if (strong.length < 2) score *= LONE_WORD;
         if (score > top) {
            top = score;
            best = { a: a.text, b: b.text, score,
               shared: strong.sort((x, y) => rare(y) - rare(x)) };
         }
      }
   }
   return best;
}

/** Stop one busy page from filling the whole list. */
function spreadOut(leads: Lead[], limit: number): Lead[] {
   const used = new Map<string, number>();
   const out: Lead[] = [];
   for (const lead of leads) {
      const a = used.get(lead.a) ?? 0;
      const b = used.get(lead.b) ?? 0;
      if (a >= PER_PAGE || b >= PER_PAGE) continue;
      used.set(lead.a, a + 1);
      used.set(lead.b, b + 1);
      out.push(lead);
      if (out.length >= limit) break;
   }
   return out;
}

/** One entity as a line the model can quote from. */
function asLine(entity: Entity, id: number): string {
   const facts = entity.facts.slice(-4).map((f) => f.say).join(' ');
   const open = entity.compiled.open.join(' ');
   return `[${id}] ${entity.name}: `
      + clip(`${entity.compiled.now} ${open} ${facts}`, MATCH_CHARS);
}

/**
 * Ask the model which saved things would help current work. A pair is kept
 * only when both quotes really appear in the material it was shown.
 */
export async function matchSaves(
   entities: Entity[], model: Model | null, cache: Cache, today: string,
): Promise<Lead[]> {
   const newest = (kinds: string[]): Entity[] => entities
      .filter((e) => kinds.includes(e.kind))
      .sort((a, b) => b.last.localeCompare(a.last)).slice(0, MATCH_SIDE);
   const saved = newest(['save', 'idea', 'tool']);
   const work = newest(['project', 'event', 'money', 'goal']);
   if (!saved.length || !work.length) return [];
   const all = [...saved, ...work];
   const text = all.map((e, i) => asLine(e, i + 1));
   const lists = `SAVED\n${text.slice(0, saved.length).join('\n')}\n\n`
      + `WORKING ON\n${text.slice(saved.length).join('\n')}`;
   // ----- without the day, so that a new morning alone asks nothing
   const key = `match|${lists}`;
   let reply = await cache.get<MatchReply>(key);
   if (!reply && model) {
      reply = readJson<MatchReply>(await model.ask(MATCH_SYSTEM,
         `Today is ${today}.\n\n${lists}`, PAIRS_SHAPE));
      if (reply) await cache.set(key, reply);
   }
   const inText = (id: number, quote: string): boolean =>
      nameKey(text[id - 1] ?? '').includes(nameKey(quote ?? '~'));
   return (reply?.pairs ?? [])
      .filter((p) => all[p.a - 1] && all[p.b - 1] && p.why && p.a !== p.b
         && inText(p.a, p.quoteA) && inText(p.b, p.quoteB))
      .map((p, i) => ({ a: all[p.a - 1].name, b: all[p.b - 1].name,
         why: p.why, quoteA: p.quoteA, quoteB: p.quoteB,
         // ----- something saved and forgotten beats a tool in daily use
         score: (all[p.a - 1].kind === 'tool' ? 0 : 100) - i }))
      .sort((x, y) => y.score - x.score);
}
