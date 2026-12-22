// Turns raw chunks into facts, asking the model once per chunk, ever.
import * as C from './constants';
import { readJson } from './model';
import { EXTRACT_SYSTEM, extractPrompt } from './prompts';
import { hideSecrets } from './secrets';
import { FACTS_SHAPE } from './shapes';
import { clip, hash, isDay, sentences, plain } from './text';
import type {
   Chunk, Fact, FactType, Kind, Model, Store, Tell,
} from './types';

const TYPES: readonly FactType[] =
   ['about', 'did', 'decided', 'learned', 'open', 'due'];
const SAY_CHARS = 320;
const NAME_CHARS = 80;
const RULE_FACTS = 3;
/** The headings that readers put above each item they collect. */
const BY_HEADING: Record<string, Kind> = {
   'PROJECT FOLDER': 'project', 'SAVED VIDEO': 'save', NOTE: 'idea',
};
const HEADING = new RegExp('^## (PROJECT FOLDER|SAVED VIDEO|NOTE): (.*?)'
   + '(?: \\((?:saved )?([\\d-]{10})\\))?$');
const PIECE = /^(?=## (?:PROJECT FOLDER|SAVED VIDEO|NOTE): )/m;

/** The compact shape the model replies with. */
interface RawFact {
   k?: string; n?: string; t?: string; d?: string; s?: string;
   aka?: string[];
}

/** A fact plus other names seen for its subject. */
export interface FoundFact extends Fact {
   aka: string[];
}

/** Remembers model replies on disk, keyed by the exact question. */
export class Cache {
   constructor(private store: Store) {}

   /** Path of one remembered answer. */
   private path(key: string): string {
      return `${C.CACHE_DIR}/${hash(`${C.PROMPT_VERSION}|${key}`)}.json`;
   }

   /** Look up an answer. Damaged files count as missing. */
   async get<T>(key: string): Promise<T | null> {
      const text = await this.store.read(this.path(key));
      return text ? readJson<T>(text) : null;
   }

   /** Remember an answer. */
   async set(key: string, value: unknown): Promise<void> {
      await this.store.write(this.path(key), JSON.stringify(value));
   }
}

/** Run a job over a list with a few workers at once, keeping order. */
export async function pool<T, R>(
   items: T[], workers: number, job: (item: T, i: number) => Promise<R>,
): Promise<R[]> {
   const out = new Array<R>(items.length);
   let next = 0;
   const work = async (): Promise<void> => {
      while (next < items.length) {
         const i = next++;
         out[i] = await job(items[i], i);
      }
   };
   await Promise.all(Array.from(
      { length: Math.max(1, Math.min(workers, items.length)) }, work));
   return out;
}

/** Check one reply item and make it a proper fact. */
function toFact(raw: RawFact, chunk: Chunk): FoundFact | null {
   const kind = raw.k as Kind;
   const type = raw.t as FactType;
   const name = (raw.n ?? '').trim();
   const say = clip(hideSecrets(raw.s ?? ''), SAY_CHARS);
   if (!C.MODEL_KINDS.includes(kind) || !TYPES.includes(type)) return null;
   if (!name || !say) return null;
   const date = isDay(raw.d ?? '') ? raw.d as string
      : type === 'due' ? '' : chunk.date;
   const aka = Array.isArray(raw.aka)
      ? raw.aka.filter((a) => typeof a === 'string' && a.trim())
         .map((a) => clip(a, NAME_CHARS)) : [];
   return { kind, name: clip(name, NAME_CHARS), type, say, date,
      source: chunk.source || 'your notes', aka };
}

/** Facts without a model: the opening sentences under each heading. */
export function factsByRule(chunk: Chunk): FoundFact[] {
   return chunk.text.split(PIECE).flatMap((piece) => {
      const [head, ...lines] = piece.split('\n');
      const [, origin, title, day] = HEADING.exec(head) ?? [];
      if (!origin) return [];
      const body = lines.join('\n')
         .replace(/^(Files|Made with|Repository|Last changed):.*$/gm, '')
         .replace(/^(Recent commits|README starts):$/gm, '')
         .replace(/^\d{4}-\d{2}-\d{2} .*$/gm, '');
      return sentences(plain(body)).slice(0, RULE_FACTS).map((say) => ({
         kind: BY_HEADING[origin], name: clip(title, NAME_CHARS),
         type: 'about' as const, say: clip(say, SAY_CHARS),
         date: day ?? chunk.date, aka: [],
         source: `${origin[0]}${origin.slice(1).toLowerCase()}: ${title}`,
      }));
   });
}

/** Ask the model for the facts in one chunk. Null when it made no sense. */
async function askFacts(
   chunk: Chunk, owner: string, known: string[], model: Model,
): Promise<RawFact[] | null> {
   const raw = readJson<RawFact[]>(await model.ask(EXTRACT_SYSTEM,
      extractPrompt(owner, known, chunk.text), FACTS_SHAPE));
   return Array.isArray(raw) ? raw : null;
}

/** True when a model answers at all, so one odd piece is not its fault. */
async function isThere(model: Model | null): Promise<boolean> {
   const reply = await model?.ask('Answer with the word yes.',
      'Are you there?').catch(() => '');
   return Boolean(reply);
}

/**
 * Turn every chunk into facts. One failed chunk never stops the rest, but
 * a model that answers nothing at all is off or signed out. Stopping then
 * leaves good notes as they are, in place of rough ones made by rule.
 * "unread" counts new pieces that no model has seen, because none is on.
 */
export async function digest(
   chunks: Chunk[], owner: string, names: string[], model: Model | null,
   cache: Cache, jobs: number, tell: Tell,
): Promise<{ facts: FoundFact[]; failed: string[]; unread: number }> {
   const failed: string[] = [];
   let asked = 0;
   let done = 0;
   let unread = 0;
   const lists = await pool(chunks, jobs, async (chunk) => {
      const key = `facts|${chunk.source}|${chunk.text}`;
      try {
         let raw = await cache.get<RawFact[]>(key);
         if (!raw && !model) {
            unread++;
            return factsByRule(chunk);
         }
         if (!raw) {
            asked++;
            raw = await askFacts(chunk, owner, names, model!);
            if (!raw) throw new Error('One answer made no sense.');
            await cache.set(key, raw);
         }
         return raw.map((item) => toFact(item, chunk))
            .filter((fact): fact is FoundFact => fact !== null);
      } catch (error) {
         failed.push((error as Error).message);
         return factsByRule(chunk);
      } finally {
         tell('Working out what matters', ++done, chunks.length);
      }
   });
   if (asked && failed.length === asked && !await isThere(model)) {
      throw new Error(failed[0]);
   }
   return { facts: lists.flat(), failed, unread };
}
