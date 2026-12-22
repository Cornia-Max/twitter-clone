import type { Unsubscribe } from '@/contracts/common';
import type { Tool, Worker } from '@/contracts/hands';

/** The tools that make sense for this person and this job. Few: each one costs every step, and the shell can do a lot. */
export type ToolSource = (worker: Worker) => Tool[];
const sources = new Map<string, ToolSource>();

export function offerTools(id: string, source: ToolSource): Unsubscribe {
  sources.set(id, source);
  return () => {
    if (sources.get(id) === source) sources.delete(id);
  };
}

export function toolsFor(worker: Worker): Tool[] {
  const tools = new Map<string, Tool>();
  for (const [id, source] of sources)
    try {
      for (const tool of source(worker)) if (!tools.has(tool.name)) tools.set(tool.name, tool);
    } catch (error) {
      console.error(`[hands] ${id}`, error);
    }
  return [...tools.values()];
}
