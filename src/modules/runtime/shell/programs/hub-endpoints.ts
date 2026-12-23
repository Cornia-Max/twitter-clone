import { witnessed } from '@/world/hands';
import { request } from '../host/network';
import { Fatal, options } from '../host/proc';
import { table } from './util';
import type { Proc } from '../host/proc';

/** `hf endpoints`: the same API the site and huggingface_hub use. */
const API = 'https://api.endpoints.huggingface.cloud/v2/endpoint';
const HELP = `Usage: hf endpoints [OPTIONS] COMMAND [ARGS]...

  Manage Hugging Face Inference Endpoints.

Commands:
  delete         Delete an Inference Endpoint permanently.
  deploy         Deploy an Inference Endpoint from a Hub repository.
  describe       Get information about an existing endpoint.
  logs           Fetch the log of an Inference Endpoint.
  ls             Lists all Inference Endpoints for the given namespace.
  pause          Pause an Inference Endpoint.
  resume         Resume an Inference Endpoint.
  scale-to-zero  Scale an Inference Endpoint to zero.
  update         Update an existing endpoint.`;

/** The two whose options nobody can guess. The rest only takes a name. */
const SETUP = `  --repo TEXT                    The model on the Hub, e.g. alexr/my-model.
  --task TEXT                    e.g. text-classification. Read from the model when left out.
  --accelerator [cpu|gpu|neuron]
  --instance-type TEXT           e.g. intel-spr, nvidia-t4, nvidia-a10g
  --instance-size TEXT           e.g. x1
  --min-replica INTEGER
  --max-replica INTEGER
  --scale-to-zero-timeout INTEGER  Minutes without a request until it sleeps.
  --type [protected|public|authenticated]
  --env TEXT                     KEY=VALUE, may be repeated.
  --secrets TEXT                 KEY=VALUE, may be repeated.
  --namespace TEXT`;
const USAGE: Partial<Record<string, string>> = {
  deploy: `Usage: hf endpoints deploy [OPTIONS] NAME

  Deploy an Inference Endpoint from a Hub repository.

Options:
  --vendor TEXT                  e.g. aws  [required]
  --region TEXT                  e.g. us-east-1  [required]
${SETUP}

Examples:
  $ hf endpoints deploy my-endpoint --repo alexr/my-model --vendor aws --region us-east-1 --accelerator cpu --instance-type intel-spr --instance-size x1`,
  update: `Usage: hf endpoints update [OPTIONS] NAME

  Update an existing endpoint.

Options:
${SETUP}`,
  delete: `Usage: hf endpoints delete [OPTIONS] NAME

  Delete an Inference Endpoint permanently.

Options:
  --namespace TEXT  The namespace where the endpoint is.
  -y, --yes         Skip the confirmation prompt.
  --token TEXT      A User Access Token.
  --help            Show this message and exit.`
};

const wrong = (text: string): Fatal =>
  new Fatal(
    `Usage: hf endpoints [OPTIONS] COMMAND [ARGS]...\nTry 'hf endpoints --help' for help.\n\nError: ${text}`,
    2,
    false
  );

interface Listed {
  name: string;
  model: { repository: string; framework: string; task: string };
  provider: { vendor: string; region: string };
  status: { state: string; url?: string; message?: string };
}

export async function endpoints(
  p: Proc,
  args: string[],
  token: string | null,
  username?: string
): Promise<number | void> {
  const [verb, ...more] = args;
  if (!verb || verb === '--help') return p.line(HELP);
  const { opts, all, rest } = options(
    p,
    'y',
    {
      'namespace:': 'namespace',
      'repo:': 'repo',
      'framework:': 'framework',
      'accelerator:': 'accelerator',
      'instance-size:': 'size',
      'instance-type:': 'type',
      'region:': 'region',
      'vendor:': 'vendor',
      'task:': 'task',
      'type:': 'access',
      'min-replica:': 'min',
      'max-replica:': 'max',
      'scale-to-zero-timeout:': 'timeout',
      'env:': 'env',
      'secrets:': 'secrets',
      yes: 'yes',
      help: 'help'
    },
    { args: more, status: 2 }
  );
  if (opts.help) return p.line(USAGE[verb] ?? HELP);
  if (!token || !username) throw new Fatal('Error: Not logged in. Run `hf auth login` first.', 1, false);
  const text = (key: string): string | undefined => (typeof opts[key] === 'string' ? opts[key] : undefined);
  const owner = text('namespace') ?? username;
  const call = async (method: string, path = '', body?: unknown): Promise<string> => {
    const url = `${API}/${owner}${path}`;
    const answer = await request(p.host, {
      url,
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body === undefined ? null : JSON.stringify(body)
    });
    if (answer.status < 400) return answer.body;
    let why = answer.body;
    try {
      why = String((JSON.parse(answer.body) as { error?: unknown }).error ?? why);
    } catch {
      // Said in plain text.
    }
    throw new Fatal(`Error: ${answer.status} for url: ${url}\n${why}`, 1, false);
  };
  const show = (body: string): void => p.line(JSON.stringify(JSON.parse(body), null, 2));
  if (verb === 'ls' || verb === 'list') {
    const { items } = JSON.parse(await call('GET')) as { items: Listed[] };
    if (!items.length) return p.line('No results found.');
    return p.out(
      table(
        [
          ['NAME', 'MODEL', 'STATUS', 'TASK', 'VENDOR', 'REGION', 'URL'],
          ...items.map((one) => [
            one.name,
            one.model.repository,
            one.status.state,
            one.model.task,
            one.provider.vendor,
            one.provider.region,
            one.status.url ?? ''
          ])
        ],
        [],
        2
      )
    );
  }
  const [name] = rest;
  if (!name) throw wrong("Missing argument 'NAME'.");
  const pairs = (list: string[] = []): Record<string, string> =>
    Object.fromEntries(list.map((one) => [one.split('=')[0], one.slice(one.indexOf('=') + 1)]));
  const scaling = {
    ...(text('min') && { minReplica: Number(text('min')) }),
    ...(text('max') && { maxReplica: Number(text('max')) }),
    ...(text('timeout') && { scaleToZeroTimeout: Number(text('timeout')) })
  };
  const compute = {
    ...(text('accelerator') && { accelerator: text('accelerator') }),
    ...(text('type') && { instanceType: text('type') }),
    ...(text('size') && { instanceSize: text('size') }),
    ...(Object.keys(scaling).length && { scaling })
  };
  const model = {
    ...(text('repo') && { repository: text('repo') }),
    ...(text('task') && { task: text('task') }),
    ...(all.env && { env: pairs(all.env) }),
    ...(all.secrets && { secrets: pairs(all.secrets) })
  };
  switch (verb) {
    case 'deploy': {
      for (const [key, flag] of [
        ['repo', '--repo'],
        ['type', '--instance-type'],
        ['size', '--instance-size'],
        ['region', '--region'],
        ['vendor', '--vendor']
      ])
        if (!text(key)) throw wrong(`Missing option '${flag}'.`);
      const made = await call('POST', '', {
        name,
        type: text('access') ?? 'protected',
        provider: { vendor: text('vendor'), region: text('region') },
        compute,
        model
      });
      witnessed(
        p.host.volume,
        `put ${text('repo')} online as the inference endpoint ${owner}/${name} on Hugging Face, paid by ${owner}`
      );
      return show(made);
    }
    case 'update':
      return show(
        await call('PUT', `/${name}`, { compute, model, ...(text('access') && { type: text('access') }) })
      );
    case 'describe':
      return show(await call('GET', `/${name}`));
    case 'logs':
      return p.line(await call('GET', `/${name}/logs`));
    case 'pause':
    case 'resume':
    case 'scale-to-zero':
      return show(await call('POST', `/${name}/${verb}`));
    case 'delete': {
      if (!opts.yes && !opts.y) {
        const sure = await p.ask(`Delete endpoint '${name}'? Type the name to confirm.: `);
        if ((sure ?? '').trim() !== name) throw new Fatal('Aborted.', 1, false);
      }
      await call('DELETE', `/${name}`);
      return p.line(`Deleted '${name}'.`);
    }
  }
  throw wrong(`No such command '${verb}'.`);
}
