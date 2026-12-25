// Puts one MCP server into the settings of another program, or takes it out
// again. Everything else in the file belongs to somebody else, so the result
// is read back, and thrown away when any other setting has changed.
import { extname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
   applyEdits, modify, parse as parseJson, type ParseError,
} from 'jsonc-parser';
import { parseDocument } from 'yaml';

const NAME = 'neurodrill';
const TOML_START = '# neurodrill:start';
const TOML_END = '# neurodrill:end';

type Table = Record<string, unknown>;

/** Where the servers are listed: the keys that lead there, and how. */
interface Place {
   keys: string[];
   /** True for a list of servers, false when each has its name as key. */
   list: boolean;
}

/** One way of writing settings down. */
interface Format {
   parse: (text: string) => unknown;
   /** Change one value and return the new text. No value takes it out. */
   change: (text: string, path: (string | number)[], value?: object) => string;
}

/** The line ending that a text uses. */
const eolOf = (text: string): string => text.includes('\r\n') ? '\r\n' : '\n';

/** Commas and comments that are not strictly JSON are fine here. */
const JSONC: Format = {
   parse: (text) => {
      const errors: ParseError[] = [];
      const settings: unknown = parseJson(text || '{}', errors,
         { allowTrailingComma: true });
      if (errors.length) throw new Error('its settings have a mistake in them');
      return settings;
   },
   change: (text, path, value) => {
      const indent = /^([ \t]+)\S/m.exec(text)?.[1] ?? '  ';
      return applyEdits(text || '{}\n', modify(text || '{}\n', path, value,
         { formattingOptions: { eol: eolOf(text),
            insertSpaces: !indent.startsWith('\t'), tabSize: indent.length },
         isArrayInsertion: false }));
   },
};

const YAML: Format = {
   parse: (text) => {
      const settings = parseDocument(text);
      if (settings.errors.length) {
         throw new Error('its settings have a mistake in them');
      }
      return (settings.toJS() as unknown) ?? {};
   },
   change: (text, path, value) => {
      const settings = parseDocument(text);
      if (value) settings.setIn(path, settings.createNode(value));
      else settings.deleteIn(path);
      return settings.toString({ lineWidth: 0 })
         .replace(/\n/g, eolOf(text));
   },
};

/** True for a table of names and values. */
function isTable(value: unknown): value is Table {
   return typeof value === 'object' && value !== null
      && !Array.isArray(value);
}

/** The value at the end of some keys, if there is one. */
function valueAt(settings: unknown, keys: string[]): unknown {
   return keys.reduce((value: unknown, key) =>
      isTable(value) ? value[key] : undefined, settings);
}

/** The first place that is in the settings, or else the last. */
function findPlace(settings: unknown, under: string[]): Place {
   const places = under.map((path) => ({ list: path.endsWith('[]'),
      keys: path.replace('[]', '').split('/') }));
   return places.find(({ keys }) => valueAt(settings, keys) !== undefined)
      ?? places[places.length - 1];
}

/** Where Neurodrill is among the servers, or would be when it is new. */
function keyIn(settings: unknown, { keys, list }: Place): string | number {
   if (!list) return NAME;
   const servers = (valueAt(settings, keys) ?? []) as { name?: unknown }[];
   const found = servers.findIndex((server) => server.name === NAME);
   return found < 0 ? servers.length : found;
}

/** Split settings into Neurodrill's own entry and everything else. */
function split(settings: unknown, place: Place): [unknown, unknown] {
   const others = structuredClone(settings) as Table;
   const servers = valueAt(others, place.keys);
   const key = keyIn(others, place);
   let own: unknown;
   if (Array.isArray(servers)) {
      [own] = servers.splice(Number(key), 1) as unknown[];
   }
   else if (isTable(servers)) {
      own = servers[key];
      Reflect.deleteProperty(servers, key);
   }
   // ----- an empty list means the same as no list
   for (let keys = place.keys; keys.length; keys = keys.slice(0, -1)) {
      const parent = valueAt(others, keys.slice(0, -1)) as Table | undefined;
      const last = keys[keys.length - 1];
      if (parent && !Object.keys(parent[last] ?? {}).length) {
         Reflect.deleteProperty(parent, last);
      }
   }
   return [own, others];
}

/** Stop unless the way to the servers has the shape it should have. */
function mustFit(settings: unknown, { keys, list }: Place): void {
   const fits = isTable(settings) && keys.every((_, i) => {
      const value = valueAt(settings, keys.slice(0, i + 1));
      return value === undefined || (list && i === keys.length - 1
         ? Array.isArray(value) && value.every(isTable) : isTable(value));
   });
   if (!fits) throw new Error('its settings are not what I expected');
}

/**
 * TOML is only ever added to, as a block of its own at the end. A table may
 * be opened anywhere, so that needs no understanding of the rest, as long
 * as the servers are not written down in one line.
 */
function inToml(text: string, under: string, entry: object | null): string {
   const eol = eolOf(text);
   const rest = text.replace(new RegExp(`(?:\\r?\\n)?${TOML_START}`
      + `[\\s\\S]*?${TOML_END}\\r?\\n`), '');
   if (!entry) return rest;
   const list = under.endsWith('[]');
   const key = under.replace('[]', '');
   if (new RegExp(`^\\s*(?:${key}\\s*=|\\[?\\s*${key}\\s*\\.\\s*["']?`
      + `${NAME}["']?\\s*[\\].])`, 'm').test(rest)) {
      throw new Error(`its ${key} can only be changed by hand`);
   }
   // ----- a text or a list of texts looks the same in JSON and TOML
   const values = Object.entries(entry).map(([name, value]) =>
      `${name} = ${JSON.stringify(value)}`);
   return rest + (rest && !rest.endsWith('\n') ? eol : '')
      + ['', TOML_START, list ? `[[${key}]]` : `[${key}.${NAME}]`, ...values,
         TOML_END, ''].slice(rest ? 0 : 1).join(eol);
}

/**
 * The text of a settings file with Neurodrill among the MCP servers, or
 * without it when there is no entry. Throws when it cannot be done without
 * a doubt, with a reason that fits after "Left alone:".
 */
export function withServer(
   text: string, file: string, under: string[], entry: object | null,
): string {
   if (extname(file) === '.toml') return inToml(text, under[0], entry);
   const { parse, change } = extname(file) === '.yaml' ? YAML : JSONC;
   const before = parse(text);
   const place = findPlace(before, under);
   mustFit(before, place);
   const [own, others] = split(before, place);
   if (isDeepStrictEqual(own, entry ?? undefined)) return text;
   const after = change(text, [...place.keys, keyIn(before, place)],
      entry ?? undefined);
   if (!isDeepStrictEqual(split(parse(after), place),
      [entry ?? undefined, others])) {
      throw new Error('its settings can only be changed by hand');
   }
   return after;
}
