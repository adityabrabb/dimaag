// The AI agents Neurodrill knows: where each one keeps its chats, and where
// it lists the MCP servers it may use. A new agent is one more row.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** A folder, and which files below it are chats. "*" is any name. */
export interface Logs {
   folder: string;
   files: string[];
}

/** Where an agent lists its MCP servers, and how it writes one down. */
export interface Servers {
   /** The settings file. Of several, the first that exists is the one. */
   files: string[];
   /**
    * The keys that lead to the servers, with "/" between them and "[]" at
    * the end of a list. Of several, the first that is in the file counts,
    * or else the last.
    */
   under: string[];
   entry: (program: string, args: string[]) => object;
   /** The commands of an agent that has to change the file itself. */
   commands?: { add: (entry: object) => string[]; remove: string[] };
}

/** One agent. The name is also shown as the source of a fact. */
export interface Agent {
   name: string;
   chats: Logs[];
   servers?: Servers;
}

/** The way most agents write a server down. */
const plain: Servers['entry'] = (command, args) => ({ command, args });

/** Where Codex keeps its settings and its chats. */
export function codexFolder(
   home = homedir(), env: NodeJS.ProcessEnv = process.env,
): string {
   return env.CODEX_HOME ?? join(home, '.codex');
}

/** Crush has a database in every project, and one list of the projects. */
export function crushFolders(data: string): string[] {
   try {
      const { projects } = JSON.parse(readFileSync(
         join(data, 'projects.json'), 'utf8')) as {
         projects: { data_dir?: unknown }[];
      };
      return projects.map((project) => project.data_dir)
         .filter((path): path is string => typeof path === 'string');
   } catch {
      return []; // ----- no Crush here
   }
}

/** Every known agent, with full paths for one person's computer. */
export function agents(
   home = homedir(), env: NodeJS.ProcessEnv = process.env,
): Agent[] {
   const at = (...path: string[]): string => join(home, ...path);
   const data = env.XDG_DATA_HOME ?? at('.local', 'share');
   const settings = env.XDG_CONFIG_HOME ?? at('.config');
   const windows = process.platform === 'win32';
   const local = windows
      ? env.LOCALAPPDATA ?? at('AppData', 'Local') : data;
   const goose = join(env.APPDATA ?? at('AppData', 'Roaming'), 'Block',
      'goose');
   const hermes = env.HERMES_HOME
      ?? (windows ? join(local, 'hermes') : at('.hermes'));
   const codex = codexFolder(home, env);
   const copilot = env.COPILOT_HOME ?? at('.copilot');
   return [
      { name: 'Claude',
         chats: [{ folder: join(env.CLAUDE_CONFIG_DIR ?? at('.claude'),
            'projects'), files: ['*/*.jsonl'] }],
         // ----- Claude writes to this file all the time, so it is asked to
         // ----- make the change itself
         servers: { files: [join(env.CLAUDE_CONFIG_DIR ?? home,
            '.claude.json')], under: ['mcpServers'],
         entry: (command, args) =>
            ({ type: 'stdio', command, args, env: {} }),
         commands: {
            add: (entry) => ['mcp', 'add-json', '--scope', 'user',
               'neurodrill', JSON.stringify(entry)],
            remove: ['mcp', 'remove', '--scope', 'user', 'neurodrill'],
         } } },
      { name: 'Codex',
         chats: [{ folder: join(codex, 'sessions'),
            files: ['*/*/*/rollout-*.jsonl'] },
         { folder: join(codex, 'archived_sessions'),
            files: ['rollout-*.jsonl'] }],
         servers: { files: [join(codex, 'config.toml')],
            under: ['mcp_servers'], entry: plain } },
      { name: 'OpenCode',
         chats: [{ folder: join(data, 'opencode'), files: ['opencode*.db'] }],
         servers: { files: ['opencode.jsonc', 'opencode.json', 'config.json']
            .map((file) => join(settings, 'opencode', file)),
         under: ['mcp/servers', 'mcp'], entry: (program, args) =>
            ({ type: 'local', command: [program, ...args] }) } },
      { name: 'Kilo',
         chats: [{ folder: join(data, 'kilo'), files: ['kilo*.db'] }],
         servers: { files: ['kilo.jsonc', 'kilo.json']
            .map((file) => join(settings, 'kilo', file)), under: ['mcp'],
         entry: (program, args) =>
            ({ type: 'local', command: [program, ...args] }) } },
      { name: 'Gemini',
         chats: [{ folder: at('.gemini', 'tmp'),
            files: ['*/chats/session-*.json', '*/chats/session-*.jsonl'] }],
         servers: { files: [at('.gemini', 'settings.json')],
            under: ['mcpServers'], entry: plain } },
      { name: 'Antigravity', chats: [],
         servers: { files: [at('.gemini', 'config', 'mcp_config.json')],
            under: ['mcpServers'], entry: plain } },
      { name: 'Qwen',
         chats: [{ folder: at('.qwen', 'projects'),
            files: ['*/chats/*.jsonl'] }],
         servers: { files: [at('.qwen', 'settings.json')],
            under: ['mcpServers'], entry: plain } },
      { name: 'iFlow',
         chats: [{ folder: at('.iflow', 'projects'), files: ['*/*.jsonl'] }],
         servers: { files: [at('.iflow', 'settings.json')],
            under: ['mcpServers'], entry: plain } },
      { name: 'Copilot',
         chats: [{ folder: join(copilot, 'session-state'),
            files: ['*/events.jsonl', '*.jsonl'] }],
         servers: { files: [join(copilot, 'mcp-config.json')],
            under: ['mcpServers'], entry: (command, args) =>
               ({ type: 'local', command, args, tools: ['*'] }) } },
      { name: 'Cursor',
         chats: [{ folder: at('.cursor', 'projects'),
            files: ['*/agent-transcripts/*.jsonl',
               '*/agent-transcripts/*/*.jsonl'] }],
         servers: { files: [at('.cursor', 'mcp.json')],
            under: ['mcpServers'], entry: plain } },
      { name: 'Goose',
         chats: [{ files: ['sessions.db'], folder: windows
            ? join(goose, 'data', 'sessions')
            : join(data, 'goose', 'sessions') }],
         servers: { files: [windows ? join(goose, 'config', 'config.yaml')
            : join(settings, 'goose', 'config.yaml')], under: ['extensions'],
         entry: (cmd, args) => ({ name: 'neurodrill', type: 'stdio', cmd,
            args, enabled: true, envs: {}, timeout: 300 }) } },
      { name: 'Crush',
         chats: crushFolders(join(local, 'crush'))
            .map((folder) => ({ folder, files: ['crush.db'] })),
         servers: { files: [join(settings, 'crush', 'crush.json')],
            under: ['mcp'], entry: (command, args) =>
               ({ type: 'stdio', command, args }) } },
      { name: 'Cline',
         chats: [{ folder: at('.cline', 'data', 'sessions'),
            files: ['*/*.messages.json'] }],
         servers: { files: [at('.cline', 'data', 'settings',
            'cline_mcp_settings.json')],
         under: ['mcpServers'], entry: plain } },
      { name: 'Droid',
         chats: [{ folder: at('.factory', 'sessions'),
            files: ['*/*.jsonl'] }],
         servers: { files: [at('.factory', 'mcp.json')], under: ['mcpServers'],
            entry: (command, args) => ({ type: 'stdio', command, args }) } },
      { name: 'Amp',
         chats: [{ folder: join(data, 'amp', 'threads'),
            files: ['T-*.json'] }],
         servers: { files: [join(settings, 'amp', 'settings.json')],
            under: ['amp.mcpServers'], entry: plain } },
      { name: 'Continue',
         chats: [{ folder: at('.continue', 'sessions'), files: ['*.json'] }],
         servers: { files: [at('.continue', 'config.yaml')],
            under: ['mcpServers[]'], entry: (command, args) =>
               ({ name: 'neurodrill', command, args }) } },
      { name: 'Kimi',
         chats: [{ folder: at('.kimi', 'sessions'),
            files: ['*/*/wire.jsonl'] },
         { folder: at('.kimi-code', 'sessions'),
            files: ['*/*/agents/main/wire.jsonl'] }],
         servers: { files: [at('.kimi-code', 'mcp.json'),
            at('.kimi', 'mcp.json')], under: ['mcpServers'], entry: plain } },
      { name: 'Kiro',
         chats: [{ folder: at('.kiro', 'sessions'),
            files: ['cli/*.jsonl', 'sess_*/messages.jsonl',
               '*/sess_*/messages.jsonl'] }],
         servers: { files: [at('.kiro', 'settings', 'mcp.json')],
            under: ['mcpServers'], entry: plain } },
      { name: 'Grok',
         chats: [{ folder: join(env.GROK_HOME ?? at('.grok'), 'sessions'),
            files: ['*/*/chat_history.jsonl'] }],
         servers: { files: [join(env.GROK_HOME ?? at('.grok'),
            'config.toml')], under: ['mcp_servers'], entry: plain } },
      { name: 'Vibe',
         chats: [{ folder: at('.vibe', 'logs', 'session'),
            files: ['*/messages.jsonl'] }],
         servers: { files: [at('.vibe', 'config.toml')],
            under: ['mcp_servers[]'], entry: (command, args) =>
               ({ name: 'neurodrill', transport: 'stdio', command, args }) } },
      { name: 'Hermes',
         chats: [{ folder: hermes, files: ['state.db'] }],
         servers: { files: [join(hermes, 'config.yaml')],
            under: ['mcp_servers'], entry: plain } },
      { name: 'OpenClaw',
         chats: [{ folder: at('.openclaw', 'agents'),
            files: ['*/sessions/*.jsonl'] }],
         servers: { files: [at('.openclaw', 'openclaw.json')],
            under: ['mcp/servers'], entry: plain } },
      { name: 'Pi', chats: [{ folder: at('.pi', 'agent', 'sessions'),
         files: ['*/*.jsonl'] }] },
      { name: 'Oh My Pi', chats: [{ folder: at('.omp', 'agent', 'sessions'),
         files: ['*/*.jsonl'] }] },
   ];
}

/**
 * Chats found in any other folder: logs in it or one folder down, and the
 * history that Aider leaves in each project.
 */
export const ELSEWHERE: { name: string | null; files: string[] }[] = [
   { name: null, files: ['*.jsonl', '*/*.jsonl'] },
   { name: 'Aider', files: ['.aider.chat.history.md',
      '*/.aider.chat.history.md'] },
];
