// Reads Graphify output, so the brain knows how each codebase is built.
// Neurodrill is a community project, not affiliated with Graphify Labs.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { FoundFact } from './digest';
import { hideSecrets } from './secrets';
import { dayOf } from './text';

const GRAPH_FILES = ['graph.json', join('graphify-out', 'graph.json')];
const HUBS_SHOWN = 6;
const MIN_NODES = 8;
/** Labels come from files of others, so only names of code count. */
const CODE_NAME = /^[\w$.:() -]{1,60}$/;
/** Names every codebase has, which say nothing about this one. */
const DULL = new RegExp('^(main|init|__init__|index|run|test|setup|get|set'
   + '|app|utils?|constants?|types?)(\\(\\))?(\\.\\w+)?$', 'i');

/** The parts of Graphify's node-link format used here. */
export interface GraphFile {
   nodes?: {
      id: string; label?: string; file_type?: string;
      source_file?: string; community?: number | null;
      community_name?: string;
   }[];
   links?: {
      source: string; target: string; relation?: string;
      confidence?: string;
   }[];
   built_at_commit?: string;
}

/** Describe a code graph in one plain sentence. */
export function describeGraph(graph: GraphFile): string | null {
   const nodes = graph.nodes ?? [];
   if (nodes.length < MIN_NODES) return null;
   const degree = new Map<string, number>();
   for (const link of graph.links ?? []) {
      degree.set(link.source, (degree.get(link.source) ?? 0) + 1);
      degree.set(link.target, (degree.get(link.target) ?? 0) + 1);
   }
   const hubs = nodes
      .filter((n) => n.label && CODE_NAME.test(n.label)
         && !DULL.test(n.label) && !/\.\w{1,4}$/.test(n.label))
      .sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))
      .slice(0, HUBS_SHOWN).map((n) => n.label);
   const groups = new Set(nodes.map((n) => n.community)
      .filter((c) => c !== null && c !== undefined)).size;
   const files = new Set(nodes.map((n) => n.source_file)
      .filter(Boolean)).size;
   if (!hubs.length) return null;
   return hideSecrets(`The code has ${nodes.length} parts in `
      + `${groups || 1} groups across ${files} files. Most of it hangs off `
      + `${hubs.join(', ')}.`);
}

/** Read one graph per project folder below the given paths. */
export async function readGraphs(folders: string[]): Promise<FoundFact[]> {
   const facts: FoundFact[] = [];
   for (const folder of folders) {
      for (const name of await readdir(folder).catch(() => [])) {
         for (const file of GRAPH_FILES) {
            const path = join(folder, name, file);
            const text = await readFile(path, 'utf8').catch(() => '');
            if (!text) continue;
            let say: string | null = null;
            try {
               say = describeGraph(JSON.parse(text) as GraphFile);
            } catch {
               continue; // ----- a graph being rewritten right now
            }
            if (say) {
               facts.push({ kind: 'project', name, type: 'about', say,
                  // ----- the day it was drawn, so a page only changes
                  // ----- when its graph does
                  date: dayOf((await stat(path)).mtime),
                  source: 'Graphify code graph', aka: [] });
            }
            break;
         }
      }
   } // ----- end of folders
   return facts;
}
