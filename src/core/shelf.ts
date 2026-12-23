// The notes already in the vault, and safe ways to replace them.
import * as C from './constants';
import * as P from './pages';
import { nameKey, unix } from './text';
import type { Entity, Store } from './types';

const TICKED_PATH = `${C.DATA_DIR}/ticked.json`;

/** A note as it was before this run. */
interface Old {
   path: string;
   text: string;
}

/** Windows and macOS treat "App.md" and "app.md" as one file. */
function same(path: string): string {
   return path.toLowerCase();
}

/** The same key for "Projects/Kite Shop.md" and "Projects/kite-shop.md". */
function loose(path: string): string {
   const cut = path.lastIndexOf('/') + 1;
   return same(path.slice(0, cut)) + nameKey(path.slice(cut, -'.md'.length));
}

/** Every existing note, waiting to be replaced or swept. */
export class Shelf {
   /** Tasks the person has ticked, now or on an earlier run. */
   readonly ticked = new Set<string>();
   private notes = new Map<string, Old>();
   private byName = new Map<string, Old>();

   private constructor(private store: Store) {}

   /** Read the whole vault once. */
   static async open(store: Store): Promise<Shelf> {
      const shelf = new Shelf(store);
      const before = await store.read(TICKED_PATH);
      try {
         for (const task of JSON.parse(before ?? '[]') as string[]) {
            shelf.ticked.add(task);
         }
      } catch {
         // ----- a damaged list only means old ticks are read again
      }
      for (const path of await store.list()) {
         const text = unix(await store.read(path) ?? '');
         const old = { path, text };
         shelf.notes.set(same(path), old);
         shelf.byName.set(loose(path), old);
         P.tickedIn(text).forEach((task) => shelf.ticked.add(task));
      }
      await store.write(TICKED_PATH, JSON.stringify([...shelf.ticked]));
      return shelf;
   }

   /** The note for a thing, under any name it has had. */
   private find(entity: Entity): Old | undefined {
      const paths = [entity.name, ...entity.aliases]
         .map((name) => P.pathOf(entity.kind, name));
      return paths.map((path) => this.notes.get(same(path))).find(Boolean)
         ?? paths.map((path) => this.byName.get(loose(path)))
            .find((old) => old && this.notes.has(same(old.path)));
   }

   /** What the person wrote on a thing's note themselves. */
   ownWords(entity: Entity): string {
      const old = this.find(entity);
      return old ? P.ownWords(old.text).trim() : '';
   }

   /** Replace the note of a thing, moving it when its name changed. */
   async putEntity(entity: Entity, block: string): Promise<void> {
      await this.put(P.pathOf(entity.kind, entity.name),
         P.frontmatter(entity), block, this.find(entity));
   }

   /** Replace a note, touching the disk only when something changed. */
   async put(
      path: string, head: string, block: string,
      old = this.notes.get(same(path)),
   ): Promise<void> {
      // ----- Read again, because a refresh can take minutes and the person
      // ----- may have written in this note since it began.
      const before = await this.store.read(old?.path ?? path);
      const text = P.assemble(head, block, before && unix(before));
      const moved = old !== undefined && old.path !== path;
      const sameFile = moved && same(old.path) === same(path);
      // ----- "app.md" has to go before "App.md" can take its place
      if (sameFile) await this.store.remove(old.path);
      if (moved || before !== text) await this.store.write(path, text);
      if (moved && !sameFile) await this.store.remove(old.path);
      if (old) this.notes.delete(same(old.path));
      this.notes.delete(same(path));
   }

   /** Remove notes Neurodrill wrote that nothing stands behind any more. */
   async sweep(): Promise<void> {
      for (const { path } of this.notes.values()) {
         const text = unix(await this.store.read(path) ?? '');
         const ours = text.includes(C.BLOCK_START);
         if (ours && !P.isTouched(text)) await this.store.remove(path);
      }
   }
}
