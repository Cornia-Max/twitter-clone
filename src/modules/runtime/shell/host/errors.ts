export type ErrorCode =
  | 'ENOENT'
  | 'EISDIR'
  | 'ENOTDIR'
  | 'EEXIST'
  | 'ENOTEMPTY'
  | 'EACCES'
  | 'EPERM'
  | 'EROFS'
  | 'ELOOP'
  | 'ENOSPC'
  | 'EBUSY'
  | 'EINVAL';

const TEXT: Record<ErrorCode, string> = {
  ENOENT: 'No such file or directory',
  EISDIR: 'Is a directory',
  ENOTDIR: 'Not a directory',
  EEXIST: 'File exists',
  ENOTEMPTY: 'Directory not empty',
  EACCES: 'Permission denied',
  EPERM: 'Operation not permitted',
  EROFS: 'Read-only file system',
  ELOOP: 'Too many levels of symbolic links',
  ENOSPC: 'No space left on device',
  EBUSY: 'Device or resource busy',
  EINVAL: 'Invalid argument'
};

export class FsError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly path = ''
  ) {
    super(TEXT[code]);
  }
}

/** A program was killed by a signal; exit status 128 + number. */
export class Killed extends Error {
  constructor(readonly signal: number) {
    super(`killed by signal ${signal}`);
  }
}

export const SIGNALS: Record<string, number> = {
  HUP: 1,
  INT: 2,
  QUIT: 3,
  ILL: 4,
  TRAP: 5,
  ABRT: 6,
  BUS: 7,
  FPE: 8,
  KILL: 9,
  USR1: 10,
  SEGV: 11,
  USR2: 12,
  PIPE: 13,
  ALRM: 14,
  TERM: 15,
  STKFLT: 16,
  CHLD: 17,
  CONT: 18,
  STOP: 19,
  TSTP: 20,
  TTIN: 21,
  TTOU: 22,
  URG: 23,
  XCPU: 24,
  XFSZ: 25,
  VTALRM: 26,
  PROF: 27,
  WINCH: 28,
  IO: 29,
  PWR: 30,
  SYS: 31
};

export function signalNumber(name: string): number | null {
  if (/^\d+$/.test(name)) return Number(name);
  return SIGNALS[name.toUpperCase().replace(/^SIG/, '')] ?? null;
}

const NAMES = new Map(Object.entries(SIGNALS).map(([name, number]) => [number, name]));
export const signalName = (number: number): string => NAMES.get(number) ?? String(number);

export function reason(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  // The program itself comes over the network the first time.
  if (error.name === 'ChunkLoadError')
    return 'this program could not be loaded. Check your internet connection and try again; if that does not help, restart the phone.';
  return error.message;
}
