import { clock } from '@/kernel/clock';
import { parseTemplate } from './parser';
import { strftime } from './printf';
import type { Job } from '../host/job';
import type { Io, Shell } from './shell';

/** PS1, PS2, PS4 and ${x@P}: \u, \w, $(...) and colours resolved; \[ \] become \x01 \x02. */
export async function renderPrompt(sh: Shell, template: string, io: Io, job: Job): Promise<string> {
  const home = sh.get('HOME') ?? '/';
  const short = sh.cwd === home || sh.cwd.startsWith(`${home}/`) ? `~${sh.cwd.slice(home.length)}` : sh.cwd;
  const date = clock.date();
  const two = (n: number): string => String(n).padStart(2, '0');
  const text = template.replace(/\\(D\{[^}]*\}|[0-7]{3}|[\s\S])/g, (all, code: string) => {
    switch (code[0]) {
      case 'u':
        return sh.user;
      case 'h':
        return sh.host.name.split('.')[0];
      case 'H':
        return sh.host.name;
      case 'w': {
        const keep = Number(sh.get('PROMPT_DIRTRIM')) || 0;
        const parts = short.split('/').slice(1);
        return keep > 0 && parts.length > keep
          ? `${short.startsWith('~') ? '~' : ''}/.../${parts.slice(-keep).join('/')}`.replace(/^\//, '')
          : short;
      }
      case 'W':
        return short === '~' ? '~' : short.split('/').pop() || '/';
      case '$':
        return sh.uid === 0 ? '#' : '\\$';
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
      case 'T':
        return `${two(date.getHours() % 12 || 12)}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
      case '@':
        return `${two(date.getHours() % 12 || 12)}:${two(date.getMinutes())} ${date.getHours() < 12 ? 'AM' : 'PM'}`;
      case 'A':
        return `${two(date.getHours())}:${two(date.getMinutes())}`;
      case 'D':
        if (code.length > 1)
          return strftime(code.slice(2, -1) || '%X', date, {
            offsetMinutes: -date.getTimezoneOffset(),
            name: 'UTC'
          });
        break;
      case 'd':
        return `${date.toDateString().slice(0, 8)}${two(date.getDate())}`;
      case 'j':
        return String(sh.jobs.filter((j) => j.state !== 'done').length);
      case 'l':
        return sh.tty?.name.split('/').pop() ?? 'bash';
      case '!':
      case '#':
        return String(sh.history.length + 1);
      case 's':
        return sh.scriptName.replace(/^-|.*\//g, '');
      case 'v':
        return '5.2';
      case 'V':
        return '5.2.21';
      case '[':
        return '\x01';
      case ']':
        return '\x02';
      case 'e':
        return '\x1b';
      case 'a':
        return '\x07';
      case '\\':
        return '\\\\';
    }
    return /^[0-7]{3}$/.test(code) ? String.fromCharCode(parseInt(code, 8)) : all;
  });
  if (!/[$`\\]/.test(text)) return text;
  try {
    return await sh.outside(parseTemplate(text), io, job);
  } catch (error) {
    job.check();
    if (!(error instanceof Error)) throw error;
    return text;
  }
}
