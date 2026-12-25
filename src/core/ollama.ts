// Models that run on this computer, through Ollama.
import { request } from 'node:http';
import type { Model } from './types';

const ASK_TIMEOUT_MS = 240000;
const OLLAMA_URL = 'http://127.0.0.1:11434';
/** Colder or with no penalty, small models repeat one line for ever. */
const OLLAMA_OPTIONS = { num_ctx: 16384, num_predict: 3000,
   temperature: 0.3, repeat_penalty: 1.05 };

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
export class OllamaModel implements Model {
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
