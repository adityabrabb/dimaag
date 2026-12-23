// The whole job, end to end, on a small made-up life.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fill } from '../src/core/fill';
import * as prompts from '../src/core/prompts';
import { inboxPages, remember } from '../src/core/remember';
import type { Config } from '../src/core/types';
import { MemoryStore, ScriptedModel } from './helpers';

const root = await mkdtemp(join(tmpdir(), 'neurodrill-fill-'));
after(() => rm(root, { recursive: true, force: true }));
const TODAY = '2026-03-05';
const quiet = (): void => undefined;

for (const name of ['kite-shop', 'kite-hop']) {
   await mkdir(join(root, 'code', name), { recursive: true });
   await writeFile(join(root, 'code', name, 'README.md'),
      `# ${name}\n\nThe ${name} project is a real thing.\n`);
}

const config: Config = { owner: 'Mira', model: 'haiku', jobs: 2,
   sources: { chats: [], projects: [join(root, 'code')], notes: [],
      graphs: [] } };

/** Replies the way a careful model would. */
function careful(system: string, prompt: string): string {
   if (system === prompts.EXTRACT_SYSTEM) {
      const facts: object[] = ['kite-shop', 'kite-hop']
         .filter((name) => prompt.includes(`PROJECT FOLDER: ${name}`))
         .flatMap((name) => [
            { k: 'project', n: name, t: 'about', s: `${name} sells kites.` },
            { k: 'project', n: name, t: 'due', d: '2026-03-09',
               s: `${name} has to open.` }]);
      if (prompt.includes('told to remember')) {
         facts.push({ k: 'person', n: 'Rohan', t: 'learned',
            d: TODAY, s: 'Rohan sells ripstop nylon.' });
      }
      return JSON.stringify(facts);
   }
   // ----- a careless merge: both shops are said to be one thing
   if (system === prompts.MERGE_SYSTEM) return '{"same":[[1,2]]}';
   if (system === prompts.MATCH_SYSTEM) return '{"pairs":[]}';
   return '{"pages":[]}';
}

test('fills, refills for free, and keeps the person\'s words', async () => {
   const store = new MemoryStore();
   const model = new ScriptedModel(careful);
   const first = await fill(config, store, model, quiet, TODAY);
   assert.deepEqual(first.failed, []);
   // ----- two real folders stay two notes, whatever the model says
   assert.deepEqual((await store.list()).sort(),
      ['Projects/kite-hop.md', 'Projects/kite-shop.md']);
   assert.equal(first.brief.due.length, 2);
   assert.equal(first.brief.sources.projects, 2);

   const asked = model.asked.length;
   const path = 'Projects/kite-shop.md';
   await store.write(path, `${await store.read(path)}\nMy own line.\n`);
   await fill(config, store, new ScriptedModel(() => {
      throw new Error('should not be asked');
   }), quiet, TODAY).then((again) =>
      // ----- only the page with new own words may ask again
      assert.ok(again.failed.length <= 1, again.failed.join()));
   assert.ok(asked > 0);
   assert.match(await store.read(path) ?? '', /My own line\./);
});

test('what is remembered can be asked at once and is filed later',
   async () => {
      const store = new MemoryStore();
      await remember(store, 'Rohan sells   ripstop nylon',
         new Date(2026, 2, 5));
      const [inbox] = await inboxPages(store);
      assert.equal(inbox.text, '- 2026-03-05: Rohan sells ripstop nylon');
      await fill(config, store, new ScriptedModel(careful), quiet, TODAY);
      assert.match(await store.read('People/Rohan.md') ?? '',
         /sells ripstop nylon/);
      assert.match(await store.read('Inbox.md') ?? '', /ripstop/);
   });

test('never removes notes when a folder has gone missing', async () => {
   const store = new MemoryStore();
   const model = new ScriptedModel(careful);
   await fill(config, store, model, quiet, TODAY);
   const before = await store.list();
   const gone = { ...config, sources: { ...config.sources,
      projects: [join(root, 'unplugged')] } };
   await assert.rejects(fill(gone, store, model, quiet, TODAY),
      /cannot find/);
   // ----- the same with one folder left to read
   const half = { ...gone, sources: { ...gone.sources,
      notes: [join(root, 'code', 'kite-hop')] } };
   const result = await fill(half, store, model, quiet, TODAY);
   assert.match(result.failed.join(), /old notes were kept/);
   assert.deepEqual(await store.list(), before);
});

test('works with no model at all', async () => {
   const store = new MemoryStore();
   const result = await fill(config, store, null, quiet, TODAY);
   assert.deepEqual(result.failed, []);
   assert.match(await store.read('Projects/kite-shop.md') ?? '',
      /is a real thing/);
});

test('a model that cannot answer leaves the notes alone', async () => {
   const store = new MemoryStore();
   await fill(config, store, new ScriptedModel(careful), quiet, TODAY);
   const path = 'Projects/kite-shop.md';
   const before = await store.read(path);
   // ----- something new to read, and nobody signed in to read it
   await remember(store, 'Rohan sells ripstop nylon', new Date(2026, 2, 5));
   const signedOut = new ScriptedModel(() => {
      throw new Error('not signed in');
   });
   await assert.rejects(fill(config, store, signedOut, quiet, TODAY),
      /not signed in/);
   assert.equal(await store.read(path), before);
});

/** Replies like a good model: pages, a merge, and a person it found. */
function gifted(system: string, prompt: string): string {
   if (system === prompts.EXTRACT_SYSTEM) {
      return JSON.stringify([
         { k: 'project', n: 'kite-shop', t: 'about', s: 'It sells kites.' },
         { k: 'project', n: 'kite-shop', t: 'did', s: 'The site is up.' },
         { k: 'project', n: 'Kite store', t: 'did', s: 'It has a till.' },
         { k: 'person', n: 'Rohan', t: 'about', s: 'Rohan sells nylon.' }]);
   }
   if (system === prompts.MERGE_SYSTEM) {
      const at = (name: string): number => prompt.split('\n')
         .findIndex((line) => line.includes(`| ${name} |`)) + 1;
      return at('Kite store') ? JSON.stringify(
         { same: [[at('kite-shop'), at('Kite store')]] }) : '{}';
   }
   if (system === prompts.MATCH_SYSTEM) return '{"pairs":[]}';
   return JSON.stringify({ pages: [
      { id: 1, now: 'A page the model wrote.' }] });
}

test('turning the model off keeps what it worked out', async () => {
   const code = join(root, 'off');
   const readme = join(code, 'kite-shop', 'README.md');
   await mkdir(join(code, 'kite-shop'), { recursive: true });
   await writeFile(readme, '# Kite shop\n\nIt sells paper kites.\n');
   const mine = { ...config, sources: { ...config.sources,
      projects: [code] } };
   const store = new MemoryStore();
   await fill(mine, store, new ScriptedModel(gifted), quiet, TODAY);
   const path = 'Projects/kite-shop.md';
   const before = await store.read(path) ?? '';
   assert.match(before, /A page the model wrote/);
   const notes = await store.list();
   assert.ok(notes.includes('People/Rohan.md'));
   assert.ok(!notes.some((note) => note.includes('store')));
   await fill(mine, store, null, quiet, TODAY);
   assert.equal(await store.read(path), before);
   assert.deepEqual(await store.list(), notes);
   // ----- new words and new material, and still nobody to read them
   await store.write(path, `${before}\nMy own line.\n`);
   await remember(store, 'Kites need wind', new Date(2026, 2, 5));
   await fill(mine, store, null, quiet, TODAY);
   assert.match(await store.read(path) ?? '', /A page the model wrote/);
   assert.ok(!(await store.list()).some((note) => note.includes('store')));
   await writeFile(readme, '# Kite shop\n\nNow it sells nylon kites.\n');
   await fill(mine, store, null, quiet, TODAY);
   const after = await store.list();
   assert.ok(notes.every((note) => after.includes(note)));
});

test('nonsense from a model is reported and costs no note', async () => {
   const store = new MemoryStore();
   await fill(config, store, new ScriptedModel(careful), quiet, TODAY);
   await remember(store, 'Rohan sells ripstop nylon', new Date(2026, 2, 5));
   const before = await store.list();
   const dizzy = new ScriptedModel(() => 'Sure, happy to help!');
   const result = await fill(config, store, dizzy, quiet, TODAY);
   assert.match(result.failed.join(), /made no sense/);
   const after = await store.list();
   assert.ok(before.every((note) => after.includes(note)));
});

test('nonsense about names does not split joined notes', async () => {
   const code = join(root, 'names');
   await mkdir(join(code, 'kite-shop'), { recursive: true });
   await writeFile(join(code, 'kite-shop', 'README.md'),
      '# Kite shop\n\nIt sells paper kites.\n');
   const mine = { ...config, sources: { ...config.sources,
      projects: [code] } };
   const store = new MemoryStore();
   await fill(mine, store, new ScriptedModel(gifted), quiet, TODAY);
   await remember(store, 'Kites need wind', new Date(2026, 2, 5));
   const dizzy = new ScriptedModel((system, prompt) => {
      if (system === prompts.MERGE_SYSTEM) return 'Sorry, no.';
      return system === prompts.EXTRACT_SYSTEM && prompt.includes('need wind')
         ? '[{"k":"idea","n":"Wind harp","t":"about","s":"It hums."}]'
         : gifted(system, prompt);
   });
   const { failed } = await fill(mine, store, dizzy, quiet, TODAY);
   assert.match(failed.join(), /made no sense/);
   assert.ok(!(await store.list()).some((note) => note.includes('store')));
   await fill(mine, store, null, quiet, TODAY);
   assert.ok(!(await store.list()).some((note) => note.includes('store')));
});

test('one piece a model refuses does not stop every refresh', async () => {
   const store = new MemoryStore();
   const picky = (system: string, prompt: string): string => {
      if (prompt.includes('nylon')) throw new Error('refused');
      return system.includes('word yes') ? 'yes' : careful(system, prompt);
   };
   await remember(store, 'Rohan sells ripstop nylon', new Date(2026, 2, 5));
   for (let i = 0; i < 2; i++) {
      const { failed } = await fill(config, store, new ScriptedModel(picky),
         quiet, TODAY);
      assert.match(failed.join(), /refused/);
   }
   assert.ok((await store.list()).includes('Projects/kite-shop.md'));
});

test('reads nothing until a folder is chosen', async () => {
   const store = new MemoryStore();
   await remember(store, 'Rohan sells ripstop nylon');
   const model = new ScriptedModel(careful);
   const none = { ...config,
      sources: { chats: [], projects: [], notes: [], graphs: [] } };
   await assert.rejects(fill(none, store, model, quiet, TODAY),
      /Choose a folder/);
   assert.equal(model.asked.length, 0);
});
