// The words and flags after "neurodrill", and the settings they lead to.
import { readConfig, realPath } from '../core/config';
import * as C from '../core/constants';
import type { DiskStore } from '../core/store';
import type { Config } from '../core/types';
import { hasBrain, lastBrain } from './place';

const WHO = `Who should do the thinking? Add one of these:
  --model haiku          your Claude login, so the text goes to Anthropic
  --model codex          your Codex login, so the text goes to OpenAI
  --model opencode       the model OpenCode is set to, wherever that runs
  --model ollama:<name>  a model on this computer
  --model off            nobody, file by rule`;

/** Flags after the command, plus the words that are not flags. */
export interface Args {
   words: string[];
   flags: Map<string, string[]>;
}

/** A mistyped "--model off" must not quietly use the saved model. */
const FLAGS = new Set(['vault', 'projects', 'notes', 'chats', 'graphs',
   'owner', 'model', 'jobs', 'limit']);
/** Flags that stand alone. */
const SWITCHES = new Set(['yes']);

/** Split the command line. A flag may be given more than once. */
export function parse(argv: string[]): Args {
   const args: Args = { words: [], flags: new Map() };
   for (let i = 0; i < argv.length; i++) {
      if (!argv[i].startsWith('--')) {
         args.words.push(argv[i]);
         continue;
      }
      const name = argv[i].slice(2);
      if (SWITCHES.has(name)) {
         args.flags.set(name, []);
         continue;
      }
      if (!FLAGS.has(name)) throw new Error(`There is no --${name}.`);
      const value = argv[++i];
      if (value === undefined) throw new Error(`--${name} needs a value.`);
      args.flags.set(name, [...args.flags.get(name) ?? [], value]);
   }
   return args;
}

/** The vault folder, from the flag or the environment, if there is one. */
export function givenVault(args: Args): string | null {
   const vault = args.flags.get('vault')?.[0] ?? process.env.NEURODRILL_VAULT;
   return vault ? realPath(vault) : null;
}

/** The vault folder: the one that was named, or else the last one set up. */
export function vaultOf(args: Args): string {
   const vault = givenVault(args) ?? lastBrain();
   if (!vault) {
      throw new Error('Which vault? Run neurodrill setup to make one, or add '
         + '--vault <folder>.');
   }
   return vault;
}

/** The vault folder, for commands that read what is in it already. */
export function brainOf(args: Args): string {
   const vault = vaultOf(args);
   if (!hasBrain(vault)) {
      throw new Error(`There is no brain in ${vault}. Run neurodrill setup.`);
   }
   return vault;
}

/** Settings with anything on the command line laid over them. */
export function overlay(args: Args, saved: Config): Config {
   const list = (name: string, old: string[]): string[] =>
      args.flags.get(name)?.map((path) => realPath(path)) ?? old;
   const one = (name: string, old: string): string =>
      args.flags.get(name)?.[0] ?? old;
   return {
      owner: one('owner', saved.owner),
      model: one('model', saved.model),
      jobs: Number(one('jobs', '')) || saved.jobs,
      sources: {
         chats: list('chats', saved.sources.chats),
         projects: list('projects', saved.sources.projects),
         notes: list('notes', saved.sources.notes),
         graphs: list('graphs', saved.sources.graphs),
      },
   };
}

/** The settings of a vault. Who thinks must have been chosen by somebody. */
export async function configOf(args: Args, store: DiskStore): Promise<Config> {
   const text = await store.read(C.CONFIG_PATH);
   if (!text && !args.flags.has('model')) throw new Error(WHO);
   return overlay(args, readConfig(text));
}
