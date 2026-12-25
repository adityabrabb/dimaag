// Connecting an agent changes one entry in its settings and nothing else.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { parse as parseJson } from 'jsonc-parser';
import { parse as parseYaml } from 'yaml';
import { make, planConnect, planDisconnect } from '../src/cli/connect';
import { withServer } from '../src/cli/settings';
import { agents, type Agent } from '../src/core/agents';

const root = await mkdtemp(join(tmpdir(), 'neurodrill-connect-'));
after(() => rm(root, { recursive: true, force: true }));

const known = agents(root, {});
const agentOf = (name: string): Agent =>
   known.find((agent) => agent.name === name)!;
const ARGS = ['/opt/neurodrill.mjs', 'mcp', '--vault', '/home/mira/my "brain"'];

/** Add the brain to a settings text of one agent, or take it out again. */
function edit(name: string, before: string, args: string[] | null): string {
   const servers = agentOf(name).servers!;
   return withServer(before, servers.files[0], servers.under,
      args && servers.entry('node', args));
}

test('settings with comments keep them, and every other setting', () => {
   const before = '{\n\t// my model\n\t"model": "kite/red",\n\t"mcp": {\n'
      + '\t\t"shop": { "type": "local", "command": ["shop"] }, // orders\n'
      + '\t},\n}\n';
   const added = edit('OpenCode', before, ARGS);
   for (const line of before.split('\n').slice(0, 4)) {
      assert.ok(added.includes(line), line);
   }
   assert.match(added, /\/\/ orders/);
   const { model, mcp } = parseJson(added) as Record<string, unknown>;
   assert.deepEqual({ model, mcp }, { model: 'kite/red', mcp: {
      shop: { type: 'local', command: ['shop'] },
      neurodrill: { type: 'local', command: ['node', ...ARGS] } } });
   assert.equal(edit('OpenCode', added, ARGS), added, 'twice is once');
   assert.deepEqual(parseJson(edit('OpenCode', added, null)),
      parseJson(before));
});

test('a name with a dot in it is one key, and new files start empty', () => {
   assert.deepEqual(JSON.parse(edit('Amp', '', ARGS)),
      { 'amp.mcpServers': { neurodrill: { command: 'node', args: ARGS } } });
   assert.deepEqual(JSON.parse(edit('OpenClaw', '{"mcp":{}}', ARGS)),
      { mcp: { servers: { neurodrill: { command: 'node', args: ARGS } } } });
});

test('TOML gets one marked block at the end', () => {
   const before = 'model = "kite"\r\n\r\n[mcp_servers.shop]\r\n'
      + 'command = "shop"\r\n';
   const added = edit('Codex', before, ['C:\\n\\drill.mjs', 'mcp']);
   assert.ok(added.startsWith(before));
   assert.match(added, new RegExp('\\[mcp_servers\\.neurodrill\\]\\r\\n'
      + 'command = "node"\\r\\n'
      + 'args = \\["C:\\\\\\\\n\\\\\\\\drill\\.mjs", ?"mcp"\\]\\r\\n'));
   const moved = edit('Codex', added, ARGS);
   assert.equal(moved.match(/neurodrill\]/g)?.length, 1);
   assert.equal(edit('Codex', moved, null), before);
   assert.match(edit('Vibe', '', ARGS), /\[\[mcp_servers\]\]\nname = "neuro/);
});

test('YAML keeps its comments and long lines', () => {
   const long = 'fly '.repeat(60).trim();
   const before = `# my goose\nGOOSE_MODEL: kite\nnote: ${long}\n`
      + 'extensions:\n  shop: # orders\n    type: stdio\n    cmd: shop\n';
   const added = edit('Goose', before, ARGS);
   for (const kept of ['# my goose', '# orders', `note: ${long}\n`]) {
      assert.ok(added.includes(kept), kept);
   }
   const { extensions } = parseYaml(added) as {
      extensions: Record<string, { cmd: string; args: string[] }>;
   };
   assert.deepEqual(extensions.neurodrill.args, ARGS);
   assert.deepEqual(parseYaml(edit('Goose', added, null)),
      parseYaml(before));
   // ----- Continue keeps a list, where the others keep names
   const list = 'name: Mine\nmcpServers:\n  - name: shop\n    command: shop\n';
   const both = parseYaml(edit('Continue', list, ARGS)) as {
      mcpServers: { name: string }[];
   };
   assert.deepEqual(both.mcpServers.map(({ name }) => name),
      ['shop', 'neurodrill']);
   assert.equal(edit('Continue', edit('Continue', list, ARGS), null), list);
});

test('settings that cannot be changed safely are left alone', () => {
   const cases: [string, string, RegExp][] = [
      ['Cursor', '{ "mcpServers": { ', /mistake/],
      ['Cursor', '{ "mcpServers": [] }', /not what I expected/],
      ['Cursor', '[1]', /not what I expected/],
      ['Goose', 'a: [1\nb: 2', /mistake/],
      ['Goose', 'extensions: none\n', /not what I expected/],
      ['Codex', 'mcp_servers = { shop = { command = "shop" } }\n', /by hand/],
      ['Codex', '[mcp_servers.neurodrill]\ncommand = "old"\n', /by hand/],
   ];
   for (const [name, text, why] of cases) {
      assert.throws(() => edit(name, text, ARGS), why, `${name}: ${text}`);
   }
});

test('connects the agents that are here, and disconnects them', async () => {
   const put = async (name: string, text: string): Promise<string> => {
      const [file] = agentOf(name).servers!.files;
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, text);
      return file;
   };
   const cursor = await put('Cursor', '{"mcpServers":{"shop":{"url":"x"}}}');
   const broken = await put('Gemini', '{ oops');
   await mkdir(agentOf('Codex').chats[0].folder, { recursive: true });
   const plan = await planConnect(ARGS, known);
   assert.deepEqual(plan.map(({ agent, why }) => [agent, Boolean(why)]),
      [['Codex', false], ['Gemini', true], ['Cursor', false]]);
   const said: string[] = [];
   const say = (line: string): void => { said.push(line); };
   assert.equal(await make(plan, say), false);
   assert.match(said.join('\n'),
      /^Codex: done\nGemini: left alone, .*mistake.*\nCursor: done$/);
   const codex = agentOf('Codex').servers!.files[0];
   assert.match(await readFile(codex, 'utf8'), /\[mcp_servers\.neurodrill\]/);
   assert.equal(await readFile(broken, 'utf8'), '{ oops');
   const again = await planConnect(ARGS, known);
   assert.deepEqual(again.map(({ done }) => done), [true, false, true]);
   const undo = await planDisconnect(known);
   assert.deepEqual(undo.map(({ agent }) => agent), ['Codex', 'Cursor']);
   assert.equal(await make(undo, say), true);
   assert.deepEqual(JSON.parse(await readFile(cursor, 'utf8')),
      { mcpServers: { shop: { url: 'x' } } });
   assert.ok(!existsSync(agentOf('Kiro').servers!.files[0]));
});

test('an agent asked for by name counts as here', async () => {
   const [plan] = await planConnect(ARGS, known, ['kiro']);
   assert.equal(plan.agent, 'Kiro');
   await assert.rejects(planConnect(ARGS, known, ['kiroo']),
      /I do not know "kiroo"/);
   await assert.rejects(planConnect(ARGS, known, ['pi']), /cannot connect/i);
});
