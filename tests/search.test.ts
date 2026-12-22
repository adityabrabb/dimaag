// Asking has to work with no model and no network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ask } from '../src/core/ask';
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
   await ask(notes, 'quill dome laptop', model);
   const seen = JSON.stringify([model.asked, findLeads(notes)]);
   assert.doesNotMatch(seen, /mango|abcdefghij|secret, removed/);
});
