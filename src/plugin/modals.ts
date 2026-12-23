// Two small windows: ask a question, and remember something.
import { Modal, Notice, Setting, type App } from 'obsidian';

/** A window with one line to type in. */
class LineModal extends Modal {
   private value = '';

   constructor(
      app: App, private title: string, private button: string,
      private done: (text: string) => void,
   ) {
      super(app);
   }

   onOpen(): void {
      this.setTitle(this.title);
      const finish = (): void => {
         const text = this.value.trim();
         if (!text) return;
         this.close();
         this.done(text);
      };
      new Setting(this.contentEl)
         .addText((text) => {
            text.onChange((value) => { this.value = value; });
            text.inputEl.addClass('neurodrill-line');
            text.inputEl.addEventListener('keydown', (event) => {
               if (event.key === 'Enter') finish();
            });
         })
         .addButton((button) => button.setButtonText(this.button).setCta()
            .onClick(finish));
   }

   onClose(): void {
      this.contentEl.empty();
   }
}

/** Ask the brain from anywhere in Obsidian. */
export class AskModal extends LineModal {
   constructor(app: App, done: (question: string) => void) {
      super(app, 'Ask your head', 'Ask', done);
   }
}

/** Drop a line into the inbox. */
export class RememberModal extends LineModal {
   constructor(app: App, done: (text: string) => void) {
      super(app, 'Remember something', 'Remember', (text) => {
         done(text);
         new Notice('Saved. The next refresh files it.');
      });
   }
}
