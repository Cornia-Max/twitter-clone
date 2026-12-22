import { PROGRAM_NAMES } from '../programs/registry';
import type { Host } from './host';

interface Package {
  name: string;
  /** Part of every server image. */
  base: boolean;
  commands: string[];
  admin: string[];
}
let packages: Map<string, Package> | undefined;
let owners: Map<string, Package[]> | undefined;

/** Which package of Ubuntu holds which command. Fetched once, when a server boots; the answers below need it at once. */
export async function loadCommands(): Promise<void> {
  if (packages) return;
  const { COMMAND_INDEX } = await import('./command-index');
  const all = new Map<string, Package>();
  const by = new Map<string, Package[]>();
  for (const line of COMMAND_INDEX.split('\n')) {
    const [label, commands, admin = ''] = line.split('|');
    const base = label.startsWith('*');
    const one: Package = {
      name: base ? label.slice(1) : label,
      base,
      commands: commands.split(' ').filter(Boolean),
      admin: admin.split(' ').filter(Boolean)
    };
    all.set(one.name, one);
    for (const command of [...one.commands, ...one.admin]) by.set(command, [...(by.get(command) ?? []), one]);
  }
  packages = all;
  owners = by;
}

/** Packages that hold the command. Empty for commands nobody packs, and before the list is there. */
export const packagesWith = (command: string): readonly Package[] => owners?.get(command) ?? [];
export const isBase = (name: string): boolean => packages?.get(name)?.base ?? false;
const has = (host: Host, { name, base }: Package): boolean => base || host.hasPackage(name);

/**
 * Programs that are installed, but that exist here only as files: they were compiled for a real processor, and this machine
 * has none. The shell says so when one is started.
 */
export function isCompiled(host: Host, command: string, admin: boolean): boolean {
  if (host.kind !== 'owned' || host.personal || PROGRAM_NAMES.has(command)) return false;
  return packagesWith(command).some(
    (one) => (admin ? one.admin : one.commands).includes(command) && has(host, one)
  );
}
export function compiledIn(host: Host, admin: boolean): string[] {
  if (host.kind !== 'owned' || host.personal || !packages) return [];
  return [...packages.values()]
    .filter((one) => has(host, one))
    .flatMap((one) => (admin ? one.admin : one.commands))
    .filter((command) => !PROGRAM_NAMES.has(command));
}

/** Where the package puts its commands: '/usr/bin/lz4'. */
export const commandFiles = (name: string): string[] => {
  const one = packages?.get(name);
  return one ? [...one.commands.map((c) => `/usr/bin/${c}`), ...one.admin.map((c) => `/usr/sbin/${c}`)] : [];
};

/** Of these new packages, the commands that cannot be started here. */
export const cannotStart = (names: string[]): string[] =>
  names.flatMap((name) => {
    const one = packages?.get(name);
    return one
      ? [...one.commands, ...one.admin].filter(
          // What only tells compilers their flags is missed by nobody.
          (command) => !PROGRAM_NAMES.has(command) && !/-config$/.test(command)
        )
      : [];
  });
