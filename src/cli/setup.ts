// Sets everything up in one go: finds the agents on this computer, asks what
// may be read and who thinks, shows the whole plan, and waits for a yes.
import { readdir } from 'node:fs/promises';
import { agents } from '../core/agents';
import { listLogs } from '../core/chats';
import { chatFolders, readConfig, realPath } from '../core/config';
import * as C from '../core/constants';
import { whereItGoes } from '../core/model';
import { localModels } from '../core/ollama';
import { DiskStore } from '../core/store';
import { thinkersHere } from '../core/thinkers';
import type { Config } from '../core/types';
import { configOf, givenVault, overlay, vaultOf, type Args } from './args';
import { make, planConnect, serverArgs, type Change } from './connect';
import { confirm, keep, type Dialog, type Person } from './dialog';
import { lastBrain, USUAL, useBrain } from './place';

/** What everybody should know before they connect an agent. */
export const CONNECTED = 'What a connected agent reads in the brain goes to '
   + 'the company behind it.';

/** What a plan would do to other agents, in lines to read. */
export function describe(plan: Change[]): string[] {
   const list = (title: string, some: Change[],
      line: (one: Change) => string): string[] =>
      some.length ? [title, ...some.map((one) => `  ${line(one)}`)] : [];
   const fits = plan.filter(({ why }) => !why);
   return [
      ...list('Settings to change:', fits.filter(({ done }) => !done),
         ({ agent, file }) => `${agent}, ${file}`),
      ...list('Already as it should be:', fits.filter(({ done }) => done),
         ({ agent }) => agent),
      ...list('Left alone:', plan.filter(({ why }) => why),
         ({ agent, why }) => `${agent}, ${why ?? ''}`),
   ];
}

/** The folder for the brain. It fills up, so it must not hold other things. */
async function chooseVault(args: Args, { person }: Dialog): Promise<string> {
   const vault = givenVault(args) ?? (person
      ? realPath(await person.text('Which folder is the brain for? It needs '
         + 'one of its own.', lastBrain() ?? USUAL))
      : vaultOf(args));
   const inside: string[] = await readdir(vault).catch(() => []);
   if (inside.length && !inside.includes(C.DATA_DIR)) {
      throw new Error(`${vault} already has other things in it. The brain `
         + 'needs a folder of its own.');
   }
   return vault;
}

/** Every folder with chats, and what to call it. */
async function chatsHere(saved: string[]): Promise<Map<string, string>> {
   const known = agents();
   const names = new Map<string, string>();
   for (const folder of new Set([...saved, ...chatFolders()])) {
      const count = (await listLogs([folder], known)).length;
      const agent = known.find(({ chats }) =>
         chats.some((logs) => logs.folder === folder));
      if (count) {
         names.set(folder, `${agent?.name ?? 'Chats'}, ${count} `
            + `${count === 1 ? 'file' : 'files'} in ${folder}`);
      }
   }
   return names;
}

/** Ask who does the thinking. Nobody is assumed to agree to anything. */
async function chooseModel(person: Person): Promise<string> {
   const offers = [
      ...thinkersHere().flatMap(({ offer }) => Object.entries(offer)),
      ...(await localModels()).map((name) =>
         [`ollama:${name}`, `${name}, on Ollama`]),
      ['off', 'Nobody. Projects and notes are filed by rule, chats wait'],
   ];
   const place = await person.one('Who should do the thinking?', offers
      .map(([setting, name]) => `${name}. ${whereItGoes(setting)}`));
   return offers[place][0];
}

/** The settings, from the command line and from the person. */
async function chooseSettings(
   args: Args, store: DiskStore, dialog: Dialog,
): Promise<{ config: Config; reads: string[] }> {
   const { person } = dialog;
   const config = person
      ? overlay(args, readConfig(await store.read(C.CONFIG_PATH)))
      : await configOf(args, store);
   const { sources } = config;
   const names = await chatsHere(sources.chats);
   if (!args.flags.has('chats')) {
      sources.chats = await keep(dialog, 'Which chats can it read?',
         [...names.keys()], (folder) => names.get(folder) ?? folder);
   }
   if (person && !args.flags.has('model')) {
      config.model = await chooseModel(person);
   }
   if (person && !sources.projects.length) {
      const folder = await person.text('Which folder are your projects in? '
         + 'Press Enter for none.', '');
      if (folder) sources.projects = [realPath(folder)];
   }
   return { config, reads: [
      ...sources.chats.map((folder) => names.get(folder) ?? folder),
      ...sources.projects, ...sources.notes, ...sources.graphs] };
}

/** Set up a brain. Returns its folder, or nothing when the answer is no. */
export async function setup(
   args: Args, dialog: Dialog,
): Promise<string | null> {
   const vault = await chooseVault(args, dialog);
   const store = new DiskStore(vault);
   const { config, reads } = await chooseSettings(args, store, dialog);
   const all = await planConnect(serverArgs(vault), agents());
   const open = all.filter(({ done, why }) => !done && !why);
   const kept = await keep(dialog, 'Which agents can search the brain?', open,
      ({ agent }) => agent);
   const plan = all.filter((one) => !open.includes(one) || kept.includes(one));
   dialog.say([`The brain: ${vault}`, 'It reads:',
      ...reads.length ? reads.map((line) => `  ${line}`) : ['  nothing yet'],
      `Thinking: ${config.model}. ${whereItGoes(config.model)}`,
      ...describe(plan), CONNECTED].join('\n'));
   if (!await confirm(dialog, args.flags.has('yes'))) return null;
   await store.write(C.CONFIG_PATH, JSON.stringify(config, null, 2));
   await make(plan, dialog.say);
   useBrain(vault);
   return vault;
}
