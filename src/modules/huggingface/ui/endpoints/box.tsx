import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { CodeXml, Maximize2 } from 'lucide-react';
import { PROVIDERS, taskOf } from '../../data/facets';
import { useMe } from '../../engine/me';
import { lookUp } from '../../engine/endpoints/kinds';
import { loadOffers, offersNow, priceOf } from '../../engine/endpoints/router';
import { perHour } from '../../engine/endpoints/hardware';
import { benchOf } from '../../engine/endpoints/try';
import { canAsk, dollars, includedLeft } from '../../engine/endpoints/wallet';
import { endpoints } from '../../engine/endpoints/state';
import { openUrl } from '@/os/api';
import { A, Drop, Icon, line, Modal, useNav } from '../kit';
import { isUnexplained } from '../../engine/loading/need';
import { CodeModal } from './code';
import { PayModal } from './credits';
import { Loadable } from './loadable';
import { Playground } from './play';
import type { Lookup } from '../../engine/endpoints/kinds';
import type { Offer, Price } from '../../engine/endpoints/router';
import type { RepoView } from '../repo/view';

const money = (value: number): string => `$${Number(value.toFixed(value < 0.1 ? 3 : 2))}`;
const nameOfProvider = (id: string, given?: string): string =>
  PROVIDERS.find((one) => one.id === id)?.name ?? given ?? id;

/** What the card offers to try, when it does. */
const examplesOf = (repo: RepoView): string[] | undefined => {
  const widget = repo.info?.cardData?.widget;
  const texts = (Array.isArray(widget) ? widget : [])
    .map((one: { text?: unknown }) => one.text)
    .filter((text): text is string => typeof text === 'string' && !!text.trim());
  return texts.length ? texts.slice(0, 8) : undefined;
};

/** The box on a model's page: ask it something and it answers, whoever made it. */
export function TryBox({ repo }: { repo: RepoView }): React.JSX.Element | null {
  const me = useMe();
  const { navigate, pathname } = useNav();
  endpoints.use((s) => s.wallets);
  const [found, setFound] = useState<Lookup | null>(null);
  const [offers, setOffers] = useState<Offer[]>(offersNow(repo.id));
  const [provider, setProvider] = useState<string>();
  const [price, setPrice] = useState<Price | null>(null);
  const [code, setCode] = useState(false);
  const [big, setBig] = useState(false);
  const [paying, setPaying] = useState(false);
  const version = `${repo.id}:${repo.record?.head ?? ''}:${repo.access}:${me?.id ?? ''}`;

  useEffect(() => {
    let alive = true;
    void lookUp(repo.id).then((next) => alive && setFound(next));
    void loadOffers(repo.id).then((next) => alive && setOffers(next));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` says when any of it is another one
  }, [version]);
  const model = found?.ok ? found.model : null;
  /** The version whose files looked complete until transformers read them. */
  const [refused, setRefused] = useState<string>();
  const unexplained =
    model?.unexplained ??
    (model?.record && refused === version
      ? 'config.json names a kind of model that transformers does not know, and the code for it is not here. So nothing can load it yet.'
      : undefined);
  useEffect(() => {
    let alive = true;
    if (model && model.kind !== 'empty')
      void priceOf(model, provider)
        .then((next) => alive && setPrice(next))
        .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [model, provider, offers]);

  const username = me?.username;
  const bench = useMemo(
    () => (model && username ? benchOf(model, username, provider) : null),
    [model, username, provider]
  );
  if (repo.type !== 'model') return null;
  const task = taskOf(model?.task ?? repo.task);
  const live = offers.filter((offer) => offer.live);
  const chosen = price && 'offer' in price ? price.offer : undefined;
  const label = chosen
    ? nameOfProvider(chosen.provider, chosen.name)
    : model?.kind === 'computes'
      ? 'This device'
      : 'HF Inference API';
  const icon = PROVIDERS.find(({ id }) => id === (chosen?.provider ?? 'hf-inference'))?.icon;

  const toLogin = (): void => navigate(`/login?next=${encodeURIComponent(pathname)}`);
  const play = (tall: boolean): React.JSX.Element | null =>
    model && (
      <Playground
        key={`${repo.id}-${tall}`}
        id={repo.key}
        model={model}
        bench={bench}
        examples={examplesOf(repo)}
        tall={tall}
        onBlocked={toLogin}
        onProblem={(text) => isUnexplained(text) && (setBig(false), setRefused(version))}
      />
    );
  const broke = model?.kind === 'played' && username && !canAsk(username);

  return (
    <>
      <div className='mb-2 flex flex-wrap items-center justify-between gap-2'>
        <span className='flex items-center text-[.95rem] font-semibold'>
          <Icon name='bolt' className='mr-1 -ml-1 text-lg text-amber-500' />
          Inference Providers
          <A
            to='/docs/inference-providers'
            className='ml-1.5 rounded-sm bg-blue-500/10 px-1.5 py-0.5 text-[.6rem] leading-tight font-semibold text-blue-700 dark:bg-blue-500/30 dark:text-blue-200'
          >
            NEW
          </A>
        </span>
        {model && model.kind !== 'empty' && !unexplained && (
          <Drop
            label='Provider'
            align='end'
            className='max-h-80 min-w-64 overflow-y-auto'
            items={
              live.length && model.kind === 'played'
                ? live.map((offer) => ({
                    label: nameOfProvider(offer.provider, offer.name),
                    description: `${money(offer.input)} in, ${money(offer.output)} out per 1M tokens`,
                    checked: offer === chosen,
                    onSelect: () => setProvider(offer.provider)
                  }))
                : [
                    {
                      label: model.kind === 'computes' ? 'This device, free' : 'HF Inference API',
                      onSelect: () => undefined
                    }
                  ]
            }
            trigger={
              <button
                type='button'
                className={cn(
                  'flex h-7 cursor-pointer items-center rounded-full border px-2.5 text-sm hover:shadow-inner',
                  line
                )}
              >
                {icon && model.kind === 'played' && <Icon name={icon} className='mr-1.5' />}
                {label}
                <Icon name='caret' className='ml-1.5 text-xs text-gray-500' />
              </button>
            }
          />
        )}
      </div>
      {task && !(unexplained && !repo.task) && (
        <p className='mb-2 flex h-6 items-center text-sm text-gray-500'>
          <Icon name={task.icon} className='mr-1' />
          {task.name}
        </p>
      )}
      {!found ? (
        <div aria-busy className='h-40 animate-pulse rounded-lg bg-gray-50 dark:bg-gray-900' />
      ) : !found.ok ? (
        <p className='rounded-lg bg-linear-to-r from-gray-50 to-transparent py-2 pl-2 text-sm text-gray-500 dark:from-gray-900'>
          {found.status === 403
            ? 'Ask for access on this page first. Then you can try it here.'
            : found.error}
        </p>
      ) : model?.kind === 'empty' ? (
        <div className='rounded-lg bg-linear-to-r from-gray-50 to-transparent py-2 pl-2 text-sm text-gray-500 dark:from-gray-900 dark:text-gray-400'>
          <p>{model.why}</p>
          {model.help && <p className='mt-1 text-gray-400'>{model.help}</p>}
        </div>
      ) : unexplained ? (
        <Loadable repo={repo} why={unexplained} onBlocked={toLogin} />
      ) : (
        <>
          {!big && play(false)}
          <div className='mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-gray-500'>
            <button
              type='button'
              className='flex cursor-pointer items-center hover:text-gray-800 dark:hover:text-gray-200'
              onClick={() => setCode(true)}
            >
              <CodeXml size={14} className='mr-1' />
              View Code
            </button>
            {price && !('free' in price) && (
              <span className='text-xs text-gray-400'>
                {'offer' in price
                  ? `${money(price.offer.input)} in, ${money(price.offer.output)} out per 1M tokens`
                  : `No provider offers it in reality. Here: ${perHour(price.perSecond * 3600)} an hour of answering`}
              </span>
            )}
            <button
              type='button'
              className='flex cursor-pointer items-center hover:text-gray-800 dark:hover:text-gray-200'
              onClick={() => setBig(true)}
            >
              <Maximize2 size={13} className='mr-1' />
              Maximize
            </button>
          </div>
          {broke && (
            <p className='mt-3 flex items-center justify-between gap-3 rounded-lg border border-yellow-200 bg-yellow-50 px-3 py-2 text-sm text-yellow-900 dark:border-yellow-900/60 dark:bg-yellow-950/30 dark:text-yellow-200'>
              The free credits of this month are used up. More answers cost what the provider takes.
              <button
                type='button'
                className='shrink-0 cursor-pointer font-semibold underline'
                onClick={() => setPaying(true)}
              >
                Add credits
              </button>
            </p>
          )}
          {username && model?.kind === 'played' && !broke && <Balance username={username} />}
          {model?.record && <Host id={repo.id} mine={repo.mine} />}
        </>
      )}
      {model && (
        <CodeModal open={code} onClose={() => setCode(false)} model={model} provider={chosen?.provider} />
      )}
      <Modal open={big} onClose={() => setBig(false)} title={repo.id} wide>
        <div className='pt-4'>{play(true)}</div>
      </Modal>
      {username && <PayModal username={username} open={paying} onClose={() => setPaying(false)} />}
    </>
  );
}

const Host = ({ id, mine }: { id: string; mine: boolean }): React.JSX.Element | null =>
  mine ? (
    <button
      type='button'
      className='mt-3 flex cursor-pointer items-center text-sm text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
      onClick={() => openUrl(`https://endpoints.huggingface.co/new?repository=${encodeURIComponent(id)}`)}
    >
      <Icon name='endpoints' className='mr-1 text-indigo-500' />
      Host it on an endpoint of your own
    </button>
  ) : null;

const Balance = ({ username }: { username: string }): React.JSX.Element => {
  const { credits, source } = endpoints.use((s) => s.wallets[username.toLowerCase()]) ?? {
    credits: 0,
    source: null
  };
  const left = credits + includedLeft(username);
  return (
    <p className='mt-2 text-xs text-gray-400'>
      {left > 0 ? `${dollars(left)} of credits left` : source ? 'Paid as you go with your card' : ''}
    </p>
  );
};
