import { clock, SECOND } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { nextElapse, parseCalendar, parseCrontab } from '../host/calendar';
import { signalNumber } from '../host/errors';
import { uuidOf } from '../host/storage';
import { Fatal, options } from '../host/proc';
import { parseUnit, unitName } from '../host/units';
import { human, stamp, table } from './util';
import type { Ms } from '@/contracts/common';
import type { JournalEntry } from '../host/journal';
import type { Proc, Program } from '../host/proc';

const NOT_BOOTED =
  "System has not been booted with systemd as init system (PID 1). Can't operate.\nFailed to connect to bus: Host is down";
const needSystemd = (p: Proc): void => {
  if (p.host.kind !== 'owned') throw new Fatal(NOT_BOOTED, 1, false);
};

/** '3h 12min ago', the way systemd counts. */
function ago(ms: number): string {
  const units: [string, number][] = [
    ['month', 2_629_800],
    ['week', 604_800],
    ['day', 86_400],
    ['h', 3600],
    ['min', 60],
    ['s', 1]
  ];
  let seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 1) return `${Math.max(0, Math.round(ms))}ms`;
  const out: string[] = [];
  for (const [name, size] of units) {
    const n = Math.floor(seconds / size);
    if (!n) continue;
    seconds -= n * size;
    out.push(`${n}${size >= 86_400 ? ` ${name}${n > 1 ? 's' : ''}` : name}`);
    if (out.length === 2) break;
  }
  return out.join(' ');
}
const DAY = '%a %Y-%m-%d %H:%M:%S %Z';

/* ------------------------------------------------------ systemctl -------------------------------------------------- */

const VERBS =
  'list-units list-unit-files list-timers list-sockets list-dependencies list-jobs status show cat is-active is-enabled is-failed is-system-running start stop restart reload try-restart reload-or-restart try-reload-or-restart enable disable reenable mask unmask preset daemon-reload daemon-reexec reset-failed kill edit revert set-property set-environment unset-environment show-environment import-environment get-default set-default isolate link poweroff reboot halt'.split(
    ' '
  );

export const systemctl: Program = async (p) => {
  const { opts, all, rest } = options(
    p,
    'at:l:qn:fHMp:o:s:r',
    {
      all: 'a',
      now: 'now',
      'type:': 't',
      'state:': 'state',
      quiet: 'q',
      'no-pager': 'x',
      'no-legend': 'plainer',
      plain: 'plain',
      'no-block': 'noblock',
      'no-reload': 'x',
      'no-ask-password': 'x',
      'no-wall': 'x',
      user: 'user',
      system: 'x',
      full: 'l',
      'lines:': 'n',
      'property:': 'p',
      value: 'value',
      'signal:': 's',
      'output:': 'o',
      runtime: 'x',
      force: 'f',
      failed: 'failed',
      'legend:': 'legend',
      version: 'V',
      global: 'x',
      wait: 'x',
      show: 'x',
      'kill-who:': 'x',
      'kill-whom:': 'x'
    },
    { args: p.args.map((a) => (a === '-l' ? '--full' : a)) }
  );
  if (opts.V)
    return p.line(
      'systemd 255 (255.4-1ubuntu8.10)\n+PAM +AUDIT +SELINUX +APPARMOR +IMA +SMACK +SECCOMP +GCRYPT -GNUTLS +OPENSSL +ACL +BLKID +CURL +ELFUTILS +FIDO2 +IDN2 -IDN +IPTC +KMOD +LIBCRYPTSETUP +LIBFDISK +PCRE2 -PWQUALITY +P11KIT +QRENCODE +TPM2 +BZIP2 +LZ4 +XZ +ZLIB +ZSTD -BPF_FRAMEWORK -XKBCOMMON +UTMP +SYSVINIT default-hierarchy=unified'
    );
  needSystemd(p);
  if (opts.user) throw new Fatal('Failed to connect to bus: No medium found', 1, false);
  const { units, journal } = p.host;
  const [verb = 'list-units', ...given] = rest;
  if (!VERBS.includes(verb)) throw new Fatal(`Unknown command verb '${verb}'.`, 1, false);
  const legend = !opts.plainer && opts.legend !== 'false' && opts.legend !== 'no';
  const root = (what: string): void => {
    if (p.uid) throw new Fatal(`${what}: Interactive authentication required.`, 1, false);
  };
  // Patterns name the units there are.
  const names: string[] = [];
  for (const name of given) {
    if (/[*?[]/.test(name)) {
      const like = new RegExp(
        `^${name
          .replace(/[.+^${}()|\\]/g, '\\$&')
          .replace(/\*/g, '.*')
          .replace(/\?/g, '.')}$`
      );
      names.push(...(await units.names()).filter((n) => like.test(n)));
    } else names.push(unitName(name.replace(/^.*\/(?=[^/]+$)/, '')));
  }
  const wide = (text: string): string =>
    p.isTty && !opts.l && text.length > p.cols ? `${text.slice(0, p.cols - 1)}…` : text;

  switch (verb) {
    case 'list-units': {
      const rows: string[][] = [];
      for (const name of await units.names()) {
        if (names.length && !names.includes(name)) continue;
        const type = name.split('.').pop() as string;
        if (opts.t && !String(opts.t).split(',').includes(type)) continue;
        const { active } = units.state(name);
        if (opts.failed && active !== 'failed') continue;
        if (
          opts.state &&
          !String(opts.state)
            .split(',')
            .some((s) => s === active || s === units.sub(name))
        )
          continue;
        if (active === 'inactive' && !opts.a && !opts.state) continue;
        rows.push([
          active === 'failed' ? '●' : ' ',
          name,
          'loaded',
          active,
          units.sub(name),
          units.about(name, await units.file(name))
        ]);
      }
      if (rows.length || !legend)
        for (const line of table([
          ...(legend ? [[' ', 'UNIT', 'LOAD', 'ACTIVE', 'SUB', 'DESCRIPTION']] : []),
          ...rows
        ])
          .trimEnd()
          .split('\n'))
          p.line(wide(line));
      if (legend)
        p.line(
          `${rows.length ? '\nLegend: LOAD   → Reflects whether the unit definition was properly loaded.\n        ACTIVE → The high-level unit activation state, i.e. generalization of SUB.\n        SUB    → The low-level unit activation state, values depend on unit type.\n\n' : ''}${rows.length} loaded units listed.${opts.a ? '' : ' Pass --all to see loaded but inactive units, too.'}\nTo show all installed unit files use 'systemctl list-unit-files'.`
        );
      return 0;
    }
    case 'list-unit-files': {
      const rows: string[][] = [];
      for (const name of await units.names()) {
        if (names.length && !names.includes(name)) continue;
        if (
          opts.t &&
          !String(opts.t)
            .split(',')
            .includes(name.split('.').pop() ?? '')
        )
          continue;
        const state = await units.enabled(name);
        if (opts.state && !String(opts.state).split(',').includes(state)) continue;
        rows.push([name, state, state === 'static' || state === 'transient' ? '-' : 'enabled']);
      }
      if (rows.length) p.out(table([...(legend ? [['UNIT FILE', 'STATE', 'PRESET']] : []), ...rows]));
      if (legend) p.line(`\n${rows.length} unit files listed.`);
      return names.length && !rows.length ? 1 : 0;
    }
    case 'list-timers': {
      const rows: [number, string[]][] = [];
      for (const name of (await units.names()).filter((n) => n.endsWith('.timer'))) {
        if (names.length && !names.includes(name)) continue;
        const next = await units.next(name);
        if (next === null && !opts.a) continue;
        const { firedAt } = units.state(name);
        const file = await units.file(name);
        rows.push([
          next ?? Infinity,
          [
            next === null ? '-' : stamp(p.host, DAY, next),
            next === null ? '-' : ago(next - clock.now()),
            firedAt ? stamp(p.host, DAY, firedAt) : '-',
            firedAt ? `${ago(clock.now() - firedAt)} ago` : '-',
            name,
            file?.sections.Timer?.Unit?.at(-1) ?? name.replace(/\.timer$/, '.service')
          ]
        ]);
      }
      rows.sort((a, b) => a[0] - b[0]);
      for (const line of table([
        ...(legend ? [['NEXT', 'LEFT', 'LAST', 'PASSED', 'UNIT', 'ACTIVATES']] : []),
        ...rows.map((r) => r[1])
      ])
        .trimEnd()
        .split('\n'))
        p.line(wide(line));
      if (legend)
        p.line(`\n${rows.length} timers listed.\nPass --all to see loaded but inactive timers, too.`);
      return 0;
    }
    case 'list-sockets':
      return p.line(
        'LISTEN                          UNIT                            ACTIVATES\n/run/systemd/journal/socket     systemd-journald.socket         systemd-journald.service\n\n1 sockets listed.'
      );
    case 'list-jobs':
      return p.line('No jobs running.');
    case 'list-dependencies': {
      const top = names[0] ?? 'default.target';
      p.line(top);
      const found: string[] = [];
      for (const name of await units.names())
        if (
          /enabled|static/.test(await units.enabled(name)) &&
          units.state(name).active === 'active' &&
          name !== top
        )
          found.push(name);
      const shown = names[0] && !names[0].endsWith('.target') ? ['sysinit.target'] : found;
      shown.forEach((name, i) =>
        p.line(
          `${units.state(name).active === 'failed' ? '×' : '●'} ${i === shown.length - 1 ? '└─' : '├─'}${name}`
        )
      );
      return 0;
    }
    case 'daemon-reload':
    case 'daemon-reexec':
      root('Failed to reload daemon');
      units.reload();
      journal.systemd('', "Reloading requested from client PID 1 ('systemctl')...");
      return 0;
    case 'is-system-running': {
      const failed = Object.values(p.host.record.units ?? {}).some((u) => u.active === 'failed');
      if (!opts.q) p.line(failed ? 'degraded' : 'running');
      return failed ? 1 : 0;
    }
    case 'get-default':
      return p.line('graphical.target');
    case 'set-default':
      root('Failed to set default target');
      return p.line(
        `Created symlink /etc/systemd/system/default.target → /usr/lib/systemd/system/${names[0]}.`
      );
    case 'show-environment':
      p.line('LANG=en_US.UTF-8\nPATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin');
      for (const [key, value] of Object.entries(units.environment)) p.line(`${key}=${value}`);
      return 0;
    case 'set-environment':
      root('Failed to set environment');
      for (const item of given) units.environment[item.split('=')[0]] = item.slice(item.indexOf('=') + 1);
      return 0;
    case 'import-environment':
      root('Failed to import environment');
      for (const item of given) if (p.env[item] !== undefined) units.environment[item] = p.env[item];
      return 0;
    case 'unset-environment':
      root('Failed to set environment');
      for (const item of given) delete units.environment[item];
      return 0;
    case 'reboot':
    case 'poweroff':
    case 'halt':
      return p.exec([verb]);
    case 'reset-failed':
      root('Failed to reset failed state');
      for (const name of names)
        if (!(await units.exists(name)))
          throw new Fatal(`Failed to reset failed state of unit ${name}: Unit ${name} not loaded.`, 1, false);
        else units.resetFailed(name);
      if (!names.length) units.resetFailed();
      return 0;
    case 'isolate':
      return 0;
    case 'link': {
      root('Failed to link unit');
      for (const path of given) {
        const name = path.split('/').pop() as string;
        if (!(await p.fs.exists(p.path(path))))
          throw new Fatal(`Failed to link unit: Unit file ${path} does not exist.`, 1, false);
        await p.fs.symlink(p.path(path), `/etc/systemd/system/${name}`);
        p.err(`Created symlink /etc/systemd/system/${name} → ${p.path(path)}.\n`);
      }
      return 0;
    }
  }
  if (!names.length) {
    if (verb === 'status') {
      const failed = Object.values(p.host.record.units ?? {}).filter((u) => u.active === 'failed').length;
      return p.line(
        `● ${p.host.name}\n    State: ${failed ? 'degraded' : 'running'}\n    Units: ${(await units.names()).length} loaded (incl. loaded aliases)\n     Jobs: 0 queued\n   Failed: ${failed} units\n    Since: ${stamp(p.host, DAY, p.host.bootedAt)}; ${ago(p.host.uptimeMs())} ago\n  systemd: 255.4-1ubuntu8.10\n   CGroup: /`
      );
    }
    if (verb === 'show')
      return p.line(
        'Version=255.4-1ubuntu8.10\nVirtualization=kvm\nArchitecture=x86-64\nSystemState=running'
      );
    if (given.length) return verb === 'is-active' || verb === 'is-enabled' ? 3 : 0;
    throw new Fatal('Too few arguments.', 1, false);
  }

  if (verb === 'is-active' || verb === 'is-failed') {
    let good = false;
    for (const name of names) {
      const { active } = units.state(name);
      if (verb === 'is-active' ? active === 'active' : active === 'failed') good = true;
      if (!opts.q) p.line(active);
    }
    if (good) return 0;
    return verb === 'is-failed' ? 1 : (await units.exists(names[0])) ? 3 : 4;
  }
  if (verb === 'is-enabled') {
    let good = false;
    for (const name of names) {
      if (!(await units.exists(name)) && !(await units.masked(name))) {
        if (!opts.q) p.out('not-found\n');
        continue;
      }
      const state = await units.enabled(name);
      if (/enabled|static/.test(state)) good = true;
      if (!opts.q) p.line(state);
    }
    return good ? 0 : (await units.exists(names[0])) ? 1 : 4;
  }
  if (verb === 'cat') {
    for (const [i, name] of names.entries()) {
      const file = await units.file(name);
      if (i) p.line();
      if (file) {
        p.out(`# ${file.path}\n${file.text}${file.text.endsWith('\n') ? '' : '\n'}`);
        for (const extra of file.dropIns) p.out(`\n# ${extra}\n${await p.fs.readText(extra)}`);
      } else {
        const own = units.own(name);
        if (!own) throw new Fatal(`No files found for ${name}.`, 1, false);
        p.line(
          `# /usr/lib/systemd/system/${name}\n[Unit]\nDescription=${own.about}${own.docs ? `\nDocumentation=${own.docs}` : ''}\n${own.exec ? `\n[Service]\nExecStart=${own.exec}\n` : ''}${own.calendar ? `\n[Timer]\nOnCalendar=${own.calendar}\n` : ''}${own.static ? '' : `\n[Install]\nWantedBy=${own.type === 'timer' ? 'timers' : 'multi-user'}.target`}`
        );
      }
    }
    return 0;
  }
  if (verb === 'show') {
    const wanted = (all.p ?? []).flatMap((x) => x.split(','));
    for (const name of names) {
      const state = units.state(name);
      const file = await units.file(name);
      const there = await units.exists(name);
      const pid = units.pid(name);
      const service = file?.sections.Service ?? {};
      const values: Record<string, string> = {
        Type: service.Type?.at(-1) ?? 'simple',
        Restart: service.Restart?.at(-1) ?? 'no',
        NRestarts: String(state.restarts ?? 0),
        MainPID: String(pid ?? 0),
        Result:
          state.result?.startsWith('exited') && state.result !== 'exited 0'
            ? 'exit-code'
            : state.active === 'failed'
              ? (state.result ?? 'exit-code')
              : 'success',
        ExecMainStatus: /exited (\d+)/.exec(state.result ?? '')?.[1] ?? '0',
        ExecMainPID: String(pid ?? 0),
        MemoryCurrent: pid ? String((8 + (hash(name) % 40)) * 1024 * 1024) : '[not set]',
        User: service.User?.at(-1) ?? '',
        WorkingDirectory: service.WorkingDirectory?.at(-1) ?? '',
        Id: name,
        Names: name,
        Description: units.about(name, file),
        LoadState: there ? 'loaded' : 'not-found',
        ActiveState: state.active,
        SubState: units.sub(name),
        FragmentPath: file?.path ?? (there ? `/usr/lib/systemd/system/${name}` : ''),
        UnitFileState: there ? await units.enabled(name) : '',
        ActiveEnterTimestamp: state.since && state.active === 'active' ? stamp(p.host, DAY, state.since) : '',
        StateChangeTimestamp: state.since ? stamp(p.host, DAY, state.since) : '',
        NeedDaemonReload: (await units.stale(name)) ? 'yes' : 'no'
      };
      for (const key of wanted.length ? wanted : Object.keys(values))
        if (values[key] !== undefined) p.line(opts.value ? values[key] : `${key}=${values[key]}`);
    }
    return 0;
  }
  if (verb === 'status') {
    let status = 0;
    for (const [i, name] of names.entries()) {
      if (i) p.line();
      if (!(await units.exists(name)) && !(await units.masked(name))) {
        p.err(`Unit ${name} could not be found.\n`);
        status = 4;
        continue;
      }
      if (await showStatus(p, name, opts.n === undefined ? 10 : Number(opts.n), opts.o === 'cat', wide))
        status ||= 3;
    }
    return status;
  }
  if (verb === 'edit') {
    root('Failed to edit unit');
    const name = names[0];
    const file = await units.file(name);
    if (!(await units.exists(name)))
      throw new Fatal(
        `No files found for ${name}.\nRun 'systemctl edit --force --full ${name}' to create a new unit.`,
        1,
        false
      );
    const path = opts.l ? `/etc/systemd/system/${name}` : `/etc/systemd/system/${name}.d/override.conf`;
    if (!(await p.fs.exists(path))) await p.fs.save(path, opts.l ? (file?.text ?? '') : '');
    const status = await p.exec([p.env.SYSTEMD_EDITOR || p.env.EDITOR || 'nano', path]);
    if (!(await p.fs.readText(path)).trim()) {
      await p.fs.rm(path);
      p.err(`${path}: after editing, new contents are empty, not writing file.\n`);
    } else p.err(`Successfully installed edited file '${path}'.\n`);
    units.reload();
    return status;
  }

  // Everything below changes something.
  const act = verb
    .replace(/^(try-)?(reload-or-)?restart$/, 'restart')
    .replace(/^try-reload-or-restart$/, 'restart');
  let status = 0;
  const fail = (text: string, code = 1): void => {
    p.err(`${text}\n`);
    status = code;
  };
  if (p.uid) {
    p.err(
      `Failed to ${verb} ${names[0]}: Interactive authentication required.\nSee system logs and 'systemctl status ${names[0]}' for details.\n`
    );
    return 1;
  }
  for (const name of names) {
    if (!(await units.exists(name)) && !/^(mask|unmask)$/.test(act)) {
      if (/^(enable|disable|reenable|preset)$/.test(act))
        fail(`Failed to ${act} unit: Unit file ${name} does not exist.`);
      else if (act === 'stop' || act === 'kill')
        fail(`Failed to ${act} ${name}: Unit ${name} not loaded.`, 5);
      else fail(`Failed to ${verb} ${name}: Unit ${name} not found.`, 5);
      continue;
    }
    if (/^(start|stop|restart|reload)$/.test(act) && (await units.stale(name)))
      p.err(
        `Warning: The unit file, source configuration file or drop-ins of ${name} changed on disk. Run 'systemctl daemon-reload' to reload units.\n`
      );
    const go = async (work: Promise<string | null>): Promise<void> => {
      if (opts.noblock) return void work;
      const problem = await p.race(work);
      if (problem) fail(problem, / not (found|loaded)\.$/.test(problem) ? 5 : 1);
    };
    switch (act) {
      case 'start':
        await go(units.start(name));
        break;
      case 'stop':
        await go(units.stop(name));
        break;
      case 'restart':
        if (verb.startsWith('try-') && units.state(name).active !== 'active') break;
        await go(units.stop(name).then(() => units.start(name)));
        break;
      case 'reload': {
        const file = await units.file(name);
        const own = units.own(name);
        if (units.state(name).active !== 'active') fail(`${name} is not active, cannot reload.`);
        else if (
          file ? !file.sections.Service?.ExecReload : !/^(ssh|nginx|apache2|docker)\./.test(name) || !own
        )
          fail(`Failed to reload ${name}: Job type reload is not applicable for unit ${name}.`);
        else if (file) units.kill(name, signalNumber('HUP') ?? 1);
        break;
      }
      case 'enable':
      case 'disable':
      case 'reenable':
      case 'preset': {
        if (await units.masked(name)) {
          fail(`Failed to ${act} unit: Unit file /etc/systemd/system/${name} is masked.`);
          break;
        }
        const before = await units.enabled(name);
        if (act === 'reenable') await units.setEnabled(name, false);
        const lines = await units.setEnabled(name, act !== 'disable');
        if (!opts.q) for (const line of lines) p.err(`${line}\n`);
        if (before === 'static' && act === 'enable')
          p.err(
            "The unit files have no installation config (WantedBy=, RequiredBy=, UpheldBy=,\nAlias= settings in the [Install] section, and DefaultInstance= for template\nunits). This means they are not meant to be enabled or disabled using systemctl.\n \nPossible reasons for having these kinds of units are:\n• A unit may be statically enabled by being symlinked from another unit's\n  .wants/, .requires/, or .upholds/ directory.\n• A unit's purpose may be to act as a helper for some other unit which has\n  a requirement dependency on it.\n• A unit may be started when needed via activation (socket, path, timer,\n  D-Bus, udev, scripted systemctl call, ...).\n• In case of template units, the unit is meant to be enabled with some\n  instance name specified.\n"
          );
        units.reload();
        if (opts.now) await go(act === 'disable' ? units.stop(name) : units.start(name));
        break;
      }
      case 'mask': {
        const path = `/etc/systemd/system/${name}`;
        if (await units.masked(name)) break;
        if (await p.fs.exists(path)) {
          fail(`Failed to mask unit: File '${path}' already exists.`);
          break;
        }
        await p.fs.symlink('/dev/null', path);
        units.reload();
        if (!opts.q) p.err(`Created symlink ${path} → /dev/null.\n`);
        if (opts.now) await go(units.stop(name));
        break;
      }
      case 'unmask':
        if (await units.masked(name)) {
          await p.fs.rm(`/etc/systemd/system/${name}`);
          units.reload();
          if (!opts.q) p.err(`Removed "/etc/systemd/system/${name}".\n`);
        }
        break;
      case 'kill': {
        const signal = signalNumber(String(opts.s ?? 'TERM').replace(/^SIG/, ''));
        if (!signal) fail(`Failed to parse signal string ${String(opts.s)}.`);
        else units.kill(name, signal);
        break;
      }
      case 'revert':
        if (await p.fs.exists(`/etc/systemd/system/${name}.d`)) {
          await p.fs.rm(`/etc/systemd/system/${name}.d`);
          p.err(`Removed "/etc/systemd/system/${name}.d".\n`);
        }
        units.reload();
        break;
      default:
        break;
    }
  }
  return status;
};

async function showStatus(
  p: Proc,
  name: string,
  lines: number,
  bare: boolean,
  wide: (t: string) => string
): Promise<boolean> {
  const { units } = p.host;
  const state = units.state(name);
  const file = await units.file(name);
  const own = units.own(name);
  const paint = (code: string, text: string): string => (p.isTty ? `\x1b[${code}m${text}\x1b[0m` : text);
  const masked = await units.masked(name);
  const color = { active: '1;32', failed: '1;31', activating: '1;33', deactivating: '1;33', inactive: '0' }[
    state.active
  ];
  const dot = state.active === 'failed' ? '×' : state.active === 'inactive' ? '○' : '●';
  p.line(`${color === '0' ? dot : paint(color, dot)} ${name} - ${units.about(name, file)}`);
  const enabled = await units.enabled(name);
  const path = file?.path ?? `/usr/lib/systemd/system/${name}`;
  p.line(
    masked
      ? '     Loaded: masked (Reason: Unit ' + name + ' is masked.)'
      : `     Loaded: loaded (${path}; ${enabled === 'static' || enabled === 'transient' ? enabled : `${paint(enabled === 'enabled' ? '1;32' : '1;33', enabled)}; preset: ${paint('1;32', 'enabled')}`})`
  );
  if (file?.dropIns.length)
    p.line(
      `    Drop-In: ${file.dropIns[0].replace(/\/[^/]+$/, '')}\n             └─${file.dropIns.map((d) => d.split('/').pop()).join(', ')}`
    );
  const sub = units.sub(name);
  const why =
    state.active === 'failed'
      ? ` (Result: ${/^exited/.test(state.result ?? '') ? 'exit-code' : /^signal/.test(state.result ?? '') ? 'signal' : state.result})`
      : state.active === 'activating' && sub === 'auto-restart'
        ? ' (Result: exit-code)'
        : '';
  const word = `${state.active} (${sub === 'start-limit-hit' ? 'failed' : sub})`;
  p.line(
    `     Active: ${color === '0' ? word : paint(color, state.active === 'failed' ? 'failed' : word)}${why}${state.since ? ` since ${stamp(p.host, DAY, state.since)}; ${ago(clock.now() - state.since)} ago` : ''}`
  );
  if (name.endsWith('.timer')) {
    const next = await units.next(name);
    p.line(
      `    Trigger: ${next === null ? 'n/a' : `${stamp(p.host, DAY, next)}; ${ago(next - clock.now())} left`}`
    );
    p.line(`   Triggers: ● ${file?.sections.Timer?.Unit?.at(-1) ?? name.replace(/\.timer$/, '.service')}`);
  }
  const docs = file?.sections.Unit?.Documentation?.at(-1) ?? own?.docs;
  if (docs) p.line(`       Docs: ${docs}`);
  const pid = units.pid(name);
  const program = (own?.who ?? own?.exec ?? file?.sections.Service?.ExecStart?.at(-1) ?? '')
    .replace(/^[-@:+!]*/, '')
    .split(' ')[0]
    .split('/')
    .pop()
    ?.slice(0, 15);
  const code = /^exited (\d+)/.exec(state.result ?? '')?.[1];
  if (!pid && code !== undefined && file)
    p.line(
      `    Process: ${1000 + (hash(name) % 9000)} ExecStart=${file.sections.Service?.ExecStart?.at(-1)} (code=exited, status=${code}${code === '0' ? '/SUCCESS' : code === '1' ? '/FAILURE' : code === '203' ? '/EXEC' : ''})`
    );
  if (pid) {
    const tree = p.host
      .processList()
      .filter((e) => e.pid === pid || (!!e.job && e.job === units.jobOf(name)));
    p.line(`   Main PID: ${pid} (${program})`);
    p.line(`      Tasks: ${Math.max(1, tree.length)} (limit: ${p.host.vcpus * 2400})`);
    const memory = 4 + (hash(name) % 200) / 10;
    p.line(`     Memory: ${memory.toFixed(1)}M (peak: ${(memory + 1 + (hash(name) % 26) / 10).toFixed(1)}M)`);
    p.line(`        CPU: ${((clock.now() - state.since) * 0.0004 + 24).toFixed(0)}ms`);
    p.line(`     CGroup: /system.slice/${name}`);
    const shown = tree.length
      ? tree.map((e) => [e.pid, e.command] as const)
      : [[pid, own?.exec ?? ''] as const];
    shown.forEach(([n, command], i) =>
      p.line(wide(`             ${i === shown.length - 1 ? '└─' : '├─'}${n} ${command}`))
    );
  }
  const log = (await p.host.journal.all())
    .filter((e) => e.unit === name && e.at >= p.host.bootedAt)
    .slice(-lines);
  if (lines && log.length) {
    p.line();
    for (const e of log) p.line(wide(bare ? e.text : entryLine(p, e)));
  }
  if (await units.stale(name))
    p.err(
      `Warning: The unit file, source configuration file or drop-ins of ${name} changed on disk. Run 'systemctl daemon-reload' to reload units.\n`
    );
  return state.active !== 'active' && state.active !== 'activating';
}

/* ------------------------------------------------------- journal --------------------------------------------------- */

const entryLine = (p: Proc, e: JournalEntry, format = '%b %d %H:%M:%S'): string =>
  `${stamp(p.host, format, e.at)} ${p.host.name} ${e.who}${e.pid ? `[${e.pid}]` : ''}: ${e.text}`;

/** What the kernel and systemd said while the machine came up. */
export function kernelLines(p: Proc): [number, string][] {
  const { machine, sku, cpu, storage } = p.host;
  const disk = storage.blocks()[0];
  const main = storage.mounts()[0];
  return [
    [
      0,
      `Linux version ${p.host.kernel} (buildd@lcy02-amd64-109) (x86_64-linux-gnu-gcc-13 (Ubuntu 13.3.0-6ubuntu2~24.04) 13.3.0, GNU ld (GNU Binutils for Ubuntu) 2.42)`
    ],
    [
      0,
      `Command line: BOOT_IMAGE=/vmlinuz-${p.host.kernel} root=LABEL=cloudimg-rootfs ro console=tty1 console=ttyS0`
    ],
    [0, 'BIOS-provided physical RAM map:'],
    [0.02, 'DMI: QEMU Standard PC (Q35 + ICH9, 2009), BIOS 2024.02 04/01/2024'],
    [0.03, 'Hypervisor detected: KVM'],
    [0.214, `smpboot: CPU0: ${cpu.model}`],
    [
      0.3,
      `Memory: ${Math.floor(p.host.ramGb * 1024 * 1024 * 0.983)}K/${p.host.ramGb * 1024 * 1024}K available`
    ],
    [
      0.902,
      `smp: Brought up ${p.host.vcpus >= 64 ? 2 : 1} node${p.host.vcpus >= 64 ? 's' : ''}, ${p.host.vcpus} CPUs`
    ],
    [
      1.902,
      disk.name.startsWith('nvme')
        ? 'nvme nvme0: 32/0/0 default/read/poll queues'
        : `virtio_blk virtio2: [${disk.name}] ${Math.floor(disk.size / 512)} 512-byte logical blocks (${(disk.size / 1e12).toFixed(2)} TB/${(disk.size / 1024 ** 4).toFixed(2)} TiB)`
    ],
    [
      3.411,
      `EXT4-fs (${main.device.replace('/dev/', '')}): mounted filesystem ${storage.content(main.device.replace('/dev/', ''))?.uuid ?? ''} ro with ordered data mode. Quota mode: none.`
    ],
    [4.02, `systemd[1]: Detected virtualization kvm.`],
    [4.03, `systemd[1]: Hostname set to <${p.host.name}>.`],
    ...Array.from({ length: machine?.gpuCount ?? 0 }, (_, i): [number, string] => [
      7.1 + i * 0.4,
      `nvidia 0000:${(0x41 + i * 0x10).toString(16)}:00.0: enabling device (0140 -> 0142)`
    ]),
    ...(sku
      ? ([
          [
            9.8 + (machine?.gpuCount ?? 0) * 0.4,
            'NVRM: loading NVIDIA UNIX Open Kernel Module for x86_64  580.95.05  Release Build  (dvs-builder@U22-I3-AF03-09-1)  Tue Sep 23 10:11:16 UTC 2025'
          ]
        ] as [number, string][])
      : [])
  ];
}
async function entries(p: Proc): Promise<JournalEntry[]> {
  const boot = p.host.bootedAt;
  const start: JournalEntry[] = kernelLines(p).map(([t, text]) => ({
    at: boot + t * 1000,
    unit: '',
    who: 'kernel',
    pid: 0,
    text
  }));
  let at = boot + 4300;
  for (const name of await p.host.units.names()) {
    const own = p.host.units.own(name);
    if (!own || own.disabled || p.host.units.state(name).since > boot + 60_000) continue;
    at += 30 + (hash(name) % 90);
    start.push({
      at,
      unit: name,
      who: 'systemd',
      pid: 1,
      text: `${own.type === 'target' ? 'Reached target' : own.once ? 'Finished' : 'Started'} ${name} - ${own.about}.`
    });
    if (name === 'ssh.service')
      start.push({
        at: at + 4,
        unit: name,
        who: 'sshd',
        pid: p.host.units.pid(name) ?? 901,
        text: 'Server listening on 0.0.0.0 port 22.'
      });
  }
  return [...start, ...(await p.host.journal.all())].sort((a, b) => a.at - b.at);
}
/** '10 min ago', 'today', '2025-12-22 10:00', '-1h', '@1700000000' */
export function when(text: string): Ms {
  const now = clock.now();
  const day = Math.floor(now / 86_400_000) * 86_400_000;
  if (text === 'now') return now;
  if (text === 'today') return day;
  if (text === 'yesterday') return day - 86_400_000;
  if (/^@\d/.test(text)) return Number(text.slice(1)) * 1000;
  const size: Record<string, number> = {
    s: 1,
    sec: 1,
    second: 1,
    m: 60,
    min: 60,
    minute: 60,
    h: 3600,
    hr: 3600,
    hour: 3600,
    d: 86_400,
    day: 86_400,
    w: 604_800,
    week: 604_800,
    month: 2_629_800
  };
  const back = /^-|ago$/.test(text);
  if (back || text.startsWith('+')) {
    let ms = 0;
    for (const [, n, unit] of text.matchAll(/([\d.]+)\s*([a-z]*)/g))
      if (unit !== 'ago') ms += Number(n) * (size[unit.replace(/(.)s$/, '$1')] ?? 1) * SECOND;
    return now + (back ? -ms : ms);
  }
  if (/^\d\d?:\d\d/.test(text))
    return Date.parse(
      `${new Date(day).toISOString().slice(0, 10)}T${text.length === 5 ? `${text}:00` : text}Z`
    );
  const at = Date.parse(
    `${text
      .trim()
      .replace(' ', 'T')
      .replace(/ ?UTC$/, '')}${/\d\d:\d\d/.test(text) ? 'Z' : 'T00:00:00Z'}`
  );
  if (Number.isNaN(at)) throw new Fatal(`Failed to parse timestamp: ${text}`, 1, false);
  return at;
}

export const journalctl: Program = async (p) => {
  const { opts, all, rest } = options(
    p,
    'u:fn::xerb::kaqo:p:t:S:U:g:lmN',
    {
      'unit:': 'u',
      follow: 'f',
      'lines?': 'n',
      'no-pager': 'x',
      'pager-end': 'e',
      reverse: 'r',
      'boot?': 'b',
      dmesg: 'k',
      'since:': 'S',
      'until:': 'U',
      'output:': 'o',
      'priority:': 'p',
      'identifier:': 't',
      'grep:': 'g',
      'disk-usage': 'usage',
      'list-boots': 'boots',
      'vacuum-time:': 'vacuum',
      'vacuum-size:': 'vacuum',
      'vacuum-files:': 'vacuum',
      rotate: 'rotate',
      flush: 'rotate',
      sync: 'rotate',
      'no-hostname': 'nohost',
      'no-tail': 'x',
      utc: 'x',
      quiet: 'q',
      system: 'x',
      user: 'user',
      catalog: 'x',
      verify: 'verify',
      all: 'a'
    },
    {
      args: p.args.flatMap((a, i, list) =>
        /^(-n|--lines)$/.test(a) && /^(\d+|all)$/.test(list[i + 1] ?? '')
          ? [`--lines=${list[i + 1]}`]
          : /^(\d+|all)$/.test(a) && /^(-n|--lines)$/.test(list[i - 1] ?? '')
            ? []
            : [a]
      )
    }
  );
  if (p.host.kind !== 'owned') return p.line('No journal files were found.\n-- No entries --');
  if (opts.usage)
    return p.line(
      `Archived and active journals take up ${human((await p.fs.stat(p.host.journal.path).catch(() => null))?.size ?? 8 * 1024 * 1024)} in the file system.`
    );
  if (opts.vacuum || opts.rotate)
    return opts.vacuum
      ? p.err(
          `Vacuuming done, freed 0B of archived journals from /var/log/journal/${p.host.journal.machineId}.\n`
        )
      : undefined;
  if (opts.boots)
    return p.line(
      `IDX BOOT ID                          FIRST ENTRY                 LAST ENTRY\n  0 ${uuidOf(`boot:${p.host.key}:${p.host.bootedAt}`).replace(/-/g, '')} ${stamp(p.host, DAY, p.host.bootedAt)} ${stamp(p.host, DAY, clock.now())}`
    );
  // People outside adm and systemd-journal only see their own messages.
  const reader =
    !p.uid || p.host.accounts.groupsOf(p.user).some((g) => /^(adm|systemd-journal|sudo)$/.test(g.name));
  if (!reader && !opts.q)
    p.err(
      "Hint: You are currently not seeing messages from other users and the system.\n      Users in groups 'adm', 'systemd-journal' can see all messages.\n      Pass -q to turn off this notice.\n"
    );
  const units = (all.u ?? []).map(unitName);
  const level =
    opts.p === undefined
      ? 7
      : /^\d$/.test(String(opts.p))
        ? Number(opts.p)
        : ['emerg', 'alert', 'crit', 'err', 'warning', 'notice', 'info', 'debug'].indexOf(
            String(opts.p)
              .replace('error', 'err')
              .replace(/^warn$/, 'warning')
          );
  const since =
    typeof opts.S === 'string'
      ? when(opts.S)
      : opts.b === undefined || (typeof opts.b === 'string' && opts.b !== '0')
        ? 0
        : p.host.bootedAt;
  const until = typeof opts.U === 'string' ? when(opts.U) : Infinity;
  let search: RegExp | null = null;
  try {
    search = typeof opts.g === 'string' ? new RegExp(opts.g, /[A-Z]/.test(opts.g) ? '' : 'i') : null;
  } catch {
    throw new Fatal(`Bad pattern "${String(opts.g)}"`, 1, false);
  }
  const matches = rest.filter((r) => r.includes('=')).map((r) => r.split('='));
  const fits = (e: JournalEntry): boolean =>
    reader &&
    (!units.length ||
      units.some((u) =>
        /[*?]/.test(u)
          ? new RegExp(`^${u.replace(/\./g, '\\.').replace(/\*/g, '.*')}$`).test(e.unit)
          : e.unit === u
      )) &&
    (!opts.k || e.who === 'kernel') &&
    (!all.t || all.t.includes(e.who)) &&
    (e.level ?? 6) <= level &&
    e.at >= since &&
    e.at <= until &&
    (!search || search.test(e.text)) &&
    matches.every(
      ([key, value]) =>
        ({ _SYSTEMD_UNIT: e.unit, _PID: String(e.pid), SYSLOG_IDENTIFIER: e.who, _COMM: e.who })[key] ===
        value
    );
  const format = typeof opts.o === 'string' ? opts.o : 'short';
  const FORMATS: Record<string, string> = {
    short: '%b %d %H:%M:%S',
    'short-full': DAY,
    'short-iso': '%Y-%m-%dT%H:%M:%S%z',
    'short-precise': '%b %d %H:%M:%S.%N',
    'short-unix': '%s'
  };
  const show = (e: JournalEntry): void => {
    if (format === 'cat') p.line(e.text);
    else if (format.startsWith('json'))
      p.line(
        JSON.stringify(
          {
            __REALTIME_TIMESTAMP: String(e.at * 1000),
            _HOSTNAME: p.host.name,
            PRIORITY: String(e.level ?? 6),
            SYSLOG_IDENTIFIER: e.who,
            _PID: String(e.pid),
            ...(e.unit ? { _SYSTEMD_UNIT: e.unit } : {}),
            MESSAGE: e.text
          },
          null,
          format === 'json-pretty' ? 8 : undefined
        )
      );
    else {
      const text = entryLine(p, e, FORMATS[format] ?? FORMATS.short);
      const bold = p.isTty && (e.level ?? 6) <= 3 ? '1;31' : p.isTty && (e.level ?? 6) === 4 ? '1;33' : '';
      p.line(
        bold ? `\x1b[${bold}m${text}\x1b[0m` : opts.nohost ? text.replace(` ${p.host.name} `, ' ') : text
      );
    }
  };
  const known = (await entries(p)).filter(fits);
  const count =
    opts.n === undefined
      ? opts.f
        ? 10
        : opts.e
          ? 1000
          : Infinity
      : opts.n === true
        ? 10
        : opts.n === 'all'
          ? Infinity
          : Number(opts.n);
  const shown = count === Infinity ? known : count ? known.slice(-count) : [];
  if (opts.r) shown.reverse();
  if (!shown.length && !opts.f) p.line('-- No entries --');
  for (const e of shown) show(e);
  if (!opts.f) return 0;
  const stop = p.host.journal.follow((e) => {
    if (fits(e)) show(e);
  });
  try {
    for (;;) await p.sleep(3_600_000);
  } finally {
    stop();
  }
};

export const logger: Program = async (p) => {
  const { opts, rest } = options(p, 'isf:t:p:n:P:Tdu:', {
    id: 'i',
    stderr: 's',
    'file:': 'f',
    'tag:': 't',
    'priority:': 'p',
    'server:': 'n'
  });
  const level = ['emerg', 'alert', 'crit', 'err', 'warning', 'notice', 'info', 'debug'].indexOf(
    String(opts.p ?? 'user.notice')
      .split('.')
      .pop()
      ?.replace(/^warn$/, 'warning')
      .replace(/^error$/, 'err') ?? ''
  );
  if (level < 0) throw new Fatal(`unknown priority name: ${String(opts.p)}`);
  const text = rest.length
    ? rest.join(' ')
    : typeof opts.f === 'string'
      ? await p.textOf(opts.f)
      : await p.stdin.text();
  for (const line of text.replace(/\n$/, '').split('\n')) {
    const who = typeof opts.t === 'string' ? opts.t : p.user;
    p.host.journal.add({ unit: '', who, pid: opts.i ? p.pid : 0, text: line, level, uid: p.uid });
    if (p.host.kind === 'owned')
      await p.fs
        .append(
          '/var/log/syslog',
          `${stamp(p.host, '%Y-%m-%dT%H:%M:%S.%N+00:00').replace(/\.(\d{6})\d*/, '.$1')} ${p.host.name} ${who}: ${line}\n`
        )
        .catch(() => undefined);
    if (opts.s) p.err(`<${8 + level}>${stamp(p.host, '%b %d %H:%M:%S')} ${who}: ${line}\n`);
  }
};

export const dmesg: Program = async (p) => {
  const { opts } = options(p, 'TtHwWCcLkul:f:xenrsS', {
    ctime: 'T',
    follow: 'w',
    'follow-new': 'W',
    clear: 'C',
    'read-clear': 'c',
    human: 'H',
    'level:': 'l',
    'color?': 'L',
    notime: 't',
    kernel: 'k',
    reltime: 'e',
    nopager: 'P',
    'time-format:': 'format',
    'facility:': 'f',
    'since:': 'since'
  });
  if (p.host.kind !== 'owned' || p.uid) throw new Fatal('read kernel buffer failed: Operation not permitted');
  const boot = p.host.bootedAt;
  if (opts.C)
    return p.host.update((r) => void (r.kernel = { ...r.kernel, 'dmesg:cleared': String(clock.now()) }));
  const cleared = Number(p.host.record.kernel?.['dmesg:cleared'] ?? 0);
  const list: JournalEntry[] = [
    ...kernelLines(p).map(([t, text]) => ({ at: boot + t * 1000, unit: '', who: 'kernel', pid: 0, text })),
    ...(await p.host.journal.all()).filter((e) => e.who === 'kernel' && e.at >= boot)
  ].filter((e) => e.at > cleared);
  const show = (e: JournalEntry): void => {
    const t = (e.at - boot) / 1000;
    p.line(
      opts.t
        ? e.text
        : opts.T || opts.format === 'ctime'
          ? `[${stamp(p.host, '%a %b %e %H:%M:%S %Y', e.at)}] ${e.text}`
          : opts.format === 'iso'
            ? `${stamp(p.host, '%Y-%m-%dT%H:%M:%S,%N+00:00', e.at)} ${e.text}`
            : `[${t.toFixed(6).padStart(12)}] ${e.text}`
    );
  };
  const levels = typeof opts.l === 'string' ? opts.l.split(',') : null;
  const fits = (e: JournalEntry): boolean =>
    !levels ||
    levels.includes(['emerg', 'alert', 'crit', 'err', 'warn', 'notice', 'info', 'debug'][e.level ?? 6]);
  if (!opts.W) for (const e of list.filter(fits)) show(e);
  if (!opts.w && !opts.W) return 0;
  const stop = p.host.journal.follow((e) => {
    if (e.who === 'kernel' && fits(e)) show(e);
  });
  try {
    for (;;) await p.sleep(3_600_000);
  } finally {
    stop();
  }
};

/* ------------------------------------------------------ systemd's friends ------------------------------------------ */

export const systemdRun: Program = async (p) => {
  const { opts, all, rest } = options(
    p,
    'u:p:E:tPqdrGM:H:',
    {
      'unit:': 'u',
      'property:': 'p',
      'setenv:': 'E',
      pty: 't',
      pipe: 'P',
      wait: 'wait',
      quiet: 'q',
      'same-dir': 'd',
      'remain-after-exit': 'r',
      collect: 'G',
      scope: 'scope',
      user: 'user',
      'uid:': 'uid',
      'gid:': 'gid',
      'description:': 'about',
      'working-directory:': 'cwd',
      'on-calendar:': 'cal',
      'on-active:': 'active',
      'on-boot:': 'onboot',
      'on-unit-active:': 'again',
      'slice:': 'x',
      'service-type:': 'type',
      'nice:': 'x',
      'no-block': 'x',
      'timer-property:': 'x',
      'no-ask-password': 'x',
      'expand-environment:': 'x',
      shell: 'S'
    },
    { stopAtFirst: true }
  );
  needSystemd(p);
  if (!rest.length && !opts.S) throw new Fatal('Command line to execute required.');
  if (opts.user) throw new Fatal('Failed to connect to bus: No medium found', 1, false);
  if (p.uid && !opts.scope)
    throw new Fatal('Failed to start transient service unit: Interactive authentication required.', 1, false);
  const argv = rest.length ? rest : ['/bin/bash'];
  if (opts.scope) {
    if (!opts.q)
      p.err(
        `Running as unit: run-r${crypto.randomUUID().replace(/-/g, '')}.scope; invocation ID: ${crypto.randomUUID().replace(/-/g, '')}\n`
      );
    return p.exec(argv);
  }
  const path = argv[0].includes('/') ? argv[0] : await p.shell.which(argv[0], p.env.PATH);
  if (!path) throw new Fatal(`Failed to find executable ${argv[0]}: No such file or directory`, 1, false);
  const timer = opts.cal || opts.active || opts.onboot || opts.again;
  const base =
    typeof opts.u === 'string'
      ? opts.u.replace(/\.service$/, '')
      : `run-r${crypto.randomUUID().replace(/-/g, '')}`;
  const name = `${base}.service`;
  if (/^(active|activating)$/.test(p.host.units.state(name).active))
    throw new Fatal(
      `Failed to start transient service unit: Unit ${name} was already loaded or has a fragment file.`,
      1,
      false
    );
  const quote = (a: string): string =>
    (/^[\w@%+=:,./-]+$/.test(a) ? a : `"${a.replace(/(["\\])/g, '\\$1').replace(/\n/g, '\\n')}"`)
      .replace(/\$/g, '$$$$')
      .replace(/%/g, '%%');
  const service: Record<string, string[]> = {
    ExecStart: [[path, ...argv.slice(1)].map(quote).join(' ')],
    Type: [String(opts.type ?? 'simple')],
    Environment: (all.E ?? []).map(
      (e) => `"${(e.includes('=') ? e : `${e}=${p.env[e] ?? ''}`).replace(/"/g, '\\"')}"`
    )
  };
  if (opts.uid) service.User = [String(opts.uid)];
  if (opts.gid) service.Group = [String(opts.gid)];
  if (opts.cwd || opts.d) service.WorkingDirectory = [opts.d ? p.cwd : String(opts.cwd)];
  if (opts.r) service.RemainAfterExit = ['yes'];
  const unit: Record<string, string[]> = {
    Description: [String(opts.about ?? [path, ...argv.slice(1)].join(' '))]
  };
  for (const item of all.p ?? []) {
    const at = item.indexOf('=');
    const key = item.slice(0, at);
    (/^(After|Requires|Wants|Conflicts|StartLimit)/.test(key) ? unit : service)[key] = [item.slice(at + 1)];
  }
  if (timer) {
    const when: Record<string, string[]> = {};
    if (opts.cal) when.OnCalendar = [String(opts.cal)];
    if (opts.active) when.OnActiveSec = [String(opts.active)];
    if (opts.onboot) when.OnBootSec = [String(opts.onboot)];
    if (opts.again) when.OnUnitActiveSec = [String(opts.again)];
    if (opts.cal && !parseCalendar(String(opts.cal)))
      throw new Fatal(`Failed to parse calendar event specification: Invalid argument`, 1, false);
    // Timers outlive this page, so their units are real files.
    const text = (sections: Record<string, Record<string, string[]>>): string =>
      Object.entries(sections)
        .map(
          ([s, keys]) =>
            `[${s}]\n${Object.entries(keys)
              .flatMap(([k, v]) => v.map((x) => `${k}=${x}`))
              .join('\n')}\n`
        )
        .join('\n');
    await p.fs.save(`/run/systemd/system/${name}`, text({ Unit: unit, Service: service }));
    await p.fs.save(`/run/systemd/system/${base}.timer`, text({ Unit: unit, Timer: when }));
    p.host.units.reload();
    await p.host.units.start(`${base}.timer`);
    if (!opts.q) p.err(`Running timer as unit: ${base}.timer\nWill run service as unit: ${name}\n`);
    return 0;
  }
  if (!opts.q) p.err(`Running as unit: ${name}; invocation ID: ${crypto.randomUUID().replace(/-/g, '')}\n`);
  const live = opts.t || opts.P;
  if (live)
    return p.exec(argv, {
      ...(service.WorkingDirectory ? { cwd: service.WorkingDirectory[0] } : { cwd: '/' }),
      ...(opts.uid ? { user: p.host.accounts.find(String(opts.uid))?.name ?? 'root' } : {})
    });
  const problem = await p.host.units.run(name, { Unit: unit, Service: service });
  if (problem) throw new Fatal(problem, 1, false);
  if (opts.wait) {
    while (/^(active|activating)$/.test(p.host.units.state(name).active)) await p.sleep(200);
    const { result, active } = p.host.units.state(name);
    if (!opts.q)
      p.err(
        `Finished with result: ${active === 'failed' ? 'exit-code' : 'success'}\nMain processes terminated with: code=exited/status=${/\d+/.exec(result ?? '')?.[0] ?? 0}\n`
      );
    return Number(/\d+/.exec(result ?? '')?.[0] ?? 0);
  }
  return 0;
};

export const systemdAnalyze: Program = async (p) => {
  const [verb = 'time', ...rest] = p.args.filter((a) => !a.startsWith('-'));
  if (verb === 'verify') {
    let bad = 0;
    for (const name of rest) {
      const path = name.includes('/') ? p.path(name) : `/etc/systemd/system/${unitName(name)}`;
      const text = await p.fs.readText(path).catch(() => null);
      if (text === null) {
        p.err(`Failed to prepare filename ${name}: No such file or directory\n`);
        return 1;
      }
      const title = path.split('/').pop() as string;
      const sections = parseUnit(text);
      const known: Record<string, RegExp> = {
        Unit: /^(Description|Documentation|After|Before|Requires|Requisite|Wants|BindsTo|PartOf|Upholds|Conflicts|OnFailure\w*|OnSuccess\w*|Condition\w+|Assert\w+|StartLimit\w+|DefaultDependencies|RefuseManual\w+|StopWhenUnneeded|AllowIsolate|JobTimeout\w*|RequiresMountsFor|SourcePath|FailureAction|SuccessAction|Collect\w+|IgnoreOnIsolate)$/,
        Install: /^(WantedBy|RequiredBy|UpheldBy|Alias|Also|DefaultInstance)$/,
        Timer:
          /^(On\w+|Persistent|AccuracySec|RandomizedDelaySec|FixedRandomDelay|Unit|WakeSystem|RemainAfterElapse)$/
      };
      text.split('\n').reduce((section, raw, i) => {
        const head = /^\[(.+)\]\s*$/.exec(raw)?.[1];
        if (head) return head;
        const key = /^([A-Za-z]\w*)\s*=/.exec(raw)?.[1];
        if (key && known[section] && !known[section].test(key))
          p.err(`${path}:${i + 1}: Unknown key '${key}' in section [${section}], ignoring.\n`);
        return section;
      }, '');
      const exec = sections.Service?.ExecStart?.at(-1)
        ?.replace(/^[-@:+!]*/, '')
        .split(/\s+/)[0];
      if (title.endsWith('.service') && !exec) {
        p.err(
          `${title}: Service has no ExecStart=, ExecStop=, or SuccessAction=. Refusing.\nUnit ${title} has a bad unit file setting.\n`
        );
        bad = 1;
      } else if (
        exec &&
        !(exec.startsWith('/')
          ? await p.shell.which(exec)
          : await p.shell.which(exec, '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin'))
      ) {
        p.err(`${title}: Command ${exec} is not executable: No such file or directory\n`);
        bad = 1;
      }
    }
    return bad;
  }
  if (verb === 'calendar') {
    for (const text of rest) {
      const spec = parseCalendar(text);
      if (!spec)
        throw new Fatal(`Failed to parse calendar specification '${text}': Invalid argument`, 1, false);
      const next = nextElapse(spec, clock.now());
      p.line(
        `  Original form: ${text}\n    Next elapse: ${next ? stamp(p.host, DAY, next) : 'never'}${next ? `\n       From now: ${ago(next - clock.now())} left` : ''}`
      );
    }
    return 0;
  }
  needSystemd(p);
  const kernel = 3.4;
  const user = 12 + (hash(p.host.key) % 90) / 10;
  if (verb === 'blame') {
    const rows = (await p.host.units.names())
      .filter((n) => n.endsWith('.service') && p.host.units.state(n).active === 'active')
      .map((n): [number, string] => [(hash(`${p.host.key}${n}`) % 9000) + 12, n]);
    rows.sort((a, b) => b[0] - a[0]);
    for (const [ms, n] of rows)
      p.line(`${(ms >= 1000 ? `${(ms / 1000).toFixed(3)}s` : `${ms}ms`).padStart(8)} ${n}`);
    return 0;
  }
  if (verb !== 'time') throw new Fatal(`Unknown command verb '${verb}'.`, 1, false);
  p.line(
    `Startup finished in ${kernel.toFixed(3)}s (kernel) + ${user.toFixed(3)}s (userspace) = ${(kernel + user).toFixed(3)}s \ngraphical.target reached after ${(user - 0.4).toFixed(3)}s in userspace.`
  );
  return 0;
};

export const systemdDetectVirt: Program = (p) => {
  const container = p.host.kind !== 'owned';
  const virtual = !!p.host.machine;
  const answer = p.args.some((a) => /^(-c|--container)$/.test(a))
    ? container
      ? 'docker'
      : 'none'
    : p.args.some((a) => /^(-v|--vm)$/.test(a))
      ? virtual
        ? 'kvm'
        : 'none'
      : container
        ? 'docker'
        : virtual
          ? 'kvm'
          : 'none';
  if (!p.args.some((a) => /^(-q|--quiet)$/.test(a))) p.line(answer);
  return answer === 'none' ? 1 : 0;
};
export const systemdCat: Program = async (p) => {
  const { opts, rest } = options(p, 't:p:', { 'identifier:': 't', 'priority:': 'p' }, { stopAtFirst: true });
  const who = typeof opts.t === 'string' ? opts.t : (rest[0]?.split('/').pop() ?? 'cat');
  const log = p.host.journal.writer('', who, () => p.pid);
  if (rest.length) return p.exec(rest, { stdout: log, stderr: log });
  await log.write(await p.stdin.text());
};
export const systemdNotify: Program = () => 0;
export const systemdTmpfiles: Program = async (p) => {
  if (p.uid) throw new Fatal('Failed to open directory: Permission denied', 1, false);
  const names = p.args.filter((a) => !a.startsWith('-'));
  if (!p.args.includes('--create')) return;
  const paths = names.length
    ? names.map((n) => (n.includes('/') ? p.path(n) : `/etc/tmpfiles.d/${n}`))
    : (await p.fs.list('/etc/tmpfiles.d').catch(() => [])).map((f) => f.path);
  for (const path of paths)
    for (const line of (await p.fs.readText(path)).split('\n')) {
      const [type, target, mode, user, group, , ...arg] = line.trim().split(/\s+/);
      if (!target || type.startsWith('#')) continue;
      if (/^[dDvqQ]/.test(type)) await p.fs.mkdir(target, { parents: true });
      else if (/^[fF]/.test(type) && !(await p.fs.exists(target))) await p.fs.save(target, arg.join(' '));
      else if (/^w/.test(type)) await p.fs.write(target, `${arg.join(' ')}\n`);
      if (mode && mode !== '-' && !/^w/.test(type)) await p.fs.chmod(target, Number.parseInt(mode, 8));
      if (user && user !== '-' && !/^w/.test(type))
        await p.fs.note(target, { owner: user, group: group === '-' ? user : group });
    }
};

/* ---------------------------------------------------- name, time, language ----------------------------------------- */

export const hostnamectl: Program = async (p) => {
  const { opts, rest } = options(p, 'H:M:', {
    static: 's',
    transient: 't',
    pretty: 'pretty',
    json: 'json',
    'no-ask-password': 'x'
  });
  if (p.host.kind !== 'owned') throw new Fatal(NOT_BOOTED, 1, false);
  const [verb, name] = rest;
  if ((verb === 'set-hostname' || verb === 'hostname') && name) {
    if (p.uid)
      throw new Fatal('Could not set static hostname: Interactive authentication required.', 1, false);
    return p.exec(['hostname', name]).then(async (code) => {
      await p.fs.write('/etc/hostname', `${name}\n`);
      return code;
    });
  }
  if (verb === 'hostname' || opts.s || opts.t) return p.line(p.host.name);
  if (verb && verb !== 'status') throw new Fatal(`Unknown command verb '${verb}'.`, 1, false);
  const os =
    /PRETTY_NAME="([^"]+)/.exec(await p.fs.readText('/etc/os-release').catch(() => ''))?.[1] ?? 'Ubuntu';
  const boot = uuidOf(`boot:${p.host.key}:${p.host.bootedAt}`).replace(/-/g, '');
  p.line(
    ` Static hostname: ${p.host.name}\n       Icon name: computer-vm\n         Chassis: vm 🖴\n      Machine ID: ${p.host.journal.machineId}\n         Boot ID: ${boot}\n  Virtualization: kvm\nOperating System: ${os}\n          Kernel: Linux ${p.host.kernel}\n    Architecture: x86-64\n Hardware Vendor: QEMU\n  Hardware Model: Standard PC _Q35 + ICH9, 2009_\nFirmware Version: 2024.02`
  );
};
export const timedatectl: Program = async (p) => {
  const [verb = 'status', value] = p.args.filter((a) => !a.startsWith('-'));
  needSystemd(p);
  const zone = (await p.fs.readText('/etc/timezone').catch(() => 'Etc/UTC')).trim() || 'Etc/UTC';
  if (verb === 'set-timezone') {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
    } catch {
      throw new Fatal(`Failed to set time zone: Invalid or not installed time zone '${value}'`, 1, false);
    }
    if (p.uid) throw new Fatal('Failed to set time zone: Interactive authentication required.', 1, false);
    await p.fs.write('/etc/timezone', `${value}\n`);
    p.host.update((r) => void (r.kernel = { ...r.kernel, 'unit:timezone': value }));
    return 0;
  }
  if (verb === 'set-ntp') {
    if (p.uid) throw new Fatal('Failed to set ntp: Interactive authentication required.', 1, false);
    const on = /^(true|yes|1|on)$/.test(value ?? '');
    await (on
      ? p.host.units.start('systemd-timesyncd.service')
      : p.host.units.stop('systemd-timesyncd.service'));
    return 0;
  }
  if (verb === 'list-timezones') {
    for (const name of ['Etc/UTC', ...Intl.supportedValuesOf('timeZone')]) p.line(name);
    return 0;
  }
  const ntp = p.host.units.state('systemd-timesyncd.service').active === 'active';
  if (verb === 'show')
    return p.line(
      `Timezone=${zone}\nLocalRTC=no\nCanNTP=yes\nNTP=${ntp ? 'yes' : 'no'}\nNTPSynchronized=yes`
    );
  if (verb === 'set-time')
    throw new Fatal('Failed to set time: Automatic time synchronization is enabled', 1, false);
  p.line(
    `               Local time: ${stamp(p.host, DAY)}\n           Universal time: ${stamp(p.host, DAY)}\n                 RTC time: ${stamp(p.host, '%a %Y-%m-%d %H:%M:%S')}\n                Time zone: ${zone} (UTC, +0000)\nSystem clock synchronized: yes\n              NTP service: ${ntp ? 'active' : 'inactive'}\n          RTC in local TZ: no`
  );
  return 0;
};
export const localectl: Program = async (p) => {
  const [verb = 'status', ...rest] = p.args.filter((a) => !a.startsWith('-'));
  needSystemd(p);
  if (verb === 'set-locale') {
    if (p.uid) throw new Fatal('Failed to issue method call: Interactive authentication required.', 1, false);
    await p.fs.write(
      '/etc/default/locale',
      `${rest.map((r) => (r.includes('=') ? r : `LANG=${r}`)).join('\n')}\n`
    );
    return 0;
  }
  if (verb === 'list-locales') return p.line('C.UTF-8\nen_US.UTF-8');
  p.line(
    `System Locale: ${(await p.fs.readText('/etc/default/locale').catch(() => 'LANG=C.UTF-8')).trim()}\n    VC Keymap: (unset)\n   X11 Layout: us\n    X11 Model: pc105`
  );
  return 0;
};

/* --------------------------------------------------------- service ------------------------------------------------- */

export const service: Program = async (p) => {
  const [name, verb, ...more] = p.args;
  const { units } = p.host;
  const owned = p.host.kind === 'owned';
  const inPod = [
    ...(p.host.kind === 'pod' ? ['nginx', 'ssh'] : ['cron', 'ssh']),
    ...(p.host.hasPackage('nginx') ? ['nginx'] : []),
    ...(p.host.hasPackage('docker.io') ? ['docker'] : [])
  ];
  const isOn = (unit: string): boolean =>
    owned
      ? units.state(`${unit}.service`).active === 'active'
      : (p.host.record.services[unit] ?? 'active') === 'active';
  if (name === '--status-all') {
    const list = owned
      ? (await units.names())
          .filter((n) =>
            /^(apparmor|cron|dbus|docker|nginx|ssh|ufw|unattended-upgrades|rsyslog|redis-server|fail2ban|atd|irqbalance)\.service$/.test(
              n
            )
          )
          .map((n) => n.replace('.service', ''))
      : [...new Set(inPod)];
    for (const u of list) p.line(` [ ${isOn(u) ? '+' : '-'} ]  ${u}`);
    return 0;
  }
  if (!name || !verb)
    throw new Fatal(
      'Usage: service < option > | --status-all | [ service_name [ command | --full-restart ] ]',
      1,
      false
    );
  if (owned) {
    if (!(await units.exists(unitName(name)))) {
      if (verb === 'status') {
        p.err(`Unit ${unitName(name)} could not be found.\n`);
        return 4;
      }
      p.err(`Failed to ${verb} ${unitName(name)}: Unit ${unitName(name)} not found.\n`);
      return 5;
    }
    return p.exec([
      'systemctl',
      verb === 'force-reload' ? 'reload-or-restart' : verb === '--full-restart' ? 'restart' : verb,
      ...more,
      unitName(name)
    ]);
  }
  if (!inPod.includes(name)) throw new Fatal(`${name}: unrecognized service`, 1, false);
  const label =
    {
      ssh: 'OpenBSD Secure Shell server',
      nginx: 'nginx',
      cron: 'periodic command scheduler',
      docker: 'Docker'
    }[name] ?? name;
  if (verb === 'status') {
    p.line(` * ${name === 'ssh' ? 'sshd' : name} is ${isOn(name) ? 'running' : 'not running'}`);
    return isOn(name) ? 0 : 3;
  }
  if (!/^(start|stop|restart|reload)$/.test(verb))
    throw new Fatal(`Usage: /etc/init.d/${name} {start|stop|status|restart|reload}`, 3, false);
  p.out(
    ` * ${{ start: 'Starting', stop: 'Stopping', restart: 'Restarting', reload: 'Reloading' }[verb as 'start']} ${label} ${name === 'ssh' ? 'sshd ' : ''}`
  );
  await p.sleep(300);
  p.host.update((r) => void (r.services[name] = verb === 'stop' ? 'inactive' : 'active'));
  p.line(`${' '.repeat(Math.max(1, p.cols - label.length - 26))}[ OK ]`);
  return 0;
};

/* -------------------------------------------------------- cron and at ---------------------------------------------- */

export const crontab: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'u:leri',
    { 'user:': 'u' },
    { args: p.args.map((a) => (a === '-' ? '--stdin' : a)).filter((a) => a !== '--stdin') }
  );
  const user = typeof opts.u === 'string' ? opts.u : p.user;
  if (opts.u && p.uid && user !== p.user) throw new Fatal('must be privileged to use -u', 1, false);
  if (!p.host.accounts.user(user)) throw new Fatal(`crontab:  user \`${user}' unknown`, 1, false);
  // crontab belongs to the group of cron: it may write where the user may not.
  const { fs } = p.host;
  const path = `/var/spool/cron/crontabs/${user}`;
  const text = await fs.readText(path).catch(() => null);
  const install = async (next: string, name: string): Promise<number> => {
    if (next && !next.endsWith('\n')) {
      p.err("new crontab file is missing newline before EOF, can't install.\n");
      return 1;
    }
    try {
      parseCrontab(next, user);
    } catch (error) {
      const [line, what] = (error as Error).message.split(': ');
      p.err(`"${name}":${line}: ${what}\nerrors in crontab file, can't install.\n`);
      return 1;
    }
    await fs.mkdir('/var/spool/cron/crontabs', { parents: true });
    await fs.write(path, next);
    await fs.chmod(path, 0o600);
    await fs.note(path, { owner: user, group: 'crontab' });
    return 0;
  };
  if (opts.l) {
    if (text === null) {
      p.err(`no crontab for ${user}\n`);
      return 1;
    }
    p.out(text);
    return 0;
  }
  if (opts.r) {
    if (text === null) {
      p.err(`no crontab for ${user}\n`);
      return 1;
    }
    await fs.rm(path);
    return 0;
  }
  if (opts.e) {
    const copy = `/tmp/crontab.${crypto.randomUUID().slice(0, 6)}`;
    if (text === null) p.line(`no crontab for ${user} - using an empty one`);
    const before =
      text ??
      '# Edit this file to introduce tasks to be run by cron.\n# \n# Each task to run has to be defined through a single line\n# indicating with different fields when the task will be run\n# and what command to run for the task\n# \n# m h  dom mon dow   command\n';
    await p.fs.write(copy, before);
    try {
      const status = await p.exec([p.env.VISUAL || p.env.EDITOR || 'nano', copy]);
      if (status) return status;
      const next = await p.fs.readText(copy);
      if (next === before) {
        p.line('No modification made');
        return 0;
      }
      p.line('crontab: installing new crontab');
      return await install(next, copy);
    } finally {
      await p.fs.rm(copy).catch(() => undefined);
    }
  }
  return install(rest[0] ? await p.textOf(rest[0]) : await p.stdin.text(), rest[0] ?? '-');
};

/** 'now + 5 minutes', '14:30', 'midnight tomorrow' */
function atTime(text: string): Ms | null {
  const now = clock.now();
  const day = Math.floor(now / 86_400_000) * 86_400_000;
  const words = text.toLowerCase().trim();
  const m = /^(.*?)\s*(?:\+\s*(\d+)\s*(minute|min|hour|day|week)s?)?$/.exec(words);
  const base = (m?.[1] ?? '').trim();
  const add = m?.[2]
    ? Number(m[2]) * ({ min: 60, minute: 60, hour: 3600, day: 86_400, week: 604_800 }[m[3]] ?? 60) * SECOND
    : 0;
  if (!base || base === 'now') return now + add;
  const later = base.includes('tomorrow') ? 86_400_000 : 0;
  const clockText = base.replace(/\s*(today|tomorrow)\s*/, '').trim();
  let at: number | null = null;
  const time = /^(\d\d?):?(\d\d)?\s*(am|pm)?$/.exec(clockText);
  if (time)
    at =
      ((Number(time[1]) % (time[3] ? 12 : 24)) + (time[3] === 'pm' ? 12 : 0)) * 3_600_000 +
      Number(time[2] ?? 0) * 60_000;
  else if (clockText === 'midnight') at = 0;
  else if (clockText === 'noon') at = 43_200_000;
  else if (clockText === 'teatime') at = 57_600_000;
  else if (!clockText) at = now - day;
  if (at === null) return null;
  let full = day + at + later;
  if (full <= now && !later) full += 86_400_000;
  return full + add;
}
export const at: Program = async (p) => {
  const { opts, rest } = options(p, 'f:lrdmvMq:t:c', {}, { args: p.args });
  const queue = p.host.record.queue ?? [];
  const show = (job: { id: number; at: Ms; user: string }): string =>
    `${job.id}\t${stamp(p.host, '%a %b %e %H:%M:%S %Y', job.at)} a ${job.user}`;
  if (opts.l || p.name === 'atq') {
    for (const job of queue) if (!p.uid || job.user === p.user) p.line(show(job));
    return 0;
  }
  if (opts.r || opts.d || p.name === 'atrm') {
    for (const id of rest) {
      if (!queue.some((j) => String(j.id) === id)) throw new Fatal(`Cannot find jobid ${id}`, 1, false);
      p.host.update((r) => void (r.queue = r.queue?.filter((j) => String(j.id) !== id)));
    }
    return 0;
  }
  const time = p.name === 'batch' ? clock.now() : atTime(rest.join(' '));
  if (!rest.length && p.name === 'at')
    throw new Fatal('Usage: at [-V] [-q x] [-f file] [-u username] [-mMlbv] timespec ...', 1, false);
  if (time === null)
    throw new Fatal(`syntax error. Last token seen: ${rest[0]?.[0]}\nGarbled time`, 1, false);
  p.err('warning: commands will be executed using /bin/sh\n');
  let script: string;
  if (typeof opts.f === 'string') script = await p.textOf(opts.f);
  else if (p.stdin.isTty) {
    script = '';
    for (;;) {
      const line = await p.ask('at> ');
      if (line === null) break;
      script += `${line}\n`;
    }
    p.err('at> <EOT>\n');
  } else script = await p.stdin.text();
  const id = Math.max(0, ...queue.map((j) => j.id)) + 1;
  p.host.update(
    (r) => void (r.queue = [...(r.queue ?? []), { id, at: time, user: p.user, cwd: p.cwd, script }])
  );
  p.err(`job ${id} at ${stamp(p.host, '%a %b %e %H:%M:%S %Y', time)}\n`);
  return 0;
};
