// Questions to the person at the terminal, and what to do without one.
import {
   confirm as yesOrNo, isCancel, log, multiselect, select, spinner, text,
} from '@clack/prompts';
import { wrapAnsi } from 'fast-wrap-ansi';
import type { Tell } from '../core/types';
import { FAINT, paint, PINK } from './paint';

const BAR_WIDTH = 24;
/** Room for the line down the left side. */
const MARGIN = 4;

/** Somebody who can answer. Lists are answered with places in the list. */
export interface Person {
   /** Enter alone gives the usual answer. */
   text: (question: string, usual: string) => Promise<string>;
   one: (question: string, names: string[]) => Promise<number>;
   /** Starts with everything ticked. */
   some: (question: string, names: string[]) => Promise<number[]>;
   yes: (question: string) => Promise<boolean>;
}

/** Somewhere to say things, and to ask when somebody is there. */
export interface Dialog {
   say: (text: string) => void;
   person: Person | null;
}

/** Work that takes a while. */
export interface Work {
   tell: Tell;
   end: (text: string) => void;
}

/** The person pressed Escape or Ctrl+C at a question. */
export class Stopped extends Error {
   constructor() {
      super('Stopped.');
   }
}

/** The answer to a question, unless the person had enough. */
export async function answered<T>(
   answer: Promise<T>,
): Promise<Exclude<T, symbol>> {
   const given = await answer;
   if (isCancel(given)) throw new Stopped();
   return given as Exclude<T, symbol>;
}

/** A list with places in it as the answers. */
const places = (names: string[]): { value: number; label: string }[] =>
   names.map((label, value) => ({ value, label }));

const PERSON: Person = {
   text: async (question, usual) => (await answered(text({
      message: question, placeholder: usual, defaultValue: usual }))).trim(),
   one: (question, names) => answered(select(
      { message: question, options: places(names) })),
   some: (question, names) => answered(multiselect({ message: question,
      options: places(names), initialValues: names.map((_, i) => i),
      required: false })),
   yes: (question) => answered(yesOrNo(
      { message: question, initialValue: false })),
};

/** Break lines between words, to fit the window, and set them in. */
export function wrap(text: string, indent = 0): string {
   const room = process.stdout.columns - MARGIN - indent;
   return wrapAnsi(text, room, { trim: indent > 0 }).split('\n')
      .map((line) => ' '.repeat(indent) + line).join('\n');
}

/** The terminal this runs in. Programs that run it cannot be asked. */
export function terminal(): Dialog {
   return process.stdin.isTTY && process.stdout.isTTY
      ? { say: (said) => { log.message(wrap(said)); }, person: PERSON }
      : { say: (said) => { console.log(said); }, person: null };
}

/** Show work on one line that moves, or line by line in a log. */
export function work({ person }: Dialog): Work {
   if (!person) {
      let last = '';
      return { end: (said) => { console.log(said); },
         tell: (what, done, total) => {
            const line = total ? `${what}: ${done} of ${total}` : what;
            if (line !== last) console.error(line);
            last = line;
         } };
   }
   const wait = spinner({ indicator: 'timer' });
   wait.start('Starting');
   return { end: (said) => { wait.stop(said); },
      tell: (what, done, total) => {
         const full = total ? Math.round(BAR_WIDTH * (done ?? 0) / total) : 0;
         wait.message(total ? `${what} ${paint('━'.repeat(full), PINK)}`
            + `${paint('━'.repeat(BAR_WIDTH - full), FAINT)} ${done} of `
            + `${total}` : what);
      } };
}

/** Ask what to keep of a list. Without a person it stays whole. */
export async function keep<T>(
   { person }: Dialog, question: string, items: T[], name: (item: T) => string,
): Promise<T[]> {
   if (!person || !items.length) return items;
   return (await person.some(question, items.map(name))).map((i) => items[i]);
}

/** Ask for the go-ahead. A program has to give it with --yes. */
export async function confirm(
   { person }: Dialog, yes: boolean,
): Promise<boolean> {
   if (yes) return true;
   if (!person) throw new Error('Nothing was done. Add --yes to go ahead.');
   return person.yes('Go ahead?');
}
