// The plugin's hold on the brain: its notes, its brief, its settings.
import type { App, TFile } from 'obsidian';
import { ask, look, noteReading, type Answer } from '../core/ask';
import { readConfig, suggested } from '../core/config';
import * as C from '../core/constants';
import { fill, readData, readPages, type FillResult } from '../core/fill';
import { pickModel } from '../core/model';
import { inboxPages, remember } from '../core/remember';
import { daysBetween, dayOf } from '../core/text';
import type {
   Brief, Config, Hit, Kind, Model, Page, Tell,
} from '../core/types';
import { CLASSIC } from './classic';
import type { NoteCell } from './head';
import { readPortrait, type Portrait } from './portrait';
import { VaultStore } from './vault-store';

const FRESH_DAYS = 30;
/** A head of your own, kept with your notes and never sent anywhere. */
const HEAD_PATH = `${C.DATA_DIR}/head.json`;

/** One reading of the brain, by the person or by an agent. */
export interface Reading {
   at: string;
   who: string;
   question: string;
   pages: string[];
}

/** Everything the view needs, without knowing where it is kept. */
export class Brain {
   pages: Page[] = [];
   brief: Brief | null = null;
   config: Config = suggested();
   portrait: Portrait = CLASSIC;
   busy = false;
   private store: VaultStore;
   private seen = 0;

   constructor(app: App, home: string) {
      this.store = new VaultStore(app, home);
   }

   /** The folder on disk that relative paths start from. */
   get folder(): string {
      return this.store.folder;
   }

   /** Read settings, brief and notes. */
   async load(): Promise<void> {
      this.brief = await readData<Brief | null>(this.store, C.BRIEF_PATH,
         null);
      // ----- Before the first fill nothing is on disk, and what the form
      // ----- holds so far stays as it is.
      const saved = await this.store.read(C.CONFIG_PATH);
      if (saved || this.brief) this.config = readConfig(saved);
      this.pages = this.brief ? await readPages(this.store) : [];
      this.portrait = readPortrait(await this.store.read(HEAD_PATH))
         ?? CLASSIC;
      this.seen = await this.store.changed(C.ACTIVITY_PATH);
   }

   /**
    * Keep the settings where the command line can read them too. Before
    * the first fill they are only suggestions, so they are not saved.
    */
   async saveConfig(): Promise<void> {
      if (!this.brief && !this.busy) return;
      await this.store.write(C.CONFIG_PATH,
         JSON.stringify(this.config, null, 2));
   }

   /** Deadlines holds its own notes and any note with a date ahead. */
   private pagesIn(kind: Kind): Page[] {
      const today = dayOf(new Date());
      const dated = new Set(kind !== 'event' ? [] : this.brief?.due
         .filter((due) => due.date >= today).map((due) => due.page));
      return this.pages.filter((page) => page.kind === kind
         || dated.has(page.title));
   }

   /** How many notes each part holds. */
   sizes(): Partial<Record<Kind, number>> {
      return Object.fromEntries(C.PARTS.map(({ kind }) =>
         [kind, this.pagesIn(kind).length]));
   }

   /** Notes of one part, the best known and most recent first. */
   notesOf(kind: Kind): NoteCell[] {
      const today = dayOf(new Date());
      return this.pagesIn(kind)
         .map((page) => {
            const age = page.last ? daysBetween(page.last, today)
               : FRESH_DAYS;
            return { path: page.path, title: page.title, facts: page.facts,
               fresh: Math.max(0, 1 - age / FRESH_DAYS) };
         })
         .sort((a, b) => b.fresh + Math.log2(b.facts + 1) / 4
            - a.fresh - Math.log2(a.facts + 1) / 4);
   }

   /** Find a note by its title. */
   byTitle(title: string): Page | undefined {
      return this.pages.find((page) => page.title === title);
   }

   /** A note as a file the rest of Obsidian can open. */
   file(path: string): Promise<TFile | null> {
      return this.store.file(path);
   }

   /** Every page, and what still waits in the inbox. */
   private async readable(): Promise<Page[]> {
      return [...this.pages, ...await inboxPages(this.store)];
   }

   /** Notes that match a question, straight away. */
   async look(question: string): Promise<Hit[]> {
      const hits = look(await this.readable(), question);
      await noteReading(this.store, question, hits, 'you');
      this.seen = await this.store.changed(C.ACTIVITY_PATH);
      return hits;
   }

   /** The answer in words, when a model is on. */
   async answer(question: string): Promise<Answer> {
      let model: Model | null = null;
      try {
         model = pickModel(this.config.model);
      } catch {
         // ----- a model that is gone still leaves the quotes
      }
      return ask(await this.readable(), question, model);
   }

   /** Save a line for the next refresh. */
   async remember(text: string): Promise<void> {
      await remember(this.store, text);
   }

   /** Read every source again and rewrite what changed. */
   async fill(tell: Tell): Promise<FillResult> {
      this.busy = true;
      try {
         await this.saveConfig();
         const result = await fill(this.config, this.store,
            pickModel(this.config.model), tell);
         await this.load();
         return result;
      } finally {
         this.busy = false;
      }
   }

   /** The newest reading by someone else, or null when nothing changed. */
   async newReading(): Promise<Reading | null> {
      const time = await this.store.changed(C.ACTIVITY_PATH);
      if (time <= this.seen) return null;
      this.seen = time;
      const lines = (await this.store.read(C.ACTIVITY_PATH) ?? '').trim()
         .split('\n');
      try {
         const last = JSON.parse(lines[lines.length - 1]) as Reading;
         return last.who === 'you' ? null : last;
      } catch {
         return null; // ----- caught it half written; the next look works
      }
   }

   /** True when another program refilled the brain while we watched. */
   async refilled(): Promise<boolean> {
      if (this.busy) return false;
      const brief = await readData<Brief | null>(this.store, C.BRIEF_PATH,
         null);
      return Boolean(brief && brief.built !== this.brief?.built);
   }
}
