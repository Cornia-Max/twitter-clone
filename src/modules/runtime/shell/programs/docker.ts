import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { request } from '../host/network';
import { Fatal } from '../host/proc';
import { idText, table } from './util';
import type { Ms } from '@/contracts/common';
import type { Proc, Program } from '../host/proc';

/* Docker with what Docker Hub really has: names, tags, layers, sizes and digests are read from there. No container can
   run in a browser, so of all images only hello-world runs, which does nothing but print its text. */

const VERSION = '28.2.2';
const ROOT = '/var/lib/docker';
const LIST = `${ROOT}/image/repositories.json`;
/** Bytes per second between Docker Hub and this machine. */
const LINE = 60e6;
/** What a layer takes when it is unpacked. The Hub only says how large it is on the line. */
const UNPACKED = 2.7;

interface Layer {
  digest: string;
  size: number;
}
interface Image {
  name: string;
  tag: string;
  digest: string;
  /** When it was built, as the Hub tells it. */
  createdAt: Ms;
  layers: Layer[];
  steps: { instruction: string; size: number }[];
}
interface Container {
  id: string;
  image: string;
  command: string;
  name: string;
  createdAt: Ms;
}
interface State {
  images: Image[];
  containers: Container[];
}

interface HubTag {
  digest?: string;
  images?: { architecture: string; os: string; digest: string }[];
}
interface HubImage {
  architecture: string;
  os: string;
  digest: string;
  last_pushed?: string;
  layers?: { digest?: string; size: number; instruction: string }[];
}

const refuse = (message: string): never => {
  throw new Fatal(message, 1, false);
};
const daemonSays = (message: string): never => refuse(`Error response from daemon: ${message}`);

const short = (digest: string): string => digest.replace('sha256:', '').slice(0, 12);
const load = async (p: Proc): Promise<State> => {
  try {
    return JSON.parse(await p.host.fs.readText(LIST)) as State;
  } catch {
    return { images: [], containers: [] };
  }
};
const save = async (p: Proc, state: State): Promise<void> => {
  await p.host.fs.save(LIST, JSON.stringify(state));
};
const layerPath = ({ digest }: Layer): string => `${ROOT}/overlay2/${digest.replace('sha256:', '')}/layer`;

/** '43.3MB', the way Docker counts: in thousands, with three figures. */
function sized(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < 4) {
    value /= 1000;
    unit++;
  }
  return `${unit ? Number(value.toPrecision(3)) : value}${['B', 'kB', 'MB', 'GB', 'TB'][unit]}`;
}

function ago(at: Ms): string {
  const past = Math.max(0, clock.now() - at);
  const say = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (past < MINUTE) return say(Math.max(1, Math.round(past / SECOND)), 'second');
  if (past < HOUR) return say(Math.round(past / MINUTE), 'minute');
  if (past < 2 * DAY) return say(Math.round(past / HOUR), 'hour');
  if (past < 14 * DAY) return say(Math.round(past / DAY), 'day');
  if (past < 60 * DAY) return say(Math.round(past / DAY / 7), 'week');
  if (past < 730 * DAY) return say(Math.round(past / DAY / 30), 'month');
  return say(Math.round(past / DAY / 365), 'year');
}

/** 'python:3.12-slim' → the parts, and the address Docker Hub has it under. */
export function reference(text: string): { name: string; tag: string; path: string; registry: string } {
  if (!/^[a-z0-9]+(?:[._:/-][A-Za-z0-9_.-]+)*(?:@sha256:[0-9a-f]{64})?$/.test(text))
    refuse(
      /[A-Z]/.test(text.split(':')[0])
        ? `invalid reference format: repository name (${text.split(':')[0]}) must be lowercase`
        : 'invalid reference format'
    );
  const plain = text.split('@')[0];
  const first = plain.split('/')[0];
  const registry = plain.includes('/') && (/[.:]/.test(first) || first === 'localhost') ? first : '';
  const rest = registry ? plain.slice(registry.length + 1) : plain;
  const [name, tag = 'latest'] = rest.split(':');
  const ours = !registry || registry === 'docker.io';
  const bare = ours ? name.replace(/^library\//, '') : `${registry}/${name}`;
  return {
    name: bare,
    tag,
    path: name.includes('/') ? name : `library/${name}`,
    registry: ours ? '' : registry
  };
}

async function hub<T>(p: Proc, path: string): Promise<T | null> {
  const url = `https://hub.docker.com/v2/repositories/${path}`;
  const answer = await p
    .race(request(p.host, { url, headers: { accept: 'application/json' } }))
    .catch((error: unknown) => {
      p.job.check();
      return void error;
    });
  if (answer?.status === 404) return null;
  if (answer?.status === 429)
    daemonSays(
      'toomanyrequests: You have reached your unauthenticated pull rate limit. https://www.docker.com/increase-rate-limit'
    );
  if (answer?.status !== 200)
    daemonSays(
      'Get "https://registry-1.docker.io/v2/": net/http: request canceled while waiting for connection (Client.Timeout exceeded while awaiting headers)'
    );
  return JSON.parse(answer!.body) as T;
}

async function pull(p: Proc, text: string, quiet = false): Promise<Image> {
  const { name, tag, path, registry } = reference(text);
  if (registry)
    daemonSays(
      `Get "https://${registry}/v2/": net/http: request canceled while waiting for connection (Client.Timeout exceeded while awaiting headers)`
    );
  if (!quiet && !/:|@/.test(text.split('/').pop()!)) p.line(`Using default tag: ${tag}`);
  const [about, images] = await Promise.all([
    hub<HubTag>(p, `${path}/tags/${tag}`),
    hub<HubImage[]>(p, `${path}/tags/${tag}/images`)
  ]);
  const image = images?.find(({ os, architecture }) => os === 'linux' && architecture === 'amd64');
  if (!images || !about) {
    if (await hub<object>(p, `${path}/`))
      daemonSays(`manifest for ${name}:${tag} not found: manifest unknown: manifest unknown`);
    daemonSays(
      `pull access denied for ${name}, repository does not exist or may require 'docker login': denied: requested access to the resource is denied`
    );
  }
  if (!image) return daemonSays('no matching manifest for linux/amd64 in the manifest list entries');
  const steps = (image.layers ?? []).map(({ instruction, size }) => ({ instruction, size }));
  const layers = (image.layers ?? []).flatMap(({ digest, size }) => (digest ? [{ digest, size }] : []));
  const digest = about!.digest ?? image.digest;

  if (!quiet) p.line(`${tag}: Pulling from ${path}`);
  const state = await load(p);
  const known = state.images.find((one) => one.name === name && one.tag === tag);
  if (known?.digest !== digest) await fetchLayers(p, layers, quiet);
  if (!quiet) {
    p.line(`Digest: ${digest}`);
    p.line(
      `Status: ${known?.digest === digest ? 'Image is up to date' : 'Downloaded newer image'} for ${name}:${tag}`
    );
  }
  const pulled: Image = {
    name,
    tag,
    digest,
    createdAt: Date.parse(image.last_pushed ?? '') || clock.now(),
    layers,
    steps
  };
  // Read again: another pull may have ended in the meantime.
  const now = await load(p);
  await save(p, {
    ...now,
    images: [pulled, ...now.images.filter((one) => one.name !== name || one.tag !== tag)]
  });
  return pulled;
}

/** Three at a time over one line, like Docker does it, each unpacked when the ones before it are. */
async function fetchLayers(p: Proc, layers: Layer[], quiet: boolean): Promise<void> {
  const all = [...new Map(layers.map((layer) => [layer.digest, layer])).values()];
  const here = await Promise.all(all.map((layer) => p.host.fs.stat(layerPath(layer)).then(Boolean)));
  const got = all.map(({ size }, i) => (here[i] ? size : 0));
  const said: string[] = all.map((_, i) => (here[i] ? 'Already exists' : 'Pulling fs layer'));
  const drawn = !quiet && !!p.tty;
  const lines = (): string => all.map((layer, i) => `\x1b[2K${short(layer.digest)}: ${said[i]}`).join('\n');
  const tell = (i: number, what: string): void => {
    said[i] = what;
    if (!drawn && !quiet) p.line(`${short(all[i].digest)}: ${what}`);
  };
  if (drawn) p.out(`${lines()}\n`);
  else all.forEach((_, i) => tell(i, said[i]));
  const bar = (i: number): string => {
    const share = got[i] / Math.max(1, all[i].size);
    const width = Math.min(50, Math.max(10, p.cols - 50));
    const filled = Math.floor(share * width);
    return `Downloading [${'='.repeat(filled)}>${' '.repeat(width - filled)}]  ${sized(got[i])}/${sized(all[i].size)}`;
  };
  let before = clock.now();
  let unpacked = 0;
  while (unpacked < all.length) {
    await p.sleep(100);
    const now = clock.now();
    let room = ((now - before) / 1000) * LINE;
    before = now;
    let open = 0;
    for (let i = 0; i < all.length && open < 3; i++) {
      const missing = all[i].size - got[i];
      if (missing <= 0) continue;
      open++;
      const part = Math.min(missing, room);
      room -= part;
      got[i] += part;
      if (got[i] >= all[i].size) tell(i, 'Download complete');
      else if (drawn) said[i] = bar(i);
    }
    while (unpacked < all.length && got[unpacked] >= all[unpacked].size) {
      const layer = all[unpacked];
      if (!here[unpacked]) {
        await p.sleep(Math.min(20_000, (layer.size / 90e6) * 1000));
        await p.host.fs.save(layerPath(layer), '');
        await p.host.fs.setNominalSize(layerPath(layer), Math.round(layer.size * UNPACKED));
        tell(unpacked, 'Pull complete');
        // The line went on while this one was unpacked.
      }
      unpacked++;
    }
    if (drawn) p.out(`\x1b[${all.length}A\r${lines()}\n`);
  }
}

const HELLO = `
Hello from Docker!
This message shows that your installation appears to be working correctly.

To generate this message, Docker took the following steps:
 1. The Docker client contacted the Docker daemon.
 2. The Docker daemon pulled the "hello-world" image from the Docker Hub.
    (amd64)
 3. The Docker daemon created a new container from that image which runs the
    executable that produces the output you are currently reading.
 4. The Docker daemon streamed that output to the Docker client, which sent it
    to your terminal.

To try something more ambitious, you can run an Ubuntu container with:
 $ docker run -it ubuntu bash

Share images, automate workflows, and more with a free Docker ID:
 https://hub.docker.com/

For more examples and ideas, visit:
 https://docs.docker.com/get-started/
`;

const FIRST = [
  'quirky',
  'eager',
  'silly',
  'brave',
  'gallant',
  'nifty',
  'sleepy',
  'amazing',
  'focused',
  'clever'
];
const LAST = [
  'hopper',
  'turing',
  'lovelace',
  'curie',
  'euler',
  'noether',
  'ritchie',
  'shannon',
  'hamilton',
  'gauss'
];

async function run(p: Proc, args: string[]): Promise<number | void> {
  // Only what is needed to find the image: options that take a value would otherwise be mistaken for it.
  const valued =
    /^(?:-[eptvuwhlm]|--(?:name|env|publish|volume|user|workdir|hostname|gpus|network|memory|cpus|shm-size|entrypoint|label|restart|platform|env-file|mount|ulimit|runtime))$/;
  let at = 0;
  let remove = false;
  let given = '';
  while (args[at]?.startsWith('-')) {
    const flag = args[at];
    if (flag === '--rm') remove = true;
    if (flag === '--name') given = args[at + 1] ?? '';
    if (flag.startsWith('--name=')) given = flag.slice(7);
    at += flag !== '-t' && valued.test(flag) ? 2 : 1;
  }
  const wanted = args[at];
  if (!wanted) return usage(p, 'docker run', 'at least 1 argument');
  const { name, tag } = reference(wanted);
  let image = (await load(p)).images.find((one) => one.name === name && one.tag === tag);
  if (!image) {
    p.err(`Unable to find image '${name}:${tag}' locally\n`);
    image = await pull(p, `${wanted.includes(':') ? wanted : `${wanted}:latest`}`);
  }
  if (name !== 'hello-world') {
    p.err(
      `docker: Error response from daemon: ${name}:${tag} cannot be started: this machine's kernel does not support containers. Images can be pulled and looked at, but of all of them only hello-world runs here.\n`
    );
    return 125;
  }
  p.out(HELLO);
  p.line();
  if (remove) return;
  // Ids of containers are hexadecimal.
  const id = [...idText(`${clock.now()}${p.pid}`, 64)]
    .map((c) => (parseInt(c, 36) % 16).toString(16))
    .join('');
  const n = parseInt(id.slice(0, 6), 16);
  const state = await load(p);
  await save(p, {
    ...state,
    containers: [
      {
        id,
        image: wanted,
        command: '"/hello"',
        name: given || `${FIRST[n % FIRST.length]}_${LAST[Math.floor(n / 10) % LAST.length]}`,
        createdAt: clock.now()
      },
      ...state.containers
    ].slice(0, 200)
  });
}

function usage(p: Proc, command: string, wanted: string): number {
  p.err(
    `"${command}" requires ${wanted}.\nSee '${command} --help'.\n\nUsage:  ${command} [OPTIONS] IMAGE [COMMAND] [ARG...]\n`
  );
  return 1;
}

const stored = ({ layers }: Image): number =>
  layers.reduce((sum, { size }) => sum + Math.round(size * UNPACKED), 0);

async function images(p: Proc, args: string[]): Promise<void> {
  const only = args.find((arg) => !arg.startsWith('-'));
  const list = (await load(p)).images.filter(
    ({ name, tag }) => !only || name === only || `${name}:${tag}` === only
  );
  if (args.some((arg) => /^-\w*q/.test(arg) || arg === '--quiet'))
    return void new Set(list.map(({ digest }) => short(digest))).forEach((id) => p.line(id));
  const long = args.includes('--digests');
  p.line(
    table(
      [
        ['REPOSITORY', 'TAG', ...(long ? ['DIGEST'] : []), 'IMAGE ID', 'CREATED', 'SIZE'],
        ...list.map((image) => [
          image.name,
          image.tag,
          ...(long ? [image.digest] : []),
          short(image.digest),
          ago(image.createdAt),
          sized(stored(image))
        ])
      ],
      [],
      3
    ).trimEnd()
  );
}

async function removeImages(p: Proc, names: string[]): Promise<number> {
  if (!names.length) return usage(p, 'docker rmi', 'at least 1 argument');
  let failed = 0;
  for (const text of names.filter((name) => !name.startsWith('-'))) {
    const state = await load(p);
    const image = state.images.find(
      ({ name, tag, digest }) =>
        `${name}:${tag}` === text || (tag === 'latest' && name === text) || short(digest).startsWith(text)
    );
    if (!image) {
      p.err(`Error response from daemon: No such image: ${text.includes(':') ? text : `${text}:latest`}\n`);
      failed = 1;
      continue;
    }
    const user = state.containers.find(
      (one) => one.image === image.name || one.image === `${image.name}:${image.tag}`
    );
    if (user && !names.some((flag) => /^-f|^--force$/.test(flag))) {
      p.err(
        `Error response from daemon: conflict: unable to remove repository reference "${text}" (must force) - container ${user.id.slice(0, 12)} is using its referenced image ${short(image.digest)}\n`
      );
      failed = 1;
      continue;
    }
    const rest = state.images.filter((one) => one !== image);
    p.line(`Untagged: ${image.name}:${image.tag}`);
    p.line(`Untagged: ${image.name}@${image.digest}`);
    if (!rest.some(({ digest }) => digest === image.digest)) p.line(`Deleted: ${image.digest}`);
    for (const layer of image.layers)
      if (!rest.some(({ layers }) => layers.some(({ digest }) => digest === layer.digest))) {
        await p.host.fs.rm(layerPath(layer)).catch(() => undefined);
        p.line(`Deleted: ${layer.digest}`);
      }
    await save(p, { ...state, images: rest });
  }
  return failed;
}

async function history(p: Proc, text = ''): Promise<number | void> {
  const { name, tag } = reference(text);
  const image = (await load(p)).images.find((one) => one.name === name && one.tag === tag);
  if (!image) return daemonSays(`No such image: ${name}:${tag}`);
  p.line(
    table(
      [
        ['IMAGE', 'CREATED', 'CREATED BY', 'SIZE', 'COMMENT'],
        ...[...image.steps]
          .reverse()
          .map(({ instruction, size }, i) => [
            i ? '<missing>' : short(image.digest),
            ago(image.createdAt),
            instruction.replace(/\s+/g, ' ').replace(/^(.{44}).+$/, '$1\u2026'),
            sized(Math.round(size * UNPACKED)),
            instruction.includes('buildkit') ? 'buildkit.dockerfile.v0' : ''
          ])
      ],
      [],
      3
    ).trimEnd()
  );
}

async function ps(p: Proc, args: string[]): Promise<void> {
  const all = args.some((arg) => /^-\w*a/.test(arg) || arg === '--all');
  const list = all ? (await load(p)).containers : [];
  if (args.some((arg) => /^-\w*q/.test(arg))) return list.forEach(({ id }) => p.line(id.slice(0, 12)));
  p.line(
    table(
      [
        ['CONTAINER ID', 'IMAGE', 'COMMAND', 'CREATED', 'STATUS', 'PORTS', 'NAMES'],
        ...list.map(({ id, image, command, createdAt, name }) => [
          id.slice(0, 12),
          image,
          command,
          ago(createdAt),
          `Exited (0) ${ago(createdAt)}`,
          '',
          name
        ])
      ],
      [],
      3
    ).trimEnd()
  );
}

async function remove(p: Proc, names: string[]): Promise<number> {
  let failed = 0;
  for (const text of names.filter((name) => !name.startsWith('-'))) {
    const state = await load(p);
    const found = state.containers.find(({ id, name }) => name === text || id.startsWith(text));
    if (found) {
      await save(p, { ...state, containers: state.containers.filter((one) => one !== found) });
      p.line(text);
    } else {
      p.err(`Error response from daemon: No such container: ${text}\n`);
      failed = 1;
    }
  }
  return failed;
}

const USAGE = `Usage:  docker [OPTIONS] COMMAND

A self-sufficient runtime for containers

Common Commands:
  run         Create and run a new container from an image
  ps          List containers
  pull        Download an image from a registry
  images      List images
  version     Show the Docker version information
  info        Display system-wide information

Commands:
  history     Show the history of an image
  rm          Remove one or more containers
  rmi         Remove one or more images`;

export const docker: Program = async (p) => {
  let [verb, ...args] = p.args;
  if (!verb || verb === '--help' || verb === 'help') return p.line(USAGE);
  if (verb === '--version' || verb === '-v')
    return p.line(`Docker version ${VERSION}, build ${VERSION}-0ubuntu1~24.04.1`);
  if ((verb === 'image' || verb === 'container') && args.length) {
    const [what, ...rest] = args;
    verb =
      {
        ls: verb === 'image' ? 'images' : 'ps',
        list: verb === 'image' ? 'images' : 'ps',
        rm: verb === 'image' ? 'rmi' : 'rm'
      }[what] ?? what;
    args = rest;
  }
  // A rented GPU container is a container itself: Docker is not running inside it, there as here.
  if (p.host.kind !== 'owned' || p.host.record.services.docker === 'inactive') {
    p.err(
      'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\n'
    );
    return 1;
  }
  const member = p.host.accounts.groupsOf(p.user).some(({ name: group }) => group === 'docker');
  if (p.uid !== 0 && !p.host.personal && !member) {
    p.err(
      `permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock: Get "http://%2Fvar%2Frun%2Fdocker.sock/v1.50/info": dial unix /var/run/docker.sock: connect: permission denied\n`
    );
    return 1;
  }
  switch (verb) {
    case 'pull': {
      const quiet = args.some((arg) => arg === '-q' || arg === '--quiet');
      const name = args.find((arg) => !arg.startsWith('-'));
      if (!name) return usage(p, 'docker pull', '1 argument');
      const image = await pull(p, name, quiet);
      return p.line(`docker.io/${image.name.includes('/') ? '' : 'library/'}${image.name}:${image.tag}`);
    }
    case 'images':
      return images(p, args);
    case 'run':
      return run(p, args);
    case 'ps':
      return ps(p, args);
    case 'rmi':
      return removeImages(p, args);
    case 'rm':
      return remove(p, args);
    case 'history':
      return history(
        p,
        args.find((arg) => !arg.startsWith('-'))
      );
    case 'version':
      return p.line(
        `Client:\n Version:           ${VERSION}\n API version:       1.50\n OS/Arch:           linux/amd64\n Context:           default\n\nServer:\n Engine:\n  Version:          ${VERSION}\n  API version:      1.50 (minimum version 1.24)\n  OS/Arch:          linux/amd64`
      );
    case 'info': {
      const { images: list, containers } = await load(p);
      return p.line(
        `Client:\n Version:    ${VERSION}\n Context:    default\n\nServer:\n Containers: ${containers.length}\n  Running: 0\n  Paused: 0\n  Stopped: ${containers.length}\n Images: ${list.length}\n Server Version: ${VERSION}\n Storage Driver: overlay2\n Docker Root Dir: ${ROOT}\n Kernel Version: ${p.host.kernel}\n Architecture: x86_64\n CPUs: ${p.host.vcpus}\n Total Memory: ${p.host.ramGb}GiB\n Name: ${p.host.name}`
      );
    }
    case 'build':
    case 'buildx':
    case 'compose':
    case 'exec':
    case 'start':
      p.err(
        `docker: ${verb} needs containers, and this machine's kernel does not support them. Images can be pulled and looked at here.\n`
      );
      return 1;
    default:
      p.err(`docker: unknown command: docker ${verb}\n\nRun 'docker --help' for more information\n`);
      return 1;
  }
};
