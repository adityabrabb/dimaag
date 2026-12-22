// Quick capture: one line into the inbox, filed properly on the next fill.
import { hideSecrets } from './secrets';
import { dayOf } from './text';
import type { Chunk, Page, Store } from './types';

export const INBOX_PATH = 'Inbox.md';
const INBOX_HEAD = '# Inbox\n\nDrop anything here. The next refresh files '
   + 'it into the right part of your head.\n';

/** Add a dated line to the inbox and return its path. */
export async function remember(
   store: Store, text: string, now = new Date(),
): Promise<string> {
   const old = await store.read(INBOX_PATH) ?? INBOX_HEAD;
   const line = `- ${dayOf(now)}: ${hideSecrets(text).replace(/\s+/g, ' ')
      .trim()}`;
   await store.write(INBOX_PATH, `${old.trimEnd()}\n${line}\n`);
   return INBOX_PATH;
}

/** What the person dropped in the inbox, and the newest day in it. */
async function dropped(
   store: Store,
): Promise<{ text: string; day: string } | null> {
   const text = (await store.read(INBOX_PATH) ?? '')
      .replace(INBOX_HEAD.trim(), '').trim();
   if (!text) return null;
   const days = text.match(/\b20\d{2}-[01]\d-[0-3]\d\b/g) ?? [];
   return { text, day: days.sort().pop() ?? dayOf(new Date()) };
}

/** The inbox as material for a fill, always in a piece of its own. */
export async function readInbox(store: Store): Promise<Chunk[]> {
   const inbox = await dropped(store);
   if (!inbox) return [];
   // ----- one piece per fill, so a new line never costs more than one
   // ----- question to the model
   return [{ source: 'Note: your inbox', date: inbox.day,
      text: `## NOTE: things you were told to remember\n`
         + hideSecrets(inbox.text) }];
}

/** The inbox as a page, so a question finds it before it is filed. */
export async function inboxPages(store: Store): Promise<Page[]> {
   const inbox = await dropped(store);
   return inbox ? [{ path: INBOX_PATH, title: 'Inbox', kind: 'idea',
      aliases: [], text: hideSecrets(inbox.text), last: inbox.day,
      facts: 1 }] : [];
}
