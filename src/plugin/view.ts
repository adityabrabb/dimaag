// The home screen: the head, what it says, and the box to ask it things.
import { ItemView, Keymap, Notice, type WorkspaceLeaf } from 'obsidian';
import { PARTS } from '../core/constants';
import { clip, plain, sentences } from '../core/text';
import type { Hit, Kind, Page } from '../core/types';
import { Bubble, type Speech } from './bubble';
import { Head, drawTitle } from './head';
import type NeurodrillPlugin from './main';
import { savePoster } from './poster';
import { cleanHome } from './vault-store';
import { setupForm } from './setup';
import { briefing, captionFor, measured } from './speeches';

export const VIEW_TYPE = 'neurodrill-head';
const WATCH_MS = 1500;
const BLINK_MS = 5200;
const LIT_MS = 6000;
const LIST_SHOWN = 14;
const CAPTION = 'Fig. 1. The size of each part is measured from your notes.';

/** The tab with the head in it. */
export class HeadView extends ItemView {
   private head: Head | null = null;
   private bubble!: Bubble;
   private stage!: HTMLElement;
   private caption!: HTMLElement;
   private lines: Speech[] = [];
   private line = 0;
   private asked = 0;

   constructor(leaf: WorkspaceLeaf, private plugin: NeurodrillPlugin) {
      super(leaf);
   }

   getViewType(): string {
      return VIEW_TYPE;
   }

   getDisplayText(): string {
      return 'Neurodrill';
   }

   getIcon(): string {
      return 'brain';
   }

   /** Build the screen and start the small signs of life. */
   async onOpen(): Promise<void> {
      this.contentEl.empty();
      this.contentEl.addClass('neurodrill-view');
      await this.plugin.brain.load();
      this.build();
      this.registerDomEvent(this.contentEl, 'pointermove', (event) =>
         this.head?.look(event.clientX, event.clientY));
      this.registerDomEvent(this.contentEl, 'keydown', (event) => {
         if (event.key === 'Escape' && this.head?.inside) this.leavePart();
      });
      this.registerInterval(window.setInterval(() => this.head?.blink(),
         BLINK_MS));
      this.registerInterval(window.setInterval(() => void this.watch(),
         WATCH_MS));
   }

   /** Let go of the size watcher. */
   async onClose(): Promise<void> {
      this.bubble?.destroy();
   }

   /** Draw everything from the current notes. */
   build(): void {
      const { brain } = this.plugin;
      this.bubble?.destroy();
      this.contentEl.empty();
      this.stage = this.contentEl.createDiv({
         cls: `neurodrill-stage${brain.brief ? '' : ' is-empty'}` });
      // ----- The question box comes first, so Obsidian puts the cursor
      // ----- there and Tab then walks through the parts of the head.
      if (brain.brief) {
         this.buildAsk();
         this.buildKeys();
      }
      drawTitle(this.stage);
      this.stage.createDiv({ cls: 'neurodrill-measured', text: brain.brief
         ? measured(brain.config.owner, brain.brief)
         : 'It digs up what you forgot you knew.' });
      this.head = new Head(this.stage, brain.portrait, brain.sizes(), {
         hover: (kind) => this.setCaption(kind ? captionFor(kind)
            : CAPTION),
         open: (kind) => this.enterPart(kind),
         note: (path, event) => void this.openNote(path, event),
         hoverNote: (note) => this.setCaption(note
            ? this.glance(note.path) : CAPTION),
      });
      this.bubble = new Bubble(this.stage, () => this.head?.mouth() ?? null,
         (path, event) => void this.openNote(path, event));
      this.caption = this.stage.createDiv({ cls: 'neurodrill-caption' });
      this.setCaption(CAPTION);
      if (brain.brief) {
         this.lines = briefing(brain.brief);
         this.speak(0);
      } else {
         this.bubble.say({ kicker: 'I am empty',
            head: 'What should I read?' });
         setupForm(this.bubble.slot(), this.plugin, () =>
            void this.fill(true));
      }
   }

   /** The slip of paper at the bottom right. */
   private buildAsk(): void {
      const form = this.stage.createEl('form', { cls: 'neurodrill-ask' });
      const input = form.createEl('input', { type: 'text',
         placeholder: 'Ask your head anything' });
      form.createEl('button', { cls: 'neurodrill-button is-main', text: 'Ask',
         type: 'submit' });
      form.addEventListener('submit', (event) => {
         event.preventDefault();
         const question = input.value.trim();
         if (question) void this.ask(question);
      });
   }

   /** Real buttons for the parts, for the keyboard and screen readers. */
   private buildKeys(): void {
      const { brain } = this.plugin;
      const sizes = brain.sizes();
      const row = this.stage.createDiv({ cls: 'neurodrill-keys' });
      for (const { kind, folder } of PARTS) {
         const key = row.createEl('button', {
            text: `${folder}, ${sizes[kind] ?? 0} notes` });
         key.addEventListener('click', () => this.enterPart(kind));
         key.addEventListener('focus', () => {
            this.head?.point(kind);
            this.setCaption(captionFor(kind));
         });
         key.addEventListener('blur', () => this.head?.point(null));
      }
   }

   private setCaption(text: string): void {
      this.caption.setText(text);
   }

   /** The first sentence of a note, for the caption. */
   private glance(path: string, limit = 190): string {
      const page = this.plugin.brain.pages.find((p) => p.path === path);
      const first = page ? sentences(plain(page.text)).slice(0, 2) : [];
      return clip(first.join(' ') || page?.title || '', limit);
   }

   /** Say one of today's lines, with a way to hear the next. */
   private speak(index: number): void {
      this.line = (index + this.lines.length) % this.lines.length;
      const speech = this.lines[this.line];
      const links = speech.links?.map((link) => ({ title: link.title,
         path: this.plugin.brain.byTitle(link.path)?.path ?? link.path }));
      const more = this.lines.length > 1;
      this.bubble.say({ ...speech, links, choices: [
         ...(more ? [{ label: `Next (${this.line + 1} of `
            + `${this.lines.length})`, main: true,
         run: () => this.speak(this.line + 1) }] : []),
         { label: 'Refresh', run: () => void this.fill() },
         { label: 'Save as picture', run: () => void this.picture() },
      ] });
      const named = [...links?.map((l) => l.title) ?? [],
         ...speech.proof?.map((p) => p.page) ?? []];
      const kinds = named.map((t) => this.plugin.brain.byTitle(t)?.kind)
         .filter((kind): kind is Kind => kind !== undefined);
      this.head?.light(kinds);
   }

   /** Look inside one part. */
   private enterPart(kind: Kind): void {
      if (this.head?.inside === kind) return;
      const notes = this.plugin.brain.notesOf(kind);
      this.head?.light([]);
      this.head?.zoom(kind, notes);
      const part = PARTS.find((p) => p.kind === kind)!;
      this.bubble.say({ kicker: part.folder,
         head: notes.length ? `${notes.length} ${part.hint}.`
            : 'Nothing here yet.',
         body: `The 1842 chart calls this spot ${part.faculty}.`,
         list: notes.slice(0, LIST_SHOWN).map((note) => ({
            title: note.title, path: note.path,
            note: `${note.facts} fact${note.facts === 1 ? '' : 's'}` })),
         choices: [{ label: 'Back to the whole head', main: true,
            run: () => this.leavePart() }] });
   }

   /** Step back out to the whole head. */
   private leavePart(): void {
      this.head?.zoom(null);
      this.speak(this.line);
   }

   /** Quotes at once, then the answer in words when a model is on. */
   async ask(asked: string): Promise<void> {
      const { brain } = this.plugin;
      const question = asked.charAt(0).toUpperCase() + asked.slice(1);
      const turn = ++this.asked;
      if (this.head?.inside) this.head.zoom(null);
      const hits = await brain.look(question);
      this.showHits(hits);
      const back = { label: 'Back to today',
         run: () => this.speak(this.line) };
      const list = hits.map((hit) => ({ title: hit.page.title,
         path: hit.page.path, note: clip(hit.quote, 110) }));
      this.bubble.say({ kicker: question, list, choices: [back],
         head: hits.length || brain.thinks ? 'Let me think.'
            : 'Nothing in here about that.',
         body: hits.length || brain.thinks ? undefined
            : 'Tell me about it, and I will know next time.' });
      if (!hits.length && !brain.thinks) return;
      this.head?.think(true);
      const answer = await brain.answer(question);
      if (turn !== this.asked) return;
      this.head?.think(false);
      this.bubble.say({ kicker: question, body: answer.text,
         links: answer.hits.map((hit) => ({ title: hit.page.title,
            path: hit.page.path })),
         choices: [back] });
   }

   /** Light the parts a reading touched. */
   private showHits(hits: Hit[]): void {
      this.head?.light(hits.map((hit) => hit.page.kind),
         hits.map((hit) => hit.page.path));
   }

   /** Show when an agent reads the brain, or refills it. */
   private async watch(): Promise<void> {
      const { brain } = this.plugin;
      if (brain.busy || !this.contentEl.isShown()) return;
      const reading = await brain.newReading();
      if (reading) {
         const pages = reading.pages
            .map((path) => brain.pages.find((page) => page.path === path))
            .filter((page): page is Page => page !== undefined);
         this.head?.light(pages.map((page) => page.kind), reading.pages);
         this.bubble.say({ kicker: `Your ${reading.who} just asked me`,
            head: clip(reading.question, 120),
            list: pages.map((page) => ({ title: page.title,
               path: page.path, note: this.glance(page.path, 90) })),
            choices: [{ label: 'Back to today',
               run: () => this.speak(this.line) }] });
         window.setTimeout(() => this.head?.light([]), LIT_MS);
      } else if (await brain.refilled()) {
         await brain.load();
         this.build();
      }
   }

   /**
    * Read everything again, telling the person how it is going. The first
    * time, only the form's own button may start it.
    */
   async fill(chosen = false): Promise<void> {
      const { brain } = this.plugin;
      if (brain.busy) return;
      if (!brain.brief && !chosen) {
         new Notice('First choose what I may read.');
         return;
      }
      this.head?.think(true);
      try {
         const result = await brain.fill((what, done, total) =>
            this.bubble.say({ kicker: 'Reading', head: `${what}.`,
               body: total ? `${done} of ${total}` : 'One moment.',
               progress: total ? (done ?? 0) / total : 0 }));
         this.build();
         if (result.failed.length) {
            new Notice(`${result.failed.length} pieces could not be read. `
               + result.failed[0]);
         }
      } catch (error) {
         this.bubble.say({ kicker: 'That did not work',
            head: clip((error as Error).message, 160),
            choices: [{ label: 'Try again', main: true,
               run: () => void this.fill(chosen) },
            { label: 'Back', run: () => this.build() }] });
      } finally {
         this.head?.think(false);
      }
   }

   /** Save the head as a picture: your name and counts, no note titles. */
   async picture(): Promise<void> {
      const { brain, data } = this.plugin;
      const line = brain.brief
         ? measured(brain.config.owner, brain.brief) : '';
      try {
         const path = await savePoster(this.app, brain.portrait,
            brain.sizes(), line, cleanHome(data.home));
         new Notice(`Saved ${path}`);
         const file = this.app.vault.getFileByPath(path);
         if (file) await this.app.workspace.getLeaf('tab').openFile(file);
      } catch (error) {
         new Notice(`No picture: ${(error as Error).message}`);
      }
   }

   /** Open a note by path or title, in a new tab next to the head. */
   private async openNote(
      target: string, event?: MouseEvent,
   ): Promise<void> {
      const { brain } = this.plugin;
      const path = target.endsWith('.md') ? target
         : brain.byTitle(target)?.path;
      const file = path ? await brain.file(path) : null;
      if (!file) {
         new Notice(`There is no note called ${target}.`);
         return;
      }
      const where = event ? Keymap.isModEvent(event) || 'tab' : 'tab';
      await this.app.workspace.getLeaf(where).openFile(file);
   }
}
