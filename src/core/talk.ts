// One chat, put together from the records its agent wrote. Agents differ in
// where they put the speaker, the words and the time, and in little else, so
// one reader looks in each of those places.
import { basename } from 'node:path';
import * as C from './constants';
import { hideSecrets } from './secrets';
import { clip, dayOf, ends } from './text';
import type { Chunk } from './types';

/** One line of a chat, already trimmed. */
interface Turn {
   when: string | number;
   who: 'YOU' | 'AI' | 'RECAP';
   text: string;
}

/** A piece of a message. Only the ones with text matter. */
interface Part {
   type?: string;
   kind?: string;
   text?: string;
   thought?: boolean;
   data?: string | { text?: string };
}

/** The part of a record that holds the words. */
interface Said {
   role?: string;
   type?: string;
   content?: unknown;
   parts?: unknown;
   part?: Part;
   message?: unknown;
   payload?: Part & { user_input?: unknown };
   timestamp?: string | number;
   visibility?: string;
   source?: unknown;
   agentAuthored?: boolean;
   parentAgentTaskId?: string;
}

/** The first record of many logs, about the chat as a whole. */
interface Head {
   cwd?: string;
   title?: string;
   kind?: string;
   context?: { cwd?: string };
   originator?: string;
   thread_source?: string;
   source?: { subagent?: unknown };
   callingSessionId?: string;
}

/** Everything this module looks at in a record, whoever wrote it. */
export interface LogRecord extends Head, Omit<Said, 'message' | 'payload'
   | 'source'> {
   id?: string;
   time?: number;
   ts?: number;
   data?: Said & Head;
   event?: Said;
   input?: unknown;
   displayContent?: unknown;
   message?: Said;
   payload?: Said & Head & { item?: Said };
   isSidechain?: boolean;
   isMeta?: boolean;
   injected?: boolean;
   synthetic_reason?: string;
   subtype?: string;
   entrypoint?: string;
   origin?: { kind?: string };
   aiTitle?: string;
   customTitle?: string;
}

/** What each agent calls the person and the AI. */
const WHO: Partial<Record<string, 'YOU' | 'AI'>> = {
   user: 'YOU', 'user.message': 'YOU', user_message: 'YOU',
   UserMessage: 'YOU', Prompt: 'YOU', TurnBegin: 'YOU',
   'turn.prompt': 'YOU', 'turn.steer': 'YOU',
   assistant: 'AI', 'assistant.message': 'AI', agent_message: 'AI',
   AgentMessage: 'AI', AssistantMessage: 'AI', ContentPart: 'AI',
   'content.part': 'AI', model: 'AI', gemini: 'AI',
};

const HEAD = /^session(?:[._]start|_meta)?$/;
/** Types that only wrap a message. Any other is a copy, or no message. */
const WRAPS = ['message', 'event_msg', 'context.append_loop_event'];
const RECAP_START = 'This session is being continued from a previous';
const RECAP_CHARS = 5000;
/** Everything below it was put there by Gemini. */
const FILES_START = '\n--- Content from referenced files ---';

/** What a line has to have in it to be worth parsing. */
const MATTERS = new RegExp('"(?:type|role|kind)":\\s*"(?:session|event_msg|'
   + `subagent|[\\w-]+-title|${Object.keys(WHO).join('|')
      .replace(/\./g, '\\.')})`);

/** True for a line that could hold something said, before parsing it. */
export function mayMatter(line: string): boolean {
   return line.length <= C.MAX_LOG_LINE && MATTERS.test(line);
}

/** Pull readable text out of either form of message content. */
function textOf(content: unknown): string {
   if (typeof content === 'string') return content;
   if (!Array.isArray(content)) return '';
   return (content as Part[])
      .filter((part) => !part.thought
         && /^(?:text)?$/i.test(part.type ?? part.kind ?? ''))
      .map((part) => part.text ?? (typeof part.data === 'string'
         ? part.data : part.data?.text))
      .filter(Boolean).join('\n');
}

/** Remove machinery the tools inject around a person's words. */
function clean(text: string): string {
   return (/<user_query>([\s\S]*)<\/user_query>/.exec(text)?.[1] ?? text)
      .split(FILES_START)[0]
      .replace(/<\/?user_input[^>]*>/g, '')
      .replace(/<(system-reminder|mode_notice)>[\s\S]*?<\/\1>/g, '')
      .replace(/<(ide_[a-z_]+)>[\s\S]*?<\/\1>/g, '')
      .replace(/<(command-[a-z]+|local-command-[a-z]+)>[\s\S]*?<\/\1>/g, '')
      .replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g,
         (block) => clip(hideSecrets(block.replace(/<[^>]+>/g, ' ')), 400))
      .replace(/\[Image[^\]]*\]/g, '')
      .trim();
}

/** True when an agent marked a line as one that nobody typed. */
function byMachine(record: LogRecord, said: Said): boolean {
   return Boolean(record.isMeta || record.injected || said.agentAuthored
      || said.parentAgentTaskId
      || ['llm_only', 'user_only'].includes(said.visibility ?? '')
      || (typeof said.source === 'string'
         && said.source.startsWith('skill-'))
      || ['notification', 'cron'].includes(record.subtype ?? '')
      || (record.synthetic_reason ?? 'interjection') !== 'interjection')
      || record.entrypoint === 'sdk-cli';
}

/** Turn a record into a chat line, or null when it is machinery. */
function toTurn(record: LogRecord): Turn | null {
   const said: Said = record.message ?? record.payload?.item
      ?? record.payload ?? record.data ?? record.event ?? record;
   const who = [said.role, said.type, record.role, record.type, record.kind]
      .map((word) => WHO[word ?? '']).find(Boolean);
   if (!who || record.isSidechain || (record.type
      && !WHO[record.type] && !WRAPS.includes(record.type))) return null;
   const when = record.timestamp ?? said.timestamp ?? record.time
      ?? record.ts ?? '';
   const raw = [record.displayContent, said.content, said.parts, said.message,
      record.input, said.payload?.user_input, [said.part ?? said.payload ?? {}]]
      .map(textOf).find(Boolean) ?? '';
   if (who === 'AI') {
      const text = raw.trim();
      return text ? { when, who, text } : null;
   }
   if (raw.startsWith(RECAP_START)) {
      return { when, who: 'RECAP',
         text: ends(hideSecrets(raw), RECAP_CHARS) };
   }
   const text = clean(raw);
   const typed = record.origin ? record.origin.kind === 'human'
      : !text.startsWith('<');
   return text && typed && !byMachine(record, said)
      ? { when, who, text } : null;
}

/** Keep every human line, and only the last AI line of each reply. */
function squeeze(turns: Turn[]): Turn[] {
   const out: Turn[] = [];
   turns.forEach((turn, i) => {
      if (turn.who === 'AI' && turns[i + 1]?.who === 'AI') return;
      const limit = turn.who === 'YOU'
         ? C.USER_TURN_CHARS : C.AI_TURN_CHARS;
      // ----- masked before cutting, so half a key is never left over
      const text = turn.who === 'RECAP' ? turn.text
         : ends(hideSecrets(turn.text), limit);
      out.push({ ...turn, text });
   });
   return out;
}

/** The day of a time in seconds, milliseconds or words. */
function dayAt(when: string | number): string {
   const IN_SECONDS = 1e11;
   return dayOf(new Date(typeof when === 'number' && when < IN_SECONDS
      ? when * 1000 : when));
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
      const today = dayAt(turn.when);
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

/** One chat, filled record by record. */
export class Talk {
   private turns: Turn[] = [];
   private byId = new Map<string, number>();
   private title = '';
   private folder = '';
   private robot = false;
   /** Whose chat it looks like, for when its folder does not tell. */
   private maker = 'AI';

   /** The time counts for lines that have none of their own. */
   constructor(private time: number) {}

   /** Take in the next record. */
   add(record: LogRecord): void {
      this.title = record.customTitle ?? record.aiTitle ?? this.title;
      this.folder = this.folder || (record.cwd ?? '');
      if (HEAD.test(record.type ?? '') || record.kind === 'subagent') {
         this.begin(record.payload ?? record.data ?? record);
      }
      const turn = toTurn(record);
      if (!turn) return;
      // ----- only Claude names the speaker around the message
      if (WHO[record.type ?? ''] && record.message?.content) {
         this.maker = 'Claude';
      }
      turn.when ||= this.time;
      // ----- a message that is written again replaces its first version
      const place = this.byId.get(record.id ?? '') ?? this.turns.length;
      this.turns[place] = turn;
      if (record.id) this.byId.set(record.id, place);
   }

   /** What the first record says about the chat as a whole. */
   private begin(head: Head): void {
      this.title = head.title ?? this.title;
      this.folder = this.folder || (head.cwd ?? head.context?.cwd ?? '');
      this.robot ||= head.originator === 'codex_exec'
         || head.thread_source === 'subagent' || head.kind === 'subagent'
         || Boolean(head.source?.subagent ?? head.callingSessionId);
   }

   /** The chat as text. Nothing when no person took part in it. */
   chunks(agent: string | null): Chunk[] {
      const typed = this.turns.filter((turn) => turn.who === 'YOU');
      if (this.robot || basename(this.folder) === C.ASK_FOLDER
         || typed.length < C.MIN_HUMAN_TURNS) return [];
      // ----- the first message names the chat, so it is masked before cutting
      const name = hideSecrets(this.title)
         || clip(hideSecrets(typed[0].text), 60) || basename(this.folder);
      return toChunks(squeeze(this.turns),
         `${agent ?? this.maker} chat: ${name}`);
   }
}
