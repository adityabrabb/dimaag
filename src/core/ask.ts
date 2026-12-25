// Answers a question from the vault, with the notes it used.
import * as C from './constants';
import { readJson } from './model';
import { ANSWER_SYSTEM } from './prompts';
import { Index } from './search';
import { hideSecrets } from './secrets';
import { putRight } from './spelling';
import { clip, dayOf, plain } from './text';
import type { Due, Hit, Model, Page, Store } from './types';

const HITS = 8;
const NOTE_IN_PROMPT = 1800;
const QUOTES_SHOWN = 3;
const ACTIVITY_KEPT = 200;
/** Who reads when the person asks: in Obsidian, and in the terminal. */
const OWN = new Set(['you', 'terminal']);

/** An answer and where each part of it came from. */
export interface Answer {
   text: string;
   hits: Hit[];
   /** True when a model wrote it, false when it is only quotes. */
   written: boolean;
   /** The question that was looked up, with slips of the finger put right. */
   meant: string;
}

/** Find the notes for a question, and say how it was read. */
export function look(
   pages: Page[], question: string, limit = HITS,
): { hits: Hit[]; meant: string } {
   const meant = putRight(question, pages);
   return { meant,
      hits: new Index(pages).find(meant, limit, dayOf(new Date())) };
}

/** Join the best quotes into an answer when no model is available. */
function quoted(hits: Hit[]): string {
   if (!hits.length) return 'Nothing in here about that yet.';
   return hits.slice(0, QUOTES_SHOWN)
      .map((h, i) => `${h.page.title}: ${clip(h.quote, 240)} [${i + 1}]`)
      .join('\n');
}

/** Everything there is, by title, for "how many" and "which". */
function contents(pages: Page[]): string {
   const newest = [...pages].sort((a, b) => b.last.localeCompare(a.last));
   const shown = new Set(newest.slice(0, C.TITLES_SHOWN));
   return C.PARTS.map(({ kind, folder }) => {
      const some = newest.filter((page) => page.kind === kind);
      return some.length ? `${folder} (${some.length}): ${some
         .filter((page) => shown.has(page)).map((page) => page.title)
         .join(', ')}\n` : '';
   }).join('');
}

/** Answer in words when a model is on, and in quotes when it is not. */
export async function ask(
   pages: Page[], question: string, model: Model | null, due: Due[] = [],
): Promise<Answer> {
   const { hits, meant } = look(pages, question);
   if (!pages.length || !model) {
      return { text: quoted(hits), hits, written: false, meant };
   }
   const notes = hits.map((h, i) => `[${i + 1}] ${h.page.title} `
      + `(${h.page.kind}, ${h.page.last || 'no date'})\n`
      + clip(plain(h.page.text), NOTE_IN_PROMPT)).join('\n\n');
   const today = dayOf(new Date());
   const ahead = due.filter(({ date }) => date >= today)
      .map(({ date, what }) => `${date} ${what}\n`).join('') || 'none\n';
   const overview = hideSecrets(`DATES AHEAD:\n${ahead}\n`
      + `EVERY NOTE, newest first:\n${contents(pages)}`);
   try {
      const text = await model.ask(ANSWER_SYSTEM, `Today is ${today}.\n\n`
         + `${overview}\nNOTES THAT FIT:\n${notes || 'none'}\n\n`
         + `QUESTION: ${question}`);
      return { text: text.trim(), hits, written: true, meant };
   } catch {
      return { text: quoted(hits), hits, written: false, meant };
   }
}

/** One reading of the brain, by the person or by an agent. */
export interface Reading {
   at: string;
   who: string;
   question: string;
   pages: string[];
}

/** What the person asked before, the last question first. */
export async function pastQuestions(store: Store): Promise<string[]> {
   const lines = (await store.read(C.ACTIVITY_PATH) ?? '').split('\n');
   const asked = lines.flatMap((line) => {
      const reading = readJson<Reading>(line);
      return reading && OWN.has(reading.who) ? [reading.question] : [];
   });
   return [...new Set(asked.reverse())];
}

/**
 * Record which notes were just read. The open head watches this file and
 * lights those notes up, whoever did the reading.
 */
export async function noteReading(
   store: Store, question: string, hits: Hit[], who: string,
): Promise<void> {
   const old = (await store.read(C.ACTIVITY_PATH) ?? '').trim().split('\n');
   const line = JSON.stringify({ at: new Date().toISOString(), who,
      question: clip(hideSecrets(question), 160),
      pages: hits.map((h) => h.page.path) });
   await store.write(C.ACTIVITY_PATH, `${[...old.filter(Boolean), line]
      .slice(-ACTIVITY_KEPT).join('\n')}\n`);
}
