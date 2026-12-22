// Groups facts into entities: one page per real thing, however it is spelt.
import * as C from './constants';
import { Cache, pool, type FoundFact } from './digest';
import { readJson } from './model';
import { COMPILE_SYSTEM, MERGE_SYSTEM } from './prompts';
import { PAGES_SHAPE } from './shapes';
import { clip, isDay, nameKey, words } from './text';
import type {
   Compiled, Entity, Fact, Kind, Model, Tell,
} from './types';

const NAME_HINT_CHARS = 90;
const SAME_SAY_CHARS = 60;
/** Kinds that are really the project itself when they share its name. */
const FOLDS_INTO_PROJECT: readonly Kind[] =
   ['tool', 'idea', 'money', 'event', 'goal'];
/** Kinds whose names are compared with each other, one question each. */
const TIDY_GROUPS: readonly (readonly Kind[])[] = [
   ['project', 'event', 'money', 'goal', 'idea', 'tool'],
   ['save', 'taste', 'person'], ['lesson'],
];
/** Two facts sharing this much of their words say the same thing. */
const SAME_FACT = 0.72;

/** What the tidy-up question returns: numbers from the list it was given. */
interface MergeReply {
   same?: number[][];
   move?: [number, Kind][];
}

/** What the page-writing question returns. */
interface CompileReply {
   pages?: ({ id: number } & Partial<Compiled>)[];
}

/** Index key for an entity: the kind plus its spelling-proof name. */
function keyOf(kind: Kind, name: string): string {
   return `${kind}|${nameKey(name)}`;
}

/** Of two spellings of one name, the one a person would write. */
function nicer(a: string, b: string): string {
   const score = (name: string): number =>
      (/\p{Lu}/u.test(name) ? 2 : 0) + (/ /.test(name) ? 1 : 0)
      - (/[-_]/.test(name) ? 1 : 0);
   return score(b) > score(a) ? b : a;
}

/** Collect facts under their entity, joining names seen as aliases. */
export function group(facts: FoundFact[]): Map<string, Entity> {
   const all = new Map<string, Entity>();
   const alias = new Map<string, string>();
   const projects = new Set(facts.filter((f) => f.kind === 'project')
      .map((f) => nameKey(f.name)));
   for (const fact of facts) {
      // ----- A project's own name filed as a tool or idea is that project.
      if (projects.has(nameKey(fact.name))
         && FOLDS_INTO_PROJECT.includes(fact.kind)) {
         fact.kind = 'project';
      }
      const own = keyOf(fact.kind, fact.name);
      const key = alias.get(own) ?? own;
      let entity = all.get(key);
      if (!entity) {
         entity = { kind: fact.kind, name: fact.name, aliases: [],
            facts: [], compiled: { now: '', open: [], decided: [], due: [] },
            first: '', last: '' };
         all.set(key, entity);
      }
      if (nameKey(entity.name) === nameKey(fact.name)) {
         entity.name = nicer(entity.name, fact.name);
      }
      for (const other of fact.aka) {
         const otherKey = keyOf(fact.kind, other);
         if (otherKey === key || !nameKey(other)) continue;
         if (!alias.has(otherKey)) alias.set(otherKey, key);
         entity.aliases.push(other);
      }
      const { aka: _aka, ...bare } = fact;
      entity.facts.push(bare);
   } // ----- end of facts
   for (const [from, to] of alias) fold(all, from, to);
   return all;
}

/** Move one entity's facts into another. Missing sides are ignored. */
function fold(all: Map<string, Entity>, from: string, to: string): void {
   const source = all.get(from);
   const target = all.get(to);
   if (!source || !target || source === target) return;
   target.facts.push(...source.facts);
   target.aliases.push(source.name, ...source.aliases);
   all.delete(from);
}

/** Ask which numbered entries mean the same thing, or recall it. */
async function askTidy(
   list: Entity[], model: Model, cache: Cache,
): Promise<MergeReply> {
   const text = list.map((e, i) => `${i + 1} | ${e.kind} | ${e.name} | `
      + clip(e.facts[0].say, NAME_HINT_CHARS)).join('\n');
   const key = `merge-by-number|${text}`;
   const known = await cache.get<MergeReply>(key);
   if (known) return known;
   const reply = readJson<MergeReply>(await model.ask(MERGE_SYSTEM, text));
   if (!reply) throw new Error('One answer made no sense.');
   await cache.set(key, reply);
   return reply;
}

/** Every spelling of an entity's name, ready to compare. */
function keysOf(entity: Entity): string[] {
   return [entity.name, ...entity.aliases].map(nameKey);
}

/**
 * Two project folders on disk are two things, whatever the model says,
 * unless one name contains the other, as in "app" and "app-video".
 */
function apart(a: Entity, b: Entity, folders: Set<string>): boolean {
   const [x, y] = [a, b].map((e) =>
      keysOf(e).filter((key) => folders.has(key)));
   return x.length > 0 && y.length > 0
      && !x.some((i) => y.some((j) => i.includes(j) || j.includes(i)));
}

/** Join one group, keeping real projects in it apart. */
function join(
   all: Map<string, Entity>, group: Entity[], folders: Set<string>,
): void {
   const heads = [group[0]];
   const rest: Entity[] = [];
   for (const entity of group.slice(1)) {
      const rival = heads.some((head) => apart(head, entity, folders));
      (rival ? heads : rest).push(entity);
   }
   for (const entity of rest) {
      const own = new Set(words(entity.name));
      const shared = heads.map((head) =>
         words([head.name, ...head.aliases].join(' '))
            .filter((word) => own.has(word)).length);
      const home = heads[shared.indexOf(Math.max(...shared))];
      fold(all, keyOf(entity.kind, entity.name),
         keyOf(home.kind, home.name));
   }
}

/** What belongs together and what was misfiled, by name. */
interface Joined {
   same: string[][];
   move: [string, Kind][];
}

const JOINED = 'joined';

/** Put every name in front of the model, a list at a time. */
async function askAll(
   all: Map<string, Entity>, model: Model, cache: Cache, failed: string[],
): Promise<Joined> {
   const batches: Entity[][] = [];
   for (const kinds of TIDY_GROUPS) {
      const list = [...all.values()].filter((e) => kinds.includes(e.kind))
         .sort((a, b) => keyOf(a.kind, a.name)
            .localeCompare(keyOf(b.kind, b.name)));
      for (let i = 0; i < list.length; i += C.NAMES_PER_CALL) {
         batches.push(list.slice(i, i + C.NAMES_PER_CALL));
      }
   }
   const joined: Joined = { same: [], move: [] };
   await pool(batches, batches.length, async (list) => {
      const keys = list.map((e) => keyOf(e.kind, e.name));
      try {
         const reply = await askTidy(list, model, cache);
         for (const numbers of reply.same ?? []) {
            joined.same.push([...new Set(numbers)].map((n) => keys[n - 1])
               .filter(Boolean));
         }
         for (const [n, kind] of reply.move ?? []) {
            if (keys[n - 1]) joined.move.push([keys[n - 1], kind]);
         }
      } catch (error) {
         failed.push((error as Error).message);
      }
   });
   return joined;
}

/**
 * Join entities with two names, and move misfiled ones. Without a model
 * that can be trusted with this, what one found last time is used again.
 */
export async function tidy(
   all: Map<string, Entity>, folders: string[], model: Model | null,
   cache: Cache,
): Promise<string[]> {
   const failed: string[] = [];
   const known = new Set(folders.map(nameKey));
   const joined = model ? await askAll(all, model, cache, failed)
      : { same: [], move: [] };
   if (model && !failed.length) {
      await cache.set(JOINED, joined);
   } else {
      const before = await cache.get<Joined>(JOINED);
      joined.same.push(...before?.same ?? []);
      joined.move.push(...before?.move ?? []);
   }
   for (const keys of joined.same) {
      const list = keys.map((key) => all.get(key))
         .filter((e): e is Entity => e !== undefined);
      if (list.length > 1) join(all, list, known);
   }
   for (const [key, kind] of joined.move) {
      const entity = all.get(key);
      if (entity && C.MODEL_KINDS.includes(kind)) move(all, entity, kind);
   }
   return failed;
}

/** File an entity under another kind, joining one already there. */
function move(all: Map<string, Entity>, entity: Entity, kind: Kind): void {
   const from = keyOf(entity.kind, entity.name);
   const to = keyOf(kind, entity.name);
   if (from === to || all.get(from) !== entity) return;
   if (all.has(to)) {
      fold(all, from, to);
      return;
   }
   all.delete(from);
   entity.kind = kind;
   all.set(to, entity);
}

/** Drop facts that repeat a newer one in nearly the same words. */
function dropEchoes(facts: Fact[]): Fact[] {
   const kept: { fact: Fact; terms: Set<string> }[] = [];
   for (const fact of [...facts].reverse()) {
      const terms = new Set(words(fact.say));
      const echo = kept.some((other) => {
         const small = Math.min(terms.size, other.terms.size);
         const shared = [...terms].filter((t) => other.terms.has(t)).length;
         return small > 2 && shared / small > SAME_FACT;
      });
      if (!echo) kept.push({ fact, terms });
   }
   return kept.map((k) => k.fact).reverse();
}

/** A folder name such as "my-app", as the person writes it in full. */
function writtenName(entity: Entity): string {
   if (/\p{Lu}/u.test(entity.name)) return entity.name;
   const parts = entity.name.split(/[-_ ]+/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
   const pattern = new RegExp(`\\b${parts.join('[ -]?')}\\b`, 'gi');
   const seen = new Map<string, number>();
   for (const fact of entity.facts) {
      for (const [found] of fact.say.matchAll(pattern)) {
         if (!/\p{Lu}/u.test(found)) continue;
         seen.set(found, (seen.get(found) ?? 0) + 1);
      }
   }
   return [...seen].sort((a, b) => b[1] - a[1])[0]?.[0] ?? entity.name;
}

/** Sort facts by day, drop repeats, and note the first and last day. */
export function settle(entity: Entity): void {
   const plainName = entity.name;
   entity.name = writtenName(entity);
   if (entity.name !== plainName) entity.aliases.push(plainName);
   const seen = new Set<string>();
   entity.facts = entity.facts
      .sort((a, b) => a.date.localeCompare(b.date))
      .filter((fact) => {
         const key = nameKey(fact.say).slice(0, SAME_SAY_CHARS);
         return !seen.has(key) && Boolean(seen.add(key));
      });
   entity.facts = dropEchoes(entity.facts);
   const past = entity.facts.filter((f) => f.type !== 'due' && f.date);
   entity.first = past[0]?.date ?? '';
   entity.last = past[past.length - 1]?.date ?? '';
   const own = nameKey(entity.name);
   const names = new Map(entity.aliases.map((a) => [nameKey(a), a]));
   names.delete(own);
   entity.aliases = [...names.values()];
}

/** The top of a page when no model is available. */
export function compileByRule(facts: Fact[]): Compiled {
   const pick = (type: string): string[] => facts
      .filter((f) => f.type === type).map((f) => f.say).reverse();
   const now = pick('about')[0] ?? facts[facts.length - 1]?.say ?? '';
   return { now, open: pick('open').slice(0, 5),
      decided: pick('decided').slice(0, 5),
      due: facts.filter((f) => f.type === 'due' && isDay(f.date))
         .map((f) => ({ d: f.date, s: f.say })) };
}

/** Write one entity out as text for the model. */
function describe(entity: Entity, id: number, own: string): string {
   const facts = entity.facts.slice(-C.FACTS_PER_ENTITY)
      .map((f) => `${f.date || 'undated'} ${f.type}: ${f.say}`);
   return `### ${id} | ${entity.kind} | ${entity.name}\n`
      + (own ? `OWN WORDS: ${own}\n` : '') + facts.join('\n');
}

/** Where the newest page top of an entity is remembered. */
function lastKey(entity: Entity): string {
   return `page-last|${keyOf(entity.kind, entity.name)}`;
}

/** Write the top of every page, asking only about pages that changed. */
export async function compile(
   entities: Entity[], ownWords: Map<Entity, string>, today: string,
   model: Model | null, cache: Cache, jobs: number, tell: Tell,
): Promise<string[]> {
   const failed: string[] = [];
   const waiting: { entity: Entity; text: string }[] = [];
   for (const entity of entities) {
      entity.compiled = compileByRule(entity.facts);
      const own = ownWords.get(entity) ?? '';
      const small = entity.facts.length < C.COMPILE_MIN_FACTS && !own;
      if (small && model) continue;
      const text = describe(entity, 0, own);
      const known = await cache.get<Compiled>(`page-with-due|${text}`)
         // ----- with no model, its last word on this page beats a rule
         ?? (model ? null : await cache.get<Compiled>(lastKey(entity)));
      if (known) entity.compiled = known;
      else if (model) waiting.push({ entity, text });
   }
   const batches: (typeof waiting)[] = [];
   for (let i = 0; i < waiting.length; i += C.ENTITIES_PER_CALL) {
      batches.push(waiting.slice(i, i + C.ENTITIES_PER_CALL));
   }
   let done = 0;
   await pool(batches, jobs, async (batch) => {
      const prompt = `Today is ${today}.\n\n` + batch.map((b, i) =>
         b.text.replace('### 0', `### ${i + 1}`)).join('\n\n');
      try {
         const reply = readJson<CompileReply>(
            await model!.ask(COMPILE_SYSTEM, prompt, PAGES_SHAPE));
         for (const page of reply?.pages ?? []) {
            const item = batch[page.id - 1];
            if (!item || !page.now) continue;
            item.entity.compiled = { now: page.now,
               open: page.open ?? [], decided: page.decided ?? [],
               due: (page.due ?? []).filter((d) => isDay(d?.d) && d.s) };
            await cache.set(`page-with-due|${item.text}`,
               item.entity.compiled);
            await cache.set(lastKey(item.entity), item.entity.compiled);
         }
      } catch (error) {
         failed.push((error as Error).message);
      }
      tell('Writing your pages', ++done, batches.length);
   });
   return failed;
}
