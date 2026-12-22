// Renaming and sweeping notes without ever losing one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frontmatter } from '../src/core/pages';
import { Shelf } from '../src/core/shelf';
import { entity, MemoryStore } from './helpers';

/** Write one entity through a fresh shelf, as a run would. */
async function run(
   store: MemoryStore, name: string, aliases: string[] = [],
): Promise<void> {
   const thing = entity('project', name, [{ say: `${name} exists.` }]);
   thing.aliases = aliases;
   const shelf = await Shelf.open(store);
   await shelf.putEntity(thing, `Block of ${name}`);
   await shelf.sweep();
}

test('a change of capitals keeps the note', async () => {
   const store = new MemoryStore();
   await run(store, 'kite shop');
   await run(store, 'Kite Shop');
   assert.deepEqual(await store.list(), ['Projects/Kite Shop.md']);
});

test('a new name takes the own words along', async () => {
   const store = new MemoryStore();
   await run(store, 'Kites');
   const old = await store.read('Projects/Kites.md');
   await store.write('Projects/Kites.md', `${old}\nCall Ravi first.\n`);
   await run(store, 'Kite Shop', ['Kites']);
   assert.deepEqual(await store.list(), ['Projects/Kite Shop.md']);
   assert.match(await store.read('Projects/Kite Shop.md') ?? '',
      /Call Ravi first\./);
});

test('sweeping removes only untouched notes of its own', async () => {
   const store = new MemoryStore({ 'Projects/Mine.md': 'I wrote this.' });
   await run(store, 'Old thing');
   await run(store, 'Kept thing');
   const kept = await store.read('Projects/Kept thing.md');
   await store.write('Projects/Kept thing.md', `${kept}\nMy remark.\n`);
   await run(store, 'New thing');
   assert.deepEqual((await store.list()).sort(), ['Projects/Kept thing.md',
      'Projects/Mine.md', 'Projects/New thing.md']);
   assert.equal(await store.read('Projects/Mine.md'), 'I wrote this.');
});

test('nothing is written when nothing changed', async () => {
   const store = new MemoryStore();
   await run(store, 'Kite Shop');
   const before = store.writes;
   await run(store, 'Kite Shop');
   // ----- the list of ticked tasks is the only file saved every time
   assert.equal(store.writes - before, 1);
});

test('properties are written so that Obsidian can read them', () => {
   const thing = entity('project', 'Kite', [{ say: 'x' }]);
   thing.aliases = ['the "big" kite'];
   assert.match(frontmatter(thing), /^ {2}- "the \\"big\\" kite"$/m);
});

test('words written while a refresh runs are kept', async () => {
   const store = new MemoryStore();
   await run(store, 'Kite');
   const shelf = await Shelf.open(store);
   const note = await store.read('Projects/Kite.md') ?? '';
   await store.write('Projects/Kite.md', `${note}\nTyped just now.\n`);
   await shelf.putEntity(entity('project', 'Kite', [{ say: 'x' }]), 'New');
   const after = await store.read('Projects/Kite.md') ?? '';
   assert.ok(after.includes('Typed just now.') && after.includes('New'));
});

test('a note with properties of the person is never swept', async () => {
   const store = new MemoryStore();
   await run(store, 'Rated');
   const note = await store.read('Projects/Rated.md') ?? '';
   await store.write('Projects/Rated.md',
      note.replace('facts: 1\n', 'facts: 1\nrating: 5\n'));
   await run(store, 'Other');
   assert.ok((await store.list()).includes('Projects/Rated.md'));
});

test('Windows line endings change nothing', async () => {
   const store = new MemoryStore();
   await run(store, 'Kite');
   const note = await store.read('Projects/Kite.md') ?? '';
   await store.write('Projects/Kite.md', note.replace(/\n/g, '\r\n'));
   const shelf = await Shelf.open(store);
   assert.equal(shelf.ownWords(entity('project', 'Kite')), '');
   await run(store, 'Kite');
   assert.equal(await store.read('Projects/Kite.md'), note);
});

test('a name written another way finds the same note', async () => {
   const store = new MemoryStore();
   await run(store, 'Kite Shop');
   const note = await store.read('Projects/Kite Shop.md') ?? '';
   await store.write('Projects/Kite Shop.md', `${note}\nNever sell to Bob.\n`);
   const shelf = await Shelf.open(store);
   assert.match(shelf.ownWords(entity('project', 'kite-shop')), /Bob/);
   await run(store, 'kite-shop');
   assert.deepEqual(await store.list(), ['Projects/kite-shop.md']);
   assert.match(await store.read('Projects/kite-shop.md') ?? '', /Bob/);
});

test('words typed while a refresh runs save a note from the bin', async () => {
   const store = new MemoryStore();
   await run(store, 'Kite');
   const shelf = await Shelf.open(store);
   const note = await store.read('Projects/Kite.md') ?? '';
   await store.write('Projects/Kite.md', `${note}\nTyped just now.\n`);
   await shelf.sweep();
   assert.match(await store.read('Projects/Kite.md') ?? '', /just now/);
});
