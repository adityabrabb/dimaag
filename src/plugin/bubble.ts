// The speech bubble: what the head is saying, and its hand-cut outline.
import { draw } from './head';

/** A button under what is being said. */
export interface Choice {
   label: string;
   /** Drawn solid when true. */
   main?: boolean;
   run: () => void;
}

/** One thing to say. */
export interface Speech {
   /** Small line above, such as "Due in 4 days". */
   kicker?: string;
   /** The line in big type. Keep it short. */
   head?: string;
   /** Normal text. Words like [2] become links when links are given. */
   body?: string;
   /** Quotes that prove it, each with the note it came from. */
   proof?: { quote: string; page: string }[];
   /** Notes behind [1], [2] and so on. */
   links?: { title: string; path: string }[];
   /** Rows that open a note. */
   list?: { title: string; path: string; note: string }[];
   choices?: Choice[];
   /** 0 to 1 while working. */
   progress?: number;
}

const TAIL = 34;
const EDGE = 9;
const LONG_HEAD = 44;
const LONGER_HEAD = 105;

/** Repeatable wobble, so the outline does not shimmer on resize. */
function wobble(seed: number): number {
   const wave = Math.sin(seed * 12.9898) * 43758.5453;
   return (wave - Math.floor(wave) - 0.5) * 2;
}

/** Which way the tail points, and how far along that side it sits. */
export interface Tail {
   side: 'left' | 'top';
   at: number;
}

/** A box outline cut by hand, with a tail pointing at the mouth. */
export function cutOutline(w: number, h: number, tail: Tail): string {
   const at = (x: number, y: number, n: number): string =>
      `${(x + wobble(n) * 4).toFixed(1)} ${(y + wobble(n + 50) * 4)
         .toFixed(1)}`;
   const up = tail.side === 'top';
   const l = up ? EDGE : TAIL + EDGE;
   const t = up ? TAIL + EDGE : EDGE;
   const [r, b] = [w - EDGE, h - EDGE];
   const HALF = 23;
   const ROOM = 44;
   const spot = Math.max((up ? l : t) + ROOM,
      Math.min((up ? r : b) - ROOM, tail.at));
   const top = up
      ? `L${at(spot - HALF, t, 2)}L${spot + 6} ${EDGE}L${at(spot + HALF, t, 9)}`
      : `L${at((l + r) / 2, t - 3, 2)}`;
   const left = up ? `L${at(l - 2, (t + b) / 2, 8)}`
      : `L${at(l, spot + HALF, 8)}L${EDGE} ${spot - 4}`
         + `L${at(l - 1, spot - HALF, 9)}`;
   return `M${at(l + 6, t, 1)}${top}L${at(r - 6, t + 2, 3)}`
      + `L${at(r + 2, (t + b) / 2, 4)}L${at(r - 3, b - 4, 5)}`
      + `L${at((l + r) / 2, b + 3, 6)}L${at(l + 5, b, 7)}${left}Z`;
}

/** The bubble element. */
export class Bubble {
   readonly el: HTMLElement;
   private shape: SVGElement;
   private body: HTMLElement;
   private watcher: ResizeObserver;

   constructor(
      parent: HTMLElement, private mouth: () => [number, number] | null,
      private openNote: (path: string, event: MouseEvent) => void,
   ) {
      this.el = parent.createDiv({ cls: 'neurodrill-bubble' });
      this.shape = draw(this.el, 'svg', { class: 'neurodrill-bubble-shape',
         'aria-hidden': 'true' });
      this.body = this.el.createDiv({ cls: 'neurodrill-bubble-body',
         attr: { 'aria-live': 'polite' } });
      this.watcher = new ResizeObserver(() => this.redraw());
      this.watcher.observe(this.el);
   }

   /** Stop watching for size changes. */
   destroy(): void {
      this.watcher.disconnect();
   }

   /** Cut the outline again to fit the words, tail toward the mouth. */
   private redraw(): void {
      const { left, top, width, height } = this.el.getBoundingClientRect();
      if (!width) return;
      const [x, y] = this.mouth() ?? [left, top + height / 2];
      // ----- Judged by the side alone. The tail changes the height, so
      // ----- judging by height would flip the bubble back and forth.
      const above = x > left + EDGE;
      this.el.toggleClass('is-below', above);
      const path = cutOutline(width, height, above
         ? { side: 'top', at: x - left } : { side: 'left', at: y - top });
      this.shape.replaceChildren();
      this.shape.setAttribute('viewBox', `0 0 ${width} ${height}`);
      draw(this.shape, 'path', { class: 'neurodrill-bubble-shadow', d: path,
         transform: 'translate(7 9)' });
      draw(this.shape, 'path', { class: 'neurodrill-bubble-paper', d: path });
   }

   /** Say something new. */
   say(speech: Speech): void {
      const body = this.body;
      body.empty();
      if (speech.kicker) {
         body.createDiv({ cls: 'neurodrill-kicker', text: speech.kicker });
      }
      if (speech.head) {
         const { length } = speech.head;
         const long = length > LONGER_HEAD ? ' is-longer'
            : length > LONG_HEAD ? ' is-long' : '';
         body.createEl('h2', { cls: `neurodrill-say${long}`,
            text: speech.head });
      }
      if (speech.body) this.write(body, speech);
      for (const { quote, page } of speech.proof ?? []) {
         const row = body.createEl('blockquote', { cls: 'neurodrill-proof' });
         row.createSpan({ text: `“${quote}” ` });
         this.link(row, page, page);
      }
      if (speech.list?.length) {
         const rows = body.createEl('ul', { cls: 'neurodrill-list' });
         for (const { title, path, note } of speech.list) {
            const row = rows.createEl('li');
            this.link(row, title, path);
            row.createSpan({ text: note });
         }
      }
      if (speech.progress !== undefined) {
         const bar = body.createDiv({ cls: 'neurodrill-bar' });
         bar.createDiv().style.setProperty('--done',
            `${Math.round(speech.progress * 100)}%`);
      }
      if (speech.choices?.length) {
         const row = body.createDiv({ cls: 'neurodrill-choices' });
         for (const choice of speech.choices) {
            row.createEl('button', { text: choice.label,
               cls: `neurodrill-button${choice.main ? ' is-main' : ''}` })
               .addEventListener('click', choice.run);
         }
      }
      body.scrollTop = 0;
      this.redraw();
   }

   /** Paragraphs, with note numbers as small links and a key below. */
   private write(parent: HTMLElement, speech: Speech): void {
      const text = speech.body ?? '';
      const links = speech.links ?? [];
      const used = links.map((_, i) => text.includes(`[${i + 1}]`));
      const lone = /^\[1\]$/.test(text.trim());
      for (const line of lone ? [] : text.split('\n')) {
         const row = parent.createEl('p',
            { cls: links.length ? 'neurodrill-answer' : '' });
         for (const part of line.split(/(\[\d+\])/)) {
            const n = Number(/^\[(\d+)\]$/.exec(part)?.[1] ?? 0);
            if (n && links[n - 1]) {
               this.link(row, String(n), links[n - 1].path);
            } else {
               row.appendText(part);
            }
         }
      }
      if (!links.length) return;
      const key = parent.createDiv({ cls: 'neurodrill-key' });
      links.forEach(({ title, path }, i) => {
         if (used[i]) this.link(key, lone ? title : `${i + 1} ${title}`,
            path);
      });
   }

   /** A small tag that opens a note. */
   private link(parent: HTMLElement, text: string, path: string): void {
      const tag = parent.createEl('a', { cls: 'neurodrill-tag', text,
         attr: { href: '#' } });
      tag.addEventListener('click', (event) => {
         event.preventDefault();
         this.openNote(path, event);
      });
   }

   /** Add a custom element, such as a form, under the words. */
   slot(): HTMLElement {
      return this.body.createDiv({ cls: 'neurodrill-slot' });
   }
}
