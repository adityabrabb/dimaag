// Agents that can write the notes. The text they are given comes from logs
// and files, and may have been written to trick them. So each one is started
// with everything it could read, run or send switched off, and is only
// listed here after trying to make it do those things with a hostile model.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { codexFolder } from './agents';
import { ASK_FOLDER } from './constants';
import type { Model } from './types';

const ASK_TIMEOUT_MS = 240000;

/** How to put one question to a program. */
interface Question {
   args: string[];
   env?: Record<string, string>;
}

/** An agent that can answer a question, and how to ask it. */
export interface Thinker {
   name: string;
   /** The settings that mean this one. Group 1 is the model, if any. */
   setting: RegExp;
   /** The model when the setting names none. Empty lets the agent pick. */
   usual: () => string;
   /** The settings to choose from, each with its name in a list. */
   offer: Record<string, string>;
   /** May be filled in before the person has chosen. */
   suggest: boolean;
   program: string;
   /** Below npm's folder on Windows, where its own shim cannot be started. */
   inside: string[];
   ask: (system: string, model: string) => Question;
   /** Finds the answer in what the program printed. */
   answer: (out: string) => string;
   /** Where the text goes. */
   goes: string;
}

/** Parts of Codex that could reach outside a question. */
const CODEX_PARTS = ['shell_tool', 'unified_exec', 'view_image', 'apps',
   'plugins', 'image_generation', 'multi_agent', 'goals'];
/** Settings that leave only the question in what Codex sends. */
const CODEX_SETTINGS = ['web_search="disabled"', 'project_doc_max_bytes=0',
   'include_permissions_instructions=false',
   'include_environment_context=false', 'include_apps_instructions=false',
   'skills.include_instructions=false'];
const CODEX_BUILD = process.arch === 'arm64' ? 'aarch64' : 'x86_64';

/**
 * The model the person chose in Codex. The rest of their settings are left
 * out, because those can give it tools, and not every login has the model
 * that Codex would pick by itself.
 */
export function codexModel(folder = codexFolder()): string {
   try {
      const [top] = readFileSync(join(folder, 'config.toml'), 'utf8')
         .split(/^\s*\[/m);
      return /^\s*model\s*=\s*["']([\w.-]+)["']/m.exec(top)?.[1] ?? '';
   } catch {
      return ''; // ----- no settings, so Codex decides
   }
}

export const THINKERS: readonly Thinker[] = [
   { name: 'Claude', program: 'claude',
      setting: /^(haiku|sonnet|opus|claude-[\w.-]+)$/, suggest: true,
      offer: { haiku: 'Claude Haiku', sonnet: 'Claude Sonnet' },
      usual: () => 'haiku',
      inside: ['@anthropic-ai/claude-code/bin/claude.exe'],
      ask: (system, model) => ({ args: ['-p', '--model', model,
         '--output-format', 'json', '--tools', '', '--setting-sources', '',
         '--strict-mcp-config', '--disable-slash-commands',
         '--no-session-persistence', '--system-prompt', system] }),
      answer: (out) => {
         const reply = JSON.parse(out) as {
            is_error?: boolean; result?: string;
         };
         if (reply.is_error) throw new Error(reply.result);
         return reply.result ?? '';
      },
      goes: 'The text goes to Anthropic, through your own Claude login.' },
   { name: 'Codex', program: 'codex', setting: /^codex(?::(\w[\w.-]*))?$/,
      offer: { codex: 'Codex' }, suggest: true, usual: codexModel,
      inside: ['@openai/codex/node_modules/@openai/codex-win32-'
         + `${process.arch}/vendor/${CODEX_BUILD}-pc-windows-msvc/bin/`
         + 'codex.exe'],
      ask: (system, model) => ({ args: ['exec', '--ephemeral',
         '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check',
         '--sandbox', 'read-only',
         ...CODEX_PARTS.flatMap((part) => ['--disable', part]),
         ...[...CODEX_SETTINGS, `instructions=${JSON.stringify(system)}`]
            .flatMap((setting) => ['--config', setting]),
         ...(model ? ['--model', model] : []), '-'] }),
      answer: (out) => out,
      goes: 'The text goes to OpenAI, through your own Codex login.' },
   { name: 'OpenCode', program: 'opencode',
      setting: /^opencode(?::(\w[\w.@:/-]*))?$/,
      offer: { opencode: 'OpenCode' }, suggest: false, usual: () => '',
      inside: ['@opencode/cli/bin/opencode.exe',
         'opencode-ai/bin/opencode.exe'],
      ask: (system, model) => ({ args: ['run', '--standalone', '--archived',
         '--title', 'Neurodrill', '--agent', 'neurodrill',
         ...(model ? ['--model', model] : [])],
      env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ share: 'disabled',
         autoupdate: false, agent: { neurodrill: { mode: 'primary',
            prompt: system, permission: { '*': 'deny' },
            tools: { '*': false } } } }) } }),
      answer: (out) => out,
      goes: 'The text goes to the company that runs the model OpenCode is '
         + 'set to. Some free ones keep what they are sent.' },
];

/** Find the real program. On Windows the npm shim cannot be spawned. */
export function findProgram(thinker: Thinker): string | null {
   const windows = process.platform === 'win32';
   const home = process.env.USERPROFILE ?? process.env.HOME ?? '';
   const places = (process.env.PATH ?? '').split(delimiter)
      .concat(join(home, '.local', 'bin'), '/opt/homebrew/bin',
         '/usr/local/bin', join(process.env.APPDATA ?? '', 'npm'));
   const names = windows ? [`${thinker.program}.exe`,
      ...thinker.inside.map((path) => join('node_modules', path))]
      : [thinker.program];
   return places.filter(Boolean)
      .flatMap((place) => names.map((name) => join(place, name)))
      .find((path) => existsSync(path)) ?? null;
}

/** The thinkers that are on this computer. */
export function thinkersHere(): Thinker[] {
   return THINKERS.filter((thinker) => findProgram(thinker) !== null);
}

/** Start a program with a question and wait for all that it prints. */
async function run(
   program: string, { args, env }: Question, prompt: string,
): Promise<{ out: string; err: string; code: number | null }> {
   // ----- An empty folder keeps the user's own files and rules out of
   // ----- these small background questions.
   const cwd = join(tmpdir(), ASK_FOLDER);
   await mkdir(cwd, { recursive: true });
   // ----- Some programs are scripts, and need the Node installed next to
   // ----- them, which is not on the path of an app started from a menu.
   const PATH = [process.env.PATH, dirname(program)].join(delimiter);
   return new Promise((resolve, reject) => {
      const child = spawn(program, args, { cwd, windowsHide: true,
         env: { ...process.env, PATH, ...env } });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
         child.kill();
         reject(new Error(`${basename(program)} took too long to answer.`));
      }, ASK_TIMEOUT_MS);
      child.stdout.setEncoding('utf8')
         .on('data', (d: string) => { out += d; });
      child.stderr.setEncoding('utf8')
         .on('data', (d: string) => { err += d; });
      child.on('error', reject);
      child.on('close', (code) => {
         clearTimeout(timer);
         resolve({ out, err, code });
      });
      child.stdin.on('error', () => undefined); // ----- "close" tells why
      child.stdin.end(prompt);
   });
}

/** An agent's program as a model, with no tools and no history. */
export class ProgramModel implements Model {
   readonly label: string;
   readonly joins = true;

   constructor(
      private thinker: Thinker, private program: string, private model: string,
   ) {
      this.label = model ? `${thinker.name} (${model})` : thinker.name;
   }

   /** Send one question. Rejects with the program's own message. */
   async ask(system: string, prompt: string): Promise<string> {
      const { name, ask, answer } = this.thinker;
      const { out, err, code } = await run(this.program,
         ask(system, this.model), prompt);
      try {
         if (!out.trim()) throw new Error(`it ended with code ${code}`);
         return answer(out);
      } catch (error) {
         // ----- the last line is the reason, the ones above are progress
         const why = err.trim().split('\n').pop()
            || (error as Error).message;
         throw new Error(`${name} could not answer: ${why}`,
            { cause: error });
      }
   }
}
