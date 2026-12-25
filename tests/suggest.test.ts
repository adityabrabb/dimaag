// The lines under the search box have to follow what is typed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggester } from '../src/cli/suggest';
import { page } from './helpers';

const run = (): Promise<void> => Promise.resolve();
const suggest = suggester(
   [page('Kite shop', '', { last: '2026-01-02' }),
      page('Paper kites', '', { last: '2026-03-04' }),
      page('2026-03-04', '', { kind: 'day', last: '2026-03-04' })],
   ['What did Dev lend me', 'who is Dev', 'what is new?'],
   ['What are my projects?', 'What is new?'],
   { fill: { does: 'read what is new', run }, today: { does: 'due', run } });
const offers = (typed: string): string[] =>
   suggest(typed).map(({ value }) => value);

test('starts with the last questions and some ideas', () => {
   assert.deepEqual(offers(''), ['What did Dev lend me', 'who is Dev',
      'What are my projects?', 'What is new?']);
});

test('completes names, and earlier questions first', () => {
   assert.deepEqual(offers('ki'), ['Kite shop', 'Paper kites']);
   assert.deepEqual(offers('what did I learn about ki'),
      ['what did I learn about Kite shop',
         'what did I learn about Paper kites']);
   assert.deepEqual(offers('how ki'), ['Kite shop', 'Paper kites']);
   assert.deepEqual(offers('what di'), ['What did Dev lend me']);
   assert.deepEqual(offers('2026'), [], 'days are not worth offering');
});

test('lists the commands after a slash', () => {
   assert.deepEqual(offers('/'), ['/fill', '/today']);
   assert.deepEqual(offers('/t'), ['/today']);
});
