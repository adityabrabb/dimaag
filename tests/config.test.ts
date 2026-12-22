// Source folders may be typed in the ways people really write them.
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import {
   firstConfig, readConfig, realPath, suggested,
} from '../src/core/config';
import {
   findClaude, guarded, pickModel, readJson, whereItGoes,
} from '../src/core/model';
import { ScriptedModel } from './helpers';

test('"~" is the home folder', () => {
   assert.equal(realPath('~/notes'), join(homedir(), 'notes'));
   assert.equal(realPath('~'), homedir());
   assert.equal(realPath('/data/~old'), resolve('/data/~old'));
});

test('a relative folder starts from the vault', () => {
   assert.equal(realPath('../life/chats', '/home/mira/brain'),
      resolve('/home/mira/life/chats'));
   assert.equal(realPath('/elsewhere', '/home/mira/brain'),
      resolve('/elsewhere'));
});

test('a new brain has chosen nothing, and the form only suggests', () => {
   const { sources, model } = firstConfig();
   assert.equal(model, 'off');
   assert.deepEqual(Object.values(sources).flat(), []);
   const offer = suggested();
   // ----- depends on whether Claude Code is on this computer
   assert.ok(['haiku', 'off'].includes(offer.model));
   assert.deepEqual([offer.sources.projects, offer.sources.notes], [[], []]);
});

test('damaged settings choose nothing', () => {
   for (const text of [null, '', '{"model":"haiku","sou', 'null', '[]',
      '{"model":7,"sources":{"chats":"all"},"jobs":"many"}']) {
      assert.deepEqual(readConfig(text), firstConfig(), String(text));
   }
   const { model, jobs, sources } = readConfig(
      '{"model":"haiku","sources":{"notes":["a",3]}}');
   assert.deepEqual([model, jobs, sources.notes, sources.chats],
      ['haiku', 4, ['a'], []]);
});

test('a slip in the model setting never sends text anywhere', () => {
   for (const off of ['off', 'Off', ' off ', '', undefined]) {
      assert.equal(pickModel(off), null);
   }
   for (const slip of ['none', 'llama3.2', 'haiku2', 'ollama']) {
      assert.throws(() => pickModel(slip), /no model called/, slip);
   }
   assert.equal(pickModel('Ollama: llama3.2')?.label, 'Ollama (llama3.2)');
});

test('every question to a model is masked', async () => {
   const model = new ScriptedModel(() => '');
   await guarded(model).ask('', 'the password is q1w2e3r4');
   assert.equal(model.asked[0].prompt, 'the password is [secret removed]');
});

test('says plainly where the text goes', () => {
   assert.equal(whereItGoes('off'), 'Nothing leaves this computer.');
   assert.equal(whereItGoes('ollama:llama3.2'),
      'It stays on this computer.');
   if (findClaude()) assert.match(whereItGoes('haiku'), /Anthropic/);
});

test('reads the JSON in a chatty or a cut-off reply', () => {
   assert.deepEqual(readJson('Sure!\n```json\n[{"n":1}]\n```'), [{ n: 1 }]);
   assert.deepEqual(readJson('[{"n":1},{"n":2},{"n":'), [{ n: 1 }, { n: 2 }]);
   assert.equal(readJson('I cannot do that.'), null);
});
