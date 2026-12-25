// A small MCP server over standard input and output, so any agent that
// speaks the Model Context Protocol can use the brain.
import { createInterface } from 'node:readline';
import { look, noteReading } from '../core/ask';
import * as C from '../core/constants';
import { readData, readPages } from '../core/fill';
import { inboxPages, remember } from '../core/remember';
import { hideSecrets } from '../core/secrets';
import { clip, plain } from '../core/text';
import type { Brief, Store } from '../core/types';

const PROTOCOL = '2025-06-18';
const PAGE_CHARS = 6000;
const METHOD_NOT_FOUND = -32601;
const BAD_PARAMS = -32602;

/** One incoming JSON-RPC message. */
interface Request {
   id?: number | string;
   method?: string;
   params?: {
      name?: string; protocolVersion?: string;
      arguments?: Record<string, unknown>;
   };
}

const text = (description: string): object =>
   ({ type: 'string', description });

const TOOLS = [
   { name: 'brain_ask',
      description: 'Search the user\'s second brain. Use before answering '
         + 'anything about their projects, people, decisions, deadlines, '
         + 'past mistakes or saved links. Returns notes with quotes.',
      inputSchema: { type: 'object', required: ['question'],
         properties: { question: text('What to look up') } } },
   { name: 'brain_read',
      description: 'Read one whole note by the path brain_ask returned.',
      inputSchema: { type: 'object', required: ['path'],
         properties: { path: text('For example Projects/My App.md') } } },
   { name: 'brain_today',
      description: 'Deadlines, unfinished work and forgotten matches.',
      inputSchema: { type: 'object', properties: {} } },
   { name: 'brain_remember',
      description: 'Save one fact, decision or correction to the inbox.',
      inputSchema: { type: 'object', required: ['text'],
         properties: { text: text('One plain sentence') } } },
];

/** An argument as text, whatever the agent sent. */
function asText(value: unknown): string {
   return typeof value === 'string' ? value : '';
}

/** Run one tool and return its text. */
async function call(
   store: Store, name: string, args: Record<string, unknown>,
): Promise<string> {
   if (name === 'brain_ask') {
      const question = asText(args.question);
      const pages = [...await readPages(store),
         ...await inboxPages(store)];
      const { hits } = look(pages, question);
      await noteReading(store, question, hits, 'agent');
      return hits.map((h, i) => `[${i + 1}] ${h.page.path} `
         + `(${h.page.last || 'no date'})\n${h.quote}`).join('\n\n')
         || 'Nothing about that yet.';
   }
   if (name === 'brain_read') {
      const path = asText(args.path);
      const page = (await readPages(store)).find((p) => p.path === path);
      if (!page) return `No note at ${path}.`;
      await noteReading(store, page.title,
         [{ page, score: 1, quote: '' }], 'agent');
      return clip(plain(page.text), PAGE_CHARS);
   }
   if (name === 'brain_today') {
      const brief = await readData<Brief | null>(store, C.BRIEF_PATH, null);
      return JSON.stringify(brief && { due: brief.due, open: brief.open,
         forgot: brief.leads.slice(0, 5) }, (_, value: unknown) =>
         typeof value === 'string' ? hideSecrets(value) : value, 1);
   }
   if (name === 'brain_remember') {
      return `Saved to ${await remember(store, asText(args.text))}.`;
   }
   throw new Error(`No tool called ${name}.`);
}

/** Answer messages until the input closes. */
export async function serve(store: Store): Promise<void> {
   const send = (message: object): void => {
      process.stdout.write(`${JSON.stringify(
         { jsonrpc: '2.0', ...message })}\n`);
   };
   for await (const line of createInterface({ input: process.stdin })) {
      let request: Request;
      try {
         request = JSON.parse(line) as Request;
      } catch {
         continue;
      }
      const { id, method, params } = request;
      if (id === undefined) continue; // ----- a notification, no reply
      if (method === 'initialize') {
         send({ id, result: {
            protocolVersion: params?.protocolVersion ?? PROTOCOL,
            capabilities: { tools: {} },
            serverInfo: { name: 'neurodrill', version: '0.4.0' } } });
      } else if (method === 'ping') {
         send({ id, result: {} });
      } else if (method === 'tools/list') {
         send({ id, result: { tools: TOOLS } });
      } else if (method === 'tools/call') {
         try {
            const said = await call(store, params?.name ?? '',
               params?.arguments ?? {});
            // ----- an agent may be online, so it gets no keys either
            send({ id, result: { content: [{ type: 'text',
               text: hideSecrets(said) }] } });
         } catch (error) {
            send({ id, error: { code: BAD_PARAMS,
               message: (error as Error).message } });
         }
      } else {
         send({ id, error: { code: METHOD_NOT_FOUND,
            message: `Unknown method ${method}` } });
      }
   } // ----- end of messages
}
