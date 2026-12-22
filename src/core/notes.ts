// Reads notes and transcripts: Markdown, text and subtitle files.
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import * as C from './constants';
import { hideSecrets } from './secrets';
import { dayOf } from './text';
import type { Chunk } from './types';

const READABLE = new Set(['.md', '.markdown', '.txt', '.srt', '.vtt']);
const MAX_DEPTH = 4;
/** A heading that names a saved video, as transcript lists often do. */
const CLIP_HEADING = /^## (?=\S*(?:VID|IMG|reel|clip|video|\d{6,}))/im;
const TIMESTAMP = /^\d*\s*[\d:.,]+\s*-->\s*[\d:.,]+.*$/gm;

/** A file that was read, with the day it was last changed. */
interface Raw {
   name: string;
   day: string;
   text: string;
}

/** Collect readable files, a few folders deep. */
async function collect(path: string, depth = 0): Promise<Raw[]> {
   const info = await stat(path).catch(() => null);
   if (!info) return [];
   if (info.isDirectory()) {
      if (depth > MAX_DEPTH) return [];
      const out: Raw[] = [];
      const names = await readdir(path);
      // ----- a brain must never read its own pages back as new material
      if (names.includes(C.DATA_DIR)) return [];
      for (const name of names) {
         if (name.startsWith('.') || name === 'node_modules') continue;
         out.push(...await collect(join(path, name), depth + 1));
      }
      return out;
   }
   if (!READABLE.has(extname(path).toLowerCase())) return [];
   const text = (await readFile(path, 'utf8')).replace(/\r\n/g, '\n');
   // ----- masked before anything is cut, so half a key is never left over
   return [{ name: basename(path, extname(path)), day: dayOf(info.mtime),
      text: hideSecrets(text.replace(TIMESTAMP, '')) }];
}

/** Find a day inside a file name such as VID_20260102_030405. */
function dayInName(name: string): string {
   const match = /(20\d{2})-?([01]\d)-?([0-3]\d)/.exec(name);
   return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
}

/** Split one file into labelled items: many clips, or one note. */
function toItems(raw: Raw): Chunk[] {
   if (!CLIP_HEADING.test(raw.text)) {
      const day = dayInName(raw.name) || raw.day;
      return [{ source: `Note: ${raw.name}`, date: day,
         text: `## NOTE: ${raw.name} (${day})\n`
            + raw.text.slice(0, C.NOTE_CHARS) }];
   }
   return raw.text.split(/^## /m).slice(1).map((block) => {
      const [head, ...body] = block.split('\n');
      const day = dayInName(head) || raw.day;
      const name = head.split(/\s/)[0];
      return { source: `Saved video: ${name}`, date: day,
         text: `## SAVED VIDEO: ${name} (saved ${day})\n`
            + body.join('\n').trim().slice(0, C.NOTE_CHARS) };
   });
}

/** Read every note and transcript below the given paths. */
export async function readNotes(
   paths: string[],
): Promise<{ items: Chunk[]; saves: number }> {
   const items: Chunk[] = [];
   for (const path of paths) {
      for (const raw of await collect(path)) {
         items.push(...toItems(raw));
      }
   }
   const saves = items.filter((i) =>
      i.source.startsWith('Saved video')).length;
   return { items, saves };
}

/** Pack small items together so each question to the model is full. */
export function pack(items: Chunk[], limit = C.CHUNK_CHARS): Chunk[] {
   const out: Chunk[] = [];
   for (const item of items) {
      const last = out[out.length - 1];
      if (last && last.text.length + item.text.length < limit) {
         last.text += `\n\n${item.text}`;
         last.date = item.date > last.date ? item.date : last.date;
         last.source = '';
      } else {
         out.push({ ...item });
      }
   }
   return out;
}
