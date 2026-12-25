// Picks who does the thinking: an agent, Ollama, or nobody.
import { OllamaModel } from './ollama';
import { hideSecrets } from './secrets';
import {
   findProgram, ProgramModel, THINKERS, type Thinker,
} from './thinkers';
import type { Model } from './types';

const OLLAMA_NAME = /^ollama:(.+)$/i;

/** Mask keys and passwords in everything that is sent, whoever asks. */
export function guarded(model: Model): Model {
   return { label: model.label, joins: model.joins,
      ask: (system, prompt, shape) =>
         model.ask(system, hideSecrets(prompt), shape) };
}

/** The thinker and the model that a setting names, if it names one. */
function thinkerOf(setting: string): [Thinker, string] | null {
   for (const thinker of THINKERS) {
      const named = thinker.setting.exec(setting);
      if (named) return [thinker, named[1] ?? thinker.usual()];
   }
   return null;
}

/**
 * Pick a model from a setting: "haiku", "codex", "ollama:llama3.2", or
 * "off" for none. A slip of the pen must never send text online, so only
 * names that are certainly an agent's count as that agent.
 */
export function pickModel(setting?: string): Model | null {
   const name = (setting ?? '').trim();
   if (!name || name.toLowerCase() === 'off') return null;
   const local = OLLAMA_NAME.exec(name)?.[1].trim();
   if (local) return guarded(new OllamaModel(local));
   const named = thinkerOf(name);
   if (!named) {
      throw new Error(`I know no model called "${name}". Use haiku, sonnet, `
         + 'codex, opencode, ollama:<name> or off.');
   }
   const [thinker, model] = named;
   const program = findProgram(thinker);
   if (!program) throw new Error(`${thinker.name} is not on this computer.`);
   return guarded(new ProgramModel(thinker, program, model));
}

/** The model that a setting names, or none when it is gone. */
export function modelIfAny(setting?: string): Model | null {
   try {
      return pickModel(setting);
   } catch {
      return null;
   }
}

/** Where the text goes with a setting, in one line. */
export function whereItGoes(setting: string): string {
   try {
      if (!pickModel(setting)) return 'Nothing leaves this computer.';
   } catch (error) {
      return (error as Error).message;
   }
   return thinkerOf(setting.trim())?.[0].goes ?? 'It stays on this computer.';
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
