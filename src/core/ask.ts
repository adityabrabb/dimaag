// Answers a question from the vault, with the notes it used.
import * as C from './constants';
import { ANSWER_SYSTEM } from './prompts';
import { Index } from './search';
import { hideSecrets } from './secrets';
import { clip, dayOf, plain } from './text';
import type { Hit, Model, Page, Store } from './types';

const HITS = 8;
const NOTE_IN_PROMPT = 1800;
const QUOTES_SHOWN = 3;
const ACTIVITY_KEPT = 200;

/** An answer and where each part of it came from. */
export interface Answer {
   text: string;
   hits: Hit[];
   /** True when a model wrote it, false when it is only quotes. */
   written: boolean;
}

/** Find the notes for a question. */
export function look(pages: Page[], question: string, limit = HITS): Hit[] {
   return new Index(pages).find(question, limit, dayOf(new Date()));
}

/** Join the best quotes into an answer when no model is available. */
function quoted(hits: Hit[]): string {
   if (!hits.length) return 'Nothing in here about that yet.';
   return hits.slice(0, QUOTES_SHOWN)
      .map((h, i) => `${h.page.title}: ${clip(h.quote, 240)} [${i + 1}]`)
      .join('\n');
}

/** Answer in words when a model is on, and in quotes when it is not. */
export async function ask(
   pages: Page[], question: string, model: Model | null,
): Promise<Answer> {
   const hits = look(pages, question);
   if (!hits.length || !model) {
      return { text: quoted(hits), hits, written: false };
   }
   const notes = hits.map((h, i) => `[${i + 1}] ${h.page.title} `
      + `(${h.page.kind}, ${h.page.last || 'no date'})\n`
      + clip(plain(h.page.text), NOTE_IN_PROMPT)).join('\n\n');
   try {
      const text = await model.ask(ANSWER_SYSTEM, `Today is `
         + `${dayOf(new Date())}.\n\n${notes}\n\nQUESTION: ${question}`);
      return { text: text.trim(), hits, written: true };
   } catch {
      return { text: quoted(hits), hits, written: false };
   }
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
