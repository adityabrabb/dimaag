// The settings someone starts with, shared by the plugin and the CLI.
import { existsSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { resolve } from 'node:path';
import { agents } from './agents';
import { thinkersHere } from './thinkers';
import type { Config } from './types';

const JOBS = 4;

/** A brain that has never been set up: nothing chosen, nothing read. */
export function firstConfig(): Config {
   return { owner: userInfo().username, model: 'off', jobs: JOBS,
      sources: { chats: [], projects: [], notes: [], graphs: [] } };
}

/** Every folder on this computer where an agent keeps its chats. */
export function chatFolders(): string[] {
   return agents().flatMap(({ chats }) => chats.map((logs) => logs.folder))
      .filter((folder) => existsSync(folder));
}

/** What the first-run form offers. It counts once its button is pressed. */
export function suggested(): Config {
   const first = firstConfig();
   first.sources.chats = chatFolders();
   const thinker = thinkersHere().find(({ suggest }) => suggest);
   if (thinker) [first.model] = Object.keys(thinker.offer);
   return first;
}

/**
 * Settings from their file. Whatever is missing or damaged counts as not
 * chosen, so a broken file never turns a model on.
 */
export function readConfig(text: string | null): Config {
   const first = firstConfig();
   let saved: Partial<Config> | null = null;
   try {
      saved = JSON.parse(text ?? '') as Partial<Config> | null;
   } catch {
      return first;
   }
   const list = (value: unknown): string[] => Array.isArray(value)
      ? value.filter((path): path is string => typeof path === 'string') : [];
   const { chats, projects, notes, graphs } = saved?.sources ?? {};
   return {
      owner: typeof saved?.owner === 'string' ? saved.owner : first.owner,
      model: typeof saved?.model === 'string' ? saved.model : first.model,
      jobs: Number(saved?.jobs) || first.jobs,
      sources: { chats: list(chats), projects: list(projects),
         notes: list(notes), graphs: list(graphs) },
   };
}

/**
 * A folder as someone typed it, as a full path. "~" is the home folder,
 * and "../notes" starts from the vault, so a vault can be moved.
 */
export function realPath(path: string, from = ''): string {
   return resolve(from, path.replace(/^~(?=[/\\]|$)/, homedir()));
}
