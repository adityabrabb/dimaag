// The command line: fill, ask, today, remember, and the MCP server.
import { resolve } from 'node:path';
import { look, noteReading } from '../core/ask';
import { readConfig, realPath } from '../core/config';
import * as C from '../core/constants';
import { fill, readData, readPages } from '../core/fill';
import { pickModel, whereItGoes } from '../core/model';
import { inboxPages, remember } from '../core/remember';
import { hideSecrets } from '../core/secrets';
import { DiskStore } from '../core/store';
import { daysBetween, dayOf } from '../core/text';
import type { Brief, Config } from '../core/types';
import { serve } from './mcp';

const HELP = `neurodrill: a second brain that fills itself

  neurodrill fill      --vault <folder> [--projects <folder>] [--notes <path>]
                       [--chats <folder>] [--graphs <folder>] [--owner <name>]
                       [--model haiku|sonnet|ollama:<name>|off] [--jobs 4]
  neurodrill ask       "<question>"  [--vault <folder>] [--limit 6]
  neurodrill today     [--vault <folder>]
  neurodrill remember  "<something>" [--vault <folder>]
  neurodrill mcp       [--vault <folder>]

Settings are saved in the vault, so later runs only need --vault.
Set NEURODRILL_VAULT to leave that out as well.`;

const WHO = `Who should do the thinking? Add one of these:
  --model haiku          your Claude login, so the text goes to Anthropic
  --model ollama:<name>  a model on this computer
  --model off            nobody, file by rule`;

/** Flags after the command, plus the words that are not flags. */
interface Args {
   words: string[];
   flags: Map<string, string[]>;
}

/** A mistyped "--model off" must not quietly use the saved model. */
const FLAGS = new Set(['vault', 'projects', 'notes', 'chats', 'graphs',
   'owner', 'model', 'jobs', 'limit']);

/** Split the command line. A flag may be given more than once. */
function parse(argv: string[]): Args {
   const args: Args = { words: [], flags: new Map() };
   for (let i = 0; i < argv.length; i++) {
      if (argv[i].startsWith('--')) {
         const name = argv[i].slice(2);
         if (!FLAGS.has(name)) throw new Error(`There is no --${name}.`);
         const value = argv[++i];
         if (value === undefined) throw new Error(`--${name} needs a value.`);
         args.flags.set(name, [...args.flags.get(name) ?? [], value]);
      } else {
         args.words.push(argv[i]);
      }
   }
   return args;
}

/** The vault folder, from the flag or the environment. */
function vaultOf(args: Args): string {
   const vault = args.flags.get('vault')?.[0] ?? process.env.NEURODRILL_VAULT;
   if (!vault) throw new Error('Which vault? Add --vault <folder>.');
   return resolve(realPath(vault));
}

/** Saved settings, with anything on the command line laid over them. */
async function configOf(args: Args, store: DiskStore): Promise<Config> {
   const text = await store.read(C.CONFIG_PATH);
   if (!text && !args.flags.has('model')) throw new Error(WHO);
   const saved = readConfig(text);
   const list = (name: string, old: string[]): string[] =>
      args.flags.get(name)?.map((p) => resolve(realPath(p))) ?? old;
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

/** Fill the vault and report in a few lines. */
async function runFill(args: Args): Promise<void> {
   if (args.words.length) {
      throw new Error(`What is "${args.words[0]}"? Every folder needs a `
         + 'flag in front of it.');
   }
   const store = new DiskStore(vaultOf(args));
   const config = await configOf(args, store);
   const model = pickModel(config.model);
   await store.write(C.CONFIG_PATH, JSON.stringify(config, null, 2));
   console.error(`${model ? `Thinking with ${model.label}.`
      : 'No model. Filing by rule only.'} ${whereItGoes(config.model)}`);
   let last = '';
   const result = await fill(config, store, model, (what, done, total) => {
      const line = total ? `${what}: ${done} of ${total}` : what;
      if (line !== last) console.error(line);
      last = line;
   });
   const { counts } = result.brief;
   console.log(`${result.pages} pages: ` + C.PARTS
      .filter((p) => counts[p.kind])
      .map((p) => `${counts[p.kind]} ${p.folder.toLowerCase()}`).join(', '));
   if (result.failed.length) {
      console.log(`${result.failed.length} pieces could not be read:\n`
         + result.failed.slice(0, 5).join('\n'));
      process.exitCode = 2;
   }
}

/** Print the notes that answer a question, for a person or an agent. */
async function runAsk(args: Args): Promise<void> {
   const question = args.words.join(' ');
   if (!question) throw new Error('Ask something: neurodrill ask "..."');
   const store = new DiskStore(vaultOf(args));
   const limit = Number(args.flags.get('limit')?.[0] ?? 6);
   const pages = [...await readPages(store), ...await inboxPages(store)];
   const hits = look(pages, question, limit);
   await noteReading(store, question, hits, 'terminal');
   if (!hits.length) console.log('Nothing in the brain about that yet.');
   hits.forEach((hit, i) => console.log(`[${i + 1}] ${hit.page.path}`
      + `${hit.page.last ? ` (${hit.page.last})` : ''}\n    `
      + hideSecrets(hit.quote)));
}

/** Print what matters today. */
async function runToday(args: Args): Promise<void> {
   const store = new DiskStore(vaultOf(args));
   const brief = await readData<Brief | null>(store, C.BRIEF_PATH, null);
   if (!brief) throw new Error('The brain is empty. Run: neurodrill fill');
   const today = dayOf(new Date());
   const lines = [
      ...brief.due.filter((d) => d.date >= today).map((d) =>
         `${d.date} (${daysBetween(today, d.date)} days) ${d.what} `
         + `[[${d.page}]]`),
      ...brief.open.map((o) => `open: ${o.what} [[${o.page}]]`),
      ...brief.leads.slice(0, 3).map((l) =>
         `forgot: ${l.a} + ${l.b}. ${l.why}`),
   ];
   console.log(hideSecrets(lines.join('\n')) || 'Nothing pressing.');
}

/** Save a sentence into the inbox for the next fill. */
async function runRemember(args: Args): Promise<void> {
   const text = args.words.join(' ');
   if (!text) throw new Error('Say what to remember.');
   const store = new DiskStore(vaultOf(args));
   console.log(`Saved to ${await remember(store, text)}`);
}

/** Pick the command and run it. */
async function main(): Promise<void> {
   const [command, ...rest] = process.argv.slice(2);
   if (rest.includes('--help')) {
      console.log(HELP);
      return;
   }
   const args = parse(rest);
   if (command === 'fill') await runFill(args);
   else if (command === 'ask') await runAsk(args);
   else if (command === 'today') await runToday(args);
   else if (command === 'remember') await runRemember(args);
   else if (command === 'mcp') await serve(new DiskStore(vaultOf(args)));
   else console.log(HELP);
}

main().catch((error: Error) => {
   console.error(error.message);
   process.exitCode = 1;
});
