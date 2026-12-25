// Remembers where the brain is, so that nobody has to type it again.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { realPath } from '../core/config';
import { DATA_DIR } from '../core/constants';

/** Where setup puts a brain, unless somebody says otherwise. */
export const USUAL = '~/brain';

/** The file in the home folder that says where the brain is. */
const noteFile = (): string => join(homedir(), '.neurodrill.json');

/** True for a folder that holds a brain. */
export function hasBrain(folder: string): boolean {
   return existsSync(join(folder, DATA_DIR));
}

/** The brain that was set up on this computer, if it is still there. */
export function lastBrain(): string | null {
   let saved: unknown;
   try {
      saved = (JSON.parse(readFileSync(noteFile(), 'utf8')) as
         { vault?: unknown } | null)?.vault;
   } catch {
      // ----- no such file yet, or a damaged one: the usual place is next
   }
   return [saved, realPath(USUAL)].find((folder): folder is string =>
      typeof folder === 'string' && hasBrain(folder)) ?? null;
}

/** Use this brain from now on, when no other is named. */
export function useBrain(folder: string): void {
   writeFileSync(noteFile(), `${JSON.stringify({ vault: folder })}\n`);
}
