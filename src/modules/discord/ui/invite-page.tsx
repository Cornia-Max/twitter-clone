import { useEffect, useState } from 'react';
import { z } from 'zod';
import { mirror } from '@/mirror';
import { count } from '@/ui/format';
import { Spinner } from '@/ui/spinner';
import { membersNow, onlineCount, publicServers, joinPublic, serverIcon } from '../engine/catalogue';
import { firstChannel, joinServer, memberCount, serverByInvite } from '../engine/servers';
import { isAround } from '../engine/people';
import { myId, serverOf } from '../engine/state';
import { Backdrop, Card } from './auth';
import { Button } from './kit';
import { ServerIcon } from './user-bits';

/** A server outside this world, looked up in Discord's public invite preview. */
const RealInvite = z.object({
  guild: z.object({ id: z.string(), name: z.string(), icon: z.string().nullish() }),
  approximate_member_count: z.number().optional(),
  approximate_presence_count: z.number().optional()
});
type Real = z.infer<typeof RealInvite>;

/** discord.com/invite/<code>: a server of this world, or an honest answer about one that is not. */
export function InvitePage({
  code,
  signedIn,
  go
}: {
  code: string;
  signedIn: boolean;
  go: (path: string) => void;
}): React.JSX.Element {
  const own = serverByInvite(code);
  const entry = own
    ? undefined
    : publicServers().find(({ vanity }) => vanity.toLowerCase() === code.toLowerCase());
  const [real, setReal] = useState<Real | 'none' | null>(null);
  const known = !!own || !!entry;
  useEffect(() => {
    if (known) return;
    let alive = true;
    mirror
      .raw(`https://discord.com/api/v10/invites/${encodeURIComponent(code)}?with_counts=true`)
      .then((answer) => {
        const parsed = RealInvite.safeParse(JSON.parse(answer?.body ?? 'null'));
        if (alive) setReal(parsed.success ? parsed.data : 'none');
      })
      .catch(() => alive && setReal('none'));
    return () => {
      alive = false;
    };
  }, [code, known]);

  const enter = (): void => {
    if (!signedIn) return go(`/register?next=${encodeURIComponent(`/invite/${code}`)}`);
    if (own) joinServer(own.id);
    const server = own ? serverOf(own.id) : entry && joinPublic(entry.id);
    if (server) go(`/channels/${server.id}/${firstChannel(server)?.id ?? ''}`);
  };
  if (own || entry) {
    const name = own?.name ?? entry?.name ?? '';
    const members = own ? memberCount(own) : entry ? membersNow(entry) : 0;
    const online = own
      ? onlineCount(own, Object.keys(own.members).filter((id) => isAround(id)).length)
      : undefined;
    const banned = own?.bans.some(({ userId }) => userId === myId());
    return (
      <Backdrop>
        <Card className='text-center @min-[34rem]:max-w-[440px]'>
          <ServerIcon
            server={own ?? { name, iconUrl: entry && serverIcon(entry.icon) }}
            size={64}
            className='mx-auto rounded-2xl'
          />
          <p className='mt-4 text-(--d-subtle)'>You&apos;ve been invited to join</p>
          <h1 className='mt-1 text-[24px] leading-[30px] font-bold text-(--d-strong)'>{name}</h1>
          {(own?.description ?? entry?.description) && (
            <p className='mt-2 text-[14px] text-(--d-subtle)'>{own?.description ?? entry?.description}</p>
          )}
          <Numbers online={online} members={members} />
          {banned ? (
            <p role='alert' className='mt-6 text-(--d-critical)'>
              You are banned from this server.
            </p>
          ) : (
            <Button size='lg' className='mt-6 w-full' onClick={enter}>
              Accept Invite
            </Button>
          )}
        </Card>
      </Backdrop>
    );
  }
  return (
    <Backdrop>
      <Card className='text-center @min-[34rem]:max-w-[440px]'>
        {real === null ? (
          <div
            className='grid h-40 place-items-center text-(--d-muted)'
            role='status'
            aria-label='Resolving invite'
          >
            <Spinner size={30} />
          </div>
        ) : real === 'none' ? (
          <>
            <h1 className='text-[24px] font-bold text-(--d-strong)'>Invite Invalid</h1>
            <p className='mt-2 text-(--d-subtle)'>
              This invite may be expired, or you might not have permission to join.
            </p>
            <Button
              size='lg'
              className='mt-6 w-full'
              onClick={() => go(signedIn ? '/channels/@me' : '/login')}
            >
              Continue to Discord
            </Button>
          </>
        ) : (
          <>
            <img
              src={`https://cdn.discordapp.com/icons/${real.guild.id}/${real.guild.icon ?? ''}.png?size=128`}
              alt=''
              className='mx-auto size-16 rounded-2xl'
              onError={(event) => (event.currentTarget.style.display = 'none')}
            />
            <h1 className='mt-4 text-[24px] font-bold text-(--d-strong)'>{real.guild.name}</h1>
            <Numbers online={real.approximate_presence_count} members={real.approximate_member_count ?? 0} />
            <p className='mt-4 text-[14px] text-(--d-subtle)'>
              This is a real server with real people. Nobody can enter it from inside this world.
            </p>
            <Button size='lg' className='mt-6 w-full' onClick={() => go(signedIn ? '/discover' : '/login')}>
              Find a community here
            </Button>
          </>
        )}
      </Card>
    </Backdrop>
  );
}
const Numbers = ({ online, members }: { online?: number; members: number }): React.JSX.Element => (
  <p className='mt-3 flex items-center justify-center gap-4 text-[14px] text-(--d-subtle)'>
    {online !== undefined && (
      <span className='flex items-center gap-1.5'>
        <span className='size-2 rounded-full bg-(--d-online)' /> {count(online)} Online
      </span>
    )}
    <span className='flex items-center gap-1.5'>
      <span className='size-2 rounded-full bg-(--d-muted)' /> {count(members)} Members
    </span>
  </p>
);
