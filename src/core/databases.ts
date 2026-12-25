// Chats that an agent keeps in a SQLite database.
import type { DatabaseSync } from 'node:sqlite';
import { Talk, type LogRecord } from './talk';

/** One message, with what is known about its chat. */
interface Row {
   chat: string;
   title: string | null;
   folder: string | null;
   role: string;
   at: string | number;
   text: string | null;
   /** The same as JSON, for agents that cut a message into parts. */
   parts: string | null;
}

/** How to read one kind of database: what is in it, and the question. */
interface Schema {
   /** Columns that no other kind has. */
   has: string[];
   sql: string;
}

/** The start of a question about any OpenCode, then its two versions. */
const OPENCODE = 'SELECT s.id chat, s.title, s.directory folder, '
   + 'm.time_created at, ';
const OPENCODE_2 = `${OPENCODE} m.type role, m.data ->> '$.text' text, `;
const FROM_2 = 'FROM session_v2 s JOIN session_message m '
   + 'ON m.session_id = s.id WHERE s.parent_id IS NULL '
   + "AND m.type IN ('user', 'assistant') ORDER BY s.id, m.time_created, m.id";

/** The first one that fits is used, so the newest version comes first. */
const SCHEMAS: readonly Schema[] = [
   // ----- OpenCode 2.4, with what the AI said in a table of its own
   { has: ['session_v2.id', 'session_message.data', 'session_part.data'],
      sql: `${OPENCODE_2} (SELECT json_group_array(json(data)) FROM (SELECT
         value data FROM json_each(m.data, '$.content') UNION ALL SELECT data
         FROM session_part WHERE message_id = m.id)) parts ${FROM_2}` },
   { has: ['session_v2.id', 'session_message.data'],
      sql: `${OPENCODE_2} m.data ->> '$.content' parts ${FROM_2}` },
   // ----- OpenCode 1, and Kilo, which grew out of it
   { has: ['session.directory', 'message.data', 'part.data'],
      sql: `${OPENCODE} m.data ->> '$.role' role, NULL text,
         (SELECT json_group_array(json(p.data)) FROM part p
            WHERE p.message_id = m.id AND p.data ->> '$.synthetic' IS NOT 1
            AND p.data ->> '$.ignored' IS NOT 1) parts
         FROM session s JOIN message m ON m.session_id = s.id
         WHERE s.parent_id IS NULL ORDER BY s.id, m.time_created, m.id` },
   // ----- Goose
   { has: ['sessions.session_type', 'messages.content_json'],
      sql: `SELECT s.id chat, s.description title, s.working_dir folder,
         m.created_timestamp at, m.role, NULL text, m.content_json parts
         FROM sessions s JOIN messages m ON m.session_id = s.id
         WHERE s.session_type = 'user'
         AND m.metadata_json ->> '$.userVisible' IS NOT 0
         ORDER BY s.id, m.created_timestamp, m.id` },
   // ----- Crush
   { has: ['sessions.parent_session_id', 'messages.parts'],
      sql: `SELECT s.id chat, s.title, NULL folder, m.created_at at, m.role,
         NULL text, m.parts FROM sessions s JOIN messages m
         ON m.session_id = s.id WHERE s.parent_session_id IS NULL
         ORDER BY s.id, m.created_at, m.rowid` },
   // ----- Hermes
   { has: ['sessions.source', 'messages.content'],
      sql: `SELECT s.id chat, s.title, NULL folder, m.timestamp at, m.role,
         m.content text, NULL parts FROM sessions s JOIN messages m
         ON m.session_id = s.id WHERE s.source NOT IN ('cron', 'subagent')
         ORDER BY s.id, m.timestamp, m.id` },
];

/** True when the database has a table with this column. */
function hasColumn(db: DatabaseSync, name: string): boolean {
   const [table, column] = name.split('.');
   return db.prepare('SELECT 1 FROM sqlite_master m, pragma_table_info(m.name) '
      + "c WHERE m.type = 'table' AND m.name = ? AND c.name = ?")
      .get(table, column) !== undefined;
}

/** The JSON of a message, or nothing when it is damaged. */
function parse(parts: string | null): unknown {
   try {
      return JSON.parse(parts ?? '[]') as unknown;
   } catch {
      return [];
   }
}

/** Read every chat in a database, without changing anything in it. */
export function readDatabase(path: string): Talk[] {
   // ----- asked for only here, because older versions of Node have none
   const sqlite = process.getBuiltinModule?.('node:sqlite');
   if (!sqlite) {
      throw new Error('it is a database, which needs Node 22.13 or a '
         + 'newer Obsidian');
   }
   const db = new sqlite.DatabaseSync(path, { readOnly: true });
   try {
      const schema = SCHEMAS.find(({ has }) =>
         has.every((name) => hasColumn(db, name)));
      if (!schema) throw new Error('its layout is new to me');
      const talks = new Map<string, Talk>();
      for (const row of db.prepare(schema.sql).iterate()) {
         const { chat, title, folder, role, at, text, parts } =
            row as unknown as Row;
         let talk = talks.get(chat);
         if (!talk) {
            talk = new Talk(0);
            talk.add({ type: 'session', title: title ?? '',
               cwd: folder ?? '' });
            talks.set(chat, talk);
         }
         talk.add({ role, timestamp: at,
            content: text ?? parse(parts) } satisfies LogRecord);
      }
      return [...talks.values()];
   } finally {
      db.close();
   }
}
