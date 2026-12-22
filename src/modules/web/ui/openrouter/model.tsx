import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  ChartColumn,
  ChevronDown,
  ChevronUp,
  DollarSign,
  FlaskConical,
  Server,
  Star,
  Terminal
} from 'lucide-react';
import { mirror } from '@/mirror';
import { useMirror } from '@/mirror/use-mirror';
import { openUrl } from '@/os/api';
import { CodeBlock } from '@/ui/code-block';
import { Spinner } from '@/ui/spinner';
import { endpointsOf, fullName, useModels } from './engine/models';
import { openrouter, togglePin, useGenerations } from './engine/state';
import { Button, Card, CopyButton, day, focus, MakerLogo, Modalities, price, size, spent } from './kit';
import { Loading } from './models';
import type { ReactNode } from 'react';
import type { AiModelItem } from '@/contracts/mirror';
import type { Endpoints } from './engine/models';
import type { Go } from './kit';

const EXAMPLES = {
  curl: (id: string) => `curl https://openrouter.ai/api/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $OPENROUTER_API_KEY" \\
  -d '{
  "model": "${id}",
  "messages": [
    {
      "role": "user",
      "content": "What is the meaning of life?"
    }
  ]
}'`,
  python: (id: string) => `import os
import requests

response = requests.post(
    url="https://openrouter.ai/api/v1/chat/completions",
    headers={"Authorization": f"Bearer {os.environ['OPENROUTER_API_KEY']}"},
    json={
        "model": "${id}",
        "messages": [{"role": "user", "content": "What is the meaning of life?"}],
    },
)
print(response.json()["choices"][0]["message"]["content"])`,
  javascript: (id: string) => `const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
  method: 'POST',
  headers: {
    Authorization: \`Bearer \${process.env.OPENROUTER_API_KEY}\`,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    model: '${id}',
    messages: [{ role: 'user', content: 'What is the meaning of life?' }]
  })
});
const { choices } = await response.json();
console.log(choices[0].message.content);`
};

const Fact = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <Card className='px-3 py-2.5'>
    <p className='text-xs text-(--soft)'>{label}</p>
    <div className='mt-0.5 flex min-h-6 items-center text-base'>{children}</div>
  </Card>
);

function Providers({
  model,
  endpoints
}: {
  model: AiModelItem;
  endpoints: Endpoints | null | undefined;
}): React.JSX.Element {
  if (endpoints === undefined)
    return (
      <div className='grid place-items-center py-10'>
        <Spinner size={20} />
      </div>
    );
  if (!endpoints?.list.length)
    return (
      <p className='py-4 text-(--soft)'>
        The list of providers cannot be read right now. The price of the model is {price(model.inputPerMUsd)}{' '}
        per million input tokens and {price(model.outputPerMUsd)} per million output tokens.
      </p>
    );
  return (
    <div className='overflow-x-auto rounded-lg border border-(--line)'>
      <table className='w-full min-w-[620px] text-[13px]'>
        <thead>
          <tr className='border-b border-(--line) text-right text-(--soft) [&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium'>
            <th className='text-left!'>Provider</th>
            <th>Input /M</th>
            <th>Output /M</th>
            <th>Cache read /M</th>
            <th>Context</th>
            <th>Max output</th>
            <th>Uptime</th>
          </tr>
        </thead>
        <tbody>
          {endpoints.list.map((e, i) => (
            <tr
              key={`${e.tag}${i}`}
              className='border-b border-(--line) text-right tabular-nums last:border-0 [&>td]:px-4 [&>td]:py-2.5'
            >
              <td className='text-left! font-medium'>
                {e.provider}
                {e.quantization && (
                  <span className='ml-2 rounded bg-(--hover) px-1.5 text-xs font-normal text-(--soft)'>
                    {e.quantization}
                  </span>
                )}
              </td>
              <td>{price(e.inputPerMUsd)}</td>
              <td>{price(e.outputPerMUsd)}</td>
              <td>{e.cacheReadPerMUsd === null ? '--' : price(e.cacheReadPerMUsd)}</td>
              <td>{size(e.contextLength)}</td>
              <td>{e.maxOutput ? size(e.maxOutput) : '--'}</td>
              <td className={e.uptime !== null && e.uptime < 95 ? 'text-(--amber-ink)' : 'text-(--green)'}>
                {e.uptime === null ? '--' : `${e.uptime.toFixed(2)}%`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Results other people measured, with their source. Nothing is estimated here. */
function Benchmarks({ model }: { model: AiModelItem }): React.JSX.Element {
  const { data, loading } = useMirror(() => mirror.aiBenchmarks(), []);
  if (loading && !data) return <Spinner size={18} />;
  const plain = (text: string): string => text.toLowerCase().replace(/[^a-z0-9.]+/g, '');
  const measured = data?.models.find((m) => plain(m.name) === plain(model.name.replace(/\s*\(.*\)$/, '')));
  const scores = measured
    ? data!.benchmarks.flatMap((b) => {
        const value = measured.scores[b.id];
        return value === undefined ? [] : [{ ...b, value: value.score }];
      })
    : [];
  if (!data || !scores.length)
    return <p className='text-(--soft)'>No independent results have been published for this model.</p>;
  return (
    <>
      <ul className='grid gap-x-8 gap-y-3 @3xl:grid-cols-2'>
        {scores.slice(0, 12).map((s) => (
          <li key={s.id}>
            <span className='flex justify-between gap-3'>
              <span className='truncate' title={s.about}>
                {s.name}
              </span>
              <b className='font-medium tabular-nums'>
                {s.unit === 'percent'
                  ? `${s.value.toFixed(1)}%`
                  : `${Math.round(s.value)}${s.unit === 'minutes' ? ' min' : ''}`}
              </b>
            </span>
            {s.unit === 'percent' && (
              <span className='mt-1 block h-1.5 overflow-hidden rounded-full bg-(--hover)'>
                <span
                  className='block h-full rounded-full bg-(--violet)'
                  style={{ width: `${Math.min(100, s.value)}%` }}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
      <button
        type='button'
        onClick={() => openUrl(data.credit.url)}
        className={cn(focus, 'mt-4 text-left text-xs text-(--muted) underline underline-offset-2')}
      >
        {data.credit.text}
      </button>
    </>
  );
}

const SECTIONS = [
  ['providers', 'Providers', Server],
  ['pricing', 'Pricing', DollarSign],
  ['benchmarks', 'Benchmarks', ChartColumn],
  ['activity', 'Your activity', FlaskConical],
  ['api', 'API', Terminal]
] as const;

export function ModelPage({ id, section, go }: { id: string; section?: string; go: Go }): React.JSX.Element {
  const { data = [], failed, reload, loading } = useModels();
  const { pinned } = openrouter.use((s) => ({ pinned: s.pinned.includes(id) }));
  const generations = useGenerations().filter((g) => g.modelId === id);
  const [endpoints, setEndpoints] = useState<Endpoints | null>();
  const [more, setMore] = useState(false);
  const [language, setLanguage] = useState<keyof typeof EXAMPLES>('curl');
  const model = data.find((m) => m.id === id);
  const exists = !!model;
  useEffect(() => {
    let alive = true;
    if (exists) void endpointsOf(id).then((found) => alive && setEndpoints(found));
    return () => {
      alive = false;
    };
  }, [id, exists]);
  const jump = (to: string): void =>
    document.getElementById(`or-${to}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  useEffect(() => {
    if (section && exists) document.getElementById(`or-${section}`)?.scrollIntoView({ block: 'start' });
  }, [section, exists]);

  if (!model)
    return loading || failed ? (
      <div className='mx-auto max-w-5xl px-4 py-10'>
        <Loading failed={failed} reload={reload} />
      </div>
    ) : (
      <div className='px-6 py-24 text-center'>
        <h1 className='font-(family-name:--head) text-2xl font-bold'>Model not found</h1>
        <p className='mt-2 text-(--soft)'>{id} is not in the catalogue.</p>
        <Button className='mt-5 h-9' onClick={() => go('/models')}>
          Browse models
        </Button>
      </div>
    );
  const [author, slug] = id.split('/');
  const block = (key: (typeof SECTIONS)[number][0], text: string, content: ReactNode): React.JSX.Element => {
    const [, title, Icon] = SECTIONS.find(([s]) => s === key)!;
    return (
      <section id={`or-${key}`} className='scroll-mt-4'>
        <h2 className='flex items-center gap-2 text-base font-medium'>
          <Icon size={16} /> {title}
        </h2>
        <p className='mt-1 mb-4 max-w-2xl text-(--soft)'>{text}</p>
        {content}
      </section>
    );
  };
  return (
    <div className='mx-auto max-w-7xl px-4 py-6'>
      <div className='flex flex-wrap items-start justify-between gap-4'>
        <div className='min-w-0'>
          <h1 className='flex items-center gap-2.5 font-(family-name:--head) text-2xl leading-8 font-bold'>
            <MakerLogo author={author} name={model.vendor} size={30} /> {fullName(model)}
          </h1>
          <p className='mt-1.5 flex items-center gap-2 text-(--soft)'>
            <span className='min-w-0 truncate'>
              <button
                type='button'
                onClick={() => go(`/${author}`)}
                className={cn(focus, 'text-(--ink) underline underline-offset-2')}
              >
                {author}
              </button>
              /{slug}
            </span>
            <CopyButton text={id} label='Copy model ID' />
            <button
              type='button'
              aria-label='Pin'
              aria-pressed={pinned}
              onClick={() => togglePin(id)}
              className={cn(focus, 'rounded p-1')}
            >
              <Star size={15} className={pinned ? 'fill-(--violet) text-(--violet)' : ''} />
            </button>
          </p>
        </div>
        <div className='flex gap-2'>
          <Button onClick={() => jump('api')}>
            <Terminal size={15} /> API
          </Button>
          <Button look='primary' onClick={() => go(`/chat?models=${encodeURIComponent(id)}`)}>
            <FlaskConical size={15} /> Try this model
          </Button>
        </div>
      </div>
      <p className={cn('mt-5 text-base leading-7', !more && 'line-clamp-2')}>{model.description}</p>
      {model.description.length > 160 && (
        <button
          type='button'
          onClick={() => setMore(!more)}
          className={cn(focus, 'flex items-center gap-1 text-(--soft)')}
        >
          {more ? 'Show less' : 'Show more'} {more ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      )}
      <div className='mt-6 grid grid-cols-2 gap-2 @3xl:grid-cols-5'>
        <Fact label='Modalities'>
          <Modalities
            inputs={endpoints?.inputs.length ? endpoints.inputs : model.modalities}
            outputs={endpoints?.outputs}
          />
        </Fact>
        <Fact label='In / out price'>
          {price(model.inputPerMUsd)} / {price(model.outputPerMUsd)}{' '}
          <span className='ml-1 text-sm text-(--soft)'>per 1M</span>
        </Fact>
        <Fact label='Context'>{size(model.contextLength)}</Fact>
        <Fact label='Released'>{day(model.createdAt)}</Fact>
        <Fact label='Weights'>{model.openWeights ? 'Open' : 'Closed'}</Fact>
      </div>
      <div className='mt-8 gap-6 border-t border-(--line) pt-8 @3xl:flex'>
        <nav
          aria-label='Sections'
          className='mb-6 flex shrink-0 gap-1 overflow-x-auto @3xl:sticky @3xl:top-4 @3xl:mb-0 @3xl:h-fit @3xl:w-48 @3xl:flex-col'
        >
          {SECTIONS.map(([key, label, Icon], i) => (
            <button
              key={key}
              type='button'
              onClick={() => jump(key)}
              className={cn(
                focus,
                'flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5',
                i === 0 ? 'bg-(--chosen) text-(--violet)' : 'text-(--soft) hover:bg-(--hover)'
              )}
            >
              <Icon size={16} /> {label}
            </button>
          ))}
        </nav>
        <div className='grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-12'>
          {block(
            'providers',
            'Different companies host the same model. OpenRouter routes your request to one of them.',
            <Providers model={model} endpoints={endpoints} />
          )}
          {block(
            'pricing',
            'You pay for the tokens you send and for the tokens the model writes.',
            <Card className='divide-y divide-(--line)'>
              {[
                ['Input tokens', `${price(model.inputPerMUsd)} per 1M`],
                ['Output tokens', `${price(model.outputPerMUsd)} per 1M`],
                [
                  'A question of 1,000 tokens with an answer of 500',
                  spent((1000 * model.inputPerMUsd + 500 * model.outputPerMUsd) / 1e6)
                ]
              ].map(([label, value]) => (
                <p key={label} className='flex justify-between gap-4 px-4 py-3'>
                  <span>{label}</span>
                  <b className='font-medium tabular-nums'>{value}</b>
                </p>
              ))}
            </Card>
          )}
          {block(
            'benchmarks',
            'Results of public tests, as independent evaluators published them.',
            <Benchmarks model={model} />
          )}
          {block(
            'activity',
            'What you have asked this model.',
            generations.length ? (
              <Card className='grid grid-cols-3 gap-4 p-4'>
                {[
                  ['Requests', String(generations.length)],
                  [
                    'Tokens',
                    generations.reduce((n, g) => n + g.tokensIn + g.tokensOut, 0).toLocaleString('en-US')
                  ],
                  ['Spend', spent(generations.reduce((n, g) => n + g.costUsd, 0))]
                ].map(([label, value]) => (
                  <span key={label}>
                    <span className='block text-xs text-(--soft)'>{label}</span>
                    <b className='text-lg font-semibold tabular-nums'>{value}</b>
                  </span>
                ))}
              </Card>
            ) : (
              <p className='text-(--soft)'>You have not used this model yet.</p>
            )
          )}
          {block(
            'api',
            'The API works like the one of OpenAI. Create a key, then send a request.',
            <>
              <div className='mb-3 flex flex-wrap items-center gap-2'>
                {(Object.keys(EXAMPLES) as (keyof typeof EXAMPLES)[]).map((name) => (
                  <Button
                    key={name}
                    look={language === name ? 'primary' : 'secondary'}
                    onClick={() => setLanguage(name)}
                  >
                    {name}
                  </Button>
                ))}
                <Button className='ml-auto' onClick={() => go('/settings/keys')}>
                  Create API key
                </Button>
              </div>
              <CodeBlock code={EXAMPLES[language](id)} language={language === 'curl' ? 'bash' : language} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
