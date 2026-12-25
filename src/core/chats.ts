// Finds the chats of every agent and boils each one down to what was said.
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative } from 'node:path';
import { createInterface } from 'node:readline';
import { agents, ELSEWHERE, type Agent, type Logs } from './agents';
import { readDatabase } from './databases';
import { mayMatter, Talk, type LogRecord } from './talk';
import type { Chunk, Tell } from './types';

/** A file with one chat in it, or many. */
export interface Log {
   /** Nobody in particular, for a folder that belongs to no agent. */
   agent: string | null;
   path: string;
   time: number;
}

/** A log with one record on each line. */
async function readLines(path: string, time: number): Promise<Talk[]> {
   const talk = new Talk(time);
   const lines = createInterface({
      input: createReadStream(path, 'utf8'), crlfDelay: Infinity,
   });
   for await (const line of lines) {
      if (!mayMatter(line)) continue;
      try {
         talk.add(JSON.parse(line) as LogRecord);
      } catch {
         continue; // ----- a half-written last line is normal
      }
   }
   return [talk];
}

/** A log that is one large record, with a list of messages in it. */
interface Document {
   title?: string;
   kind?: string;
   workspaceDirectory?: string;
   messages?: LogRecord[];
   history?: LogRecord[];
}

/** Read a chat that is written as one document. */
async function readDocument(path: string, time: number): Promise<Talk[]> {
   const { title, kind, workspaceDirectory: cwd, messages, history } =
      JSON.parse(await readFile(path, 'utf8')) as Document;
   const talk = new Talk(time);
   talk.add({ type: 'session', title, kind, cwd });
   for (const record of messages ?? history ?? []) talk.add(record);
   return [talk];
}

/** Read what Aider wrote in one project: many chats, as Markdown. */
async function readAider(path: string, time: number): Promise<Talk[]> {
   const START = /^# aider chat started at /m;
   const [, ...chats] = (await readFile(path, 'utf8')).replace(/\r/g, '')
      .split(START);
   return chats.map((chat) => {
      const [when, ...lines] = chat.split('\n');
      const talk = new Talk(Date.parse(when.replace(' ', 'T')) || time);
      // ----- "#### " is the person, "> " a tool, and the rest is the AI
      const text = lines.filter((line) => !/^>(?: |$)/.test(line)).join('\n');
      for (const [, typed, reply] of
         text.matchAll(/((?:^#### .*\n?)+)((?:(?!#### ).*\n?)*)/gm)) {
         talk.add({ role: 'user',
            content: typed.replace(/^#### (.*?) *$/gm, '$1') });
         talk.add({ role: 'assistant', content: reply });
      }
      return talk;
   });
}

/** How to read a file, by the end of its name. */
const READERS: Record<string,
   (path: string, time: number) => Promise<Talk[]> | Talk[]> = {
   '.jsonl': readLines, '.json': readDocument, '.md': readAider,
   '.db': readDatabase,
};

/** Read one log. Returns nothing for robot chats and empty ones. */
export async function readLog({ agent, path, time }: Log): Promise<Chunk[][]> {
   const talks = await READERS[extname(path)](path, time);
   return talks.map((talk) => talk.chunks(agent))
      .filter((chunks) => chunks.length);
}

/** Files that fit a pattern such as "*" + "/chats/*.json". */
async function match(folder: string, pattern: string): Promise<string[]> {
   const [first, ...rest] = pattern.split('/');
   const form = new RegExp(`^${first.replace(/\./g, '\\.')
      .replace(/\*/g, '.*')}$`);
   const found: string[] = [];
   for (const entry of await readdir(folder, { withFileTypes: true })
      .catch(() => [])) {
      if (!form.test(entry.name)) continue;
      const path = join(folder, entry.name);
      if (!rest.length) {
         if (entry.isFile()) found.push(path);
      } else if (entry.isDirectory()) {
         found.push(...await match(path, rest.join('/')));
      }
   }
   return found;
}

/** True when a path is the folder itself or somewhere below it. */
function isIn(path: string, folder: string): boolean {
   const way = relative(folder, path);
   return !way.startsWith('..') && !isAbsolute(way);
}

/**
 * Where to look for a folder: every known place around it or below it. A
 * folder that is not inside one is also searched itself.
 */
function placesFor(
   folder: string, known: Agent[],
): (Logs & { agent: string | null })[] {
   const places = known.flatMap(({ name, chats }) =>
      chats.map((logs) => ({ agent: name, ...logs })));
   const around = places.filter((place) => isIn(folder, place.folder));
   if (around.length) return around;
   return [...ELSEWHERE.map(({ name, files }) =>
      ({ agent: name, folder, files })),
   ...places.filter((place) => isIn(place.folder, folder))];
}

/** Find every main chat log below the given folders, oldest first. */
export async function listLogs(
   folders: string[], known = agents(),
): Promise<Log[]> {
   const found = new Map<string, Log>();
   for (const folder of folders) {
      for (const place of placesFor(folder, known)) {
         for (const pattern of place.files) {
            for (const path of await match(place.folder, pattern)) {
               const info = await stat(path).catch(() => null);
               if (!info || !isIn(path, folder)) continue;
               found.set(path, { agent: place.agent, path,
                  time: info.mtimeMs });
            }
         }
      } // ----- end of places
   }
   return [...found.values()].sort((a, b) => a.time - b.time);
}

/** Read every chat, telling the caller how far along it is. */
export async function readChats(
   folders: string[], tell: Tell, known = agents(),
): Promise<{ chunks: Chunk[]; chats: number; unread: string[] }> {
   const logs = await listLogs(folders, known);
   const unread: string[] = [];
   const chats: Chunk[][] = [];
   for (const [i, log] of logs.entries()) {
      tell('Reading your chats', i + 1, logs.length);
      try {
         chats.push(...await readLog(log));
      } catch (error) {
         unread.push(`Cannot read the ${log.agent ?? 'AI'} chats in `
            + `${basename(log.path)}: ${(error as Error).message}`);
      }
   }
   return { chunks: chats.flat(), chats: chats.length, unread };
}
