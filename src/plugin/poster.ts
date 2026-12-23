// Saves the head as a picture. It shows the name the person goes by, the
// day and the counts, and never the title of a note.
import type { App } from 'obsidian';
import type { Kind } from '../core/types';
import { draw, drawTitle, Head } from './head';
import type { Portrait } from './portrait';

const WIDTH = 1080;
const HEIGHT = 1350;
const SCALE = 2;
const FILE = 'My head.png';
const STYLED = ['fill', 'stroke', 'stroke-width', 'stroke-linejoin',
   'paint-order', 'fill-rule', 'opacity', 'transform', 'font-family',
   'letter-spacing', 'text-transform', 'display'];

/** Copy computed styles onto a clone, so it can live outside the page. */
function freeze(from: Element, to: Element): void {
   const style = getComputedStyle(from);
   const text = STYLED.map((name) =>
      `${name}:${style.getPropertyValue(name)}`).join(';');
   to.setAttribute('style', text);
   [...from.children].forEach((child, i) => freeze(child, to.children[i]));
}

/** Font rules from the plugin's own stylesheet, with the fonts inside. */
function fontRules(): string {
   const rules: string[] = [];
   for (const sheet of [...activeDocument.styleSheets]) {
      let list: CSSRuleList;
      try {
         list = sheet.cssRules;
      } catch {
         continue; // ----- a sheet from another origin is not ours
      }
      for (const rule of [...list]) {
         const text = rule.cssText;
         if (text.startsWith('@font-face') && text.includes('Neurodrill')) {
            rules.push(text);
         }
      }
   }
   return rules.join('');
}

/** Turn an SVG into an image the canvas can draw. */
function load(svg: SVGSVGElement): Promise<HTMLImageElement> {
   return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('The picture failed.'));
      const text = new XMLSerializer().serializeToString(svg);
      image.src = `data:image/svg+xml;charset=utf-8,${
         encodeURIComponent(text)}`;
   });
}

/** Draw the poster and save it in the vault. Returns its path. */
export async function savePoster(
   app: App, portrait: Portrait, sizes: Partial<Record<Kind, number>>,
   line: string, home: string,
): Promise<string> {
   const room = activeDocument.body.createDiv(
      { cls: 'neurodrill-view neurodrill-poster' });
   try {
      const quiet = (): void => undefined;
      drawTitle(room);
      new Head(room, portrait, sizes, { hover: quiet, open: quiet, note: quiet,
         hoverNote: quiet });
      const svg = draw(room, 'svg', { width: WIDTH * SCALE,
         height: HEIGHT * SCALE, viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      }) as SVGSVGElement;
      draw(svg, 'style').textContent = fontRules();
      const paper = getComputedStyle(room).backgroundColor;
      draw(svg, 'rect', { width: WIDTH, height: HEIGHT, fill: paper });
      const origin = room.getBoundingClientRect();
      for (const part of [...room.querySelectorAll<SVGSVGElement>(
         '.neurodrill-title, .neurodrill-head')]) {
         const box = part.getBoundingClientRect();
         const copy = part.cloneNode(true) as SVGSVGElement;
         freeze(part, copy);
         copy.setAttribute('x', String(box.left - origin.left));
         copy.setAttribute('y', String(box.top - origin.top));
         copy.setAttribute('width', String(box.width));
         copy.setAttribute('height', String(box.height));
         svg.appendChild(copy);
      }
      const ink = getComputedStyle(room).getPropertyValue('--ink');
      const cream = getComputedStyle(room).getPropertyValue('--cream');
      const STRIP = 138;
      draw(svg, 'path', { fill: ink, d: `M0 ${HEIGHT - STRIP}L${WIDTH / 2} `
         + `${HEIGHT - STRIP - 7}L${WIDTH} ${HEIGHT - STRIP + 5}V${HEIGHT}`
         + 'H0Z' });
      const say = (
         text: string, y: number, size: number, font: string,
      ): void => {
         draw(svg, 'text', { x: 44, y, 'font-size': size, fill: cream,
            'font-family': font }).textContent = text;
      };
      say('Phrenology was nonsense. This one is measured.', HEIGHT - 78, 41,
         'Neurodrill Rozha');
      say(line, HEIGHT - 33, 28, 'Neurodrill Fell');
      const canvas = room.createEl('canvas');
      canvas.width = WIDTH * SCALE;
      canvas.height = HEIGHT * SCALE;
      canvas.getContext('2d')?.drawImage(await load(svg), 0, 0);
      const blob = await new Promise<Blob | null>((resolve) =>
         canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('The picture was too large to save.');
      const data = await blob.arrayBuffer();
      const path = home ? `${home}/${FILE}` : FILE;
      if (home && !await app.vault.adapter.exists(home)) {
         await app.vault.createFolder(home);
      }
      const old = app.vault.getFileByPath(path);
      if (old) await app.vault.modifyBinary(old, data);
      else await app.vault.createBinary(path, data);
      return path;
   } finally {
      room.remove();
   }
}
