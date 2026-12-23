// Talks to a language model: the Claude Code program, Ollama, or nothing.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { hideSecrets } from './secrets';
import type { Model } from './types';

const ASK_TIMEOUT_MS = 240000;
const OLLAMA_URL = 'http://127.0.0.1:11434';
const OLLAMA_NAME = /^ollama:(.+)$/i;
const CLAUDE_NAME = /^(?:haiku|sonnet|opus|claude-[\w.-]+)$/;
/** Colder or with no penalty, small models repeat one line for ever. */
const OLLAMA_OPTIONS = { num_ctx: 16384, num_predict: 3000,
   temperature: 0.3, repeat_penalty: 1.05 };

/** Find the real program. On Windows the npm shim cannot be spawned. */
export function findClaude(): string | null {
   const windows = process.platform === 'win32';
   const home = process.env.USERPROFILE ?? process.env.HOME ?? '';
   const inside = join('node_modules', '@anthropic-ai', 'claude-code',
      'bin', 'claude.exe');
   const places = (process.env.PATH ?? '').split(delimiter)
      .concat(join(home, '.local', 'bin'), '/opt/homebrew/bin',
         '/usr/local/bin', join(process.env.APPDATA ?? '', 'npm'));
   for (const place of places) {
      if (!place) continue;
      const tries = windows
         ? [join(place, 'claude.exe'), join(place, inside)]
         : [join(place, 'claude')];
      const found = tries.find((path) => existsSync(path));
      if (found) return found;
   }
   return null;
}

/** Ask through the Claude Code program, with no tools and no history. */
class ClaudeModel implements Model {
   readonly label: string;
   readonly joins = true;

   constructor(private program: string, private name: string) {
      this.label = `Claude (${name})`;
   }

   /** Send one question. Rejects with the program's own message. */
   async ask(system: string, prompt: string): Promise<string> {
      // ----- An empty folder and no settings keep the user's own rules,
      // ----- hooks and tools out of these small background questions.
      const cwd = join(tmpdir(), 'neurodrill-empty');
      await mkdir(cwd, { recursive: true });
      const args = ['-p', '--model', this.name, '--output-format', 'json',
         '--tools', '', '--setting-sources', '', '--strict-mcp-config',
         '--disable-slash-commands', '--no-session-persistence',
         '--system-prompt', system];
      return new Promise((resolve, reject) => {
         const child = spawn(this.program, args,
            { cwd, windowsHide: true });
         let out = '';
         let err = '';
         const timer = setTimeout(() => {
            child.kill();
            reject(new Error('Claude took too long to answer.'));
         }, ASK_TIMEOUT_MS);
         child.stdout.setEncoding('utf8')
            .on('data', (d: string) => { out += d; });
         child.stderr.setEncoding('utf8')
            .on('data', (d: string) => { err += d; });
         child.on('error', reject);
         child.on('close', () => {
            clearTimeout(timer);
            try {
               const reply = JSON.parse(out) as {
                  is_error?: boolean; result?: string;
               };
               if (reply.is_error) throw new Error(reply.result);
               resolve(reply.result ?? '');
            } catch (error) {
               const why = err.trim() || (error as Error).message;
               reject(new Error(`Claude could not answer: ${why}`));
            }
         });
         child.stdin.end(prompt);
      }); // ----- end of promise
   }
}

/** A model as Ollama describes it. Cloud ones name another server. */
interface Listed {
   name: string;
   remote_host?: string;
   capabilities?: string[];
}

/** Ask the Ollama on this computer. Without a body it only looks. */
function ollama(path: string, body?: unknown): Promise<string> {
   return new Promise((resolve, reject) => {
      const call = request(OLLAMA_URL + path, { timeout: ASK_TIMEOUT_MS,
         method: body ? 'POST' : 'GET',
         headers: { 'Content-Type': 'application/json' } }, (reply) => {
         let text = '';
         reply.setEncoding('utf8').on('data', (d: string) => { text += d; });
         reply.on('end', () => {
            if (reply.statusCode === 200) resolve(text);
            else reject(new Error(`Ollama said: ${text.slice(0, 200)}`));
         });
      });
      call.on('timeout', () =>
         call.destroy(new Error('Ollama took too long to answer.')));
      call.on('error', (error: NodeJS.ErrnoException) =>
         reject(error.code === 'ECONNREFUSED'
            ? new Error('Ollama is not running on this computer.') : error));
      call.end(body ? JSON.stringify(body) : undefined);
   });
}

/** Models that Ollama really runs on this computer. */
async function listLocal(): Promise<string[]> {
   const { models } = JSON.parse(await ollama('/api/tags')) as {
      models: Listed[];
   };
   return models.filter((model) => !model.remote_host
      && (model.capabilities?.includes('completion') ?? true))
      .map((model) => model.name);
}

/** The same list, or an empty one when Ollama is not running. */
export function localModels(): Promise<string[]> {
   return listLocal().catch(() => []);
}

/** Ask a model running on this computer through Ollama. */
class OllamaModel implements Model {
   readonly label: string;
   /** The small ones join everything they are shown. */
   readonly joins = false;
   private turn: Promise<unknown> = Promise.resolve();
   private checked = false;

   constructor(private name: string) {
      this.label = `Ollama (${name})`;
   }

   /** Refuse any model that is not known to run on this computer. */
   private async mustBeLocal(): Promise<void> {
      const names = await listLocal();
      if (names.includes(this.name)
         || names.includes(`${this.name}:latest`)) return;
      throw new Error(`Ollama has no model called ${this.name} that runs on `
         + 'this computer.');
   }

   /** One question at a time, which is all a laptop can do well. */
   ask(system: string, prompt: string, shape?: object): Promise<string> {
      const reply = this.turn.then(() => this.send(system, prompt, shape));
      this.turn = reply.catch(() => undefined);
      return reply;
   }

   /** Send one question to the local server. */
   private async send(
      system: string, prompt: string, shape?: object,
   ): Promise<string> {
      if (!this.checked) await this.mustBeLocal();
      this.checked = true;
      const reply = JSON.parse(await ollama('/api/chat', {
         model: this.name, stream: false, think: false, format: shape,
         options: OLLAMA_OPTIONS,
         messages: [{ role: 'system', content: system },
            { role: 'user', content: prompt }],
      })) as { message?: { content?: string } };
      return reply.message?.content ?? '';
   }
}

/** Mask keys and passwords in everything that is sent, whoever asks. */
export function guarded(model: Model): Model {
   return { label: model.label, joins: model.joins,
      ask: (system, prompt, shape) =>
         model.ask(system, hideSecrets(prompt), shape) };
}

/**
 * Pick a model from a setting: "haiku", "sonnet", "ollama:llama3.2", or
 * "off" for none. A slip of the pen must never send text online, so only
 * names that are certainly Claude's count as Claude.
 */
export function pickModel(setting?: string): Model | null {
   const name = (setting ?? '').trim();
   if (!name || name.toLowerCase() === 'off') return null;
   const local = OLLAMA_NAME.exec(name)?.[1].trim();
   if (local) return guarded(new OllamaModel(local));
   if (!CLAUDE_NAME.test(name)) {
      throw new Error(`I know no model called "${name}". Use haiku, sonnet, `
         + 'ollama:<name> or off.');
   }
   const program = findClaude();
   if (!program) throw new Error('Claude Code is not on this computer.');
   return guarded(new ClaudeModel(program, name));
}

/** Where the text goes with a setting, in one line. */
export function whereItGoes(setting: string): string {
   try {
      if (!pickModel(setting)) return 'Nothing leaves this computer.';
   } catch (error) {
      return (error as Error).message;
   }
   return OLLAMA_NAME.test(setting.trim()) ? 'It stays on this computer.'
      : 'The text goes to Anthropic, through your own Claude login.';
}

/** Read the JSON in a reply, even when it is wrapped in chatter. */
export function readJson<T>(reply: string): T | null {
   const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(reply)?.[1];
   const text = fenced ?? reply;
   const start = text.search(/[[{]/);
   const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
   if (start < 0 || end <= start) return null;
   const whole = text.slice(start, end + 1);
   // ----- A list that was cut off is still good up to its last full item.
   for (const attempt of [whole, `${whole}]`]) {
      try {
         return JSON.parse(attempt) as T;
      } catch {
         continue;
      }
   }
   return null;
}
