import { Fatal } from '../host/proc';
import type { Proc } from '../host/proc';

/** A file for a tool, or a directory when it has no bytes. */
export interface ToolFile {
  path: string;
  bytes?: Uint8Array;
  at?: number;
}
/** Whole numbers come as bigint, so that 1 and 1.0 stay two things. */
export type Cell = string | number | bigint | null | Uint8Array;
export interface Rows {
  columns: string[];
  values: Cell[][];
}
/** What became of one statement. `stepping`: it was understood and went wrong while it ran. */
export interface Ran {
  rows?: Rows;
  problem?: string;
  stepping?: boolean;
  changed?: number;
}
interface Tools {
  sevenZip: {
    job: { args: string[]; cwd: string; files: ToolFile[]; folders: string[] };
    answer: { out: string; status: number; made: ToolFile[] };
  };
  squeeze: { job: { bytes: Uint8Array; level: number }; answer: { bytes: Uint8Array } };
  sqlite: {
    job: { open?: Uint8Array | null; statements?: string[]; bail?: boolean; save?: boolean };
    answer: { ran: Ran[]; bytes?: Uint8Array };
  };
}

/** What the program itself says went wrong, as opposed to one that could not be loaded. */
export class ToolProblem extends Error {}

/** One worker with real programs (public/tools/worker.js). It ends with the command that started it. */
export class Toolbox {
  private readonly worker: Worker;
  private ids = 0;
  private readonly waiting = new Map<
    number,
    { done: (value: unknown) => void; failed: (error: Error) => void }
  >();

  constructor(private readonly p: Proc) {
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined')
      throw new Fatal('this browser cannot run it: it needs workers and WebAssembly');
    this.worker = new Worker('/tools/worker.js', { type: 'module', name: p.name });
    this.worker.onmessage = ({ data }: MessageEvent<{ id: number; answer?: unknown; problem?: string }>) => {
      const one = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      if (data.problem === undefined) one?.done(data.answer);
      else one?.failed(new ToolProblem(data.problem));
    };
    this.worker.onerror = ({ message }) => {
      for (const { failed } of this.waiting.values())
        failed(new ToolProblem(message || 'could not be started'));
      this.waiting.clear();
    };
  }
  async run<K extends keyof Tools>(tool: K, job: Tools[K]['job']): Promise<Tools[K]['answer']> {
    const id = ++this.ids;
    try {
      return await this.p.race(
        new Promise<Tools[K]['answer']>((done, failed) => {
          this.waiting.set(id, { done: (value) => done(value as Tools[K]['answer']), failed });
          this.worker.postMessage({ id, tool, job });
        })
      );
    } catch (error) {
      this.p.job.check();
      if (error instanceof ToolProblem && /fetch|import|network|module script/i.test(error.message))
        throw new Fatal(`the program could not be downloaded to this device: ${error.message}`);
      throw error;
    }
  }
  close(): void {
    this.worker.terminate();
  }
}
