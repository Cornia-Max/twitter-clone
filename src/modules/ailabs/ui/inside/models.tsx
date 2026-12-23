import { useEffect } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { shortDate, timeOfDay } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { currentAccount } from '@/world/accounts';
import { deskKey, setPrefs } from '../../engine/chat/store';
import { castInside, castKey, needsCast, working } from '../../engine/inside/cast';
import { callOff, productOfLab, takeOut } from '../../engine/inside/launch';
import { inside, internalsOf } from '../../engine/inside/state';
import { askTeams, teamsKey } from '../../engine/inside/teams';
import { modelById, race } from '../../engine/race/state';
import { Main, Outline, RING, TextLink } from '../chat/kit';
import { behaviourPath } from './behaviour';
import { Body, Invented, longDay, Part, Said, useLab, Waiting } from './kit';
import { TestSites } from './tests';
import type { InternalModel } from '../../engine/inside/state';

/** Opens a chat with it where the lab has an app of its own, else the page made for it. */
const talk = (model: InternalModel, go: (path: string) => void): void => {
  const product = productOfLab(model.labId);
  if (!product) return go(`/talk/${encodeURIComponent(model.id)}`);
  if (currentAccount(product.id)) setPrefs(deskKey(product.id), { modelId: model.id });
  openUrl(`https://${product.host}/`);
};

const standing = (model: InternalModel, now: number): string =>
  model.state === 'planned' && model.launch
    ? `Goes out as ${model.launch.name} on ${shortDate(model.launch.at)}`
    : model.state === 'out'
      ? `Out since ${shortDate(model.launch?.at ?? model.at)} as ${model.launch?.name}`
      : model.state === 'never'
        ? 'Never to be released'
        : model.candidate.readyAt > now + 86_400_000
          ? `Finished around ${shortDate(model.candidate.readyAt)}`
          : 'Finished';

export function Models(): React.JSX.Element {
  const { lab, go } = useLab();
  const { models } = inside.use((s) => ({ models: s.models }));
  race.use((s) => s.real);
  const now = useNow(60_000);
  const { state } = working.use((s) => ({ state: s.by[castKey(lab.id)] }));
  const missing = !state && needsCast(lab.id);
  useEffect(() => {
    if (missing) void castInside(lab.id);
  }, [missing, lab.id]);
  const here = internalsOf(lab.id, models);
  const before = Object.values(models)
    .filter((model) => model.labId === lab.id && (model.state === 'out' || model.state === 'never'))
    .sort((a, b) => b.at - a.at);
  const row = (model: InternalModel): React.JSX.Element => (
    <li key={model.id} className='border-b border-(--line) last:border-0'>
      <button
        type='button'
        onClick={() => go(`/models/${encodeURIComponent(model.id)}`)}
        className={`flex w-full cursor-pointer items-center gap-4 rounded-lg py-4 text-left hover:bg-(--hover) @lg/app:px-2 ${RING}`}
      >
        <span className='min-w-0 flex-1'>
          <span className='flex items-center gap-2 text-[17px] leading-6 font-medium'>
            {model.codename} <SimMark provenance='simulated' />
          </span>
          <span className='mt-0.5 block text-[14px] leading-5 text-(--soft)'>{model.purpose}</span>
          <span className='mt-1.5 block text-[13px] leading-5 text-(--soft)'>
            {standing(model, now)} · {model.keeper.name}
          </span>
        </span>
        <ChevronRight size={18} className='shrink-0 text-(--faint)' />
      </button>
    </li>
  );
  return (
    <Body title='Models nobody outside has seen' text={`${lab.name} releases none of them until you say so.`}>
      <Invented name={lab.name} />
      <ul className='mt-4'>{here.map(row)}</ul>
      {!here.length && !state && (
        <p className='py-6 text-(--soft)'>
          The list of {lab.name}&apos;s models has not arrived yet. It needs a connection once.
        </p>
      )}
      {!here.length && (
        <Waiting
          work={castKey(lab.id)}
          text='Asking the teams what they have'
          onAgain={() => void castInside(lab.id)}
        />
      )}
      {before.length > 0 && (
        <Part title='Before'>
          <ul>{before.map(row)}</ul>
        </Part>
      )}
    </Body>
  );
}

export function ModelPage({ model }: { model: InternalModel }): React.JSX.Element {
  const { lab, go } = useLab();
  const now = useNow(60_000);
  const { state: asking } = working.use((s) => ({ state: s.by[teamsKey(model.id)] }));
  const { launch, state, voices, open } = model;
  const missing = !voices && !asking && (state === 'inside' || state === 'planned');
  useEffect(() => {
    if (missing) void askTeams(model.id);
  }, [missing, model.id]);
  const out = model.releasedAs ? modelById(model.releasedAs) : undefined;
  const path = `/models/${encodeURIComponent(model.id)}`;
  const against = voices?.filter(({ stance }) => stance === 'against').length ?? 0;
  return (
    <Body
      title={
        <span className='flex items-center gap-2.5'>
          {model.codename} <SimMark provenance='simulated' />
        </span>
      }
      text={model.purpose}
      aside={
        <TextLink className='flex items-center gap-1 text-[14px]' onClick={() => go('/models')}>
          <ArrowLeft size={15} /> All models
        </TextLink>
      }
    >
      <p className='mt-2 text-[14px] text-(--soft)'>
        Looked after by {model.keeper.name}, {model.keeper.title}. {standing(model, now)}.
      </p>
      {(state === 'inside' || state === 'planned') && (
        <div className='mt-5 flex flex-wrap gap-2'>
          <Main onClick={() => talk(model, go)}>Talk to it</Main>
          {state === 'inside' ? (
            <>
              <Outline onClick={() => go(behaviourPath(model.id))}>How it behaves</Outline>
              <Outline onClick={() => go(`${path}/launch`)}>Let it out</Outline>
              <Outline onClick={() => go(`${path}/never`)}>Never release it</Outline>
            </>
          ) : (
            <>
              <Outline onClick={() => go(behaviourPath(model.id))}>How it behaves</Outline>
              <Outline onClick={() => go(`/lineup/change/${encodeURIComponent(model.id)}`)}>
                Change the plan
              </Outline>
              <Outline onClick={() => callOff(model.id)}>Call it off</Outline>
            </>
          )}
        </div>
      )}
      {state === 'never' && (
        <Outline className='mt-5' onClick={() => takeOut(model.id)}>
          Think about it again
        </Outline>
      )}
      {state === 'planned' && launch && (
        <p className='mt-5 rounded-lg bg-(--good-bg) px-3.5 py-2.5 text-[14px] leading-5 text-(--good)'>
          Goes out as {launch.name} on {longDay(launch.at)} at {timeOfDay(launch.at)}
          {launch.audience === 'preview' ? ', as a preview' : ''}. Nothing more is needed from you.
        </p>
      )}
      {out && (
        <div className='mt-5 flex flex-wrap gap-2'>
          <Outline onClick={() => go(behaviourPath(out.id))}>How it behaves</Outline>
          <Outline onClick={() => openUrl(`https://${lab.domain}/`)}>See {lab.domain}</Outline>
          <Outline onClick={() => openUrl(`https://x.com/search?q=${encodeURIComponent(out.name)}`)}>
            What people say on X
          </Outline>
        </div>
      )}
      {out && <TestSites modelId={out.id} />}
      <Part title='What it is like'>
        <dl className='grid gap-3 py-4 text-[15px] leading-[23px] @lg/app:grid-cols-[120px_1fr]'>
          {model.better && (
            <>
              <dt className='text-(--soft)'>Better at</dt>
              <dd>{model.better}</dd>
            </>
          )}
          {model.odd && (
            <>
              <dt className='text-(--soft)'>Odd</dt>
              <dd>{model.odd}</dd>
            </>
          )}
        </dl>
        <ul className='grid gap-2.5 pb-1 text-[15px] leading-[23px]'>
          {model.rough.map((line) => (
            <li key={line} className='border-l-2 border-(--box-line) pl-3 text-pretty text-(--soft)'>
              {line}
            </li>
          ))}
        </ul>
      </Part>
      <Part
        title='What the teams say'
        aside={
          against > 0 && (
            <span className='text-[13px] text-(--danger)'>
              {against} of {voices?.length} against
            </span>
          )
        }
      >
        {voices ? (
          <ul>
            {voices.map((voice) => (
              <Said key={voice.id} {...voice} />
            ))}
          </ul>
        ) : (
          <Waiting
            work={teamsKey(model.id)}
            text='Going round the teams'
            onAgain={() => void askTeams(model.id)}
          />
        )}
      </Part>
      {!!open?.length && (
        <Part title='Still open'>
          <ul className='grid gap-2 py-4 text-[15px] leading-[23px]'>
            {open.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
        </Part>
      )}
    </Body>
  );
}
