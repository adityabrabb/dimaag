// Neurodrill for Obsidian: a second brain that fills itself.
import { FileSystemAdapter, Plugin } from 'obsidian';
import { Brain } from './brain';
import { AskModal, RememberModal } from './modals';
import { NeurodrillSettings, type PluginData } from './settings';
import { cleanHome } from './vault-store';
import { HeadView, VIEW_TYPE } from './view';

const CROWDED_VAULT = 5;

/** The plugin itself: one brain, one view, four commands. */
export default class NeurodrillPlugin extends Plugin {
   brain!: Brain;
   data: PluginData = { home: '', openOnStart: true };

   /** Load settings, then add the view and commands. */
   async onload(): Promise<void> {
      const saved = await this.loadData() as PluginData | null;
      this.data = { ...this.data, ...saved };
      this.brain = new Brain(this.app, this.data.home);
      this.registerView(VIEW_TYPE, (leaf) => new HeadView(leaf, this));
      this.addRibbonIcon('brain', 'Open your head', () =>
         void this.openHead());
      this.addCommand({ id: 'open', name: 'Open your head',
         callback: () => void this.openHead() });
      this.addCommand({ id: 'refresh', name: 'Refresh the brain',
         callback: () => void this.openHead().then((v) => v?.fill()) });
      this.addCommand({ id: 'ask', name: 'Ask a question',
         callback: () => new AskModal(this.app, (question) =>
            void this.openHead().then((v) => v?.ask(question))).open() });
      this.addCommand({ id: 'remember', name: 'Remember something',
         callback: () => new RememberModal(this.app, (text) =>
            void this.brain.remember(text)).open() });
      this.addCommand({ id: 'picture', name: 'Save the head as a picture',
         callback: () => void this.openHead().then((v) => v?.picture()) });
      this.addSettingTab(new NeurodrillSettings(this.app, this));
      this.app.workspace.onLayoutReady(() => void this.start(!saved));
   }

   /** After Obsidian has loaded: pick a home, load, show the head. */
   private async start(firstTime: boolean): Promise<void> {
      const { adapter } = this.app.vault;
      if (firstTime) {
         // ----- A vault already in use keeps its own folders; the brain
         // ----- moves into one folder of its own.
         const crowded = this.app.vault.getMarkdownFiles().length
            > CROWDED_VAULT && !await adapter.exists('.neurodrill');
         if (crowded) this.data.home = 'Neurodrill';
         await this.saveData(this.data);
         this.brain = new Brain(this.app, this.data.home);
         // ----- offer the notes that are already here as the first source
         if (crowded && adapter instanceof FileSystemAdapter) {
            this.brain.config.sources.notes = [adapter.getBasePath()];
         }
      }
      await this.brain.load();
      if (this.data.openOnStart) await this.openHead();
   }

   /** Point the brain at another folder, and draw what is in there. */
   async moveHome(typed: string): Promise<void> {
      this.data.home = cleanHome(typed);
      await this.saveData(this.data);
      this.brain = new Brain(this.app, this.data.home);
      await this.brain.load();
      for (const { view } of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
         if (view instanceof HeadView) view.build();
      }
   }

   /** Show the head, reusing its tab when there is one. */
   async openHead(): Promise<HeadView | null> {
      const { workspace } = this.app;
      const open = workspace.getLeavesOfType(VIEW_TYPE)[0];
      const leaf = open ?? workspace.getLeaf('tab');
      if (!open) {
         await leaf.setViewState({ type: VIEW_TYPE, active: true });
      }
      await workspace.revealLeaf(leaf);
      return leaf.view instanceof HeadView ? leaf.view : null;
   }
}
