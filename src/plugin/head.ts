// Draws a head whose cells are cut from real numbers.
import { carve, scatter, smooth, type Cell, type Point } from '../core/layout';
import { PARTS } from '../core/constants';
import type { Kind } from '../core/types';
import { SCENES, TITLE } from './art';
import type { Portrait } from './portrait';

const SVG = 'http://www.w3.org/2000/svg';
const LABEL_BIG = 158;
const LABEL_SMALL = 112;
const LABEL_LEAST = 92;
const LETTER_WIDTH = 0.66;
const ZOOM_FILL = 0.86;
const NOTES_IN_ZOOM = 60;
const LINE_HEIGHT = 1.02;

/** One note as the zoomed head shows it. */
export interface NoteCell {
   path: string;
   title: string;
   /** How much is known about it. */
   facts: number;
   /** 0 is old, 1 is today. */
   fresh: number;
}

/** What the head tells its owner. */
export interface HeadEvents {
   hover(kind: Kind | null): void;
   open(kind: Kind): void;
   note(path: string, event: MouseEvent): void;
   hoverNote(note: NoteCell | null): void;
}

/** Make an SVG element with attributes, attached to a parent. */
export function draw(
   parent: Element, tag: string, attrs: Record<string, string | number> = {},
): SVGElement {
   const el = parent.ownerDocument.createElementNS(SVG, tag);
   for (const [name, value] of Object.entries(attrs)) {
      el.setAttribute(name, String(value));
   }
   parent.appendChild(el);
   return el;
}

/** Break a title over lines and size it to fit a round space. */
export function fitText(
   text: string, room: number, largest: number,
): { lines: string[]; size: number } {
   const words = text.split(/[\s_-]+/).filter(Boolean);
   let best = { lines: [text], size: 0 };
   for (let count = 1; count <= Math.min(4, words.length); count++) {
      const lines: string[] = [];
      const target = text.length / count;
      let line = '';
      for (const word of words) {
         const joined = line ? `${line} ${word}` : word;
         if (line && joined.length > target * 1.15
            && lines.length < count - 1) {
            lines.push(line);
            line = word;
         } else {
            line = joined;
         }
      }
      lines.push(line);
      const longest = Math.max(...lines.map((l) => l.length));
      const tall = lines.length * LINE_HEIGHT;
      // ----- the text block has to fit a circle, not a box
      const wide = longest * 0.52;
      const size = Math.min(largest, 2 * room / Math.hypot(wide, tall));
      if (size > best.size) best = { lines, size };
   }
   return best;
}

/** Where a cell is widest open at a given height. */
function spanAt(loop: Point[], y: number): [number, number] {
   const xs: number[] = [];
   loop.forEach((p, i) => {
      const q = loop[(i + 1) % loop.length];
      if ((p[1] > y) === (q[1] > y)) return;
      xs.push(p[0] + (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]));
   });
   return xs.length ? [Math.min(...xs), Math.max(...xs)] : [0, 0];
}

/** Where a line of lettering sits, and how large it is. */
interface LabelSpot { size: number; x: number; y: number; wide: number }

/** Find a high spot in a cell where a label fits well, and its size. */
function placeLabel(text: string, cell: Cell): LabelSpot {
   const { x, y, w, h } = cell.box;
   const STEPS = 20;
   const LOWEST = 0.52;
   const DEPTH_COST = 0.3;
   let best = { size: 0, x: x + w / 2, y: y + h * 0.3, wide: 0 };
   let top = 0;
   for (let i = 2; i <= STEPS; i++) {
      const base = y + h * LOWEST * i / STEPS;
      const low = spanAt(cell.loop, base);
      const high = spanAt(cell.loop, base - LABEL_SMALL * 0.7);
      const left = Math.max(low[0], high[0]);
      const right = Math.min(low[1], high[1]);
      const size = Math.min(LABEL_BIG, (right - left)
         / (text.length * LETTER_WIDTH));
      const score = size * (1 - DEPTH_COST * i / STEPS);
      if (score > top && base - size > y) {
         top = score;
         best = { size, y: base, x: (left + right) / 2, wide: 0 };
      }
   }
   return { ...best, wide: text.length * LETTER_WIDTH * best.size };
}

/** The giant cut-paper word that sits behind the head. */
export function drawTitle(parent: HTMLElement): void {
   const MARGIN = 24;
   const svg = draw(parent, 'svg', { class: 'neurodrill-title',
      viewBox: `0 0 ${TITLE.w + MARGIN} ${TITLE.h + MARGIN}`,
      'aria-hidden': 'true' });
   draw(svg, 'path', { class: 'neurodrill-title-shadow', d: TITLE.d,
      transform: 'translate(18 22)' });
   draw(svg, 'path', { class: 'neurodrill-title-face', d: TITLE.d });
}

/** The whole drawing, and everything that moves in it. */
export class Head {
   readonly svg: SVGSVGElement;
   private camera: SVGElement;
   private cells = new Map<Kind, { group: SVGElement; cell: Cell }>();
   private notes = new Map<string, SVGElement>();
   private iris: SVGElement;
   private lid: SVGElement;
   private zoomed: Kind | null = null;

   constructor(
      parent: HTMLElement, private art: Portrait,
      sizes: Partial<Record<Kind, number>>, private events: HeadEvents,
   ) {
      this.svg = draw(parent, 'svg', { class: 'neurodrill-head',
         viewBox: `0 0 ${art.w} ${art.h}`,
         'aria-hidden': 'true' }) as SVGSVGElement;
      if (art.tone) this.svg.style.setProperty('--tone', art.tone);
      this.camera = draw(this.svg, 'g', { class: 'neurodrill-camera' });
      this.drawColours();
      this.drawCells(sizes);
      draw(this.camera, 'path', { class: 'neurodrill-ink', d: art.ink });
      const eye = draw(this.camera, 'g', { class: 'neurodrill-eye' });
      const clip = draw(eye, 'clipPath', { id: 'neurodrill-eye-clip' });
      draw(clip, 'path', { d: smooth(art.eye) });
      const ball = draw(eye, 'g',
         { 'clip-path': 'url(#neurodrill-eye-clip)' });
      this.iris = draw(ball, 'g', { class: 'neurodrill-iris' });
      const { x, y, w, h } = art.iris;
      draw(this.iris, 'ellipse', { cx: x, cy: y, rx: w, ry: h,
         class: 'neurodrill-ink' });
      // ----- a glint a quarter of the iris wide, up and to the front
      draw(this.iris, 'ellipse', { cx: x + w * 0.27, cy: y - h * 0.38,
         rx: w * 0.25, ry: h * 0.23, class: 'neurodrill-glint' });
      this.lid = draw(eye, 'path', { class: 'neurodrill-lid',
         d: smooth(art.eye) });
   }

   /** The flat colours that sit under the ink. */
   private drawColours(): void {
      const { skin, hair, cloth, light, shade, eye } = this.art;
      draw(this.camera, 'path', { class: 'neurodrill-skin', d: skin });
      if (hair) {
         draw(this.camera, 'path', { class: 'neurodrill-hair', d: hair });
      }
      if (cloth) {
         draw(this.camera, 'path', { class: 'neurodrill-cloth', d: cloth });
      }
      draw(this.camera, 'path', { class: 'neurodrill-light',
         d: `${smooth(eye)}${light ?? ''}` });
      if (!shade) return;
      const clip = draw(this.camera, 'clipPath',
         { id: 'neurodrill-skin-clip' });
      draw(clip, 'path', { d: skin });
      draw(this.camera, 'path', { class: 'neurodrill-shade', d: shade,
         'clip-path': 'url(#neurodrill-skin-clip)' });
   }

   /** Cut the skull into parts and hang a scene in each. */
   private drawCells(sizes: Partial<Record<Kind, number>>): void {
      const { skull, home } = this.art;
      draw(this.camera, 'path', { class: 'neurodrill-ink neurodrill-web',
         d: smooth(skull) });
      // ----- The square root keeps one busy part from filling the skull,
      // ----- and the floor keeps an empty part big enough to click.
      const FLOOR = 3.2;
      const cut = carve(skull, PARTS.map((p) => ({
         share: FLOOR + Math.sqrt(sizes[p.kind] ?? 0), at: home[p.kind],
      })), { gap: 46, round: 34, detail: 120, rounds: 90 });
      PARTS.forEach((part, i) => this.drawPart(part.kind, part.folder,
         sizes[part.kind] ?? 0, cut[i]));
   }

   /** One part: colour, scene, arched label. */
   private drawPart(
      kind: Kind, folder: string, count: number, cell: Cell,
   ): void {
      const group = draw(this.camera, 'g', {
         class: `neurodrill-part neurodrill-${kind}`
            + (count ? '' : ' is-empty') });
      const clip = draw(group, 'clipPath', { id: `neurodrill-clip-${kind}` });
      draw(clip, 'path', { d: cell.path });
      draw(group, 'path', { class: 'neurodrill-shadow', d: cell.path });
      const top = draw(group, 'g', { class: 'neurodrill-lift' });
      draw(top, 'path', { class: 'neurodrill-fill', d: cell.path });
      const scene = SCENES[kind];
      const { x, y, w, h } = cell.box;
      const HEADROOM = 0.15;
      const scale = Math.min(w * 1.04 / scene.w,
         h * (1 - HEADROOM) * 1.04 / scene.h);
      const inside = draw(top, 'g',
         { 'clip-path': `url(#neurodrill-clip-${kind})` });
      draw(inside, 'path', { d: scene.d,
         class: 'neurodrill-ink neurodrill-scene',
         transform: `translate(${Math.round(x + (w - scene.w * scale) / 2)} `
            + `${Math.round(y + h - scene.h * scale)}) `
            + `scale(${scale.toFixed(3)})` });
      draw(top, 'path', { class: 'neurodrill-edge', d: cell.path });
      this.drawLabel(top, kind, folder, count, cell);
      group.addEventListener('mouseenter', () => this.events.hover(kind));
      group.addEventListener('mouseleave', () => this.events.hover(null));
      group.addEventListener('click', () => this.events.open(kind));
      this.cells.set(kind, { group, cell });
   }

   /** A gently bowed label, as high in the cell as it will fit. */
   private drawLabel(
      parent: SVGElement, kind: Kind, folder: string, count: number,
      cell: Cell,
   ): void {
      const text = count ? `${folder} ${count}` : folder;
      const whole = placeLabel(text, cell);
      if (whole.size >= LABEL_SMALL || !count) {
         const size = Math.max(LABEL_LEAST, whole.size);
         this.drawArc(parent, `${kind}-a`, text, { ...whole, size });
         return;
      }
      // ----- A narrow cell gets the number on a line of its own. The word
      // ----- may lap over the wall a little, like a sticker.
      const word = placeLabel(folder, cell);
      const size = Math.max(LABEL_LEAST, Math.min(LABEL_SMALL, word.size));
      const wide = folder.length * LETTER_WIDTH * size;
      this.drawArc(parent, `${kind}-a`, folder, { ...word, size, wide });
      this.drawArc(parent, `${kind}-b`, String(count),
         { ...word, y: word.y + size * 0.98, size, wide: wide / 2 });
   }

   /** One line of lettering on a bow. */
   private drawArc(
      parent: SVGElement, name: string, text: string,
      { size, x, y, wide }: LabelSpot,
   ): void {
      const BOW = 0.09;
      const id = `neurodrill-arc-${name}`;
      draw(parent, 'path', { id, class: 'neurodrill-arc',
         d: `M${Math.round(x - wide * 0.7)} ${Math.round(y + wide * BOW / 2)}`
            + `Q${Math.round(x)} ${Math.round(y - wide * BOW)} `
            + `${Math.round(x + wide * 0.7)} ${Math.round(y
               + wide * BOW / 2)}` });
      // ----- All of the pale edge goes down before any of the ink. On a
      // ----- bow each letter is painted alone, and would cover the last.
      for (const layer of ['neurodrill-label neurodrill-edge',
         'neurodrill-label']) {
         const label = draw(parent, 'text', { class: layer,
            'font-size': Math.round(size) });
         draw(label, 'textPath', { href: `#${id}`, startOffset: '50%',
            'text-anchor': 'middle' }).textContent = text;
      }
   }

   /** Move the dark of the eye toward a point on the screen. */
   look(clientX: number, clientY: number): void {
      const box = this.iris.getBoundingClientRect();
      const dx = clientX - box.left - box.width / 2;
      const dy = clientY - box.top - box.height / 2;
      const far = Math.hypot(dx, dy) || 1;
      const REACH = 260;
      const pull = Math.min(1, far / REACH);
      this.aim(dx / far * pull, dy / far * pull);
   }

   /** Turn the eye. Each way runs from -1 to 1. */
   private aim(across: number, down: number): void {
      const { w, h } = this.art.iris;
      this.iris.style.setProperty('--look-x',
         `${Math.round((across * 0.65 - 0.3) * w)}px`);
      this.iris.style.setProperty('--look-y',
         `${Math.round(down * 0.44 * h)}px`);
   }

   /** Where the lips are on the screen, when the whole head shows. */
   mouth(): [number, number] {
      const { left, top, width } = this.svg.getBoundingClientRect();
      const { w, mouth } = this.art;
      return [left + mouth[0] * width / w, top + mouth[1] * width / w];
   }

   /** Close the eye for a moment. */
   blink(): void {
      const SHUT_MS = 130;
      this.lid.classList.add('is-shut');
      window.setTimeout(() => this.lid.classList.remove('is-shut'), SHUT_MS);
   }

   /** Show that the head is busy. */
   think(busy: boolean): void {
      this.svg.classList.toggle('is-thinking', busy);
      if (busy) this.aim(0, -1); // ----- eyes go up to think
   }

   /** Lift one part, as when the pointer is on it. */
   point(kind: Kind | null): void {
      for (const [other, { group }] of this.cells) {
         group.classList.toggle('is-pointed', other === kind);
      }
   }

   /** Light up the parts that hold the given notes. */
   light(kinds: Iterable<Kind>, paths: Iterable<string> = []): void {
      const wanted = new Set(kinds);
      const open = new Set(paths);
      this.svg.classList.toggle('has-lit', wanted.size > 0);
      for (const [kind, { group }] of this.cells) {
         group.classList.toggle('is-lit', wanted.has(kind));
      }
      for (const [path, group] of this.notes) {
         group.classList.toggle('is-lit', open.has(path));
      }
   }

   /** The part being looked into, if any. */
   get inside(): Kind | null {
      return this.zoomed;
   }

   /** Move in on one part and show its notes, or move back out. */
   zoom(kind: Kind | null, notes: NoteCell[] = []): void {
      this.svg.querySelector('.neurodrill-notes')?.remove();
      this.notes.clear();
      this.zoomed = kind;
      this.svg.classList.toggle('is-zoomed', kind !== null);
      for (const [other, { group }] of this.cells) {
         group.classList.toggle('is-open', other === kind);
      }
      const spot = kind ? this.cells.get(kind) : null;
      if (!spot) {
         this.camera.style.transform = '';
         return;
      }
      const { x, y, w, h } = spot.cell.box;
      const VIEW_H = this.art.h * 0.86;
      const scale = ZOOM_FILL * Math.min(this.art.w / w, VIEW_H / h);
      const dx = this.art.w / 2 - (x + w / 2) * scale;
      const dy = VIEW_H / 2 - (y + h / 2) * scale;
      this.camera.style.transform =
         `translate(${Math.round(dx)}px, ${Math.round(dy)}px) `
         + `scale(${scale.toFixed(3)})`;
      this.drawNotes(spot.group, spot.cell, notes.slice(0, NOTES_IN_ZOOM));
   }

   /** Cut one part into its notes. */
   private drawNotes(
      parent: SVGElement, cell: Cell, notes: NoteCell[],
   ): void {
      if (!notes.length) return;
      const layer = draw(parent, 'g', { class: 'neurodrill-notes' });
      const seeds = scatter(cell.loop, notes.length);
      const cut = carve(cell.loop, notes.map((note, i) => ({
         share: 1 + Math.sqrt(note.facts), at: seeds[i],
      })), { gap: 12, round: 9, detail: 110, rounds: 34 });
      notes.forEach((note, i) => {
         const group = draw(layer, 'g', { class: 'neurodrill-note' });
         draw(group, 'path', { class: 'neurodrill-fill', d: cut[i].path });
         const { lines, size } = fitText(note.title, cut[i].room, 60);
         const [cx, cy] = cut[i].centre;
         const label = draw(group, 'text', { 'font-size': size.toFixed(1),
            class: 'neurodrill-note-title', 'text-anchor': 'middle' });
         lines.forEach((line, n) => {
            draw(label, 'tspan', { x: Math.round(cx), y: Math.round(cy
               + (n - (lines.length - 1) / 2) * size * LINE_HEIGHT
               + size * 0.33) }).textContent = line;
         });
         if (note.fresh > 0.8) group.classList.add('is-fresh');
         group.addEventListener('click', (event) => {
            event.stopPropagation();
            this.events.note(note.path, event);
         });
         group.addEventListener('mouseenter', () =>
            this.events.hoverNote(note));
         group.addEventListener('mouseleave', () =>
            this.events.hoverNote(null));
         this.notes.set(note.path, group);
      }); // ----- end of notes
   }
}
