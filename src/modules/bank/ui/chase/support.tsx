import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Building2, CircleDollarSign, Mail, MapPin, MessageSquare, Phone, Send } from 'lucide-react';
import { openApp } from '@/os/api';
import { MapView } from '@/ui/map';
import { Spinner } from '@/ui/spinner';
import { fullDate } from '@/ui/format';
import { clock, MINUTE } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { newId } from '@/kernel/ids';
import { usePlayer } from '@/world/player';
import { usd } from '@/world/money';
import { DEPOSIT_PRODUCTS } from '../../engine/accounts';
import { answerChat, chat, writeSecure } from '../../engine/desk';
import { OVERDRAFT_FEE, OVERDRAFT_FREE } from '../../engine/deposits';
import { CHASE_PHONE, midDate } from '../../engine/notice';
import { LIMITS, WIRE_FEES } from '../../engine/payments';
import { bank } from '../../engine/state';
import { Button, Card, Empty, Facts, Field, Heading, LinkButton, Note, Row, Screen, useNav } from './kit';
import type { Place } from '@/contracts/outside';

export function Support(): React.JSX.Element {
  const { navigate } = useNav();
  const unread = bank.use((s) => s.threads.filter((t) => !t.read).length);
  return (
    <Screen title='Help & support' tone='band'>
      <div className='space-y-4 p-4'>
        <Card>
          <Row
            icon={<MessageSquare strokeWidth={1.5} />}
            detail='Answers right away'
            onClick={() => navigate('/support/chat')}
          >
            Chat with us
          </Row>
          <Row
            icon={<Mail strokeWidth={1.5} />}
            detail={unread ? `${unread} unread` : 'We answer the same day'}
            onClick={() => navigate('/messages')}
          >
            Secure messages
          </Row>
          <Row
            icon={<Phone strokeWidth={1.5} />}
            detail={CHASE_PHONE}
            onClick={() => openApp('phone', `/dial?number=${CHASE_PHONE.replace(/\D/g, '')}`)}
          >
            Call us
          </Row>
          <Row icon={<MapPin strokeWidth={1.5} />} onClick={() => navigate('/support/branches')}>
            Find a branch or ATM
          </Row>
          <Row icon={<CircleDollarSign strokeWidth={1.5} />} onClick={() => navigate('/support/fees')}>
            Fees and limits
          </Row>
        </Card>
        <p className='text-[13px] text-[#5c5f61]'>
          We never ask for your PIN, password or full card number, not in chat, by phone or by text.
        </p>
      </div>
    </Screen>
  );
}

function Composer({
  onSend,
  busy,
  placeholder,
  draft = ''
}: {
  onSend: (text: string) => void;
  busy?: boolean;
  placeholder: string;
  draft?: string;
}): React.JSX.Element {
  const [text, setText] = useState(draft);
  const send = (): void => {
    if (!text.trim() || busy) return;
    onSend(text.trim());
    setText('');
  };
  return (
    <form
      className='flex items-end gap-2'
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <textarea
        value={text}
        rows={1}
        aria-label={placeholder}
        placeholder={placeholder}
        maxLength={1500}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            send();
          }
        }}
        className='field-sizing-content max-h-32 min-h-11 flex-1 resize-none rounded-3xl border border-[#8c8e90] px-4 py-2.5 text-[15px] outline-none focus:border-[#0060f0]'
      />
      <button
        type='submit'
        aria-label='Send'
        disabled={!text.trim() || busy}
        className='flex size-11 shrink-0 items-center justify-center rounded-full bg-[#0060f0] text-white disabled:bg-[#d8dcdf]'
      >
        <Send className='size-5' strokeWidth={1.7} />
      </button>
    </form>
  );
}

/** `?about=` is what somebody starts to write who comes from a charge or a card. */
export function Chat(): React.JSX.Element {
  const { path } = useNav();
  const messages = bank.use((s) => s.chat);
  const [state, setState] = useState<'idle' | 'busy' | 'away'>('idle');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, state]);
  const run = async (work: Promise<boolean>): Promise<void> => {
    setState('busy');
    setState((await work) ? 'idle' : 'away');
  };
  return (
    <Screen
      title='Chat with us'
      footer={
        <Composer
          placeholder='Type a message'
          draft={new URLSearchParams(path.split('?')[1]).get('about') ?? ''}
          busy={state === 'busy'}
          onSend={(text) => void run(chat(text))}
        />
      }
    >
      <div className='space-y-3 px-4 pt-4' aria-live='polite'>
        <p className='mr-12 w-fit rounded-2xl rounded-bl-sm bg-[#eef2f5] px-4 py-2.5 text-[15px]'>
          Hi, thanks for chatting with Chase. What can we help you with?
        </p>
        {messages.map((m, i) => (
          <p
            key={i}
            className={cn(
              'w-fit rounded-2xl px-4 py-2.5 text-[15px] whitespace-pre-line',
              m.from === 'player'
                ? 'ml-auto max-w-[80%] rounded-br-sm bg-[#0060f0] text-white'
                : 'mr-12 rounded-bl-sm bg-[#eef2f5]'
            )}
          >
            {m.text}
          </p>
        ))}
        {state === 'busy' && (
          <p
            className='flex w-fit items-center gap-1 rounded-2xl rounded-bl-sm bg-[#eef2f5] px-4 py-3.5'
            aria-label='Chase is typing'
          >
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className='size-2 animate-bounce rounded-full bg-[#5c5f61]'
                style={{ animationDelay: `${i * 0.15}s` }}
              />
            ))}
          </p>
        )}
        {state === 'away' && (
          <Note tone='warning'>
            All our specialists are busy. Your message is saved.{' '}
            <LinkButton onClick={() => void run(answerChat())}>Try again</LinkButton>
          </Note>
        )}
        <div ref={end} />
      </div>
    </Screen>
  );
}

export function Messages(): React.JSX.Element {
  const { navigate } = useNav();
  const threads = bank.use((s) => s.threads);
  const [writing, setWriting] = useState(false);
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const send = (): void => {
    const id = newId('thr');
    bank.set((s) => void s.threads.unshift({ id, subject: subject.trim(), messages: [], read: true }));
    writeSecure(id, text.trim());
    setWriting(false);
    navigate(`/messages/${id}`);
  };
  const last = (t: (typeof threads)[number]): number => t.messages.at(-1)?.at ?? 0;
  if (writing)
    return (
      <Screen
        title='New message'
        footer={
          <Button disabled={!subject.trim() || text.trim().length < 5} onClick={send}>
            Send
          </Button>
        }
      >
        <Field label='Subject' value={subject} onChange={setSubject} maxLength={80} autoFocus />
        <Field label='Message' value={text} onChange={setText} multiline maxLength={2000} />
        <div className='px-4 pt-4'>
          <LinkButton onClick={() => setWriting(false)}>Discard</LinkButton>
        </div>
      </Screen>
    );
  return (
    <Screen title='Secure messages'>
      <div className='p-4'>
        <Button kind='secondary' onClick={() => setWriting(true)}>
          New message
        </Button>
      </div>
      {[...threads]
        .sort((a, b) => last(b) - last(a))
        .map((t) => (
          <button
            key={t.id}
            type='button'
            onClick={() => navigate(`/messages/${t.id}`)}
            className='flex w-full gap-3 border-t border-[#e3e6e8] px-4 py-3 text-left hover:bg-[#f7fafd]'
          >
            <span className={cn('mt-2 size-2.5 shrink-0 rounded-full', !t.read && 'bg-[#0060f0]')} />
            <span className='min-w-0 flex-1'>
              <span className='flex justify-between gap-3'>
                <span className={cn('truncate text-[15px]', !t.read && 'font-semibold')}>{t.subject}</span>
                <span className='shrink-0 text-[13px] text-[#5c5f61]'>{last(t) ? midDate(last(t)) : ''}</span>
              </span>
              <span className='line-clamp-2 text-[14px] text-[#5c5f61]'>{t.messages.at(-1)?.text}</span>
            </span>
          </button>
        ))}
      {!threads.length && (
        <Empty title='No messages'>Letters about your accounts arrive here and by email.</Empty>
      )}
    </Screen>
  );
}

export function Thread({ id }: { id: string }): React.JSX.Element {
  const thread = bank.use((s) => s.threads.find((t) => t.id === id));
  useEffect(() => {
    if (thread && !thread.read)
      bank.set((s) => {
        const t = s.threads.find((x) => x.id === id);
        if (t) t.read = true;
      });
  }, [id, thread]);
  if (!thread)
    return (
      <Screen title='Secure message'>
        <Empty title='This message was deleted' />
      </Screen>
    );
  return (
    <Screen
      title='Secure message'
      footer={<Composer placeholder='Reply' onSend={(text) => writeSecure(id, text)} />}
    >
      <h2 className='px-4 pt-5 text-[20px] leading-snug'>{thread.subject}</h2>
      {thread.messages.map((m, i) => (
        <div key={i} className='border-b border-[#e3e6e8] px-4 py-4'>
          <p className='text-[13px] text-[#5c5f61]'>
            {m.from === 'bank' ? 'Chase' : 'You'}, {fullDate(m.at)}
          </p>
          <p className='mt-2 text-[15px] leading-relaxed whitespace-pre-line'>{m.text}</p>
        </div>
      ))}
      {thread.awaiting && (
        <p className='px-4 pt-3 text-[13px] text-[#5c5f61]'>
          We got your message and will answer within a few hours.
        </p>
      )}
    </Screen>
  );
}

export function Branches(): React.JSX.Element {
  const home = usePlayer()?.home;
  const [branch, setBranch] = useState<Place | null>();
  useEffect(() => {
    let gone = false;
    const outside = tryService('outside');
    void (outside ? outside.nearest('bank') : Promise.resolve(null))
      .catch(() => null)
      .then((place) => {
        if (!gone) setBranch(place);
      });
    return () => void (gone = true);
  }, []);
  const ours = !!branch && /chase/i.test(branch.name);
  const minutes = branch
    ? Math.max(1, Math.round((tryService('outside')?.travelTime(branch) ?? 0) / MINUTE))
    : 0;
  return (
    <Screen title='Branches & ATMs'>
      {home && (
        <div className='h-72'>
          <MapView
            className='size-full'
            center={branch ?? home}
            zoom={14}
            theme='light'
            fit={branch ? [home, branch] : null}
            padding={{ top: 50, bottom: 40, left: 60, right: 60 }}
            markers={[
              { id: 'home', lat: home.lat, lon: home.lon, look: 'dot' },
              ...(branch
                ? [
                    {
                      id: branch.id,
                      lat: branch.lat,
                      lon: branch.lon,
                      look: 'pin' as const,
                      label: branch.name
                    }
                  ]
                : [])
            ]}
            label='Map with the nearest branch'
          />
        </div>
      )}
      {branch === undefined && (
        <div className='flex justify-center p-8'>
          <Spinner size={26} />
        </div>
      )}
      {branch && (
        <>
          <Heading>{ours ? 'Your nearest branch' : 'The nearest bank to you'}</Heading>
          <Row
            icon={<Building2 strokeWidth={1.5} />}
            detail={[branch.address, branch.city].filter(Boolean).join(', ')}
            value={`${minutes} min`}
          >
            {branch.name}
          </Row>
          <div className='p-4'>
            <Button
              onClick={() => openApp('outside', `/place?p=${encodeURIComponent(JSON.stringify(branch))}`)}
            >
              Go there
            </Button>
          </div>
          {!ours && (
            <p className='px-4 text-[14px] text-[#5c5f61]'>
              It is not one of ours, but its ATM takes your debit card.
            </p>
          )}
        </>
      )}
      {branch === null && (
        <Empty title='We cannot load the map right now'>
          Everything a branch does for you also works here: transfers, wires, new accounts and loans.
        </Empty>
      )}
    </Screen>
  );
}

export function Fees(): React.JSX.Element {
  return (
    <Screen title='Fees and limits'>
      <Heading>Monthly service fees</Heading>
      <Facts rows={DEPOSIT_PRODUCTS.map((p) => [p.name, usd(p.monthlyFeeCents)])} />
      <Heading>Overdrafts</Heading>
      <Facts
        rows={[
          ['Each payment that overdraws', usd(OVERDRAFT_FEE)],
          ['Overdrawn by up to', `${usd(OVERDRAFT_FREE)}, no fee`]
        ]}
      />
      <Heading>Wires</Heading>
      <Facts
        rows={[
          ['Domestic, online', usd(WIRE_FEES.domestic)],
          ['International, online', usd(WIRE_FEES.international)],
          ['Cut-off time', '4 PM Eastern Time, banking days'],
          ['Daily limit', `${usd(LIMITS.wire.personal)}, business ${usd(LIMITS.wire.business)}`]
        ]}
      />
      <Heading>Zelle</Heading>
      <Facts
        rows={[
          ['Fee', 'None'],
          ['Daily limit', `${usd(LIMITS.zelle.personal)}, business ${usd(LIMITS.zelle.business)}`]
        ]}
      />
      <Heading>Credit cards</Heading>
      <Facts
        rows={[
          ['Late payment', '$29 to $40, none under a balance of $100'],
          ['Minimum payment', '1% plus interest and fees, at least $40'],
          ['Grace period', 'About 25 days when paid in full']
        ]}
      />
      <p className='px-4 pt-4 text-[13px] text-[#5c5f61]'>As of {midDate(clock.now())}.</p>
    </Screen>
  );
}
