import { normalizeDist } from '../../host/host';
import { PIP_COMMANDS } from '../../host/packages';
import { releaseOf } from './catalogue';
import { installedRequires } from './resolve';
import { markerApplies, parseRequirement, satisfies } from './versions';
import type { Proc } from '../../host/proc';
import type { Release } from './catalogue';

/* What pip leaves on the disk: a dist-info folder with the metadata, and a script for every command. */

const folder = (site: string, name: string, version: string): string =>
  `${site}/${normalizeDist(name).replace(/-/g, '_')}-${version}.dist-info`;

const launcher = (python: string, target: string): string => {
  const [module, name] = target.split(':');
  const [object] = name.split('.');
  return `#!${python}\n# -*- coding: utf-8 -*-\nimport re\nimport sys\nfrom ${module} import ${object}\nif __name__ == '__main__':\n    sys.argv[0] = re.sub(r'(-script\\.pyw|\\.exe)?$', '', sys.argv[0])\n    sys.exit(${name}())\n`;
};

export async function record(p: Proc, site: string, bin: string, release: Release): Promise<void> {
  const at = folder(site, release.name, release.version);
  const fields: [string, string][] = [
    ['Name', release.name],
    ['Version', release.version],
    ['Summary', release.summary],
    ['Home-page', release.homepage],
    ['Author', release.author],
    ['License', release.license]
  ];
  await p.fs.mkdir(at, { parents: true });
  await p.fs.save(
    `${at}/METADATA`,
    `Metadata-Version: 2.4\n${fields.map(([key, value]) => (value ? `${key}: ${value.replace(/\s*\n\s*/g, ' ')}\n` : '')).join('')}${release.requires.map((line) => `Requires-Dist: ${line}\n`).join('')}`
  );
  await p.fs.save(`${at}/INSTALLER`, 'pip\n');
  // The shell brings some of them itself, for instance the ones that talk to this world's Hugging Face.
  const own = !!p.host.venv(bin.replace(/\/bin$/, ''));
  const scripts = Object.entries(release.scripts).filter(([name]) => own || !PIP_COMMANDS[name]);
  if (!scripts.length) return;
  await p.fs.save(
    `${at}/entry_points.txt`,
    `[console_scripts]\n${scripts.map(([name, target]) => `${name} = ${target}\n`).join('')}`
  );
  await p.fs.mkdir(bin, { parents: true });
  const python = /^\/usr\/local\/bin$/.test(bin) ? '/usr/bin/python3' : `${bin}/python3`;
  for (const [name, target] of scripts) {
    await p.fs.save(`${bin}/${name}`, launcher(python, target));
    await p.fs.chmod(`${bin}/${name}`, 0o755);
  }
}

/** What came before pip left anything on the disk, or with the image: it gets its commands when somebody asks for it. */
export async function complete(
  p: Proc,
  site: string,
  bin: string,
  name: string,
  version: string
): Promise<void> {
  if (version.includes('+') || (await p.fs.exists(folder(site, name, version)))) return;
  const release = await releaseOf(p, `${normalizeDist(name)} ${version}`).catch(() => null);
  // Who may not write there has the package all the same.
  if (release) await record(p, site, bin, release).catch(() => undefined);
}

export async function forget(
  p: Proc,
  site: string,
  bin: string,
  name: string,
  version: string
): Promise<void> {
  const at = folder(site, name, version);
  const points = await p.fs.readText(`${at}/entry_points.txt`).catch(() => '');
  for (const [, script] of points.matchAll(/^([\w.-]+) = /gm))
    await p.fs.rm(`${bin}/${script}`).catch(() => undefined);
  if (await p.fs.exists(at)) await p.fs.rm(at);
}

export async function metadataOf(
  p: Proc,
  site: string,
  name: string,
  version: string
): Promise<Pick<Release, 'name' | 'summary' | 'homepage' | 'author' | 'license' | 'requires'> | null> {
  const text = await p.fs.readText(`${folder(site, name, version)}/METADATA`).catch(() => null);
  if (text === null) return releaseOf(p, `${name} ${version.split('+')[0]}`).catch(() => null);
  const one = (key: string): string => new RegExp(`^${key}: (.*)$`, 'm').exec(text)?.[1] ?? '';
  return {
    name: one('Name'),
    summary: one('Summary'),
    homepage: one('Home-page'),
    author: one('Author'),
    license: one('License'),
    requires: await installedRequires(p, site, name, version)
  };
}

/** What installed distributions need and do not find, in pip's words. */
export async function broken(p: Proc, site: string): Promise<string[]> {
  const here = p.host.pipPackages(p.env.VIRTUAL_ENV);
  const out: string[] = [];
  for (const [name, version] of Object.entries(here)) {
    const metadata = await p.fs.readText(`${folder(site, name, version)}/METADATA`).catch(() => null);
    if (metadata === null) continue;
    for (const [, line] of metadata.matchAll(/^Requires-Dist: (.*)$/gm)) {
      const need = parseRequirement(line);
      if (!need || !markerApplies(need.marker, [])) continue;
      const have = here[normalizeDist(need.name)];
      if (!have) out.push(`${name} ${version} requires ${normalizeDist(need.name)}, which is not installed.`);
      else if (!satisfies(have, need.spec))
        out.push(
          `${name} ${version} has requirement ${need.name}${need.spec}, but you have ${normalizeDist(need.name)} ${have}.`
        );
    }
  }
  return out;
}
