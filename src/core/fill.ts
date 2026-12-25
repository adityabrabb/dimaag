// The whole job: read everything, work it out, write the vault.
import { existsSync } from 'node:fs';
import { readChats } from './chats';
import * as C from './constants';
import { Cache, digest, type FoundFact } from './digest';
import { readGraphs } from './graph';
import { findLeads, matchSaves } from './links';
import { compile, group, settle, tidy } from './merge';
import { realPath } from './config';
import { pack, readNotes } from './notes';
import * as P from './pages';
import { readProjects } from './projects';
import { readInbox } from './remember';
import { Shelf } from './shelf';
import { dayOf, daysBetween, fileName, isDay, nameKey } from './text';
import type {
   Brief, Chunk, Config, Due, Entity, Fact, Lead, Model, Page, Store, Tell,
} from './types';

/** What a run did, including anything that went wrong. */
export interface FillResult {
   brief: Brief;
   pages: number;
   failed: string[];
}

/** Read every note already in the vault. */
export async function readPages(store: Store): Promise<Page[]> {
   const pages: Page[] = [];
   for (const path of await store.list()) {
      const page = P.toPage(path, await store.read(path) ?? '');
      if (page) pages.push(page);
   }
   return pages;
}

/** Read a small JSON file, or a fallback when missing or damaged. */
export async function readData<T>(
   store: Store, path: string, fallback: T,
): Promise<T> {
   try {
      return JSON.parse(await store.read(path) ?? '') as T;
   } catch {
      return fallback;
   }
}

/** Dates still ahead, soonest first, one line per thing and day. */
export function upcoming(entities: Entity[], today: string): Due[] {
   const out = new Map<string, Due>();
   for (const entity of entities) {
      const page = fileName(entity.name);
      for (const { d, s } of entity.compiled.due) {
         const away = daysBetween(today, d);
         if (away < 0 || away > C.DUE_WINDOW_DAYS) continue;
         out.set(`${d}|${page}`, { date: d, what: s, page });
      }
   }
   return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Unfinished business on the things touched most recently. */
function unfinished(entities: Entity[], ticked: Set<string>): Brief['open'] {
   return entities
      .filter((e) => ['project', 'event', 'money'].includes(e.kind))
      .sort((a, b) => b.last.localeCompare(a.last))
      .flatMap((e) => e.compiled.open
         .filter((o) => !ticked.has(nameKey(o))).slice(0, 2)
         .map((what) => ({ what, page: fileName(e.name), last: e.last })))
      .slice(0, C.OPEN_SHOWN);
}

/** Write every diary page from the dated facts. */
async function writeDays(
   entities: Entity[], linker: P.Linker, shelf: Shelf,
): Promise<number> {
   const days = new Map<string, { fact: Fact; entity: Entity }[]>();
   for (const entity of entities) {
      if (entity.kind === 'lesson' || entity.kind === 'taste') continue;
      for (const fact of entity.facts) {
         if (!isDay(fact.date) || !['did', 'decided'].includes(fact.type)) {
            continue;
         }
         const list = days.get(fact.date) ?? [];
         list.push({ fact, entity });
         days.set(fact.date, list);
      }
   }
   for (const [day, facts] of days) {
      await shelf.put(`${P.partOf('day').folder}/${day}.md`,
         `---\nkind: day\nupdated: ${day}\nfacts: ${facts.length}\n---\n`,
         P.renderDay(facts, linker));
   }
   return days.size;
}

/** Gather raw material from every source the user switched on. */
async function gather(
   config: Config, store: Store, tell: Tell,
): Promise<{
   chunks: Chunk[]; names: string[]; counts: Brief['sources'];
   unread: string[];
}> {
   const { sources } = config;
   const here = (path: string): string => realPath(path, store.folder);
   const { chunks: chats, chats: chatCount, unread } =
      await readChats(sources.chats.map(here), tell);
   tell('Reading your projects and notes');
   const projects = await readProjects(sources.projects.map(here));
   const notes = await readNotes(sources.notes.map(here));
   const inbox = await readInbox(store);
   return {
      chunks: [...inbox, ...pack(notes.items), ...pack(projects.chunks),
         ...chats],
      names: projects.names,
      counts: { chats: chatCount, projects: projects.names.length,
         saves: notes.saves },
      unread,
   };
}

/** Source folders that cannot be found right now. */
function lostFolders({ sources }: Config, folder: string): string[] {
   return [...sources.chats, ...sources.projects, ...sources.notes,
      ...sources.graphs]
      .filter((path) => !existsSync(realPath(path, folder)));
}

/** Fill or refresh the vault. Safe to run again at any time. */
export async function fill(
   config: Config, store: Store, model: Model | null, tell: Tell,
   today = dayOf(new Date()),
): Promise<FillResult> {
   const cache = new Cache(store);
   const lost = lostFolders(config, store.folder);
   const chosen = Object.values(config.sources).flat().length > 0;
   const { chunks, names, counts, unread } =
      await gather(config, store, tell);
   if (!chosen || !chunks.length) {
      throw new Error(lost.length ? `I cannot find ${lost.join(', ')}.`
         : unread[0] ?? 'There is nothing to read yet. Choose a folder '
         + 'first.');
   }
   const found = await digest(chunks, config.owner, names, model, cache,
      config.jobs, tell);
   const graphs: FoundFact[] = await readGraphs(config.sources.graphs
      .map((path) => realPath(path, store.folder)));
   const all = group([...found.facts, ...graphs]);
   tell('Merging things with two names');
   found.failed.push(...await tidy(all, names, model?.joins ? model : null,
      cache));
   const entities = [...all.values()].filter((e) =>
      e.kind !== 'person' || nameKey(e.name) !== nameKey(config.owner));
   entities.forEach(settle);
   const shelf = await Shelf.open(store);
   const own = new Map(entities.map((e) => [e, shelf.ownWords(e)]));
   found.failed.push(...await compile(entities, own, today, model, cache,
      config.jobs, tell));
   tell('Looking for things you forgot');
   const leads: Lead[] = await matchSaves(entities, model, cache, today)
      .catch(() => []);
   const linker = new P.Linker(entities);
   for (const entity of entities) {
      await shelf.putEntity(entity,
         P.renderEntity(entity, linker, leads, shelf.ticked));
   }
   const days = await writeDays(entities, linker, shelf);
   found.failed.push(...unread, ...lost.map((path) =>
      `Cannot find ${path}, so its old notes were kept.`));
   // ----- After a bad run a note may only look unneeded, so none is
   // ----- removed until everything could be read. The same goes when a
   // ----- model wrote these notes and now there is none for new material.
   const last = await readData<Brief | null>(store, C.BRIEF_PATH, null);
   const waiting = found.unread > 0 && last !== null && last.by !== '';
   if (!found.failed.length && !waiting) await shelf.sweep();
   const pages = await readPages(store);
   for (const lead of leads) {
      lead.a = fileName(lead.a);
      lead.b = fileName(lead.b);
   }
   // ----- Word matching fills in when the model found little or is off.
   const LEADS_WANTED = 6;
   if (leads.length < LEADS_WANTED) {
      leads.push(...findLeads(pages.filter((p) => p.kind !== 'day'),
         LEADS_WANTED - leads.length));
   }
   const brief: Brief = {
      due: upcoming(entities, today), open: unfinished(entities, shelf.ticked),
      leads, built: new Date().toISOString(), sources: counts,
      by: model?.label ?? last?.by ?? '',
      counts: Object.fromEntries(C.PARTS.map((p) =>
         [p.kind, pages.filter((page) => page.kind === p.kind).length])),
   };
   await store.write(C.BRIEF_PATH, JSON.stringify(brief, null, 1));
   tell('Done');
   return { brief, pages: entities.length + days, failed: found.failed };
}
