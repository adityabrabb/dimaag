// Named constants. No other file should contain a bare tuning number.
import type { Kind } from './types';

/** Bump when prompts change, so cached answers are asked for again. */
export const PROMPT_VERSION = 3;

/** Questions to a model are asked from an empty folder with this name. */
export const ASK_FOLDER = 'neurodrill-empty';

/** Hidden folder inside the vault for cache and settings. */
export const DATA_DIR = '.neurodrill';
export const CONFIG_PATH = `${DATA_DIR}/config.json`;
export const BRIEF_PATH = `${DATA_DIR}/brief.json`;
export const ACTIVITY_PATH = `${DATA_DIR}/activity.jsonl`;
export const CACHE_DIR = `${DATA_DIR}/cache`;

/** Text between these markers is Neurodrill's. The rest is the user's. */
export const BLOCK_START = '%% neurodrill:start %%';
export const BLOCK_END = '%% neurodrill:end %%';

// ----- chunking for the language model
export const CHUNK_CHARS = 30000;
export const USER_TURN_CHARS = 1200;
export const AI_TURN_CHARS = 1000;
export const README_CHARS = 1800;
export const NOTE_CHARS = 6000;
export const COMMITS_SHOWN = 14;
export const MIN_HUMAN_TURNS = 2;
/** Log lines longer than this are images or caches, never chat. */
export const MAX_LOG_LINE = 600000;

// ----- compiling
export const FACTS_PER_ENTITY = 36;
export const ENTITIES_PER_CALL = 8;
export const COMPILE_MIN_FACTS = 3;
export const NAMES_PER_CALL = 320;
export const LOG_LINES_SHOWN = 40;

// ----- search
export const BM25_K = 1.4;
export const BM25_B = 0.6;
export const TITLE_BOOST = 3.2;
export const RECENCY_DAYS = 45;

// ----- connections
export const LEAD_MAX_SPREAD = 0.08;
export const LEAD_MIN_CAP = 4;
export const LEAD_MAX_CAP = 24;
export const LEADS_KEPT = 12;
export const COPY_OVERLAP = 0.72;

// ----- briefing
export const DUE_WINDOW_DAYS = 45;
export const OPEN_SHOWN = 8;

/** One part of the head: its folder, and its name on the old charts. */
export interface Part {
   kind: Kind;
   folder: string;
   faculty: string;
   /** Reads well after a number: "9 things you are building". */
   hint: string;
}

/** Order matters: it is the order the parts are placed in the skull. */
export const PARTS: readonly Part[] = [
   { kind: 'project', folder: 'Projects', faculty: 'Constructiveness',
      hint: 'things you are building' },
   { kind: 'person', folder: 'People', faculty: 'Friendship',
      hint: 'people you deal with' },
   { kind: 'idea', folder: 'Ideas', faculty: 'Causality',
      hint: 'things you have not built yet' },
   { kind: 'lesson', folder: 'Lessons', faculty: 'Cautiousness',
      hint: 'mistakes to make only once' },
   { kind: 'tool', folder: 'Tools', faculty: 'Individuality',
      hint: 'tools you have tried' },
   { kind: 'save', folder: 'Saves', faculty: 'Secretiveness',
      hint: 'things you saved and forgot' },
   { kind: 'event', folder: 'Deadlines', faculty: 'Time',
      hint: 'dates to hit' },
   { kind: 'money', folder: 'Money', faculty: 'Acquisitiveness',
      hint: 'notes about money' },
   { kind: 'taste', folder: 'Taste', faculty: 'Imitation',
      hint: 'things you like or hate' },
   { kind: 'goal', folder: 'Goals', faculty: 'Hope',
      hint: 'places you want to get to' },
   { kind: 'day', folder: 'Days', faculty: 'Continuity',
      hint: 'days written down for you' },
];

/** Kinds the model may return. Days are built by rule instead. */
export const MODEL_KINDS: readonly Kind[] =
   PARTS.map((p) => p.kind).filter((k) => k !== 'day');
