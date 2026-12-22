import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Check, X } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { count } from '@/ui/format';
import { useMediaUrl } from '@/ui/media-url';
import { SimMark } from '@/ui/sim-mark';
import { found, onlineCount, publicServer } from '../engine/catalogue';
import { isAround } from '../engine/people';
import { pickRole } from '../engine/place';
import { acceptRules, boostCount, boostLevel, canSee, channelsOf, memberCount } from '../engine/servers';
import { myId, setMe, useMe, useServer } from '../engine/state';
import { ChannelIcon, ChannelsRolesIcon } from './icons';
import { Button, IconButton, Modal, ModalFooter, SCROLL, useShell } from './kit';
import { ServerBadge, ServerIcon } from './user-bits';
import type { Question } from '../engine/catalogue';
import type { Server } from '../engine/types';
import type { Id } from '@/contracts/common';

const useEntry = (server: Server | undefined): ReturnType<typeof publicServer> => {
  found.use((s) => s.servers);
  return publicServer(server?.catalogueId);
};

const held = (server: Server, name: string): boolean => {
  const role = server.roles.find((one) => one.name.toLowerCase() === name.toLowerCase());
  return !!role && !!server.members[myId()]?.roleIds.includes(role.id);
};

/** One question of the server's onboarding. Every answer is a role that can be taken off again. */
function Ask({ server, question }: { server: Server; question: Question }): React.JSX.Element {
  return (
    <fieldset>
      <legend className='mb-3 text-[18px] leading-6 font-bold text-(--d-strong)'>{question.ask}</legend>
      <div className='grid grid-cols-2 gap-2'>
        {question.options.map((option) => {
          const on = held(server, option);
          return (
            <button
              key={option}
              type='button'
              aria-pressed={on}
              className={cn(
                'flex min-h-14 items-center gap-2 rounded-lg border px-3 py-2 text-left text-[15px] font-medium text-(--d-strong)',
                on ? 'border-[#5865f2] bg-[#5865f2]/15' : 'border-(--d-line) hover:bg-(--d-hover)'
              )}
              onClick={() => pickRole(server.id, option, !on)}
            >
              <span className='min-w-0 flex-1 break-words'>{option}</span>
              <span
                className={cn(
                  'grid size-5 shrink-0 place-items-center rounded-[5px] border',
                  on ? 'border-[#5865f2] bg-[#5865f2] text-white' : 'border-(--d-line-normal)'
                )}
              >
                {on && <Check size={14} strokeWidth={3} />}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** What stands between a newcomer and the first message: the server's questions, then its rules. */
export function RulesModal({
  serverId,
  onClose
}: {
  serverId: Id;
  onClose: () => void;
}): React.JSX.Element | null {
  const server = useServer(serverId);
  const entry = useEntry(server);
  const [step, setStep] = useState(0);
  const [agreed, setAgreed] = useState(false);
  if (!server) return null;
  const pending = server.members[myId()]?.pending;
  // Questions that arrive while somebody is already agreeing to the rules are not put in front of them any more.
  const questions = pending && !agreed ? (entry?.questions ?? []) : [];
  const question = questions[step];
  return (
    <Modal open onClose={onClose} label='Server rules' className='w-[520px]' fullScreenOnNarrow>
      {questions.length > 0 && (
        <div className='flex gap-1.5 px-6 pt-5'>
          {[...questions, null].map((_, i) => (
            <span
              key={i}
              className={cn('h-1 flex-1 rounded-full', i <= step ? 'bg-[#5865f2]' : 'bg-(--d-selected)')}
            />
          ))}
        </div>
      )}
      <div className='px-6 pt-8 pb-4 text-center'>
        <ServerIcon server={server} size={64} className='mx-auto rounded-2xl' />
        <h2 className='mt-3 text-[20px] font-bold text-(--d-strong)'>
          {question ? `Welcome to ${server.name}` : `Before you can chat in ${server.name}…`}
        </h2>
        <p className='mt-1 text-[14px] text-(--d-subtle)'>
          {question
            ? 'Your answers give you roles. You can change them later in Channels & Roles.'
            : 'These are some rules set by the server moderators.'}
        </p>
      </div>
      {question ? (
        <div className={cn('flex-1 px-6 pb-4', SCROLL)}>
          <Ask server={server} question={question} />
        </div>
      ) : (
        <ol className={cn('flex-1 px-6', SCROLL)}>
          {(server.rules ?? []).map((rule, i) => (
            <li key={i} className='flex gap-3 border-t border-(--d-line) py-3 text-[15px]'>
              <span className='w-5 shrink-0 text-right font-semibold text-(--d-strong)'>{i + 1}.</span>
              <span className='min-w-0 flex-1 break-words'>{rule}</span>
            </li>
          ))}
        </ol>
      )}
      {pending && !question && (
        <label className='mx-6 mt-3 flex cursor-pointer items-center gap-3 rounded-lg bg-(--d-hover) p-3'>
          <input
            type='checkbox'
            checked={agreed}
            onChange={() => setAgreed(!agreed)}
            className='size-5 accent-[#5865f2]'
          />
          I have read and agree to the rules
        </label>
      )}
      <ModalFooter>
        <Button look='plain' onClick={() => (question && step ? setStep(step - 1) : onClose())}>
          {question && step ? 'Back' : 'Close'}
        </Button>
        {question ? (
          <Button onClick={() => setStep(step + 1)}>
            {question.options.some((option) => held(server, option)) ? 'Next' : 'Skip'}
          </Button>
        ) : (
          pending && (
            <Button
              look='green'
              disabled={!agreed}
              onClick={() => {
                acceptRules(serverId);
                onClose();
              }}
            >
              Submit
            </Button>
          )
        )}
      </ModalFooter>
    </Modal>
  );
}

const LEVELS = ['None', 'Low', 'Medium', 'High', 'Highest'];

/** The card of a server: what it is, how many are in it, and who is really speaking there. */
export function AboutServer({
  serverId,
  onClose
}: {
  serverId: Id;
  onClose: () => void;
}): React.JSX.Element | null {
  const shell = useShell();
  const server = useServer(serverId);
  const entry = useEntry(server);
  const now = useNow(MINUTE);
  const banner = useMediaUrl(server?.bannerUrl);
  if (!server) return null;
  const real = entry?.real;
  const online = onlineCount(
    server,
    Object.keys(server.members).filter((id) => isAround(id, now)).length,
    now
  );
  const facts: [string, string][] = [
    ['Created', new Date(server.createdAt).toLocaleDateString('en-US', { dateStyle: 'medium' })],
    ['Boosts', `${count(boostCount(server))} · Level ${boostLevel(server)}`],
    ...(real
      ? ([
          ['Verification level', LEVELS[real.verification] ?? 'Low'],
          ...(real.tag ? [['Server tag', real.tag]] : [])
        ] as [string, string][])
      : [])
  ];
  return (
    <Modal
      open
      onClose={onClose}
      label={`About ${server.name}`}
      className='w-[440px] overflow-hidden'
      fullScreenOnNarrow
    >
      <div className={cn('flex-1', SCROLL)}>
        <div className='relative h-[140px] bg-[linear-gradient(120deg,#1b2b9b,#5865f2)]'>
          {banner && (
            <img src={banner} alt='' referrerPolicy='no-referrer' className='size-full object-cover' />
          )}
          <IconButton
            label='Close'
            className='absolute top-3 right-3 bg-black/50! text-white!'
            onClick={onClose}
          >
            <X size={20} />
          </IconButton>
        </div>
        <div className='relative px-5 pt-10 pb-5'>
          <ServerIcon
            server={server}
            size={64}
            className='absolute -top-8 left-5 rounded-[18px] border-4 border-(--d-high) bg-(--d-high)'
          />
          <h2 className='flex items-center gap-1.5 text-[20px] font-bold text-(--d-strong)'>
            <ServerBadge of={real ?? { community: server.community }} size={20} />
            <span className='min-w-0 break-words'>{server.name}</span>
          </h2>
          <p className='mt-1 flex flex-wrap gap-x-4 text-[14px] text-(--d-subtle)'>
            <span className='flex items-center gap-1.5'>
              <span className='size-2 rounded-full bg-(--d-online)' /> {count(online)} Online
            </span>
            <span className='flex items-center gap-1.5'>
              <span className='size-2 rounded-full bg-(--d-muted)' /> {count(memberCount(server))} Members
            </span>
          </p>
          {server.description && <p className='mt-4 text-[15px] leading-5'>{server.description}</p>}
          <dl className='mt-4 divide-y divide-(--d-line-muted) rounded-lg bg-(--d-hover) px-4 text-[14px]'>
            {facts.map(([name, value]) => (
              <div key={name} className='flex justify-between gap-4 py-2.5'>
                <dt className='text-(--d-subtle)'>{name}</dt>
                <dd className='font-medium text-(--d-strong)'>{value}</dd>
              </div>
            ))}
          </dl>
          {real && (
            <p className='mt-4 text-[13px] leading-[18px] text-(--d-subtle)'>
              <SimMark provenance='simulated' className='mr-1.5' />
              The name, the pictures and the numbers are Discord&apos;s. All people and everything they say in
              here are played by AI. Posts marked APP in the announcements are the organisation&apos;s real
              ones.
            </p>
          )}
          {!!server.rules?.length && (
            <Button
              look='plain'
              className='mt-4 w-full'
              onClick={() => shell.open({ kind: 'rules', serverId: server.id })}
            >
              Read the Rules
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** "Channels & Roles": the roles one picks and the channels one wants to see. */
export function ChannelsAndRoles({
  server,
  onBack
}: {
  server: Server;
  onBack?: () => void;
}): React.JSX.Element {
  const shell = useShell();
  const entry = useEntry(server);
  const { hidden = [] } = useMe();
  const [tab, setTab] = useState<'customize' | 'browse'>(entry?.questions?.length ? 'customize' : 'browse');
  const channels = channelsOf(server.id).filter(
    (channel) => channel.kind !== 'thread' && (channel.kind === 'category' || canSee(server, channel, myId()))
  );
  const groups = [undefined, ...channels.filter(({ kind }) => kind === 'category')].map((category) => ({
    category,
    rooms: channels.filter(({ kind, parentId }) => kind !== 'category' && parentId === category?.id)
  }));
  const toggle = (id: Id): void =>
    setMe((m) => {
      const now = m.hidden ?? [];
      m.hidden = now.includes(id) ? now.filter((one) => one !== id) : [...now, id];
    });
  return (
    <section aria-label='Channels & Roles' className='flex min-h-0 min-w-0 flex-1 flex-col'>
      <header
        className={cn(
          'flex shrink-0 items-center gap-2 border-b border-(--d-line-muted) px-2',
          shell.narrow ? 'h-14' : 'h-12 px-4'
        )}
      >
        {onBack && (
          <IconButton label='Back' side='bottom' className='size-10' onClick={onBack}>
            <ArrowLeft />
          </IconButton>
        )}
        <ChannelsRolesIcon size={22} className='text-(--d-muted)' />
        <h1 className='text-[16px] font-semibold text-(--d-strong)'>Channels &amp; Roles</h1>
      </header>
      <div className='flex shrink-0 gap-6 border-b border-(--d-line-muted) px-5'>
        {(['customize', 'browse'] as const).map((name) => (
          <button
            key={name}
            type='button'
            aria-pressed={tab === name}
            className={cn(
              '-mb-px h-12 border-b-2 text-[15px] font-medium',
              tab === name
                ? 'border-[#5865f2] text-(--d-strong)'
                : 'border-transparent text-(--d-subtle) hover:text-(--d-strong)'
            )}
            onClick={() => setTab(name)}
          >
            {name === 'customize' ? 'Customize' : 'Browse Channels'}
          </button>
        ))}
      </div>
      <div className={cn('flex-1 px-5 py-5', SCROLL)}>
        <div className='mx-auto max-w-[640px]'>
          {tab === 'customize' ? (
            entry?.questions?.length ? (
              <div className='space-y-8'>
                {entry.questions.map((question) => (
                  <Ask key={question.ask} server={server} question={question} />
                ))}
              </div>
            ) : (
              <p className='py-10 text-center text-(--d-subtle)'>This server has no roles to pick from.</p>
            )
          ) : (
            groups
              .filter(({ rooms }) => rooms.length)
              .map(({ category, rooms }) => (
                <div key={category?.id ?? 'top'} className='mb-5'>
                  {category && (
                    <h2 className='mb-2 text-[14px] font-semibold text-(--d-muted)'>{category.name}</h2>
                  )}
                  <div className='divide-y divide-(--d-line-muted) rounded-lg bg-(--d-high)'>
                    {rooms.map((room) => {
                      const on = !hidden.includes(room.id);
                      return (
                        <div key={room.id} className='flex min-h-14 items-center gap-3 px-3 py-2'>
                          <ChannelIcon kind={room.kind} size={20} className='shrink-0 text-(--d-muted)' />
                          <button
                            type='button'
                            className='min-w-0 flex-1 text-left'
                            onClick={() => shell.go(`/channels/${server.id}/${room.id}`)}
                          >
                            <span className='block truncate font-medium text-(--d-strong)'>{room.name}</span>
                            {room.topic && (
                              <span className='line-clamp-1 text-[13px] text-(--d-subtle)'>{room.topic}</span>
                            )}
                          </button>
                          <input
                            type='checkbox'
                            aria-label={`Show ${room.name} in the channel list`}
                            checked={on}
                            onChange={() => toggle(room.id)}
                            className='size-5 shrink-0 accent-[#5865f2]'
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
          )}
        </div>
      </div>
    </section>
  );
}
