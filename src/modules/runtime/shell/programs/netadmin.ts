import { Fatal } from '../host/proc';
import { privateIp } from './system';
import type { Proc, Program } from '../host/proc';

/** Settings that are gone after a restart, like the ones the kernel keeps. */
const kept = <T>(p: Proc, key: string, empty: T): T => {
  try {
    return JSON.parse(p.host.record.kernel?.[key] ?? 'null') ?? empty;
  } catch {
    return empty;
  }
};
const keep = (p: Proc, key: string, value: unknown): void =>
  p.host.update((r) => void (r.kernel = { ...r.kernel, [key]: JSON.stringify(value) }));
const refused = (p: Proc, text: string, status: number): void => {
  if (p.uid && p.host.kind !== 'phone') throw new Fatal(text, status, false);
};

/* ------------------------------------------------------------ ip --------------------------------------------------- */

interface Device {
  name: string;
  mtu: number;
  mac: string;
  up: boolean;
  own?: string;
  driver: string;
  speed: number;
}
export function devices(p: Proc): Device[] {
  const own = privateIp(p);
  const set = kept<Record<string, { mtu?: number; up?: boolean }>>(p, 'ip:links', {});
  const hex = own.split('.').map((n) => Number(n).toString(16).padStart(2, '0'));
  const container = p.host.kind === 'pod' || p.host.kind === 'notebook';
  const list: Device[] = [
    { name: 'lo', mtu: 65536, mac: '00:00:00:00:00:00', up: true, own: '127.0.0.1/8', driver: '', speed: 0 },
    {
      name: 'eth0',
      mtu: 1500,
      mac: container ? `02:42:${hex.join(':')}` : `fa:16:3e:${hex.slice(1).join(':')}`,
      up: true,
      own: `${own}/24`,
      driver: container ? 'veth' : 'virtio_net',
      speed: container ? 10_000 : -1
    }
  ];
  return list.map((d) => ({ ...d, ...set[d.name] }));
}

export const ip: Program = async (p) => {
  const flags = p.args.filter((a) => a.startsWith('-'));
  const words = p.args.filter((a) => !a.startsWith('-'));
  if (flags.includes('-V') || flags.includes('-Version'))
    return p.line('ip utility, iproute2-6.1.0, libbpf 1.3.0');
  const [object = '', verb = '', ...args] = words;
  const only = (full: string): boolean => !!object && full.startsWith(object);
  const brief = flags.some((f) => /^-br/.test(f));
  const oneline = flags.some((f) => /^-o/.test(f));
  const v6 = flags.includes('-6');
  const own = privateIp(p);
  const net = own.replace(/\.\d+$/, '');
  const root = (): void => refused(p, 'RTNETLINK answers: Operation not permitted', 2);
  const named = ((): string | undefined => {
    const at = words.indexOf('dev');
    return at >= 0
      ? words[at + 1]
      : words.slice(2).find((w) => !/^(up|down|scope|global|type|dynamic)$/.test(w));
  })();
  if (only('address') || only('link')) {
    const link = !only('address');
    if (verb && !'show'.startsWith(verb) && !'list'.startsWith(verb) && verb !== 'ls') {
      root();
      if (link && verb === 'set') {
        const name = args[0] === 'dev' ? args[1] : args[0];
        if (!devices(p).some((d) => d.name === name))
          throw new Fatal(`Cannot find device "${name}"`, 1, false);
        const all = kept<Record<string, { mtu?: number; up?: boolean }>>(p, 'ip:links', {});
        const mtu = args.indexOf('mtu');
        if (mtu >= 0) {
          const size = Number(args[mtu + 1]);
          if (!(size >= 68 && size <= 65535))
            throw new Fatal('Error: mtu greater than device maximum.', 2, false);
          all[name] = { ...all[name], mtu: size };
        }
        if (args.includes('up')) all[name] = { ...all[name], up: true };
        if (args.includes('down')) throw new Fatal('RTNETLINK answers: Device or resource busy', 2, false);
        keep(p, 'ip:links', all);
        return 0;
      }
      throw new Fatal(
        `Command "${verb}" is unknown, try "ip ${link ? 'link' : 'address'} help".`,
        255,
        false
      );
    }
    const list = devices(p).filter((d) => !named || d.name === named);
    if (named && !list.length) throw new Fatal(`Device "${named}" does not exist.`, 1, false);
    for (const d of list) {
      const index = d.name === 'lo' ? 1 : 2;
      const state = d.name === 'lo' ? 'UNKNOWN' : 'UP';
      if (v6 && !link) {
        p.line(
          `${index}: ${d.name}: <${d.name === 'lo' ? 'LOOPBACK' : 'BROADCAST,MULTICAST'},UP,LOWER_UP> mtu ${d.mtu} state ${state} qlen 1000\n    inet6 ${d.name === 'lo' ? '::1/128 scope host noprefixroute' : `fe80::${d.mac.slice(0, 5).replace(':', '')}:${d.mac.slice(6, 8)}ff:fe${d.mac.slice(9, 11)}:${d.mac.slice(12).replace(':', '')}/64 scope link`}\n       valid_lft forever preferred_lft forever`
        );
        continue;
      }
      if (brief) {
        p.line(
          `${d.name.padEnd(16)} ${state.padEnd(14)} ${link ? `${d.mac} <${d.name === 'lo' ? 'LOOPBACK' : 'BROADCAST,MULTICAST'},UP,LOWER_UP> ` : `${d.own} `}`
        );
        continue;
      }
      const inet = `inet ${d.own}${d.name === 'lo' ? ' scope host lo' : ` ${p.host.kind === 'owned' ? 'metric 100 ' : ''}brd ${net}.255 scope global ${p.host.kind === 'owned' ? 'dynamic ' : ''}eth0`}`;
      if (oneline && !link) {
        p.line(`${index}: ${d.name}    ${inet}\\       valid_lft forever preferred_lft forever`);
        continue;
      }
      const head = `${index}: ${d.name}: <${d.name === 'lo' ? 'LOOPBACK' : 'BROADCAST,MULTICAST'},UP,LOWER_UP> mtu ${d.mtu} qdisc ${d.name === 'lo' ? 'noqueue' : 'mq'} state ${state} ${link ? 'mode DEFAULT ' : ''}group default qlen 1000${oneline ? '\\' : '\n'}    link/${d.name === 'lo' ? 'loopback' : 'ether'} ${d.mac} brd ${d.name === 'lo' ? '00:00:00:00:00:00' : 'ff:ff:ff:ff:ff:ff'}`;
      p.line(
        flags.includes('-4')
          ? `${head.split(/\n|\\/)[0]}\n    ${inet}\n       valid_lft forever preferred_lft forever`
          : link
            ? head
            : `${head}\n    ${inet}\n       valid_lft forever preferred_lft forever`
      );
    }
    return 0;
  }
  if (only('route')) {
    if (v6) return 0;
    const extra = kept<string[]>(p, 'ip:routes', []);
    if (verb === 'get') {
      const to = args[0] ?? '';
      if (!/^\d+(\.\d+){3}$/.test(to))
        throw new Fatal(`Error: any valid prefix is expected rather than "${to}".`, 1, false);
      return p.line(
        `${to} ${to.startsWith(`${net}.`) ? '' : `via ${net}.1 `}dev eth0 src ${own} uid ${p.uid} \n    cache `
      );
    }
    if (/^(add|del|delete|replace|change)$/.test(verb)) {
      root();
      const route = args.join(' ');
      if (verb.startsWith('del')) {
        const found = extra.find((r) => r.startsWith(args[0]));
        if (!found) throw new Fatal('RTNETLINK answers: No such process', 2, false);
        keep(
          p,
          'ip:routes',
          extra.filter((r) => r !== found)
        );
      } else if (verb === 'add' && extra.some((r) => r.split(' ')[0] === args[0]))
        throw new Fatal('RTNETLINK answers: File exists', 2, false);
      else keep(p, 'ip:routes', [...extra.filter((r) => r.split(' ')[0] !== args[0]), route]);
      return 0;
    }
    const lines = [
      `default via ${net}.1 dev eth0${p.host.kind === 'owned' ? ` proto dhcp src ${own} metric 100` : ''} `,
      ...extra.map((r) => `${r} `),
      `${net}.0/24 dev eth0 proto kernel scope link src ${own}${p.host.kind === 'owned' ? ' metric 100' : ''} `
    ];
    for (const line of lines) if (!words.includes('default') || line.startsWith('default')) p.line(line);
    return 0;
  }
  if (only('neighbour') || object === 'neighbor')
    return p.line(`${net}.1 dev eth0 lladdr fa:16:3e:00:00:01 REACHABLE `);
  if (only('rule'))
    return p.line('0:\tfrom all lookup local\n32766:\tfrom all lookup main\n32767:\tfrom all lookup default');
  if (only('netns')) return 0;
  if (!object || object === 'help')
    throw new Fatal(
      'Usage: ip [ OPTIONS ] OBJECT { COMMAND | help }\n       ip [ -force ] -batch filename\nwhere  OBJECT := { address | link | neighbour | netns | route | rule }\n       OPTIONS := { -V[ersion] | -s[tatistics] | -d[etails] | -r[esolve] |\n                    -h[uman-readable] | -br[ief] | -o[neline] | -4 | -6 }',
      255,
      false
    );
  throw new Fatal(`Object "${object}" is unknown, try "ip help".`, 1, false);
};

export const ethtool: Program = (p) => {
  const flag = p.args[0]?.startsWith('-') ? p.args[0] : '';
  const name = p.args.find((a) => !a.startsWith('-'));
  if (flag === '--version') return p.line('ethtool version 6.7');
  if (!name)
    throw new Fatal('ethtool: bad command line argument(s)\nFor more information run ethtool -h', 1, false);
  const d = devices(p).find((x) => x.name === name);
  if (!d)
    throw new Fatal(
      flag === '-i'
        ? 'Cannot get driver information: No such device'
        : `netlink error: no device matches name (offset 24)\nnetlink error: No such device`,
      71,
      false
    );
  if (flag === '-i')
    return p.line(
      `driver: ${d.driver || 'loopback'}\nversion: ${d.driver === 'virtio_net' ? '1.0.0' : p.host.kernel}\nfirmware-version: \nexpansion-rom-version: \nbus-info: ${d.driver === 'virtio_net' ? '0000:00:03.0' : ''}\nsupports-statistics: yes\nsupports-test: no\nsupports-eeprom-access: no\nsupports-register-dump: no\nsupports-priv-flags: no`
    );
  if (flag === '-k' || flag === '--show-features')
    return p.line(
      `Features for ${name}:\nrx-checksumming: on [fixed]\ntx-checksumming: on\nscatter-gather: on\ntcp-segmentation-offload: on\ngeneric-segmentation-offload: on\ngeneric-receive-offload: on\nlarge-receive-offload: off [fixed]`
    );
  if (flag === '-g' || flag === '--show-ring')
    return p.line(
      `Ring parameters for ${name}:\nPre-set maximums:\nRX:\t\t1024\nTX:\t\t1024\nCurrent hardware settings:\nRX:\t\t1024\nTX:\t\t1024`
    );
  if (/^-(K|G|L|C|A|s)$|^--(offload|set|change|features)/.test(flag)) {
    refused(p, 'netlink error: Operation not permitted', 75);
    if (flag === '-G')
      throw new Fatal(
        'netlink error: requested ring size exceeds maximum (offset 36)\nnetlink error: Invalid argument',
        75,
        false
      );
    if (flag === '-K') return 0;
    throw new Fatal('netlink error: Operation not supported', 95, false);
  }
  if (flag) throw new Fatal('netlink error: Operation not supported', 95, false);
  p.line(
    `Settings for ${name}:\n\tSupported ports: [  ]\n\tSupported link modes:   Not reported\n\tSupported pause frame use: No\n\tSupports auto-negotiation: No\n\tSupported FEC modes: Not reported\n\tAdvertised link modes:  Not reported\n\tAdvertised pause frame use: No\n\tAdvertised auto-negotiation: No\n\tAdvertised FEC modes: Not reported\n\tSpeed: ${d.speed > 0 ? `${d.speed}Mb/s` : 'Unknown!'}\n\tDuplex: ${d.speed > 0 ? 'Full' : 'Unknown! (255)'}\n\tAuto-negotiation: off\n\tPort: Other\n\tPHYAD: 0\n\tTransceiver: internal\n\tLink detected: yes`
  );
};

/* --------------------------------------------------------- firewalls ----------------------------------------------- */

interface Table {
  policy: Record<string, string>;
  chains: Record<string, string[]>;
}
const CHAINS: Record<string, string[]> = {
  filter: ['INPUT', 'FORWARD', 'OUTPUT'],
  nat: ['PREROUTING', 'INPUT', 'OUTPUT', 'POSTROUTING'],
  mangle: ['PREROUTING', 'INPUT', 'FORWARD', 'OUTPUT', 'POSTROUTING'],
  raw: ['PREROUTING', 'OUTPUT']
};
const freshTable = (name: string): Table => ({
  policy: Object.fromEntries(CHAINS[name].map((c) => [c, 'ACCEPT'])),
  chains: Object.fromEntries(CHAINS[name].map((c) => [c, []]))
});

export const iptables: Program = async (p) => {
  const store = p.name.startsWith('ip6') ? 'ip6tables' : 'iptables';
  const tool = store;
  refused(
    p,
    `${tool} v1.8.10 (nf_tables): Could not fetch rule set generation id: Permission denied (you must be root)`,
    4
  );
  const all = kept<Record<string, Table>>(p, store, {});
  if (p.name.endsWith('-save')) {
    for (const [name, table] of Object.entries(all))
      p.line(
        `# Generated by ${tool}-save v1.8.10 (nf_tables)\n*${name}\n${Object.keys(table.chains)
          .map((c) => `:${c} ${table.policy[c] ?? '-'} [0:0]`)
          .join('\n')}\n${Object.entries(table.chains)
          .flatMap(([c, rules]) => rules.map((r) => `-A ${c} ${r}\n`))
          .join('')}COMMIT`
      );
    return 0;
  }
  if (p.name.endsWith('-restore')) {
    const file = p.args.find((a) => !a.startsWith('-'));
    const text = file ? await p.textOf(file) : await p.stdin.text();
    const next: Record<string, Table> = p.args.some((a) => /^(-n|--noflush)$/.test(a)) ? all : {};
    let at = '';
    for (const [i, line] of text.split('\n').entries()) {
      if (!line.trim() || line.startsWith('#') || line === 'COMMIT') continue;
      if (line.startsWith('*')) {
        at = line.slice(1).trim();
        if (!CHAINS[at])
          throw new Fatal(
            `${tool}-restore v1.8.10 (nf_tables): \nline ${i + 1}: table '${at}' does not exist`,
            2,
            false
          );
        next[at] ??= freshTable(at);
      } else if (line.startsWith(':')) {
        const [chain, policy] = line.slice(1).split(' ');
        next[at].chains[chain] = [];
        if (policy !== '-') next[at].policy[chain] = policy;
      } else {
        const rule = /^-[AI]\s+(\S+)\s+(.*)$/.exec(line.trim());
        if (!rule || !next[at]?.chains[rule[1]])
          throw new Fatal(`${tool}-restore: line ${i + 1} failed`, 1, false);
        next[at].chains[rule[1]].push(rule[2]);
      }
    }
    keep(p, store, next);
    return 0;
  }
  const args = [...p.args];
  const take = (...names: string[]): string | true | undefined => {
    const at = args.findIndex((a) => names.includes(a));
    if (at < 0) return undefined;
    const value = args[at + 1] !== undefined && !args[at + 1].startsWith('-') ? args[at + 1] : true;
    args.splice(at, value === true ? 1 : 2);
    return value;
  };
  if (take('-V', '--version')) return p.line(`${tool} v1.8.10 (nf_tables)`);
  take('-w', '--wait');
  const name = String(take('-t', '--table') ?? 'filter');
  if (!CHAINS[name])
    throw new Fatal(
      `${tool} v1.8.10 (nf_tables): table '${name}' does not exist\nPerhaps ${tool} or your kernel needs to be upgraded.`,
      3,
      false
    );
  const table = (all[name] ??= freshTable(name));
  const missing = (): Fatal => new Fatal(`${tool}: No chain/target/match by that name.`, 1, false);
  const show = args.findIndex((a) => /^(-L|--list|-[nv]*L[nv]*|-S|--list-rules)$/.test(a));
  if (show >= 0) {
    const chain = args[show + 1] && !args[show + 1].startsWith('-') ? args[show + 1] : null;
    if (chain && !table.chains[chain]) throw missing();
    for (const [c, rules] of Object.entries(table.chains)) {
      if (chain && c !== chain) continue;
      if (/S|rules/.test(args[show])) {
        p.line(
          [
            table.policy[c] ? `-P ${c} ${table.policy[c]}` : `-N ${c}`,
            ...rules.map((r) => `-A ${c} ${r}`)
          ].join('\n')
        );
        continue;
      }
      p.line(
        `Chain ${c} (${table.policy[c] ? `policy ${table.policy[c]}` : '0 references'})\n${'target'.padEnd(10)} ${'prot'.padEnd(5)}opt ${'source'.padEnd(21)}destination         `
      );
      for (const [i, r] of rules.entries()) {
        const get = (flag: RegExp): string | undefined =>
          new RegExp(`(?:^|\\s)(?:${flag.source})\\s+(\\S+)`).exec(r)?.[1];
        const port = get(/--dport|--dports/);
        const state = get(/--state|--ctstate/);
        p.line(
          `${args.includes('--line-numbers') ? `${i + 1}    ` : ''}${(get(/-j|--jump/) ?? '').padEnd(10)} ${(get(/-p|--protocol/) ?? 'all').padEnd(5)}--  ${(get(/-s|--source/) ?? 'anywhere').padEnd(21)}${(get(/-d|--destination/) ?? 'anywhere').padEnd(21)}${state ? `ctstate ${state} ` : ''}${port ? `${get(/-p/) ?? ''} dpt${port.includes(',') ? 's' : ''}:${port}` : ''}`.trimEnd()
        );
      }
      if (!chain) p.line();
    }
    return 0;
  }
  const verb = args.findIndex((a) =>
    /^(-[AIDCPFNXZR]|--(append|insert|delete|check|policy|flush|new-chain|delete-chain))$/.test(a)
  );
  if (verb < 0)
    throw new Fatal(
      `${tool} v1.8.10 (nf_tables): no command specified\nTry \`${tool} -h' or '${tool} --help' for more information.`,
      2,
      false
    );
  const what =
    {
      append: 'A',
      insert: 'I',
      delete: 'D',
      check: 'C',
      policy: 'P',
      flush: 'F',
      'new-chain': 'N',
      'delete-chain': 'X'
    }[args[verb].slice(2)] ?? args[verb][1];
  const chain = args[verb + 1];
  const rest = args.slice(verb + 2);
  const rule = rest.join(' ');
  if (what === 'F')
    for (const c of chain ? [chain] : Object.keys(table.chains)) {
      if (!table.chains[c]) throw missing();
      table.chains[c] = [];
    }
  else if (what === 'X')
    for (const c of chain ? [chain] : Object.keys(table.chains).filter((x) => !table.policy[x]))
      delete table.chains[c];
  else if (what === 'N') {
    if (table.chains[chain]) throw new Fatal(`${tool}: Chain already exists.`, 1, false);
    table.chains[chain] = [];
  } else if (what === 'P') {
    if (!table.policy[chain]) throw new Fatal(`${tool}: Bad built-in chain name.`, 1, false);
    if (!/^(ACCEPT|DROP)$/.test(rest[0] ?? ''))
      throw new Fatal(`${tool}: Bad policy name. Run \`dmesg' for more information.`, 1, false);
    table.policy[chain] = rest[0];
  } else if (what !== 'Z') {
    const rules = table.chains[chain];
    if (!rules) throw missing();
    const target = /(?:^|\s)(?:-j|--jump)\s+(\S+)/.exec(rule)?.[1];
    if (
      what !== 'D' &&
      target &&
      !/^(ACCEPT|DROP|REJECT|LOG|RETURN|MASQUERADE|DNAT|SNAT|REDIRECT|TCPMSS|MARK|CONNMARK|NOTRACK|CT|TOS|DSCP|TTL)$/.test(
        target
      ) &&
      !table.chains[target]
    )
      throw new Fatal(
        `${tool} v1.8.10 (nf_tables): Chain '${target}' does not exist\nTry \`${tool} -h' or '${tool} --help' for more information.`,
        2,
        false
      );
    if (what === 'A') rules.push(rule);
    else if (what === 'I') {
      const place = /^\d+$/.test(rest[0] ?? '') ? Number(rest[0]) - 1 : 0;
      rules.splice(place, 0, /^\d+$/.test(rest[0] ?? '') ? rest.slice(1).join(' ') : rule);
    } else {
      const at = what === 'D' && /^\d+$/.test(rule) ? Number(rule) - 1 : rules.indexOf(rule);
      if (at < 0 || at >= rules.length)
        throw new Fatal(`${tool}: Bad rule (does a matching rule exist in that chain?).`, 1, false);
      if (what === 'C') return 0;
      rules.splice(at, 1);
    }
  }
  keep(p, store, all);
  return 0;
};

interface Ufw {
  on: boolean;
  incoming: string;
  outgoing: string;
  rules: [to: string, action: string, from: string, comment?: string][];
}
export const ufw: Program = async (p) => {
  if (p.args[0] === 'version' || p.args[0] === '--version')
    return p.line('ufw 0.36.2\nCopyright 2008-2023 Canonical Ltd.');
  if (p.uid) throw new Fatal('ERROR: You need to be root to run this script', 1, false);
  const args = p.args.filter((a) => !/^--(force|dry-run)$/.test(a));
  const force = args.length !== p.args.length;
  // Kept over a restart, unlike the rules in the kernel.
  const state = kept<Ufw>(p, 'unit:ufw', { on: false, incoming: 'deny', outgoing: 'allow', rules: [] });
  const [verb, ...rest] = args;
  const words = rest;
  switch (verb) {
    case 'status': {
      p.line(`Status: ${state.on ? 'active' : 'inactive'}`);
      if (!state.on) return 0;
      if (words[0] === 'verbose')
        p.line(
          `Logging: on (low)\nDefault: ${state.incoming} (incoming), ${state.outgoing} (outgoing), disabled (routed)\nNew profiles: skip`
        );
      if (!state.rules.length) return 0;
      const rows = [
        ...state.rules,
        ...state.rules.map(([to, a, from, c]) => [`${to} (v6)`, a, `${from} (v6)`, c] as Ufw['rules'][number])
      ];
      p.line(
        `\n${words[0] === 'numbered' ? '     ' : ''}To                         Action      From\n${words[0] === 'numbered' ? '     ' : ''}--                         ------      ----`
      );
      rows.forEach(([to, action, from, comment], i) =>
        p.line(
          `${words[0] === 'numbered' ? `[${String(i + 1).padStart(2)}] ` : ''}${to.padEnd(26)} ${(words[0] ? `${action} IN` : action).padEnd(11)} ${from.padEnd(26)}${comment ? ` # ${comment}` : ''}`.trimEnd()
        )
      );
      p.line();
      return 0;
    }
    case 'enable':
      if (!force && p.stdin.isTty) {
        const answer = await p.ask(
          'Command may disrupt existing ssh connections. Proceed with operation (y|n)? '
        );
        if (!/^y/i.test(answer ?? '')) return p.line('Aborted');
      }
      keep(p, 'unit:ufw', { ...state, on: true });
      return p.line('Firewall is active and enabled on system startup');
    case 'disable':
      keep(p, 'unit:ufw', { ...state, on: false });
      return p.line('Firewall stopped and disabled on system startup');
    case 'reload':
      return p.line(state.on ? 'Firewall reloaded' : 'Firewall not enabled (skipping reload)');
    case 'reset':
      keep(p, 'unit:ufw', null);
      return p.line('Resetting all rules to installed defaults.');
    case 'logging':
      return p.line(`Logging ${words[0] === 'off' ? 'disabled' : 'enabled'}`);
    case 'default': {
      const side = words[1] === 'outgoing' ? 'outgoing' : 'incoming';
      if (!/^(allow|deny|reject)$/.test(words[0] ?? '')) throw new Fatal('ERROR: Invalid syntax', 1, false);
      keep(p, 'unit:ufw', { ...state, [side]: words[0] });
      return p.line(
        `Default ${side} policy changed to '${words[0]}'\n(be sure to update your rules accordingly)`
      );
    }
    case 'allow':
    case 'deny':
    case 'reject':
    case 'limit':
    case 'delete': {
      const action = verb === 'delete' ? words.shift() : verb;
      if (verb === 'delete' && /^\d+$/.test(action ?? '')) {
        if (!state.rules[Number(action) - 1]) throw new Fatal('ERROR: Could not find rule', 1, false);
        keep(p, 'unit:ufw', { ...state, rules: state.rules.filter((_, i) => i !== Number(action) - 1) });
        return p.line('Rule deleted');
      }
      const note = words.indexOf('comment');
      const comment = note >= 0 ? words.splice(note, 2)[1] : undefined;
      const get = (key: string): string | undefined =>
        words.includes(key) ? words[words.indexOf(key) + 1] : undefined;
      const simple = words.filter((w) => w !== 'in')[0] ?? '';
      const from = get('from') && get('from') !== 'any' ? (get('from') as string) : 'Anywhere';
      const port =
        get('port') ??
        (/^[\d:,]+(\/(tcp|udp))?$/.test(simple)
          ? simple
          : (
              { ssh: '22/tcp', OpenSSH: 'OpenSSH', http: '80/tcp', https: '443/tcp' } as Record<
                string,
                string
              >
            )[simple]);
      if (!port && from === 'Anywhere')
        throw new Fatal(
          /^[a-z]/i.test(simple) ? `ERROR: Could not find a profile matching '${simple}'` : 'ERROR: Bad port',
          1,
          false
        );
      const to = port ? `${port}${get('proto') ? `/${get('proto')}` : ''}` : 'Anywhere';
      const same = (r: Ufw['rules'][number]): boolean =>
        r[0] === to && r[1] === (action ?? '').toUpperCase() && r[2] === from;
      if (verb === 'delete') {
        if (!state.rules.some(same))
          return p.line('Could not delete non-existent rule\nCould not delete non-existent rule (v6)');
        keep(p, 'unit:ufw', { ...state, rules: state.rules.filter((r) => !same(r)) });
        return p.line('Rule deleted\nRule deleted (v6)');
      }
      if (state.rules.some(same))
        return p.line('Skipping adding existing rule\nSkipping adding existing rule (v6)');
      keep(p, 'unit:ufw', {
        ...state,
        rules: [...state.rules, [to, (action ?? '').toUpperCase(), from, comment]]
      });
      return p.line(state.on ? 'Rule added\nRule added (v6)' : 'Rules updated\nRules updated (v6)');
    }
    case 'app':
      return p.line('Available applications:\n  OpenSSH');
    case undefined:
      throw new Fatal('ERROR: not enough args', 1, false);
    default:
      throw new Fatal('ERROR: Invalid syntax', 1, false);
  }
};

/* ------------------------------------------------------ names and addresses ---------------------------------------- */

export const resolvectl: Program = async (p) => {
  const [verb = 'status', ...args] = p.args.filter((a) => !a.startsWith('-'));
  if (verb === 'flush-caches' || verb === 'reset-statistics' || verb === 'reset-server-features') return 0;
  if (verb === 'query') {
    const { lookupDns } = await import('../host/network');
    let status = 0;
    for (const name of args) {
      const found = await p.race(lookupDns(name, 'A'));
      const addresses = found?.answers.filter((a) => /^\d+(\.\d+){3}$/.test(a.data)) ?? [];
      if (!addresses.length) {
        p.err(`${name}: resolve call failed: '${name}' not found\n`);
        status = 1;
      } else
        p.line(
          `${name}: ${addresses.map((a) => a.data).join(`\n${' '.repeat(name.length + 2)}`)}${' '.repeat(12)}-- link: eth0\n\n-- Information acquired via protocol DNS in 24.1ms.\n-- Data is authenticated: no; Data was acquired via local or encrypted transport: no\n-- Data from: network`
        );
    }
    return status;
  }
  if (verb === 'dns' || verb === 'domain') {
    if (args.length > 1) {
      refused(p, 'Failed to set DNS configuration: Interactive authentication required.', 1);
      return 0;
    }
    return p.line(`Global:\nLink 2 (eth0): ${verb === 'dns' ? '1.1.1.1 8.8.8.8' : ''}`);
  }
  p.line(
    'Global\n         Protocols: -LLMNR -mDNS -DNSOverTLS DNSSEC=no/unsupported\n  resolv.conf mode: stub\n\nLink 2 (eth0)\n    Current Scopes: DNS\n         Protocols: +DefaultRoute -LLMNR -mDNS -DNSOverTLS DNSSEC=no/unsupported\nCurrent DNS Server: 1.1.1.1\n       DNS Servers: 1.1.1.1 8.8.8.8'
  );
};

export const netplan: Program = async (p) => {
  const verb = p.args.find((a) => !a.startsWith('-'));
  if (!verb)
    throw new Fatal(
      'usage: /usr/sbin/netplan  [-h] [--debug]  ...\n/usr/sbin/netplan: error: the following arguments are required: command',
      1,
      false
    );
  refused(p, `/etc/netplan/50-cloud-init.yaml: Permission denied`, 1);
  const { parseYaml, YamlError } = await import('../yaml');
  const files = (await p.fs.list('/etc/netplan').catch(() => [])).filter((f) => /\.yaml$/.test(f.name));
  for (const file of files) {
    const text = await p.fs.readText(file.path);
    try {
      if (!/^(generate|apply|try|get)$/.test(verb)) break;
      parseYaml(text);
    } catch (error) {
      if (error instanceof YamlError)
        throw new Fatal(
          `${file.path}:${/line (\d+)/.exec(error.message)?.[1] ?? 1}:1: Invalid YAML: ${error.message.replace(/^line \d+: /, '')}`,
          1,
          false
        );
      throw error;
    }
    if (((await p.fs.stat(file.path))?.mode ?? 0) & 0o077)
      p.err(
        `\n** (${verb === 'apply' ? 'generate' : 'process'}:${p.host.newPid()}): WARNING **: Permissions for ${file.path} are too open. Netplan configuration should NOT be accessible by others.\n`
      );
    if (verb === 'get') p.out(text);
  }
  if (verb === 'status')
    p.line(
      `     Online state: online\n    DNS Addresses: 127.0.0.53 (stub)\n       DNS Search: .\n\n●  2: eth0 ethernet UP (networkd: eth0)\n      MAC Address: ${devices(p)[1].mac}\n        Addresses: ${privateIp(p)}/24 (dhcp)`
    );
  return 0;
};
export const networkctl: Program = (p) => {
  const [verb = 'list'] = p.args.filter((a) => !a.startsWith('-'));
  if (/^(reload|reconfigure|renew|up|down)$/.test(verb))
    return void refused(p, 'Failed to reload network settings: Interactive authentication required.', 1);
  p.line(
    'IDX LINK TYPE     OPERATIONAL SETUP     \n  1 lo   loopback carrier     unmanaged\n  2 eth0 ether    routable    configured\n\n2 links listed.'
  );
};
