// What opens when somebody types "neurodrill" and nothing else: the head,
// what is in it, what is coming up, and a place to ask.
import { join } from 'node:path';
import { pastQuestions } from '../core/ask';
import * as C from '../core/constants';
import { readData, readPages } from '../core/fill';
import { hideSecrets } from '../core/secrets';
import { clip, dayOf, daysBetween } from '../core/text';
import type { Brief, Hit, Store } from '../core/types';
import { searchBox } from './box';
import { Stopped, type Dialog } from './dialog';
import { drawHead } from './face';
import { bold, FAINT, harmless, paint, PART_COLOUR, PINK } from './paint';
import { suggester } from './suggest';

const HEAD_WIDTH = 34;
const GAP = 4;
/** Below this the text gets the whole width. */
const LEAST_TEXT = 40;
const NAME_WIDTH = 12;
const DUE_SHOWN = 3;

/** Something to do from here, typed as "/name". */
export interface Command {
   does: string;
   run: (rest: string) => Promise<void>;
}

/** Days from now, the way people say it. */
function when(date: string, today: string): string {
   const days = daysBetween(today, date);
   return ['today', 'tomorrow'][days] ?? `in ${days} days`;
}

/** The words next to the head. */
function facts(brief: Brief | null, width: number): string[] {
   const title = bold(paint('NEURODRILL', PINK));
   if (!brief) return [title, 'Nothing in here yet. Type /fill to start.'];
   const { counts, due, open, leads, built } = brief;
   const today = dayOf(new Date());
   const full = C.PARTS.filter(({ kind }) => counts[kind]);
   const total = full.reduce((sum, { kind }) => sum + (counts[kind] ?? 0), 0);
   const cells = full.map(({ kind, folder }) =>
      `${paint('■', PART_COLOUR[kind])} ${folder.padEnd(NAME_WIDTH)}`
         + `${counts[kind]}`.padStart(4));
   const half = Math.ceil(cells.length / 2);
   const line = (label: string, text: string): string =>
      `${paint(label, FAINT)} ${clip(harmless(hideSecrets(text)),
         width - label.length - 1)}`;
   const ahead = due.filter(({ date }) => date >= today).slice(0, DUE_SHOWN);
   return [title,
      paint(`${total} ${total === 1 ? 'note' : 'notes'}, last filled `
         + dayOf(new Date(built)), FAINT), '',
      ...cells.slice(0, half).map((cell, i) =>
         `${cell}${' '.repeat(GAP)}${cells[half + i] ?? ''}`), '',
      ...ahead.map(({ date, what }) => line(when(date, today), what)),
      ...open.slice(0, 1).map(({ what }) => line('unfinished', what)),
      ...leads.slice(0, 1).map(({ a, b }) => line('you forgot',
         `${a} + ${b}`))];
}

/** The head with the words beside it, or only the words when it is narrow. */
export function screen(brief: Brief | null, columns: number): string {
   const room = columns - HEAD_WIDTH - GAP * 2;
   if (room < LEAST_TEXT) return facts(brief, columns - GAP).join('\n');
   const head = drawHead(brief?.counts ?? {}, HEAD_WIDTH);
   const words = facts(brief, room);
   const top = Math.max(0, Math.floor((head.length - words.length) / 2));
   return Array.from({ length: Math.max(head.length, words.length) },
      (_, i) => `  ${head[i] ?? ' '.repeat(HEAD_WIDTH)}${' '.repeat(GAP)}`
         + (words[i - top] ?? '')).join('\n');
}

/** Questions worth asking first, about what is really in there. */
function ideas(brief: Brief | null): string[] {
   const counts = brief?.counts ?? {};
   return [
      ...counts.lesson ? ['What did I learn last?'] : [],
      ...counts.project ? ['What are my projects?'] : [],
      ...counts.idea ? ['Which ideas have I not built yet?'] : [],
      'What is new?',
   ];
}

/** Ask, answer, and again, until the person has enough. */
export async function home(
   store: Store, dialog: Dialog,
   answer: (question: string) => Promise<Hit[]>,
   open: (path: string) => void,
   commands: Record<string, Command>,
): Promise<void> {
   const brief = await readData<Brief | null>(store, C.BRIEF_PATH, null);
   console.log(`\n${screen(brief, process.stdout.columns)}\n`);
   let hits: Hit[] = [];
   for (;;) {
      const line = await searchBox(suggester(await readPages(store),
         await pastQuestions(store), ideas(brief), commands), hits.length);
      const [, name, rest] = /^\/(\S*)\s*(.*)$/.exec(line) ?? [];
      if (name === 'quit' || /^(?:quit|exit)$/i.test(line)) return;
      const hit = hits[Number(line) - 1];
      try {
         if (hit) open(join(store.folder, hit.page.path));
         else if (name === undefined) hits = await answer(line);
         else if (Object.hasOwn(commands, name)) await commands[name].run(rest);
         else dialog.say(`There is no /${harmless(name)}. Type / for a list.`);
      } catch (error) {
         // ----- a question that was closed ends the command, not the visit
         if (!(error instanceof Stopped)) dialog.say((error as Error).message);
      }
   }
}
