// Chats of every known agent, in the shape each one really writes them.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { agents, crushFolders } from '../src/core/agents';
import { listLogs, readChats } from '../src/core/chats';
import type { Chunk } from '../src/core/types';

const root = await mkdtemp(join(tmpdir(), 'neurodrill-agents-'));
after(() => rm(root, { recursive: true, force: true }));

const AT = '2026-03-02T09:30:00.000Z';
const SECONDS = Date.parse(AT) / 1000;
const known = agents(root, {});
const sqlite = process.getBuiltinModule?.('node:sqlite');

/** The folder where one agent keeps its chats, in a made-up home. */
const homeOf = (name: string): string =>
   known.find((agent) => agent.name === name)!.chats[0].folder;

/** Write a file and the folders above it. */
async function put(path: string, text: string): Promise<void> {
   await mkdir(dirname(path), { recursive: true });
   await writeFile(path, text);
}

const lines = (...records: object[]): string =>
   records.map((record) => JSON.stringify(record)).join('\n');
const nothing = (): void => undefined;
const say = (chunks: Chunk[]): string =>
   chunks.map((chunk) => `${chunk.source}\n${chunk.text}`).join('\n');

/** Read what one agent said, and check the kite shop came through. */
async function check(name: string, file: string, text: string): Promise<void> {
   const folder = homeOf(name);
   await put(join(folder, file), text);
   const { chunks, chats, unread } = await readChats([folder], nothing,
      known);
   const found = say(chunks);
   assert.deepEqual([chats, unread], [1, []], `${name}\n${found}`);
   assert.match(found, new RegExp(`^${name} chat: `));
   assert.match(found, /# 2026-03-02/, name);
   assert.match(found, /YOU: make the kite shop site\n/, name);
   assert.match(found, /AI: Done, the site is up\./, name);
   assert.match(found, /YOU: make it red$/m, name);
   assert.doesNotMatch(found, /noise/, name);
}

const text = (words: string): object[] => [{ type: 'text', text: words }];
const FIRST = 'make the kite shop site';
const DONE = 'Done, the site is up.';
const LAST = 'make it red';

test('Codex', () => {
   const event = (payload: object): object =>
      ({ timestamp: AT, type: 'event_msg', payload });
   const item = (type: string, words: string): object =>
      event({ type: 'item_completed', item: { type,
         content: [{ type: type === 'UserMessage' ? 'text' : 'Text',
            text: words }] } });
   return check('Codex', '2026/03/02/rollout-1.jsonl', lines(
      { timestamp: AT, type: 'session_meta',
         payload: { cwd: '/code/kites', originator: 'codex-tui' } },
      { timestamp: AT, type: 'response_item', payload: { type: 'message',
         role: 'user', content: [{ type: 'input_text', text: 'noise' }] } },
      item('UserMessage', FIRST), item('AgentMessage', 'noise'),
      item('AgentMessage', DONE),
      // ----- the way older versions wrote it
      event({ type: 'user_message', message: LAST })));
});

test('Gemini', async () => {
   const said = (id: string, type: string, content: unknown): object =>
      ({ id, timestamp: AT, type, content });
   await check('Gemini', 'a1b2/chats/session-1.json', JSON.stringify({
      sessionId: '1', messages: [
         said('0', 'user',
            [{ text: '<session_context>noise</session_context>' }]),
         said('1', 'user', [{ text: FIRST }]), said('2', 'gemini', DONE),
         said('3', 'user', `${LAST}\n--- Content from referenced files ---\n`
            + 'noise')] }));
   await rm(join(homeOf('Gemini'), 'a1b2/chats/session-1.json'));
   // ----- newer versions write a line for every change to a message
   await check('Gemini', 'kites/chats/session-2.jsonl', lines(
      { sessionId: '2', kind: 'main', startTime: AT },
      said('1', 'user', [{ text: FIRST }]), said('2', 'gemini', 'noise'),
      said('2', 'gemini', DONE), { $set: { lastUpdated: AT } },
      said('3', 'user', [{ text: LAST }])));
});

test('Qwen', () => {
   const said = (type: string, role: string, ...parts: object[]): object =>
      ({ type, timestamp: AT, cwd: '/code/kites', message: { role, parts } });
   return check('Qwen', 'kites/chats/1.jsonl', lines(
      said('user', 'user', { text: FIRST }),
      said('assistant', 'model', { text: 'noise', thought: true },
         { text: DONE }),
      { ...said('user', 'user', { text: 'noise' }), subtype: 'cron' },
      said('user', 'user', { text: LAST })));
});

test('Copilot', () => {
   const event = (type: string, data: object): object =>
      ({ type, timestamp: AT, data });
   return check('Copilot', '1/events.jsonl', lines(
      event('session.start', { context: { cwd: '/code/kites' } }),
      event('user.message', { content: FIRST }),
      event('assistant.message', { content: DONE }),
      event('user.message', { content: 'noise', source: 'skill-git' }),
      event('user.message', { content: 'noise', agentAuthored: true }),
      event('user.message', { content: LAST })));
});

test('Pi, Oh My Pi, OpenClaw and Droid', async () => {
   const said = (role: string, words: string, more: object = {}): object =>
      ({ type: 'message', timestamp: AT,
         message: { role, content: text(words), ...more } });
   const chat = (start: object): string => lines(start, said('user', FIRST),
      said('assistant', DONE), said('toolResult', 'noise'),
      said('user', 'noise', { visibility: 'llm_only' }),
      said('user', `<system-reminder>noise</system-reminder>${LAST}`));
   const start = { type: 'session', cwd: '/code/kites' };
   await check('Pi', 'kites/1.jsonl', chat(start));
   await check('Oh My Pi', 'kites/1.jsonl', chat(start));
   await check('OpenClaw', 'main/sessions/1.jsonl', chat(start));
   await check('Droid', 'kites/1.jsonl', chat({ type: 'session_start',
      title: 'Kites', cwd: '/code/kites' }));
});

test('Kimi', async () => {
   const old = (type: string, payload: object): object =>
      ({ timestamp: SECONDS, message: { type, payload } });
   await check('Kimi', 'kites/1/wire.jsonl', lines(
      { type: 'metadata' }, old('TurnBegin', { user_input: FIRST }),
      old('ContentPart', { type: 'think', think: 'noise' }),
      old('ContentPart', { type: 'text', text: DONE }),
      old('TurnBegin', { user_input: text(LAST) })));
   await rm(join(homeOf('Kimi'), 'kites/1/wire.jsonl'));
   const time = SECONDS * 1000;
   const file = join(root, '.kimi-code/sessions/kites/1/agents/main');
   await put(join(file, 'wire.jsonl'), lines(
      { type: 'turn.prompt', time, input: text(FIRST) },
      { type: 'context.append_loop_event', time, event: {
         type: 'content.part', part: { type: 'text', text: DONE } } },
      { type: 'turn.steer', time, input: text(LAST) }));
   const { chunks } = await readChats([join(root, '.kimi-code')], nothing,
      known);
   assert.match(say(chunks), /^Kimi chat: [\s\S]*AI: Done[\s\S]*YOU: make it/);
});

test('Kiro', async () => {
   const said = (kind: string, words: string): object => ({ kind,
      data: { timestamp: SECONDS, content: [{ kind: 'text', data: words }] } });
   await check('Kiro', 'cli/1.jsonl', lines(said('Prompt', FIRST),
      said('AssistantMessage', DONE), said('ToolResults', 'noise'),
      said('Prompt', LAST)));
});

test('agents that write plain roles', async () => {
   const time = new Date(AT);
   const chat = [{ role: 'system', content: 'noise' },
      { role: 'user', content: FIRST }, { role: 'assistant', content: DONE },
      { role: 'user', content: LAST }];
   const dated = chat.map((line) => ({ ...line, ts: time.getTime() }));
   await check('Cline', '1/1.messages.json',
      JSON.stringify({ messages: dated.map((line) => ({ ...line,
         content: text(line.role === 'user' ? '<user_input mode="act">'
            + `${line.content}</user_input>` : line.content) })) }));
   await check('Vibe', '1/messages.jsonl', lines(...chat.map((line) =>
      ({ ...line, timestamp: AT })),
      { role: 'user', content: 'noise', injected: true }));
   await check('Grok', 'kites/1/chat_history.jsonl', lines(
      ...chat.map(({ role, content }) => ({ type: role, timestamp: AT,
         content: role === 'user' ? text(`<user_query>\n${content}\n`
            + '</user_query>') : content })),
      { type: 'user', content: 'noise', synthetic_reason: 'reminder' }));
   await check('Amp', 'T-1.json', JSON.stringify({ title: 'Kites',
      messages: chat.map((line) => ({ role: line.role,
         content: text(line.content), timestamp: AT })) }));
   await check('Continue', '1.json', JSON.stringify({ title: 'Kites',
      workspaceDirectory: 'file:///code/kites',
      history: chat.map((message) => ({ message, timestamp: AT })) }));
   await check('iFlow', 'kites/session-1.jsonl', lines(...chat.map((line) =>
      ({ type: line.role, timestamp: AT, message: line }))));
});

test('Cursor leaves out the time, so the file tells the day', async () => {
   const folder = homeOf('Cursor');
   const said = (role: string, words: string): object =>
      ({ role, message: { content: text(words) } });
   await put(join(folder, 'kites/agent-transcripts/1/1.jsonl'), lines(
      said('user', `<user_query>\n${FIRST}\n</user_query>`),
      said('assistant', DONE), said('user', LAST)));
   const { chunks } = await readChats([folder], nothing, known);
   assert.match(say(chunks), new RegExp('^Cursor chat: make the kite shop '
      + 'site\n\n# \\d{4}-\\d\\d-\\d\\d\nYOU: make the kite shop site\n'));
});

test('Aider keeps one file in each project', async () => {
   const folder = join(root, 'code');
   await put(join(folder, 'kites', '.aider.chat.history.md'), [
      '', '# aider chat started at 2026-03-02 09:30:00', '',
      '> Aider v0.90 noise', '', `#### ${FIRST}  `, '', 'Looking.', DONE,
      '', '> Applied edit to noise', '', '#### make it  ', '#### red  ', '',
      'It is red.', '', '# aider chat started at 2026-03-05 09:30:00', '',
      '#### thanks  ', ''].join('\n'));
   const { chunks, chats } = await readChats([folder], nothing, known);
   assert.equal(chats, 1, 'one line is not a chat');
   assert.match(say(chunks), new RegExp('^Aider chat: make the kite shop site'
      + '\n\n# 2026-03-02\nYOU: make the kite shop site\nAI: [\\s\\S]*'
      + 'YOU: make it\nred\nAI: It is red\\.$'));
   assert.doesNotMatch(say(chunks), /noise/);
});

/** Fill a database with statements, if this Node can. */
async function database(path: string, ...statements: string[]): Promise<void> {
   await mkdir(dirname(path), { recursive: true });
   const db = new sqlite.DatabaseSync(path);
   for (const statement of statements) db.exec(statement);
   db.close();
}

/** Every value of a row as SQL text. */
const row = (...values: unknown[]): string => `(${values.map((value) =>
   value === null ? 'NULL' : typeof value === 'number' ? value
      : `'${(typeof value === 'string' ? value : JSON.stringify(value))
         .replace(/'/g, "''")}'`).join(', ')})`;

test('agents that keep a database', { skip: !sqlite }, async () => {
   const time = SECONDS * 1000;
   const file = join(homeOf('OpenCode'), 'opencode.db');
   const sessions = `VALUES ${row('a', null, '/code/kites', 'Kites')},
      ${row('b', 'a', '/code/kites', 'noise')},
      ${row('c', null, '/tmp/neurodrill-empty', 'noise')}`;
   const old = `CREATE TABLE session (id, parent_id, directory, title);
      CREATE TABLE message (id, session_id, time_created, data);
      CREATE TABLE part (id, message_id, data);
      INSERT INTO session ${sessions}`;
   await database(file, old, `INSERT INTO message VALUES
      ${row('1', 'a', time, { role: 'user' })},
      ${row('2', 'a', time + 1, { role: 'assistant' })},
      ${row('3', 'a', time + 2, { role: 'user' })}`,
   `INSERT INTO part VALUES ${row('1', '1', text(FIRST)[0])},
      ${row('2', '1', { type: 'text', text: 'noise', synthetic: true })},
      ${row('3', '2', { type: 'reasoning', text: 'noise' })},
      ${row('4', '2', text(DONE)[0])}, ${row('5', '3', text(LAST)[0])}`);
   const reads = async (name: string): Promise<void> => {
      const { chunks, chats, unread } = await readChats([homeOf(name)],
         nothing, known);
      assert.deepEqual([chats, unread], [1, []], name);
      assert.match(say(chunks), new RegExp(`^${name} chat: [\\s\\S]*`
         + '# 2026-03-02\\nYOU: make the kite shop site\\nAI: Done, the '
         + 'site is up\\.\\nYOU: make it red$'));
   };
   await reads('OpenCode');
   // ----- version 2 copies every chat to new tables and keeps the old ones
   await database(file, `CREATE TABLE session_v2 (id, parent_id, directory,
      title); INSERT INTO session_v2 ${sessions};
      CREATE TABLE session_message (id, session_id, type, time_created, data);
      INSERT INTO session_message VALUES
      ${row('1', 'a', 'user', time, { text: FIRST })},
      ${row('2', 'a', 'assistant', time + 1, { content: text(DONE) })},
      ${row('3', 'a', 'synthetic', time + 1, { text: 'noise' })},
      ${row('4', 'a', 'user', time + 2, { text: LAST })},
      ${row('5', 'b', 'user', time, { text: 'noise' })},
      ${row('6', 'c', 'user', time, { text: 'noise' })},
      ${row('7', 'c', 'user', time, { text: 'noise' })}`);
   await reads('OpenCode');
   // ----- 2.4 moves what the AI said to a table of its own
   await database(file, `CREATE TABLE session_part (message_id, ordinal, data);
      INSERT INTO session_part VALUES ${row('2', 0, text(DONE)[0])};
      UPDATE session_message SET data = '{"content":[]}' WHERE id = '2'`);
   await reads('OpenCode');
   await database(join(homeOf('Goose'), 'sessions.db'),
      `CREATE TABLE sessions (id, description, working_dir, session_type);
      INSERT INTO sessions VALUES ${row('a', '', '/code/kites', 'user')},
         ${row('b', '', '/code/kites', 'sub_agent')};
      CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id, role,
         content_json, created_timestamp, metadata_json);
      INSERT INTO messages VALUES
      ${row(1, 'a', 'user', text(FIRST), SECONDS, '{}')},
      ${row(2, 'a', 'user', text('noise'), SECONDS, { userVisible: false })},
      ${row(3, 'a', 'assistant', text(DONE), SECONDS, '{}')},
      ${row(4, 'a', 'user', text(LAST), SECONDS, '{}')},
      ${row(5, 'b', 'user', text('noise'), SECONDS, '{}')}`);
   await reads('Goose');
   await database(join(homeOf('Hermes'), 'state.db'),
      `CREATE TABLE sessions (id, source, title);
      INSERT INTO sessions VALUES ${row('a', 'cli', 'Kites')},
         ${row('b', 'cron', 'noise')};
      CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id, role,
         content, timestamp); INSERT INTO messages VALUES
      ${row(1, 'a', 'user', FIRST, SECONDS)},
      ${row(2, 'a', 'assistant', DONE, SECONDS)},
      ${row(3, 'a', 'user', LAST, SECONDS)},
      ${row(4, 'b', 'user', 'noise', SECONDS)}`);
   await reads('Hermes');
});

test('Crush keeps a database in each project', { skip: !sqlite }, async () => {
   const data = join(root, 'crush');
   const project = join(root, 'code', 'spars', '.crush');
   await put(join(data, 'projects.json'), JSON.stringify({ projects: [
      { path: join(root, 'code', 'spars'), data_dir: project }, 7] }));
   assert.deepEqual(crushFolders(data), [project]);
   assert.deepEqual(crushFolders(join(root, 'nowhere')), []);
   const part = (words: string): object[] =>
      [{ type: 'text', data: { text: words } }];
   await database(join(project, 'crush.db'),
      `CREATE TABLE sessions (id, parent_session_id, title);
      INSERT INTO sessions VALUES ${row('a', null, 'Spars')};
      CREATE TABLE messages (id, session_id, role, parts, created_at);
      INSERT INTO messages VALUES
      ${row('1', 'a', 'user', part(FIRST), SECONDS)},
      ${row('2', 'a', 'assistant', part(DONE), SECONDS)},
      ${row('3', 'a', 'user', part(LAST), SECONDS)}`);
   const { chunks } = await readChats([project], nothing,
      agents(root, { XDG_DATA_HOME: root, LOCALAPPDATA: root }));
   assert.match(say(chunks), /^Crush chat: Spars[\s\S]*AI: Done, the site is/);
});

test('a database that cannot be read is reported, not skipped',
   { skip: !sqlite }, async () => {
      const home = join(root, 'broken');
      await put(join(home, '.local/share/opencode/opencode.db'), 'broken');
      const { chats, unread } = await readChats([home], nothing,
         agents(home, {}));
      assert.equal(chats, 0);
      assert.match(unread.join(), /^Cannot read the OpenCode chats in open/);
   });

test('a folder of no known agent still tells whose chats they are',
   async () => {
      const said = (type: string, content: string): object =>
         ({ type, timestamp: AT, message: { content } });
      const file = join(root, 'copied', 'kites', '1.jsonl');
      await put(file, lines(said('user', FIRST), said('assistant', DONE),
         said('user', LAST)));
      const folder = join(root, 'copied');
      const claude = await readChats([folder], nothing, known);
      assert.match(say(claude.chunks), /^Claude chat: make the kite shop/);
      await put(file, lines(...[FIRST, LAST].map((content) =>
         ({ role: 'user', content, timestamp: AT }))));
      const other = await readChats([folder], nothing, known);
      assert.match(say(other.chunks), /^AI chat: make the kite shop/);
   });

test('programs talking to an agent are not the person', async () => {
   const folder = homeOf('Codex');
   const file = join(folder, '2026/03/03/rollout-2.jsonl');
   for (const payload of [{ originator: 'codex_exec' },
      { originator: 'codex-tui', source: { subagent: 'review' } },
      { cwd: '/tmp/neurodrill-empty' }]) {
      await put(file, lines({ type: 'session_meta', payload },
         ...[FIRST, LAST].map((message) => ({ timestamp: AT,
            type: 'event_msg', payload: { type: 'user_message', message } }))));
      const { chats } = await readChats([folder], nothing, known);
      assert.equal(chats, 1, JSON.stringify(payload));
   }
});

test('a folder above, or inside, a known one still finds the chats',
   async () => {
      const day = join(homeOf('Codex'), '2026', '03', '02');
      for (const folder of [day, join(root, '.codex'), root]) {
         const logs = await listLogs([folder], known);
         assert.ok(logs.some((log) => log.agent === 'Codex'
            && log.path === join(day, 'rollout-1.jsonl')), folder);
      }
      const twice = await listLogs([day, homeOf('Codex')],
         known);
      assert.equal(new Set(twice.map((log) => log.path)).size, twice.length);
   });
