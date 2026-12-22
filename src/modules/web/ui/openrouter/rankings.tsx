import { useState } from 'react';
import cn from 'clsx';
import { ArrowRight, ChartColumn, CircleDollarSign, Trophy, Users } from 'lucide-react';
import { mirror } from '@/mirror';
import { useMirror } from '@/mirror/use-mirror';
import { openUrl } from '@/os/api';
import { count } from '@/ui/format';
import { fullName, useModels } from './engine/models';
import { Button, Card, day, focus, MakerLogo, price, Select } from './kit';
import { Loading } from './models';
import type { ReactNode } from 'react';
import type { AiModelItem, ArenaBoardId, DataCredit } from '@/contracts/mirror';
import type { Go } from './kit';

const BOARDS: [ArenaBoardId, string][] = [
  ['text', 'Text'],
  ['webdev', 'Web development'],
  ['vision', 'Vision'],
  ['document', 'Documents'],
  ['search', 'Search'],
  ['text_to_image', 'Text to image'],
  ['image_edit', 'Image editing'],
  ['text_to_video', 'Text to video']
];

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/\(.*\)/, '')
    .replace(/[^a-z0-9.]+/g, '');

interface Row {
  key: string;
  name: string;
  author: string;
  value: string;
  detail: string;
}

/** Ten in two columns, as the rankings of the site look. A model of the catalogue is a link. */
function Ranked({ rows, models, go }: { rows: Row[]; models: AiModelItem[]; go: Go }): React.JSX.Element {
  const [all, setAll] = useState(false);
  const shown = rows.slice(0, all ? 50 : 10);
  return (
    <>
      <ol
        className='grid grid-flow-row gap-x-12 @3xl:grid-flow-col @3xl:grid-cols-2'
        style={{ gridTemplateRows: `repeat(${Math.ceil(shown.length / 2)}, auto)` }}
      >
        {shown.map((row, i) => {
          const model = models.find(
            (m) => plain(m.name) === plain(row.name) || plain(m.id.split('/')[1]) === plain(row.name)
          );
          return (
            <li key={row.key} className='flex min-w-0 items-center gap-3 py-2.5'>
              <span className='w-6 text-(--muted) tabular-nums'>{i + 1}.</span>
              <MakerLogo author={row.author} name={row.author} size={24} />
              <span className='min-w-0 flex-1'>
                {model ? (
                  <button
                    type='button'
                    onClick={() => go(`/${model.id}`)}
                    className={cn(
                      focus,
                      'block max-w-full truncate rounded text-left underline underline-offset-2'
                    )}
                  >
                    {row.name}
                  </button>
                ) : (
                  <span className='block truncate'>{row.name}</span>
                )}
                <span className='block truncate text-(--soft)'>by {row.author}</span>
              </span>
              <span className='text-right tabular-nums'>
                {row.value}
                <span className='block text-xs text-(--muted)'>{row.detail}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {rows.length > 10 && (
        <Button className='mt-3 justify-self-start' onClick={() => setAll(!all)}>
          {all ? 'Show less' : 'Show more'}
        </Button>
      )}
    </>
  );
}

const Credit = ({ credit, at }: { credit: DataCredit; at: number }): React.JSX.Element => (
  <button
    type='button'
    onClick={() => openUrl(credit.url)}
    className={cn(focus, 'mt-3 block text-left text-xs text-(--muted) underline underline-offset-2')}
  >
    {credit.text.replace(/\.$/, '')}. Published {day(at)}.
  </button>
);

function Section({
  id,
  icon,
  title,
  text,
  side,
  children
}: {
  id: string;
  icon: ReactNode;
  title: string;
  text: string;
  side?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <section id={`or-${id}`} className='scroll-mt-4'>
      <div className='mb-4 flex flex-wrap items-start justify-between gap-3'>
        <div>
          <h2 className='flex items-center gap-2 text-xl'>
            {icon} {title}
          </h2>
          <p className='mt-1 text-(--soft)'>{text}</p>
        </div>
        {side}
      </div>
      {children}
    </section>
  );
}

/** What an author is called in model ids: Arena writes 'xai', the catalogue 'x-ai'. */
const AUTHORS: Record<string, string> = {
  xai: 'x-ai',
  zai: 'z-ai',
  mistral: 'mistralai',
  moonshot: 'moonshotai',
  alibaba: 'qwen',
  'google deepmind': 'google',
  'mistral ai': 'mistralai',
  'meta ai': 'meta',
  'moonshot ai': 'moonshotai',
  'z.ai': 'z-ai',
  bytedance: 'bytedance-seed'
};
const authorOf = (lab: string): string => AUTHORS[lab.toLowerCase()] ?? lab.toLowerCase();

const Nothing = ({ busy }: { busy: boolean }): React.JSX.Element => (
  <p className='py-8 text-(--muted)'>{busy ? 'Loading…' : 'These results cannot be reached right now.'}</p>
);

/** Rankings people and test labs have published. Usage of the real site is on its own page, one click away. */
export function RankingsPage({ go }: { go: Go }): React.JSX.Element {
  const [board, setBoard] = useState<ArenaBoardId>('text');
  const models = useModels();
  const arena = useMirror(() => mirror.arena(board), [board]);
  const tests = useMirror(() => mirror.aiBenchmarks(), []);
  const data = models.data ?? [];
  const best = (tests.data?.models ?? [])
    .flatMap((m) => (m.index ? [{ ...m, index: m.index }] : []))
    .toSorted((a, b) => b.index.score - a.index.score);
  const cheap = data
    .filter((m) => m.outputPerMUsd > 0 && m.contextLength >= 128_000)
    .toSorted((a, b) => a.inputPerMUsd + a.outputPerMUsd - b.inputPerMUsd - b.outputPerMUsd);
  if (!data.length)
    return (
      <div className='mx-auto max-w-5xl px-4 py-10'>
        <Loading failed={models.failed} reload={models.reload} />
      </div>
    );
  const jump = (id: string): void =>
    document.getElementById(`or-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  return (
    <div className='mx-auto max-w-7xl gap-10 px-4 py-8 @4xl:flex @4xl:px-8'>
      <nav
        aria-label='Rankings'
        className='mb-6 flex shrink-0 gap-1 overflow-x-auto @4xl:sticky @4xl:top-8 @4xl:h-fit @4xl:w-48 @4xl:flex-col'
      >
        {(
          [
            ['arena', 'Arena', Users],
            ['tests', 'Benchmarks', Trophy],
            ['prices', 'Lowest prices', CircleDollarSign]
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type='button'
            onClick={() => jump(id)}
            className={cn(
              focus,
              'flex h-9 shrink-0 items-center gap-2.5 rounded-md px-3 text-(--soft) hover:bg-(--hover) hover:text-(--ink)'
            )}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
        <button
          type='button'
          onClick={() => go('/rankings?view=usage')}
          className={cn(
            focus,
            'flex h-9 shrink-0 items-center gap-2.5 rounded-md px-3 text-(--soft) hover:bg-(--hover) hover:text-(--ink)'
          )}
        >
          <ChartColumn size={16} /> Usage <ArrowRight size={13} />
        </button>
      </nav>
      <div className='grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-14'>
        <header>
          <h1 className='font-(family-name:--head) text-2xl font-bold'>AI Model Rankings</h1>
          <p className='mt-1 max-w-2xl text-(--soft)'>
            What people prefer, what independent tests measure and what it costs. Models are ranked by
            published results.
          </p>
        </header>
        <Section
          id='arena'
          icon={<Users size={18} />}
          title='Arena'
          text='People compare two answers without knowing who wrote them.'
          side={
            <Select
              aria-label='Board'
              className='w-auto!'
              value={board}
              onChange={(e) => setBoard(e.target.value as ArenaBoardId)}
            >
              {BOARDS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          }
        >
          {arena.data?.rows.length ? (
            <>
              <Ranked
                key={board}
                go={go}
                models={data}
                rows={arena.data.rows.map((r) => ({
                  key: `${r.rank}${r.name}`,
                  name: r.name,
                  author: authorOf(r.lab),
                  value: String(Math.round(r.rating)),
                  detail: `${count(r.votes)} votes`
                }))}
              />
              <Credit credit={arena.data.credit} at={arena.data.publishedAt} />
            </>
          ) : (
            <Nothing busy={arena.loading} />
          )}
        </Section>
        <Section
          id='tests'
          icon={<Trophy size={18} />}
          title='Benchmarks'
          text='Many tests in one number, the Epoch Capabilities Index.'
        >
          {tests.data && best.length ? (
            <>
              <Ranked
                go={go}
                models={data}
                rows={best.map((m) => ({
                  key: m.name,
                  name: m.name,
                  author: authorOf(m.lab),
                  value: m.index.score.toFixed(1),
                  detail: `${m.index.low.toFixed(0)} to ${m.index.high.toFixed(0)}`
                }))}
              />
              <Credit credit={tests.data.credit} at={tests.data.newestAt} />
            </>
          ) : (
            <Nothing busy={tests.loading} />
          )}
        </Section>
        <Section
          id='prices'
          icon={<CircleDollarSign size={18} />}
          title='Lowest prices'
          text='Paid models with at least 128K tokens of context, input and output added.'
        >
          <Card className='px-4 py-1'>
            <Ranked
              go={go}
              models={data}
              rows={cheap.map((m) => ({
                key: m.id,
                name: m.name,
                author: m.id.split('/')[0],
                value: `${price(m.inputPerMUsd)} / ${price(m.outputPerMUsd)}`,
                detail: fullName(m).split(':')[0]
              }))}
            />
          </Card>
        </Section>
      </div>
    </div>
  );
}
