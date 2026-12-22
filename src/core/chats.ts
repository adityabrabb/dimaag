// Reads Claude Code chat logs and boils each one down to what was said.
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import * as C from './constants';
import { hideSecrets } from './secrets';
import { clip, dayOf, ends } from './text';
import type { Chunk, Tell } from './types';

/** One line of a chat, already trimmed. */
interface Turn {
   when: string;
   who: 'YOU' | 'AI' | 'RECAP';
   text: string;
}

/** The parts of a log record this module looks at. */
interface LogRecord {
   type?: string;
   timestamp?: string;
   cwd?: string;
   isSidechain?: boolean;
   isMeta?: boolean;
   entrypoint?: string;
   origin?: { kind?: string };
   aiTitle?: string;
   customTitle?: string;
   message?: { content?: string | { type?: string; text?: string }[] };
}

const RECAP_START = 'This session is being continued from a previous';
const RECAP_CHARS = 5000;

/** Pull readable text out of either form of message content. */
function contentText(record: LogRecord): string {
   const content = record.message?.content;
   if (typeof content === 'string') return content;
   if (!Array.isArray(content)) return '';
   return content
      .filter((part) => part.type === 'text' && part.text)
      .map((part) => part.text)
      .join('\n');
}

/** Remove machinery the tools inject around a person's words. */
function clean(text: string): string {
   return text
      .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
      .replace(/<(ide_[a-z_]+)>[\s\S]*?<\/\1>/g, '')
      .replace(/<(command-[a-z]+|local-command-[a-z]+)>[\s\S]*?<\/\1>/g, '')
      .replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g,
         (block) => clip(hideSecrets(block.replace(/<[^>]+>/g, ' ')), 400))
      .replace(/\[Image[^\]]*\]/g, '')
      .trim();
}

/** Decide quickly, without parsing, whether a log line can matter. */
function mayMatter(line: string): boolean {
   if (line.length > C.MAX_LOG_LINE) return false;
   const start = line.slice(0, 40);
   if (start.startsWith('{"type":"api-') || start.includes('data-flow')) {
      return false;
   }
   return line.includes('"type":"user"')
      || line.includes('"type":"assistant"')
      || start.includes('-title"');
}

/** Turn a log record into a chat line, or null when it is machinery. */
function toTurn(record: LogRecord): Turn | null {
   if (record.isSidechain || !record.timestamp) return null;
   const when = record.timestamp;
   if (record.type === 'assistant') {
      const text = contentText(record).trim();
      return text ? { when, who: 'AI', text } : null;
   }
   if (record.type !== 'user') return null;
   const raw = contentText(record);
   if (raw.startsWith(RECAP_START)) {
      return { when, who: 'RECAP',
         text: ends(hideSecrets(raw), RECAP_CHARS) };
   }
   const typed = record.origin
      ? record.origin.kind === 'human'
      : !record.isMeta && !raw.trimStart().startsWith('<');
   if (!typed || record.entrypoint === 'sdk-cli') return null;
   const text = clean(raw);
   return text ? { when, who: 'YOU', text } : null;
}

/** Keep every human line, and only the last AI line of each reply. */
function squeeze(turns: Turn[]): Turn[] {
   const out: Turn[] = [];
   turns.forEach((turn, i) => {
      if (turn.who === 'AI' && turns[i + 1]?.who === 'AI') return;
      const limit = turn.who === 'YOU'
         ? C.USER_TURN_CHARS : C.CLAUDE_TURN_CHARS;
      // ----- masked before cutting, so half a key is never left over
      const text = turn.who === 'RECAP' ? turn.text
         : ends(hideSecrets(turn.text), limit);
      out.push({ ...turn, text });
   });
   return out;
}

/** Cut a chat into pieces small enough for one question to the model. */
function toChunks(turns: Turn[], source: string): Chunk[] {
   const chunks: Chunk[] = [];
   let lines: string[] = [];
   let size = 0;
   let day = '';
   const flush = (): void => {
      if (lines.length) {
         chunks.push({ source, date: day, text: lines.join('\n') });
      }
      lines = [];
      size = 0;
   };
   for (const turn of turns) {
      const today = dayOf(new Date(turn.when));
      const line = `${today !== day || !lines.length
         ? `\n# ${today}\n` : ''}${turn.who}: ${turn.text}`;
      if (size + line.length > C.CHUNK_CHARS) {
         flush();
         lines.push(`\n# ${today}`);
      }
      day = today;
      lines.push(line);
      size += line.length;
   }
   flush();
   return chunks;
}

/** Read one log. Returns nothing for robot chats and empty ones. */
export async function readChat(path: string): Promise<Chunk[]> {
   const turns: Turn[] = [];
   let title = '';
   let folder = '';
   const lines = createInterface({
      input: createReadStream(path, 'utf8'), crlfDelay: Infinity,
   });
   for await (const line of lines) {
      if (!mayMatter(line)) continue;
      let record: LogRecord;
      try {
         record = JSON.parse(line) as LogRecord;
      } catch {
         continue; // ----- a half-written last line is normal
      }
      title = record.customTitle ?? record.aiTitle ?? title;
      folder = folder || (record.cwd ?? '');
      const turn = toTurn(record);
      if (turn) turns.push(turn);
   }
   const human = turns.filter((t) => t.who === 'YOU').length;
   if (human < C.MIN_HUMAN_TURNS) return [];
   const opener = turns.find((t) => t.who === 'YOU')?.text ?? '';
   // ----- the first message names the chat, so it is masked before cutting
   const name = hideSecrets(title) || clip(hideSecrets(opener), 60)
      || basename(folder);
   return toChunks(squeeze(turns), `Claude chat: ${name}`);
}

/** Find every main chat log below the given folders. */
export async function listChats(folders: string[]): Promise<string[]> {
   const found: { path: string; time: number }[] = [];
   for (const folder of folders) {
      const projects = await readdir(folder, { withFileTypes: true })
         .catch(() => []);
      for (const project of projects) {
         if (!project.isDirectory()) continue;
         const home = join(folder, project.name);
         for (const file of await readdir(home).catch(() => [])) {
            if (!file.endsWith('.jsonl')) continue;
            const path = join(home, file);
            const info = await stat(path).catch(() => null);
            if (info) found.push({ path, time: info.mtimeMs });
         }
      } // ----- end of projects
   }
   return found.sort((a, b) => a.time - b.time).map((f) => f.path);
}

/** Read every chat, telling the caller how far along it is. */
export async function readChats(
   folders: string[], tell: Tell,
): Promise<{ chunks: Chunk[]; chats: number }> {
   const paths = await listChats(folders);
   const chunks: Chunk[] = [];
   let chats = 0;
   for (const [i, path] of paths.entries()) {
      tell('Reading your chats', i + 1, paths.length);
      const found = await readChat(path).catch(() => []);
      if (found.length) chats++;
      chunks.push(...found);
   }
   return { chunks, chats };
}
