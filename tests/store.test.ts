// Files on disk: nothing outside the vault, and nothing deleted for good.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { DiskStore } from '../src/core/store';

let root = '';
before(async () => {
   root = await mkdtemp(join(tmpdir(), 'neurodrill-store-'));
});
after(() => rm(root, { recursive: true }));

test('the bin keeps every version of a removed note', async () => {
   const store = new DiskStore(root);
   for (const text of ['first', 'second']) {
      await store.write('Ideas/A.md', text);
      await store.remove('Ideas/A.md');
   }
   const bin = join(root, '.trash', 'Ideas');
   assert.equal(await readFile(join(bin, 'A.md'), 'utf8'), 'first');
   assert.equal(await readFile(join(bin, 'A 2.md'), 'utf8'), 'second');
   assert.deepEqual(await store.list(), []);
});

test('a path that leaves the vault is refused', async () => {
   const store = new DiskStore(join(root, 'vault'));
   await assert.rejects(store.read('../secret.md'), /Outside the vault/);
   await assert.rejects(store.write('../secret.md', 'x'), /Outside/);
   await assert.rejects(store.remove('../secret.md'), /Outside/);
});

test('a note that cannot be read never passes for a missing one', async () => {
   const store = new DiskStore(root);
   await mkdir(join(root, 'Folder.md'));
   await assert.rejects(store.read('Folder.md'));
   assert.equal(await store.read('Nothing.md'), null);
});
