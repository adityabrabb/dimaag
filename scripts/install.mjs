// Copies the built plugin into a vault: node scripts/install.mjs <vault>
import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const vault = process.argv[2];
if (!vault) throw new Error('Which vault? node scripts/install.mjs <vault>');
const home = join(vault, '.obsidian', 'plugins', 'neurodrill');
await mkdir(home, { recursive: true });
for (const file of ['main.js', 'manifest.json', 'styles.css']) {
   await copyFile(join('dist', file), join(home, file));
}
console.log(`Installed in ${home}`);
