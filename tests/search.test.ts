// Asking has to work with no model and no network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ask, look } from '../src/core/ask';
import { describeGraph } from '../src/core/graph';
import { findLeads } from '../src/core/links';
import { toPage } from '../src/core/pages';
import { Index } from '../src/core/search';
import { page, ScriptedModel } from './helpers';

const PAGES = [
   page('Monsoon kites', 'Wet paper tears. Use ripstop nylon in July. '
      + 'Rohan sells it by the metre.'),
   page('Shop sign', 'Paint the sign by hand in two colours.'),
   page('Tax', 'The filing date moved to the last week of the month.'),
];

test('finds the note and quotes the sentence that fits', () => {
   const [hit] = new Index(PAGES).find('which nylon should I use');
   assert.equal(hit.page.title, 'Monsoon kites');
   assert.equal(hit.quote, 'Use ripstop nylon in July.');
});

test('says so when nothing matches', async () => {
   const answer = await ask(PAGES, 'quantum zebra', null);
   assert.equal(answer.hits.length, 0);
   assert.match(answer.text, /^Nothing/);
});

/** What somebody who writes C++ might have in their brain. */
const CODER = [
   page('Free memory once', 'In C++ a double delete crashed the parser.',
      { kind: 'lesson', last: '2026-12-02' }),
   page('Pin versions', 'A new compiler broke everything.',
      { kind: 'lesson', last: '2026-12-20' }),
   page('Ask before deploying', 'The demo went down on a Friday.',
      { kind: 'lesson', last: '2026-11-04' }),
   page('Parser', 'Reads kite plans.',
      { kind: 'project', last: '2026-12-22' }),
   page('Kite shop', 'Sells kites with a Node.js server.',
      { kind: 'project', last: '2026-10-01' }),
   page('Name things well', 'One project had two names.',
      { kind: 'lesson', last: '2026-09-01' }),
   page('CMake', 'Compiles C++ code for the project, but not C#.',
      { kind: 'tool', last: '2026-12-21' }),
];
/** The titles that a question finds, best first. */
const found = (question: string): string[] =>
   new Index(CODER).find(question, 6, '2026-12-25').map((h) => h.page.title);

test('a language whose name has symbols can be asked about', () => {
   assert.equal(found('what did i learn about c++ ')[0], 'Free memory once');
   assert.deepEqual(found('c#'), ['CMake']);
});

test('what kind of note is wanted counts, and so does the newest', () => {
   assert.deepEqual(found('what did i learn last '),
      ['Pin versions', 'Free memory once', 'Ask before deploying',
         'Name things well']);
   assert.deepEqual(found('What are my projects?'), ['Parser', 'Kite shop']);
   assert.equal(found('the last thing I learned about C++')[0],
      'Free memory once');
   assert.equal(found('what is the latest?')[0], 'Parser');
   assert.deepEqual(found('what did I learn about zebras'), []);
});

test('other forms of a word are found too', () => {
   assert.deepEqual(found('node'), ['Kite shop']);
   assert.deepEqual(found('deployed'), ['Ask before deploying']);
   assert.deepEqual(found('compiling'), ['CMake']);
});

test('a slip of the finger is put right, and said', () => {
   const meant = (question: string): string => look(CODER, question).meant;
   assert.equal(meant('waht did i lern about the parsr'),
      'what did i learn about the parser');
   assert.equal(meant('compiller'), 'compiler');
   assert.equal(look(CODER, 'kiet shpo').hits[0].page.title, 'Kite shop');
   assert.equal(meant('c make'), 'cmake');
});

test('a word that is only new is left alone', () => {
   for (const question of ['What did I learn about Rust?', 'C++ and kites',
      'swift', 'zebra crossing', 'नमस्ते']) {
      assert.equal(look([...CODER, page('Shift', 'You must trust the shift.')],
         question).meant, question);
   }
});

test('a name written as one word is found by its parts', () => {
   const [hit] = look([...CODER, page('RainyKites', 'Tap the tag.')],
      'the rainy app').hits;
   assert.equal(hit.page.title, 'RainyKites');
});

test('a model also sees what else there is, even with no match', async () => {
   const model = new ScriptedModel(() => 'You have two projects.');
   const answer = await ask(CODER, 'how much is there?', model,
      [{ date: '2999-01-02', what: 'Kite fair', page: 'Fair' },
         { date: '2001-01-02', what: 'Old fair', page: 'Fair' }]);
   assert.equal(answer.written, true);
   const [{ prompt }] = model.asked;
   assert.match(prompt, /Projects \(2\): Parser, Kite shop/);
   assert.match(prompt, /2999-01-02 Kite fair/);
   assert.doesNotMatch(prompt, /Old fair/);
   await ask([], 'how much is there?', model);
   assert.equal(model.asked.length, 1, 'an empty brain needs no model');
});

test('falls back to quotes when the model fails', async () => {
   const broken = new ScriptedModel(() => { throw new Error('offline'); });
   const answer = await ask(PAGES, 'ripstop nylon', broken);
   assert.equal(answer.written, false);
   assert.match(answer.text, /ripstop/);
});

test('matches two notes that share rare words, with both quotes', () => {
   const filler = Array.from({ length: 12 }, (_, i) =>
      page(`Note ${i}`, `Plain sentence number ${i} about nothing.`));
   const leads = findLeads([...filler,
      page('Saved reel', 'Bamboo spars bend evenly when soaked in linseed '
         + 'oil overnight before the glue goes on.'),
      page('Kite plan', 'The bamboo spars crack on launch, and linseed oil '
         + 'or new glue may fix the bend.')]);
   assert.equal(leads[0]?.a, 'Saved reel');
   assert.equal(leads[0]?.b, 'Kite plan');
   assert.match(leads[0].quoteB, /spars crack/);
});

test('describes a code graph in one sentence', () => {
   const nodes = Array.from({ length: 10 }, (_, i) => ({ id: `n${i}`,
      label: i ? `part${i}()` : 'LoomEngine', source_file: `f${i % 3}.ts`,
      community: i % 2 }));
   const links = nodes.slice(1).map((n) => ({ source: 'n0',
      target: n.id }));
   const say = describeGraph({ nodes, links });
   assert.match(say ?? '', /10 parts in 2 groups across 3 files/);
   assert.match(say ?? '', /hangs off LoomEngine/);
   assert.equal(describeGraph({ nodes: nodes.slice(0, 2) }), null);
});

test('a key in a note reaches neither an answer nor a match', async () => {
   const key = `gh${'p'}_${'abcdefghij0123456789'.repeat(2)}`;
   const notes = ['One', 'Two'].map((name) => toPage(`Projects/${name}.md`,
      `The quill dome laptop has DB_PASSWORD="mango-44" and ${key}.\n`)!);
   const model = new ScriptedModel(() => 'ok');
   await ask(notes, 'quill dome laptop', model,
      [{ date: '2999-01-02', what: `Renew ${key}`, page: 'One' }]);
   const seen = JSON.stringify([model.asked, findLeads(notes)]);
   assert.doesNotMatch(seen, /mango|abcdefghij|secret, removed/);
});
