// Gives the brain to the agents on this computer, by listing Neurodrill among
// their MCP servers, and takes it away again.
import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname } from 'node:path';
import { promisify } from 'node:util';
import type { Agent, Servers } from '../core/agents';
import { findProgram, THINKERS } from '../core/thinkers';
import { withServer } from './settings';

const run = promisify(execFile);

/** One change to the settings of one agent, not made yet. */
export interface Change {
   agent: string;
   file: string;
   /** True when there is nothing to do. */
   done: boolean;
   /** Why it cannot be done, if so. */
   why?: string;
   make: () => Promise<void>;
}

/** True when an agent has left chats or settings on this computer. */
function isHere({ chats, servers }: Agent): boolean {
   return [...chats.map(({ folder }) => folder), ...servers?.files ?? []]
      .some((path) => existsSync(path));
}

/** The agents that were asked for, or all that are here. */
function choose(known: Agent[], names: string[]): Agent[] {
   if (!names.length) return known.filter((a) => a.servers && isHere(a));
   return names.map((name) => {
      const agent = known.find((one) =>
         one.name.toLowerCase() === name.toLowerCase());
      if (!agent) {
         throw new Error(`I do not know "${name}". I know `
            + `${known.map((one) => one.name).join(', ')}.`);
      }
      if (!agent.servers) {
         throw new Error(`${agent.name} cannot connect to an MCP server.`);
      }
      return agent;
   });
}

/** The text of a file. A missing one counts as empty. */
async function textOf(file: string): Promise<string> {
   return existsSync(file) ? readFile(file, 'utf8') : '';
}

/** Have an agent change its own settings, with its own commands. */
async function askAgent(name: string, commands: string[][]): Promise<void> {
   const thinker = THINKERS.find((one) => one.name === name);
   const program = thinker && findProgram(thinker);
   if (!program) throw new Error('its program is not on this computer');
   for (const command of commands) {
      await run(program, command).catch((error: { stderr?: string }) => {
         throw new Error(error.stderr?.trim().split('\n').pop()
            || 'its program refused', { cause: error });
      });
   }
}

/** Work out one change. The file is read again when it is made. */
async function planOne(
   { name }: Agent, servers: Servers, file: string, entry: object | null,
): Promise<Change> {
   const change: Change = { agent: name, file, done: false,
      make: async () => {
         const text = await textOf(file);
         if (servers.commands) {
            const { add, remove } = servers.commands;
            const listed = withServer(text, file, servers.under, null) !== text;
            await askAgent(name, [...listed ? [remove] : [],
               ...entry ? [add(entry)] : []]);
            return;
         }
         const changed = withServer(text, file, servers.under, entry);
         await mkdir(dirname(file), { recursive: true });
         await writeFile(file, changed);
      } };
   try {
      // ----- a new YAML file could hide settings that are kept elsewhere
      if (extname(file) === '.yaml' && !existsSync(file)) {
         throw new Error('it has no settings file yet');
      }
      const text = await textOf(file);
      change.done = withServer(text, file, servers.under, entry) === text;
   } catch (error) {
      change.why = (error as Error).message;
   }
   return change;
}

/** What an agent has to run to reach the brain, after "node". */
export function serverArgs(vault: string): string[] {
   const program = realpathSync(process.argv[1]);
   if (/[\\/]_npx[\\/]/.test(program)) {
      throw new Error('npx keeps programs for a while only, and an agent '
         + 'needs one that stays. Use: npm install --global <the same '
         + 'address>');
   }
   return [program, 'mcp', '--vault', vault];
}

/** What it takes to connect these agents, or every one that is here. */
export async function planConnect(
   args: string[], known: Agent[], names: string[] = [],
): Promise<Change[]> {
   return Promise.all(choose(known, names).map((agent) => {
      const servers = agent.servers!;
      const file = servers.files.find((path) => existsSync(path))
         ?? servers.files[0];
      return planOne(agent, servers, file, servers.entry('node', args));
   }));
}

/** What it takes to disconnect every agent that is connected. */
export async function planDisconnect(
   known: Agent[], names: string[] = [],
): Promise<Change[]> {
   const plans = await Promise.all(choose(known, names).flatMap((agent) =>
      agent.servers!.files.map(async (file) =>
         (await textOf(file)).includes('neurodrill')
            ? planOne(agent, agent.servers!, file, null) : null)));
   return plans.filter((plan) => plan !== null).filter(({ done }) => !done);
}

/** Make every change that can be made, and say how each one went. */
export async function make(
   plan: Change[], say: (line: string) => void,
): Promise<boolean> {
   let well = true;
   for (const { agent, done, why, make: change } of plan) {
      if (done) continue;
      try {
         if (why) throw new Error(why);
         await change();
         say(`${agent}: done`);
      } catch (error) {
         well = false;
         say(`${agent}: left alone, ${(error as Error).message}`);
      }
   }
   return well;
}
