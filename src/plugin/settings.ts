// The settings tab.
import { PluginSettingTab, Setting, type App } from 'obsidian';
import type NeurodrillPlugin from './main';
import { modelField, nameField, sourceFields } from './setup';

/** Settings saved by Obsidian. The rest lives next to the notes. */
export interface PluginData {
   /** Folder inside the vault, or empty for the whole vault. */
   home: string;
   openOnStart: boolean;
}

/** Where the person changes what is read and who thinks. */
export class NeurodrillSettings extends PluginSettingTab {
   constructor(app: App, private plugin: NeurodrillPlugin) {
      super(app, plugin);
   }

   display(): void {
      const { containerEl, plugin } = this;
      containerEl.empty();
      nameField(containerEl, plugin);
      new Setting(containerEl).setName('Folder for the brain')
         .setDesc('Leave empty to use the whole vault.')
         .addText((text) => {
            text.setValue(plugin.data.home);
            // ----- once it is whole, not after every letter; and then the
            // ----- fields below belong to another brain
            text.inputEl.addEventListener('change', () =>
               void plugin.moveHome(text.getValue())
                  .then(() => this.display()));
         });
      new Setting(containerEl).setName('Open the head on start')
         .addToggle((toggle) => toggle.setValue(plugin.data.openOnStart)
            .onChange((value) => {
               plugin.data.openOnStart = value;
               void plugin.saveData(plugin.data);
            }));
      new Setting(containerEl).setName('What it may read').setHeading();
      sourceFields(containerEl, plugin);
      new Setting(containerEl).setName('Thinking').setHeading();
      modelField(containerEl, plugin);
   }
}
