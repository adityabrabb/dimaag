// Shared shapes. Every module speaks in Facts, Entities and Pages.

/** The parts of the head. Each one is a folder in the vault. */
export type Kind =
   | 'project' | 'person' | 'idea' | 'lesson' | 'tool' | 'save'
   | 'event' | 'money' | 'taste' | 'goal' | 'day';

/** What a fact is telling us. */
export type FactType =
   | 'about' | 'did' | 'decided' | 'learned' | 'open' | 'due';

/** One sourced statement about one thing. */
export interface Fact {
   kind: Kind;
   name: string;
   type: FactType;
   say: string;
   /** ISO day (YYYY-MM-DD) or empty when unknown. */
   date: string;
   /** Human-readable origin, for example "Claude chat: Reel edit". */
   source: string;
}

/** A piece of raw text on its way to the language model. */
export interface Chunk {
   /** Where it came from, shown to the reader as the source. */
   source: string;
   /** Newest day the text talks about. */
   date: string;
   text: string;
}

/** The current state of one entity, written by the model or by rule. */
export interface Compiled {
   now: string;
   open: string[];
   decided: string[];
   /** Days still ahead that still hold. */
   due: { d: string; s: string }[];
}

/** Everything known about one project, person, tool and so on. */
export interface Entity {
   kind: Kind;
   name: string;
   aliases: string[];
   facts: Fact[];
   compiled: Compiled;
   first: string;
   last: string;
}

/** Two notes that belong together, with the proof from each. */
export interface Lead {
   a: string;
   b: string;
   why: string;
   quoteA: string;
   quoteB: string;
   score: number;
}

/** One note as search and the head see it. */
export interface Page {
   path: string;
   title: string;
   kind: Kind;
   aliases: string[];
   text: string;
   /** ISO day the note last changed in meaning. */
   last: string;
   /** How many sourced facts stand behind it. */
   facts: number;
}

/** A search result with the sentence that earned it. */
export interface Hit {
   page: Page;
   score: number;
   quote: string;
}

/** Something with a date still ahead. */
export interface Due {
   date: string;
   what: string;
   page: string;
}

/** What the head says when you open it. */
export interface Brief {
   due: Due[];
   open: { what: string; page: string; last: string }[];
   leads: Lead[];
   counts: Partial<Record<Kind, number>>;
   built: string;
   sources: { chats: number; projects: number; saves: number };
   /** The last model that worked on these notes. Empty if none ever did. */
   by?: string;
}

/** Reads and writes vault files. The plugin and the CLI each have one. */
export interface Store {
   /** The folder on disk that holds the brain. */
   readonly folder: string;
   read(path: string): Promise<string | null>;
   write(path: string, text: string): Promise<void>;
   remove(path: string): Promise<void>;
   /** Every Markdown path in the vault, using forward slashes. */
   list(): Promise<string[]>;
}

/** Sends a prompt to a language model and returns its text. */
export interface Model {
   readonly label: string;
   /** Can be trusted to say that two notes are one thing. */
   readonly joins: boolean;
   /** The shape is a JSON schema, for models that can be held to it. */
   ask(system: string, prompt: string, shape?: object): Promise<string>;
}

/** Where to look for material. Empty lists are skipped. */
export interface Sources {
   /** Folders where AI agents keep their chats. */
   chats: string[];
   /** Folders whose children are projects. */
   projects: string[];
   /** Folders or files of notes and transcripts. */
   notes: string[];
   /** Folders holding Graphify output, one child per project. */
   graphs: string[];
}

/** Settings shared by the plugin and the CLI. */
export interface Config {
   owner: string;
   model: string;
   jobs: number;
   sources: Sources;
}

/** Progress callback: what is happening, and how far along it is. */
export type Tell = (what: string, done?: number, total?: number) => void;
