// The command line: every command, and what it prints.
import { agents } from '../core/agents';
import { look, noteReading } from '../core/ask';
import * as C from '../core/constants';
import { fill, readData, readPages } from '../core/fill';
import { pickModel, whereItGoes } from '../core/model';
import { inboxPages, remember } from '../core/remember';
import { hideSecrets } from '../core/secrets';
import { DiskStore } from '../core/store';
import { daysBetween, dayOf } from '../core/text';
import type { Brief } from '../core/types';
import { configOf, parse, vaultOf, type Args } from './args';
import {
   make, planConnect, planDisconnect, serverArgs, type Change,
} from './connect';
import { confirm, terminal } from './dialog';
import { serve } from './mcp';
import { CONNECTED, describe, setup } from './setup';

const HELP = `neurodrill: a second brain that fills itself

  neurodrill setup     finds your AI agents, asks what to use, does the rest

  neurodrill fill      --vault <folder> [--projects <folder>] [--notes <path>]
                       [--chats <folder>] [--graphs <folder>] [--owner <name>]
                       [--model haiku|sonnet|codex|opencode|ollama:<name>|off]
                       [--jobs 4]
  neurodrill ask       "<question>"  [--vault <folder>] [--limit 6]
  neurodrill today     [--vault <folder>]
  neurodrill remember  "<something>" [--vault <folder>]
  neurodrill connect   [agent...] [--vault <folder>] [--yes]
  neurodrill disconnect [agent...] [--yes]
  neurodrill mcp       [--vault <folder>]

Settings are saved in the vault, so later runs only need --vault.
Set NEURODRILL_VAULT to leave that out as well.`;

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

/** Show what will change in the settings of other agents, and do it. */
async function change(
   plan: Change[], args: Args, warning = '',
): Promise<void> {
   const dialog = terminal();
   [...describe(plan), warning].filter(Boolean)
      .forEach((line) => { dialog.say(line); });
   if (!plan.some(({ done, why }) => !done && !why)) {
      dialog.say('Nothing to change.');
   } else if (await confirm(dialog, args.flags.has('yes'))
      && !await make(plan, dialog.say)) process.exitCode = 2;
}

/** Set everything up, then fill the brain for the first time. */
async function runSetup(args: Args): Promise<void> {
   const vault = await setup(args, terminal());
   if (vault) await runFill(parse(['--vault', vault]));
}

/** Pick the command and run it. */
async function main(): Promise<void> {
   const [command, ...rest] = process.argv.slice(2);
   if (rest.includes('--help')) {
      console.log(HELP);
      return;
   }
   const args = parse(rest);
   if (command === 'setup') await runSetup(args);
   else if (command === 'fill') await runFill(args);
   else if (command === 'ask') await runAsk(args);
   else if (command === 'today') await runToday(args);
   else if (command === 'remember') await runRemember(args);
   else if (command === 'connect') {
      await change(await planConnect(serverArgs(vaultOf(args)), agents(),
         args.words), args, CONNECTED);
   } else if (command === 'disconnect') {
      await change(await planDisconnect(agents(), args.words), args);
   } else if (command === 'mcp') await serve(new DiskStore(vaultOf(args)));
   else console.log(HELP);
}

main().catch((error: Error) => {
   console.error(error.message);
   process.exitCode = 1;
});
