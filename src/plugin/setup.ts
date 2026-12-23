// The first-run form, also used by the settings tab: what may be read.
import { Setting } from 'obsidian';
import { existsSync } from 'node:fs';
import { realPath } from '../core/config';
import { findClaude, localModels, whereItGoes } from '../core/model';
import type { Sources } from '../core/types';
import type NeurodrillPlugin from './main';

/** One kind of source and how to explain it. */
interface Row {
   key: keyof Sources;
   name: string;
   hint: string;
   example: string;
}

const ROWS: readonly Row[] = [
   { key: 'chats', name: 'Claude Code chats',
      hint: 'The folder where Claude Code keeps its logs.',
      example: '~/.claude/projects' },
   { key: 'projects', name: 'Projects folder',
      hint: 'A folder with one folder per project. Reads the README, file '
         + 'names and git log, not your code.',
      example: 'C:/code' },
   { key: 'notes', name: 'Notes and transcripts',
      hint: 'Folders of Markdown, text or subtitle files.',
      example: 'C:/saved reels' },
   { key: 'graphs', name: 'Graphify graphs',
      hint: 'Optional. A folder of projects with Graphify output in them.',
      example: 'C:/code' },
];

/** Split "a; b" into clean paths. */
function toPaths(value: string): string[] {
   return value.split(/[;\n]/).map((path) => path.trim()).filter(Boolean);
}

/** What to call the person, in their notes and under the head. */
export function nameField(el: HTMLElement, plugin: NeurodrillPlugin): void {
   new Setting(el).setName('Your name')
      .setDesc('Shown under the head and on the picture you save.')
      .addText((text) => text.setValue(plugin.brain.config.owner)
         .onChange((value) => {
            plugin.brain.config.owner = value;
            void plugin.brain.saveConfig();
         }));
}

/** A field for each source, saved as it is typed. */
export function sourceFields(el: HTMLElement, plugin: NeurodrillPlugin): void {
   const { brain } = plugin;
   for (const row of ROWS) {
      const setting = new Setting(el).setName(row.name).setDesc(row.hint);
      setting.addText((text) => {
         text.setPlaceholder(row.example)
            .setValue(brain.config.sources[row.key].join('; '))
            .onChange((value) => {
               const paths = toPaths(value);
               const lost = paths.filter((path) =>
                  !existsSync(realPath(path, brain.folder)));
               setting.setDesc(lost.length
                  ? `No folder at ${lost.join(', ')}` : row.hint);
               brain.config.sources[row.key] = paths;
               void brain.saveConfig();
            });
      });
   }
}

/** Which model does the thinking, from what this computer has. */
export function modelField(
   el: HTMLElement, plugin: NeurodrillPlugin, changed?: () => void,
): void {
   const { brain } = plugin;
   const claude = findClaude();
   new Setting(el).setName('Who does the thinking')
      .setDesc(claude ? 'Claude uses your own Claude Code login, so what is '
         + 'read goes to Anthropic. Ollama stays on this computer.'
         : 'Claude Code was not found on this computer. Ollama and filing '
         + 'by rule both work offline.')
      .addDropdown((list) => {
         const offer = (local: string[]): void => {
            const { model } = brain.config;
            const names: Record<string, string> = claude
               ? { haiku: 'Claude Haiku', sonnet: 'Claude Sonnet' } : {};
            for (const name of local) {
               names[`ollama:${name}`] = `Ollama, ${name}`;
            }
            names.off = 'Nobody, file by rule';
            names[model] ??= model;
            list.selectEl.empty();
            list.addOptions(names).setValue(model);
         };
         offer([]);
         void localModels().then(offer);
         list.onChange((value) => {
            brain.config.model = value;
            void brain.saveConfig();
            changed?.();
         });
      });
}

/** The first-run form with its one button. */
export function setupForm(
   el: HTMLElement, plugin: NeurodrillPlugin, start: () => void,
): void {
   const say = (): string => whereItGoes(plugin.brain.config.model);
   nameField(el, plugin);
   sourceFields(el, plugin);
   modelField(el, plugin, () => goes.setText(say()));
   const row = el.createDiv({ cls: 'neurodrill-start' });
   row.createEl('button', { cls: 'neurodrill-button is-main',
      text: 'Fill my head' }).addEventListener('click', start);
   const goes = row.createSpan({ text: say() });
}
