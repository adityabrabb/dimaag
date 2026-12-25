// Questions to the person at the terminal, and what to do without one.
import { createInterface } from 'node:readline/promises';

/** Somewhere to say things, and to ask when somebody is there. */
export interface Dialog {
   say: (line: string) => void;
   ask: ((question: string) => Promise<string>) | null;
}

/** The terminal this runs in. Programs that run it cannot be asked. */
export function terminal(): Dialog {
   return {
      say: (line) => { console.log(line); },
      ask: process.stdin.isTTY && process.stdout.isTTY
         ? async (question) => {
            const line = createInterface(process.stdin, process.stdout);
            const answer = await line.question(question);
            line.close();
            return answer.trim();
         } : null,
   };
}

/** Show a list with numbers. */
function show(dialog: Dialog, title: string, items: string[]): void {
   dialog.say(`\n${title}`);
   items.forEach((item, i) => { dialog.say(`  ${i + 1}. ${item}`); });
}

/** Ask until the answer is numbers from the list, and return its items. */
async function numbers<T>(
   { ask }: Dialog, question: string, items: T[],
): Promise<T[]> {
   for (;;) {
      const words = (await ask!(question)).split(/[\s,]+/).filter(Boolean);
      const picked = words.map((word) => items[Number(word) - 1]);
      if (picked.every((item) => item !== undefined)) return picked;
   }
}

/** Ask what to leave out of a list. Without a person it stays whole. */
export async function keep<T>(
   dialog: Dialog, title: string, items: T[], name: (item: T) => string,
): Promise<T[]> {
   if (!dialog.ask || !items.length) return items;
   show(dialog, title, items.map(name));
   const out = await numbers(dialog,
      'Numbers to leave out, or Enter to keep them all: ', items);
   return items.filter((item) => !out.includes(item));
}

/** Ask for one item of a list. There is no answer that counts as given. */
export async function choose<T>(
   dialog: Dialog, title: string, items: T[], name: (item: T) => string,
): Promise<T> {
   show(dialog, title, items.map(name));
   for (;;) {
      const picked = await numbers(dialog, 'Number: ', items);
      if (picked.length === 1) return picked[0];
   }
}

/** Ask for the go-ahead. A program has to give it with --yes. */
export async function confirm(
   { ask }: Dialog, yes: boolean,
): Promise<boolean> {
   if (yes) return true;
   if (!ask) throw new Error('Nothing was done. Add --yes to go ahead.');
   return /^y(?:es)?$/i.test(await ask('\nGo ahead? y/N '));
}
