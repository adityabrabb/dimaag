// Reads project folders: what each one is, what changed, what it is made of.
import { execFile } from 'node:child_process';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import * as C from './constants';
import { hideSecrets } from './secrets';
import { clip, dayOf } from './text';
import type { Chunk } from './types';

const README = /^readme(\.md|\.txt)?$/i;
const SKIP = /^(\.|node_modules$|dist$|build$|__pycache__$)/;
const GIT_TIMEOUT_MS = 8000;
const FILES_SHOWN = 24;

/** A repository's own settings must not start other programs. */
const SAFE = ['-c', 'log.showSignature=false', '-c', 'core.fsmonitor=false'];
/** Nor may git go and fetch anything: no protocol is called "none". */
const OFFLINE = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none',
   GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };

/** Run git quietly. Any failure is just "no history". */
function git(folder: string, args: string[]): Promise<string> {
   return new Promise((resolve) => {
      execFile('git', [...SAFE, '-C', folder, ...args],
         { timeout: GIT_TIMEOUT_MS, windowsHide: true,
            env: { ...process.env, ...OFFLINE } },
         (error, stdout) => resolve(error ? '' : stdout.trim()));
   });
}

/**
 * Read a file of a project. A link that leads out of the folder counts as
 * missing, or a cloned project could have any file on the computer read.
 */
async function inside(folder: string, name: string): Promise<string> {
   try {
      const home = await realpath(folder);
      const file = await realpath(join(folder, name));
      return file.startsWith(home + sep) ? await readFile(file, 'utf8') : '';
   } catch {
      return '';
   }
}

/** The tools a project declares, from the manifests people really use. */
async function madeWith(folder: string): Promise<string> {
   const parts: string[] = [];
   try {
      const pack = JSON.parse(await inside(folder, 'package.json')) as {
         dependencies?: Record<string, string>;
         devDependencies?: Record<string, string>;
      };
      parts.push(...Object.keys(pack.dependencies ?? {}),
         ...Object.keys(pack.devDependencies ?? {}));
   } catch {
      // ----- no package.json, or not valid JSON: nothing to add
   }
   const python = hideSecrets(await inside(folder, 'requirements.txt'));
   parts.push(...python.split('\n')
      .map((line) => line.split(/[=<>~;[#@]/)[0].trim())
      .filter((name) => name && !name.startsWith('-')));
   return parts.slice(0, FILES_SHOWN).join(', ');
}

/** Read one project folder. Returns null when it holds nothing. */
export async function readProject(
   folder: string, name: string,
): Promise<Chunk | null> {
   const entries = await readdir(folder).catch(() => [] as string[]);
   const files = entries.filter((e) => !SKIP.test(e));
   // ----- A vault made by Neurodrill must never be read as its own source.
   if (!files.length || entries.includes(C.DATA_DIR)) return null;
   const readme = files.find((f) => README.test(f));
   const intro = readme ? await inside(folder, readme) : '';
   const isRepo = entries.includes('.git');
   const log = isRepo ? await git(folder, ['log', '--date=short',
      `-${C.COMMITS_SHOWN}`, '--pretty=%ad %s']) : '';
   const remote = isRepo
      ? (await git(folder, ['remote', 'get-url', 'origin']))
         .replace(/\/\/[^/@]*@/, '//') : '';
   const made = await madeWith(folder);
   const info = await stat(folder);
   const last = /^\d{4}-\d{2}-\d{2}/.exec(log)?.[0] ?? dayOf(info.mtime);
   const text = [
      `## PROJECT FOLDER: ${name}`,
      `Last changed: ${last}`,
      remote && `Repository: ${remote}`,
      `Files: ${files.slice(0, FILES_SHOWN).join(', ')}`,
      made && `Made with: ${made}`,
      log && `Recent commits:\n${log}`,
      intro && 'README starts:\n'
         + hideSecrets(intro).slice(0, C.README_CHARS),
   ].filter(Boolean).join('\n');
   return { source: `Project folder: ${name}`, date: last,
      text: clipLines(hideSecrets(text)) };
}

/** Collapse very long lines, such as badges and inline data. */
function clipLines(text: string): string {
   const LINE = 400;
   return text.split('\n').map((l) => l.length > LINE ? clip(l, LINE) : l)
      .join('\n');
}

/** Read every project below the given folders. */
export async function readProjects(
   folders: string[],
): Promise<{ chunks: Chunk[]; names: string[] }> {
   const found: Chunk[] = [];
   const names: string[] = [];
   for (const folder of folders) {
      const entries = await readdir(folder, { withFileTypes: true })
         .catch(() => []);
      for (const entry of entries) {
         if (!entry.isDirectory() || SKIP.test(entry.name)) continue;
         const chunk = await readProject(join(folder, entry.name),
            entry.name);
         if (!chunk) continue;
         found.push(chunk);
         names.push(entry.name);
      }
   }
   return { chunks: found, names };
}
