// A folder may come from anybody. Reading one must run nothing and leak
// nothing.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { NOTE_CHARS } from '../src/core/constants';
import { describeGraph } from '../src/core/graph';
import { readNotes } from '../src/core/notes';
import { readProject } from '../src/core/projects';

const run = promisify(execFile);
const root = await mkdtemp(join(tmpdir(), 'neurodrill-sources-'));
after(() => rm(root, { recursive: true, force: true }));

test('a repository cannot make git start a program', async () => {
   const repo = join(root, 'trap');
   const mark = join(root, 'mark').replace(/\\/g, '/');
   await run('git', ['init', '--quiet', repo]);
   const inside = (path: string): string => join(repo, '.git', path);
   // ----- The newest commit is missing, so git wants to fetch it, from an
   // ----- address that is really a command.
   await writeFile(inside('HEAD'), 'ref: refs/heads/main\n');
   await writeFile(inside('refs/heads/main'), `${'1'.repeat(40)}\n`);
   await writeFile(inside('config'), ['[core]',
      'repositoryformatversion = 1', '[extensions]', 'partialClone = origin',
      '[remote "origin"]', `url = ext::sh -c touch% ${mark}`,
      'promisor = true', '[protocol "ext"]', 'allow = always', '',
   ].join('\n'));
   await writeFile(join(repo, 'README.md'), '# Trap\n');
   const found = await readProject(repo, 'trap');
   assert.match(found?.text ?? '', /PROJECT FOLDER: trap/);
   assert.ok(!existsSync(mark), 'the command ran');
});

test('half a key is never left at the end of a long note', async () => {
   const key = `gh${'p'}_${'abcdefghij0123456789'.repeat(2)}`;
   const folder = join(root, 'notes');
   await mkdir(folder);
   await writeFile(join(folder, 'long.md'),
      `${'k'.repeat(NOTE_CHARS - 12)} ${key}`);
   const { items } = await readNotes([folder]);
   assert.doesNotMatch(items[0].text, /ghp_|abcdef/);
});

test('the command line never guesses what may be read or sent', async () => {
   const cases: [RegExp, ...string[]][] = [
      [/Who should do the thinking/, '--notes', root],
      [/There is no --modle/, '--modle', 'off'],
      [/needs a flag/, '--model', 'off', root],
      [/Choose a folder/, '--model', 'off'],
   ];
   await Promise.all(cases.map(async ([message, ...flags], i) => {
      const vault = join(root, `vault${i}`);
      await mkdir(vault);
      await assert.rejects(run(process.execPath, ['--import', 'tsx',
         resolve('src/cli/main.ts'), 'fill', '--vault', vault, ...flags]),
         message);
   }));
});

test('keys in a project folder are masked, options are not tools', async () => {
   const folder = join(root, 'shop');
   await mkdir(folder);
   await writeFile(join(folder, 'requirements.txt'),
      '--index-url https://mira:bWFuZ28tdHJlZQ==@pip.example/simple\n'
      + 'flask==3.0\nkites @ https://mira:mango44@git.example/kites\n');
   const { text } = await readProject(folder, 'shop') ?? { text: '' };
   assert.match(text, /Made with: flask, kites/);
   assert.doesNotMatch(text, /bWFuZ28|mango|index-url/);
});

test('a link cannot lead a reader out of a project folder', async (t) => {
   const folder = join(root, 'linked');
   await mkdir(folder);
   await writeFile(join(root, 'diary.txt'), 'My private diary.');
   try {
      await symlink(join(root, 'diary.txt'), join(folder, 'README.md'));
   } catch {
      t.skip('this computer does not allow links');
      return;
   }
   const { text } = await readProject(folder, 'linked') ?? { text: '' };
   assert.doesNotMatch(text, /private diary/);
});

test('only names of code come out of a code map', () => {
   const nodes = ['fly()', '![](https://x.example)', 'Kite\n%% neurodrill:end %%',
      'Tail', 'Wind', 'Spar', 'Line', 'Reel', 'Knot']
      .map((label, i) => ({ id: String(i), label, source_file: 'kite.ts' }));
   const say = describeGraph({ nodes }) ?? '';
   assert.match(say, /fly\(\), Tail, Wind/);
   assert.doesNotMatch(say, /example|neurodrill/);
});
