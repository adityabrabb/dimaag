// Reads notes straight from the disk and writes them through Obsidian.
import { join } from 'node:path';
import { FileSystemAdapter, normalizePath, type App, type TFile }
   from 'obsidian';
import type { Store } from '../core/types';

/** A folder name as typed, without stray slashes. Empty is the vault. */
export function cleanHome(typed: string): string {
   const path = normalizePath(typed.trim());
   return path === '/' ? '' : path;
}

/**
 * A vault, or one folder of it, seen from inside Obsidian. When another
 * program changes hundreds of notes at once, Obsidian can miss some, so
 * the disk is asked what is there and Obsidian is only told.
 */
export class VaultStore implements Store {
   readonly folder: string;
   private home: string;

   constructor(private app: App, home = '') {
      const { adapter } = app.vault;
      this.home = cleanHome(home);
      this.folder = adapter instanceof FileSystemAdapter
         ? join(adapter.getBasePath(), this.home) : '';
   }

   /** Vault path for a path inside the home folder. */
   private full(path: string): string {
      return normalizePath(this.home ? `${this.home}/${path}` : path);
   }

   /** Obsidian does not index names that start with a dot. */
   private hidden(path: string): boolean {
      return path.split('/').some((part) => part.startsWith('.'));
   }

   /** Read a file, or null when it is not there. */
   async read(path: string): Promise<string | null> {
      const { adapter } = this.app.vault;
      const full = this.full(path);
      return await adapter.exists(full) ? adapter.read(full) : null;
   }

   /** The file as Obsidian knows it, after a nudge if it missed one. */
   async file(path: string): Promise<TFile | null> {
      const { vault } = this.app;
      const full = this.full(path);
      const known = vault.getFileByPath(full);
      if (known || !await vault.adapter.exists(full)) return known;
      await vault.adapter.write(full, await vault.adapter.read(full));
      return vault.getFileByPath(full);
   }

   /** Create or replace a file, making folders on the way. */
   async write(path: string, text: string): Promise<void> {
      const { vault } = this.app;
      const full = this.full(path);
      const file = this.hidden(full) ? null : await this.file(path);
      if (file) {
         await vault.process(file, () => text);
         return;
      }
      const folder = full.split('/').slice(0, -1).join('/');
      if (folder && !await vault.adapter.exists(folder)) {
         await vault.adapter.mkdir(folder);
      }
      await vault.adapter.write(full, text);
   }

   /** Move a note to the bin the user chose in Obsidian. */
   async remove(path: string): Promise<void> {
      const file = await this.file(path);
      if (file) await this.app.fileManager.trashFile(file);
   }

   /** Every note in the home folder, as paths inside it. */
   async list(): Promise<string[]> {
      const { adapter } = this.app.vault;
      const start = this.home ? `${this.home}/` : '';
      const out: string[] = [];
      const walk = async (folder: string): Promise<void> => {
         const inside = await adapter.list(folder);
         out.push(...inside.files.filter((file) => file.endsWith('.md')));
         for (const next of inside.folders) {
            if (!this.hidden(next)) await walk(next);
         }
      };
      if (!this.home || await adapter.exists(this.home)) {
         await walk(this.home || '/');
      }
      return out.map((path) => path.slice(start.length));
   }

   /** Time of the last change, or 0 when there is no file. */
   async changed(path: string): Promise<number> {
      const info = await this.app.vault.adapter.stat(this.full(path));
      return info?.mtime ?? 0;
   }
}
