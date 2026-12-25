// The search box: type anything, or pick one of the lines under it.
import { TextPrompt } from '@clack/core';
import { answered } from './dialog';
import { bold, CREAM, FAINT, harmless, paint, PINK } from './paint';
import type { Suggestion } from './suggest';

const KEYS = '↑↓: pick   Tab: fill in   /: commands';
const NOTE_COLUMN = 14;

/** A line of text with a list under it that follows what is typed. */
class SearchPrompt extends TextPrompt {
   private offers: Suggestion[];
   private typed = '';
   /** Which offer is picked, or -1 for the line itself. */
   private place = -1;

   constructor(
      private suggest: (typed: string) => Suggestion[], private keys: string,
   ) {
      super({ render: () => this.draw(),
         // ----- Enter on an empty line is a slip, so nothing happens
         validate: () => this.choice() ? undefined : 'Type a question.' });
      this.offers = suggest('');
      this.on('userInput', (typed) => {
         if (typed === this.typed) return;
         this.typed = typed;
         this.offers = this.suggest(typed.trimStart());
         this.place = -1;
      });
      this.on('key', (_, { name }) => {
         const lines = this.offers.length + 1;
         if (name === 'down') this.place = (this.place + 2) % lines - 1;
         if (name === 'up') this.place = (this.place + lines) % lines - 1;
         if (name === 'tab' && this.offers.length) {
            const { value } = this.offers[Math.max(0, this.place)];
            this._clearUserInput();
            this._setUserInput(value, true);
         }
      });
      this.on('finalize', () => { this.value = this.choice(); });
   }

   /** What Enter would search for. */
   private choice(): string {
      return (this.offers[this.place]?.value ?? this.userInput).trim();
   }

   /** The whole box, as it looks right now. */
   private draw(): string {
      const bar = paint('│', FAINT);
      if (this.state === 'submit') return `${bar}\n${paint('◇', PINK)}  `
         + bold(harmless(this.choice()));
      if (this.state === 'cancel') return bar;
      const side = paint('│', PINK);
      return [bar, `${paint('◆', PINK)}  ${this.userInputWithCursor}`,
         ...this.offers.map(({ value, note }, i) => {
            const text = harmless(value).padEnd(note ? NOTE_COLUMN : 0);
            return `${side}  ${i === this.place ? bold(paint(text, CREAM))
               : paint(text, FAINT)}${note ? paint(`  ${note}`, FAINT) : ''}`;
         }),
         `${paint('└', PINK)}  ${paint(this.error || this.keys, FAINT)}`,
      ].join('\n');
   }
}

/** Ask for a question, a command, or the number of one of the results. */
export async function searchBox(
   suggest: (typed: string) => Suggestion[], results: number,
): Promise<string> {
   const keys = results ? `1-${results}: open that note   ${KEYS}` : KEYS;
   return await answered(new SearchPrompt(suggest, keys).prompt()) ?? '';
}
