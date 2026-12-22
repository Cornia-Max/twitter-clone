import { useEffect, useId, useMemo, useState } from 'react';
import { ArrowUpRight, Check, CircleAlert, Plug, Sparkles } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { attach, attachByHand, connectorOf, detach, due, needsOf, setAuto, useWiring } from '@/world/connect';
import { BrandLogo } from '@/ui/brand-logo';
import { Spinner } from '@/ui/spinner';
import { Button, Input, Switch, TextLink } from '../vercel/kit/controls';
import type { Need, Site } from '@/contracts/connect';

/** The switch, the same wherever it is shown. */
export function AutoConnect({
  projectId,
  onChange,
  quiet
}: {
  projectId: string;
  onChange?: (on: boolean) => void;
  quiet?: boolean;
}): React.JSX.Element {
  const { auto } = useWiring(projectId);
  return (
    <div className='flex items-center gap-3'>
      <Sparkles size={16} className={auto ? 'text-(--blue)' : 'text-(--faint)'} />
      <div className='min-w-0 flex-1'>
        <p className='font-medium'>Do everything for me</p>
        {!quiet && (
          <p className='text-[13px] leading-5 text-(--muted)'>
            {auto
              ? 'v0 connects your accounts, publishes and repairs by itself.'
              : 'Off. Nothing is connected or published until you say so.'}
          </p>
        )}
      </div>
      <Switch
        on={auto}
        label='Do everything for me'
        onChange={(on) => {
          setAuto(projectId, on);
          onChange?.(on);
        }}
      />
    </div>
  );
}

const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function Fields({ need, site, onDone }: { need: Need; site: Site; onDone: () => void }): React.JSX.Element {
  const id = useId();
  const [values, setValues] = useState<Record<string, string>>({});
  const [wrong, setWrong] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connector = connectorOf(need.service);
  const check = (name: string): string | null => {
    const value = values[name]?.trim();
    return value ? (connector?.problem(name, value) ?? null) : null;
  };
  const save = async (): Promise<void> => {
    const typed = Object.fromEntries(
      Object.entries(values).flatMap(([name, value]) => (value.trim() ? [[name, value.trim()]] : []))
    );
    const problems = Object.fromEntries(
      need.keys.map(({ name, optional }) => [
        name,
        check(name) ??
          (!need.own && !optional && !typed[name] && !site.env[name] ? 'This one is needed.' : null)
      ])
    );
    setWrong(problems);
    if (Object.values(problems).some(Boolean) || !Object.keys(typed).length) return;
    setBusy(true);
    setError(null);
    try {
      await attachByHand(site, need.service, typed);
      setValues({});
      onDone();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'That did not work.');
    }
    setBusy(false);
  };
  return (
    <form
      className='mt-3 grid gap-3'
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {need.keys.map(({ name, label, example, secret, optional, where }) => (
        <div key={name} className='grid gap-1.5'>
          <span className='flex items-baseline justify-between gap-3 text-[13px]'>
            <label htmlFor={`${id}${name}`}>
              {label}
              {optional && <span className='text-(--muted)'> (can stay empty)</span>}
            </label>
            {where && (
              <TextLink
                className='inline-flex shrink-0 items-center gap-0.5'
                onClick={(event) => {
                  event.preventDefault();
                  openUrl(where, { preferApp: true });
                }}
              >
                Where is it? <ArrowUpRight size={13} />
              </TextLink>
            )}
          </span>
          <Input
            mono
            type={secret ? 'password' : 'text'}
            value={values[name] ?? ''}
            placeholder={site.env[name] ? (secret ? '••••••••••••' : site.env[name]) : example}
            autoComplete='off'
            autoCapitalize='off'
            spellCheck={false}
            data-1p-ignore=''
            id={`${id}${name}`}
            title={name}
            invalid={!!wrong[name]}
            onChange={(event) => {
              setValues({ ...values, [name]: event.target.value });
              setWrong({ ...wrong, [name]: null });
            }}
            onBlur={() => setWrong({ ...wrong, [name]: check(name) })}
          />
          {wrong[name] && (
            <span role='alert' className='text-[13px] leading-5 text-(--red-ink)'>
              {wrong[name]}
            </span>
          )}
        </div>
      ))}
      {error && (
        <p role='alert' className='text-[13px] leading-5 text-(--red-ink)'>
          {need.name} says: {error}
        </p>
      )}
      <Button
        type='submit'
        look='secondary'
        busy={busy}
        disabled={!Object.values(values).some((v) => v.trim())}
      >
        Save and test
      </Button>
      <p className='text-[13px] leading-5 text-(--muted)'>
        Only keys of this world. They go into the project’s environment, never into the code or the chat.
      </p>
    </form>
  );
}

function Row({
  need,
  site,
  busy,
  onChanged
}: {
  need: Need;
  site: Site;
  /** Something is being connected right now. */
  busy: boolean;
  onChanged: () => void;
}): React.JSX.Element {
  const { auto, attached } = useWiring(site.projectId);
  const [typing, setTyping] = useState(false);
  const [mine, setMine] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connector = connectorOf(need.service);
  const there = attached[need.service];
  const account = connector?.account(site);
  const done = need.met && !!there;
  const missing = need.keys.filter(({ name, optional }) => !optional && !site.env[name]);
  const wrong = error ?? (done ? there.trouble : undefined);
  const run = async (work: () => Promise<unknown>): Promise<void> => {
    setMine(true);
    setError(null);
    try {
      await work();
      onChanged();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'That did not work.');
    }
    setMine(false);
  };
  const open = !done && (typing || need.own || !auto);
  return (
    <li className='px-4 py-3.5 not-first:border-t not-first:border-(--edge)'>
      <div className='flex items-start gap-3'>
        <BrandLogo brand={need.brand} variant='tile' size={32} />
        <div className='min-w-0 flex-1'>
          <p className='flex items-center gap-2'>
            <b className='font-medium'>{need.name}</b>
            {done && !wrong && <Check size={15} aria-label='Connected' className='text-(--good)' />}
            {(mine || (busy && !done && auto && !!account)) && <Spinner size={14} />}
          </p>
          <p className='text-[13px] leading-5 wrap-break-word text-(--muted)'>
            {done
              ? there.account === need.name
                ? upperFirst(there.detail)
                : `${there.account}, ${there.detail}`
              : need.met && !there
                ? 'You filled this in yourself.'
                : need.what}
          </p>
          {there && !need.met && (
            <p className='mt-1 text-[13px] leading-5 wrap-break-word text-(--amber-ink)'>
              Connected, but the code also wants {missing.map(({ name }) => name).join(', ')}.{' '}
              {missing[0].where && (
                <TextLink
                  className='underline'
                  onClick={() => openUrl(missing[0].where!, { preferApp: true })}
                >
                  Open {need.name}
                </TextLink>
              )}
            </p>
          )}
          {done && there.limit && (
            <p className='mt-1 flex gap-1.5 text-[13px] leading-5 text-(--amber-ink)'>
              <CircleAlert size={14} className='mt-0.75 shrink-0' />
              <span>
                {there.limit}{' '}
                {need.service === 'stripe' && (
                  <TextLink
                    className='underline'
                    onClick={() =>
                      openUrl('https://dashboard.stripe.com/account/onboarding', { preferApp: true })
                    }
                  >
                    Activate payments
                  </TextLink>
                )}
              </span>
            </p>
          )}
          {wrong && (
            <p role='alert' className='mt-1 text-[13px] leading-5 text-(--red-ink)'>
              {wrong}{' '}
              {done && !there.byHand && (
                <TextLink
                  className='underline'
                  disabled={mine}
                  onClick={() => void run(() => attach(site, need.service))}
                >
                  Try again
                </TextLink>
              )}
            </p>
          )}
        </div>
        {done ? (
          <Button
            look='ghost'
            size='small'
            disabled={mine}
            onClick={() => void run(() => detach(site, need.service))}
          >
            Disconnect
          </Button>
        ) : (
          connector &&
          account &&
          !(busy && auto) && (
            <Button size='small' disabled={mine} onClick={() => void run(() => attach(site, need.service))}>
              Connect
            </Button>
          )
        )}
      </div>
      {!done && connector && !account && (
        <div className='mt-3 rounded-lg bg-(--hover) p-3'>
          <p className='text-[13px] leading-5'>{connector.open.text}</p>
          <Button
            size='small'
            className='mt-2'
            disabled={mine}
            onClick={() => void run(async () => connector.open.run())}
          >
            {connector.open.label}
          </Button>
        </div>
      )}
      {!done && connector && account && !auto && (
        <p className='mt-2 text-[13px] leading-5 text-(--muted)'>
          Connect uses {account.name}, {account.why}. Or type the values yourself.
        </p>
      )}
      {!done && !open && (
        <TextLink className='mt-2 text-[13px]' onClick={() => setTyping(true)}>
          Type the values myself
        </TextLink>
      )}
      {open && <Fields need={need} site={site} onDone={onChanged} />}
    </li>
  );
}

/** Everything a project needs from outside, one line each: what is connected, and what only the player can do. */
export function ConnectCard({
  site,
  busy = false,
  onChanged,
  onAuto,
  title
}: {
  site: Site;
  busy?: boolean;
  /** Something was connected or taken away: the running site has to get it. */
  onChanged: () => void;
  /** Auto-connect may go on by itself: it was turned on, or an account appeared that was missing. */
  onAuto: () => void;
  title?: string;
}): React.JSX.Element | null {
  const { auto, attached } = useWiring(site.projectId);
  const needs = useMemo(() => needsOf(site), [site, attached]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = useNow(2 * SECOND);
  // An account the player opened a moment ago in another app, or one that takes live payments since. Asked now and
  // then: services tell nobody.
  const ready = needs
    .filter((need) => due(site, need))
    .map(({ service }) => service)
    .join(' ');
  useEffect(() => {
    if (auto && ready && !busy) onAuto();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, ready, busy]);
  void now;
  if (!needs.length) return null;
  const missing = needs.filter(({ met }) => !met).length;
  return (
    <section
      aria-label='Connections'
      className='min-w-0 rounded-xl bg-(--card) text-sm shadow-[0_0_0_1px_var(--edge)]'
    >
      <header className='flex items-center gap-2 px-4 pt-3.5'>
        <Plug size={16} className='text-(--muted)' />
        <h3 className='font-medium'>
          {title ??
            (missing
              ? `This project needs ${missing} ${missing === 1 ? 'connection' : 'connections'}`
              : 'Everything is connected')}
        </h3>
      </header>
      <div className='border-b border-(--edge) px-4 py-3.5'>
        <AutoConnect projectId={site.projectId} onChange={(on) => on && onAuto()} />
      </div>
      <ul>
        {needs.map((need) => (
          <Row key={need.service} need={need} site={site} busy={busy} onChanged={onChanged} />
        ))}
      </ul>
    </section>
  );
}
