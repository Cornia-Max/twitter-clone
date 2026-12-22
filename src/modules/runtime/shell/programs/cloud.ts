import { clock } from '@/kernel/clock';
import { Fatal, options } from '../host/proc';
import { TextReader } from '../host/streams';
import { strftime } from '../lang/printf';
import { isMap, parseYaml, YamlError } from '../yaml';
import { stamp } from './util';
import type { Proc, Program } from '../host/proc';
import type { Yaml } from '../yaml';

const INSTANCE = '/var/lib/cloud/instance';
const STATUS = '/run/cloud-init/status.json';
const VERSION = '24.4-0ubuntu1~24.04.2';

interface Status {
  stage: string | null;
  start: number;
  finished: number | null;
  errors: string[];
}
const readStatus = async (p: Proc): Promise<Status | null> => {
  const text = await p.fs.readText(STATUS).catch(() => null);
  try {
    return text ? (JSON.parse(text) as { v1: Status }).v1 : null;
  } catch {
    return null;
  }
};
const save = (p: Proc, status: Status): Promise<unknown> =>
  p.fs.save(
    STATUS,
    `${JSON.stringify({ v1: { datasource: 'DataSourceConfigDrive [net,ver=2]', ...status } }, null, 1)}\n`
  );
const quote = (text: string): string =>
  /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replace(/'/g, `'"'"'`)}'`;
const list = (value: Yaml | undefined): Yaml[] =>
  Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
const texts = (value: Yaml | undefined): string[] =>
  list(value).map((v) => (Array.isArray(v) ? v.join('=') : isMap(v) ? JSON.stringify(v) : String(v)));

const KNOWN =
  /^(allow_public_ssh_keys|ansible|apk_repos|apt(_.*)?|authkey_hash|autoinstall|bootcmd|byobu_by_default|chef|chpasswd|cloud_.*|create_hostname_file|datasource|device_aliases|disable_.*|disk_setup|drivers|fan|final_message|fqdn|fs_setup|groups|growpart|hostname|keyboard|landscape|launch-index|locale(_.*)?|lxd|manage_.*|mcollective|merge_.*|mount_default_fields|mounts|network|no_ssh_fingerprints|ntp|output|package_.*|packages|password|phone_home|power_state|prefer_fqdn_over_hostname|preserve_.*|puppet|random_seed|reporting|resize_rootfs|resolv_conf|rh_subscription|rsyslog|runcmd|salt_minion|snap|spacewalk|ssh.*|swap|syslog_fix_perms|system_info|timezone|ubuntu_.*|user|users|vendor_data|version|wireguard|write_files|yum_.*|zypper)$/;

export const cloudInit: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'hvfwlm:n:',
    {
      help: 'h',
      version: 'v',
      wait: 'w',
      long: 'l',
      'mode:': 'm',
      'name:': 'n',
      'format:': 'format',
      local: 'local',
      logs: 'logs',
      seed: 'seed',
      reboot: 'reboot',
      'machine-id': 'machine',
      system: 'system',
      'config-file:': 'c',
      all: 'all',
      'list-keys': 'keys',
      report: 'report',
      debug: 'x',
      force: 'f',
      file: 'x'
    },
    { status: 2 }
  );
  if (opts.v) return p.line(`/usr/bin/cloud-init ${VERSION}`);
  const [verb, ...args] = rest;
  const root = (): void => {
    if (p.uid)
      throw new Fatal(
        `Error:\nTry 'sudo cloud-init ${verb} ${p.args.slice(1).join(' ')}'?`.trimEnd(),
        1,
        false
      );
  };
  switch (verb) {
    case 'status': {
      let status = await readStatus(p);
      while (opts.w && status && status.finished === null) {
        p.out('.');
        await p.sleep(1000);
        status = await readStatus(p);
      }
      const state = !status
        ? 'done'
        : status.finished === null
          ? 'running'
          : status.errors.length
            ? 'error'
            : 'done';
      if (opts.w && status) p.line();
      if (opts.format === 'json')
        p.line(
          JSON.stringify(
            {
              boot_status_code: 'enabled-by-generator',
              datasource: 'configdrive',
              detail: 'DataSourceConfigDrive',
              errors: status?.errors ?? [],
              extended_status: state,
              status: state
            },
            null,
            2
          )
        );
      else p.line(`status: ${state}`);
      if (opts.l && opts.format !== 'json')
        p.line(
          `extended_status: ${state}\nboot_status_code: enabled-by-generator\nlast_update: ${utc(status?.finished ?? status?.start ?? p.host.bootedAt)}\ndetail: DataSourceConfigDrive [net,ver=2]\nerrors:${status?.errors.length ? `\n${status.errors.map((e) => `\t- ${e}`).join('\n')}` : ' []'}\nrecoverable_errors: {}`
        );
      return state === 'error' ? 1 : 0;
    }
    case 'init':
      root();
      return opts.local ? 0 : initStage(p);
    case 'modules':
      root();
      return opts.m === 'final' ? finalStage(p) : 0;
    case 'single':
      root();
      if (!opts.n)
        throw new Fatal(
          'usage: cloud-init single [-h] --name NAME [--frequency {instance,always,once}] [--report] ...\ncloud-init single: error: the following arguments are required: --name/-n',
          2,
          false
        );
      return /scripts|runcmd|package/.test(String(opts.n)) ? finalStage(p) : initStage(p);
    case 'clean':
      root();
      await p.fs.rm('/var/lib/cloud').catch(() => undefined);
      if (opts.logs)
        for (const file of ['/var/log/cloud-init.log', '/var/log/cloud-init-output.log'])
          await p.fs.rm(file).catch(() => undefined);
      return opts.reboot ? p.exec(['reboot']) : 0;
    case 'query': {
      const [key] = args;
      const file = { userdata: `${INSTANCE}/user-data.txt`, vendordata: `${INSTANCE}/vendor-data.txt` }[
        key ?? ''
      ];
      if (file) {
        if (p.uid) return p.line(`<redacted for non-root user> file:${file}`);
        p.out(await p.fs.readText(file).catch(() => ''));
        return 0;
      }
      const facts: Record<string, string> = {
        cloud_name: 'configdrive',
        instance_id: p.host.machineId ?? '',
        local_hostname: p.host.name,
        region: p.host.machine?.regionId ?? '',
        platform: 'configdrive',
        distro: 'ubuntu',
        distro_release: 'noble',
        distro_version: p.host.ubuntu,
        kernel_release: p.host.kernel,
        machine: 'x86_64'
      };
      if (opts.keys) return p.line([...Object.keys(facts), 'userdata', 'vendordata'].sort().join('\n'));
      if (opts.all) return p.line(JSON.stringify(facts, null, 1));
      if (!key)
        throw new Fatal('Expected one of the options: --all, --format, --list-keys or varname', 1, false);
      if (!facts[key]) throw new Fatal(`Undefined name ${key}`, 1, false);
      return p.line(facts[key]);
    }
    case 'schema': {
      root();
      const text =
        typeof opts.c === 'string'
          ? await p.textOf(opts.c)
          : await p.fs.readText(`${INSTANCE}/user-data.txt`).catch(() => '');
      if (!text.startsWith('#cloud-config'))
        throw new Fatal(
          `Error: Invalid schema: user-data\nCloud config schema errors: format-l1.c1: File ${typeof opts.c === 'string' ? opts.c : `${INSTANCE}/cloud-config.txt`} needs to begin with "#cloud-config"`,
          1,
          false
        );
      try {
        const bad = Object.keys(config(text)).filter((k) => !KNOWN.test(k));
        if (bad.length)
          throw new Fatal(
            `Error: Cloud config schema errors: ${bad.map((k) => `: Additional properties are not allowed ('${k}' was unexpected)`).join(', ')}`,
            1,
            false
          );
      } catch (error) {
        if (error instanceof YamlError)
          throw new Fatal(`Error: Cloud config schema errors: ${error.message}`, 1, false);
        throw error;
      }
      return p.line(`Valid schema ${typeof opts.c === 'string' ? opts.c : 'user-data'}`);
    }
    case 'analyze':
    case 'features':
    case 'collect-logs':
    case 'devel':
      throw new Fatal(`cloud-init ${verb}: this machine keeps no boot records of that kind`, 1, false);
    default:
      p.err(
        `usage: cloud-init [-h] [--version] [--debug] [--force]\n                  {init,modules,single,query,features,analyze,devel,collect-logs,clean,status,schema} ...\n${verb ? `cloud-init: error: argument subcommand: invalid choice: '${verb}'\n` : ''}`
      );
      return opts.h ? 0 : 2;
  }
};

function config(text: string): Record<string, Yaml> {
  const got = parseYaml(text);
  if (got !== null && !isMap(got)) throw new YamlError('line 1: cloud-config is not a map');
  return got ?? {};
}
const userData = (p: Proc): Promise<string> => p.fs.readText(`${INSTANCE}/user-data.txt`).catch(() => '');
const isConfig = (text: string): boolean => /^#cloud-config\b/.test(text);

const up = (p: Proc): string => (p.host.uptimeMs() / 1000).toFixed(2);
/** cloud-init writes its times in UTC, whatever the server is set to. */
const utc = (ms: number): string => strftime('%a, %d %b %Y %H:%M:%S +0000', new Date(ms));
const at = (): string => utc(clock.now());
const warning = (p: Proc, file: string, text: string): void =>
  p.out(`${stamp(p.host, '%Y-%m-%d %H:%M:%S,000')} - ${file}[WARNING]: ${text}\n`);

/** Everything of a cloud-config that has to be there before programs run: accounts, files, name, disks. */
async function initStage(p: Proc): Promise<number> {
  p.line(`Cloud-init v. ${VERSION} running 'init' at ${at()}. Up ${up(p)} seconds.`);
  const status: Status = { stage: 'init', start: clock.now(), finished: null, errors: [] };
  await save(p, status);
  const text = await userData(p);
  const scripts = `${INSTANCE}/scripts`;
  await p.fs.mkdir(scripts, { parents: true });
  if (!isConfig(text)) {
    if (text.startsWith('#!')) {
      await p.fs.write(`${scripts}/part-001`, text);
      await p.fs.chmod(`${scripts}/part-001`, 0o700);
    } else if (text.trim())
      warning(
        p,
        '__init__.py',
        `Unhandled non-multipart (text/x-not-multipart) userdata: 'b'${text.slice(0, 24).replace(/\n/g, '\\n')}...''`
      );
    return 0;
  }
  let c: Record<string, Yaml>;
  try {
    c = config(text);
  } catch (error) {
    if (!(error instanceof YamlError)) throw error;
    warning(p, 'util.py', `Failed loading yaml blob. Invalid format at ${error.message}`);
    status.errors.push(`Failed loading yaml blob. Invalid format at ${error.message}`);
    await save(p, status);
    return 1;
  }
  const unknown = Object.keys(c).filter((k) => !KNOWN.test(k));
  if (unknown.length)
    warning(
      p,
      'schema.py',
      `cloud-config failed schema validation!\n${unknown.map((k) => `Additional properties are not allowed ('${k}' was unexpected)`).join('\n')}`
    );
  const sh = (command: string): Promise<number> =>
    p.exec(['sh', '-c', command], { stdin: new TextReader('') });

  for (const line of list(c.bootcmd))
    await sh(Array.isArray(line) ? line.map((w) => quote(String(w))).join(' ') : String(line));
  if (typeof c.hostname === 'string' || typeof c.fqdn === 'string')
    await p.exec(['hostnamectl', 'set-hostname', String(c.hostname ?? c.fqdn).split('.')[0]]);
  if (typeof c.timezone === 'string') await p.exec(['timedatectl', 'set-timezone', c.timezone]);
  for (const group of list(c.groups)) {
    const name = isMap(group) ? Object.keys(group)[0] : String(group);
    await p.exec(['groupadd', '-f', name]);
    if (isMap(group)) for (const user of texts(group[name])) await p.exec(['usermod', '-aG', name, user]);
  }
  const keys = async (user: string, list: string[]): Promise<void> => {
    const account = p.host.accounts.find(user);
    if (!account || !list.length) return;
    const file = `${account.home}/.ssh/authorized_keys`;
    await p.fs.mkdir(`${account.home}/.ssh`, { parents: true });
    const before = await p.fs.readText(file).catch(() => '');
    await p.fs.write(
      file,
      `${before && !before.endsWith('\n') ? `${before}\n` : before}${list.join('\n')}\n`
    );
    await p.fs.chmod(file, 0o600);
    await p.exec(['chown', '-R', `${user}:`, `${account.home}/.ssh`]);
  };
  for (const user of list(c.users)) {
    if (!isMap(user) || typeof user.name !== 'string') continue;
    const groups = Array.isArray(user.groups)
      ? texts(user.groups)
      : typeof user.groups === 'string'
        ? user.groups.split(/\s*,\s*/)
        : [];
    if (!p.host.accounts.find(user.name))
      await p.exec([
        'useradd',
        '-m',
        '-s',
        typeof user.shell === 'string' ? user.shell : '/bin/sh',
        ...(groups.length ? ['-G', groups.join(',')] : []),
        ...(typeof user.gecos === 'string' ? ['-c', user.gecos] : []),
        user.name
      ]);
    const rules = texts(user.sudo).filter((r) => r !== 'false');
    if (rules.length)
      await p.fs
        .append(
          '/etc/sudoers.d/90-cloud-init-users',
          rules.map((r) => `${user.name as string} ${r}\n`).join('')
        )
        .catch(() =>
          p.fs.save(
            '/etc/sudoers.d/90-cloud-init-users',
            rules.map((r) => `${user.name as string} ${r}\n`).join('')
          )
        );
    await keys(user.name, texts(user.ssh_authorized_keys));
  }
  await keys(p.host.user, texts(c.ssh_authorized_keys));

  for (const file of list(c.write_files)) {
    if (!isMap(file) || typeof file.path !== 'string') continue;
    const encoding = String(file.encoding ?? 'text/plain').toLowerCase();
    let content: string | Uint8Array =
      file.content === null || file.content === undefined ? '' : String(file.content);
    if (/b64|base64/.test(encoding))
      content = Uint8Array.from(atob(content.replace(/\s+/g, '')), (ch) => ch.charCodeAt(0));
    if (/^gz/.test(encoding) && typeof content !== 'string')
      content = new Uint8Array(
        await new Response(
          new Blob([content.slice()]).stream().pipeThrough(new DecompressionStream('gzip'))
        ).arrayBuffer()
      );
    if (file.append === true)
      await p.fs.append(file.path, content).catch(() => p.fs.save(file.path as string, content));
    else {
      await p.fs.mkdir(file.path.replace(/\/[^/]*$/, '') || '/', { parents: true });
      await p.fs.write(file.path, content);
    }
    const mode = file.permissions;
    // A number was written without quotes and is octal already.
    await p.fs.chmod(
      file.path,
      typeof mode === 'number'
        ? mode & 0o7777
        : typeof mode === 'string'
          ? Number.parseInt(mode, 8) & 0o7777
          : 0o644
    );
    if (typeof file.owner === 'string') await p.exec(['chown', file.owner, file.path]);
  }
  if (isMap(c.swap) && c.swap.size) {
    const file = String(c.swap.filename ?? '/swap.img');
    await sh(
      `fallocate -l ${quote(String(c.swap.size))} ${quote(file)} && chmod 600 ${quote(file)} && mkswap ${quote(file)} && swapon ${quote(file)}`
    );
  }
  for (const entry of list(c.mounts)) {
    if (!Array.isArray(entry) || !entry[1]) continue;
    const [what, where, type = 'auto', how = 'defaults,nofail', dump = 0, pass = 2] = entry.map(String);
    const device =
      /^(ephemeral\d*|swap)$/.test(what) || what.startsWith('/') || /^(UUID|LABEL)=/.test(what)
        ? what
        : `/dev/${what}`;
    await p.fs.mkdir(where, { parents: true }).catch(() => undefined);
    await p.fs.append(
      '/etc/fstab',
      `${device}\t${where}\t${type}\t${how},comment=cloudconfig\t${dump}\t${pass}\n`
    );
    await p.exec(['mount', where]);
  }
  const commands = list(c.runcmd);
  const odd = commands.find(isMap);
  if (odd) {
    // "- echo a: b" is a map in YAML. cloud-init then runs none of the commands.
    const failure = `Failed to shellify ${JSON.stringify(c.runcmd)} into file ${scripts}/runcmd`;
    warning(p, 'util.py', `Failed running module runcmd: ${failure}`);
    p.line(
      `TypeError: Unable to shellify type 'dict'. Expected list, string, tuple. Got: ${JSON.stringify(odd)}`
    );
    status.errors.push(`('runcmd', RuntimeError('${failure}'))`);
    await save(p, status);
    return 1;
  }
  if (commands.length) {
    await p.fs.write(
      `${scripts}/runcmd`,
      `#!/bin/sh\n${commands.map((line) => (Array.isArray(line) ? line.map((w) => quote(String(w))).join(' ') : String(line))).join('\n')}\n`
    );
    await p.fs.chmod(`${scripts}/runcmd`, 0o700);
  }
  return 0;
}

/** Packages, then every script, in the order of their names. Ends with the status of the first script that failed. */
async function finalStage(p: Proc): Promise<number> {
  const status = (await readStatus(p)) ?? { stage: null, start: clock.now(), finished: null, errors: [] };
  Object.assign(status, { stage: 'modules-final', finished: null });
  await save(p, status);
  p.line(`Cloud-init v. ${VERSION} running 'modules:final' at ${at()}. Up ${up(p)} seconds.`);
  const text = await userData(p);
  let c: Record<string, Yaml> = {};
  try {
    if (isConfig(text)) c = config(text);
  } catch {
    // Reported by the stage before.
  }
  const env = { ...p.env, HOME: '/root', USER: 'root', LOGNAME: 'root', SHELL: '/bin/bash' };
  const started = clock.now();
  let failed = 0;
  const packages = texts(c.packages);
  const apt = async (...args: string[]): Promise<number> =>
    p.exec(
      [
        'apt-get',
        '--option=Dpkg::Options::=--force-confold',
        '--option=Dpkg::options::=--force-unsafe-io',
        '--assume-yes',
        '--quiet',
        ...args
      ],
      { env: { ...env, DEBIAN_FRONTEND: 'noninteractive' }, stdin: new TextReader('') }
    );
  if (isMap(c.apt) && isMap(c.apt.sources))
    for (const [name, source] of Object.entries(c.apt.sources)) {
      if (!isMap(source) || typeof source.source !== 'string') continue;
      if (typeof source.key === 'string')
        await p.fs.save(`/etc/apt/trusted.gpg.d/${name.replace(/\.\w+$/, '')}.asc`, source.key);
      if (source.source.startsWith('ppa:'))
        await p.exec(['add-apt-repository', '--no-update', '-y', source.source], { env });
      else
        await p.fs.save(
          `/etc/apt/sources.list.d/${name.replace(/(\.list)?$/, '.list')}`,
          `${source.source.replace(/\$RELEASE/g, 'noble')}\n`
        );
    }
  if (packages.length || c.package_update === true || c.package_upgrade === true) {
    failed ||= await apt('update');
    if (c.package_upgrade === true) failed ||= await apt('dist-upgrade');
    if (packages.length) {
      const code = await apt('install', ...packages);
      if (code) {
        warning(p, 'util.py', `Failed to install packages: [${packages.map((n) => `'${n}'`).join(', ')}]`);
        warning(
          p,
          'cc_package_update_upgrade_install.py',
          '1 failed with exceptions, re-raising the last one'
        );
        status.errors.push(
          '(\'package_update_upgrade_install\', ProcessExecutionError("Unexpected error while running command."))'
        );
        failed ||= code;
      }
    }
  }
  const scripts = (await p.fs.list(`${INSTANCE}/scripts`).catch(() => []))
    .filter((f) => f.type !== 'dir')
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  const broken: string[] = [];
  for (const script of scripts) {
    const code = await p.exec([script.path], { env, cwd: '/', stdin: new TextReader('') });
    await p.fs
      .append(
        '/var/log/cloud-init.log',
        `${stamp(p.host, '%Y-%m-%d %H:%M:%S,000')} - subp.py[DEBUG]: Running command ['${script.path}'] ended with exit code ${code}\n`
      )
      .catch(() => undefined);
    if (!code) continue;
    broken.push(script.name);
    failed ||= code;
  }
  if (broken.length) {
    warning(p, 'cc_scripts_user.py', `Failed to run module scripts_user (scripts in ${INSTANCE}/scripts)`);
    warning(
      p,
      'util.py',
      "Running module scripts_user (<module 'cloudinit.config.cc_scripts_user' from '/usr/lib/python3/dist-packages/cloudinit/config/cc_scripts_user.py'>) failed"
    );
    status.errors.push(
      `('scripts_user', RuntimeError('Runparts: ${broken.length} failures (${broken.join(', ')}) in ${scripts.length} attempted commands'))`
    );
  }
  if (isMap(c.snap))
    for (const command of Object.values(isMap(c.snap.commands) ? c.snap.commands : list(c.snap.commands)))
      await p.exec(
        [
          'sh',
          '-c',
          Array.isArray(command) ? command.map((w) => quote(String(w))).join(' ') : String(command)
        ],
        { env }
      );
  const seconds = ((clock.now() - started) / 1000 + p.host.uptimeMs() / 1000).toFixed(2);
  const message =
    typeof c.final_message === 'string'
      ? c.final_message
      : 'Cloud-init v. $VERSION finished at $TIMESTAMP. Datasource $DATASOURCE.  Up $UPTIME seconds';
  p.line(
    message
      .replace(
        /\$\{?(\w+)\}?/g,
        (all, key: string) =>
          ({ VERSION, TIMESTAMP: at(), DATASOURCE: 'DataSourceConfigDrive [net,ver=2]', UPTIME: seconds })[
            key.toUpperCase()
          ] ?? all
      )
      .trimEnd()
  );
  Object.assign(status, { stage: null, finished: clock.now() });
  await save(p, status);
  await p.fs.save(
    '/var/lib/cloud/data/result.json',
    `${JSON.stringify({ v1: { datasource: 'DataSourceConfigDrive [net,ver=2]', errors: status.errors } }, null, 1)}\n`
  );
  await p.fs.save(`${INSTANCE}/boot-finished`, `${seconds} - ${at()} - v. ${VERSION}\n`);
  return failed || (status.errors.length ? 1 : 0);
}
