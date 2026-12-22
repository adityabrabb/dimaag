// Stand-ins shared by the tests: a vault in memory and a scripted model.
import type { Entity, Fact, Kind, Model, Page, Store }
   from '../src/core/types';

/**
 * A vault in memory that behaves like Windows and macOS: "App.md" and
 * "app.md" are one file, and the first spelling written is the one kept.
 */
export class MemoryStore implements Store {
   readonly folder = '';
   private files = new Map<string, { path: string; text: string }>();
   writes = 0;

   constructor(files: Record<string, string> = {}) {
      for (const [path, text] of Object.entries(files)) {
         this.files.set(path.toLowerCase(), { path, text });
      }
   }

   async read(path: string): Promise<string | null> {
      return this.files.get(path.toLowerCase())?.text ?? null;
   }

   async write(path: string, text: string): Promise<void> {
      this.writes++;
      const old = this.files.get(path.toLowerCase());
      this.files.set(path.toLowerCase(), { path: old?.path ?? path, text });
   }

   async remove(path: string): Promise<void> {
      this.files.delete(path.toLowerCase());
   }

   async list(): Promise<string[]> {
      return [...this.files.values()].map((file) => file.path)
         .filter((path) => path.endsWith('.md') && !path.startsWith('.'));
   }
}

/** A model that answers from a function and counts its questions. */
export class ScriptedModel implements Model {
   readonly label = 'scripted';
   readonly joins = true;
   asked: { system: string; prompt: string }[] = [];

   constructor(private reply: (system: string, prompt: string) => string) {}

   async ask(system: string, prompt: string): Promise<string> {
      this.asked.push({ system, prompt });
      return this.reply(system, prompt);
   }
}

/** An entity with sensible blanks. */
export function entity(
   kind: Kind, name: string, facts: Partial<Fact>[] = [],
): Entity {
   return { kind, name, aliases: [], first: '', last: '',
      compiled: { now: `About ${name}.`, open: [], decided: [], due: [] },
      facts: facts.map((fact) => ({ kind, name, type: 'about', say: '',
         date: '', source: 'a test', ...fact })) };
}

/** A page with sensible blanks. */
export function page(
   title: string, text: string, more: Partial<Page> = {},
): Page {
   return { path: `Ideas/${title}.md`, title, kind: 'idea', aliases: [],
      text, last: '', facts: 1, ...more };
}
