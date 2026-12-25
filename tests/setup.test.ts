// One command sets everything up, says what it will do first, and does
// nothing without a yes. Runs in a made-up home, with no agent to think.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { parse } from '../src/cli/args';
import { setup } from '../src/cli/setup';

const run = promisify(execFile);
const root = await mkdtemp(join(tmpdir(), 'neurodrill-setup-'));
after(() => rm(root, { recursive: true, force: true }));

const HOME = { USERPROFILE: root, HOME: root, PATH: '',
   APPDATA: join(root, 'roaming'), LOCALAPPDATA: join(root, 'local') };
for (const name of Object.keys(process.env)) {
   if (/^(?:XDG_|CLAUDE|CODEX|COPILOT|GROK|HERMES|NEURODRILL)/.test(name)) {
      Reflect.deleteProperty(process.env, name);
   }
}
Object.assign(process.env, HOME);

/** Write a file in the made-up home. */
async function put(path: string, text: string): Promise<string> {
   const file = join(root, path);
   await mkdir(dirname(file), { recursive: true });
   await writeFile(file, text);
   return file;
}

const said = (message: string): string => JSON.stringify({ type: 'event_msg',
   timestamp: '2026-03-02T09:30:00Z',
   payload: { type: 'user_message', message } });
await put('.codex/sessions/2026/03/02/rollout-1.jsonl',
   `${said('Paint the kite shop red')}\n${said('Thanks')}`);
await put('.cursor/projects/kites/agent-transcripts/1.jsonl', '');
const cursor = await put('.cursor/mcp.json', '{}');
const codex = join(root, '.codex', 'config.toml');

const NOBODY = /^Nobody/;
type Answer = string | number[] | boolean | RegExp;

/** Answer the questions one by one, and keep what was said. */
async function talk(
   answers: Answer[] | null, ...argv: string[]
): Promise<{ vault: string | null; lines: string }> {
   const lines: string[] = [];
   const next = <T extends Answer>(...asked: string[]): Promise<T> => {
      lines.push(...asked);
      return Promise.resolve((answers!.shift()
         ?? assert.fail(asked[0])) as T);
   };
   const vault = await setup(parse(argv), {
      say: (line) => { lines.push(line); },
      person: answers && {
         text: async (question, usual) =>
            await next<string>(question) || usual,
         // ----- its place depends on the models on this computer
         one: async (question, names) => {
            const name = await next<RegExp>(question, ...names);
            return names.findIndex((one) => name.test(one));
         },
         some: (question, names) => next(question, ...names),
         yes: (question) => next(question),
      },
   });
   assert.deepEqual(answers ?? [], [], 'every answer was needed');
   return { vault, lines: lines.join('\n') };
}

test('asks, says what will happen, and stops at a no', async () => {
   const vault = join(root, 'asked');
   const { vault: made, lines } = await talk(
      [vault, [0, 1], NOBODY, '', [0, 1], false]);
   assert.equal(made, null);
   assert.ok(!existsSync(vault) && !existsSync(codex));
   assert.match(lines, /^Codex, 1 file/m);
   assert.match(lines, /Nothing leaves this computer/);
   await assert.rejects(talk(null), /Which vault/);
});

test('chats and agents can be left out one by one', async () => {
   const vault = join(root, 'some');
   const { vault: made } = await talk(
      [vault, [0], NOBODY, '', [1], true]);
   assert.equal(made, vault);
   const { sources, model } = JSON.parse(await readFile(
      join(vault, '.neurodrill', 'config.json'), 'utf8')) as {
      sources: { chats: string[] }; model: string;
   };
   assert.equal(model, 'off');
   assert.deepEqual(sources.chats, [join(root, '.codex', 'sessions')]);
   assert.ok(!existsSync(codex), 'Codex was left out');
   assert.match(await readFile(cursor, 'utf8'), /neurodrill/);
});

test('without a terminal it needs every choice, and a yes', async () => {
   const vault = join(root, 'script');
   await assert.rejects(talk(null, '--vault', vault), /Who should do the/);
   await assert.rejects(talk(null, '--vault', vault, '--model', 'off'),
      /--yes/);
   assert.ok(!existsSync(vault));
   await assert.rejects(talk(null, '--vault', root, '--model', 'off'),
      /folder of its own/);
});

test('offers the brain that is there already', async () => {
   const { vault } = await talk(['', [0], NOBODY, '', [], true]);
   assert.equal(vault, join(root, 'some'));
});

test('the command does all of it', async () => {
   const vault = join(root, 'all');
   const cli = (...args: string[]): Promise<{ stdout: string }> =>
      run(process.execPath, ['--import', 'tsx', resolve('src/cli/main.ts'),
         ...args]);
   const { stdout } = await cli('setup', '--vault', vault, '--model', 'off',
      '--yes');
   assert.match(stdout, /Codex: done/);
   assert.match(stdout, /\d+ pages/);
   const settings = await readFile(codex, 'utf8');
   assert.match(settings, /\[mcp_servers\.neurodrill\]\ncommand = "node"/);
   assert.ok(settings.includes(JSON.stringify(vault)));
   const told = await cli('ask', 'what are my projects');
   assert.match(told.stdout, /^Nothing in the brain/, 'it knows the folder');
   await assert.rejects(cli('ask', 'kites', '--vault', join(root, 'none')),
      /There is no brain in/);
   await assert.rejects(cli('disconnect'), /--yes/);
   assert.match((await cli('disconnect', '--yes')).stdout, /Codex: done/);
   assert.equal(await readFile(codex, 'utf8'), '');
   assert.match((await cli('connect', 'kiro', '--vault', vault, '--yes'))
      .stdout, /Kiro: done/);
});
