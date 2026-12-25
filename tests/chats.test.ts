// Reading Claude Code logs: people in, machinery out.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { readLog } from '../src/core/chats';

const folder = await mkdtemp(join(tmpdir(), 'neurodrill-chats-'));
after(() => rm(folder, { recursive: true, force: true }));

/** Write log records to a file and read them as a chat. */
async function chatOf(name: string, records: object[]): Promise<string> {
   const path = join(folder, `${name}.jsonl`);
   await writeFile(path, `${records.map((r) => JSON.stringify(r))
      .join('\n')}\n{"type":"user","mess`);
   const chats = await readLog({ agent: 'Claude', path, time: 0 });
   return chats.flat().map((c) => `${c.source}\n${c.text}`).join('\n');
}

const at = '2026-03-02T09:30:00.000Z';
const said = (text: string, more: object = {}): object => ({ type: 'user',
   timestamp: at, message: { content: text }, ...more });
const reply = (text: string): object => ({ type: 'assistant', timestamp: at,
   message: { content: [{ type: 'text', text }] } });

test('keeps what the person said and the last line of each reply',
   async () => {
      const text = await chatOf('kite', [
         { type: 'ai-title', aiTitle: 'Kite shop site' },
         said('make the kite shop site'), reply('Looking at files.'),
         { type: 'api-request-blob', timestamp: at,
            data: { role: 'user', content: 'noise' } },
         reply('Done, the site is up.'),
         said('make it red <system-reminder>noise</system-reminder>'),
         reply('It is red now.')]);
      assert.match(text, /^Claude chat: Kite shop site/);
      assert.match(text, /YOU: make the kite shop site/);
      assert.match(text, /AI: Done, the site is up\./);
      assert.doesNotMatch(text, /Looking at files|noise/);
   });

test('masks a password typed into a chat', async () => {
   const text = await chatOf('secret', [said('the password is q1w2e3r4'),
      reply('Noted.'), said('thanks')]);
   assert.doesNotMatch(text, /q1w2e3r4/);
});

test('skips chats that a program held with itself', async () => {
   const robot = { entrypoint: 'sdk-cli' };
   assert.equal(await chatOf('robot', [said('do this', robot),
      reply('Ok.'), said('and this', robot)]), '');
});

test('never leaves half a key where a long message is cut', async () => {
   const key = `gh${'p'}_${'abcdefghij0123456789'.repeat(2)}`;
   for (let words = 100; words < 700; words += 7) {
      const text = await chatOf('long', [said(`${'kite '.repeat(words)}${key}`
         + ' string'.repeat(300)), reply('Ok.'), said('thanks')]);
      assert.doesNotMatch(text, /ghp_|abcdef|456789/, String(words));
   }
});

test('code selected in an editor is not what the person typed', async () => {
   const text = await chatOf('editor', [
      said('<ide_selection>const kite = 1;</ide_selection> make it red',
         { origin: { kind: 'human' } }), reply('Done.'), said('thanks')]);
   assert.match(text, /YOU: make it red/);
   assert.doesNotMatch(text, /const kite/);
});
