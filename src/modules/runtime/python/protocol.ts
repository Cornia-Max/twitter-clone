import type { PythonExecOptions, PythonOutput, PythonResult } from '@/contracts/runtime';

/** Messages between this module and public/py/worker.js. */

/** One file, directory or link on its way between a disk and an interpreter. */
export interface FileEntry {
  path: string;
  type: 'file' | 'dir' | 'link' | 'gone';
  mtime?: number;
  size?: number;
  data?: Uint8Array;
  /** Read by the worker when the file is opened. */
  blob?: Blob;
  /** Stands in for `data` where messages have to be text. */
  base64?: string;
  target?: string;
}

export interface MachineInfo {
  env: Record<string, string>;
  cwd: string;
  hostname: string;
  pid: number;
  /** The virtual environment this interpreter belongs to. */
  venv?: string;
  pip: Record<string, string>;
  /** Installed by the player, oldest first; the rest came with the image. */
  added: string[];
  machine: {
    gpus: { name: string; vram_gb: number; tflops: number; mem_bw_gbs: number }[];
    vcpus: number;
    ram_gb: number;
    kernel: string;
    arch: string;
    load: number[];
    /** Bytes a model may take on the player's own device before it is only worked out, not computed. */
    page_bytes: number;
  };
}

export type RunRequest = Omit<PythonExecOptions, 'onOutput' | 'readLine' | 'onCatch'> & {
  code: string;
  interactive: boolean;
};

export type ToWorker =
  | { type: 'boot'; bridge: BridgeKind }
  | { type: 'bind'; sid: string; now: number; zone: number; files: FileEntry[]; host: MachineInfo }
  /** `room`: bytes left on each disk of the machine. */
  | { type: 'run'; id: number; now: number; request: RunRequest; room: { at: string; free: number }[] }
  | {
      type: 'ask';
      id: number;
      method: 'complete' | 'inspect' | 'packages' | 'prepare';
      args: (string | number)[];
    }
  | { type: 'reply'; id: number; reply: string }
  | { type: 'files'; entries: FileEntry[] }
  /** `signal`: another one than Ctrl-C sends, which the program said it handles. */
  | { type: 'interrupt'; signal?: number };

export type FromWorker =
  | { type: 'booted'; jspi: boolean }
  | { type: 'bound' }
  | { type: 'progress'; text: string }
  | { type: 'out'; outputs: PythonOutput[] }
  /** After a whole program: did it change a library, so that the next one would find it changed? */
  | { type: 'checked'; used: boolean }
  /** `heap`: bytes of the interpreter's memory, which never shrinks. */
  | { type: 'done'; id: number; result: PythonResult & { fatal?: boolean }; heap?: number }
  | { type: 'answer'; id: number; value?: string }
  | { type: 'call'; id: number; name: string; payload: string }
  | { type: 'files'; entries: FileEntry[] }
  | { type: 'crash'; error: string };

/** How Python waits for the page: WebAssembly stack switching, or a service worker that holds synchronous requests. */
export type BridgeKind = 'auto' | 'service-worker';
