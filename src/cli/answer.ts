// Prints what the brain knows: for a person in words, for a program as notes.
import { join } from 'node:path';
import { ask, look, noteReading } from '../core/ask';
import * as C from '../core/constants';
import { readData, readPages } from '../core/fill';
import { inboxPages } from '../core/remember';
import { terms } from '../core/search';
import { hideSecrets } from '../core/secrets';
import { clip, plain } from '../core/text';
import type { Brief, Hit, Model, Page, Store } from '../core/types';
import { work, wrap, type Dialog } from './dialog';
import { bold, FAINT, harmless, link, paint, PART_COLOUR } from './paint';

const LIMIT = 6;
const NOTHING = 'Nothing in the brain about that yet.';
const QUOTE = 160;
const INDENT = 4;

/** Every page, and what still waits in the inbox. */
async function allPages(store: Store): Promise<Page[]> {
   return [...await readPages(store), ...await inboxPages(store)];
}

/** Make the words that were asked for stand out in a sentence. */
function mark(sentence: string, question: string): string {
   const asked = new Set(terms(question));
   return sentence.replace(/[\p{L}\p{N}][\p{L}\p{M}\p{N}+#.-]*/gu, (word) =>
      terms(word).some((term) => asked.has(term)) ? bold(word) : word);
}

/** One result: its name, a click away, and the line that fits. */
function result(
   store: Store, { page, quote }: Hit, n: number, question: string,
): string {
   const about = [C.PARTS.find(({ kind }) => kind === page.kind)?.folder,
      page.last].filter(Boolean).join(', ');
   const line = mark(harmless(clip(hideSecrets(quote), QUOTE)), question);
   return `${paint(`[${n}]`, PART_COLOUR[page.kind])} `
      + `${link(bold(harmless(page.title)), join(store.folder, page.path))}  `
      + `${paint(about, FAINT)}\n${wrap(line, INDENT)}`;
}

/**
 * Answer a person: in words first, when a model is on, and then with the
 * notes that fit. Returns those notes, so that one can be opened.
 */
export async function answerPerson(
   store: Store, question: string, model: Model | null, dialog: Dialog,
): Promise<Hit[]> {
   const pages = await allPages(store);
   const brief = await readData<Brief | null>(store, C.BRIEF_PATH, null);
   const busy = work(dialog);
   busy.tell(model ? `Thinking with ${model.label}` : 'Looking');
   const { text, hits, written, meant } = await ask(pages, question, model,
      brief?.due);
   await noteReading(store, meant, hits, 'terminal');
   busy.end(meant === question ? `Searched ${pages.length} notes`
      : `Showing results for ${bold(harmless(meant))}`);
   if (written) dialog.say(harmless(hideSecrets(plain(text))));
   else if (model && pages.length) dialog.say(`${model.label} did not answer.`);
   const shown = hits.slice(0, LIMIT);
   if (shown.length) {
      dialog.say(shown.map((hit, i) =>
         result(store, hit, i + 1, meant)).join('\n'));
   } else if (!written) dialog.say(NOTHING);
   return shown;
}

/** Give a program the notes themselves, to read on its own. */
export async function answerProgram(
   store: Store, question: string, limit = LIMIT,
): Promise<Hit[]> {
   const { hits, meant } = look(await allPages(store), question, limit);
   await noteReading(store, meant, hits, 'terminal');
   if (meant !== question) console.log(`Showing results for: ${meant}`);
   if (!hits.length) console.log(NOTHING);
   hits.forEach(({ page, quote }, i) => console.log(`[${i + 1}] ${page.path}`
      + `${page.last ? ` (${page.last})` : ''}\n    ${hideSecrets(quote)}`));
   return hits;
}
