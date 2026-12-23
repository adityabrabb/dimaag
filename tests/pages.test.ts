// What a person writes in a note is theirs. These tests guard that.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as C from '../src/core/constants';
import * as P from '../src/core/pages';
import { plain } from '../src/core/text';
import { entity } from './helpers';

const HEAD = '---\nkind: project\nfacts: 1\n---\n';

test('a new note has the block and a line to write below', () => {
   const note = P.assemble(HEAD, 'fresh', null);
   assert.ok(note.startsWith(HEAD + C.BLOCK_START));
   assert.equal(P.ownWords(note).trim(), '');
});

test('own words above and below the block survive a refresh', () => {
   const first = P.assemble(HEAD, 'old block', null);
   const edited = first.replace(C.BLOCK_START, `My intro\n${C.BLOCK_START}`)
      + '\nThe owner said **no** to pink.\n';
   const next = P.assemble(HEAD, 'new block', edited);
   assert.ok(next.includes('My intro\n'));
   assert.ok(next.endsWith('\nThe owner said **no** to pink.\n'));
   assert.ok(next.includes('new block') && !next.includes('old block'));
   assert.equal(P.assemble(HEAD, 'new block', next), next);
});

test('a note the person made keeps every character', () => {
   const theirs = '---\ntags: [mine]\n---\n# Kite\n\nMy own notes.\n';
   const note = P.assemble(HEAD, 'added', theirs);
   assert.ok(note.startsWith(theirs.trimEnd()));
   assert.ok(!note.includes('kind: project'));
   // ----- and their properties also stay on the second refresh
   assert.ok(P.assemble(HEAD, 'again', note).startsWith(theirs.trimEnd()));
});

test('ticked tasks are recognised with or without links', () => {
   const note = '- [x] Send [[Asha|Asha R]] the poster\n- [ ] Print it';
   assert.deepEqual(P.tickedIn(note), ['sendasharthe'.slice(0, 9)
      + 'theposter']);
});

test('links are never put inside web addresses or file names', () => {
   const linker = new P.Linker([entity('tool', 'Netlify')]);
   assert.equal(linker.link('See https://kite.netlify.app now'),
      'See https://kite.netlify.app now');
   assert.equal(linker.link('It runs on Netlify today'),
      'It runs on [[Netlify]] today');
});

test('a written note reads back as the same page', () => {
   const kite = entity('project', 'Kite Shop', [
      { say: 'Kite Shop opened.', type: 'did', date: '2026-01-04' }]);
   kite.aliases = ['kite-shop'];
   kite.last = '2026-01-04';
   const block = P.renderEntity(kite, new P.Linker([kite]), [], new Set());
   const path = P.pathOf(kite.kind, kite.name);
   const page = P.toPage(path,
      P.assemble(P.frontmatter(kite), block, null));
   assert.equal(page?.title, 'Kite Shop');
   assert.equal(page?.kind, 'project');
   assert.equal(page?.last, '2026-01-04');
   assert.deepEqual(page?.aliases, ['kite-shop']);
   assert.ok(page?.text.includes('Kite Shop opened.'));
});

test('properties the person adds to a note survive a refresh', () => {
   const theirs = 'tags:\n  - mine\nrating: 5\n';
   const edited = P.assemble(HEAD, 'old', null)
      .replace('facts: 1\n', `facts: 1\n${theirs}`);
   const next = P.assemble(HEAD.replace('facts: 1', 'facts: 2'), 'new',
      edited);
   assert.ok(next.startsWith(
      `---\nkind: project\nfacts: 2\n${theirs}---\n`), next);
});

test('a note with a "kind" of its own is still the person\'s', () => {
   const theirs = '---\nkind: tea\nfacts: many\n---\n# Assam\n';
   const note = P.assemble(HEAD, 'added', theirs);
   assert.ok(P.assemble(HEAD, 'again', note).startsWith(theirs.trimEnd()));
});

test('a lost marker never costs a word or adds a second block', () => {
   const whole = `${P.assemble(HEAD, 'old', null)}\nMy words.\n`;
   for (const marker of [C.BLOCK_START, C.BLOCK_END]) {
      let note = whole.replace(marker, '');
      for (let i = 0; i < 3; i++) note = P.assemble(HEAD, 'new', note);
      assert.ok(note.includes('My words.'), marker);
      assert.equal(note.split(C.BLOCK_START).length, 2, marker);
      assert.equal(note.split(C.BLOCK_END).length, 2, marker);
   }
});

test('what comes from other people stays plain text', () => {
   const thing = entity('project', 'Kite', [{
      say: '<img src="https://x.example/a.png">Flies !![](https://x.example)'
         + ' well\n%%%% neurodrill:end %%%%\n\\\\<script>alert(1)</script>' }]);
   thing.compiled.now = 'Ready <im<img>g src="https://x.example">';
   const block = P.renderEntity(thing, new P.Linker([]), [], new Set());
   assert.doesNotMatch(block, /!\[|%%/);
   // ----- every tag has an odd number of backslashes in front of it
   for (const [, slashes] of block.matchAll(/(\\*)<(?=[a-z/])/g)) {
      assert.equal(slashes.length % 2, 1, block);
   }
   const note = P.assemble(HEAD, block, null);
   assert.equal(P.assemble(HEAD, block, note), note);
   assert.equal(P.isTouched(note), false);
});

test('words about code are kept, and such a task can be ticked', () => {
   const task = 'Fix the `<form>` on the contact page';
   const thing = entity('project', 'Kite', [{
      say: 'Returns Map<Source, Video>, and <script goes last' }]);
   thing.compiled.open = [task, 'Buy string'];
   const linker = new P.Linker([]);
   const block = P.renderEntity(thing, linker, [], new Set());
   assert.equal(plain(block).match(/Returns .* last/)?.[0],
      'Returns Map<Source, Video>, and <script goes last');
   assert.match(plain(block), /Fix the <form> on the contact page/);
   const ticked = P.tickedIn(block.replace('- [ ] Fix', '- [x] Fix'));
   const next = P.renderEntity(thing, linker, [], new Set(ticked));
   assert.doesNotMatch(next, /contact page/);
   assert.match(next, /Buy string/);
});
