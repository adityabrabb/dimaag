// Text helpers: words, sentences, names and dates. Pure functions only.

const STOP = new Set((
   'a about above after again against all also am an and any are as at be '
   + 'because been before being below between both but by can cannot could '
   + 'did do does doing done down during each few for from further get gets '
   + 'got had has have having he her here hers him his how i if in into is '
   + 'it its itself just let like ll m made make makes many may me might '
   + 'more most much must my need needs no nor not now of off on once one '
   + 'only or other our out over own per re s same see she should so some '
   + 'still such t than that the their them then there these they this '
   + 'those through to too two under until up us use used uses using ve '
   + 'very via want was way we well were what when where which while who '
   + 'whom why will with within without would yes yet you your yours first '
   + 'last next every never always really even already something anything '
   + 'everything thing things lot etc ok okay please'
).split(' '));

/** A word may end in symbols, as C++ and C# do. */
const WORD = new RegExp("(?:[\\p{L}\\p{N}][\\p{L}\\p{M}\\p{N}_'’.-]*"
   + '[\\p{L}\\p{M}\\p{N}]|[\\p{L}\\p{N}])(?:[+#]{1,2}(?![\\p{L}\\p{N}+#]))?',
   'gu');
const MIN_WORD = 3;
/** A "<" that could open a tag, with the backslashes in front of it. */
const TAG = /(\\*)<(?=[a-z/!?])/gi;

/** Underscores around words, in any script, but not the ones inside. */
const EMPHASIS = new RegExp('(?<![\\p{L}\\p{M}\\p{N}_])_{1,3}(?=[\\p{L}\\p{N}])'
   + '|(?<=[\\p{L}\\p{M}\\p{N}])_{1,3}(?![\\p{L}\\p{M}\\p{N}_])', 'gu');

/** Notes synced through Windows may end their lines in two characters. */
export function unix(text: string): string {
   return text.replace(/\r\n/g, '\n');
}

/**
 * Text from other people's files must stay text inside a note: one line,
 * with nothing that loads from the web, runs, or closes Neurodrill's block.
 * Only marks change, never a word, so a ticked task is still recognised.
 */
export function tame(text: string): string {
   const flat = text.replace(/\s*\n\s*/g, ' ').replace(/!+\[/g, '[')
      .replace(/%{2,}/g, '%');
   if (flat.search(TAG) < 0) return flat;
   // ----- Inside `code` the backslash would show, so the ticks go. An odd
   // ----- number of backslashes means that the tag is text already.
   return flat.replace(/`/g, '').replace(TAG, (all, slashes: string) =>
      slashes.length % 2 ? all : `${slashes}\\<`);
}

/** Strip a plural so "kites" and "kite" count as the same word. */
export function stem(word: string): string {
   if (word.length > 5 && word.endsWith('ies')) {
      return `${word.slice(0, -3)}y`;
   }
   if (word.length > 4 && /(ss|sh|ch|x|z)es$/.test(word)) {
      return word.slice(0, -2);
   }
   if (word.length > 3 && /[^sui]s$/.test(word)) return word.slice(0, -1);
   return word;
}

/** Meaningful words of a string, in order, stemmed and lower-cased. */
export function words(text: string, least = MIN_WORD): string[] {
   const out: string[] = [];
   for (const match of text.matchAll(WORD)) {
      const low = match[0].replace(/['’]s$/, '').toLowerCase();
      if (low.length < least && !/\p{Lo}|[+#]$/u.test(low)) continue;
      if (STOP.has(low) || /^[\d.,:%+#-]+$/.test(low)) continue;
      out.push(stem(low));
   }
   return out;
}

/** Remove Markdown decoration, leaving text a person would read. */
export function plain(markdown: string): string {
   return markdown
      .replace(/^---\n[\s\S]*?\n---\n/, '')
      .replace(/%%[\s\S]*?%%/g, '')
      .replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, '')
      .replace(/!\[\[[^\]]*\]\]/g, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^\s*>\s?(\[![^\]]*\][+-]?)?/gm, '')
      .replace(/^\s*(?:[-*+]|\d+\.)\s+(\[.\]\s+)?/gm, '')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\\(?=<)/g, '')
      .replace(/[*`~]{1,3}(?=\S)|(?<=\S)[*`~]{1,3}/g, '')
      // ----- but the ones inside snake_case are part of a name
      .replace(EMPHASIS, '');
}

/** Split readable text into sentences worth quoting. */
export function sentences(text: string): string[] {
   const out: string[] = [];
   for (const line of text.split('\n')) {
      for (const part of line.split(/(?<=[.!?।;])\s+/)) {
         const trimmed = part.trim();
         if (trimmed.length >= 14) out.push(trimmed);
      }
   }
   return out;
}

/** Shorten to a limit without cutting a word in half. */
export function clip(text: string, limit: number): string {
   const flat = text.replace(/\s+/g, ' ').trim();
   if (flat.length <= limit) return flat;
   const cut = flat.slice(0, limit - 1);
   const space = cut.lastIndexOf(' ');
   return `${cut.slice(0, space > limit * 0.6 ? space : cut.length)}…`;
}

/** Keep the start and the end of a long message, where the point lives. */
export function ends(text: string, limit: number): string {
   const flat = text.replace(/\n{2,}/g, '\n').trim();
   if (flat.length <= limit) return flat;
   const head = Math.round(limit * 0.6);
   return `${flat.slice(0, head)} […] ${flat.slice(head - limit)}`;
}

/** A name as a safe file name on Windows, macOS and Linux. */
export function fileName(name: string): string {
   const safe = name
      .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[. ]+|[. ]+$/g, '');
   const short = safe.slice(0, 80).trim();
   return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(short)
      ? `${short} note` : short || 'Untitled';
}

/** A key that treats "Kite-Shop App" and "kite shop app" as equal. */
export function nameKey(name: string): string {
   return name.toLowerCase().normalize('NFKD')
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

/** True for a real calendar day written as YYYY-MM-DD. */
export function isDay(value: string): boolean {
   if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
   const time = Date.parse(`${value}T00:00:00Z`);
   return Number.isFinite(time)
      && new Date(time).toISOString().startsWith(value);
}

/** Local calendar day of a date, as YYYY-MM-DD. */
export function dayOf(date: Date): string {
   const pad = (n: number): string => String(n).padStart(2, '0');
   return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
      + `-${pad(date.getDate())}`;
}

/** Whole days from one ISO day to another. Negative means the past. */
export function daysBetween(from: string, to: string): number {
   const DAY_MS = 86400000;
   return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

/** Small stable hash for cache keys and repeatable randomness. */
export function hash(text: string): string {
   let a = 0xdeadbeef;
   let b = 0x41c6ce57;
   for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
   }
   a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b, 3266489909);
   b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a, 3266489909);
   return (b >>> 0).toString(16).padStart(8, '0')
      + (a >>> 0).toString(16).padStart(8, '0');
}
