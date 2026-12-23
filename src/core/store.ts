// Reads and writes vault files straight from disk. Used by the CLI, and by
// the plugin for Neurodrill's own hidden folder.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, writeFile }
   from 'node:fs/promises';
import { dirname, join, parse, resolve, sep } from 'node:path';
import type { Store } from './types';

/** A vault on disk. Refuses paths that would leave it. */
export class DiskStore implements Store {
   readonly folder: string;

   constructor(folder: string) {
      this.folder = resolve(folder);
   }

   /** Absolute path of a vault file, checked to be inside the vault. */
   private full(path: string): string {
      const full = resolve(this.folder, path);
      if (full !== this.folder && !full.startsWith(this.folder + sep)) {
         throw new Error(`Outside the vault: ${path}`);
      }
      return full;
   }

   /** Read a file, or null when it is not there. */
   async read(path: string): Promise<string | null> {
      try {
         return await readFile(this.full(path), 'utf8');
      } catch (error) {
         // ----- a file that is locked must never pass for a missing one,
         // ----- or it would be written again without the person's words
         const { code } = error as NodeJS.ErrnoException;
         if (code === 'ENOENT' || code === 'ENOTDIR') return null;
         throw error;
      }
   }

   /** Write through a temporary file, so a crash never leaves half. */
   async write(path: string, text: string): Promise<void> {
      const full = this.full(path);
      await mkdir(dirname(full), { recursive: true });
      const draft = `${full}.tmp`;
      await writeFile(draft, text, 'utf8');
      await rename(draft, full);
   }

   /** Move a file to the vault's own bin, where Obsidian looks too. */
   async remove(path: string): Promise<void> {
      const full = this.full(path);
      if (!existsSync(full)) return;
      const { dir, name, ext } = parse(this.full(`.trash/${path}`));
      let bin = join(dir, name + ext);
      // ----- an earlier version may be in there already
      for (let i = 2; existsSync(bin); i++) {
         bin = join(dir, `${name} ${i}${ext}`);
      }
      await mkdir(dir, { recursive: true });
      await rename(full, bin);
   }

   /** Every Markdown file, skipping hidden folders. */
   async list(): Promise<string[]> {
      const out: string[] = [];
      const walk = async (folder: string): Promise<void> => {
         const entries = await readdir(join(this.folder, folder),
            { withFileTypes: true }).catch(() => []);
         for (const entry of entries) {
            if (entry.name.startsWith('.')) continue;
            const path = folder ? `${folder}/${entry.name}` : entry.name;
            if (entry.isDirectory()) await walk(path);
            else if (entry.name.endsWith('.md')) out.push(path);
         }
      };
      await walk('');
      return out;
   }
}
