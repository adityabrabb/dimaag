// Builds the Obsidian plugin (main.js) and the command line (neurodrill.mjs).
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { builtinModules } from 'node:module';
import { copyFile, mkdir, readFile, stat, writeFile }
   from 'node:fs/promises';
import { existsSync } from 'node:fs';

const builtins = builtinModules.flatMap((m) => [m, `node:${m}`]);
const common = { bundle: true, minify: false, target: 'es2022',
   logLevel: 'warning', legalComments: 'none' };

/** Fonts go inside the stylesheet, so nothing is fetched at run time. */
async function fonts() {
   const list = [['Neurodrill Rozha', 'normal', 'rozha'],
      ['Neurodrill Fell', 'normal', 'fell'],
      ['Neurodrill Fell', 'italic', 'fellit']];
   const rules = await Promise.all(list.map(async ([name, style, file]) => {
      const data = await readFile(`art/fonts/${file}.woff2`, 'base64');
      return `@font-face { font-family: '${name}'; font-style: ${style}; `
         + `src: url(data:font/woff2;base64,${data}) format('woff2'); }\n`;
   }));
   return rules.join('');
}

await mkdir('dist', { recursive: true });
await build({ ...common, entryPoints: ['src/cli/main.ts'],
   outfile: 'dist/neurodrill.mjs', platform: 'node', format: 'esm',
   // ----- One library can only be bundled from its module version, and
   // ----- another one asks for parts of Node the old way.
   mainFields: ['module', 'main'],
   banner: { js: '#!/usr/bin/env node\n'
      + 'import { createRequire } from \'node:module\';\n'
      + 'const require = createRequire(import.meta.url);' } });
// ----- the tests run the source, so make sure that the bundle starts too
execFileSync(process.execPath, ['dist/neurodrill.mjs'], { stdio: 'pipe' });

if (existsSync('src/plugin/main.ts')) {
   await build({ ...common, entryPoints: ['src/plugin/main.ts'],
      outfile: 'dist/main.js', platform: 'browser', format: 'cjs',
      external: ['obsidian', 'electron', ...builtins] });
   await copyFile('manifest.json', 'dist/manifest.json');
   await writeFile('dist/styles.css', await fonts()
      + await readFile('src/plugin/styles.css', 'utf8'));
   console.log(`main.js ${(await stat('dist/main.js')).size >> 10} KB`);
}
