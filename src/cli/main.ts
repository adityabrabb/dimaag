// The command line: every command, and what it prints.
import { spawn } from 'node:child_process';
import { agents } from '../core/agents';
import * as C from '../core/constants';
import { readConfig } from '../core/config';
import { fill, readData } from '../core/fill';
import { modelIfAny, pickModel, whereItGoes } from '../core/model';
import { remember } from '../core/remember';
import { hideSecrets } from '../core/secrets';
import { DiskStore } from '../core/store';
import { daysBetween, dayOf } from '../core/text';
import type { Brief, Hit } from '../core/types';
import { answerPerson, answerProgram } from './answer';
import {
   brainOf, configOf, overlay, parse, vaultOf, type Args,
} from './args';
import {
   make, planConnect, planDisconnect, serverArgs, type Change,
} from './connect';
import { confirm, Stopped, terminal, work, type Dialog } from './dialog';
import { home, type Command } from './home';
import { serve } from './mcp';
import { harmless } from './paint';
import { lastBrain, useBrain } from './place';
import { CONNECTED, describe, setup } from './setup';

const HELP = `neurodrill: a second brain that fills itself

  neurodrill           opens the brain: search it like the web
  neurodrill setup     finds your AI agents, asks what to use, does the rest

  neurodrill fill      [--vault <folder>] [--projects <folder>] [--notes <path>]
                       [--chats <folder>] [--graphs <folder>] [--owner <name>]
                       [--model haiku|sonnet|codex|opencode|ollama:<name>|off]
                       [--jobs 4]
  neurodrill ask       "<question>"  [--vault <folder>] [--limit 6]
  neurodrill today     [--vault <folder>]
  neurodrill remember  "<something>" [--vault <folder>]
  neurodrill connect   [agent...] [--vault <folder>] [--yes]
  neurodrill disconnect [agent...] [--yes]
  neurodrill mcp       [--vault <folder>]

Setup remembers the folder, and the vault holds its own settings. Use --vault
or NEURODRILL_VAULT for another brain.`;

/** How each system opens a folder. */
const OPENERS: Partial<Record<NodeJS.Platform, string>> = {
   win32: 'explorer', darwin: 'open',
};

/** Fill the vault and report in a few lines. */
async function runFill(args: Args, dialog: Dialog): Promise<void> {
   if (args.words.length) {
      throw new Error(`What is "${args.words[0]}"? Every folder needs a `
         + 'flag in front of it.');
   }
   const store = new DiskStore(vaultOf(args));
   const config = await configOf(args, store);
   const model = pickModel(config.model);
   await store.write(C.CONFIG_PATH, JSON.stringify(config, null, 2));
   if (!lastBrain()) useBrain(store.folder);
   const busy = work(dialog);
   busy.tell(`${model ? `Thinking with ${model.label}.`
      : 'No model. Filing by rule only.'} ${whereItGoes(config.model)}`);
   const { pages, brief, failed } = await fill(config, store, model,
      busy.tell).catch((error: unknown) => {
      busy.end('That did not work');
      throw error;
   });
   busy.end(`${pages} ${pages === 1 ? 'page' : 'pages'}: ` + C.PARTS
      .filter(({ kind }) => brief.counts[kind])
      .map(({ kind, folder }) =>
         `${brief.counts[kind]} ${folder.toLowerCase()}`).join(', '));
   if (failed.length) {
      dialog.say([`${failed.length} pieces could not be read:`,
         ...failed.slice(0, 5)].join('\n'));
      process.exitCode = 2;
   }
}

/** Answer a question, in words for a person and with notes for a program. */
async function runAsk(args: Args, dialog: Dialog): Promise<Hit[]> {
   const question = args.words.join(' ');
   if (!question) throw new Error('Ask something: neurodrill ask "..."');
   const store = new DiskStore(brainOf(args));
   if (!dialog.person) {
      const limit = args.flags.get('limit')?.[0];
      return answerProgram(store, question, limit ? Number(limit) : undefined);
   }
   const { model } = overlay(args, readConfig(await store.read(C.CONFIG_PATH)));
   return answerPerson(store, question, modelIfAny(model), dialog);
}

/** Say what matters today. */
async function runToday(args: Args, dialog: Dialog): Promise<void> {
   const store = new DiskStore(brainOf(args));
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
   dialog.say(harmless(hideSecrets(lines.join('\n'))) || 'Nothing pressing.');
}

/** Save a sentence into the inbox for the next fill. */
async function runRemember(args: Args, dialog: Dialog): Promise<void> {
   const text = args.words.join(' ');
   if (!text) throw new Error('Say what to remember.');
   const store = new DiskStore(brainOf(args));
   dialog.say(`Saved to ${await remember(store, text)}`);
}

/** Show what will change in the settings of other agents, and do it. */
async function change(
   plan: Change[], args: Args, dialog: Dialog, warning = '',
): Promise<void> {
   dialog.say([...describe(plan), warning].filter(Boolean).join('\n'));
   if (!plan.some(({ done, why }) => !done && !why)) {
      dialog.say('Nothing to change.');
   } else if (await confirm(dialog, args.flags.has('yes'))
      && !await make(plan, dialog.say)) process.exitCode = 2;
}

/** Let agents search the brain. */
async function runConnect(args: Args, dialog: Dialog): Promise<void> {
   await change(await planConnect(serverArgs(vaultOf(args)), agents(),
      args.words), args, dialog, CONNECTED);
}

/** Set everything up, fill the brain for the first time, and open it. */
async function runSetup(args: Args, dialog: Dialog): Promise<void> {
   const vault = await setup(args, dialog);
   if (!vault) return;
   await runFill(parse(['--vault', vault]), dialog);
   await runHome(vault, dialog);
}

/** Open the brain, where there is somebody to look at it. */
async function runHome(vault: string, dialog: Dialog): Promise<void> {
   if (!dialog.person) return;
   const open = (path: string): void => {
      spawn(OPENERS[process.platform] ?? 'xdg-open', [path],
         { detached: true, stdio: 'ignore' })
         .on('error', () => { dialog.say(path); }).unref();
   };
   const args = (...words: string[]): Args =>
      ({ words, flags: new Map([['vault', [vault]]]) });
   const commands: Record<string, Command> = {
      today: { does: 'what is due, unfinished or forgotten',
         run: () => runToday(args(), dialog) },
      fill: { does: 'read what is new in your chats and projects',
         run: () => runFill(args(), dialog) },
      remember: { does: 'save something: /remember the client wants blue',
         run: (rest) => runRemember(args(rest), dialog) },
      connect: { does: 'let your AI agents search the brain',
         run: () => runConnect(args(), dialog) },
      open: { does: 'open the folder with the notes',
         run: async () => { open(vault); } },
      quit: { does: 'close it', run: async () => undefined },
   };
   await home(new DiskStore(vault), dialog,
      (question) => runAsk(args(question), dialog), open, commands);
}

/** Pick the command and run it. */
async function main(): Promise<void> {
   const [command, ...rest] = process.argv.slice(2);
   const dialog = terminal();
   if (rest.includes('--help') || (!command && !dialog.person)) {
      console.log(HELP);
      return;
   }
   const args = parse(rest);
   if (!command) {
      const vault = process.env.NEURODRILL_VAULT ? brainOf(args) : lastBrain();
      await (vault ? runHome(vault, dialog) : runSetup(args, dialog));
   } else if (command === 'setup') await runSetup(args, dialog);
   else if (command === 'fill') await runFill(args, dialog);
   else if (command === 'ask') await runAsk(args, dialog);
   else if (command === 'today') await runToday(args, dialog);
   else if (command === 'remember') await runRemember(args, dialog);
   else if (command === 'connect') await runConnect(args, dialog);
   else if (command === 'disconnect') {
      await change(await planDisconnect(agents(), args.words), args, dialog);
   } else if (command === 'mcp') await serve(new DiskStore(vaultOf(args)));
   else console.log(HELP);
}

main().catch((error: Error) => {
   if (!(error instanceof Stopped)) console.error(error.message);
   process.exitCode = 1;
});
