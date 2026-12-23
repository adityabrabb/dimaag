// Writes entities as Markdown, and reads Markdown back as pages.
import * as C from './constants';
import { hideSecrets } from './secrets';
import { fileName, nameKey, tame, unix } from './text';
import type { Entity, Fact, Kind, Lead, Page } from './types';

const VERB: Record<Fact['type'], string> = {
   about: '', did: 'Did', decided: 'Decided', learned: 'Learned',
   open: 'Open', due: 'Due',
};
const FOOTER = '\n\n*Write anything below this line. Neurodrill reads it, '
   + 'trusts it over everything else, and never edits it.*\n';

/** The folder and old chart name for a kind. */
export function partOf(kind: Kind): C.Part {
   return C.PARTS.find((p) => p.kind === kind) ?? C.PARTS[0];
}

/** Vault path of an entity's note. */
export function pathOf(kind: Kind, name: string): string {
   return `${partOf(kind).folder}/${fileName(name)}.md`;
}

/** Quote a string for YAML. */
function yaml(value: string): string {
   return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Turns names inside sentences into links. Longest names win. */
export class Linker {
   private names = new Map<string, string>();
   private pattern: RegExp | null = null;

   constructor(entities: Entity[]) {
      const MIN_NAME = 4;
      for (const entity of entities) {
         if (entity.kind === 'lesson' || entity.kind === 'taste') continue;
         const target = fileName(entity.name);
         for (const name of [entity.name, ...entity.aliases]) {
            const key = name.toLowerCase();
            const plainWord = /^[a-z]+$/.test(name);
            if (name.length < MIN_NAME || plainWord) continue;
            if (!this.names.has(key)) this.names.set(key, target);
         }
      }
      const list = [...this.names.keys()]
         .sort((a, b) => b.length - a.length)
         .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      if (list.length) {
         this.pattern = new RegExp(
            // ----- never inside a web address, a file name or a link
            `(?<![\\p{L}\\p{N}[/.@_-])(${list.join('|')})`
               + '(?![\\p{L}\\p{N}\\]/_-]|\\.\\p{L})', 'giu');
      }
   }

   /** Link each other entity the first time it appears in the text. */
   link(raw: string, self = '', used = new Set<string>()): string {
      const text = tame(raw);
      if (!this.pattern) return text;
      return text.replace(this.pattern, (found: string) => {
         const target = this.names.get(found.toLowerCase());
         if (!target || target === self || used.has(target)) return found;
         used.add(target);
         return target === found ? `[[${target}]]`
            : `[[${target}|${found}]]`;
      });
   }
}

/** One dated line in the log at the bottom of a page. */
function logLine(fact: Fact, linker: Linker, self: string): string {
   const verb = VERB[fact.type] ? `${VERB[fact.type]}: ` : '';
   const day = fact.date ? `[[${fact.date}]] ` : '';
   return `- ${day}${verb}${linker.link(fact.say, self)} `
      + `*(${tame(fact.source)})*`;
}

/** The part of an entity's note that Neurodrill owns. */
export function renderEntity(
   entity: Entity, linker: Linker, leads: Lead[], ticked: Set<string>,
): string {
   const self = fileName(entity.name);
   const used = new Set<string>();
   const { now, open, decided } = entity.compiled;
   const todo = open.filter((o) => !ticked.has(nameKey(o)));
   const goes = leads.filter((l) =>
      l.a === entity.name || l.b === entity.name);
   const log = [...entity.facts].reverse().slice(0, C.LOG_LINES_SHOWN);
   const due = entity.compiled.due.map((d) =>
      `- [[${d.d}]] ${linker.link(d.s, self, used)}`);
   const section = (title: string, lines: string[]): string =>
      lines.length ? `\n## ${title}\n${lines.join('\n')}\n` : '';
   return [
      `> [!neurodrill] Right now\n> ${linker.link(now, self, used)}\n`,
      section('Coming up', due),
      section('Still open', todo.map((o) =>
         `- [ ] ${linker.link(o, self, used)}`)),
      section('Decided', decided.map((d) =>
         `- ${linker.link(d, self, used)}`)),
      section('Goes with', goes.map((l) => {
         const other = l.a === entity.name ? l.b : l.a;
         return `- [[${fileName(other)}]]: ${tame(l.why)}`;
      })),
      section('Log', log.map((f) => logLine(f, linker, self))),
   ].filter(Boolean).join('');
}

/** Properties at the top of an entity's note. */
export function frontmatter(entity: Entity): string {
   const lines = ['---', `kind: ${entity.kind}`];
   if (entity.aliases.length) {
      lines.push('aliases:',
         ...entity.aliases.slice(0, 8).map((a) => `  - ${yaml(a)}`));
   }
   if (entity.first) lines.push(`first: ${entity.first}`);
   if (entity.last) lines.push(`updated: ${entity.last}`);
   lines.push(`facts: ${entity.facts.length}`, '---', '');
   return lines.join('\n');
}

const OUR_KEYS = new Set(['kind', 'aliases', 'first', 'updated', 'facts']);
/** The line above and below the properties. */
const RULE = '---\n';

/** True for properties Neurodrill wrote, not a note that says "kind: tea". */
function isOurs(front: string): boolean {
   const kind = /^kind: (\w+)$/m.exec(front)?.[1];
   return /^facts: \d+$/m.test(front)
      && C.PARTS.some((part) => part.kind === kind);
}

/** The properties of a note that the person added. */
function theirFront(front: string): string {
   return front.slice(RULE.length, -RULE.length).split(/^(?=[^\s-])/m)
      .filter((block) => !OUR_KEYS.has(block.split(':')[0].trim())).join('');
}

/** Split off the properties at the top of a note. */
function splitFront(note: string): [string, string] {
   const front = /^---\n[\s\S]*?\n---\n/.exec(note)?.[0] ?? '';
   return [front, note.slice(front.length)];
}

/**
 * Where Neurodrill's block starts and ends. Null when a marker is missing. A
 * marker left over on its own never counts, because the words between it
 * and the real block are the person's.
 */
function blockIn(text: string): [number, number] | null {
   for (let end = text.indexOf(C.BLOCK_END); end >= 0;
      end = text.indexOf(C.BLOCK_END, end + 1)) {
      const start = text.lastIndexOf(C.BLOCK_START, end);
      if (start >= 0) return [start, end + C.BLOCK_END.length];
   }
   return null;
}

/** Everything in a note that Neurodrill did not write. */
export function ownWords(note: string): string {
   const body = splitFront(note)[1];
   const block = blockIn(body);
   if (!block) return body.trim();
   return `${body.slice(0, block[0])}\n`
      + body.slice(block[1]).replace(FOOTER.trim(), '');
}

/** True when a person has added words or properties to a note of ours. */
export function isTouched(note: string): boolean {
   return Boolean(ownWords(note).trim() || theirFront(splitFront(note)[0]));
}

/** Tasks the user ticked inside Neurodrill's block. */
export function tickedIn(note: string): string[] {
   return [...note.matchAll(/^- \[[xX]\] (.+)$/gm)].map((m) =>
      nameKey(m[1].replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')));
}

/**
 * Put a new block into a note. A note the user made themselves keeps its
 * text and properties exactly; the block is only added at its end.
 */
export function assemble(
   head: string, block: string, old: string | null,
): string {
   const mine = `${C.BLOCK_START}\n${block}\n${C.BLOCK_END}`;
   if (!old?.trim()) return `${head}${mine}${FOOTER}`;
   const [front, body] = splitFront(old);
   const place = blockIn(body);
   if (!place) {
      // ----- a lone marker would grow a new block on every refresh
      const text = old.replaceAll(C.BLOCK_START, '')
         .replaceAll(C.BLOCK_END, '');
      return `${text.trimEnd()}\n\n${mine}\n`;
   }
   const top = isOurs(front)
      ? head.slice(0, -RULE.length) + theirFront(front) + RULE : front;
   return `${top}${body.slice(0, place[0])}${mine}${body.slice(place[1])}`;
}

/** One diary page, built from everything that happened that day. */
export function renderDay(
   facts: { fact: Fact; entity: Entity }[], linker: Linker,
): string {
   const byEntity = new Map<Entity, Fact[]>();
   for (const { fact, entity } of facts) {
      byEntity.set(entity, [...byEntity.get(entity) ?? [], fact]);
   }
   return [...byEntity].map(([entity, list]) => {
      const self = fileName(entity.name);
      const lines = list.map((f) => `- ${VERB[f.type]
         ? `${VERB[f.type]}: ` : ''}${linker.link(f.say, self)}`);
      return `## [[${self}]]\n${lines.join('\n')}\n`;
   }).join('\n');
}

/** Read a Markdown file back as a page. Null when it is not a note. */
export function toPage(path: string, raw: string): Page | null {
   // ----- Masked while the text is whole: without its underscores a key
   // ----- can no longer be recognised.
   const note = hideSecrets(unix(raw));
   const folder = path.split('/')[0];
   const part = C.PARTS.find((p) => p.folder === folder);
   const kind = /^kind: (\w+)$/m.exec(note)?.[1] as Kind | undefined;
   if (!part && !kind) return null;
   const front = /^---\n([\s\S]*?)\n---/.exec(note)?.[1] ?? '';
   const aliases = [...front.matchAll(/^ {2}- "?(.*?)"?$/gm)]
      .map((m) => m[1]);
   const title = (path.split('/').pop() ?? path).replace(/\.md$/, '');
   const last = /^updated: (\S+)$/m.exec(front)?.[1]
      ?? (/^\d{4}-\d{2}-\d{2}$/.test(title) ? title : '');
   const body = note.replace(/^---\n[\s\S]*?\n---\n/, '')
      .replace(C.BLOCK_START, '').replace(C.BLOCK_END, '')
      .replace(FOOTER.trim(), '');
   const facts = Number(/^facts: (\d+)$/m.exec(front)?.[1] ?? 1);
   return { path, title, kind: kind ?? part!.kind, aliases, text: body,
      last, facts };
}
