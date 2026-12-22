// Turns the brief into things a head would say.
import { PARTS } from '../core/constants';
import { clip, dayOf, daysBetween } from '../core/text';
import type { Brief, Kind, Lead } from '../core/types';
import type { Speech } from './bubble';

const SAY = 190;
const QUOTE = 160;
const MOST = 9;
const URGENT_DAYS = 7;

/** "today", "tomorrow" or "in 5 days". */
export function whenIs(date: string, today: string): string {
   const away = daysBetween(today, date);
   if (away <= 0) return 'today';
   return away === 1 ? 'tomorrow' : `in ${away} days`;
}

/** A day the way people write it: 22 December. */
export function longDay(date: string): string {
   return new Date(`${date}T12:00:00`).toLocaleDateString('en-GB',
      { day: 'numeric', month: 'long' });
}

/** One forgotten match, with a quote from each side. */
function leadSpeech(lead: Lead): Speech {
   return { kicker: 'You forgot you had this',
      head: clip(lead.why, SAY),
      proof: [{ quote: clip(lead.quoteA, QUOTE), page: lead.a },
         { quote: clip(lead.quoteB, QUOTE), page: lead.b }] };
}

/** Everything worth saying today, most pressing first. */
export function briefing(brief: Brief, today = dayOf(new Date())): Speech[] {
   const ahead = brief.due.filter((d) => d.date >= today);
   const due: Speech[] = ahead.map((d) => ({
      kicker: `Due ${whenIs(d.date, today)}, ${longDay(d.date)}`,
      head: clip(d.what, SAY), links: [{ title: d.page, path: d.page }],
      body: '[1]' }));
   const open: Speech[] = brief.open.map((o) => ({
      kicker: 'You left this open', head: clip(o.what, SAY),
      links: [{ title: o.page, path: o.page }], body: '[1]' }));
   const leads = brief.leads.map(leadSpeech);
   const urgent = ahead.filter((d) =>
      daysBetween(today, d.date) <= URGENT_DAYS).length;
   const out = due.splice(0, Math.min(2, urgent));
   while (out.length < MOST && (leads.length || open.length || due.length)) {
      for (const list of [leads, open, due]) {
         const next = list.shift();
         if (next) out.push(next);
      }
   }
   return out.length ? out.slice(0, MOST) : [{ kicker: 'Nothing pressing',
      head: 'Ask me something you once knew.' }];
}

/** The line under the title: what the head was measured from. */
export function measured(owner: string, brief: Brief): string {
   const { chats, projects, saves } = brief.sources;
   const from = [[chats, 'chat'], [projects, 'project'], [saves, 'save']]
      .filter(([n]) => n)
      .map(([n, what]) => `${n} ${what}${n === 1 ? '' : 's'}`);
   const list = from.length > 1
      ? `${from.slice(0, -1).join(', ')} and ${from[from.length - 1]}`
      : from[0] ?? 'your notes';
   const who = owner.trim() ? `The head of ${owner.trim()}` : 'This head';
   return `${who}, measured ${longDay(
      dayOf(new Date(brief.built)))} from ${list}.`;
}

/** The caption for one part, with its name on the 1842 chart. */
export function captionFor(kind: Kind): string {
   const part = PARTS.find((p) => p.kind === kind) ?? PARTS[0];
   return `${part.folder}. The 1842 chart calls this spot ${part.faculty}.`;
}
